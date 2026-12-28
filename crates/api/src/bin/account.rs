//! account — the operator's command for an account's freeze and its
//! deletion by CoGra (auth.md "A frozen account", "Deletion by CoGra";
//! development.md "The account CLI"). Not a request path: a freeze is a
//! row in `auth_account_freezes`, which the running server reads at the
//! account's next request, and a deletion is one claimed in
//! `auth_account_deletions`, which the running server's executor finishes.
//!
//! Usage:
//!
//! ```text
//! account freeze       <handle|id>   put an ordinary freeze on it
//! account hold         <handle|id>   put it under a legal hold
//! account release-hold <handle|id>   turn its legal hold into an ordinary freeze
//! account unfreeze     <handle|id>   end whichever freeze stands
//! account show         <handle|id>   what stands, every freeze it was under,
//!                                    and its deletion
//! account delete       <handle|id> --cause <rules|legal>
//!                                    delete a frozen account, for good
//! ```
//!
//! Every act can be repeated: the second time it changes nothing and says
//! so. `freeze` refuses a held account, so that a hold is never loosened by
//! an act that does not name it. `delete` says what it is about to do and
//! reads the account's full handle from standard input before it does it;
//! an input that ends, or gives no answer in time, deletes nothing.
//!
//! It never migrates, and refuses a database whose migrations are not the
//! ones it carries.

use std::io::{BufRead, BufReader, Read};
use std::time::Duration;

use anyhow::{Context, bail};
use common::l1::census::Family;
use postgres_store::auth::{self as store, ActorIdentity};
use postgres_store::deletion::{self, ExecutedDeletion, PlatformRefusal};
use postgres_store::freeze::{self, Act, Freeze, FreezeKind, Outcome};
use postgres_store::removal::PlatformCause;
use postgres_store::{MigrationSet, PgPool, SchemaMatch};
use tokio::sync::oneshot;
use uuid::Uuid;

const USAGE: &str =
    "usage: account <freeze | hold | release-hold | unfreeze | show> <handle or account id>
       account delete <handle or account id> --cause <rules | legal>";

/// Which account the operator names. A handle is at most 30 characters and
/// has no hyphen, so none of them reads as an id.
#[derive(Debug, PartialEq, Eq)]
enum Named {
    Id(Uuid),
    Handle(String),
}

#[derive(Debug, PartialEq, Eq)]
enum Command {
    Act(Act),
    Show,
    Delete(PlatformCause),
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
        [command, account] => {
            let command = match *command {
                "freeze" => Command::Act(Act::Freeze),
                "hold" => Command::Act(Act::Hold),
                "release-hold" => Command::Act(Act::ReleaseHold),
                "unfreeze" => Command::Act(Act::Unfreeze),
                "show" => Command::Show,
                other => bail!("unknown command {other:?}\n{USAGE}"),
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

fn side(set: MigrationSet) -> String {
    match set.newest {
        None => "no migrations".into(),
        Some(newest) => format!("{} migrations, newest {newest}", set.count),
    }
}

/// The line for a database this command must not touch, or None when both
/// carry the same migrations. On a server the API's own start is what
/// migrates: a deploy backs the database up before it, and this command
/// would move the schema outside that backup.
fn refusal(schema: SchemaMatch) -> Option<String> {
    let why = match schema {
        SchemaMatch::Matching => return None,
        SchemaMatch::Behind {
            missing,
            database,
            binary,
        } => format!(
            "the database is behind this command: migration {missing} is not applied (database: \
             {}; command: {}). Starting the API of the same version migrates it; on a dev \
             machine: `make migrate`",
            side(database),
            side(binary)
        ),
        SchemaMatch::Ahead {
            unknown,
            database,
            binary,
        } => format!(
            "the database is ahead of this command: it has migration {unknown}, which this \
             command does not know (database: {}; command: {}). Use the image that matches the \
             database",
            side(database),
            side(binary)
        ),
        SchemaMatch::Changed { version } => format!(
            "migration {version} in the database differs from the one this command carries \
             (checksum). Use the image that matches the database"
        ),
    };
    Some(format!("refused, nothing changed: {why}"))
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

/// How long the question before a deletion waits. It covers reading what the
/// command printed and typing the handle. An operator whose connection
/// drops leaves the command running in its container with an input nobody
/// can answer and nothing closes, so the command itself has to end.
const ANSWER_WAIT: Duration = Duration::from_secs(5 * 60);

/// The one line typed into `input`. An input that ends before anything was
/// typed, that cannot be read, or that says nothing within `wait` is an
/// error saying that nothing was changed.
///
/// A blocking read cannot be cancelled, so it gets a thread of its own, as
/// tokio's `io::stdin` advises for interactive input: the runtime does not
/// wait for that thread at its end, and the process ends it.
async fn answer(input: impl Read + Send + 'static, wait: Duration) -> anyhow::Result<String> {
    const UNREAD: &str = "nothing changed: the answer could not be read";
    let (send, receive) = oneshot::channel();
    std::thread::Builder::new()
        .name("answer".into())
        .spawn(move || {
            let mut line = String::new();
            let read = BufReader::new(input).read_line(&mut line).map(|_| line);
            let _ = send.send(read);
        })
        .context(UNREAD)?;
    let Ok(read) = tokio::time::timeout(wait, receive).await else {
        bail!("nothing changed: no answer came in time. Run the command again to be asked again");
    };
    let line = read.context(UNREAD)?.context(UNREAD)?;
    if line.is_empty() {
        bail!(
            "nothing changed: no answer could be read. The command's input may not be attached; \
             in a container it needs `exec -i`"
        );
    }
    Ok(line)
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

    let database_url =
        std::env::var("DATABASE_URL").context("DATABASE_URL must be set (see .env.example)")?;
    let pool = postgres_store::connect(&database_url)
        .await
        .context("connecting to PostgreSQL")?;
    let schema = postgres_store::compare_migrations(&pool)
        .await
        .context("reading the applied migrations")?;
    if let Some(line) = refusal(schema) {
        bail!(line);
    }

    let account = match &named {
        Named::Id(id) => store::actor_identity(&pool, *id).await?,
        Named::Handle(handle) => store::actor_identity_by_handle(&pool, handle).await?,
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
    /// its at-sign, and an id is told apart from a handle.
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
        for bad in [
            &["freeze"][..],
            &["thaw", "noa"],
            &["freeze", "noa", "mia"],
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

    /// An empty line is an answer, and so is one the input ends after. An
    /// input that ends at once, or fails, is none, and says so.
    ///
    /// An input that ends or fails before any answer is told apart from a wrong handle.
    /// ´claim:deletion:no-answer-is-not-a-wrong-one´
    #[tokio::test]
    async fn an_answer_is_told_apart_from_none() {
        for typed in ["\n", "noa\n", "noa"] {
            assert_eq!(
                answer(typed.as_bytes(), ANSWER_WAIT).await.expect("a line"),
                typed
            );
        }
        let ended = answer(std::io::empty(), ANSWER_WAIT)
            .await
            .expect_err("ended");
        assert!(
            ended
                .to_string()
                .starts_with("nothing changed: no answer could be read. "),
            "{ended}"
        );
        let failed = answer(&b"\xff\n"[..], ANSWER_WAIT)
            .await
            .expect_err("no text");
        assert_eq!(
            failed.to_string(),
            "nothing changed: the answer could not be read"
        );
    }

    /// The input stays open and silent, as a dropped connection leaves it.
    /// The outer limit is what a command that waits for ever would meet.
    ///
    /// The deletion's question closes by itself when nobody answers it.
    /// ´claim:deletion:the-question-closes-unanswered´
    #[tokio::test]
    async fn the_question_closes_when_nobody_answers() {
        let (silent, open) = std::io::pipe().expect("a pipe");
        let asked = answer(silent, Duration::from_millis(50));
        let unanswered = tokio::time::timeout(Duration::from_secs(20), asked)
            .await
            .expect("the question closes")
            .expect_err("no answer");
        assert!(
            unanswered
                .to_string()
                .starts_with("nothing changed: no answer came in time. "),
            "{unanswered}"
        );
        drop(open);
    }
}
