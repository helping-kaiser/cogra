//! The media ingest path end to end: an upload outside the served target
//! lands `PROCESSING`, prepare refuses it, the worker settles it, and only
//! then may it be attached — through the real HTTP surface and the same
//! object store the resolvers write through.
//!
//! What is under test is the ordering the witness guarantee rests on: the
//! envelope commits an asset's digest at prepare, so the bytes behind any
//! digest that can be committed must already be final. Every assertion
//! here is a way of checking that no committable digest is ever replaced.
//!
//! **ffmpeg.** The re-encode itself needs ffmpeg on `PATH`. The tests that
//! drive it skip with a `SKIPPED` line when it is absent, and fail instead
//! when `CI` is set — CI installs it, so a skip there would be a gate that
//! silently stopped gating. Everything else here runs without it.

use std::sync::Arc;
use std::time::Duration;

use api::media::ingest_queue::{self as ingest, IngestSettings, Settled};
use api::media::transcode::Ffmpeg;
use api::media::{BlobStore, GalleryKind};
use axum::body::Body;
use axum::http::Request;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use common::l1::client::ActorKey;
use common::l1::wire;
use http_body_util::BodyExt;
use postgres_store::PgPool;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;
use uuid::Uuid;

mod rig;
use rig::{MEMBER_PASSWORD, TestMailer};

const BOUNDARY: &str = "cogra-test-boundary";

const MEDIA_FIELDS: &str = "id url digest uploadDigest sizeBytes mimeType state failureReason options { aspectRatio durationMs }";

struct Rig {
    app: axum::Router,
    pool: PgPool,
    standin: l1_standin::StandIn,
    blobs: Arc<dyn BlobStore>,
    media: api::media::MediaConfig,
}

impl Rig {
    fn new(pool: PgPool) -> Self {
        let standin = l1_standin::StandIn::new(pool.clone(), Default::default());
        let auth = api::auth::AuthConfig::ephemeral().expect("auth config");
        let blobs: Arc<dyn BlobStore> = Arc::new(api::media::blob::in_memory());
        let media = api::media::MediaConfig {
            base_url: "https://media.example/bucket".into(),
            ..Default::default()
        };
        let ctx = api::schema::ApiContext {
            pool: pool.clone(),
            boundary: api::l1::StandInBoundary(standin.clone()),
            auth: auth.clone(),
            mailer: Arc::new(TestMailer::default()),
            web_origin: api::mailer::WebOrigin("http://localhost:3000".into()),
            onboarding: api::onboarding::OnboardingConfig::default(),
            rate_limits: api::ratelimit::RateLimitConfig::unlimited(),
            breach: Arc::new(api::breach::DisabledCorpus),
            media: media.clone(),
            areas: api::media::MediaAreas {
                live: blobs.clone(),
                ..api::media::MediaAreas::in_memory()
            },
            ranker: api::ranker_pod::RankerClient::new(&Default::default()).expect("ranker client"),
            slice_reads: Default::default(),
            attempts: api::attempts::AttemptLimiter::new(api::attempts::AttemptLimits::default()),
        };
        let uploads = rig::upload_routing(&ctx);
        let schema = api::schema::build(ctx);
        Self {
            app: api::app(
                schema,
                auth,
                axum_client_ip::ClientIpSource::XRealIp,
                uploads,
            ),
            pool,
            standin,
            blobs,
            media,
        }
    }

    /// A member funded with enough θ for the prepares below: one that
    /// passes the gallery rules is then priced like any other act. The key
    /// is the device's, for the tests that sign what they prepare.
    async fn seed_member(&self, handle: &str, email: &str) -> (Uuid, ActorKey) {
        let key = ActorKey::generate();
        let id = Uuid::new_v4();
        let mut conn = self.pool.acquire().await.expect("conn");
        postgres_store::genesis::insert_actor(
            &mut conn,
            id,
            "user",
            handle,
            &key.public_key_bytes(),
            &key.address(),
        )
        .await
        .expect("actor");
        drop(conn);
        postgres_store::genesis::insert_credentials(
            &self.pool,
            id,
            email,
            &api::auth::hash_password(MEMBER_PASSWORD).expect("hash"),
        )
        .await
        .expect("credentials");
        self.standin
            .credit_burn(&key.address(), 10_000_000)
            .await
            .expect("burn");
        (id, key)
    }

    /// A video post naming one asset, signed on the device and landed,
    /// returning the post's id.
    async fn land_video_post(&self, token: &str, key: &ActorKey, media_id: &str) -> String {
        let data = self
            .gql(
                Some(token),
                "mutation($input: PreparePostInput!) { preparePost(input: $input) { \
                   node writes { id canonicalProposal } userErrors { code message field } } }",
                json!({ "input": {
                    "title": "A clip",
                    "license": { "attribution": 1.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                    "attachments": [{ "mediaId": media_id, "displayOrder": 0 }],
                }}),
            )
            .await;
        let prepared = &data["preparePost"];
        assert_eq!(prepared["userErrors"], json!([]), "{prepared}");
        self.sign_prepared(token, key, &prepared["writes"]).await;
        self.standin.close_epoch().await.expect("closes");
        let outcome = api::ingest::ingest_pending(
            &api::l1::StandInBoundary(self.standin.clone()),
            &self.pool,
            8,
        )
        .await
        .expect("ingests");
        assert!(
            outcome.promotion_failures.is_empty(),
            "confirm-side promotion failed: {:?}",
            outcome.promotion_failures
        );
        prepared["node"].as_str().expect("node id").to_string()
    }

    /// The device's two signing steps over a prepare's writes, through the
    /// session-authorized relay mutations.
    async fn sign_prepared(&self, token: &str, key: &ActorKey, writes: &Value) {
        let host_key = self.standin.host_public_key().await.expect("host key");
        for write in writes.as_array().expect("writes") {
            let id = write["id"].as_str().expect("id");
            let proposal = wire::decode_proposal(
                &B64.decode(write["canonicalProposal"].as_str().expect("proposal"))
                    .expect("b64"),
            )
            .expect("decodes");
            let pre = common::l1::proposal::PreSigned::sign(key, proposal);
            let sealed = self
                .gql(
                    Some(token),
                    "mutation($input: SubmitProposalsInput!) {
                       submitProposals(input: $input) {
                         stagedWrites { id verifiedAct } userErrors { code message }
                       }
                     }",
                    json!({ "input": { "proposals": [{
                        "stagedWriteId": id,
                        "signature": B64.encode(pre.pre_commitment_blob().encode()),
                    }]}}),
                )
                .await;
            let staged = &sealed["submitProposals"]["stagedWrites"][0];
            let act = common::l1::proposal::SealedAct::decode(
                &B64.decode(staged["verifiedAct"].as_str().expect("sealed"))
                    .expect("b64"),
            )
            .expect("decodes");
            let witness = pre.approve(key, &act, &host_key).expect("approves");
            self.gql(
                Some(token),
                "mutation($input: ApproveActsInput!) {
                   approveActs(input: $input) {
                     stagedWrites { state } userErrors { code message }
                   }
                 }",
                json!({ "input": { "approvals": [{
                    "stagedWriteId": id,
                    "signature": B64.encode(witness.approval_signature),
                }]}}),
            )
            .await;
        }
    }

    /// The gallery a post serves to an anonymous reader.
    async fn gallery_of(&self, post: &str) -> Value {
        self.gql(
            None,
            "query($id: UUID!) { post(id: $id) { attachments { id url state } } }",
            json!({ "id": post }),
        )
        .await["post"]["attachments"]
            .clone()
    }

    async fn gql(&self, token: Option<&str>, query: &str, variables: Value) -> Value {
        let mut request = Request::builder()
            .method("POST")
            .uri("/graphql")
            .header("content-type", "application/json")
            .header("x-real-ip", "203.0.113.7");
        if let Some(token) = token {
            request = request.header("authorization", format!("Bearer {token}"));
        }
        let body = json!({ "query": query, "variables": variables }).to_string();
        let response = self
            .app
            .clone()
            .oneshot(request.body(Body::from(body)).expect("request"))
            .await
            .expect("response");
        let json = rig::body_json(response).await;
        assert!(json.get("errors").is_none(), "unexpected errors: {json}");
        json["data"].clone()
    }

    async fn log_in(&self, email: &str) -> String {
        let data = self
            .gql(
                None,
                "mutation($input: LogInInput!) { logIn(input: $input) { auth { accessToken } } }",
                json!({ "input": { "email": email, "password": MEMBER_PASSWORD }}),
            )
            .await;
        data["logIn"]["auth"]["accessToken"]
            .as_str()
            .expect("session")
            .to_string()
    }

    /// One `uploadMedia` multipart request (the GraphQL multipart request
    /// specification): operations, map, and the binary part.
    async fn upload(&self, token: &str, file: &[u8]) -> Value {
        self.upload_input(token, file, json!({ "file": null }))
            .await
    }

    /// An upload headed for a named destination.
    async fn upload_for(&self, token: &str, file: &[u8], scale: &str) -> Value {
        self.upload_input(token, file, json!({ "file": null, "scale": scale }))
            .await
    }

    async fn upload_input(&self, token: &str, file: &[u8], input: Value) -> Value {
        let query = format!(
            "mutation($input: UploadMediaInput!) {{ uploadMedia(input: $input) {{ \
             media {{ {MEDIA_FIELDS} }} userErrors {{ code message field }} }} }}"
        );
        let operations = json!({ "query": query, "variables": { "input": input }}).to_string();
        let mut body: Vec<u8> = Vec::new();
        let part = |headers: &str, payload: &[u8], body: &mut Vec<u8>| {
            body.extend_from_slice(format!("--{BOUNDARY}\r\n{headers}\r\n\r\n").as_bytes());
            body.extend_from_slice(payload);
            body.extend_from_slice(b"\r\n");
        };
        part(
            "Content-Disposition: form-data; name=\"operations\"",
            operations.as_bytes(),
            &mut body,
        );
        part(
            "Content-Disposition: form-data; name=\"map\"",
            br#"{"0":["variables.input.file"]}"#,
            &mut body,
        );
        part(
            "Content-Disposition: form-data; name=\"0\"; filename=\"clip.mp4\"\r\n\
             Content-Type: video/mp4",
            file,
            &mut body,
        );
        body.extend_from_slice(format!("--{BOUNDARY}--\r\n").as_bytes());

        let response = self
            .app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/graphql")
                    .header(
                        "content-type",
                        format!("multipart/form-data; boundary={BOUNDARY}"),
                    )
                    .header("authorization", format!("Bearer {token}"))
                    .header("x-real-ip", "203.0.113.7")
                    .body(Body::from(body))
                    .expect("request"),
            )
            .await
            .expect("response");
        let bytes = response
            .into_body()
            .collect()
            .await
            .expect("body")
            .to_bytes();
        let json: Value = serde_json::from_slice(&bytes).expect("json");
        assert!(json.get("errors").is_none(), "unexpected errors: {json}");
        let uploaded = json["data"]["uploadMedia"].clone();
        assert_eq!(
            uploaded["userErrors"].as_array().map(Vec::len),
            Some(0),
            "refused: {uploaded}"
        );
        uploaded["media"].clone()
    }

    async fn media_attachment(&self, token: &str, id: &str) -> Value {
        let query =
            format!("query($id: UUID!) {{ mediaAttachment(id: $id) {{ {MEDIA_FIELDS} }} }}");
        self.gql(Some(token), &query, json!({ "id": id })).await["mediaAttachment"].clone()
    }

    /// The manifest a video post naming one asset would witness: the
    /// minting record's payload, decoded off the canonical proposal the
    /// device is handed.
    async fn prepared_manifest(
        &self,
        token: &str,
        media_id: &str,
    ) -> Vec<common::envelope::MediaAsset> {
        let data = self
            .gql(
                Some(token),
                "mutation($input: PreparePostInput!) { preparePost(input: $input) { \
                   writes { canonicalProposal } userErrors { code message field } } }",
                json!({ "input": {
                    "title": "A clip",
                    "license": { "attribution": 1.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                    "attachments": [{ "mediaId": media_id, "displayOrder": 0 }],
                }}),
            )
            .await;
        let prepared = &data["preparePost"];
        assert_eq!(prepared["userErrors"], json!([]), "{prepared}");
        let proposal = wire::decode_proposal(
            &B64.decode(
                prepared["writes"][0]["canonicalProposal"]
                    .as_str()
                    .expect("proposal"),
            )
            .expect("b64"),
        )
        .expect("decodes");
        common::envelope::CograContent::decode_payload(&proposal.payload)
            .expect("the payload is admissible")
            .media
    }

    /// A video post naming one asset, returning the prepare's user errors.
    async fn prepare_video_post(&self, token: &str, media_id: &str) -> Value {
        let data = self
            .gql(
                Some(token),
                "mutation($input: PreparePostInput!) { preparePost(input: $input) { \
                   node userErrors { code message field } } }",
                json!({ "input": {
                    "title": "A clip",
                    "license": { "attribution": 1.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                    "attachments": [{ "mediaId": media_id, "displayOrder": 0 }],
                }}),
            )
            .await;
        data["preparePost"]["userErrors"].clone()
    }

    fn settings(&self) -> IngestSettings {
        IngestSettings {
            lease: Duration::from_secs(60),
            poll: Duration::from_secs(1),
            deadline: Duration::from_secs(120),
            retry_after: Duration::from_secs(30),
        }
    }

    async fn ingest(&self, ffmpeg: Option<&Ffmpeg>) -> Settled {
        ingest::ingest_once(
            &self.pool,
            self.blobs.as_ref(),
            &self.media,
            ffmpeg,
            self.settings(),
        )
        .await
        .expect("an ingest pass")
    }
}

/// The upload digest an upload response echoed.
fn echo_of(uploaded: &Value) -> String {
    uploaded["uploadDigest"]
        .as_str()
        .expect("the echo")
        .to_string()
}

/// A real MP4 carrying one H.264 track of the given canvas and one tiny
/// sample — enough for the probe, which reads the header alone, and far
/// from anything a decoder would accept.
fn h264_movie(width: u16, height: u16, sample_ms: u32) -> Vec<u8> {
    let config = mp4::Mp4Config {
        major_brand: "isom".parse().expect("a brand"),
        minor_version: 512,
        compatible_brands: vec![
            "isom".parse().expect("a brand"),
            "mp41".parse().expect("a brand"),
        ],
        timescale: 1000,
    };
    let mut writer = mp4::Mp4Writer::write_start(std::io::Cursor::new(Vec::new()), &config)
        .expect("the writer starts");
    writer
        .add_track(&mp4::TrackConfig {
            track_type: mp4::TrackType::Video,
            timescale: 1000,
            language: "und".into(),
            media_conf: mp4::MediaConfig::AvcConfig(mp4::AvcConfig {
                width,
                height,
                seq_param_set: vec![0x67, 0x42, 0x00, 0x1E, 0x00],
                pic_param_set: vec![0x68, 0xCE, 0x3C, 0x80],
            }),
        })
        .expect("a track");
    writer
        .write_sample(
            1,
            &mp4::Mp4Sample {
                start_time: 0,
                duration: sample_ms,
                rendering_offset: 0,
                is_sync: true,
                bytes: bytes::Bytes::from_static(&[0, 0, 0, 1]),
            },
        )
        .expect("a sample");
    writer.write_end().expect("the writer finishes");
    writer.into_writer().into_inner()
}

/// The ffmpeg on `PATH`, or `None` with a visible skip — except under CI,
/// where its absence is a broken gate rather than a missing convenience.
async fn ffmpeg_or_skip(test: &str) -> Option<Ffmpeg> {
    match Ffmpeg::detect("ffmpeg").await {
        Ok(ffmpeg) => Some(ffmpeg),
        Err(e) if std::env::var_os("CI").is_some() => {
            panic!("ffmpeg is required under CI ({test}): {e}")
        }
        Err(e) => {
            eprintln!("SKIPPED {test}: ffmpeg unavailable ({e}); install ffmpeg to run it");
            None
        }
    }
}

/// A camera-original-shaped clip: 2560 × 1440 at 12 Mbps with sound, two
/// seconds long, carrying a title and a location in its container
/// metadata — everything the served target removes.
async fn camera_original(ffmpeg: &Ffmpeg) -> Vec<u8> {
    let scratch = tempfile::tempdir().expect("scratch");
    let out = scratch.path().join("original.mp4");
    let status = tokio::process::Command::new(ffmpeg.program())
        .args([
            "-nostdin",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=2560x1440:rate=30",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=48000",
            "-t",
            "2",
            "-c:v",
            ffmpeg.h264_encoder(),
            "-b:v",
            "12000000",
            "-c:a",
            "aac",
            "-metadata",
            "title=grandmas-house",
            "-metadata",
            "location=+52.5200+013.4050/",
            "-shortest",
        ])
        .arg(&out)
        .status()
        .await
        .expect("ffmpeg runs");
    assert!(status.success(), "the fixture encodes");
    tokio::fs::read(&out).await.expect("the fixture")
}

/// A phone-shaped clip — small canvas, low rate, well within target on
/// video alone — carrying audio in `audio_codec` rather than AAC. Used to
/// prove the widened acceptance: the upload queues on audio's account
/// alone, and the ingest worker's fixed recipe turns whatever this is
/// into AAC without touching the video, which video alone being in
/// target lets it copy ([`api::media::transcode::VideoPlan`]).
async fn non_aac_audio_original(ffmpeg: &Ffmpeg, audio_codec: &str) -> Vec<u8> {
    let scratch = tempfile::tempdir().expect("scratch");
    let out = scratch.path().join("original.mp4");
    let status = tokio::process::Command::new(ffmpeg.program())
        .args([
            "-nostdin",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=640x360:rate=30",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=48000",
            "-t",
            "2",
            "-c:v",
            ffmpeg.h264_encoder(),
            "-b:v",
            "600000",
            "-c:a",
            audio_codec,
            "-shortest",
        ])
        .arg(&out)
        .status()
        .await
        .expect("ffmpeg runs");
    assert!(status.success(), "the {audio_codec} fixture encodes");
    tokio::fs::read(&out).await.expect("the fixture")
}

/// The ffmpeg on `PATH` if it can also tone-map, on the same skip-or-fail
/// terms as [`ffmpeg_or_skip`]: CI's ffmpeg carries zimg, so a missing
/// tone map there is a broken gate too.
async fn tone_mapping_ffmpeg_or_skip(test: &str) -> Option<Ffmpeg> {
    let ffmpeg = ffmpeg_or_skip(test).await?;
    if ffmpeg.tone_maps() {
        return Some(ffmpeg);
    }
    if std::env::var_os("CI").is_some() {
        panic!("ffmpeg must carry zscale, tonemap and h264_metadata under CI ({test})");
    }
    eprintln!("SKIPPED {test}: ffmpeg cannot tone-map (built without zimg?)");
    None
}

/// A real HDR clip: two seconds of test pattern at 1280 × 720 with sound,
/// converted by zscale into BT.2020 with the given transfer — so the
/// samples are genuinely PQ- or HLG-coded, diffuse white at BT.2408's
/// 203 cd/m² — and tagged so in the H.264 VUI by `h264_metadata`, which
/// is where a camera states it. Eight-bit, because that is what every
/// encoder the tests may meet can produce, and at 3 Mbps, inside the rate
/// target: only the signal puts it outside.
async fn hdr_original(ffmpeg: &Ffmpeg, zscale_transfer: &str, h273_code: u8) -> Vec<u8> {
    let scratch = tempfile::tempdir().expect("scratch");
    let out = scratch.path().join("hdr.mp4");
    let status = tokio::process::Command::new(ffmpeg.program())
        .args([
            "-nostdin",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=1280x720:rate=30",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=48000",
            "-t",
            "2",
            "-vf",
            &format!(
                "zscale=tin=bt709:pin=bt709:min=bt709:t={zscale_transfer}:p=bt2020\
                 :m=bt2020nc:npl=203,format=yuv420p"
            ),
            "-c:v",
            ffmpeg.h264_encoder(),
            "-b:v",
            "3000000",
            "-bsf:v",
            &format!(
                "h264_metadata=colour_primaries=9:transfer_characteristics={h273_code}\
                 :matrix_coefficients=9"
            ),
            "-c:a",
            "aac",
            "-shortest",
        ])
        .arg(&out)
        .status()
        .await
        .expect("ffmpeg runs");
    assert!(status.success(), "the HDR fixture encodes");
    tokio::fs::read(&out).await.expect("the fixture")
}

/// What an independent reader — ffprobe, beside the ffmpeg the tests
/// drive — says about the first video stream: pixel format, transfer,
/// primaries, matrix.
async fn ffprobe_colour(bytes: &[u8]) -> String {
    let scratch = tempfile::tempdir().expect("scratch");
    let file = scratch.path().join("probe.mp4");
    tokio::fs::write(&file, bytes).await.expect("scratch file");
    let output = tokio::process::Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=pix_fmt,color_transfer,color_primaries,color_space",
            "-of",
            "default=noprint_wrappers=1",
        ])
        .arg(&file)
        .output()
        .await
        .expect("ffprobe runs");
    assert!(output.status.success(), "ffprobe reads the file");
    String::from_utf8_lossy(&output.stdout).into_owned()
}

/// An HDR upload is re-encoded even though its rate is within target, and
/// its rendition is tone-mapped SDR: 8-bit 4:2:0 BT.709, as the server's
/// own probe reads it off the SPS and as ffprobe reads it independently —
/// for PQ and for HLG alike.
///
/// An HDR upload is re-encoded to a rendition that is 8-bit 4:2:0 BT.709 SDR.
/// ´claim:media:an-hdr-upload-becomes-bt709-sdr´
#[sqlx::test(migrations = "../../migrations")]
async fn an_hdr_upload_is_tone_mapped_to_bt709_sdr(pool: PgPool) {
    let Some(ffmpeg) =
        tone_mapping_ffmpeg_or_skip("an_hdr_upload_is_tone_mapped_to_bt709_sdr").await
    else {
        return;
    };
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let caps = rig.media.caps_for(GalleryKind::Post);

    for (zscale_transfer, h273_code) in [("smpte2084", 16), ("arib-std-b67", 18)] {
        let original = hdr_original(&ffmpeg, zscale_transfer, h273_code).await;
        let arrived = api::media::process(&original, caps).expect("the fixture is admitted");
        assert!(
            api::media::transcode::within_target(
                arrived.width,
                arrived.height,
                arrived.duration_ms,
                arrived.bytes.len() as u64,
                caps.video_bytes as u64,
            ),
            "{zscale_transfer}: the rate alone would pass it through"
        );

        let uploaded = rig.upload(&token, &original).await;
        assert_eq!(
            uploaded["state"], "PROCESSING",
            "{zscale_transfer}: an HDR clip is outside the target: {uploaded}"
        );
        let id = uploaded["id"].as_str().expect("id").to_string();
        assert_eq!(rig.ingest(Some(&ffmpeg)).await, Settled::Ready);

        let ready = rig.media_attachment(&token, &id).await;
        assert_eq!(ready["state"], "READY", "{ready}");
        let key = ready["url"]
            .as_str()
            .and_then(|url| url.strip_prefix("https://media.example/bucket/"))
            .expect("an asset key")
            .to_string();
        let stored = rig.blobs.get(&key).await.expect("the rendition is stored");

        let probe = api::media::process(&stored, caps).expect("the rendition validates");
        let signal = api::media::video::probe(&stored)
            .expect("the rendition probes")
            .signal
            .expect("the rendition states its signal");
        assert_eq!(
            signal.transfer,
            api::media::video::Transfer::Sdr,
            "{zscale_transfer}: tone-mapped"
        );
        assert_eq!((signal.bit_depth, signal.chroma_420), (8, true));
        assert!(!probe.needs_transcode, "the rendition is within target");

        let described = ffprobe_colour(&stored).await;
        for line in [
            "pix_fmt=yuv420p",
            "color_transfer=bt709",
            "color_primaries=bt709",
            "color_space=bt709",
        ] {
            assert!(
                described.lines().any(|l| l == line),
                "{zscale_transfer}: ffprobe reads {line}: {described}"
            );
        }
        assert_eq!(rig.prepare_video_post(&token, &id).await, json!([]));
    }
}

/// An upload whose video alone is within target but whose audio is not
/// AAC still queues, and the ingest worker's fixed recipe turns its
/// audio into AAC while leaving the video copied — the widened
/// acceptance a fallback browser upload needs: its remux can leave
/// audio in whatever the browser produced (PCM, Opus, ...) even when the
/// video track itself needed no help.
///
/// A video whose audio alone is outside target still uploads as PROCESSING and settles with AAC audio.
/// ´claim:media:non-aac-audio-alone-still-queues-and-settles´
#[sqlx::test(migrations = "../../migrations")]
async fn non_aac_audio_alone_queues_and_settles_with_aac(pool: PgPool) {
    let Some(ffmpeg) = ffmpeg_or_skip("non_aac_audio_alone_queues_and_settles_with_aac").await
    else {
        return;
    };
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let caps = rig.media.caps_for(GalleryKind::Post);

    for audio_codec in ["pcm_s16le", "libopus"] {
        let original = non_aac_audio_original(&ffmpeg, audio_codec).await;
        let probe = api::media::video::probe(&original).expect("the fixture probes");
        assert!(
            api::media::transcode::within_target(
                probe.width,
                probe.height,
                probe.duration_ms,
                original.len() as u64,
                caps.video_bytes as u64,
            ),
            "{audio_codec}: the video alone is within target"
        );
        assert!(
            !probe.audio_aac,
            "{audio_codec}: this is exactly the non-AAC audio under test"
        );

        let uploaded = rig.upload(&token, &original).await;
        assert_eq!(
            uploaded["state"], "PROCESSING",
            "{audio_codec}: audio alone queues it: {uploaded}"
        );
        let id = uploaded["id"].as_str().expect("id").to_string();
        assert_eq!(rig.ingest(Some(&ffmpeg)).await, Settled::Ready);

        let ready = rig.media_attachment(&token, &id).await;
        assert_eq!(ready["state"], "READY", "{audio_codec}: {ready}");
        let key = ready["url"]
            .as_str()
            .and_then(|url| url.strip_prefix("https://media.example/bucket/"))
            .expect("an asset key")
            .to_string();
        let stored = rig.blobs.get(&key).await.expect("the rendition is stored");

        let rendition = api::media::video::probe(&stored).expect("the rendition probes");
        assert!(
            rendition.audio_aac,
            "{audio_codec}: the rendition's audio is AAC"
        );
        assert_eq!(
            (rendition.width, rendition.height),
            (probe.width, probe.height),
            "{audio_codec}: the video was copied, not rescaled"
        );

        let processed = api::media::process(&stored, caps).expect("the rendition validates");
        assert!(
            !processed.needs_transcode,
            "{audio_codec}: the rendition is within target"
        );

        assert_eq!(rig.prepare_video_post(&token, &id).await, json!([]));
    }
}

/// A clip within target is `READY` from the upload's own answer: the
/// probe the upload runs anyway is the whole cost, and the asset is
/// attachable at once. One outside it is `PROCESSING`, kept under the
/// ingest prefix, and refused by prepare at the field that named it.
///
/// An over-target video uploads as PROCESSING and prepare refuses it until its bytes are final.
/// ´claim:media:an-over-target-video-is-processing-until-final´
#[sqlx::test(migrations = "../../migrations")]
async fn an_over_target_upload_is_not_attachable_until_ready(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let lean = rig.upload(&token, &h264_movie(1080, 1920, 2_500)).await;
    assert_eq!(lean["state"], "READY", "within target: {lean}");
    assert!(lean["failureReason"].is_null());
    let lean_id = lean["id"].as_str().expect("id");
    assert_eq!(
        lean["url"],
        format!("https://media.example/bucket/{lean_id}.mp4")
    );

    let wide = rig.upload(&token, &h264_movie(2560, 1440, 2_500)).await;
    assert_eq!(
        wide["state"], "PROCESSING",
        "1440 on the short side: {wide}"
    );
    let wide_id = wide["id"].as_str().expect("id");
    assert!(
        rig.blobs
            .exists(&format!("ingest/{wide_id}.mp4"))
            .await
            .expect("head"),
        "the upload waits under the ingest prefix"
    );

    let refused = rig.prepare_video_post(&token, wide_id).await;
    assert_eq!(refused[0]["field"], json!(["attachments", "0", "mediaId"]));
    assert_eq!(refused[0]["message"], api::media::NOT_READY_MESSAGE);

    let staged: i64 = sqlx::query_scalar("SELECT count(*) FROM staged_writes")
        .fetch_one(&rig.pool)
        .await
        .expect("count");
    assert_eq!(staged, 0, "a refused prepare stages nothing");
}

/// `mediaAttachment` is how a client polls: the author reads its own
/// upload's state, and nobody else reads anything — an upload is not
/// public until a parent carries it.
///
/// Only the uploader can poll an asset's state.
/// ´claim:media:only-the-uploader-polls-an-asset´
#[sqlx::test(migrations = "../../migrations")]
async fn the_uploader_polls_its_own_asset_and_nobody_else_can(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    rig.seed_member("other", "other@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let other = rig.log_in("other@example.com").await;

    let wide = rig.upload(&token, &h264_movie(2560, 1440, 2_500)).await;
    let id = wide["id"].as_str().expect("id");

    assert_eq!(
        rig.media_attachment(&token, id).await["state"],
        "PROCESSING"
    );
    assert!(rig.media_attachment(&other, id).await.is_null());
    let anonymous = rig
        .gql(
            None,
            "query($id: UUID!) { mediaAttachment(id: $id) { id } }",
            json!({ "id": id }),
        )
        .await;
    assert!(anonymous["mediaAttachment"].is_null());
}

/// A retried upload of an over-target file is the asset it already made,
/// so one file never becomes two transcodes.
///
/// A retried over-target upload resolves to the asset it already produced.
/// ´claim:media:a-retried-over-target-upload-is-one-asset´
#[sqlx::test(migrations = "../../migrations")]
async fn a_retried_over_target_upload_is_the_same_asset(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let clip = h264_movie(2560, 1440, 2_500);
    let first = rig.upload(&token, &clip).await;
    let second = rig.upload(&token, &clip).await;
    assert_eq!(first["id"], second["id"]);

    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM media_attachments")
        .fetch_one(&rig.pool)
        .await
        .expect("count");
    assert_eq!(rows, 1);
}

/// The destination an upload names is the one its job is planned for: a
/// comment clip waiting to be re-encoded is claimed as a comment job, and
/// one that named no destination as a post's.
///
/// An over-target upload's ingest job carries the destination the upload named.
/// ´claim:media:an-ingest-job-knows-its-destination´
#[sqlx::test(migrations = "../../migrations")]
async fn an_ingest_job_carries_the_destination_its_upload_named(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let reply = rig
        .upload_for(&token, &h264_movie(2560, 1440, 2_500), "COMMENT")
        .await;
    assert_eq!(reply["state"], "PROCESSING");
    let post = rig.upload(&token, &h264_movie(1440, 2560, 2_500)).await;
    assert_eq!(post["state"], "PROCESSING");

    let first = postgres_store::media::claim_ingest(&rig.pool, 60.0)
        .await
        .expect("claim")
        .expect("a job");
    let second = postgres_store::media::claim_ingest(&rig.pool, 60.0)
        .await
        .expect("claim")
        .expect("a job");
    for job in [first, second] {
        let expected = if job.id.to_string() == reply["id"].as_str().expect("id") {
            postgres_store::media::MediaScale::Comment
        } else {
            postgres_store::media::MediaScale::Post
        };
        assert_eq!(job.scale, expected, "job {}", job.id);
    }
}

/// Without an encoder the job fails rather than hanging: the author reads
/// why, the upload's bytes are released, and — because a failed asset
/// holds its digest no longer — uploading the same file again is a fresh
/// attempt rather than the failure handed back.
///
/// A job that cannot run fails with a reason, and the same file can be uploaded again.
/// ´claim:media:a-failed-upload-says-why-and-can-be-retried´
#[sqlx::test(migrations = "../../migrations")]
async fn an_upload_the_server_cannot_encode_fails_with_a_reason(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let clip = h264_movie(2560, 1440, 2_500);
    let first = rig.upload(&token, &clip).await;
    let id = first["id"].as_str().expect("id");

    assert_eq!(
        rig.ingest(None).await,
        Settled::Failed(ingest::REASON_NO_ENCODER.into())
    );
    let polled = rig.media_attachment(&token, id).await;
    assert_eq!(polled["state"], "FAILED");
    assert_eq!(polled["failureReason"], ingest::REASON_NO_ENCODER);
    assert!(
        !rig.blobs
            .exists(&format!("ingest/{id}.mp4"))
            .await
            .expect("head"),
        "a failed upload's bytes are released"
    );

    let refused = rig.prepare_video_post(&token, id).await;
    assert!(
        refused[0]["message"]
            .as_str()
            .is_some_and(|m| m.contains(ingest::REASON_NO_ENCODER)),
        "prepare says why: {refused}"
    );

    let again = rig.upload(&token, &clip).await;
    assert_ne!(again["id"], first["id"], "a fresh attempt, not the failure");
    assert_eq!(again["state"], "PROCESSING");
    assert_eq!(
        rig.ingest(None).await,
        Settled::Failed(ingest::REASON_NO_ENCODER.into())
    );
    assert_eq!(rig.ingest(None).await, Settled::Idle);
}

/// A claim is a lease, not a lock held for the job's life: a worker that
/// died stops renewing, and the job is claimable again once the lease
/// lapses — which is how a restart picks up what was in flight. A job
/// that keeps dying is failed after its last attempt instead of being
/// retried forever.
///
/// An unrenewed claim lapses and the job is re-picked, up to its attempt limit.
/// ´claim:media:an-ingest-job-survives-its-worker´
#[sqlx::test(migrations = "../../migrations")]
async fn an_abandoned_job_is_picked_up_again_until_it_gives_up(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let id = rig.upload(&token, &h264_movie(2560, 1440, 2_500)).await["id"]
        .as_str()
        .expect("id")
        .to_string();

    for attempt in 1..=ingest::MAX_ATTEMPTS {
        let job = postgres_store::media::claim_ingest(&rig.pool, 0.0)
            .await
            .expect("claim")
            .expect("a worker that died holds a zero-second lease, lapsed by the next claim");
        assert_eq!(job.id.to_string(), id);
        assert_eq!(job.attempts, attempt);
    }

    let held = postgres_store::media::claim_ingest(&rig.pool, 60.0)
        .await
        .expect("claim");
    assert!(held.is_some());
    assert!(
        postgres_store::media::claim_ingest(&rig.pool, 60.0)
            .await
            .expect("claim")
            .is_none(),
        "a live lease keeps a second worker away"
    );
    sqlx::query("UPDATE media_attachments SET lease_until = now() - interval '1 second'")
        .execute(&rig.pool)
        .await
        .expect("lapse the lease");

    assert_eq!(
        rig.ingest(None).await,
        Settled::Failed(ingest::REASON_GAVE_UP.into())
    );
}

/// The lease and attempt counter a job's row carries.
async fn lease_of(pool: &PgPool, id: &str) -> (i32, bool) {
    sqlx::query_as::<_, (i32, bool)>(
        "SELECT attempts, lease_until IS NOT NULL FROM media_attachments WHERE id = $1::uuid",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .expect("the job's row")
}

/// A worker that stops mid-job hands the job back instead of leaving its
/// lease to lapse: the next process claims it at once, and the attempt
/// it was on is refunded — a deploy is not the file failing, and enough
/// restarts during one long encode must never fail an upload for good.
/// A stopping worker claims nothing new.
///
/// A stopping ingest worker claims nothing new and hands its job back at once, the attempt refunded.
/// ´claim:media:a-stopping-worker-hands-its-job-back´
#[sqlx::test(migrations = "../../migrations")]
async fn a_stopping_worker_hands_its_job_back(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let id = rig.upload(&token, &h264_movie(2560, 1440, 2_500)).await["id"]
        .as_str()
        .expect("id")
        .to_string();

    let stop = tokio_util::sync::CancellationToken::new();
    stop.cancel();
    tokio::time::timeout(
        Duration::from_secs(5),
        ingest::ingest_loop(
            rig.pool.clone(),
            rig.blobs.clone(),
            rig.media.clone(),
            None,
            stop,
            Duration::from_secs(20),
        ),
    )
    .await
    .expect("a stopped worker returns at once");
    assert_eq!(
        lease_of(&rig.pool, &id).await,
        (0, false),
        "nothing was claimed"
    );

    let job = postgres_store::media::claim_ingest(&rig.pool, 60.0)
        .await
        .expect("claim")
        .expect("the waiting job");
    assert_eq!(job.attempts, 1);
    postgres_store::media::hand_back_ingest(&rig.pool, job.id)
        .await
        .expect("hand back");
    let again = postgres_store::media::claim_ingest(&rig.pool, 60.0)
        .await
        .expect("claim")
        .expect("claimable at once, inside what was a live lease");
    assert_eq!(again.id, job.id);
    assert_eq!(again.attempts, 1, "the interrupted attempt was refunded");

    let Some(ffmpeg) = ffmpeg_or_skip("a_stopping_worker_hands_its_job_back").await else {
        return;
    };
    sqlx::query("UPDATE media_attachments SET lease_until = NULL, attempts = 0")
        .execute(&rig.pool)
        .await
        .expect("release the manual claim");
    let settled = ingest::ingest_once_until(
        &rig.pool,
        rig.blobs.as_ref(),
        &rig.media,
        Some(&ffmpeg),
        rig.settings(),
        std::future::ready(()),
    )
    .await
    .expect("an ingest pass");
    assert_eq!(settled, Settled::HandedBack);
    assert_eq!(
        lease_of(&rig.pool, &id).await,
        (0, false),
        "handed back, refunded"
    );
    let polled = rig.media_attachment(&token, &id).await;
    assert_eq!(polled["state"], "PROCESSING", "still the queue's");
}

/// The whole re-encode, with a real encoder: a 1440p camera original
/// becomes a 1080p rendition, H.264 + AAC, fast-start, carrying none of
/// the source's metadata; the published digest is the digest of the
/// bytes the store now serves; the original is gone; and the asset is
/// attachable. A retried upload of the same original then resolves to
/// the finished asset rather than to a second transcode.
///
/// The rendition is the only bytes a re-encoded asset serves, and its digest is theirs.
/// ´claim:media:a-rendition-is-the-witnessed-bytes´
#[sqlx::test(migrations = "../../migrations")]
async fn an_over_target_upload_is_re_encoded_to_the_target(pool: PgPool) {
    let Some(ffmpeg) = ffmpeg_or_skip("an_over_target_upload_is_re_encoded_to_the_target").await
    else {
        return;
    };
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let original = camera_original(&ffmpeg).await;
    let uploaded = rig.upload(&token, &original).await;
    assert_eq!(uploaded["state"], "PROCESSING");
    let id = uploaded["id"].as_str().expect("id").to_string();
    let arrived_digest = uploaded["digest"].clone();

    assert_eq!(rig.ingest(Some(&ffmpeg)).await, Settled::Ready);

    let ready = rig.media_attachment(&token, &id).await;
    assert_eq!(ready["state"], "READY", "{ready}");
    assert_ne!(
        ready["digest"], arrived_digest,
        "the rendition has its own digest"
    );
    assert_eq!(ready["options"]["aspectRatio"], "16:9");

    let key = ready["url"]
        .as_str()
        .and_then(|url| url.strip_prefix("https://media.example/bucket/"))
        .expect("an asset key")
        .to_string();
    let stored = rig.blobs.get(&key).await.expect("the rendition is stored");
    assert_eq!(
        ready["digest"].as_str().map(str::to_string),
        Some(hex::encode(Sha256::digest(&stored))),
        "the published digest is the digest of the served bytes"
    );
    assert_eq!(ready["sizeBytes"].as_i64(), Some(stored.len() as i64));
    assert!(
        !rig.blobs
            .exists(&format!("ingest/{id}.mp4"))
            .await
            .expect("head"),
        "the original is discarded"
    );

    let probe = api::media::process(&stored, rig.media.caps_for(GalleryKind::Post))
        .expect("the rendition validates");
    assert_eq!((probe.width, probe.height), (1920, 1080));
    assert!(!probe.needs_transcode, "the rendition is within target");
    assert_eq!(probe.bytes, stored, "nothing left for the strip to remove");
    let title = b"grandmas-house";
    assert!(!stored.windows(title.len()).any(|w| w == title));
    let at = |fourcc: &[u8; 4]| {
        stored
            .windows(4)
            .position(|w| w == fourcc)
            .expect("an MP4 box")
    };
    assert!(
        at(b"moov") < at(b"mdat"),
        "fast-start: the movie header leads the media"
    );

    let accepted = rig.prepare_video_post(&token, &id).await;
    assert_eq!(accepted, json!([]), "a ready asset is attachable");

    let retried = rig.upload(&token, &original).await;
    assert_eq!(retried["id"].as_str(), Some(id.as_str()));
    assert_eq!(retried["state"], "READY");
    assert_eq!(rig.ingest(Some(&ffmpeg)).await, Settled::Idle);
}

/// A file ffmpeg cannot decode fails with the author-facing reason, not
/// the encoder's own words — the probe accepted the header, and only the
/// encode finds out the samples are not a picture.
///
/// An upload ffmpeg refuses fails with a reason worded for its author.
/// ´claim:media:an-undecodable-upload-fails-in-the-authors-words´
#[sqlx::test(migrations = "../../migrations")]
async fn an_upload_ffmpeg_refuses_fails_in_the_authors_words(pool: PgPool) {
    let Some(ffmpeg) = ffmpeg_or_skip("an_upload_ffmpeg_refuses_fails_in_the_authors_words").await
    else {
        return;
    };
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let id = rig.upload(&token, &h264_movie(2560, 1440, 2_500)).await["id"]
        .as_str()
        .expect("id")
        .to_string();
    assert_eq!(
        rig.ingest(Some(&ffmpeg)).await,
        Settled::Failed(ingest::REASON_DID_NOT_ENCODE.into())
    );
    assert_eq!(rig.media_attachment(&token, &id).await["state"], "FAILED");
}

/// The ruling this pins: an author reposting media from their own earlier
/// post is never refused, whichever way the media comes back. The same
/// bytes are the same asset, attached again. A re-pick that arrives as
/// different bytes but re-encodes to the held clip — what a phone that
/// re-encodes every pick produces — merges into it, and the id its upload
/// was handed then reads, attaches and serves as that clip. Three landed
/// posts, one asset, every gallery serving it; and the sweep collects only
/// the upload that merged, never the clip the posts stand on.
///
/// The merge itself is driven here by the two statements the ingest
/// worker's settle runs, so the contract is pinned without an encoder;
/// the worker's own path is pinned with one below.
///
/// Media an author already posted attaches to a new post of theirs without refusal, whether it comes back as the same bytes or as an upload that re-encodes to them.
/// ´claim:media:reusing-own-posted-media-never-refuses´
#[sqlx::test(migrations = "../../migrations")]
async fn a_clip_from_an_earlier_post_posts_again(pool: PgPool) {
    let rig = Rig::new(pool);
    let (author, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let clip = h264_movie(1080, 1920, 2_500);
    let first = rig.upload(&token, &clip).await;
    assert_eq!(first["state"], "READY", "within target: {first}");
    let held = first["id"].as_str().expect("id").to_string();
    let first_post = rig.land_video_post(&token, &key, &held).await;

    let again = rig.upload(&token, &clip).await;
    assert_eq!(again["id"], first["id"], "the author's bytes are one asset");
    let second_post = rig.land_video_post(&token, &key, &held).await;

    let repick = rig.upload(&token, &h264_movie(2560, 1440, 2_500)).await;
    assert_eq!(repick["state"], "PROCESSING", "{repick}");
    let repick_id = repick["id"].as_str().expect("id").to_string();
    let job = postgres_store::media::claim_ingest(&rig.pool, 60.0)
        .await
        .expect("claim")
        .expect("the re-pick's job");
    assert_eq!(job.id.to_string(), repick_id);
    let held_row = postgres_store::media::by_id(&rig.pool, held.parse().expect("uuid"))
        .await
        .expect("read")
        .expect("the held clip");
    let collided = postgres_store::media::finish_ingest(
        &rig.pool,
        job.id,
        postgres_store::media::Rendition {
            digest: &held_row.digest,
            storage_key: "rendition.mp4",
            size_bytes: 1,
            options: &json!({ "v": 1 }),
        },
    )
    .await;
    assert!(
        matches!(&collided, Err(sqlx::Error::Database(e)) if e.is_unique_violation()),
        "a rendition that is the held clip collides with it: {collided:?}"
    );
    let merged = postgres_store::media::merge_ingest(&rig.pool, job.id, author, &held_row.digest)
        .await
        .expect("merge")
        .expect("there is a held clip to merge into");
    assert_eq!(merged.to_string(), held);

    let polled = rig.media_attachment(&token, &repick_id).await;
    assert_eq!(polled["state"], "READY", "{polled}");
    assert_eq!(
        polled["url"], first["url"],
        "the upload reads as the held clip"
    );
    assert_eq!(
        polled["id"],
        repick_id.as_str(),
        "under the id it was asked by"
    );
    assert_eq!(
        polled["uploadDigest"], repick["uploadDigest"],
        "with the bytes that upload sent, not the held clip's"
    );
    assert_ne!(polled["uploadDigest"], first["uploadDigest"]);
    let manifest = rig.prepared_manifest(&token, &repick_id).await;
    assert_eq!(
        Some(hex::encode(manifest[0].digest)),
        first["digest"].as_str().map(str::to_string),
        "the manifest witnesses the rendition the post serves"
    );
    assert_eq!(
        manifest[0].upload_digest.map(hex::encode),
        repick["uploadDigest"].as_str().map(str::to_string),
        "beside the bytes this upload sent"
    );
    let third_post = rig.land_video_post(&token, &key, &repick_id).await;

    for post in [&first_post, &second_post, &third_post] {
        let gallery = rig.gallery_of(post).await;
        assert_eq!(gallery[0]["id"], held.as_str(), "{post}: {gallery}");
        assert_eq!(gallery[0]["state"], "READY");
        let object = gallery[0]["url"]
            .as_str()
            .and_then(|url| url.strip_prefix("https://media.example/bucket/"))
            .expect("an asset key");
        assert!(
            rig.blobs.exists(object).await.expect("head"),
            "{post}: the clip it serves is stored"
        );
    }

    let swept: Vec<Uuid> = postgres_store::media::sweep_orphans(&rig.pool, 0.0, 100)
        .await
        .expect("sweep")
        .iter()
        .map(|a| a.id)
        .collect();
    assert_eq!(
        swept,
        vec![job.id],
        "only the merged upload is unreferenced; the clip stands on three posts"
    );
    assert!(
        postgres_store::media::by_id(&rig.pool, held_row.id)
            .await
            .expect("read")
            .is_some()
    );
}

/// The echo a device verifies before it attaches anything: the upload
/// answers with the digest of the bytes as they arrived, after the
/// server's strip, which for a clip that carries nothing to strip is the
/// hash of exactly the bytes sent.
///
/// The upload answers with the upload digest of the bytes it was sent, which a device compares against its own hash.
/// ´claim:media:the-upload-echoes-the-upload-digest´
#[sqlx::test(migrations = "../../migrations")]
async fn the_upload_echo_returns_the_upload_digest_the_device_computed(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    for clip in [h264_movie(1080, 1920, 2_500), h264_movie(2560, 1440, 2_500)] {
        let device = hex::encode(Sha256::digest(&clip));
        let uploaded = rig.upload(&token, &clip).await;
        assert_eq!(uploaded["uploadDigest"], device.as_str(), "{uploaded}");
        assert_eq!(
            uploaded["digest"],
            device.as_str(),
            "before any re-encode the two digests are one"
        );
    }
}

/// A retried upload of a file the server already re-encoded is handed
/// that asset, READY under its rendition — and its echo is still the
/// digest of the bytes the device sent, never the rendition's. Echoing
/// `digest` would make a legitimate retry look like a server that
/// recorded other bytes. The manifest a post naming it then witnesses
/// both: the rendition served beside the bytes sent.
///
/// A retried upload resolving to a re-encoded asset echoes the upload digest of the bytes sent, not the rendition, and the manifest carries both.
/// ´claim:media:a-retry-echoes-the-upload-digest-not-the-rendition´
#[sqlx::test(migrations = "../../migrations")]
async fn a_retried_upload_resolving_to_a_transcoded_asset_echoes_the_upload_digest_not_the_rendition(
    pool: PgPool,
) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let clip = h264_movie(2560, 1440, 2_500);
    let device = hex::encode(Sha256::digest(&clip));
    let first = rig.upload(&token, &clip).await;
    assert_eq!(first["state"], "PROCESSING", "{first}");
    let id = first["id"].as_str().expect("id").to_string();
    let job = postgres_store::media::claim_ingest(&rig.pool, 60.0)
        .await
        .expect("claim")
        .expect("the upload's job");
    let rendition = [0xAB; 32];
    postgres_store::media::finish_ingest(
        &rig.pool,
        job.id,
        postgres_store::media::Rendition {
            digest: &rendition,
            storage_key: "rendition.mp4",
            size_bytes: 1,
            options: &json!({ "v": 1 }),
        },
    )
    .await
    .expect("settles")
    .expect("the job's row");

    let retried = rig.upload(&token, &clip).await;
    assert_eq!(retried["id"].as_str(), Some(id.as_str()), "{retried}");
    assert_eq!(retried["state"], "READY");
    assert_eq!(retried["digest"], hex::encode(rendition).as_str());
    assert_eq!(
        retried["uploadDigest"],
        device.as_str(),
        "the echo is the bytes sent, not the rendition"
    );

    let manifest = rig.prepared_manifest(&token, &id).await;
    assert_eq!(manifest[0].digest, rendition, "the rendition served");
    assert_eq!(
        manifest[0].upload_digest.map(hex::encode),
        Some(device),
        "beside the upload digest of the bytes sent"
    );
}

/// An upload that merged is a reference to its asset: the sweep leaves the
/// asset standing while the upload's id could still be attached, even
/// with no post carrying it, and takes it on the pass after the upload
/// itself ages out. A merge with nothing held to merge into changes
/// nothing and says so.
///
/// An asset an upload merged into is not swept while that upload stands.
/// ´claim:media:a-merged-into-asset-outlives-the-upload´
#[sqlx::test(migrations = "../../migrations")]
async fn an_asset_is_not_swept_while_a_merged_upload_names_it(pool: PgPool) {
    let rig = Rig::new(pool);
    let (author, _) = rig.seed_member("author", "author@example.com").await;
    let options = json!({ "v": 1, "aspect_ratio": "9:16", "duration_ms": 2_500 });

    let held = Uuid::new_v4();
    postgres_store::media::insert(
        &rig.pool,
        held,
        author,
        &[5; 32],
        "sha256",
        &format!("{held}.mp4"),
        "video/mp4",
        1024,
        &options,
        postgres_store::media::MediaScale::Post,
    )
    .await
    .expect("the held clip");
    let upload = Uuid::new_v4();
    postgres_store::media::insert_processing(
        &rig.pool,
        upload,
        author,
        &[6; 32],
        "sha256",
        &format!("ingest/{upload}.mp4"),
        "video/mp4",
        4096,
        &options,
        postgres_store::media::MediaScale::Post,
    )
    .await
    .expect("the upload");

    assert_eq!(
        postgres_store::media::merge_ingest(&rig.pool, upload, author, &[7; 32])
            .await
            .expect("merge"),
        None,
        "no held asset has these bytes"
    );
    assert_eq!(
        postgres_store::media::merge_ingest(&rig.pool, upload, author, &[5; 32])
            .await
            .expect("merge"),
        Some(held)
    );

    let first: Vec<Uuid> = postgres_store::media::sweep_orphans(&rig.pool, 0.0, 100)
        .await
        .expect("sweep")
        .iter()
        .map(|a| a.id)
        .collect();
    assert_eq!(first, vec![upload], "the merged upload names the clip");
    let second: Vec<Uuid> = postgres_store::media::sweep_orphans(&rig.pool, 0.0, 100)
        .await
        .expect("sweep")
        .iter()
        .map(|a| a.id)
        .collect();
    assert_eq!(
        second,
        vec![held],
        "with nothing naming it, it is an orphan"
    );
}

/// The same clip twice from a phone, as the worker meets it: two uploads
/// that differ only in how their container is laid out, both queued for
/// their audio, re-encoded to one rendition. The second settles by merging
/// into the first — its original released, its id reading as the first
/// clip under its own id and upload digest, a retry of its file handed
/// that clip without another encode — and a post attaching it is accepted,
/// witnessing the first clip's rendition beside the second upload's bytes.
/// The second upload's digest is read off its own echo — the bytes as they
/// arrived after the server's strip, since ffmpeg's remux writes tags a
/// device strip would have dropped first.
///
/// A re-encode whose rendition is a clip its author already holds merges into that clip.
/// ´claim:media:a-matching-re-encode-merges´
#[sqlx::test(migrations = "../../migrations")]
async fn a_re_encode_that_matches_a_held_clip_merges_into_it(pool: PgPool) {
    let Some(ffmpeg) = ffmpeg_or_skip("a_re_encode_that_matches_a_held_clip_merges_into_it").await
    else {
        return;
    };
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let original = non_aac_audio_original(&ffmpeg, "pcm_s16le").await;
    let relaid = fast_start_remux(&ffmpeg, &original).await;
    assert_ne!(original, relaid, "the two picks arrive as different bytes");

    let first = rig.upload(&token, &original).await;
    assert_eq!(first["state"], "PROCESSING", "{first}");
    let held = first["id"].as_str().expect("id").to_string();
    assert_eq!(rig.ingest(Some(&ffmpeg)).await, Settled::Ready);

    let second = rig.upload(&token, &relaid).await;
    assert_eq!(second["state"], "PROCESSING", "{second}");
    let second_id = second["id"].as_str().expect("id").to_string();
    assert_ne!(second_id, held, "not yet known to be the same clip");
    assert_eq!(
        rig.ingest(Some(&ffmpeg)).await,
        Settled::Merged(held.parse().expect("uuid"))
    );
    assert!(
        !rig.blobs
            .exists(&format!("ingest/{second_id}.mp4"))
            .await
            .expect("head"),
        "the merged upload's original is released"
    );

    let sent = second["uploadDigest"]
        .as_str()
        .expect("the echo")
        .to_string();
    assert_ne!(sent, echo_of(&first), "two uploads, two upload digests");
    let polled = rig.media_attachment(&token, &second_id).await;
    assert_eq!(polled["state"], "READY", "{polled}");
    assert_eq!(
        polled["id"],
        second_id.as_str(),
        "under the id it was asked by"
    );
    let held_clip = rig.media_attachment(&token, &held).await;
    assert_eq!(held_clip["uploadDigest"], first["uploadDigest"]);
    assert_eq!(
        polled["digest"], held_clip["digest"],
        "reading as the held clip"
    );
    assert_eq!(
        polled["uploadDigest"],
        sent.as_str(),
        "with its own upload digest"
    );

    let retried = rig.upload(&token, &relaid).await;
    assert_eq!(
        retried["id"],
        second_id.as_str(),
        "a retry is handed its upload"
    );
    assert_eq!(
        retried["digest"], held_clip["digest"],
        "which reads as the clip"
    );
    assert_eq!(retried["uploadDigest"], sent.as_str());
    assert_eq!(rig.ingest(Some(&ffmpeg)).await, Settled::Idle);

    assert_eq!(rig.prepare_video_post(&token, &second_id).await, json!([]));
    let manifest = rig.prepared_manifest(&token, &second_id).await;
    assert_eq!(
        Some(hex::encode(manifest[0].digest)),
        held_clip["digest"].as_str().map(str::to_string)
    );
    assert_eq!(manifest[0].upload_digest.map(hex::encode), Some(sent));
}

/// The same movie with its header moved ahead of its media — a stream
/// copy, so every sample is untouched and only the container's layout
/// differs, the way two exports of one clip differ.
async fn fast_start_remux(ffmpeg: &Ffmpeg, bytes: &[u8]) -> Vec<u8> {
    let scratch = tempfile::tempdir().expect("scratch");
    let input = scratch.path().join("in.mp4");
    let out = scratch.path().join("out.mp4");
    tokio::fs::write(&input, bytes).await.expect("scratch file");
    let status = tokio::process::Command::new(ffmpeg.program())
        .args(["-nostdin", "-loglevel", "error", "-y", "-i"])
        .arg(&input)
        .args(["-c", "copy", "-movflags", "+faststart"])
        .arg(&out)
        .status()
        .await
        .expect("ffmpeg runs");
    assert!(status.success(), "the remux runs");
    tokio::fs::read(&out).await.expect("the remux")
}
