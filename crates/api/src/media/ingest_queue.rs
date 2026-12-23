//! ´mod:module:ingest-queue´
//!
//! The ingest worker: what happens to an upload between the moment it
//! lands and the moment it may be attached.
//!
//! **The ordering is the whole design.** A payload envelope commits an
//! asset's digest at prepare, and once it has, the bytes may never change
//! — a reader hashing what it was served must get the digest the record
//! carries. So every change the server makes to an upload happens
//! strictly before prepare can see it: the asset is `processing` until its
//! final bytes exist, `ready` only then, and prepare refuses anything
//! else (`usable_asset` in the parent module). There is no path by which
//! a digest that was ever committable is replaced.
//!
//! **Most uploads never come here.** The byte pipeline decides at upload
//! whether a clip is within target, from the probe it runs anyway, and a
//! clip that is — every Android upload, every web upload the browser
//! could compress — is stored `ready` on the spot. Only a clip outside
//! the served target — its video, or audio that is not already AAC — is
//! stored `processing` and queued.
//!
//! **The queue is the table.** A `processing` row is a job; a worker
//! leases one with `FOR UPDATE SKIP LOCKED` and renews the lease while it
//! works, so jobs survive a restart (an unrenewed lease lapses and the row
//! is claimable again) and several workers never collide. That is the
//! whole of the machinery an in-process worker at this scale needs; a job
//! is stateless beyond its row, so more workers — here or on other
//! machines — are more copies of the same loop.
//!
//! **One job, in order:** read the upload, run it through ffmpeg — audio
//! is always re-encoded to AAC, and the video track is copied unchanged
//! when it is already the served target on its own terms
//! (`transcode::VideoPlan`) or re-encoded to it otherwise — run the
//! result through the very byte pipeline an upload runs (sniff, cap,
//! strip, probe, digest — so the rendition is validated exactly as an
//! upload is), write the rendition's object, settle the row `ready`
//! pointing at it, and only then delete the original. A crash between any
//! two steps leaves either a row still `processing` (the job re-runs) or
//! an unreferenced object — never a row pointing at bytes that are gone.

use std::sync::Arc;
use std::time::Duration;

use postgres_store::PgPool;
use postgres_store::media as store;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use super::transcode::{self, Ffmpeg, TranscodeError, Transfer, VideoPlan, video_bps_for};
use super::{
    BlobStore, MediaConfig, Probe, UploadCaps, asset_options, process, storage_key, video,
};

/// How many times a job is claimed before it is failed for good.
///
/// A retry is for the faults that pass — a store that was briefly
/// unreachable, a deadline missed under load. A file that fails the same
/// way three times is not going to succeed on the fourth, and a client is
/// polling for an answer.
pub const MAX_ATTEMPTS: i32 = 3;

/// How long a job that failed in a way worth retrying waits before it is
/// claimable again: long enough for a store that blinked to come back,
/// short enough that the author's poll still ends in minutes.
const RETRY_AFTER: Duration = Duration::from_secs(30);

/// The server has no usable ffmpeg. Each `REASON_*` is what an author
/// reads when their upload could not be made servable — worded for the
/// author rather than the operator, whose detail goes to the log.
pub const REASON_NO_ENCODER: &str = "the server cannot re-encode video right now";
/// ffmpeg ran and refused the file, or produced something the byte
/// pipeline would not store.
pub const REASON_DID_NOT_ENCODE: &str = "the video could not be re-encoded";
/// Even the floor rate overruns the cap: the one refusal an author can
/// act on, by trimming the clip.
pub const REASON_TOO_LONG: &str =
    "the video is too long to fit the size limit at a watchable quality";
/// The upload is HDR and the server's ffmpeg cannot tone-map it. Served
/// without the tone map it would play washed out, under a digest that can
/// never be replaced, so it is refused instead.
pub const REASON_NO_TONE_MAP: &str = "the server cannot convert HDR video right now";
/// The job was claimed [`MAX_ATTEMPTS`] times without settling.
pub const REASON_GAVE_UP: &str = "processing did not finish after several attempts";

/// How the ingest worker runs.
#[derive(Debug, Clone, Copy)]
pub struct IngestSettings {
    /// How long a claim holds a job before another worker may take it.
    /// Renewed every third of itself while the job runs, so only a worker
    /// that stopped renewing — because it died — loses one.
    pub lease: Duration,
    /// How long an idle worker waits before looking for work again.
    pub poll: Duration,
    /// The longest one ffmpeg run may take.
    pub deadline: Duration,
    /// How long a job that failed in a way worth retrying waits.
    pub retry_after: Duration,
}

impl IngestSettings {
    pub fn from_config(config: &MediaConfig) -> Self {
        Self {
            lease: Duration::from_secs(config.ingest_lease_secs),
            poll: Duration::from_secs(config.ingest_poll_secs),
            deadline: Duration::from_secs(config.transcode_timeout_secs),
            retry_after: RETRY_AFTER,
        }
    }
}

/// What one pass did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Settled {
    /// No job was waiting.
    Idle,
    /// The job's asset is `ready`.
    Ready,
    /// The rendition is bytes its author already holds, and the job's
    /// asset now resolves to that asset.
    Merged(Uuid),
    /// The job's asset is `failed`, for this reason.
    Failed(String),
    /// The job hit a fault worth retrying and was handed back.
    Retrying,
    /// The row stopped being `processing` while the job ran — swept, or
    /// settled elsewhere — and the job's output was discarded.
    Abandoned,
    /// The process is stopping and the job was handed back unfinished,
    /// its attempt refunded, for the next process to claim at once.
    HandedBack,
}

/// Why one job did not produce a rendition.
enum JobError {
    /// The upload will never become servable; the asset fails with this.
    Refused(&'static str),
    /// Worth another attempt.
    Transient(String),
    /// The row was no longer ours to settle.
    Gone,
    /// The process is stopping and the grace is over.
    Interrupted,
}

/// The worker loop, spawned once per worker at startup.
///
/// A job that settles is followed straight by the next claim, so a queue
/// drains without waiting out the poll; only an empty queue sleeps.
///
/// **Shutdown** (`crate::shutdown`): once `stop` is cancelled no new job
/// is claimed. A job in flight keeps running until `grace` after the
/// cancellation; one that settles by then settles as usual, and one that
/// does not is handed back ([`Settled::HandedBack`]) rather than left to
/// lapse — the restarted process claims it at once instead of after the
/// lease, and the stop does not count against its attempts.
pub async fn ingest_loop(
    pool: PgPool,
    blobs: Arc<dyn BlobStore>,
    config: MediaConfig,
    ffmpeg: Option<Arc<Ffmpeg>>,
    stop: CancellationToken,
    grace: Duration,
) {
    let settings = IngestSettings::from_config(&config);
    let mut ticker = tokio::time::interval(settings.poll);
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    while !stop.is_cancelled() {
        let deadline = crate::shutdown::deadline(stop.clone(), grace);
        let pass = ingest_once_until(
            &pool,
            blobs.as_ref(),
            &config,
            ffmpeg.as_deref(),
            settings,
            deadline,
        )
        .await;
        let idle = match pass {
            Ok(Settled::Idle) => true,
            Ok(Settled::HandedBack) => break,
            Ok(_) => false,
            Err(e) => {
                tracing::warn!(error = %e, "media ingest claim failed");
                true
            }
        };
        if idle {
            tokio::select! {
                _ = ticker.tick() => {}
                () = stop.cancelled() => {}
            }
        }
    }
    tracing::info!("media ingest worker stopped");
}

/// Claims one job, if there is one, and settles it.
///
/// The rendition is written under a key of its own per attempt, never one
/// derived from the asset id: two attempts at one job — a lease that
/// lapsed under a stalled worker — then write two objects, and each
/// attempt can only ever delete its own.
pub async fn ingest_once(
    pool: &PgPool,
    blobs: &dyn BlobStore,
    config: &MediaConfig,
    ffmpeg: Option<&Ffmpeg>,
    settings: IngestSettings,
) -> Result<Settled, sqlx::Error> {
    ingest_once_until(
        pool,
        blobs,
        config,
        ffmpeg,
        settings,
        std::future::pending::<()>(),
    )
    .await
}

/// [`ingest_once`], with a job in flight let go when `deadline` resolves:
/// its work is dropped — the ffmpeg child is spawned `kill_on_drop` —
/// whatever rendition it wrote is deleted, and the job is handed back.
/// The wait is biased toward the work, so a job that finishes in the same
/// instant the grace ends is settled rather than thrown away.
pub async fn ingest_once_until(
    pool: &PgPool,
    blobs: &dyn BlobStore,
    config: &MediaConfig,
    ffmpeg: Option<&Ffmpeg>,
    settings: IngestSettings,
    deadline: impl Future<Output = ()>,
) -> Result<Settled, sqlx::Error> {
    let lease_secs = settings.lease.as_secs_f64();
    let Some(job) = store::claim_ingest(pool, lease_secs).await? else {
        return Ok(Settled::Idle);
    };

    if job.attempts > MAX_ATTEMPTS {
        return fail(pool, blobs, &job, REASON_GAVE_UP).await;
    }

    let rendition_key = storage_key(Uuid::new_v4(), video::MIME);
    let work = run_job(blobs, config, ffmpeg, settings, &job, &rendition_key);
    tokio::pin!(work);
    tokio::pin!(deadline);
    let mut renew = tokio::time::interval(settings.lease / 3);
    renew.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    renew.tick().await;
    let outcome = loop {
        tokio::select! {
            biased;
            outcome = &mut work => break outcome,
            () = &mut deadline => break Err(JobError::Interrupted),
            _ = renew.tick() => match store::renew_ingest_lease(pool, job.id, lease_secs).await {
                Ok(true) => {}
                Ok(false) => break Err(JobError::Gone),
                Err(e) => tracing::warn!(error = %e, id = %job.id, "ingest lease not renewed"),
            },
        }
    };

    match outcome {
        Ok(rendition) => settle_ready(pool, blobs, &job, rendition, settings).await,
        Err(JobError::Refused(why)) => fail(pool, blobs, &job, why).await,
        Err(JobError::Transient(detail)) => {
            tracing::warn!(id = %job.id, attempt = job.attempts, detail, "media ingest will retry");
            store::release_ingest(pool, job.id, settings.retry_after.as_secs_f64()).await?;
            Ok(Settled::Retrying)
        }
        Err(JobError::Gone) => {
            discard(blobs, &rendition_key).await;
            Ok(Settled::Abandoned)
        }
        Err(JobError::Interrupted) => {
            discard(blobs, &rendition_key).await;
            store::hand_back_ingest(pool, job.id).await?;
            tracing::info!(id = %job.id, "media ingest job handed back for the next process");
            Ok(Settled::HandedBack)
        }
    }
}

/// A rendition written to the store and waiting for its row.
struct Written {
    key: String,
    digest: [u8; 32],
    size_bytes: i64,
    options: serde_json::Value,
}

/// Re-encodes one upload and writes the result, touching no row.
///
/// The source's probe runs on the blocking pool: it walks the header
/// boxes of bytes an author supplied, CPU work like every other pass over
/// upload bytes, and a runtime thread is not the place for it.
///
/// The rendition's size is read off its file before its bytes are. One
/// over the cap is refused as too long whatever it holds — the same
/// refusal the pipeline's size check gives, and where ffmpeg stopping at
/// its `-fs` limit lands — so reading it into memory first would only
/// spend memory on bytes about to be thrown away.
async fn run_job(
    blobs: &dyn BlobStore,
    config: &MediaConfig,
    ffmpeg: Option<&Ffmpeg>,
    settings: IngestSettings,
    job: &store::IngestJob,
    key: &str,
) -> Result<Written, JobError> {
    let ffmpeg = ffmpeg.ok_or(JobError::Refused(REASON_NO_ENCODER))?;
    let source = blobs
        .get(&job.storage_key)
        .await
        .map_err(|e| JobError::Transient(format!("reading the upload: {e}")))?;

    let scratch = tokio::task::spawn_blocking(tempfile::tempdir)
        .await
        .map_err(|e| JobError::Transient(e.to_string()))?
        .map_err(|e| JobError::Transient(format!("scratch directory: {e}")))?;
    let input = scratch.path().join("upload.mp4");
    let output = scratch.path().join("rendition.mp4");

    let (caps, video_bps) = plan(config, job.scale, &job.options);
    let (source, source_probe) = tokio::task::spawn_blocking(move || {
        let probe = video::probe(&source).ok();
        (source, probe)
    })
    .await
    .map_err(|e| JobError::Transient(e.to_string()))?;
    let transfer = transfer_of(source_probe);
    if transfer.is_hdr() && !ffmpeg.tone_maps() {
        return Err(JobError::Refused(REASON_NO_TONE_MAP));
    }
    let video_plan =
        video_plan_if_in_target(source_probe, source.len() as u64, caps.video_bytes as u64)
            .unwrap_or(VideoPlan::Encode {
                bps: video_bps,
                transfer,
            });
    tokio::fs::write(&input, source)
        .await
        .map_err(|e| JobError::Transient(format!("writing the upload to scratch: {e}")))?;
    let cap_bytes = caps.video_bytes as u64;
    match ffmpeg
        .transcode(&input, &output, video_plan, cap_bytes, settings.deadline)
        .await
    {
        Ok(()) => {}
        Err(e @ TranscodeError::Failed { .. }) => {
            tracing::warn!(id = %job.id, error = %e, "ffmpeg refused an upload");
            return Err(JobError::Refused(REASON_DID_NOT_ENCODE));
        }
        Err(e) => return Err(JobError::Transient(e.to_string())),
    }

    let rendition_bytes = tokio::fs::metadata(&output)
        .await
        .map_err(|e| JobError::Transient(format!("reading the rendition's size: {e}")))?
        .len();
    if rendition_bytes > cap_bytes {
        tracing::warn!(
            id = %job.id,
            rendition_bytes,
            cap_bytes,
            "a rendition overran its cap"
        );
        return Err(JobError::Refused(REASON_TOO_LONG));
    }

    let rendition = tokio::fs::read(&output)
        .await
        .map_err(|e| JobError::Transient(format!("reading the rendition: {e}")))?;
    let processed = tokio::task::spawn_blocking(move || process(&rendition, caps))
        .await
        .map_err(|e| JobError::Transient(e.to_string()))?
        .map_err(|e| {
            tracing::warn!(id = %job.id, error = %e, "the pipeline refused a rendition");
            JobError::Refused(refusal(&e))
        })?;
    assert_rendition_is_aac(job.id, &processed)?;

    let written = Written {
        key: key.to_string(),
        digest: processed.digest,
        size_bytes: i64::try_from(processed.bytes.len())
            .map_err(|e| JobError::Transient(e.to_string()))?,
        options: asset_options(&processed),
    };
    blobs
        .put(key, processed.bytes, processed.mime)
        .await
        .map_err(|e| JobError::Transient(format!("writing the rendition: {e}")))?;
    Ok(written)
}

/// The caps a job's rendition is held to, and the video rate it is encoded
/// at.
///
/// Both follow from the destination the upload named: a comment clip is
/// re-encoded to fit a comment, never to a size only a post may carry, and
/// the rendition is validated against the same cap the rate was planned
/// for.
fn plan(
    config: &MediaConfig,
    scale: store::MediaScale,
    options: &serde_json::Value,
) -> (UploadCaps, u64) {
    let caps = config.caps_for(scale.into());
    let duration_ms = options.get("duration_ms").and_then(|v| v.as_u64());
    (caps, video_bps_for(duration_ms, caps.video_bytes as u64))
}

/// The transfer an upload's own SPS states, off the probe the job ran to
/// plan the video track ([`video_plan_if_in_target`]) — the same header
/// read the upload ran, repeated here because the job holds the bytes
/// and nothing else. An upload whose probe failed carries no signal, and
/// is re-encoded as the SDR it is taken to be.
fn transfer_of(probe: Option<Probe>) -> Transfer {
    probe
        .and_then(|probe| probe.signal)
        .map_or(Transfer::Sdr, |signal| signal.transfer)
}

/// Whether the upload's own video track is already the served target —
/// canvas, rate, and an SDR 8-bit 4:2:0 signal
/// ([`transcode::within_target`], [`video::Signal::is_served`]) — in
/// which case ffmpeg can copy it (`VideoPlan::Copy`) rather than
/// re-encode it. A rendition is only ever reached because *something*
/// was outside target; when video was not that something, its bytes are
/// ones ffmpeg does not have to touch.
///
/// `None` when there is nothing to state either way — the probe failed,
/// or the video itself is outside target — and the caller falls back to
/// [`VideoPlan::Encode`].
fn video_plan_if_in_target(
    probe: Option<Probe>,
    size_bytes: u64,
    cap_bytes: u64,
) -> Option<VideoPlan> {
    let probe = probe?;
    let in_target = transcode::within_target(
        probe.width,
        probe.height,
        probe.duration_ms,
        size_bytes,
        cap_bytes,
    ) && probe.signal.is_none_or(|signal| signal.is_served());
    in_target.then_some(VideoPlan::Copy)
}

/// The author-facing sentence for a rendition the pipeline refused.
///
/// The one refusal an author can act on is the size: a clip long enough
/// that even the floor rate overruns the cap. Anything else means the
/// encoder produced something the pipeline would not store, which is the
/// server's fault and reads as a failed re-encode.
fn refusal(e: &super::MediaError) -> &'static str {
    match e {
        super::MediaError::TooLarge { .. } => REASON_TOO_LONG,
        _ => REASON_DID_NOT_ENCODE,
    }
}

/// The witness guarantee's last gate: a rendition is the bytes a digest
/// is about to be committed over, and ffmpeg's own recipe
/// ([`transcode::Ffmpeg::args`]) always re-encodes audio to AAC. If it
/// ever produced anything else, the encode did not do its job, and the
/// job fails the same way any other refused rendition does.
fn assert_rendition_is_aac(
    job_id: Uuid,
    processed: &super::ProcessedAsset,
) -> Result<(), JobError> {
    if processed.audio_aac {
        return Ok(());
    }
    tracing::warn!(id = %job_id, "ffmpeg's own rendition did not come out AAC");
    Err(JobError::Refused(REASON_DID_NOT_ENCODE))
}

/// Points the row at its rendition, then drops the original.
///
/// **A rendition that is bytes its author already holds is that asset.**
/// Two uploads of one clip rarely arrive byte-identical — a phone
/// re-encodes on every pick — but they re-encode to identical renditions,
/// and `(author, digest)` names one asset. The upload path answers such a
/// re-upload with the asset it already is; this is the same answer given
/// late, because the row's id was handed out before its rendition existed.
/// The row merges into the held asset, both objects this job wrote go,
/// and the client's id reads as that asset from then on. Reusing a clip
/// in a second post is never refused for being a clip its author has
/// already posted.
///
/// A held asset that has gone by the time the merge runs — the sweep took
/// it between the two statements — leaves nothing to merge into. The job
/// is handed back, and its next attempt settles `ready` in its place.
async fn settle_ready(
    pool: &PgPool,
    blobs: &dyn BlobStore,
    job: &store::IngestJob,
    written: Written,
    settings: IngestSettings,
) -> Result<Settled, sqlx::Error> {
    let rendition = store::Rendition {
        digest: &written.digest,
        storage_key: &written.key,
        size_bytes: written.size_bytes,
        options: &written.options,
    };
    match store::finish_ingest(pool, job.id, rendition).await {
        Ok(Some(_)) => {
            discard(blobs, &job.storage_key).await;
            Ok(Settled::Ready)
        }
        Ok(None) => {
            discard(blobs, &written.key).await;
            Ok(Settled::Abandoned)
        }
        Err(sqlx::Error::Database(e)) if e.is_unique_violation() => {
            discard(blobs, &written.key).await;
            match store::merge_ingest(pool, job.id, job.author_id, &written.digest).await? {
                Some(held) => {
                    discard(blobs, &job.storage_key).await;
                    Ok(Settled::Merged(held))
                }
                None => {
                    store::release_ingest(pool, job.id, settings.retry_after.as_secs_f64()).await?;
                    Ok(Settled::Retrying)
                }
            }
        }
        Err(e) => Err(e),
    }
}

/// Settles the row as failed and drops the original, which nobody will
/// ever be served.
async fn fail(
    pool: &PgPool,
    blobs: &dyn BlobStore,
    job: &store::IngestJob,
    why: &str,
) -> Result<Settled, sqlx::Error> {
    if store::fail_ingest(pool, job.id, why).await? {
        discard(blobs, &job.storage_key).await;
        Ok(Settled::Failed(why.to_string()))
    } else {
        Ok(Settled::Abandoned)
    }
}

/// Deletes an object nothing will reference. A failure is logged and no
/// more: an unreferenced object costs storage and nothing else, the same
/// trade every cleanup in this module makes.
async fn discard(blobs: &dyn BlobStore, key: &str) {
    if let Err(e) = blobs.delete(key).await {
        tracing::warn!(error = %e, key, "media ingest left an unreferenced object");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn probe(width: u32, height: u32, duration_ms: u64, audio_aac: bool) -> Probe {
        Probe {
            width,
            height,
            duration_ms: Some(duration_ms),
            signal: None,
            audio_aac,
        }
    }

    /// A source whose own video is already within target — canvas, rate,
    /// and (no signal at all, here, which reads as served) — is planned
    /// as a copy whatever its audio is, because copying is a video
    /// question alone. One outside it, or with no probe to read at all,
    /// falls back to an encode.
    ///
    /// A source video already within target is planned as a copy, never an encode.
    /// ´claim:media:an-in-target-video-is-planned-as-a-copy´
    #[test]
    fn an_in_target_video_is_copied_whatever_its_audio() {
        const CAP: u64 = 100 * 1024 * 1024;
        let lean = probe(1080, 1920, 30_000, false);
        let size = 4_300_000u64 * 30 / 8;
        assert!(
            matches!(
                video_plan_if_in_target(Some(lean), size, CAP),
                Some(VideoPlan::Copy)
            ),
            "a phone-shaped clip is in target on video alone"
        );

        let wide = probe(2560, 1440, 30_000, true);
        assert!(
            video_plan_if_in_target(Some(wide), 1_000_000, CAP).is_none(),
            "a canvas over 1080 on its short side falls back to an encode"
        );

        assert!(
            video_plan_if_in_target(None, size, CAP).is_none(),
            "no probe to read is no fact to state either way"
        );
    }

    /// A 150-second clip fits a post at the standard rate, and a comment
    /// only at a lower one: 92 % of 50 MiB is 385 875 968 bits, over 150 s
    /// is 2 572 506 bps, less the 128 000 of audio is 2 444 506. The
    /// rendition is then held to the cap the rate was planned for.
    ///
    /// A re-encode plans for, and validates against, the cap of the destination the upload named.
    /// ´claim:media:a-re-encode-is-sized-for-its-destination´
    #[test]
    fn a_job_is_planned_for_the_destination_it_named() {
        let config = MediaConfig::default();
        let options = serde_json::json!({ "v": 1, "duration_ms": 150_000 });

        let (post_caps, post_bps) = plan(&config, store::MediaScale::Post, &options);
        assert_eq!(post_bps, super::super::transcode::STANDARD_VIDEO_BPS);
        assert_eq!(post_caps.video_bytes, 100 * 1024 * 1024);

        let (comment_caps, comment_bps) = plan(&config, store::MediaScale::Comment, &options);
        assert_eq!(comment_bps, 2_444_506);
        assert_eq!(comment_caps.video_bytes, 50 * 1024 * 1024);
    }

    /// An HDR upload on a server whose ffmpeg cannot tone-map is refused
    /// with a reason its author reads, before ffmpeg runs: re-encoded
    /// without the tone map it would play washed out under a digest that
    /// can never be replaced.
    ///
    /// An HDR upload fails with a reason when the server's ffmpeg cannot tone-map it.
    /// ´claim:media:hdr-without-a-tone-map-fails-with-a-reason´
    #[tokio::test]
    async fn an_hdr_upload_without_a_tone_map_is_refused() {
        let blobs = super::super::blob::in_memory();
        let source = video::tests::h264_with_sps(&video::tests::SPS_PQ);
        assert!(transfer_of(video::probe(&source).ok()).is_hdr());
        blobs
            .put("ingest/hdr.mp4", source, video::MIME)
            .await
            .expect("the upload is stored");
        let job = store::IngestJob {
            id: Uuid::new_v4(),
            author_id: Uuid::new_v4(),
            storage_key: "ingest/hdr.mp4".into(),
            mime_type: video::MIME.into(),
            options: serde_json::json!({ "v": 1, "duration_ms": 2_500 }),
            scale: store::MediaScale::Post,
            attempts: 1,
        };
        let config = MediaConfig::default();
        let outcome = run_job(
            &blobs,
            &config,
            Some(&Ffmpeg::without_tone_map()),
            IngestSettings::from_config(&config),
            &job,
            "rendition.mp4",
        )
        .await;
        assert!(
            matches!(outcome, Err(JobError::Refused(REASON_NO_TONE_MAP))),
            "refused for want of a tone map"
        );
    }

    /// Writes the stand-in's text to `path` from a child shell, so the test
    /// process never holds a write descriptor on a file it is about to
    /// execute.
    ///
    /// execve(2) fails with `ETXTBSY` while any process holds the file open
    /// for writing, and by fork(2) a child inherits copies of its parent's
    /// open descriptors. The tests of this binary run as threads of one
    /// process: had this one opened the script itself, a child another test
    /// was starting at that moment would hold that descriptor until its own
    /// exec, which close-on-exec does not prevent.
    #[cfg(unix)]
    fn write_stand_in(path: &std::path::Path, text: &str) {
        use std::io::Write;

        let mut writer = std::process::Command::new("/bin/sh")
            .args(["-c", "cat > \"$1\"", "sh"])
            .arg(path)
            .stdin(std::process::Stdio::piped())
            .spawn()
            .expect("the writing shell starts");
        writer
            .stdin
            .take()
            .expect("its input is piped")
            .write_all(text.as_bytes())
            .expect("the stand-in's text is sent");
        let status = writer.wait().expect("the writing shell is waited for");
        assert!(status.success(), "the stand-in is written: {status}");
    }

    /// What a job came to, in words an assertion can print.
    #[cfg(unix)]
    fn came_to(outcome: &Result<Written, JobError>) -> &str {
        match outcome {
            Ok(_) => "a rendition",
            Err(JobError::Refused(why)) => why,
            Err(JobError::Transient(why)) => why,
            Err(JobError::Gone) => "the row gone",
            Err(JobError::Interrupted) => "interrupted",
        }
    }

    /// Runs one post job whose upload is `source` through a stand-in
    /// ffmpeg: a shell script that records the environment it was started
    /// with into `env` beside itself, then runs `body` with the output path
    /// as `$out`.
    #[cfg(unix)]
    async fn run_with_fake_ffmpeg(body: &str) -> (Result<Written, JobError>, String) {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().expect("a scratch dir");
        let record = dir.path().join("env");
        let script = dir.path().join("ffmpeg");
        write_stand_in(
            &script,
            &format!(
                "#!/bin/sh\nfor out; do :; done\n\
                 tr '\\0' '\\n' < /proc/$$/environ > '{}'\n{body}\n",
                record.display()
            ),
        );
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755))
            .expect("the stand-in is executable");

        let blobs = super::super::blob::in_memory();
        blobs
            .put(
                "ingest/upload.mp4",
                b"bytes no probe reads".to_vec(),
                video::MIME,
            )
            .await
            .expect("the upload is stored");
        let job = store::IngestJob {
            id: Uuid::new_v4(),
            author_id: Uuid::new_v4(),
            storage_key: "ingest/upload.mp4".into(),
            mime_type: video::MIME.into(),
            options: serde_json::json!({ "v": 1, "duration_ms": 2_500 }),
            scale: store::MediaScale::Post,
            attempts: 1,
        };
        let config = MediaConfig::default();
        let outcome = run_job(
            &blobs,
            &config,
            Some(&Ffmpeg::at(&script)),
            IngestSettings::from_config(&config),
            &job,
            "rendition.mp4",
        )
        .await;
        let env = std::fs::read_to_string(&record).unwrap_or_default();
        (outcome, env)
    }

    /// A rendition ffmpeg wrote past the cap is refused as too long off its
    /// size alone. The stand-in leaves a file one byte over a post's cap
    /// that is no movie at all: were it read and run through the pipeline
    /// it would come back as a failed re-encode, so the too-long reason is
    /// the size check answering before any byte is read.
    ///
    /// A rendition over its cap is refused as too long before its bytes are read.
    /// ´claim:media:an-oversized-rendition-is-refused-unread´
    #[cfg(unix)]
    #[tokio::test]
    async fn a_rendition_over_the_cap_is_refused_before_it_is_read() {
        let over = MediaConfig::default()
            .caps_for(super::super::GalleryKind::Post)
            .video_bytes
            + 1;
        let (outcome, _) = run_with_fake_ffmpeg(&format!("truncate -s {over} \"$out\"")).await;
        assert!(
            matches!(outcome, Err(JobError::Refused(REASON_TOO_LONG))),
            "refused as too long by its size, got: {}",
            came_to(&outcome)
        );
    }

    /// ffmpeg runs with `PATH` and nothing else of the server's
    /// environment, whose secrets it has no use for.
    ///
    /// ffmpeg is started with an environment of PATH alone.
    /// ´claim:media:ffmpeg-inherits-no-secrets´
    #[cfg(unix)]
    #[tokio::test]
    async fn ffmpeg_sees_path_and_nothing_else() {
        let (outcome, env) = run_with_fake_ffmpeg("exit 1").await;
        assert!(
            matches!(outcome, Err(JobError::Refused(REASON_DID_NOT_ENCODE))),
            "the stand-in ran and refused, got: {}",
            came_to(&outcome)
        );
        let names: Vec<&str> = env
            .lines()
            .filter_map(|line| line.split('=').next())
            .filter(|name| !name.is_empty())
            .collect();
        assert_eq!(names, ["PATH"], "the child's whole environment: {names:?}");
    }
}
