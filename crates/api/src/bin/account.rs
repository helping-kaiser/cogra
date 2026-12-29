//! account — the operator's command for an account's freeze and its
//! deletion by CoGra (auth.md "A frozen account", "Deletion by CoGra";
//! development.md "The account CLI"). Not a request path: a freeze is a
//! row in `auth_account_freezes`, which the running server reads at the
//! account's next request, and a deletion is one claimed in
//! `auth_account_deletions`, which the running server's executor finishes.
//! It also cancels a deletion the holder asked for.
//!
//! Usage:
//!
//! ```text
//! account freeze       <handle|id>   put an ordinary freeze on it
//! account hold         <handle|id>   put it under a legal hold
//! account release-hold <handle|id>   turn its legal hold into an ordinary freeze
//! account unfreeze     <handle|id>   end whichever freeze stands
//! account show         [id]          what stands, every freeze it was under,
//!                                    and its deletion; without an id it asks
//!                                    for the handle
//! account delete       <handle|id> --cause <rules|legal>
//!                                    delete a frozen account, for good
//! account cancel-deletion <id>       end the deletion its holder asked for,
//!                                    while it is not carried out
//! ```
//!
//! Every act can be repeated: the second time it changes nothing and says
//! so. `freeze` refuses a held account, so that a hold is never loosened by
//! an act that does not name it. `delete` says what it is about to do and
//! reads the account's full handle from standard input before it does it;
//! an input that ends, or gives no answer in time, deletes nothing.
//!
//! `cancel-deletion` ends what the holder's own `cancelAccountDeletion`
//! ends, and is refused under a freeze as the holder is. It asks for the
//! account's full handle as `delete` does.
//!
//! `show` takes no handle as an argument. A command line stays in the
//! shell's history and the host's logs; an answer typed at a question does
//! not.
//!
//! It never migrates, and refuses a database whose migrations are not the
//! ones it carries.

use anyhow::{Context, bail};
use api::operator_cli::{self, ANSWER_WAIT, answer};
use common::l1::census::Family;
use postgres_store::PgPool;
use postgres_store::auth::{self as store, ActorIdentity};
use postgres_store::deletion::{self, ExecutedDeletion, OperatorCancel, PlatformRefusal};
use postgres_store::freeze::{self, Act, Freeze, FreezeKind, Outcome};
use postgres_store::removal::PlatformCause;
use uuid::Uuid;

const USAGE: &str =
    "usage: account <freeze | hold | release-hold | unfreeze> <handle or account id>
       account show [account id]
       account delete <handle or account id> --cause <rules | legal>
       account cancel-deletion <account id>";

/// Why `show` refuses an argument that is no id. It does not print the
/// argument back.
const SHOW_ASKS: &str = "show takes no handle on the command line, which stays in the shell's \
     history and the host's logs: run `account show` alone and type the handle when it asks, or \
     give the account's id";

/// Why `cancel-deletion` refuses an argument that is no id. It does not
/// print the argument back.
const CANCEL_TAKES_ID: &str =
    "cancel-deletion takes the account's id and no handle: `account show` prints it";

/// Which account the operator names. A handle is at most 30 characters and
/// has no hyphen, so none of them reads as an id.
#[derive(Debug, PartialEq, Eq)]
enum Named {
    Id(Uuid),
    Handle(String),
    /// By the handle typed when the command asks.
    Asked,
}

#[derive(Debug, PartialEq, Eq)]
enum Command {
    Act(Act),
    Show,
    Delete(PlatformCause),
    CancelDeletion,
}

/// A handle as the store spells it.
fn plain(handle: &str) -> String {
    handle.trim().trim_start_matches('@').to_lowercase()
}

fn parse(args: impl IntoIterator<Item = String>) -> anyhow::Result<(Command, Named)> {
    let args: Vec<String> = args.into_iter().collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let (command, account) = match args.as_slice() {
        ["delete", account, "--cause", cause] => {
            let Some(cause) = PlatformCause::parse(cause) else {
                bail!("unknown cause {cause:?}\n{USAGE}");
            };
            (Command::Delete(cause), account)
        }
        ["delete", ..] => bail!("delete needs one account and its cause\n{USAGE}"),
        ["show"] => return Ok((Command::Show, Named::Asked)),
        ["show", account] => {
            let id = account.parse().ok().context(SHOW_ASKS)?;
            return Ok((Command::Show, Named::Id(id)));
        }
        ["cancel-deletion", account] => {
            let id = account.parse().ok().context(CANCEL_TAKES_ID)?;
            return Ok((Command::CancelDeletion, Named::Id(id)));
        }
        [command, account] => {
            let command = match *command {
                "freeze" => Command::Act(Act::Freeze),
                "hold" => Command::Act(Act::Hold),
                "release-hold" => Command::Act(Act::ReleaseHold),
                "unfreeze" => Command::Act(Act::Unfreeze),
                _ => bail!("unknown command\n{USAGE}"),
            };
            (command, account)
        }
        _ => bail!("{USAGE}"),
    };
    let named = match account.parse() {
        Ok(id) => Named::Id(id),
        Err(_) => Named::Handle(plain(account)),
    };
    Ok((command, named))
}

fn state(kind: Option<FreezeKind>) -> &'static str {
    match kind {
        None => "not frozen",
        Some(FreezeKind::Ordinary) => "ordinary freeze",
        Some(FreezeKind::Hold) => "legal hold",
    }
}

fn since(freeze: Option<Freeze>) -> String {
    match freeze {
        None => state(None).to_string(),
        Some(f) => format!("{} since {}", state(Some(f.kind)), f.began_at.to_rfc3339()),
    }
}

/// A deletion that was carried out, in one line.
fn deletion_line(deletion: &ExecutedDeletion) -> String {
    let by = match deletion.cause {
        None => "by its holder".to_string(),
        Some(cause) => format!("by CoGra, cause {}", cause.as_str()),
    };
    let state = if deletion.finished {
        "finished"
    } else {
        "still running, the server finishes it"
    };
    format!("{by} at {}, {state}", deletion.executed_at.to_rfc3339())
}

/// Why the account cannot be deleted now, and what would change that.
fn platform_refusal_line(refusal: &PlatformRefusal) -> String {
    match refusal {
        PlatformRefusal::NoAccount => "no account with a login".into(),
        PlatformRefusal::NotAMember => {
            "this is one of CoGra's own accounts, whose key CoGra holds; it is not a member's"
                .into()
        }
        PlatformRefusal::Executed(deletion) => {
            format!("already deleted {}", deletion_line(deletion))
        }
        PlatformRefusal::NotFrozen => {
            "the account is not frozen. `freeze` it first; only a frozen account is deleted".into()
        }
        PlatformRefusal::Held(hold) => format!(
            "{}. Under a legal hold nothing is deleted; `release-hold` turns it into an ordinary \
             freeze",
            since(Some(*hold))
        ),
        PlatformRefusal::HolderConfirmed { due } => format!(
            "the holder confirmed their own deletion of the account; the server carries it out {}",
            due.to_rfc3339()
        ),
        PlatformRefusal::InFlight => {
            "the account's registration was sent to Layer 1 and has not landed. Try again once it \
             has"
            .into()
        }
        PlatformRefusal::NothingPublic => {
            "this is an applicant with nothing on Layer 1, so there is no public account to mark \
             as deleted. It stays frozen"
                .into()
        }
    }
}

/// Carries out `delete`: refuses, or says what is about to happen, asks
/// for the full handle, and only then deletes. Every refusal is asked
/// again at the claim, under the account lock, so what changed while the
/// operator read is seen.
async fn delete(
    pool: &PgPool,
    account: &ActorIdentity,
    cause: PlatformCause,
) -> anyhow::Result<()> {
    if let Some(refusal) = deletion::platform_refusal(pool, account.id).await? {
        return refused(&refusal);
    }
    let address = account.realization_address.as_deref().unwrap_or_default();
    let families = [Family::Publish, Family::Review];
    let content = deletion::authored_content_nodes(pool, account.id, address, &families).await?;
    let posts = content
        .iter()
        .filter(|n| n.family == Family::Publish.as_str())
        .count();
    println!("now: {}", since(freeze::standing(pool, account.id).await?));
    println!("posts: {posts}, comments: {}", content.len() - posts);
    println!(
        "cause: {} (recorded, and shown to no reader)",
        cause.as_str()
    );
    println!(
        "This deletes the account, its name and profile, and every post and comment it wrote. \
         Readers see that CoGra deleted it."
    );
    println!("This cannot be undone, and the cause cannot be changed later.");
    println!(
        "CoGra loses the holder's mail address now: anything they must be told has to be sent \
         first."
    );
    println!(
        "Type the account's full handle to delete {} ({}), within {} minutes:",
        account.handle,
        account.id,
        ANSWER_WAIT.as_secs() / 60
    );
    let typed = answer(std::io::stdin(), ANSWER_WAIT).await?;
    if plain(&typed) != account.handle {
        bail!("nothing changed: that is not the account's handle");
    }
    match deletion::claim_for_platform(pool, account.id, cause).await? {
        Err(refusal) => refused(&refusal),
        Ok(_) => {
            println!(
                "deleted: the account is closed; the server finishes removing the content, \
                 usually within a minute"
            );
            println!("`show {}` says when it is finished", account.id);
            Ok(())
        }
    }
}

/// CoGra's own deletion asked for twice is no error: it is running or
/// done, as asked. Every other refusal is one.
fn refused(refusal: &PlatformRefusal) -> anyhow::Result<()> {
    let line = platform_refusal_line(refusal);
    if let PlatformRefusal::Executed(ExecutedDeletion { cause: Some(_), .. }) = refusal {
        println!("unchanged: {line}");
        return Ok(());
    }
    bail!("nothing changed: {line}")
}

/// Carries out `cancel-deletion`: refuses, or says what is pending, asks
/// for the full handle, and only then ends it. What stands is asked again
/// at the cancel, under the account lock, so what changed while the
/// operator read is seen, and the last line says what was ended.
async fn cancel_deletion(pool: &PgPool, account: &ActorIdentity) -> anyhow::Result<()> {
    let Some(pending) = pending_line(&deletion::operator_cancel(pool, account.id).await?)? else {
        return Ok(());
    };
    println!("pending: {pending}");
    println!(
        "This ends it: the account stays, and the mailed link no longer works. The holder is not \
         told by CoGra."
    );
    println!(
        "Type the account's full handle to cancel the deletion of {} ({}), within {} minutes:",
        account.handle,
        account.id,
        ANSWER_WAIT.as_secs() / 60
    );
    let typed = answer(std::io::stdin(), ANSWER_WAIT).await?;
    if plain(&typed) != account.handle {
        bail!("nothing changed: that is not the account's handle");
    }
    if let Some(ended) = pending_line(&deletion::cancel_for_operator(pool, account.id).await?)? {
        println!("cancelled: {ended}");
    }
    Ok(())
}

/// The pending deletion in words. None when there is none, which is said
/// and is no error; a deleted or frozen account is one.
fn pending_line(found: &OperatorCancel) -> anyhow::Result<Option<String>> {
    match found {
        OperatorCancel::Confirmed { due } => Ok(Some(format!(
            "the deletion its holder confirmed, due {}",
            due.to_rfc3339()
        ))),
        OperatorCancel::Requested => Ok(Some(
            "the deletion its holder requested and had not confirmed".to_string(),
        )),
        OperatorCancel::NothingPending => {
            println!("unchanged: no deletion is pending");
            Ok(None)
        }
        OperatorCancel::Deleted(deletion) => bail!(
            "nothing changed: already deleted {}",
            deletion_line(deletion)
        ),
        OperatorCancel::Frozen(freeze) => bail!(
            "nothing changed: {}. While a freeze stands the holder cannot cancel the deletion, \
             and neither can this command",
            since(Some(*freeze))
        ),
    }
}

/// The handle `show` was not given.
async fn asked_handle() -> anyhow::Result<String> {
    println!(
        "Type the account's handle to show it, within {} minutes:",
        ANSWER_WAIT.as_secs() / 60
    );
    Ok(plain(&answer(std::io::stdin(), ANSWER_WAIT).await?))
}

/// `.env` is read first, with the same precedence the server uses
/// (main.rs); `DATABASE_URL` names the database the change lands in.
/// Every answer ends with the confirmed deletion still running, if there
/// is one: the holder cannot cancel it while frozen, so whoever decides on
/// the freeze has to know.
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    if let Some(problem) = api::dotenv::read().problem() {
        eprintln!("warning: {problem}");
    }
    let (command, named) = parse(std::env::args().skip(1))?;

    let pool = operator_cli::database().await?;

    let account = match named {
        Named::Id(id) => store::actor_identity(&pool, id).await?,
        Named::Handle(handle) => store::actor_identity_by_handle(&pool, &handle).await?,
        Named::Asked => store::actor_identity_by_handle(&pool, &asked_handle().await?).await?,
    }
    .context("no such account")?;
    println!("{} ({})", account.handle, account.id);

    match command {
        Command::Act(act) => match freeze::apply(&pool, account.id, act).await? {
            Outcome::Changed { before, now } => {
                println!("was: {}", state(before));
                println!("now: {}", since(now));
            }
            Outcome::Unchanged(now) => println!("unchanged: {}", since(now)),
            Outcome::HoldStands(hold) => bail!(
                "nothing changed: {}. `release-hold` turns it into an ordinary freeze",
                since(Some(hold))
            ),
            Outcome::NoHold => bail!("nothing changed: the account is under no legal hold"),
            Outcome::NoAccount => bail!("no account with a login: a deleted one is not frozen"),
        },
        Command::Delete(cause) => return delete(&pool, &account, cause).await,
        Command::CancelDeletion => return cancel_deletion(&pool, &account).await,
        Command::Show => {
            println!("now: {}", since(freeze::standing(&pool, account.id).await?));
            for f in freeze::history(&pool, account.id).await? {
                let ended = f
                    .ended_at
                    .map_or("still stands".into(), |at| at.to_rfc3339());
                println!(
                    "    {}: {} to {ended}",
                    state(Some(f.kind)),
                    f.began_at.to_rfc3339()
                );
            }
            if let Some(deletion) = deletion::executed(&pool, account.id).await? {
                println!("deleted: {}", deletion_line(&deletion));
            }
        }
    }

    if let Some(at) = store::confirmed_account_deletion(&pool, account.id)
        .await?
        .and_then(|d| d.scheduled_for)
    {
        println!(
            "note: the holder confirmed the account's deletion; it is due {} and waits only while \
             a legal hold stands",
            at.to_rfc3339()
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(args: &[&str]) -> anyhow::Result<(Command, Named)> {
        parse(args.iter().map(|a| (*a).to_owned()))
    }

    /// The command and the account are both required, a handle may carry
    /// its at-sign, and an id is told apart from a handle. `show` alone
    /// asks for the handle. It refuses one as an argument, and so does
    /// `cancel-deletion`; neither prints it. A handle where the command
    /// belongs is not printed either.
    ///
    /// The operator names an account by handle or id; the show and the cancel take no handle as an argument.
    /// ´claim:freeze:the-operator-names-an-account-by-handle-or-id´
    #[test]
    fn an_account_is_named_by_handle_or_id() {
        let id = Uuid::new_v4();
        let hold = Command::Act(Act::Hold);
        assert_eq!(
            parsed(&["hold", "@Noa_1"]).expect("a handle"),
            (hold, Named::Handle("noa_1".into()))
        );
        assert_eq!(
            parsed(&["show", &id.to_string()]).expect("an id"),
            (Command::Show, Named::Id(id))
        );
        assert_eq!(
            parsed(&["show"]).expect("asks"),
            (Command::Show, Named::Asked)
        );
        assert_eq!(
            parsed(&["cancel-deletion", &id.to_string()]).expect("an id"),
            (Command::CancelDeletion, Named::Id(id))
        );
        for command in ["show", "cancel-deletion"] {
            let refused = parsed(&[command, "Noa_1"]).expect_err("no handle");
            assert!(!refused.to_string().contains("Noa"), "{refused}");
        }
        let swapped = parsed(&["Noa_1", "show"]).expect_err("no command");
        assert!(!swapped.to_string().contains("Noa"), "{swapped}");
        for bad in [
            &["freeze"][..],
            &["thaw", "noa"],
            &["freeze", "noa", "mia"],
            &["show", "noa", "mia"],
            &["cancel-deletion"],
            &[],
        ] {
            assert!(parsed(bad).is_err(), "{bad:?}");
        }
    }

    /// Deleting takes the account and the cause, spelled in full: a
    /// missing, unknown or misplaced one is an error, never a default.
    ///
    /// The deletion command takes no default cause and no short form.
    /// ´claim:deletion:the-command-has-no-default-cause´
    #[test]
    fn a_deletion_names_its_cause() {
        for (spelled, cause) in [
            ("rules", PlatformCause::Rules),
            ("legal", PlatformCause::Legal),
        ] {
            assert_eq!(
                parsed(&["delete", "@Noa", "--cause", spelled]).expect("a cause"),
                (Command::Delete(cause), Named::Handle("noa".into()))
            );
        }
        for bad in [
            &["delete", "noa"][..],
            &["delete", "--cause", "rules"],
            &["delete", "noa", "--cause"],
            &["delete", "noa", "--cause", "other"],
            &["delete", "noa", "--cause", "rules", "--yes"],
            &["delete", "--cause", "rules", "noa"],
            &["freeze", "noa", "--cause", "rules"],
        ] {
            assert!(parsed(bad).is_err(), "{bad:?}");
        }
    }
}
