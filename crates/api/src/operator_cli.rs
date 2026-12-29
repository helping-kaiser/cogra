//! ´mod:module:operator-cli´
//!
//! What the operator's commands share (`account`, `content`;
//! development.md "The account CLI", "The content CLI"): the database they
//! run on, and the question before an act that cannot be undone.

use std::io::{BufRead, BufReader, Read};
use std::time::Duration;

use anyhow::{Context, bail};
use postgres_store::{MigrationSet, PgPool, SchemaMatch};
use tokio::sync::oneshot;

/// How long a question waits. It covers reading what the command printed
/// and typing the answer. An operator whose connection drops leaves the
/// command running in its container with an input nobody can answer and
/// nothing closes, so the command itself has to end.
pub const ANSWER_WAIT: Duration = Duration::from_secs(5 * 60);

/// The one line typed into `input`. An input that ends before anything was
/// typed, that cannot be read, or that says nothing within `wait` is an
/// error saying that nothing was changed.
///
/// A blocking read cannot be cancelled, so it gets a thread of its own, as
/// tokio's `io::stdin` advises for interactive input: the runtime does not
/// wait for that thread at its end, and the process ends it.
pub async fn answer(input: impl Read + Send + 'static, wait: Duration) -> anyhow::Result<String> {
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

/// The database `DATABASE_URL` names, for a command that never migrates:
/// it is refused when its migrations are not the ones the command carries.
pub async fn database() -> anyhow::Result<PgPool> {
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
    Ok(pool)
}

fn side(set: MigrationSet) -> String {
    match set.newest {
        None => "no migrations".into(),
        Some(newest) => format!("{} migrations, newest {newest}", set.count),
    }
}

/// The line for a database a command must not touch, or None when both
/// carry the same migrations. On a server the API's own start is what
/// migrates: a deploy backs the database up before it, and a command would
/// move the schema outside that backup.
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

#[cfg(test)]
mod tests {
    use super::*;

    /// An empty line is an answer, and so is one the input ends after. An
    /// input that ends at once, or fails, is none, and says so.
    ///
    /// An input that ends or fails before any answer is told apart from a wrong answer.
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
    /// An operator's question closes by itself when nobody answers it.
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
