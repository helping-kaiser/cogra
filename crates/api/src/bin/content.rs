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
//! author's mail address. A piece that was removed before is taken as long
//! as anything of it stands, and keeps the mark it has.
//!
//! It never migrates, and refuses a database whose migrations are not the
//! ones it carries.

use anyhow::bail;
use std::time::Duration;

use api::operator_cli::{self, ANSWER_WAIT, answer};
use api::operator_removal::{interval_secs, open_for, overdue_after};
use postgres_store::PgPool;
use postgres_store::content_removal::{
    self as store, CaseNumber, ContentKind, Mark, NotFound, Operator, Order, Refusal, Remover,
};
use postgres_store::deletion;
use postgres_store::removal::PlatformCause;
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
        bail!(
            "{id:?} is no id: a post's id is in its address, `/posts/<id>`, and a comment's id is \
             the `comment=` part of `/posts/<post id>?comment=<id>`\n{USAGE}"
        );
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

/// A length of time in one whole unit.
fn age(open: Duration) -> String {
    let secs = open.as_secs();
    match secs {
        0..120 => format!("{secs} seconds"),
        120..7200 => format!("{} minutes", secs / 60),
        7200..172_800 => format!("{} hours", secs / 3600),
        _ => format!("{} days", secs / 86_400),
    }
}

/// One order and how far its run is, in one line. This command cannot see
/// whether a server runs, so an open order says how long it is open, and
/// past `overdue` that it is not finishing.
fn order_line(order: &Order, overdue: Duration) -> String {
    let open = open_for(order);
    let state = match order.finished_at {
        Some(at) => format!("finished {}", at.to_rfc3339()),
        None if open > overdue => format!(
            "open for {} and NOT finishing: no server is running, its run fails each time, or a \
             part of the piece still stands after each run. The server's log names the class",
            age(open)
        ),
        None => format!("open for {}, waiting for the server", age(open)),
    };
    format!(
        "ordered by {} at {}, case {}, cause {}, {state}",
        order.operator,
        order.ordered_at.to_rfc3339(),
        order.case_number,
        order.cause.as_str()
    )
}

/// Whose removal a mark is, as the end of a sentence.
fn remover(by: Remover) -> &'static str {
    match by {
        Remover::Author => "by its author",
        Remover::AccountByHolder => "with its author's account, which its holder deleted",
        Remover::AccountByPlatform => "with its author's account, which CoGra deleted",
        Remover::Platform => "by CoGra",
        Remover::Moderation => "by moderation",
    }
}

/// Whose removal readers are told it is, as the end of a sentence. The
/// API serves CoGra's as one agent, with the account or without, and a
/// holder's deletion of the account reads as its author's removal
/// (`RemovalAgent`).
fn readers_are_told(by: Remover) -> &'static str {
    match by {
        Remover::Author | Remover::AccountByHolder => "by its author",
        Remover::AccountByPlatform | Remover::Platform => "by CoGra",
        Remover::Moderation => "by moderation",
    }
}

fn mark_line(mark: &Mark) -> String {
    let by = remover(mark.by);
    let comma = if by.contains(',') { "," } else { "" };
    format!("removed {by}{comma} at {}", mark.at.to_rfc3339())
}

/// CoGra's own removal asked for twice is no error: it is running or done,
/// as asked. Every other refusal is one.
fn refused(kind: ContentKind, refusal: &Refusal, overdue: Duration) -> anyhow::Result<()> {
    match refusal {
        Refusal::Ordered(order) => {
            println!("unchanged: {}", order_line(order, overdue));
            Ok(())
        }
        Refusal::Removed(mark) => bail!("nothing changed: already {}", mark_line(mark)),
        Refusal::MarkChanged(None) => bail!(
            "nothing changed: the mark it had when you asked is gone, and readers see the {} \
             again: run the command again to see what stands",
            kind.as_str()
        ),
        Refusal::MarkChanged(Some(mark)) => bail!(
            "nothing changed: while you read, its mark changed. Readers now see it as removed {}. \
             Parts of it still stand: run the command again to see which",
            readers_are_told(mark.by)
        ),
        Refusal::NotFound(not_found) => {
            bail!("nothing changed: {}", not_found_line(kind, *not_found))
        }
    }
}

/// What readers will see on a piece that has no mark yet. While its author
/// deletes the account along with what it wrote, that run and this one
/// both reach the piece, and the first removal's mark stands (erasure.md
/// §5). A deletion by CoGra changes nothing here: readers are told the same
/// of either removal.
async fn readers_see(pool: &PgPool, author: Uuid) -> Result<String, sqlx::Error> {
    let by_holder = deletion::incomplete(pool)
        .await?
        .iter()
        .any(|d| d.user_id == author && d.include_content && d.cause.is_none());
    if !by_holder {
        return Ok("Readers see that CoGra removed it.".to_string());
    }
    Ok(format!(
        "Its author's account is being deleted with everything it wrote. The first removal's \
         mark stands: readers see it as removed {}, or {}.",
        readers_are_told(Remover::AccountByHolder),
        readers_are_told(Remover::Platform)
    ))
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
    overdue: Duration,
) -> anyhow::Result<()> {
    let seen = {
        let mut conn = pool.acquire().await?;
        match store::removable(&mut conn, kind, id).await? {
            Ok(seen) => seen,
            Err(refusal) => return refused(kind, &refusal, overdue),
        }
    };
    let piece = &seen.piece;
    let extent = store::extent(pool, piece).await?;
    let word = kind.as_str();
    println!("{word} {id}");
    println!("author: {} ({})", piece.author_handle, piece.author_id);
    println!("written: {}", piece.written_at.to_rfc3339());
    let standing = format!("versions: {}, pictures: {}", extent.versions, extent.media);
    match &seen.mark {
        None => println!("{standing}"),
        Some(mark) => {
            println!("already {}", mark_line(mark));
            if extent.versions == 0 && extent.media == 0 {
                println!("still standing: no version and no picture, only stored text");
            } else {
                println!("still standing: {standing}");
            }
        }
    }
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
    match &seen.mark {
        None => println!(
            "{} This cannot be undone.",
            readers_see(pool, piece.author_id).await?
        ),
        Some(mark) => println!(
            "Readers keep seeing the mark it has, for as long as it lasts: removed {}. CoGra \
             takes what still stands. This cannot be undone.",
            readers_are_told(mark.by)
        ),
    }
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
    if typed.trim().parse() != Ok(id) {
        bail!("nothing changed: that is not the {word}'s id");
    }
    match store::order(pool, &seen, cause, case_number, operator).await? {
        Err(refusal) => refused(kind, &refusal, overdue),
        Ok(_) => {
            println!("ordered: the server removes it, usually within a minute");
            println!("`show {word} {id}` says when it is finished");
            Ok(())
        }
    }
}

/// Carries out `show`.
async fn show(pool: &PgPool, kind: ContentKind, id: Uuid, overdue: Duration) -> anyhow::Result<()> {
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
            .map_or_else(|| "none".to_string(), |order| order_line(order, overdue))
    );
    let mark = match (&standing.mark, &standing.piece) {
        (Some(mark), _) => mark_line(mark),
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
    let overdue = overdue_after(interval_secs()?);
    let pool = operator_cli::database().await?;
    match command {
        Command::Remove {
            cause,
            case_number,
            operator,
        } => remove(&pool, kind, id, cause, &case_number, &operator, overdue).await,
        Command::Show => show(&pool, kind, id, overdue).await,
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

    /// What is no id is answered with where an id stands. A comment has no
    /// page of its own, so its id is a part of its post's address.
    ///
    /// The command says where a post's id and where a comment's id is found.
    /// ´claim:removal:command-says-where-an-id-stands´
    #[test]
    fn a_wrong_id_is_answered_with_where_ids_stand() {
        for kind in ["post", "comment"] {
            let refused = parse(["show", kind, "sol"].map(str::to_owned)).expect_err("no id");
            let line = "\"sol\" is no id: a post's id is in its address, `/posts/<id>`, and a \
                        comment's id is the `comment=` part of `/posts/<post id>?comment=<id>`\n";
            assert!(refused.to_string().starts_with(line), "{refused}");
        }
    }
}
