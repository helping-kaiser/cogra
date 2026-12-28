//! content — the operator's command for one post or comment (erasure.md
//! §5; development.md "The content CLI"). Not a request path: a removal is
//! a row in `content_removals`, which the running server's executor
//! carries out.
//!
//! Usage:
//!
//! ```text
//! content remove <post|comment> <id> --cause <rules|legal> --case <C-2026-1> --by <op1>
//!                                    remove it, for good
//! content show   <post|comment> <id>
//!                                    its order, and whose mark it wears
//! ```
//!
//! `remove` says what it is about to do and reads the piece's id from
//! standard input before it does it; an input that ends, or gives no
//! answer in time, removes nothing. Asking twice changes nothing and says
//! so. Neither act ever prints the piece's words, its title or its
//! author's mail address.
//!
//! It never migrates, and refuses a database whose migrations are not the
//! ones it carries.

use anyhow::bail;
use api::operator_cli::{self, ANSWER_WAIT, answer};
use postgres_store::PgPool;
use postgres_store::content_removal::{
    self as store, CaseNumber, ContentKind, NotFound, Operator, Order, Refusal,
};
use postgres_store::removal::{ACCOUNT_REMOVAL, AUTHOR_REMOVAL, PlatformCause, Removal};
use uuid::Uuid;

const USAGE: &str = "usage: content remove <post | comment> <id> --cause <rules | legal> \
     --case <C-2026-1> --by <op1>
       content show <post | comment> <id>";

#[derive(Debug, PartialEq, Eq)]
enum Command {
    Remove {
        cause: PlatformCause,
        case_number: CaseNumber,
        operator: Operator,
    },
    Show,
}

fn parse(args: impl IntoIterator<Item = String>) -> anyhow::Result<(Command, ContentKind, Uuid)> {
    let args: Vec<String> = args.into_iter().collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let (command, kind, id) = match args.as_slice() {
        [
            "remove",
            kind,
            id,
            "--cause",
            cause,
            "--case",
            case,
            "--by",
            by,
        ] => {
            let Some(cause) = PlatformCause::parse(cause) else {
                bail!("unknown cause {cause:?}\n{USAGE}");
            };
            let Some(case_number) = CaseNumber::parse(case) else {
                bail!(
                    "the case number is `C-`, the year and a number, as in C-2026-1, and nothing \
                     else\n{USAGE}"
                );
            };
            let Some(operator) = Operator::parse(by) else {
                bail!("the operator is `op` and a number, as in op1, never a name\n{USAGE}");
            };
            let command = Command::Remove {
                cause,
                case_number,
                operator,
            };
            (command, kind, id)
        }
        ["remove", ..] => {
            bail!(
                "remove needs one piece, its cause, its case and who asks, in this order\n{USAGE}"
            )
        }
        ["show", kind, id] => (Command::Show, kind, id),
        _ => bail!("{USAGE}"),
    };
    let Some(kind) = ContentKind::parse(kind) else {
        bail!("unknown kind {kind:?}\n{USAGE}");
    };
    let Ok(id) = id.parse() else {
        bail!("{id:?} is no id: it is the one in the address of the post or comment\n{USAGE}");
    };
    Ok((command, kind, id))
}

/// Why no piece answers to the id.
fn not_found_line(kind: ContentKind, not_found: NotFound) -> String {
    match not_found {
        NotFound::Unknown => format!("no {} with this id", kind.as_str()),
        NotFound::OtherKind(other) => {
            format!("this is a {}, not a {}", other.as_str(), kind.as_str())
        }
        NotFound::Carried => {
            "this waits with an application and was never published. It goes with its account"
                .to_string()
        }
    }
}

/// One order and how far its run is, in one line.
fn order_line(order: &Order) -> String {
    let state = order.finished_at.map_or_else(
        || "still running, the server finishes it".to_string(),
        |at| format!("finished {}", at.to_rfc3339()),
    );
    format!(
        "ordered by {} at {}, case {}, cause {}, {state}",
        order.operator,
        order.ordered_at.to_rfc3339(),
        order.case_number,
        order.cause.as_str()
    )
}

/// Whose mark a removed piece wears. A piece CoGra removed by itself has
/// an order; one that went with an account CoGra deleted has none.
fn remover(removal: &Removal, ordered: bool) -> &'static str {
    match removal.reason.as_str() {
        AUTHOR_REMOVAL => "by its author",
        ACCOUNT_REMOVAL => "with its author's account, which its holder deleted,",
        reason if PlatformCause::of_removal_reason(reason).is_some() => {
            if ordered {
                "by CoGra"
            } else {
                "with its author's account, which CoGra deleted,"
            }
        }
        _ => "by moderation",
    }
}

fn removal_line(removal: &Removal, ordered: bool) -> String {
    format!(
        "removed {} at {}",
        remover(removal, ordered),
        removal.at.to_rfc3339()
    )
}

/// CoGra's own removal asked for twice is no error: it is running or done,
/// as asked. Every other refusal is one.
fn refused(kind: ContentKind, refusal: &Refusal) -> anyhow::Result<()> {
    match refusal {
        Refusal::Ordered(order) => {
            println!("unchanged: {}", order_line(order));
            Ok(())
        }
        Refusal::Removed(removal) => {
            bail!("nothing changed: already {}", removal_line(removal, false))
        }
        Refusal::NotFound(not_found) => {
            bail!("nothing changed: {}", not_found_line(kind, *not_found))
        }
    }
}

/// Carries out `remove`: refuses, or says what is about to happen, asks
/// for the piece's id, and only then writes the order. Every refusal is
/// asked again as the row is written, under the piece's lock, so what
/// changed while the operator read is seen.
async fn remove(
    pool: &PgPool,
    kind: ContentKind,
    id: Uuid,
    cause: PlatformCause,
    case_number: &CaseNumber,
    operator: &Operator,
) -> anyhow::Result<()> {
    let piece = {
        let mut conn = pool.acquire().await?;
        match store::removable(&mut conn, kind, id).await? {
            Ok(piece) => piece,
            Err(refusal) => return refused(kind, &refusal),
        }
    };
    let extent = store::extent(pool, &piece).await?;
    let word = kind.as_str();
    println!("{word} {id}");
    println!("author: {} ({})", piece.author_handle, piece.author_id);
    println!("written: {}", piece.written_at.to_rfc3339());
    println!("versions: {}, pictures: {}", extent.versions, extent.media);
    match extent.media_elsewhere {
        0 => {}
        1 => println!(
            "1 of its pictures also stands in other posts, comments or profiles and stays there"
        ),
        n => println!(
            "{n} of its pictures also stand in other posts, comments or profiles and stay there"
        ),
    }
    if extent.held {
        println!(
            "the author's account: under a legal hold. The original stays in the archive, so \
             this is allowed"
        );
    }
    println!(
        "the author's account has a verified mail address: {}",
        if extent.mail_verified { "yes" } else { "no" }
    );
    println!(
        "cause: {} (recorded, and shown to no reader)",
        cause.as_str()
    );
    println!("Readers see that CoGra removed it. This cannot be undone.");
    println!("The author is not told by CoGra. Anything they must be told is sent by hand.");
    println!(
        "The case number to quote in the mail to the author is {}.",
        case_number.as_str()
    );
    println!(
        "Type the {word}'s id again to remove it, within {} minutes:",
        ANSWER_WAIT.as_secs() / 60
    );
    let typed = answer(std::io::stdin(), ANSWER_WAIT).await?;
    if typed.trim() != id.to_string() {
        bail!("nothing changed: that is not the {word}'s id");
    }
    match store::order(pool, kind, id, cause, case_number, operator).await? {
        Err(refusal) => refused(kind, &refusal),
        Ok(_) => {
            println!("ordered: the server removes it, usually within a minute");
            println!("`show {word} {id}` says when it is finished");
            Ok(())
        }
    }
}

/// Carries out `show`.
async fn show(pool: &PgPool, kind: ContentKind, id: Uuid) -> anyhow::Result<()> {
    let mut conn = pool.acquire().await?;
    let standing = match store::standing(&mut conn, kind, id).await? {
        Ok(standing) => standing,
        Err(not_found) => bail!("{}", not_found_line(kind, not_found)),
    };
    let word = kind.as_str();
    println!("{word} {id}");
    println!(
        "order: {}",
        standing
            .order
            .as_ref()
            .map_or_else(|| "none".to_string(), order_line)
    );
    let mark = match (&standing.removal, &standing.piece) {
        (Some(removal), _) => removal_line(removal, standing.order.is_some()),
        (None, Some(_)) => format!("none, readers see the {word}"),
        (None, None) => format!("none, the {word} never landed and is gone"),
    };
    println!("mark: {mark}");
    Ok(())
}

/// `.env` is read first, with the same precedence the server uses
/// (main.rs); `DATABASE_URL` names the database the order lands in.
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    if let Some(problem) = api::dotenv::read().problem() {
        eprintln!("warning: {problem}");
    }
    let (command, kind, id) = parse(std::env::args().skip(1))?;
    let pool = operator_cli::database().await?;
    match command {
        Command::Remove {
            cause,
            case_number,
            operator,
        } => remove(&pool, kind, id, cause, &case_number, &operator).await,
        Command::Show => show(&pool, kind, id).await,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Removing takes the piece, the cause, the case and the operator,
    /// spelled in full and in order: a missing, unknown or misplaced one is
    /// an error, never a default, and nothing skips the question.
    ///
    /// The removal command takes no default and no flag that skips its question.
    /// ´claim:removal:the-command-has-no-defaults´
    #[test]
    fn a_removal_names_everything() {
        let id = Uuid::new_v4().to_string();
        let parsed = |args: &str| parse(args.replace("ID", &id).split(' ').map(str::to_owned));
        let full = "remove post ID --cause rules --case C-2026-1 --by op1";
        let (command, kind, read) = parsed(full).expect("a full command");
        assert_eq!((kind, read.to_string()), (ContentKind::Post, id.clone()));
        assert_eq!(
            command,
            Command::Remove {
                cause: PlatformCause::Rules,
                case_number: CaseNumber::parse("C-2026-1").expect("a case"),
                operator: Operator::parse("op1").expect("an operator"),
            }
        );
        assert!(parsed("show comment ID").is_ok());
        for bad in [
            "",
            "show",
            "show ID",
            "show chat ID",
            "show post sol",
            "remove post ID",
            "remove post ID --cause rules",
            "remove post ID --cause rules --case C-2026-1",
            "remove post ID --case C-2026-1 --by op1",
            "remove post ID --cause other --case C-2026-1 --by op1",
            "remove post ID --case C-2026-1 --cause rules --by op1",
            "remove ID --cause rules --case C-2026-1 --by op1",
            "remove post ID --cause rules --case C-2026-1 --by op1 --yes",
        ] {
            assert!(parsed(bad).is_err(), "{bad:?}");
        }
    }
}
