//! ´mod:module:ratelimit´
//!
//! Rate limiting: the auth endpoints' per-IP and per-key fixed windows
//! plus the login and re-authentication backoffs (auth.md "Rate
//! limiting"), the email-change and
//! account-deletion mail rate limits, the media upload rate limit, and the
//! per-account signing rate limit spent at prepare (api-spec.md
//! "Conventions") with the voucher's admission funding rate limit priced
//! beside it, the device-lock issue rate limit, the seen-list's `markSeen`
//! rate limit, the content report's mail rate limit, and the key backup's
//! replacement mail rate limit.
//!
//! Every limit here is CoGra's own bound on how often something may be
//! done — never the budget, which is what an act costs to land on Layer 1
//! (open-questions.md Q58).
//!
//! The state is Postgres-held (`postgres_store::rate_limit`), so limits
//! survive restarts and hold across instances. A limit counted by a mail or
//! network address stores that address only as a hash keyed from the
//! session-signing seed ([`AddressKeys`]), so a new seed starts it afresh.
//! The mail address hashed is the submitted, normalized one: an unknown
//! email counts against the limit exactly like a known one, so the limiter
//! never becomes an account-existence oracle (auth.md "Password reset" —
//! success regardless of existence). The upload and signing rate limits are
//! keyed by the authenticated account itself.

use std::net::IpAddr;

use anyhow::Context;
use chrono::{DateTime, Utc};
use hkdf::Hkdf;
use hkdf::hmac::{Hmac, Mac};
pub use postgres_store::rate_limit::LimitKey;
use postgres_store::{PgPool, rate_limit as store};
use sha2::Sha256;
use sqlx::PgConnection;
use uuid::Uuid;

/// The request's derived client IP, injected by the GraphQL handler
/// (lib.rs) from the CLIENT_IP_SOURCE-configured extractor.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RequestIp(pub IpAddr);

/// Binds the derived key to this one use of the session-signing seed.
const ADDRESS_KEY_INFO: &[u8] = b"cogra:rate-limit-address:v1";

/// Turns a mail or network address into the [`LimitKey`] its limits count
/// by: HMAC-SHA-256 under a key only the server holds.
///
/// Addresses are guessable, so a plain digest would let anyone holding a
/// copy of the table test candidates against it; without the key a copy
/// answers nothing. The key is derived with HKDF-SHA-256 from the
/// session-signing seed, so it is not another secret to keep, and the same
/// seed keeps every limit across a restart. No salt: the seed is
/// full-entropy, and the info string separates this use from every other.
#[derive(Clone)]
pub struct AddressKeys(Hmac<Sha256>);

impl AddressKeys {
    pub fn from_session_seed(seed: &[u8; 32]) -> Self {
        let mut key = [0u8; 32];
        Hkdf::<Sha256>::new(None, seed)
            .expand(ADDRESS_KEY_INFO, &mut key)
            .expect("32 bytes is a valid HKDF-SHA-256 output length");
        Self(Hmac::new_from_slice(&key).expect("HMAC takes a key of any length"))
    }

    /// The key of a limit counted by `address`, a normalized mail address
    /// or a network address.
    pub fn key(&self, address: &str) -> LimitKey {
        let mut mac = self.0.clone();
        mac.update(address.as_bytes());
        LimitKey::digest(mac.finalize().into_bytes().into())
    }
}

pub mod scope {
    //! ´mod:module:scope´
    //!
    //! One limited verb class: the scope string keys the state rows.
    pub const LOGIN_IP: &str = "login_ip";
    pub const LOGIN_EMAIL: &str = "login_email";
    pub const REGISTER_IP: &str = "register_ip";
    pub const REGISTER_LINK: &str = "register_link";
    pub const RESET_IP: &str = "reset_ip";
    pub const RESET_EMAIL: &str = "reset_email";
    pub const RESEND_EMAIL: &str = "resend_email";
    pub const CONFIRM_IP: &str = "confirm_ip";
    pub const REAUTH_ACCOUNT: &str = "reauth_account";
    pub const EMAIL_CHANGE_REQUEST_ACCOUNT: &str = "email_change_request_account";
    pub const EMAIL_CHANGE_RESEND_ACCOUNT: &str = "email_change_resend_account";
    pub const DELETION_REQUEST_ACCOUNT: &str = "deletion_request_account";
    pub const DEVICE_LOCK_ACCOUNT: &str = "device_lock_account";
    pub const UPLOAD_ACCOUNT: &str = "upload_account";
    pub const MARK_SEEN_ACCOUNT: &str = "mark_seen_account";
    pub const REPORT_ACCOUNT: &str = "report_account";
    pub const KEY_BACKUP_REPLACE_ACCOUNT: &str = "key_backup_replace_account";
    pub const SIGN_POST: &str = "sign_post";
    pub const SIGN_COMMENT: &str = "sign_comment";
    pub const SIGN_EDIT: &str = "sign_edit";
    pub const SIGN_STANCE: &str = "sign_stance";
    pub const SIGN_CLAIM: &str = "sign_claim";
    pub const SIGN_APPROVAL: &str = "sign_approval";
    pub const SIGN_ANY: &str = "sign_any";
    pub const ADMISSION_FUNDING_ACCOUNT: &str = "admission_funding_account";
}

/// One fixed-window rate limit: at most `limit` attempts per `window_secs`.
#[derive(Debug, Clone, Copy)]
pub struct Window {
    pub limit: i32,
    pub window_secs: f64,
}

impl Window {
    /// A window no test can trip by accident.
    pub const GENEROUS: Self = Self {
        limit: i32::MAX,
        window_secs: 1.0,
    };
}

/// The family class a staged act spends its signing rate limit from
/// (api-spec.md "Conventions" — the signing rate limit). The classes follow
/// the gestures a person makes, not the census families: an edit is its
/// own class whatever it edits, and a counter-record spends from the
/// class of the record it nets.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SigningClass {
    /// A Post's genesis Publish.
    Post,
    /// A Comment's genesis Review.
    Comment,
    /// An edit record — Post, Comment, or profile.
    Edit,
    /// Opinion and Affinity acts, severance counter-records included.
    Stance,
    /// Tag and Reference acts, withdrawal counter-records and creation-batch
    /// claims included.
    Claim,
    /// An inviter's vouching Opinion on approval.
    Approval,
}

impl SigningClass {
    fn scope(self) -> &'static str {
        match self {
            Self::Post => scope::SIGN_POST,
            Self::Comment => scope::SIGN_COMMENT,
            Self::Edit => scope::SIGN_EDIT,
            Self::Stance => scope::SIGN_STANCE,
            Self::Claim => scope::SIGN_CLAIM,
            Self::Approval => scope::SIGN_APPROVAL,
        }
    }
}

/// The per-account signing rate limit: one window per class, plus the daily
/// backstop every staged act spends from. Thresholds are sized so no one
/// acting in earnest meets them (seam 045.1); they exist to bound a
/// runaway client, not to ration a person.
#[derive(Debug, Clone, Copy)]
pub struct SigningRateLimit {
    pub post: Window,
    pub comment: Window,
    pub edit: Window,
    pub stance: Window,
    pub claim: Window,
    pub approval: Window,
    /// Every staged act, whatever its class.
    pub any: Window,
    /// The voucher's admission funding rate limit — not a signing class: it
    /// counts community-fund outflows, spent only by approval entries
    /// whose decision claims a fresh funding row (a vouch on an
    /// already-funded applicant costs the fund nothing and spends none).
    /// Priced with the approval batch, whole, before anything is staged
    /// or burned. Per voucher, never instance-global: a global cap is one
    /// an attacker could exhaust to stall every admission. The default,
    /// 20 a day, sits well above inviting at a human pace (economics.md
    /// §7.2) and below `approval`, so it is the scope that binds a bulk
    /// voucher.
    pub admission_funding: Window,
}

impl SigningRateLimit {
    /// A rate limit no test can trip by accident.
    pub const UNLIMITED: Self = Self {
        post: Window::GENEROUS,
        comment: Window::GENEROUS,
        edit: Window::GENEROUS,
        stance: Window::GENEROUS,
        claim: Window::GENEROUS,
        approval: Window::GENEROUS,
        any: Window::GENEROUS,
        admission_funding: Window::GENEROUS,
    };

    /// The longest batch one prepare can stage under this rate limit, and so
    /// the longest list a relay or approval call can legitimately carry
    /// (api-spec.md "Conventions").
    ///
    /// Prepare spends a batch whole or refuses it (`spend_signing`), so no
    /// batch outgrows the window of the class it spends, nor the daily
    /// backstop. Only the netting gestures stage a batch whose length the
    /// author's history sets — a severance's counter-records spend
    /// [`SigningClass::Stance`], a reference withdrawal's
    /// [`SigningClass::Claim`] — and an approval batch is one vouch per
    /// entry, spending [`SigningClass::Approval`]. Every other prepare
    /// stages at most a creation batch: the minting record and its tags
    /// and citations (`content::batch_acts`), each list capped per batch.
    pub fn longest_batch(&self) -> usize {
        let creation =
            1 + crate::topics::MAX_TAGS_PER_BATCH + crate::references::MAX_REFERENCES_PER_BATCH;
        let netting = [self.stance, self.claim, self.approval]
            .iter()
            .map(|window| usize::try_from(window.limit).unwrap_or(0))
            .max()
            .unwrap_or(0);
        netting
            .max(creation)
            .min(usize::try_from(self.any.limit).unwrap_or(0))
    }

    fn window(&self, class: SigningClass) -> Window {
        match class {
            SigningClass::Post => self.post,
            SigningClass::Comment => self.comment,
            SigningClass::Edit => self.edit,
            SigningClass::Stance => self.stance,
            SigningClass::Claim => self.claim,
            SigningClass::Approval => self.approval,
        }
    }
}

impl Default for SigningRateLimit {
    fn default() -> Self {
        const HOUR: f64 = 3600.0;
        const DAY: f64 = 86_400.0;
        Self {
            post: Window {
                limit: 200,
                window_secs: HOUR,
            },
            comment: Window {
                limit: 300,
                window_secs: HOUR,
            },
            edit: Window {
                limit: 200,
                window_secs: HOUR,
            },
            stance: Window {
                limit: 1000,
                window_secs: HOUR,
            },
            claim: Window {
                limit: 1000,
                window_secs: HOUR,
            },
            approval: Window {
                limit: 200,
                window_secs: DAY,
            },
            any: Window {
                limit: 10000,
                window_secs: DAY,
            },
            admission_funding: Window {
                limit: 20,
                window_secs: DAY,
            },
        }
    }
}

/// The thresholds (auth.md "Rate limiting" — the spec commits to which
/// endpoints are limited; these numbers are the implementation defaults,
/// env-tunable via RATE_LIMIT_* in main). Every value is a starting
/// point sized for a small network, not a calibrated constant.
#[derive(Debug, Clone)]
pub struct RateLimitConfig {
    /// Login attempts per IP, successes included.
    pub login_ip: Window,
    /// Consecutive login failures per email before the backoff bites.
    pub login_backoff_threshold: i32,
    /// First backoff delay, doubling per further failure.
    pub login_backoff_base_secs: f64,
    /// The backoff ceiling.
    pub login_backoff_cap_secs: f64,
    /// Application submits (register) per IP.
    pub register_ip: Window,
    /// Application submits per invite link.
    pub register_link: Window,
    /// Password-reset requests per IP.
    pub reset_ip: Window,
    /// Password-reset requests per submitted email — trips silently.
    pub reset_email: Window,
    /// Verification resends per submitted email — trips silently.
    pub resend_email: Window,
    /// Token confirmations (verifyEmail, confirmPasswordReset,
    /// confirmEmailChange, confirmAccountDeletion) per IP.
    pub confirm_ip: Window,
    /// Consecutive wrong current passwords per account before the
    /// re-authentication backoff bites — every verb that re-proves the
    /// password inside a live session shares the one run, so a session
    /// holder cannot guess the password through any of them.
    pub reauth_backoff_threshold: i32,
    /// First re-authentication delay, doubling per further failure.
    pub reauth_backoff_base_secs: f64,
    /// The re-authentication backoff ceiling.
    pub reauth_backoff_cap_secs: f64,
    /// Email-change requests per account — the mail rate limit. The caller
    /// is authenticated, so it answers visibly; each request mails an
    /// address of the caller's choosing, which is the spam vector.
    pub email_change_request_account: Window,
    /// Email-change resends per account, the same rate limit's other verb.
    pub email_change_resend_account: Window,
    /// Account-deletion requests per account — a mail rate limit, Resend
    /// included (it is the same verb). The caller is authenticated, so it
    /// answers visibly (auth.md "Rate limiting").
    pub deletion_request_account: Window,
    /// Wrong codes against one email-change code before it is disabled
    /// until a resend mints a fresh one (auth.md "Email change").
    pub email_change_code_tries: i32,
    /// Device-lock issues per account (auth.md "Device lock"). Issuing
    /// writes a row, so a stolen session could otherwise grow storage
    /// without bound; the caller is authenticated, so it answers visibly.
    pub device_lock_issue_account: Window,
    /// Live device locks one account may hold at once: the same storage
    /// bound, held whatever the issue window says. Refusing at the cap
    /// destroys nothing and hurts only the account it bounds.
    pub device_lock_live_cap: i32,
    /// Media uploads per account. Uploading is not an act, so θ prices
    /// nothing about it and an insolvent actor can still fill the store —
    /// this is the only cost control media has.
    pub upload_account: Window,
    /// `markSeen` calls per account. The seen-list never compacts and has
    /// no remove verb, so a script could otherwise grow an account's rows
    /// as fast as it can call; the primary key bounds the damage per
    /// node, this bounds the rate. Seeing has no surface, so a trip shows
    /// nothing: the client keeps the batch for its next checkpoint. The
    /// default, 600 an hour, is one full flush every 6 s of reading.
    pub mark_seen_account: Window,
    /// Content reports (`sendReport`) per account — a mail rate limit. Each
    /// report mails an inbox people read, the same spam surface as the
    /// email change's mail, while someone reporting in earnest files a
    /// handful a day; a daily window binds a bulk reporter an hourly one
    /// would let through 24 times over. The caller is authenticated, so
    /// it answers visibly.
    pub report_account: Window,
    /// Key-backup replacements (`uploadKeyBackup` over an existing blob)
    /// per account — a mail rate limit: each replacement mails the
    /// account's address a security notice, so a holder of the session and
    /// the actor key could otherwise mail that inbox as fast as it can
    /// upload. The first upload replaces nothing and mails nothing, so it
    /// spends none. The caller is authenticated, so it answers visibly.
    pub key_backup_replace_account: Window,
    /// The per-account signing rate limit, spent at prepare.
    pub signing: SigningRateLimit,
}

impl Default for RateLimitConfig {
    fn default() -> Self {
        Self {
            login_ip: Window {
                limit: 30,
                window_secs: 900.0,
            },
            login_backoff_threshold: 5,
            login_backoff_base_secs: 1.0,
            login_backoff_cap_secs: 900.0,
            register_ip: Window {
                limit: 5,
                window_secs: 3600.0,
            },
            register_link: Window {
                limit: 20,
                window_secs: 86_400.0,
            },
            reset_ip: Window {
                limit: 10,
                window_secs: 3600.0,
            },
            reset_email: Window {
                limit: 3,
                window_secs: 3600.0,
            },
            resend_email: Window {
                limit: 5,
                window_secs: 3600.0,
            },
            confirm_ip: Window {
                limit: 30,
                window_secs: 900.0,
            },
            reauth_backoff_threshold: 10,
            reauth_backoff_base_secs: 1.0,
            reauth_backoff_cap_secs: 900.0,
            email_change_request_account: Window {
                limit: 5,
                window_secs: 3600.0,
            },
            email_change_resend_account: Window {
                limit: 5,
                window_secs: 3600.0,
            },
            deletion_request_account: Window {
                limit: 5,
                window_secs: 3600.0,
            },
            email_change_code_tries: 5,
            device_lock_issue_account: Window {
                limit: 10,
                window_secs: 3600.0,
            },
            device_lock_live_cap: 32,
            upload_account: Window {
                limit: 60,
                window_secs: 3600.0,
            },
            mark_seen_account: Window {
                limit: 600,
                window_secs: 3600.0,
            },
            report_account: Window {
                limit: 10,
                window_secs: 86_400.0,
            },
            key_backup_replace_account: Window {
                limit: 5,
                window_secs: 3600.0,
            },
            signing: SigningRateLimit::default(),
        }
    }
}

impl RateLimitConfig {
    /// Reads the RATE_LIMIT_* overrides on top of the defaults. Only the
    /// counts are env-tunable; window and backoff shapes change in code —
    /// a deliberate knob budget, not an omission.
    ///
    /// Every count must be a positive integer, or the start refuses with
    /// the variable named: no count gives zero a meaning, and a zero
    /// window would refuse everyone on its surface without a word.
    pub fn from_env() -> anyhow::Result<Self> {
        Self::from_lookup(|var| std::env::var(var).ok())
    }

    /// [`Self::from_env`] over any lookup, so the parse is testable
    /// without touching the process environment.
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> anyhow::Result<Self> {
        let mut cfg = Self::default();
        for (var, limit) in [
            ("RATE_LIMIT_LOGIN_PER_IP", &mut cfg.login_ip.limit),
            ("RATE_LIMIT_REGISTER_PER_IP", &mut cfg.register_ip.limit),
            ("RATE_LIMIT_REGISTER_PER_LINK", &mut cfg.register_link.limit),
            ("RATE_LIMIT_RESET_PER_IP", &mut cfg.reset_ip.limit),
            ("RATE_LIMIT_RESET_PER_EMAIL", &mut cfg.reset_email.limit),
            ("RATE_LIMIT_RESEND_PER_EMAIL", &mut cfg.resend_email.limit),
            ("RATE_LIMIT_CONFIRM_PER_IP", &mut cfg.confirm_ip.limit),
            (
                "RATE_LIMIT_EMAIL_CHANGE_REQUEST_PER_ACCOUNT",
                &mut cfg.email_change_request_account.limit,
            ),
            (
                "RATE_LIMIT_EMAIL_CHANGE_RESEND_PER_ACCOUNT",
                &mut cfg.email_change_resend_account.limit,
            ),
            (
                "RATE_LIMIT_DELETION_REQUEST_PER_ACCOUNT",
                &mut cfg.deletion_request_account.limit,
            ),
            (
                "RATE_LIMIT_EMAIL_CHANGE_CODE_TRIES",
                &mut cfg.email_change_code_tries,
            ),
            (
                "RATE_LIMIT_DEVICE_LOCK_ISSUE_PER_ACCOUNT",
                &mut cfg.device_lock_issue_account.limit,
            ),
            (
                "RATE_LIMIT_DEVICE_LOCK_LIVE_CAP",
                &mut cfg.device_lock_live_cap,
            ),
            (
                "RATE_LIMIT_UPLOAD_PER_ACCOUNT",
                &mut cfg.upload_account.limit,
            ),
            (
                "RATE_LIMIT_MARK_SEEN_PER_ACCOUNT",
                &mut cfg.mark_seen_account.limit,
            ),
            (
                "RATE_LIMIT_REPORT_PER_ACCOUNT",
                &mut cfg.report_account.limit,
            ),
            (
                "RATE_LIMIT_KEY_BACKUP_REPLACE_PER_ACCOUNT",
                &mut cfg.key_backup_replace_account.limit,
            ),
            ("RATE_LIMIT_SIGN_POST", &mut cfg.signing.post.limit),
            ("RATE_LIMIT_SIGN_COMMENT", &mut cfg.signing.comment.limit),
            ("RATE_LIMIT_SIGN_EDIT", &mut cfg.signing.edit.limit),
            ("RATE_LIMIT_SIGN_STANCE", &mut cfg.signing.stance.limit),
            ("RATE_LIMIT_SIGN_CLAIM", &mut cfg.signing.claim.limit),
            ("RATE_LIMIT_SIGN_APPROVAL", &mut cfg.signing.approval.limit),
            ("RATE_LIMIT_SIGN_ANY", &mut cfg.signing.any.limit),
            (
                "RATE_LIMIT_ADMISSION_FUNDING",
                &mut cfg.signing.admission_funding.limit,
            ),
        ] {
            if let Some(raw) = lookup(var) {
                let value: i32 = raw
                    .trim()
                    .parse()
                    .with_context(|| format!("{var} must be a positive integer"))?;
                anyhow::ensure!(value > 0, "{var} must be a positive integer, got {value}");
                *limit = value;
            }
        }
        Ok(cfg)
    }

    /// A config no test can trip by accident — for rigs exercising other
    /// surfaces. The email-change code cap keeps its default: it is a
    /// security property, not a throttle, and five wrong codes are never
    /// incidental.
    pub fn unlimited() -> Self {
        let generous = Window::GENEROUS;
        Self {
            login_ip: generous,
            login_backoff_threshold: i32::MAX,
            login_backoff_base_secs: 0.0,
            login_backoff_cap_secs: 0.0,
            register_ip: generous,
            register_link: generous,
            reset_ip: generous,
            reset_email: generous,
            resend_email: generous,
            confirm_ip: generous,
            reauth_backoff_threshold: i32::MAX,
            reauth_backoff_base_secs: 0.0,
            reauth_backoff_cap_secs: 0.0,
            email_change_request_account: generous,
            email_change_resend_account: generous,
            deletion_request_account: generous,
            email_change_code_tries: 5,
            device_lock_issue_account: generous,
            device_lock_live_cap: i32::MAX,
            upload_account: generous,
            mark_seen_account: generous,
            report_account: generous,
            key_backup_replace_account: generous,
            signing: SigningRateLimit::UNLIMITED,
        }
    }
}

/// Spends a batch's acts from the account's signing rate limit — each class's
/// window and the backstop — whole or not at all. Answers whether the
/// batch fit; a batch that does not fit spends nothing, so the author who
/// waits is not charged for having asked.
///
/// `acts` lists the batch's staged acts per class; a class may repeat.
pub async fn spend_signing(
    pool: &PgPool,
    limits: &SigningRateLimit,
    account: Uuid,
    acts: &[(SigningClass, usize)],
) -> Result<bool, sqlx::Error> {
    spend_signing_and_funding(pool, limits, account, acts, 0).await
}

/// [`spend_signing`] for an approval batch, which also spends
/// `fresh_fundings` from the voucher's admission funding rate limit — in the
/// same all-or-nothing charge, so a batch either fits both rate limits or
/// spends neither.
pub async fn spend_signing_and_funding(
    pool: &PgPool,
    limits: &SigningRateLimit,
    account: Uuid,
    acts: &[(SigningClass, usize)],
    fresh_fundings: usize,
) -> Result<bool, sqlx::Error> {
    let key = LimitKey::id(account);
    let charges = signing_charges(&key, limits, acts, fresh_fundings);
    if charges.is_empty() {
        return Ok(true);
    }
    store::charge_all_within(pool, &charges).await
}

/// [`spend_signing`] on the caller's connection, for a staging that holds
/// a transaction open: a refusal leaves the transaction as it was, and a
/// charge stands only if the transaction commits
/// (`rate_limit::charge_all_on`).
pub async fn spend_signing_on(
    conn: &mut PgConnection,
    limits: &SigningRateLimit,
    account: Uuid,
    acts: &[(SigningClass, usize)],
) -> Result<bool, sqlx::Error> {
    let key = LimitKey::id(account);
    let charges = signing_charges(&key, limits, acts, 0);
    if charges.is_empty() {
        return Ok(true);
    }
    store::charge_all_on(conn, &charges).await
}

/// The windows a batch is charged against: each class it stages, the
/// backstop, and the admission funding rate limit. Empty when the batch
/// stages and funds nothing.
fn signing_charges<'a>(
    key: &'a LimitKey,
    limits: &SigningRateLimit,
    acts: &[(SigningClass, usize)],
    fresh_fundings: usize,
) -> Vec<store::Charge<'a>> {
    let mut per_class: Vec<(SigningClass, i32)> = Vec::new();
    for &(class, n) in acts {
        let n = i32::try_from(n).unwrap_or(i32::MAX);
        match per_class.iter_mut().find(|(c, _)| *c == class) {
            Some((_, total)) => *total = total.saturating_add(n),
            None => per_class.push((class, n)),
        }
    }
    let total = per_class
        .iter()
        .fold(0i32, |sum, (_, n)| sum.saturating_add(*n));
    let fresh_fundings = i32::try_from(fresh_fundings).unwrap_or(i32::MAX);
    if total == 0 && fresh_fundings == 0 {
        return Vec::new();
    }
    let charge = |scope: &'static str, window: Window, n: i32| store::Charge {
        scope,
        key,
        window_secs: window.window_secs,
        n,
        limit: window.limit,
    };
    let mut charges: Vec<store::Charge<'a>> = per_class
        .iter()
        .map(|&(class, n)| charge(class.scope(), limits.window(class), n))
        .collect();
    if total > 0 {
        charges.push(charge(scope::SIGN_ANY, limits.any, total));
    }
    if fresh_fundings > 0 {
        charges.push(charge(
            scope::ADMISSION_FUNDING_ACCOUNT,
            limits.admission_funding,
            fresh_fundings,
        ));
    }
    charges
}

/// Spends one unit of an account-keyed rate limit, answering whether it
/// fit. A refusal spends nothing — the person waits the window out, and
/// a refused request mails and records nothing, so it is not an attempt
/// worth counting the way a guessed token is.
pub async fn spend_account_window(
    pool: &PgPool,
    scope: &'static str,
    account: Uuid,
    window: Window,
) -> Result<bool, sqlx::Error> {
    let key = LimitKey::id(account);
    store::charge_all_within(
        pool,
        &[store::Charge {
            scope,
            key: &key,
            window_secs: window.window_secs,
            n: 1,
            limit: window.limit,
        }],
    )
    .await
}

/// Spends one unit of the account's device-lock issue rate limit, answering
/// whether it fit. A refusal spends nothing, as with the mail rate limit: a
/// refused issue stores nothing, so it is not an attempt worth counting.
pub async fn spend_device_lock_issue(
    pool: &PgPool,
    cfg: &RateLimitConfig,
    account: Uuid,
) -> Result<bool, sqlx::Error> {
    spend_account_window(
        pool,
        scope::DEVICE_LOCK_ACCOUNT,
        account,
        cfg.device_lock_issue_account,
    )
    .await
}

/// Spends one unit of the account's `markSeen` rate limit, answering whether
/// it fit. A refusal spends nothing: a refused batch writes nothing and
/// comes back whole at the client's next checkpoint.
pub async fn spend_mark_seen(
    pool: &PgPool,
    cfg: &RateLimitConfig,
    account: Uuid,
) -> Result<bool, sqlx::Error> {
    spend_account_window(
        pool,
        scope::MARK_SEEN_ACCOUNT,
        account,
        cfg.mark_seen_account,
    )
    .await
}

/// Spends one unit of the account's content-report rate limit, answering
/// whether it fit. A refusal spends nothing, as with every mail rate limit: a
/// refused report mails nothing.
pub async fn spend_report(
    pool: &PgPool,
    cfg: &RateLimitConfig,
    account: Uuid,
) -> Result<bool, sqlx::Error> {
    spend_account_window(pool, scope::REPORT_ACCOUNT, account, cfg.report_account).await
}

/// Spends one unit of the account's key-backup replacement rate limit,
/// answering whether it fit. A refusal spends nothing: a refused upload
/// stores, mails and consumes nothing.
pub async fn spend_key_backup_replace(
    pool: &PgPool,
    cfg: &RateLimitConfig,
    account: Uuid,
) -> Result<bool, sqlx::Error> {
    spend_account_window(
        pool,
        scope::KEY_BACKUP_REPLACE_ACCOUNT,
        account,
        cfg.key_backup_replace_account,
    )
    .await
}

/// Counts the attempt and answers whether it is within the window's
/// limit. Refused attempts count too, so hammering a tripped window
/// keeps it tripped.
pub async fn within(
    pool: &PgPool,
    scope: &str,
    key: &LimitKey,
    window: Window,
) -> Result<bool, sqlx::Error> {
    debug_assert!(window.window_secs <= IDLE_RETENTION_SECS);
    let count = store::count_in_window(pool, scope, key, window.window_secs).await?;
    Ok(count <= window.limit)
}

/// The login backoff's gate: Some(unblock time) while the email is
/// serving a delay.
pub async fn login_blocked(
    pool: &PgPool,
    email: &LimitKey,
) -> Result<Option<DateTime<Utc>>, sqlx::Error> {
    store::blocked_until(pool, scope::LOGIN_EMAIL, email).await
}

/// One consecutive login failure for the email; from the threshold on,
/// each failure doubles the delay.
pub async fn login_failed(
    pool: &PgPool,
    cfg: &RateLimitConfig,
    email: &LimitKey,
) -> Result<(), sqlx::Error> {
    store::record_failure(
        pool,
        scope::LOGIN_EMAIL,
        email,
        cfg.login_backoff_threshold,
        cfg.login_backoff_base_secs,
        cfg.login_backoff_cap_secs,
    )
    .await?;
    Ok(())
}

/// A successful login ends the consecutive-failure run.
pub async fn login_succeeded(pool: &PgPool, email: &LimitKey) -> Result<(), sqlx::Error> {
    store::clear(pool, scope::LOGIN_EMAIL, email).await
}

/// The re-authentication backoff's gate: Some(unblock time) while the
/// account is serving a delay. Keyed by the authenticated account — the
/// caller already holds a session, so naming the account leaks nothing.
pub async fn reauth_blocked(
    pool: &PgPool,
    account: Uuid,
) -> Result<Option<DateTime<Utc>>, sqlx::Error> {
    store::blocked_until(pool, scope::REAUTH_ACCOUNT, &LimitKey::id(account)).await
}

/// One consecutive wrong current password for the account; from the
/// threshold on, each failure doubles the delay.
pub async fn reauth_failed(
    pool: &PgPool,
    cfg: &RateLimitConfig,
    account: Uuid,
) -> Result<(), sqlx::Error> {
    store::record_failure(
        pool,
        scope::REAUTH_ACCOUNT,
        &LimitKey::id(account),
        cfg.reauth_backoff_threshold,
        cfg.reauth_backoff_base_secs,
        cfg.reauth_backoff_cap_secs,
    )
    .await?;
    Ok(())
}

/// A right current password ends the consecutive-failure run.
pub async fn reauth_succeeded(pool: &PgPool, account: Uuid) -> Result<(), sqlx::Error> {
    store::clear(pool, scope::REAUTH_ACCOUNT, &LimitKey::id(account)).await
}

/// Throttle rows idle this long (and not blocking) are swept. No counted
/// window is longer, so a swept row never still limited anyone; a run of
/// consecutive failures ends with its row.
const IDLE_RETENTION_SECS: f64 = 86_400.0;

/// The periodic sweep of idle throttle rows — same shape as the account
/// reaper (onboarding.rs).
pub async fn gc_loop(pool: PgPool, interval_secs: u64) {
    let mut ticker = tokio::time::interval(std::time::Duration::from_secs(interval_secs));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        ticker.tick().await;
        match store::sweep_idle(&pool, IDLE_RETENTION_SECS).await {
            Ok(0) => {}
            Ok(n) => tracing::debug!(rows = n, "rate-limit GC swept idle rows"),
            Err(e) => tracing::warn!(error = %e, "rate-limit GC sweep failed"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(pairs: &[(&str, &str)]) -> anyhow::Result<RateLimitConfig> {
        RateLimitConfig::from_lookup(|var| {
            pairs
                .iter()
                .find(|(k, _)| *k == var)
                .map(|(_, v)| (*v).to_owned())
        })
    }

    /// Every variable the parse asks for, in its own order, so the
    /// refusal below covers each one without a second list to drift.
    fn every_override() -> Vec<String> {
        let asked = std::cell::RefCell::new(Vec::new());
        RateLimitConfig::from_lookup(|var| {
            asked.borrow_mut().push(var.to_owned());
            None
        })
        .expect("defaults");
        asked.into_inner()
    }

    /// No override gives zero a meaning (development.md): a zero window
    /// refuses everyone on its surface, a zero live cap issues no device
    /// lock, and a zero code-try cap disables a code on its first wrong
    /// try, so a zero or a negative figure refuses the start and names
    /// the variable, as a word already does.
    ///
    /// A zero, negative or non-integer rate limit override refuses the start and names its variable.
    /// ´claim:ratelimit:a-zero-figure-refuses-the-start´
    #[test]
    fn a_zero_or_negative_override_refuses_the_start() {
        let vars = every_override();
        assert_eq!(vars.len(), 25);
        for var in &vars {
            for raw in ["0", "-3", "many"] {
                let err = match read(&[(var.as_str(), raw)]) {
                    Ok(_) => panic!("{var}={raw} must refuse the start"),
                    Err(err) => format!("{err:#}"),
                };
                assert!(err.contains(var.as_str()), "{var}={raw}: {err}");
            }
        }
    }

    /// A positive figure reads over its default, one is the smallest
    /// accepted, and an unset variable keeps the default.
    ///
    /// A positive rate limit override reads over its default; an unset one keeps it.
    /// ´claim:ratelimit:a-positive-figure-reads-over-the-default´
    #[test]
    fn a_positive_override_reads_over_the_default() {
        let defaults = read(&[]).expect("defaults");
        assert_eq!(defaults.signing.post.limit, 200);
        assert_eq!(defaults.device_lock_live_cap, 32);
        let set = read(&[
            ("RATE_LIMIT_SIGN_POST", "7"),
            ("RATE_LIMIT_DEVICE_LOCK_LIVE_CAP", "1"),
            ("RATE_LIMIT_EMAIL_CHANGE_CODE_TRIES", "1"),
        ])
        .expect("set");
        assert_eq!(set.signing.post.limit, 7);
        assert_eq!(set.device_lock_live_cap, 1);
        assert_eq!(set.email_change_code_tries, 1);
        assert_eq!(set.signing.comment.limit, defaults.signing.comment.limit);
    }
}
