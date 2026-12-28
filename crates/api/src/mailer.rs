//! ´mod:module:mailer´
//!
//! Outbound mail (auth.md: verification, reset, and email-change
//! messages).
//!
//! The trait is the seam, and `MAILER` picks its implementation at boot
//! (development.md "Environment Variables"):
//!
//! - `dev`, the default, is [`DevMailer`]. It logs the full message, which is
//!   also how links and codes surface during hand testing, and appends it to
//!   `DEV_MAILER_LOG` when that is set.
//! - `smtp` is [`SmtpMailer`]: delivery through `SMTP_URL` from `MAIL_FROM`,
//!   with no body in the log ([`smtp`]).
//!
//! [`config`] reads the choice and refuses the configurations that would mail
//! the wrong way.
//! [`letters`] holds the words of the account mails.

pub mod config;
pub(crate) mod letters;
pub mod smtp;

use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::Arc;

pub use config::{MailerConfig, MailerConfigError, SmtpConfig, SmtpSecurity};
pub use smtp::SmtpMailer;

/// The mailer the configuration names, logged at boot without credentials.
/// The SMTP mailer also checks its server in the background, so an
/// unreachable or refusing server shows as an `error` line at boot instead of
/// at the first signup; the check never holds the boot.
pub fn build(config: MailerConfig) -> Result<Arc<dyn Mailer>, lettre::transport::smtp::Error> {
    match config {
        MailerConfig::Dev { log_file } => {
            tracing::info!(
                log_file = log_file.as_ref().map(|p| p.display().to_string()),
                "outbound mail: the dev mailer logs every message and sends none"
            );
            Ok(Arc::new(DevMailer::new(log_file)))
        }
        MailerConfig::Smtp(smtp) => {
            let mailer = SmtpMailer::from_config(&smtp)?;
            tracing::info!(
                host = smtp.host(),
                port = smtp.port(),
                security = smtp.security().as_str(),
                authenticated = smtp.authenticated(),
                from = %smtp.from(),
                timeout_secs = smtp.timeout().as_secs(),
                "outbound mail: SMTP"
            );
            let probe = mailer.clone();
            tokio::spawn(async move { probe.check_connection().await });
            Ok(Arc::new(mailer))
        }
    }
}

/// One outbound message. Bodies are plain text carrying the flow's link
/// or code.
#[derive(Debug, Clone)]
pub struct Mail {
    pub to: String,
    pub subject: String,
    pub body: String,
}

/// The per-environment web origin every link the API mails rides on
/// (auth.md "Link URLs"): `<web-origin>/verify`, `/reset`,
/// `/email-change` and `/delete-account`, each with `?token=<token>`.
#[derive(Debug, Clone)]
pub struct WebOrigin(pub String);

/// The delivery seam. Sending is best-effort from the caller's view — a
/// flow never fails because mail did; the user path for a lost message
/// is the resend verb.
pub trait Mailer: Send + Sync {
    fn send(&self, mail: Mail) -> Pin<Box<dyn Future<Output = ()> + Send + '_>>;
}

/// Development delivery: the message lands in the log and, when a log
/// file is configured, is appended there — one place to read out-of-band
/// secrets during hand tests instead of grepping the process log. The
/// append is best-effort like the send itself: a file problem is logged
/// and the flow that mailed carries on.
pub struct DevMailer {
    log_file: Option<PathBuf>,
}

impl DevMailer {
    /// `log_file` unset means no file logging (the process log only).
    pub fn new(log_file: Option<PathBuf>) -> Self {
        Self { log_file }
    }
}

impl Mailer for DevMailer {
    fn send(&self, mail: Mail) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
        Box::pin(async move {
            tracing::info!(
                to = %mail.to,
                subject = %mail.subject,
                body = %mail.body,
                "dev mailer: outbound message"
            );
            if let Some(path) = &self.log_file
                && let Err(e) = append(path, &mail).await
            {
                tracing::warn!(
                    error = %e,
                    path = %path.display(),
                    "dev mailer: appending to the log file failed"
                );
            }
        })
    }
}

/// Appends one message to the configured sink, creating the path on the
/// way.
///
/// The flush is not optional. `write_all` hands the bytes to a blocking
/// task and returns before that task has necessarily run, and tokio's own
/// documentation is explicit: "a file will not be closed immediately when
/// it goes out of scope if there are any IO operations that have not yet
/// completed", and "to ensure that a file is closed immediately when it
/// is dropped, you should call `flush` before dropping it". Without it a
/// message can be sent, the send awaited, and the message still be absent
/// from the file — and any write error goes with the handle instead of
/// reaching the caller.
async fn append(path: &Path, mail: &Mail) -> std::io::Result<()> {
    use tokio::io::AsyncWriteExt;

    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        tokio::fs::create_dir_all(parent).await?;
    }
    let entry = format!(
        "{} | to: {} | subject: {}\n{}\n\n",
        chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        mail.to,
        mail.subject,
        mail.body,
    );
    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .await?;
    file.write_all(entry.as_bytes()).await?;
    file.flush().await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mail(to: &str, subject: &str, body: &str) -> Mail {
        Mail {
            to: to.into(),
            subject: subject.into(),
            body: body.into(),
        }
    }

    /// Messages append in send order under an RFC 3339 header, and the
    /// configured path is created on the way — a nested target exercises
    /// that, since the usual `tmp_dev/` does not exist on a fresh
    /// checkout.
    ///
    /// The awaited send is the whole contract this pins: a message that
    /// has been sent is readable from the file. It failed intermittently
    /// on exactly the second message before `append` flushed, which is
    /// the shape of the underlying defect rather than of the test.
    ///
    /// The configured sink is created on the way and every message appends to it in send order under a dated header.
    /// ´claim:mail:the-sink-is-created-and-appended-in-order´
    #[tokio::test]
    async fn appends_each_message_to_the_configured_file() {
        let dir = std::env::temp_dir().join(format!("cogra-mailer-{}", uuid::Uuid::new_v4()));
        let path = dir.join("nested").join("mailer.log");
        let mailer = DevMailer::new(Some(path.clone()));

        mailer
            .send(mail("a@example.com", "first", "token 111"))
            .await;
        mailer
            .send(mail("b@example.com", "second", "token 222"))
            .await;

        let logged = tokio::fs::read_to_string(&path).await.expect("log file");
        let header = logged.lines().next().expect("header line");
        let (timestamp, rest) = header.split_once(" | ").expect("timestamped header");
        chrono::DateTime::parse_from_rfc3339(timestamp).expect("RFC 3339 timestamp");
        assert_eq!(rest, "to: a@example.com | subject: first");
        assert!(logged.contains("token 111"));
        assert!(logged.contains("to: b@example.com | subject: second"));
        assert!(logged.contains("token 222"));
        let first = logged.find("token 111").expect("first body");
        let second = logged.find("token 222").expect("second body");
        assert!(first < second, "entries append in send order");

        tokio::fs::remove_dir_all(&dir).await.ok();
    }

    /// The unset path stays a plain log-and-return: no file, no directory,
    /// no error.
    ///
    /// With no sink configured the mailer logs and returns, writing nothing and failing not at all.
    /// ´claim:mail:no-sink-is-a-log-and-return´
    #[tokio::test]
    async fn without_a_configured_file_only_the_log_line_is_emitted() {
        DevMailer::new(None)
            .send(mail("a@example.com", "subject", "body"))
            .await;
    }
}
