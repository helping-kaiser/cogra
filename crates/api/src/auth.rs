//! ´mod:module:auth´
//!
//! Service-side authentication (auth.md): Argon2id password hashing, the
//! JWT access + rotating opaque refresh token pair, session issuance and
//! rotation with reuse detection, and the handle/email/password
//! validation the application flow applies.
//!
//! Auth gates the service, never the graph — no session fact can author,
//! block, or revoke a record.

use aes_gcm::aead::Aead;
use aes_gcm::{Aes256Gcm, Key, KeyInit, Nonce};
use argon2::Argon2;
use argon2::password_hash::rand_core::OsRng as PasswordOsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{DateTime, Duration, Utc};
use ed25519_dalek::SigningKey;
use ed25519_dalek::pkcs8::spki::der::pem::LineEnding;
use ed25519_dalek::pkcs8::{EncodePrivateKey, EncodePublicKey};
use hkdf::Hkdf;
use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Header, Validation};
use postgres_store::auth::RevokedReason;
use postgres_store::{PgPool, auth as store};
use rand::rngs::OsRng;
use rand::{Rng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::ratelimit::{AddressKeys, LimitKey};

/// Access-token lifetime (auth.md "Access token").
const ACCESS_TTL_MINUTES: i64 = 15;
/// Refresh-token lifetime, sliding (auth.md "Refresh token").
const REFRESH_TTL_DAYS: i64 = 30;
/// How long a rotated token answers its replay with the same successor
/// instead of the theft path (auth.md "Rotation"). Covers the client
/// retry/double-fire races; vendor practice is 10-30 s windows.
const ROTATION_GRACE_SECONDS: i64 = 10;
/// An email change stays live this long, and its code with it (auth.md
/// "Email change"). A day, not an hour: mail can lag, and the two sides
/// may be proven from two inboxes on two devices — the same outage
/// reasoning that gives an unverified account its 7 days.
pub(crate) const EMAIL_CHANGE_TTL_HOURS: i64 = 24;
/// Password-reset tokens stay live this long (auth.md default).
pub(crate) const PASSWORD_RESET_TTL_MINUTES: i64 = 15;
/// An unopened account-deletion link dies this long after its request
/// (auth.md "Self-service deletion", in the email-change family).
pub(crate) const DELETION_LINK_TTL_DAYS: i64 = 7;
/// The grace period a confirmed deletion waits out before it executes
/// (erasure.md §5).
pub(crate) const DELETION_GRACE_DAYS: i64 = 7;

#[derive(Debug, thiserror::Error)]
pub enum AuthError {
    #[error("session-signing key: {0}")]
    Key(String),
    #[error("successor seal: {0}")]
    Seal(String),
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
}

/// What the session-signing seed gives the server: one Ed25519 service key
/// that signs sessions and nothing else, unrelated to any actor's L1 key,
/// and the separately derived key the throttle table's addresses are hashed
/// under.
#[derive(Clone)]
pub struct AuthConfig {
    encoding_key: EncodingKey,
    decoding_key: DecodingKey,
    address_keys: AddressKeys,
}

impl AuthConfig {
    /// Builds from the 32-byte session-signing seed (`SESSION_SIGNING_SEED`,
    /// hex — development.md).
    pub fn from_seed(seed: [u8; 32]) -> Result<Self, AuthError> {
        let key = SigningKey::from_bytes(&seed);
        let private_pem = key
            .to_pkcs8_pem(LineEnding::LF)
            .map_err(|e| AuthError::Key(e.to_string()))?;
        let public_pem = key
            .verifying_key()
            .to_public_key_pem(LineEnding::LF)
            .map_err(|e| AuthError::Key(e.to_string()))?;
        Ok(Self {
            encoding_key: EncodingKey::from_ed_pem(private_pem.as_bytes())
                .map_err(|e| AuthError::Key(e.to_string()))?,
            decoding_key: DecodingKey::from_ed_pem(public_pem.as_bytes())
                .map_err(|e| AuthError::Key(e.to_string()))?,
            address_keys: AddressKeys::from_session_seed(&seed),
        })
    }

    /// A throwaway config for tests and dev tools.
    pub fn ephemeral() -> Result<Self, AuthError> {
        let mut seed = [0u8; 32];
        OsRng.fill_bytes(&mut seed);
        Self::from_seed(seed)
    }

    /// The throttle key of a normalized mail address or a network address
    /// (auth.md "Per-endpoint rate limits").
    pub fn limit_key(&self, address: &str) -> LimitKey {
        self.address_keys.key(address)
    }
}

/// The access-token claims (auth.md "Access token"): subject, times, and
/// the issuing session — no role claims; authorization reads live state.
#[derive(Debug, Serialize, Deserialize)]
struct Claims {
    sub: Uuid,
    iat: i64,
    exp: i64,
    jti: Uuid,
}

/// The resolved viewer of an authenticated request.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Viewer {
    pub user_id: Uuid,
    pub session_id: Uuid,
}

fn mint_access_token(
    cfg: &AuthConfig,
    user_id: Uuid,
    session_id: Uuid,
) -> Result<String, AuthError> {
    let now = Utc::now();
    let claims = Claims {
        sub: user_id,
        iat: now.timestamp(),
        exp: (now + Duration::minutes(ACCESS_TTL_MINUTES)).timestamp(),
        jti: session_id,
    };
    jsonwebtoken::encode(&Header::new(Algorithm::EdDSA), &claims, &cfg.encoding_key)
        .map_err(|e| AuthError::Key(e.to_string()))
}

/// Validates a bearer token; None for anything but a live, well-signed
/// access token.
pub fn verify_access_token(cfg: &AuthConfig, token: &str) -> Option<Viewer> {
    let data = jsonwebtoken::decode::<Claims>(
        token,
        &cfg.decoding_key,
        &Validation::new(Algorithm::EdDSA),
    )
    .ok()?;
    Some(Viewer {
        user_id: data.claims.sub,
        session_id: data.claims.jti,
    })
}

/// The viewer a verified access token still speaks for (auth.md "Access
/// token"): None once its session has ended — revoked for any reason, run
/// out, or gone with its account — and once the account's deletion has
/// executed, so a revocation takes effect at the session's next request,
/// not at the token's expiry.
///
/// The token names the session row it was minted with (`jti`); a refresh
/// since then has moved the session to a successor row, so the chain is
/// followed to its live row, and that row is the viewer's session from
/// here on — "the current session" of the session list, sign-out and
/// "revoke all others" all name the session as it stands now.
///
/// A store fault keeps the viewer as the token names it: every resolver
/// behind it reads the same store and fails on its own, and treating an
/// outage as a sign-out would end every client's session at once.
pub async fn live_viewer(pool: &PgPool, viewer: Viewer) -> Option<Viewer> {
    match store::live_session(pool, viewer.session_id, viewer.user_id).await {
        Ok(live) => live.map(|session_id| Viewer {
            user_id: viewer.user_id,
            session_id,
        }),
        Err(e) => {
            tracing::warn!(error = %e, "session liveness check failed; keeping the viewer");
            Some(viewer)
        }
    }
}

/// A freshly generated secret: the url-safe token the client stores and
/// the SHA-256 hash the database stores. Raw token material never
/// persists (auth.md "Refresh token").
pub struct Secret {
    pub token: String,
    pub hash: [u8; 32],
}

pub fn new_secret() -> Secret {
    let mut raw = [0u8; 32];
    OsRng.fill_bytes(&mut raw);
    let token = URL_SAFE_NO_PAD.encode(raw);
    Secret {
        hash: Sha256::digest(token.as_bytes()).into(),
        token,
    }
}

/// A 6-digit single-use numeric code (auth.md "Email change") — typed
/// by hand from one inbox into another device, so it trades entropy for
/// legibility. What makes 10^6 enough is the wrong-try cap on each code,
/// not the hash.
pub fn new_code() -> Secret {
    let token = format!("{:06}", OsRng.gen_range(0..1_000_000u32));
    Secret {
        hash: Sha256::digest(token.as_bytes()).into(),
        token,
    }
}

/// The stored hash of a presented token.
pub fn hash_of(token: &str) -> [u8; 32] {
    Sha256::digest(token.as_bytes()).into()
}

/// Argon2id at the crate's current OWASP-aligned defaults
/// (auth.md "Password storage").
pub fn hash_password(password: &str) -> Result<String, AuthError> {
    let salt = SaltString::generate(&mut PasswordOsRng);
    Ok(Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map_err(|e| AuthError::Key(e.to_string()))?
        .to_string())
}

pub fn verify_password(hash: &str, password: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

/// The password floor (auth.md "Password requirements"): paired with
/// [`PASSWORD_MAX_CHARS`], no composition rules besides the two bounds.
///
/// Named rather than inline because both clients enforce it before a
/// round trip, and a form that disagrees with the server refuses a
/// password the server would take — or takes one it refuses. The number
/// leaves here through `client-constants.json`.
pub const PASSWORD_MIN_CHARS: usize = 12;

/// The password ceiling (auth.md "Password requirements"): Argon2id's
/// cost is paid per byte hashed, so an unbounded password is unbounded
/// hashing work an attacker can spend the server's own CPU on for free.
/// NIST SP 800-63B and OWASP both require permitting at least 64
/// characters; 128 clears that floor with room to spare.
///
/// Checked only where a NEW password is chosen — registration, change,
/// and reset, through [`check_password`]/[`validate_new_password`] —
/// never at login: an account whose password predates this cap must go
/// on logging in with it, so login verifies the stored hash directly
/// and never runs this check.
pub const PASSWORD_MAX_CHARS: usize = 128;

/// The handle grammar's length bounds (auth.md "Handle and email
/// format"), named for the same reason as [`PASSWORD_MIN_CHARS`].
pub const HANDLE_MIN_CHARS: usize = 3;

/// See [`HANDLE_MIN_CHARS`].
pub const HANDLE_MAX_CHARS: usize = 30;

/// The handle charset, as the anchored regular expression a client
/// compiles.
///
/// The pattern is the exported form of the predicate [`normalize_handle`]
/// applies, and the test below holds the two together: a client cannot
/// read the Rust predicate, and a prose restatement of a charset is
/// exactly the kind of rule that drifts.
pub const HANDLE_CHARSET_PATTERN: &str = "^[a-z0-9_]+$";

/// The device label's cap (auth.md "Sessions"), Unicode scalar values —
/// named for the same reason as [`PASSWORD_MIN_CHARS`].
pub const MAX_DEVICE_LABEL_CHARS: usize = 100;

/// The device label as a session may carry it: trimmed, length-checked,
/// blank folded to absent — the same rule every optional authored field
/// on this surface runs. Register and login both send one, so both
/// come through here before it reaches [`issue_session`].
pub fn checked_device_label(raw: Option<&str>) -> Result<Option<String>, &'static str> {
    match raw.map(str::trim) {
        Some(label) if label.chars().count() > MAX_DEVICE_LABEL_CHARS => {
            Err("device label must be at most 100 characters")
        }
        Some(label) if !label.is_empty() => Ok(Some(label.to_string())),
        _ => Ok(None),
    }
}

/// The password floor and ceiling (auth.md "Password requirements").
/// Both bounds apply only where a new password is chosen — see
/// [`PASSWORD_MAX_CHARS`] for why login never calls this.
pub fn check_password(password: &str) -> Result<(), &'static str> {
    let count = password.chars().count();
    if count < PASSWORD_MIN_CHARS {
        return Err("password must be at least 12 characters");
    }
    if count > PASSWORD_MAX_CHARS {
        return Err("password must be at most 128 characters");
    }
    Ok(())
}

/// The full new-password gate (auth.md "Password requirements"): the
/// floor, then the breach corpus. A corpus lookup failure fails OPEN —
/// logged and allowed; the corpus bounds online guessing that rate
/// limiting already throttles, and a provider outage must not block
/// registration or a reset.
pub async fn validate_new_password(
    corpus: &dyn crate::breach::BreachCorpus,
    password: &str,
) -> Result<(), String> {
    check_password(password).map_err(str::to_string)?;
    match corpus.is_breached(password).await {
        Ok(false) => Ok(()),
        Ok(true) => {
            Err("this password appears in a known data breach; choose a different one".to_string())
        }
        Err(e) => {
            tracing::warn!(error = %e, "breach-corpus lookup failed; allowing the password");
            Ok(())
        }
    }
}

/// Handle normalization (auth.md "Handle and email format"): case-folded
/// to lowercase; 3–30 characters of [a-z0-9_]. The charset excludes `-`,
/// keeping the redaction sentinel unreachable.
pub fn normalize_handle(handle: &str) -> Result<String, &'static str> {
    let folded = handle.trim().to_lowercase();
    let count = folded.chars().count();
    if !(HANDLE_MIN_CHARS..=HANDLE_MAX_CHARS).contains(&count) {
        return Err("handle must be 3-30 characters");
    }
    if !folded
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
    {
        return Err("handle may contain only a-z, 0-9, and _");
    }
    Ok(folded)
}

/// Email normalization (auth.md): trimmed and lowercased to the canonical
/// form both storage and login use; the shape check is deliberately
/// lenient — the verification email is the authoritative proof.
pub fn normalize_email(email: &str) -> Result<String, &'static str> {
    let canonical = email.trim().to_lowercase();
    if canonical.len() > 254 {
        return Err("email is too long");
    }
    let Some((local, domain)) = canonical.split_once('@') else {
        return Err("email must contain exactly one @");
    };
    if local.is_empty() || domain.contains('@') {
        return Err("email must contain exactly one @");
    }
    let dot = domain.split_once('.');
    match dot {
        Some((host, rest)) if !host.is_empty() && !rest.is_empty() => Ok(canonical),
        _ => Err("email domain must be dotted"),
    }
}

/// One issued session: the token pair plus the row identity.
pub struct IssuedSession {
    pub access_token: String,
    pub refresh_token: String,
    pub session_id: Uuid,
    pub user_id: Uuid,
}

/// Mints a session for an account: refresh row + access token.
pub async fn issue_session(
    pool: &PgPool,
    cfg: &AuthConfig,
    user_id: Uuid,
    device_label: Option<&str>,
) -> Result<IssuedSession, AuthError> {
    let secret = new_secret();
    let session_id = Uuid::new_v4();
    store::insert_session(
        pool,
        session_id,
        user_id,
        &secret.hash,
        refresh_expiry(),
        device_label,
    )
    .await?;
    Ok(IssuedSession {
        access_token: mint_access_token(cfg, user_id, session_id)?,
        refresh_token: secret.token,
        session_id,
        user_id,
    })
}

fn refresh_expiry() -> DateTime<Utc> {
    Utc::now() + Duration::days(REFRESH_TTL_DAYS)
}

#[derive(Debug, thiserror::Error)]
pub enum RefreshError {
    /// Unknown or expired token, or the benign replay of an owner- or
    /// security-revoked one — REFRESH_TOKEN_INVALID.
    #[error("refresh token invalid")]
    Invalid,
    /// A rotated token was replayed outside the grace window: likely
    /// theft. Every session of the account has been revoked (auth.md
    /// "Reuse detection").
    #[error("refresh token reuse detected")]
    Reuse,
    #[error(transparent)]
    Auth(#[from] AuthError),
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
}

/// Rotation: consumes the presented refresh token and mints its
/// successor. Replays of a revoked token dispatch on the revocation
/// reason — only a rotated token outside the grace window signals theft
/// and revokes every session (auth.md "Reuse detection").
///
/// Losing a concurrent rotation of the same token is not theft either:
/// the winner has just linked a successor, so the racer is answered
/// idempotently from the same grace path a replay takes.
pub async fn refresh_session(
    pool: &PgPool,
    cfg: &AuthConfig,
    refresh_token: &str,
) -> Result<IssuedSession, RefreshError> {
    let hash = hash_of(refresh_token);
    let session = store::session_by_token_hash(pool, &hash)
        .await?
        .ok_or(RefreshError::Invalid)?;
    if session.revoked_at.is_some() {
        return replayed_revoked(pool, cfg, refresh_token, &session).await;
    }
    if session.expires_at <= Utc::now() {
        return Err(RefreshError::Invalid);
    }
    let secret = new_secret();
    let new_id = Uuid::new_v4();
    let sealed = seal_successor(refresh_token, &secret.token)?;
    if !store::rotate_session(
        pool,
        session.user_id,
        session.id,
        new_id,
        &secret.hash,
        refresh_expiry(),
        &sealed,
    )
    .await?
    {
        let session = store::session_by_token_hash(pool, &hash)
            .await?
            .ok_or(RefreshError::Invalid)?;
        return replayed_revoked(pool, cfg, refresh_token, &session).await;
    }
    Ok(IssuedSession {
        access_token: mint_access_token(cfg, session.user_id, new_id)?,
        refresh_token: secret.token,
        session_id: new_id,
        user_id: session.user_id,
    })
}

/// A revoked token was presented. `rotated` inside the grace window
/// answers with the same successor (the benign refresh race); `rotated`
/// outside it is the theft path; `owner` and `security` revocations
/// replay benignly — a signed-out device retrying its dead token is not
/// an attack (auth.md "Reuse detection").
async fn replayed_revoked(
    pool: &PgPool,
    cfg: &AuthConfig,
    presented: &str,
    session: &store::Session,
) -> Result<IssuedSession, RefreshError> {
    match session.revoked_reason {
        Some(RevokedReason::Rotated) => {
            if let Some(issued) = grace_successor(pool, cfg, presented, session).await? {
                return Ok(issued);
            }
            store::revoke_sessions(pool, session.user_id, None, RevokedReason::Security).await?;
            store::mark_reuse_detected(pool, session.user_id).await?;
            tracing::warn!(user = %session.user_id, "refresh-token reuse detected; all sessions revoked");
            Err(RefreshError::Reuse)
        }
        _ => Err(RefreshError::Invalid),
    }
}

/// The idempotent answer to a grace-window replay: the successor pair,
/// recovered by unsealing the stored successor token with the presented
/// parent. None when the window has passed, the successor is no longer
/// active, or the seal does not open — the caller falls through to the
/// theft path.
async fn grace_successor(
    pool: &PgPool,
    cfg: &AuthConfig,
    presented: &str,
    session: &store::Session,
) -> Result<Option<IssuedSession>, RefreshError> {
    let (Some(revoked_at), Some(successor_id), Some(sealed)) = (
        session.revoked_at,
        session.successor_id,
        session.successor_enc.as_deref(),
    ) else {
        return Ok(None);
    };
    if Utc::now() - revoked_at > Duration::seconds(ROTATION_GRACE_SECONDS) {
        return Ok(None);
    }
    let Some(successor) = store::session(pool, successor_id).await? else {
        return Ok(None);
    };
    if successor.revoked_at.is_some() || successor.expires_at <= Utc::now() {
        return Ok(None);
    }
    let Some(refresh_token) = open_successor(presented, sealed) else {
        return Ok(None);
    };
    Ok(Some(IssuedSession {
        access_token: mint_access_token(cfg, successor.user_id, successor.id)?,
        refresh_token,
        session_id: successor.id,
        user_id: successor.user_id,
    }))
}

const SUCCESSOR_NONCE_LEN: usize = 12;
const SUCCESSOR_HKDF_INFO: &[u8] = b"cogra:refresh-successor:v1";

fn successor_key(parent_token: &str) -> [u8; 32] {
    let mut key = [0u8; 32];
    Hkdf::<Sha256>::new(None, parent_token.as_bytes())
        .expand(SUCCESSOR_HKDF_INFO, &mut key)
        .expect("32 bytes is a valid HKDF-SHA-256 output length");
    key
}

/// Seals the successor token under the parent token: nonce ‖ ciphertext.
///
/// The store holds only token hashes, so it could not otherwise answer a
/// grace-window replay with the successor's raw token. Riding the parent
/// row encrypted under the raw parent token solves that without weakening
/// the store: only the replayer, who by definition presents that token,
/// can derive the key, and a database read still yields nothing usable
/// (auth.md "Refresh token").
///
/// The stack is the key backup's — HKDF-SHA-256 into AES-256-GCM. A
/// random nonce and no salt suffice here because the parent token is
/// full-entropy and is sealed under at most once.
fn seal_successor(parent_token: &str, successor_token: &str) -> Result<Vec<u8>, AuthError> {
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&successor_key(parent_token)));
    let mut nonce = [0u8; SUCCESSOR_NONCE_LEN];
    OsRng.fill_bytes(&mut nonce);
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce), successor_token.as_bytes())
        .map_err(|e| AuthError::Seal(e.to_string()))?;
    let mut sealed = nonce.to_vec();
    sealed.extend_from_slice(&ciphertext);
    Ok(sealed)
}

/// Opens a sealed successor with the presented parent token; None when
/// the seal does not verify.
fn open_successor(parent_token: &str, sealed: &[u8]) -> Option<String> {
    let (nonce, ciphertext) = sealed.split_at_checked(SUCCESSOR_NONCE_LEN)?;
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&successor_key(parent_token)));
    let plaintext = cipher.decrypt(Nonce::from_slice(nonce), ciphertext).ok()?;
    String::from_utf8(plaintext).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A minted token verifies back to its own viewer, and nothing else
    /// verifies at all: neither a token signed by a different service key
    /// nor garbage in place of one.
    ///
    /// An access token verifies back to the viewer it was minted for, and a token under any other key verifies as nothing at all.
    /// ´claim:auth:a-token-verifies-only-for-its-own-viewer´
    #[test]
    fn access_tokens_round_trip_and_reject_forgeries() {
        let cfg = AuthConfig::ephemeral().expect("cfg");
        let user = Uuid::new_v4();
        let session = Uuid::new_v4();
        let token = mint_access_token(&cfg, user, session).expect("mints");
        let viewer = verify_access_token(&cfg, &token).expect("verifies");
        assert_eq!(viewer.user_id, user);
        assert_eq!(viewer.session_id, session);
        let other = AuthConfig::ephemeral().expect("cfg");
        assert!(verify_access_token(&other, &token).is_none());
        assert!(verify_access_token(&cfg, "not-a-token").is_none());
    }

    /// Signs arbitrary claims with the config's own EdDSA key, so a test
    /// can shape a token the minting path would never produce.
    fn signed(cfg: &AuthConfig, claims: &serde_json::Value) -> String {
        jsonwebtoken::encode(&Header::new(Algorithm::EdDSA), claims, &cfg.encoding_key)
            .expect("signs")
    }

    fn claims_expiring_at(exp: i64) -> serde_json::Value {
        serde_json::json!({
            "sub": Uuid::new_v4(),
            "iat": exp - ACCESS_TTL_MINUTES * 60,
            "exp": exp,
            "jti": Uuid::new_v4(),
        })
    }

    /// Pins the expiry rule as jsonwebtoken's default `Validation` sets it:
    /// `exp` is checked with a 60-second leeway, so a token 30 s past its
    /// expiry still verifies and one 120 s past it does not.
    ///
    /// An access token is refused once its expiry lies more than the sixty-second leeway in the past.
    /// ´claim:auth:an-access-token-dies-a-minute-after-its-expiry´
    #[test]
    fn an_expired_access_token_is_refused_past_the_leeway() {
        let cfg = AuthConfig::ephemeral().expect("cfg");
        let now = Utc::now().timestamp();
        assert!(verify_access_token(&cfg, &signed(&cfg, &claims_expiring_at(now - 30))).is_some());
        assert!(verify_access_token(&cfg, &signed(&cfg, &claims_expiring_at(now - 120))).is_none());
    }

    /// A token without `exp` is refused: `exp` is a required claim, not
    /// one that is checked only when present.
    ///
    /// An access token that carries no expiry is refused rather than treated as never expiring.
    /// ´claim:auth:an-access-token-without-expiry-is-refused´
    #[test]
    fn an_access_token_without_expiry_is_refused() {
        let cfg = AuthConfig::ephemeral().expect("cfg");
        let claims = serde_json::json!({
            "sub": Uuid::new_v4(),
            "iat": Utc::now().timestamp(),
            "jti": Uuid::new_v4(),
        });
        assert!(verify_access_token(&cfg, &signed(&cfg, &claims)).is_none());
    }

    /// RFC 7468 armour over `der`: base64 in 64-column lines.
    fn pem_of(label: &str, der: &[u8]) -> String {
        let body = base64::engine::general_purpose::STANDARD.encode(der);
        let mut pem = format!("-----BEGIN {label}-----\n");
        for line in body.as_bytes().chunks(64) {
            pem.push_str(std::str::from_utf8(line).expect("base64 is ASCII"));
            pem.push('\n');
        }
        pem.push_str(&format!("-----END {label}-----\n"));
        pem
    }

    /// The session key reaches the token library as PEM, so its encodings
    /// are pinned byte for byte: PKCS#8 version 2 carrying the public key
    /// (RFC 8410 §7) and the SPKI public key (RFC 8410 §4), each in its
    /// RFC 7468 armour. The seed is the one the client vectors sign with.
    ///
    /// The session-signing key encodes to the same PKCS#8 and SPKI bytes and PEM text on every build.
    /// ´claim:auth:the-session-key-encodes-to-fixed-pkcs8-and-spki-bytes´
    #[test]
    fn the_session_key_encodes_to_fixed_pkcs8_and_spki_bytes() {
        let seed: [u8; 32] = core::array::from_fn(|i| i as u8 + 1);
        let public = "79b5562e8fe654f94078b112e8a98ba7901f853ae695bed7e0e3910bad049664";
        let key = SigningKey::from_bytes(&seed);

        let private_der = key.to_pkcs8_der().expect("pkcs8 der");
        let expected_private = format!(
            "3051020101300506032b657004220420{}812100{public}",
            hex::encode(seed)
        );
        assert_eq!(hex::encode(private_der.as_bytes()), expected_private);
        let public_der = key.verifying_key().to_public_key_der().expect("spki der");
        let expected_public = format!("302a300506032b6570032100{public}");
        assert_eq!(hex::encode(public_der.as_bytes()), expected_public);

        let private_pem = key.to_pkcs8_pem(LineEnding::LF).expect("pkcs8 pem");
        assert_eq!(
            private_pem.as_str(),
            pem_of("PRIVATE KEY", &hex::decode(&expected_private).expect("hex"))
        );
        let public_pem = key
            .verifying_key()
            .to_public_key_pem(LineEnding::LF)
            .expect("spki pem");
        assert_eq!(
            public_pem,
            pem_of("PUBLIC KEY", &hex::decode(&expected_public).expect("hex"))
        );
    }

    /// Only EdDSA verifies. The HMAC case is the classic algorithm
    /// confusion: an attacker who knows the service's public key signs
    /// HS256 with that key's PEM as the shared secret.
    ///
    /// An access token whose header names any algorithm but EdDSA is refused, even one keyed by the service's own public key.
    /// ´claim:auth:an-access-token-under-another-algorithm-is-refused´
    #[test]
    fn an_access_token_under_another_algorithm_is_refused() {
        let seed = [7u8; 32];
        let cfg = AuthConfig::from_seed(seed).expect("cfg");
        let public_pem = SigningKey::from_bytes(&seed)
            .verifying_key()
            .to_public_key_pem(LineEnding::LF)
            .expect("pem");
        let claims = claims_expiring_at(Utc::now().timestamp() + 600);
        for secret in [
            public_pem.as_bytes(),
            b"some other shared secret".as_slice(),
        ] {
            let forged = jsonwebtoken::encode(
                &Header::new(Algorithm::HS256),
                &claims,
                &EncodingKey::from_secret(secret).expect("hmac key"),
            )
            .expect("signs");
            assert!(verify_access_token(&cfg, &forged).is_none());
        }
        assert!(verify_access_token(&cfg, &signed(&cfg, &claims)).is_some());
    }

    /// A good token's payload swapped for one naming another subject, the
    /// header and signature left as minted, fails the signature check.
    ///
    /// An access token whose payload was altered after signing is refused.
    /// ´claim:auth:a-tampered-access-token-is-refused´
    #[test]
    fn a_tampered_access_token_payload_is_refused() {
        let cfg = AuthConfig::ephemeral().expect("cfg");
        let token = mint_access_token(&cfg, Uuid::new_v4(), Uuid::new_v4()).expect("mints");
        let parts: Vec<&str> = token.split('.').collect();
        assert_eq!(parts.len(), 3);
        let payload = URL_SAFE_NO_PAD.encode(
            serde_json::to_vec(&claims_expiring_at(Utc::now().timestamp() + 600)).expect("json"),
        );
        let tampered = format!("{}.{payload}.{}", parts[0], parts[2]);
        assert!(verify_access_token(&cfg, &tampered).is_none());
        assert!(verify_access_token(&cfg, &token).is_some());
    }

    /// A password hash verifies the password it was made from and rejects every other.
    /// ´claim:auth:a-password-hash-verifies-only-its-own-password´
    #[test]
    fn password_hashing_verifies_and_rejects() {
        let hash = hash_password("correct horse battery staple").expect("hashes");
        assert!(verify_password(&hash, "correct horse battery staple"));
        assert!(!verify_password(&hash, "wrong password entirely"));
        assert!(!verify_password("not-a-phc-string", "anything"));
    }

    /// Password strength here is length alone: twelve characters admit anything, and no composition rule narrows that.
    /// ´claim:auth:password-strength-is-length-alone´
    #[test]
    fn password_floor_is_twelve_characters_no_composition_rules() {
        assert!(check_password("elevenchars").is_err());
        assert!(check_password("twelve chars").is_ok());
        assert!(check_password("all lowercase no digits works").is_ok());
    }

    /// A new password is bounded on both ends: the floor refuses too
    /// short, and the ceiling — Argon2's cost is paid per byte hashed —
    /// refuses too long. `check_password` is what registration, change,
    /// and reset run; login never calls it (see
    /// `password_max_chars_is_never_checked_at_login`).
    ///
    /// A new password is capped at a hundred twenty-eight Unicode scalar values, the same floor-then-ceiling check registration, change, and reset all run.
    /// ´claim:auth:a-new-password-is-capped-at-a-hundred-twenty-eight-characters´
    #[test]
    fn a_new_password_is_capped_at_a_hundred_twenty_eight_characters() {
        assert!(check_password(&"x".repeat(PASSWORD_MAX_CHARS)).is_ok());
        assert!(check_password(&"x".repeat(PASSWORD_MAX_CHARS + 1)).is_err());
    }

    /// The device label mirrors the title's own rule: trimmed,
    /// length-checked, blank folded to absent.
    ///
    /// A device label is capped at a hundred Unicode scalar values, trimmed, with blank folding to absent.
    /// ´claim:auth:a-device-label-stops-at-a-hundred-characters´
    #[test]
    fn a_device_label_is_capped_at_a_hundred_characters_and_blank_folds() {
        let at_cap = "é".repeat(MAX_DEVICE_LABEL_CHARS);
        assert_eq!(
            checked_device_label(Some(&at_cap)).expect("at the cap"),
            Some(at_cap)
        );
        let over = "x".repeat(MAX_DEVICE_LABEL_CHARS + 1);
        assert!(checked_device_label(Some(&over)).is_err());
        assert_eq!(checked_device_label(Some("  ")).expect("blank"), None);
        assert_eq!(checked_device_label(None).expect("absent"), None);
        assert_eq!(
            checked_device_label(Some("  phone  ")).expect("trims"),
            Some("phone".to_string())
        );
    }

    /// A corpus with a scripted answer, standing in for HIBP.
    struct ScriptedCorpus(Result<bool, ()>);

    impl crate::breach::BreachCorpus for ScriptedCorpus {
        fn is_breached<'a>(
            &'a self,
            _password: &'a str,
        ) -> std::pin::Pin<
            Box<dyn Future<Output = Result<bool, crate::breach::BreachError>> + Send + 'a>,
        > {
            let answer = self.0;
            Box::pin(async move {
                answer.map_err(|()| {
                    crate::breach::BreachError::Status(reqwest::StatusCode::INTERNAL_SERVER_ERROR)
                })
            })
        }
    }

    use std::future::Future;

    /// A password the breach corpus knows is refused, and the refusal says the corpus is why.
    /// ´claim:auth:a-breached-password-is-refused-with-its-reason´
    #[tokio::test]
    async fn breached_passwords_are_rejected_with_the_reason() {
        let err = validate_new_password(&ScriptedCorpus(Ok(true)), "long enough password")
            .await
            .expect_err("breached must refuse");
        assert!(err.contains("data breach"), "the reason names the breach");
    }

    /// A password the corpus does not know passes the gate.
    /// ´claim:auth:an-unbreached-password-passes´
    #[tokio::test]
    async fn clean_passwords_pass_the_corpus() {
        assert!(
            validate_new_password(&ScriptedCorpus(Ok(false)), "long enough password")
                .await
                .is_ok()
        );
    }

    /// An unreachable breach corpus admits the password rather than shutting every account out of registration.
    /// ´claim:auth:the-corpus-gate-fails-open´
    #[tokio::test]
    async fn a_corpus_failure_fails_open() {
        assert!(
            validate_new_password(&ScriptedCorpus(Err(())), "long enough password")
                .await
                .is_ok()
        );
    }

    /// The length floor is checked first, so an under-floor password never
    /// reaches the corpus: even against a breached-everything corpus the
    /// refusal carries the floor's message, not the breach one.
    ///
    /// The length floor is decided before the corpus is consulted, so an under-floor password is refused for its length whatever the corpus would have said.
    /// ´claim:auth:the-floor-precedes-the-corpus´
    #[tokio::test]
    async fn the_floor_refuses_before_the_corpus_runs() {
        let err = validate_new_password(&ScriptedCorpus(Ok(true)), "short")
            .await
            .expect_err("under the floor");
        assert!(err.contains("12 characters"));
    }

    /// A handle is checked against its own grammar and folded to one canonical spelling.
    /// ´claim:auth:a-handle-folds-to-one-spelling´
    #[test]
    fn handles_fold_and_validate() {
        assert_eq!(normalize_handle("Alice_01").expect("ok"), "alice_01");
        assert_eq!(normalize_handle("  bob  ").expect("ok"), "bob");
        assert!(normalize_handle("ab").is_err());
        assert!(normalize_handle(&"x".repeat(31)).is_err());
        assert!(normalize_handle("has-dash").is_err());
        assert!(normalize_handle("has space").is_err());
        assert!(normalize_handle("Ünïcode").is_err());
    }

    /// The pattern is what the clients compile; the predicate is what the
    /// server runs. Only a test can hold the two together, and the class
    /// below is read off the pattern by hand — change one and this fails.
    ///
    /// The pattern describes the handle AFTER folding, which is the form
    /// the server stores, so the expectation folds before it decides.
    ///
    /// The exported handle pattern admits exactly the characters the server's own predicate admits.
    /// ´claim:auth:the-exported-handle-pattern-is-the-predicate´
    #[test]
    fn the_handle_charset_pattern_matches_the_predicate() {
        assert_eq!(HANDLE_CHARSET_PATTERN, "^[a-z0-9_]+$");
        let class_admits = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_';
        for c in ('\0'..='\u{7f}').chain(['é', 'Ü', '→', '\u{a0}']) {
            let folded = format!("aa{c}").trim().to_lowercase();
            let expected = (HANDLE_MIN_CHARS..=HANDLE_MAX_CHARS).contains(&folded.chars().count())
                && folded.chars().all(class_admits);
            assert_eq!(
                normalize_handle(&format!("aa{c}")).is_ok(),
                expected,
                "the predicate and {HANDLE_CHARSET_PATTERN} disagree about {c:?}"
            );
        }
    }

    /// An email is normalized to one spelling and admitted under a deliberately lenient grammar.
    /// ´claim:auth:an-email-normalizes-under-a-lenient-grammar´
    #[test]
    fn emails_normalize_and_validate_leniently() {
        assert_eq!(
            normalize_email("  User@Example.COM ").expect("ok"),
            "user@example.com"
        );
        assert!(normalize_email("no-at-sign").is_err());
        assert!(normalize_email("two@@example.com").is_err());
        assert!(normalize_email("@example.com").is_err());
        assert!(normalize_email("user@nodot").is_err());
        assert!(normalize_email(&format!("{}@example.com", "x".repeat(250))).is_err());
    }

    /// A minted token secret is safe to carry in a URL and hashes to the same digest every time it is presented.
    /// ´claim:auth:a-token-secret-is-url-safe-and-stably-hashed´
    #[test]
    fn token_secrets_are_url_safe_and_hash_consistently() {
        let s = new_secret();
        assert!(!s.token.contains('=') && !s.token.contains('+') && !s.token.contains('/'));
        assert_eq!(hash_of(&s.token), s.hash);
        assert_ne!(new_secret().token, s.token);
    }

    /// A seal opens under its own parent token and under nothing else: a
    /// different token derives a different key, and a truncated or
    /// corrupted seal fails its tag.
    ///
    /// A sealed successor opens under its own parent token and under nothing else, a foreign token and a damaged seal failing alike.
    /// ´claim:auth:a-seal-opens-only-under-its-parent´
    #[test]
    fn sealed_successors_open_only_under_the_parent_token() {
        let parent = new_secret();
        let successor = new_secret();
        let sealed = seal_successor(&parent.token, &successor.token).expect("seals");
        assert_eq!(
            open_successor(&parent.token, &sealed).as_deref(),
            Some(successor.token.as_str())
        );
        assert!(open_successor(&new_secret().token, &sealed).is_none());
        assert!(open_successor(&parent.token, &sealed[..8]).is_none());
        let mut corrupted = sealed.clone();
        corrupted[SUCCESSOR_NONCE_LEN + 1] ^= 0x01;
        assert!(open_successor(&parent.token, &corrupted).is_none());
    }
}
