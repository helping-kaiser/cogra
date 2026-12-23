//! account — the operator's command for an account's freeze (auth.md "A
//! frozen account"; development.md "The account CLI"). Not a request path:
//! it writes `auth_account_freezes`, and the running server reads the
//! change at the account's next request.
//!
//! Usage:
//!
//! ```text
//! account freeze       <handle|id>   put an ordinary freeze on it
//! account hold         <handle|id>   put it under a legal hold
//! account release-hold <handle|id>   turn its legal hold into an ordinary freeze
//! account unfreeze     <handle|id>   end whichever freeze stands
//! account show         <handle|id>   what stands, and every freeze it was under
//! ```
//!
//! Every act can be repeated: the second time it changes nothing and says
//! so. `freeze` refuses a held account, so that a hold is never loosened by
//! an act that does not name it.
//!
//! It never migrates, and refuses a database whose migrations are not the
//! ones it carries.

use anyhow::{Context, bail};
use postgres_store::auth as store;
use postgres_store::freeze::{self, Act, Freeze, FreezeKind, Outcome};
use postgres_store::{MigrationSet, SchemaMatch};
use uuid::Uuid;

const USAGE: &str =
    "usage: account <freeze | hold | release-hold | unfreeze | show> <handle or account id>";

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
}

fn parse(args: impl IntoIterator<Item = String>) -> anyhow::Result<(Command, Named)> {
    let args: Vec<String> = args.into_iter().collect();
    let [command, account] = args.as_slice() else {
        bail!("{USAGE}");
    };
    let command = match command.as_str() {
        "freeze" => Command::Act(Act::Freeze),
        "hold" => Command::Act(Act::Hold),
        "release-hold" => Command::Act(Act::ReleaseHold),
        "unfreeze" => Command::Act(Act::Unfreeze),
        "show" => Command::Show,
        other => bail!("unknown command {other:?}\n{USAGE}"),
    };
    let named = match account.parse() {
        Ok(id) => Named::Id(id),
        Err(_) => Named::Handle(account.trim_start_matches('@').to_lowercase()),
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

/// `.env` is read first, with the same precedence the server uses
/// (main.rs); `DATABASE_URL` names the database the freeze lands in.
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
}
