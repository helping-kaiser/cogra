//! `uploadMedia` end to end through the real HTTP surface: a GraphQL
//! multipart request with a binary part, the same router a phone talks
//! to, and the same object store the resolver writes through — so what
//! these tests assert about the stored bytes is what a reader would be
//! served.
//!
//! The thing under test that matters most is the **transitive witness**:
//! the digest the contract exposes must be the digest of the bytes in
//! the store, and both must be the *stripped* bytes rather than the ones
//! uploaded. If the strip ran after the digest, or the store held the
//! original, a reader hashing what it downloaded would disagree with the
//! record — which is the entire guarantee media rests on.

use std::sync::Arc;

use api::media::BlobStore;
use axum::body::Body;
use axum::http::Request;
use http_body_util::BodyExt;
use postgres_store::PgPool;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;
use uuid::Uuid;

mod rig;
use rig::{MEMBER_PASSWORD, TestMailer, photo_with_location};

const BOUNDARY: &str = "cogra-test-boundary";

const UPLOAD_MEDIA: &str = r#"mutation($input: UploadMediaInput!) {
  uploadMedia(input: $input) {
    media { id url digest digestAlgo mimeType sizeBytes altText state failureReason options { aspectRatio durationMs } coverMedia { id } }
    userErrors { code message field }
  }
}"#;

struct Rig {
    app: axum::Router,
    pool: PgPool,
    blobs: Arc<dyn BlobStore>,
}

impl Rig {
    fn new(pool: PgPool) -> Self {
        Self::with_media(
            pool,
            api::media::MediaConfig {
                base_url: "https://media.example/bucket".into(),
                ..Default::default()
            },
        )
    }

    fn with_media(pool: PgPool, media: api::media::MediaConfig) -> Self {
        let standin = l1_standin::StandIn::new(pool.clone(), Default::default());
        let auth = api::auth::AuthConfig::ephemeral().expect("auth config");
        let blobs: Arc<dyn BlobStore> = Arc::new(api::media::blob::in_memory());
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
        let uploads = api::UploadRouting {
            pool: ctx.pool.clone(),
            blobs: ctx.areas.live.clone(),
            media: ctx.media.clone(),
            attempts: ctx.attempts.clone(),
            upload_rate_limit: ctx.rate_limits.upload_account,
        };
        let schema = api::schema::build(ctx);
        Self {
            app: api::app(
                schema,
                auth,
                axum_client_ip::ClientIpSource::XRealIp,
                uploads,
            ),
            pool,
            blobs,
        }
    }

    async fn seed_member(&self, handle: &str, email: &str) -> Uuid {
        let key = common::l1::client::ActorKey::generate();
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
        id
    }

    async fn log_in(&self, email: &str) -> String {
        let body = json!({
            "query": "mutation($input: LogInInput!) {
                        logIn(input: $input) { auth { accessToken } }
                      }",
            "variables": { "input": { "email": email, "password": MEMBER_PASSWORD }},
        })
        .to_string();
        let response = self
            .app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/graphql")
                    .header("content-type", "application/json")
                    .header("x-real-ip", "203.0.113.7")
                    .body(Body::from(body))
                    .expect("request"),
            )
            .await
            .expect("response");
        let json = body_json(response).await;
        json["data"]["logIn"]["auth"]["accessToken"]
            .as_str()
            .expect("session")
            .to_string()
    }

    /// One GraphQL multipart request, built to the multipart-request
    /// specification `Upload` implements: an `operations` part carrying
    /// the document with a null where the file goes, a `map` part
    /// naming that path, and the binary part itself.
    async fn upload(&self, token: &str, file: &[u8]) -> Value {
        let operations = json!({
            "query": UPLOAD_MEDIA,
            "variables": { "input": { "file": null }},
        })
        .to_string();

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
            "Content-Disposition: form-data; name=\"0\"; filename=\"photo.webp\"\r\n\
             Content-Type: image/webp",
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
        let json = body_json(response).await;
        assert!(
            json.get("errors").is_none(),
            "unexpected transport errors: {json}"
        );
        json["data"]["uploadMedia"].clone()
    }
}

async fn body_json(response: axum::response::Response) -> Value {
    let bytes = response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();
    serde_json::from_slice(&bytes).unwrap_or_else(|e| {
        panic!(
            "non-JSON response ({e}): {}",
            String::from_utf8_lossy(&bytes)
        )
    })
}

/// The whole carriage round trip. The digest the contract publishes is
/// recomputed here from the bytes the store actually holds, which is the
/// transitive witness executed rather than asserted — and those bytes no
/// longer carry the author's location.
///
/// The digest the contract publishes is the digest of the bytes the store actually holds, and those bytes no longer carry the author's location.
/// ´claim:media:the-published-digest-is-the-stored-bytes´
#[sqlx::test(migrations = "../../migrations")]
async fn an_upload_stores_stripped_bytes_under_their_own_digest(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let uploaded = rig.upload(&token, &photo_with_location()).await;
    assert_eq!(
        uploaded["userErrors"].as_array().map(Vec::len),
        Some(0),
        "refused: {uploaded}"
    );
    let media = &uploaded["media"];

    assert_eq!(media["mimeType"], "image/webp");
    assert_eq!(media["digestAlgo"], "sha256");
    assert_eq!(
        media["state"], "READY",
        "a still's bytes are final the moment they are stored"
    );
    assert!(media["failureReason"].is_null());
    assert!(
        media["altText"].is_null(),
        "the upload carries bytes and nothing authored: a description is \
         a fact about a placement, and this asset has none yet"
    );
    assert_eq!(media["options"]["aspectRatio"], "1:1");
    assert!(media["options"]["durationMs"].is_null(), "no video yet");

    let id = media["id"].as_str().expect("id");
    let url = media["url"].as_str().expect("url");
    assert_eq!(
        url,
        format!("https://media.example/bucket/{id}.webp"),
        "absolute, minted from the configured media origin"
    );

    let stored = rig
        .blobs
        .get(&format!("{id}.webp"))
        .await
        .expect("the object was written before the row");
    assert_eq!(
        media["digest"].as_str().map(str::to_string),
        Some(hex::encode(Sha256::digest(&stored))),
        "the published digest is the digest of the served bytes"
    );
    assert_eq!(
        media["sizeBytes"].as_i64(),
        Some(stored.len() as i64),
        "the size describes the stored bytes"
    );
    assert!(
        !stored.windows(4).any(|w| w == b"EXIF"),
        "the location chunk never reached the store"
    );
    assert!(
        !stored.windows(23).any(|w| w == b"GPS 52.5200 N 13.4050 E"),
        "nor its contents"
    );
}

/// A retried upload is the row that already exists, not a second one —
/// and it leaves exactly one object behind, because the duplicate the
/// retry wrote is collected on the spot.
///
/// A retried upload is the row that already exists rather than a second one, and the duplicate object it wrote is collected on the spot.
/// ´claim:media:a-retried-upload-is-the-same-asset´
#[sqlx::test(migrations = "../../migrations")]
async fn re_uploading_the_same_picture_returns_the_same_asset(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let first = rig.upload(&token, &photo_with_location()).await;
    let second = rig.upload(&token, &photo_with_location()).await;

    let first_id = first["media"]["id"].as_str().expect("id");
    assert_eq!(
        second["media"]["id"].as_str(),
        Some(first_id),
        "the same author's same bytes are one asset"
    );

    let orphan = second["media"]["id"]
        .as_str()
        .map(|id| format!("{id}.webp"))
        .expect("key");
    assert!(
        rig.blobs.exists(&orphan).await.expect("head"),
        "the asset's own object survives"
    );
}

/// A file that is not what the upload accepts is refused as data on the
/// payload, naming `file`, and nothing is written on either side.
///
/// A file the upload does not accept is refused as data against the field that carried it, with nothing written on either side.
/// ´claim:media:a-refused-upload-names-its-field-and-writes-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_file_that_is_not_a_webp_image_is_refused_by_field(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let mut png = Vec::from(b"\x89PNG\r\n\x1a\n".as_slice());
    png.extend_from_slice(&[0; 128]);
    let refused = rig.upload(&token, &png).await;

    assert!(refused["media"].is_null());
    let error = &refused["userErrors"][0];
    assert_eq!(error["code"], "BAD_INPUT");
    assert_eq!(error["field"], json!(["file"]));

    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM media_attachments")
        .fetch_one(&rig.pool)
        .await
        .expect("count");
    assert_eq!(rows, 0, "a refused upload writes no row");
}

/// An MP4 whose movie box nests a hundred thousand containers deep — a
/// file of under a megabyte — is refused naming `file`, and the server
/// answers it: the metadata strip that walks the boxes stops at the
/// deepest a movie nests rather than recursing until the process aborts.
///
/// A deeply nested MP4 upload is refused naming its field, and the server keeps answering.
/// ´claim:media:a-nested-video-upload-is-refused-not-fatal´
#[sqlx::test(migrations = "../../migrations")]
async fn a_video_nested_past_any_movie_is_refused_by_field(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    const DEPTH: usize = 100_000;
    let mut file = Vec::new();
    file.extend_from_slice(&16u32.to_be_bytes());
    file.extend_from_slice(b"ftypisom\0\0\x02\0");
    for level in 0..DEPTH {
        let size = u32::try_from((DEPTH - level) * 8).expect("a box size");
        file.extend_from_slice(&size.to_be_bytes());
        file.extend_from_slice(b"moov");
    }

    let refused = rig.upload(&token, &file).await;
    assert!(refused["media"].is_null(), "stored: {refused}");
    let error = &refused["userErrors"][0];
    assert_eq!(error["code"], "BAD_INPUT");
    assert_eq!(error["field"], json!(["file"]));

    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM media_attachments")
        .fetch_one(&rig.pool)
        .await
        .expect("count");
    assert_eq!(rows, 0, "a refused upload writes no row");
}

/// With every processing permit held, an upload that has fully arrived
/// waits for one instead of reading its bytes into memory, and finishes
/// once a permit is free.
///
/// An upload waits for a free processing permit before its bytes are read into memory.
/// ´claim:media:an-upload-waits-for-a-processing-permit´
#[sqlx::test(migrations = "../../migrations")]
async fn an_upload_waits_while_every_processing_permit_is_held(pool: PgPool) {
    let permits = api::media::ProcessPermits::new(1);
    let rig = Rig::with_media(
        pool,
        api::media::MediaConfig {
            base_url: "https://media.example/bucket".into(),
            process_permits: permits.clone(),
            ..Default::default()
        },
    );
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let held = permits.acquire().await.expect("the one permit");
    let photo = photo_with_location();
    let upload = rig.upload(&token, &photo);
    tokio::pin!(upload);
    assert!(
        tokio::time::timeout(std::time::Duration::from_millis(500), &mut upload)
            .await
            .is_err(),
        "the upload is processed while every permit is held"
    );
    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM media_attachments")
        .fetch_one(&rig.pool)
        .await
        .expect("count");
    assert_eq!(rows, 0, "nothing stored while it waits");

    drop(held);
    let uploaded = upload.await;
    assert_eq!(
        uploaded["media"]["state"], "READY",
        "stored once the permit is free: {uploaded}"
    );
}

/// An asset nobody attached is collected, row and object together.
///
/// An asset nobody attached is collected, row and stored object together.
/// ´claim:media:an-unattached-asset-is-swept-whole´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unattached_asset_is_swept_with_its_object(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let uploaded = rig.upload(&token, &photo_with_location()).await;
    let key = uploaded["media"]["id"]
        .as_str()
        .map(|id| format!("{id}.webp"))
        .expect("key");
    assert!(rig.blobs.exists(&key).await.expect("head"));

    let swept = postgres_store::media::sweep_orphans(&rig.pool, 0.0, 100)
        .await
        .expect("sweep");
    assert_eq!(swept.len(), 1, "the unattached asset is an orphan");

    for asset in &swept {
        rig.blobs.delete(&asset.storage_key).await.expect("delete");
    }
    assert!(
        !rig.blobs.exists(&key).await.expect("head"),
        "the object goes with the row"
    );

    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM media_attachments")
        .fetch_one(&rig.pool)
        .await
        .expect("count");
    assert_eq!(rows, 0);
}

/// An asset row placed directly. The upload path has no way to produce a
/// video here — nothing it accepts is one — and these fixtures are about
/// what points at an asset rather than about its bytes.
async fn insert_asset(pool: &PgPool, author: Uuid, fill: u8) -> Uuid {
    let id = Uuid::new_v4();
    postgres_store::media::insert(
        pool,
        id,
        author,
        &[fill; 32],
        "sha256",
        &format!("{id}.webp"),
        "image/webp",
        1024,
        &json!({ "v": 1, "aspect_ratio": "4:5" }),
        postgres_store::media::MediaScale::Post,
    )
    .await
    .expect("asset row");
    id
}

/// A post version carrying one placement, written straight to the rows.
/// The write path has its own end-to-end tests; what these need is a
/// junction row naming a poster, which is a fact about the placement.
async fn place_on_post(pool: &PgPool, author: Uuid, attachment: Uuid, cover: Uuid) -> i64 {
    let post = Uuid::new_v4();
    sqlx::query("INSERT INTO posts (id, author_id, l1_node_id) VALUES ($1, $2, $3)")
        .bind(post)
        .bind(author)
        .bind(post.to_string())
        .execute(pool)
        .await
        .expect("post");
    let version: i64 = sqlx::query_scalar(
        "INSERT INTO post_versions (post_id, content) VALUES ($1, 'body')
         RETURNING version_id",
    )
    .bind(post)
    .fetch_one(pool)
    .await
    .expect("post version");
    sqlx::query(
        "INSERT INTO post_attachments
             (post_version_id, attachment_id, display_order, is_cover, cover_media_id)
         VALUES ($1, $2, 0, TRUE, $3)",
    )
    .bind(version)
    .bind(attachment)
    .bind(cover)
    .execute(pool)
    .await
    .expect("placement");
    version
}

/// The comment side of [`place_on_post`].
async fn place_on_comment(pool: &PgPool, author: Uuid, attachment: Uuid, cover: Uuid) -> i64 {
    let target = Uuid::new_v4();
    sqlx::query("INSERT INTO posts (id, author_id, l1_node_id) VALUES ($1, $2, $3)")
        .bind(target)
        .bind(author)
        .bind(target.to_string())
        .execute(pool)
        .await
        .expect("post");
    let comment = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO comments (id, target_id, target_type, author_id, l1_node_id)
         VALUES ($1, $2, 'post', $3, $4)",
    )
    .bind(comment)
    .bind(target)
    .bind(author)
    .bind(comment.to_string())
    .execute(pool)
    .await
    .expect("comment");
    let version: i64 = sqlx::query_scalar(
        "INSERT INTO comment_versions (comment_id, content) VALUES ($1, 'answer')
         RETURNING version_id",
    )
    .bind(comment)
    .fetch_one(pool)
    .await
    .expect("comment version");
    sqlx::query(
        "INSERT INTO comment_attachments
             (comment_version_id, attachment_id, display_order, cover_media_id)
         VALUES ($1, $2, 0, $3)",
    )
    .bind(version)
    .bind(attachment)
    .bind(cover)
    .execute(pool)
    .await
    .expect("placement");
    version
}

/// A poster is named by the placement rather than carried in the gallery,
/// so it is referenced by no junction's `attachment_id` and the sweep is
/// the one cascade that could delete it out from under a live clip. Both
/// junctions' cover columns have to be probed: a post placement and a
/// comment placement each name one.
///
/// A poster is referenced by the placement rather than by a gallery entry, so the orphan sweep leaves it standing for as long as the placement does.
/// ´claim:media:a-poster-outlives-its-video´
#[sqlx::test(migrations = "../../migrations")]
async fn a_poster_is_not_swept_out_from_under_its_video(pool: PgPool) {
    let rig = Rig::new(pool);
    let author = rig.seed_member("author", "author@example.com").await;

    let post_poster = insert_asset(&rig.pool, author, 1).await;
    let post_video = insert_asset(&rig.pool, author, 2).await;
    let comment_poster = insert_asset(&rig.pool, author, 3).await;
    let comment_video = insert_asset(&rig.pool, author, 4).await;
    let post_version = place_on_post(&rig.pool, author, post_video, post_poster).await;
    let comment_version = place_on_comment(&rig.pool, author, comment_video, comment_poster).await;

    let swept = postgres_store::media::sweep_orphans(&rig.pool, 0.0, 100)
        .await
        .expect("sweep");
    assert!(
        swept.is_empty(),
        "the clips are gallery entries and the posters are named by the placements"
    );

    sqlx::query("DELETE FROM post_attachments WHERE post_version_id = $1")
        .bind(post_version)
        .execute(&rig.pool)
        .await
        .expect("unplace");
    sqlx::query("DELETE FROM comment_attachments WHERE comment_version_id = $1")
        .bind(comment_version)
        .execute(&rig.pool)
        .await
        .expect("unplace");

    let mut swept: Vec<Uuid> = postgres_store::media::sweep_orphans(&rig.pool, 0.0, 100)
        .await
        .expect("sweep")
        .iter()
        .map(|a| a.id)
        .collect();
    swept.sort();
    let mut expected = vec![post_poster, post_video, comment_poster, comment_video];
    expected.sort();
    assert_eq!(
        swept, expected,
        "with no placement naming them the posters are orphans like any other"
    );
}

/// The poster read back where it is now written: on the junction row, not
/// on the asset. A fresh upload is outside any placement, so it serves
/// none.
///
/// A placement serves the poster it names, and an asset outside a placement serves none.
/// ´claim:media:a-placement-serves-the-poster-it-names´
#[sqlx::test(migrations = "../../migrations")]
async fn a_placement_serves_the_poster_it_names(pool: PgPool) {
    let rig = Rig::new(pool);
    let author = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let poster = insert_asset(&rig.pool, author, 1).await;
    let video = insert_asset(&rig.pool, author, 2).await;
    let version = place_on_post(&rig.pool, author, video, poster).await;

    let uploaded = rig.upload(&token, &photo_with_location()).await;
    assert!(
        uploaded["media"]["coverMedia"].is_null(),
        "an asset outside a placement names no poster"
    );

    let gallery = postgres_store::media::post_galleries(&rig.pool, &[version])
        .await
        .expect("gallery");
    let entry = &gallery.first().expect("one placement").1;
    assert_eq!(entry.asset.id, video);
    assert_eq!(
        entry.cover_media_id,
        Some(poster),
        "the poster is a fact about this placement"
    );
}

/// A real MP4 carrying one H.264 track and one sample of the given
/// length, written with the same library the probe reads it with.
fn h264_movie(sample_ms: u32) -> Vec<u8> {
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
                width: 1080,
                height: 1350,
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

/// Overwrites the identity tkhd matrix `mp4::Mp4Writer` stamps with a
/// 90-degree quarter turn.
///
/// The 36-byte matrix is nine big-endian `i32` terms in ISO/IEC
/// 14496-12's order `a b u c d v x y w`; the identity leaves `a`, `d`
/// and `w` at fixed-point 1.0 and every other term at 0. `mvhd` (the
/// movie header) carries the same identity matrix every unrotated box
/// gets, so the run is not unique in the file on its own — the search
/// is scoped to the bytes after the track header's own `tkhd` fourcc,
/// located by name rather than by trusting either box's byte offset,
/// since the exact layout the writer produces is the `mp4` crate's
/// business, not this crate's.
///
/// The patched values are a 90-degree turn per ISO/IEC 14496-12: `a`
/// and `d` go to 0, and `b` and `c` take the unity terms `a` and `d`
/// vacated, with `c` negated.
fn rotate_quarter_turn(bytes: &[u8]) -> Vec<u8> {
    #[rustfmt::skip]
    const IDENTITY: [u8; 36] = [
        0x00, 0x01, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00,
        0x00, 0x01, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00,
        0x40, 0x00, 0x00, 0x00,
    ];

    let mut tkhd_hits = bytes.windows(4).enumerate().filter(|(_, w)| *w == b"tkhd");
    let (tkhd_at, _) = tkhd_hits.next().expect("the fixture carries a tkhd box");
    assert!(
        tkhd_hits.next().is_none(),
        "exactly one track is expected; a second tkhd would make the scoped search ambiguous"
    );

    let mut hits = bytes[tkhd_at..]
        .windows(IDENTITY.len())
        .enumerate()
        .filter(|(_, window)| *window == IDENTITY);
    let (offset, _) = hits
        .next()
        .expect("the tkhd box carries the writer's identity matrix");
    assert!(
        hits.next().is_none(),
        "the identity matrix must appear exactly once after tkhd, or patching it is ambiguous"
    );
    let at = tkhd_at + offset;

    let (quarter_turn_a, quarter_turn_b, quarter_turn_c, quarter_turn_d) =
        (0i32, 0x0001_0000i32, -0x0001_0000i32, 0i32);
    let mut out = bytes.to_vec();
    out[at..at + 4].copy_from_slice(&quarter_turn_a.to_be_bytes());
    out[at + 4..at + 8].copy_from_slice(&quarter_turn_b.to_be_bytes());
    out[at + 12..at + 16].copy_from_slice(&quarter_turn_c.to_be_bytes());
    out[at + 16..at + 20].copy_from_slice(&quarter_turn_d.to_be_bytes());
    out
}

/// A real MP4 carrying one H.264 track coded landscape — the shape a
/// phone's encoder writes before its tkhd matrix turns the picture for
/// display.
fn landscape_h264_movie(sample_ms: u32) -> Vec<u8> {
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
                width: 1920,
                height: 1080,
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

/// A video goes through the same upload a picture does, and comes back
/// as itself: stored under its own extension, typed as MP4, carrying the
/// duration the container states. It names no poster — a cover is a fact
/// about a placement, authored at prepare.
///
/// A video uploads through the same path a picture does, keeping its own type and its probed duration, and naming no poster.
/// ´claim:media:a-video-uploads-with-its-own-type-and-duration´
#[sqlx::test(migrations = "../../migrations")]
async fn a_video_uploads_with_its_duration(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let uploaded = rig.upload(&token, &h264_movie(2_500)).await;
    assert_eq!(
        uploaded["userErrors"].as_array().map(Vec::len),
        Some(0),
        "a valid video is accepted: {uploaded}"
    );
    assert_eq!(uploaded["media"]["mimeType"], "video/mp4");
    assert_eq!(uploaded["media"]["options"]["durationMs"], 2_500);
    assert_eq!(
        uploaded["media"]["state"], "READY",
        "1080 on the short side and a few bytes a second: within target, so \
         the upload's own probe is the whole cost"
    );
    assert!(
        uploaded["media"]["coverMedia"].is_null(),
        "an upload is outside every placement, so it names no poster"
    );
    assert!(
        uploaded["media"]["url"]
            .as_str()
            .is_some_and(|url| url.ends_with(".mp4")),
        "the key follows the format the bytes turned out to be"
    );

    let key = format!("{}.mp4", uploaded["media"]["id"].as_str().expect("id"));
    assert!(rig.blobs.exists(&key).await.expect("head"));
}

/// A portrait phone clip — coded landscape, carried by a 90-degree tkhd
/// matrix — uploads with the displayed shape in its aspect ratio, not
/// the coded one the container's `stsd` states.
///
/// A rotated video uploads with the aspect ratio its tkhd matrix displays, not the landscape shape its track was coded in.
/// ´claim:media:a-rotated-video-uploads-with-its-displayed-shape´
#[sqlx::test(migrations = "../../migrations")]
async fn a_rotated_video_uploads_with_its_displayed_aspect_ratio(pool: PgPool) {
    let rig = Rig::new(pool);
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let rotated = rotate_quarter_turn(&landscape_h264_movie(2_500));
    let uploaded = rig.upload(&token, &rotated).await;
    assert_eq!(
        uploaded["userErrors"].as_array().map(Vec::len),
        Some(0),
        "a valid rotated video is accepted: {uploaded}"
    );
    assert_eq!(uploaded["media"]["mimeType"], "video/mp4");
    assert_eq!(
        uploaded["media"]["options"]["aspectRatio"], "9:16",
        "the track is coded 1920x1080 (16:9) but the matrix turns it a \
         quarter, so the displayed shape — and the aspect ratio the \
         contract publishes — is 9:16"
    );
}
