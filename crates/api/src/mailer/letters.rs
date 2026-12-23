//! ´mod:module:letters´
//!
//! The words of the account mails (auth.md "Link URLs"): one function per
//! mail, called by the flow that sends it. The content-report mail stays
//! with its feature ([`crate::report`]).

use super::Mail;
use crate::auth::{
    DELETION_GRACE_DAYS, DELETION_LINK_TTL_DAYS, EMAIL_CHANGE_TTL_HOURS, PASSWORD_RESET_TTL_MINUTES,
};
use crate::onboarding::UNVERIFIED_TTL_DAYS;

/// The registration's verification mail: the link (auth.md "Link URLs")
/// and the unverified account's expiry.
pub(crate) fn signup_verification_mail(to: String, web_origin: &str, token: &str) -> Mail {
    Mail {
        to,
        subject: "Verify your CoGra email".into(),
        body: format!(
            "Verify your email: {web_origin}/verify?token={token}\n\nThe account expires in {UNVERIFIED_TTL_DAYS} days if unverified."
        ),
    }
}

/// The resent verification mail: the rotated link.
pub(crate) fn resend_verification_mail(to: String, web_origin: &str, token: &str) -> Mail {
    Mail {
        to,
        subject: "Verify your CoGra email".into(),
        body: format!("Verify your email: {web_origin}/verify?token={token}"),
    }
}

/// The password-reset link (auth.md "Password reset").
pub(crate) fn reset_mail(to: String, web_origin: &str, token: &str) -> Mail {
    Mail {
        to,
        subject: "Reset your CoGra password".into(),
        body: format!(
            "Reset your password: {web_origin}/reset?token={token}\n\nValid {PASSWORD_RESET_TTL_MINUTES} minutes."
        ),
    }
}

/// The current-address half of an email change. The code ends the body
/// after the last `: `, where the dev mailer's reader finds bare tokens.
pub(crate) fn code_mail(to: String, code: &str) -> Mail {
    Mail {
        to,
        subject: "Confirm your CoGra email change".into(),
        body: format!("Your confirmation code (valid {EMAIL_CHANGE_TTL_HOURS} h): {code}"),
    }
}

/// The new-address half of an email change: the change link, or — on the
/// unverified carve-out — the account's verification link, which is the
/// carve-out's whole proof (auth.md "Link URLs").
pub(crate) fn link_mail(to: String, requires_code: bool, web_origin: &str, token: &str) -> Mail {
    let (subject, line, path) = if requires_code {
        (
            "Confirm your new CoGra address",
            "Confirm your new address",
            "email-change",
        )
    } else {
        ("Verify your CoGra email", "Verify your email", "verify")
    };
    Mail {
        to,
        subject: subject.into(),
        body: format!(
            "{line} (valid {EMAIL_CHANGE_TTL_HOURS} h): {web_origin}/{path}?token={token}"
        ),
    }
}

/// The account-deletion confirmation, to the verified address on file
/// (auth.md "Self-service deletion"). The link is the capability
/// (auth.md "Link URLs").
pub(crate) fn deletion_mail(to: String, web_origin: &str, token: &str) -> Mail {
    Mail {
        to,
        subject: "Confirm the deletion of your CoGra account".into(),
        body: format!(
            "Confirm the deletion of your account (link valid {DELETION_LINK_TTL_DAYS} days): {web_origin}/delete-account?token={token}\n\nOpening the link starts a {DELETION_GRACE_DAYS}-day grace period; until it ends, you can cancel from any device."
        ),
    }
}

/// The notice that the key backup's recovery code was replaced, to the
/// account's address on file.
pub(crate) fn recovery_code_replaced_mail(to: String) -> Mail {
    Mail {
        to,
        subject: "Your CoGra recovery code was replaced".into(),
        body: "Someone replaced the recovery code on your CoGra \
               account just now. Your previous code no longer opens \
               your key backup.\n\n\
               If that was you, nothing to do — keep the new code safe.\n\n\
               If it wasn't, someone has access to a device holding \
               your actor key. Sign out every session and change your \
               password from Settings."
            .into(),
    }
}
