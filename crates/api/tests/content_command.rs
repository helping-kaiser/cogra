//! The operator's `content` command (development.md "The content CLI"),
//! run as the operator runs it: a process on the pool's database with an
//! answer typed on its standard input. What it says before it asks, what
//! it refuses, and what it writes. Requires a live Postgres (`make up`).

use std::process::Stdio;

use api::l1::StandInBoundary;
use api::media::MediaAreas;
use api::operator_removal;
use common::l1::client::ActorKey;
use common::l1::proposal::PreSigned;
use postgres_store::removal::PlatformCause;
use postgres_store::staged::{self, PreSignedParts};
use postgres_store::{MIGRATOR, PgPool, auth as auth_store, deletion, freeze};
use serde_json::{Value, json};
use sqlx::ConnectOptions;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use uuid::Uuid;

mod rig;
use rig::rows::asset;
use rig::{WireRig, no_errors};

const PREPARE_POST: &str = r#"mutation($input: PreparePostInput!) {
    payload: preparePost(input: $input) {
        node writes { id canonicalProposal } userErrors { code message }
    }
}"#;
const PREPARE_COMMENT: &str = r#"mutation($input: PrepareCommentInput!) {
    payload: prepareComment(input: $input) {
        node writes { id canonicalProposal } userErrors { code message }
    }
}"#;
const PREPARE_POST_EDIT: &str = r#"mutation($input: PreparePostEditInput!) {
    payload: preparePostEdit(input: $input) {
        node writes { id canonicalProposal } userErrors { code message }
    }
}"#;
const REMOVE: &str = r#"mutation($input: RemoveContentInput!) {
    payload: removeContent(input: $input) { records { id } userErrors { code message } }
}"#;

const TITLE: &str = "A plum title";
const WORDS: &str = "Plum words.";

struct Member {
    id: Uuid,
    key: ActorKey,
    token: String,
}

async fn member(rig: &WireRig, handle: &str) -> Member {
    let email = format!("{handle}@example.com");
    let (id, key) = rig.seed_member(handle, &email).await;
    let token = rig.log_in(&email).await;
    Member { id, key, token }
}

async fn prepared(rig: &WireRig, m: &Member, mutation: &str, input: Value) -> Value {
    let payload = rig
        .gql(Some(&m.token), mutation, json!({ "input": input }))
        .await["payload"]
        .clone();
    no_errors(&payload);
    payload
}

async fn landed(rig: &WireRig, m: &Member, mutation: &str, input: Value) -> String {
    let payload = prepared(rig, m, mutation, input).await;
    rig.sign_prepared(&m.token, &m.key, &payload["writes"])
        .await;
    rig.close_and_ingest().await;
    payload["node"].as_str().expect("node").to_string()
}

fn post_input(pictures: &[Uuid]) -> Value {
    let attachments: Vec<Value> = pictures
        .iter()
        .enumerate()
        .map(|(i, id)| json!({ "mediaId": id.to_string(), "displayOrder": i, "isCover": i == 0 }))
        .collect();
    let field = if pictures.is_empty() {
        "content"
    } else {
        "description"
    };
    json!({
        "title": TITLE,
        field: WORDS,
        "license": { "attribution": 1.0, "provenance": 0.0 },
        "pDirected": 0.1,
        "attachments": attachments,
    })
}

async fn post(rig: &WireRig, m: &Member, pictures: &[Uuid]) -> String {
    landed(rig, m, PREPARE_POST, post_input(pictures)).await
}

async fn comment(rig: &WireRig, m: &Member, target: &str) -> String {
    let input = json!({
        "target": target,
        "content": WORDS,
        "license": { "attribution": 0.0, "provenance": 0.0 },
        "pDirected": 0.1,
        "pInterest": 0.5,
    });
    landed(rig, m, PREPARE_COMMENT, input).await
}

/// The author's own removal of a whole post.
async fn removed_by_author(rig: &WireRig, m: &Member, id: &str) {
    let read = rig
        .gql(
            None,
            "query($id: UUID!) { post(id: $id) { genesisRecordId } }",
            json!({ "id": id }),
        )
        .await;
    let input = json!({ "record": read["post"]["genesisRecordId"], "includeRevisions": true });
    prepared(rig, m, REMOVE, input).await;
}

/// The command on the pool's database, its input and outputs piped.
fn started(pool: &PgPool, args: &[&str]) -> Child {
    Command::new(env!("CARGO_BIN_EXE_content"))
        .args(args)
        .env(
            "DATABASE_URL",
            pool.connect_options().to_url_lossy().as_str(),
        )
        .env("ACCOUNT_DELETION_INTERVAL_SECS", "60")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("runs")
}

/// Starts the removal of `id` and returns once it asks for the id. The
/// output is handed back too: it stays open while the command runs.
async fn until_asked(
    pool: &PgPool,
    id: &str,
) -> (Child, ChildStdin, Lines<BufReader<ChildStdout>>) {
    let mut child = started(pool, &removing("post", id));
    let stdin = child.stdin.take().expect("stdin");
    let mut out = BufReader::new(child.stdout.take().expect("stdout")).lines();
    while let Some(line) = out.next_line().await.expect("reads") {
        if line.starts_with("Type the post's id") {
            return (child, stdin, out);
        }
    }
    panic!("the command never asked");
}

/// What the command that was asked prints as its error, and that it ended
/// in one.
async fn refusal_of(mut child: Child) -> String {
    let mut said = String::new();
    child
        .stderr
        .take()
        .expect("stderr")
        .read_to_string(&mut said)
        .await
        .expect("reads");
    println!("{said}");
    assert!(!child.wait().await.expect("ends").success(), "{said}");
    said
}

/// Runs the command with `typed` on its standard input: whether it
/// succeeded, and everything it printed. A command that refuses exits
/// without reading, so a failed write is none.
///
/// Nothing it prints is ever the piece's words, its title or the author's
/// mail address, whatever it was asked.
async fn operate(pool: &PgPool, args: &[&str], typed: &str) -> (bool, String) {
    let mut child = started(pool, args);
    let mut stdin = child.stdin.take().expect("stdin");
    let _ = stdin.write_all(typed.as_bytes()).await;
    drop(stdin);
    let ran = child.wait_with_output().await.expect("ends");
    let said = format!(
        "{}{}",
        String::from_utf8_lossy(&ran.stdout),
        String::from_utf8_lossy(&ran.stderr)
    );
    println!("$ content {}\n{said}", args.join(" "));
    for private in [WORDS, TITLE, "Plum", "plum", "example.com"] {
        assert!(!said.contains(private), "{args:?}: {said}");
    }
    (ran.status.success(), said)
}

fn removing<'a>(kind: &'a str, id: &'a str) -> [&'a str; 9] {
    [
        "remove", kind, id, "--cause", "legal", "--case", "C-2026-1", "--by", "op1",
    ]
}

async fn orders(pool: &PgPool) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM content_removals")
        .fetch_one(pool)
        .await
        .expect("counts")
}

async fn tick(rig: &WireRig) -> Vec<Uuid> {
    operator_removal::tick(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
        std::time::Duration::from_secs(300),
    )
    .await
    .expect("ticks")
    .finished
}

async fn tick_deletions(rig: &WireRig) {
    api::deletion::tick(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
    )
    .await
    .expect("ticks");
}

/// The holder deletes the account and everything they wrote.
async fn swept_by_holder(rig: &WireRig, m: &Member) {
    let token = m.id.as_bytes().to_vec();
    auth_store::open_account_deletion(
        &rig.pool,
        Uuid::new_v4(),
        m.id,
        &token,
        true,
        chrono::Utc::now() + chrono::Duration::hours(1),
    )
    .await
    .expect("opens");
    auth_store::confirm_account_deletion(&rig.pool, &token, true, 0.0)
        .await
        .expect("confirms")
        .expect("the link confirms");
    tick_deletions(rig).await;
}

/// CoGra deletes the account, which takes everything it wrote.
async fn swept_by_cogra(rig: &WireRig, m: &Member) {
    freeze::apply(&rig.pool, m.id, freeze::Act::Freeze)
        .await
        .expect("freezes");
    deletion::claim_for_platform(&rig.pool, m.id, PlatformCause::Rules)
        .await
        .expect("asks")
        .expect("claims");
    tick_deletions(rig).await;
}

/// One accepted order, line by line: which piece, whose, how much goes and
/// what stays, the hold, whether the author can be written to and under
/// which number, the cause, and that nothing brings it back. It writes one
/// row, and the server's executor does the rest.
///
/// The command says what goes, what stays and what cannot be undone, and once the id is typed writes one order.
/// ´claim:removal:command-an-order-says-what-it-does´
#[sqlx::test(migrations = "../../migrations")]
async fn an_order_says_what_it_does_and_writes_one_row(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let only_here = asset(&rig.pool, sol.id, 0x31, "4:5").await;
    let shared = asset(&rig.pool, sol.id, 0x32, "4:5").await;
    let p = post(&rig, &sol, &[only_here, shared]).await;
    post(&rig, &sol, &[shared]).await;
    freeze::apply(&rig.pool, sol.id, freeze::Act::Hold)
        .await
        .expect("holds");

    let (succeeded, said) = operate(&rig.pool, &removing("post", &p), &format!("{p}\n")).await;
    assert!(succeeded, "{said}");
    for line in [
        format!("post {p}"),
        format!("author: sol ({})", sol.id),
        "versions: 1, pictures: 2".to_string(),
        "1 of its pictures also stands in other posts, comments or profiles and stays there"
            .to_string(),
        "the author's account: under a legal hold. The original stays in the archive, so this \
         is allowed"
            .to_string(),
        "the author's account has a verified mail address: yes".to_string(),
        "cause: legal (recorded, and shown to no reader)".to_string(),
        "Readers see that CoGra removed it. This cannot be undone.".to_string(),
        "The author is not told by CoGra. Anything they must be told is sent by hand.".to_string(),
        "The case number to quote in the mail to the author is C-2026-1.".to_string(),
        "Type the post's id again to remove it, within 5 minutes:".to_string(),
        "ordered: the server removes it, usually within a minute".to_string(),
        format!("`show post {p}` says when it is finished"),
    ] {
        assert!(
            said.lines().any(|l| l == line),
            "{line:?} is no line of:\n{said}"
        );
    }
    assert!(said.contains("\nwritten: "), "{said}");

    let row: Value = sqlx::query_scalar(
        "SELECT to_jsonb(r) - 'id' - 'ordered_at' - 'node_id' FROM content_removals r",
    )
    .fetch_one(&rig.pool)
    .await
    .expect("one row");
    assert_eq!(
        row,
        json!({
            "kind": "post", "content_id": p, "author_id": sol.id, "cause": "legal",
            "case_number": "C-2026-1", "operator": "op1", "mark_from": 2, "finished_at": null,
        })
    );
    assert_eq!(tick(&rig).await, [p.parse::<Uuid>().expect("uuid")]);
}

/// What does not apply is not said: no picture line, no hold line. An
/// author with no verified address reads `no`, and a comment is a comment.
///
/// The command leaves out what does not apply and says when no mail address is verified.
/// ´claim:removal:the-command-says-only-what-applies´
#[sqlx::test(migrations = "../../migrations")]
async fn an_order_leaves_out_what_does_not_apply(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let c = comment(&rig, &sol, &p).await;
    sqlx::query("UPDATE user_credentials SET email_verified_at = NULL WHERE actor_id = $1")
        .bind(sol.id)
        .execute(&rig.pool)
        .await
        .expect("unverifies");

    let args = [
        "remove",
        "comment",
        &c,
        "--cause",
        "rules",
        "--case",
        "C-2026-20",
        "--by",
        "op12",
    ];
    let (succeeded, said) = operate(&rig.pool, &args, &format!("{c}\n")).await;
    assert!(succeeded, "{said}");
    for says in [
        "the author's account has a verified mail address: no\n",
        "versions: 1, pictures: 0\n",
        "cause: rules (recorded",
        "Type the comment's id again",
    ] {
        assert!(said.contains(says), "{says:?}: {said}");
    }
    for leaves_out in ["stands in other posts", "legal hold"] {
        assert!(!said.contains(leaves_out), "{leaves_out:?}: {said}");
    }
}

/// Only the piece's own id, typed in full, goes on. An empty line, a part
/// of it, another piece's id and a yes are wrong answers; an input that
/// ends before any answer is told apart from them. None of them writes.
///
/// A wrong answer and no answer at all order nothing.
/// ´claim:removal:command-only-the-typed-id-orders´
#[sqlx::test(migrations = "../../migrations")]
async fn only_the_typed_id_orders(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let other = post(&rig, &sol, &[]).await;
    let wrong = "nothing changed: that is not the post's id";
    let unread = "nothing changed: no answer could be read. The command's input may not be \
                  attached";
    for (typed, answer) in [
        ("", unread),
        ("\n", wrong),
        ("yes\n", wrong),
        ("sol\n", wrong),
        (&p[..35], wrong),
        (other.as_str(), wrong),
    ] {
        let (succeeded, said) = operate(&rig.pool, &removing("post", &p), typed).await;
        assert!(!succeeded, "{typed:?}: {said}");
        assert!(said.contains(answer), "{typed:?}: {said}");
        assert_eq!(orders(&rig.pool).await, 0, "{typed:?}");
    }
}

/// Each refusal as the operator reads it: an error before anything is
/// asked, naming what stands in the way, and no row.
///
/// The command refuses what it cannot remove, says why, and writes nothing.
/// ´claim:removal:command-a-refusal-says-why-and-writes-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refusal_says_why_and_writes_nothing(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let standing = post(&rig, &sol, &[]).await;
    let answer = comment(&rig, &sol, &standing).await;
    let by_author = post(&rig, &sol, &[]).await;
    removed_by_author(&rig, &sol, &by_author).await;
    let waiting = prepared(&rig, &sol, PREPARE_POST, post_input(&[])).await;
    let carried = waiting["node"].as_str().expect("node").to_string();
    sqlx::query("UPDATE staged_writes SET state = 'carried', carried = TRUE WHERE node_id = $1")
        .bind(carried.parse::<Uuid>().expect("uuid"))
        .execute(&rig.pool)
        .await
        .expect("carries it as an application does");
    let kel = member(&rig, "kel").await;
    let with_holder = post(&rig, &kel, &[]).await;
    swept_by_holder(&rig, &kel).await;
    let mia = member(&rig, "mia").await;
    let with_cogra = post(&rig, &mia, &[]).await;
    swept_by_cogra(&rig, &mia).await;
    let unknown = Uuid::new_v4().to_string();

    for (kind, id, says) in [
        ("post", &unknown, "no post with this id"),
        ("comment", &unknown, "no comment with this id"),
        ("post", &answer, "this is a comment, not a post"),
        ("comment", &standing, "this is a post, not a comment"),
        ("post", &by_author, "already removed by its author at "),
        (
            "post",
            &with_holder,
            "already removed with its author's account, which its holder deleted, at ",
        ),
        (
            "post",
            &with_cogra,
            "already removed with its author's account, which CoGra deleted, at ",
        ),
        (
            "post",
            &carried,
            "this waits with an application and was never published",
        ),
    ] {
        let (succeeded, said) = operate(&rig.pool, &removing(kind, id), &format!("{id}\n")).await;
        assert!(!succeeded, "{kind}: {said}");
        assert!(
            said.contains(&format!("nothing changed: {says}")),
            "{says:?}: {said}"
        );
        assert!(!said.contains("Type the"), "{says:?}: {said}");
        assert_eq!(orders(&rig.pool).await, 0, "{says:?}");
    }
}

/// The same piece ordered a second time, while the run is open and after
/// it finished: no error, no second row, and the first order's case number
/// whatever number is given now.
///
/// Ordering a piece twice changes nothing and names the first case.
/// ´claim:removal:command-a-second-order-changes-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_second_order_changes_nothing(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let (succeeded, said) = operate(&rig.pool, &removing("post", &p), &format!("{p}\n")).await;
    assert!(succeeded, "{said}");
    let again = [
        "remove", "post", &p, "--cause", "rules", "--case", "C-2026-2", "--by", "op2",
    ];
    for state in [" seconds, waiting for the server\n", "finished "] {
        let (succeeded, said) = operate(&rig.pool, &again, "").await;
        assert!(succeeded, "{state}: {said}");
        assert!(
            said.contains("unchanged: ordered by op1 at ")
                && said.contains("case C-2026-1, cause legal")
                && said.contains(state),
            "{state}: {said}"
        );
        assert_eq!(orders(&rig.pool).await, 1, "{state}");
        tick(&rig).await;
    }
}

/// `show` for a piece nothing happened to, one ordered, one removed, and
/// one its author removed after the order: the author's mark stands there.
///
/// show tells the order, whether it is finished, and whose mark stands.
/// ´claim:removal:command-show-tells-the-order-and-the-mark´
#[sqlx::test(migrations = "../../migrations")]
async fn show_tells_the_order_and_whose_mark_stands(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let theirs = post(&rig, &sol, &[]).await;
    let show = ["show", "post", &p];
    let show_theirs = ["show", "post", &theirs];
    let expect = |said: &str, all: &[&str]| {
        for says in all {
            assert!(said.contains(says), "{says:?}: {said}");
        }
    };

    let (succeeded, said) = operate(&rig.pool, &show, "").await;
    assert!(succeeded, "{said}");
    expect(
        &said,
        &["order: none\n", "mark: none, readers see the post\n"],
    );

    for id in [&p, &theirs] {
        let (succeeded, said) = operate(&rig.pool, &removing("post", id), id).await;
        assert!(succeeded, "{said}");
    }
    let (_, said) = operate(&rig.pool, &show, "").await;
    expect(
        &said,
        &[
            "order: ordered by op1 at ",
            "case C-2026-1, cause legal, open for ",
            " seconds, waiting for the server\n",
            "mark: none, readers see the post\n",
        ],
    );

    removed_by_author(&rig, &sol, &theirs).await;
    assert_eq!(tick(&rig).await.len(), 2);
    let (_, said) = operate(&rig.pool, &show, "").await;
    expect(
        &said,
        &["cause legal, finished ", "mark: removed by CoGra at "],
    );
    let (_, said) = operate(&rig.pool, &show_theirs, "").await;
    expect(
        &said,
        &["cause legal, finished ", "mark: removed by its author at "],
    );

    let unknown = Uuid::new_v4().to_string();
    let (succeeded, said) = operate(&rig.pool, &["show", "post", &unknown], "").await;
    assert!(!succeeded, "{said}");
    expect(&said, &["no post with this id"]);
    let (succeeded, said) = operate(&rig.pool, &["show", "comment", &p], "").await;
    assert!(!succeeded, "{said}");
    expect(&said, &["this is a post, not a comment"]);
}

/// The author removes the post while the operator reads. The answer is
/// right and comes too late: it waits for the author's removal, which holds
/// the post, and finds the post removed.
///
/// What forbids an order is asked again under the lock that writes it.
/// ´claim:removal:command-refusals-are-asked-again-under-the-lock´
#[sqlx::test(migrations = "../../migrations")]
async fn refusals_are_asked_again_under_the_lock(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let id: Uuid = p.parse().expect("uuid");

    let (mut child, mut stdin, _out) = until_asked(&rig.pool, &p).await;

    let mut removing = rig.pool.begin().await.expect("begin");
    sqlx::query("SELECT 1 FROM posts WHERE id = $1 FOR UPDATE")
        .bind(id)
        .execute(&mut *removing)
        .await
        .expect("holds the post as a removal does");
    stdin
        .write_all(format!("{p}\n").as_bytes())
        .await
        .expect("types");
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    assert!(
        child.try_wait().expect("asks").is_none(),
        "the order waits for the post"
    );
    sqlx::query(
        "INSERT INTO post_versions
             (post_id, content, redaction_reason, pending, landed_epoch, position, created_at)
         SELECT post_id, '', 'user-content-removal', FALSE, landed_epoch, position, NOW()
         FROM post_versions WHERE post_id = $1",
    )
    .bind(id)
    .execute(&mut *removing)
    .await
    .expect("the author's tombstone");
    removing.commit().await.expect("commits");

    let said = refusal_of(child).await;
    assert!(said.contains(MARK_CHANGED), "{said}");
    assert_eq!(orders(&rig.pool).await, 0);
}

/// The whole answer when the piece wears a mark the operator was not told
/// of. It names no moment: how the mark came to show decides what its time
/// means, and it can be older than the question.
const MARK_CHANGED: &str = "nothing changed: while you read, its mark changed. Readers now see it \
                            as removed by its author. Parts of it still stand: run the command \
                            again to see which\n";

/// The author removed the first version alone, behind an edit that readers
/// see. That edit expires while the operator reads, so the post reads as
/// removed although nobody removed anything in that time.
///
/// A mark that an expiry brings up while the operator reads refuses, and the answer claims no removal in that time.
/// ´claim:removal:command-a-mark-an-expiry-brings-up-refuses´
#[sqlx::test(migrations = "../../migrations")]
async fn a_mark_an_expiry_brings_up_refuses(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let edit = json!({ "id": p, "title": TITLE, "content": WORDS });
    let (staged_id, _) = unsealed_edit(&rig, &sol, edit).await;
    let read = rig
        .gql(
            None,
            "query($id: UUID!) { post(id: $id) { genesisRecordId } }",
            json!({ "id": p }),
        )
        .await;
    let input = json!({ "record": read["post"]["genesisRecordId"], "includeRevisions": false });
    prepared(&rig, &sol, REMOVE, input).await;
    let (_, said) = operate(&rig.pool, &["show", "post", &p], "").await;
    assert!(said.contains("mark: none, readers see the post"), "{said}");

    let (child, mut stdin, _out) = until_asked(&rig.pool, &p).await;
    staged::expire_one(&rig.pool, staged_id, 0)
        .await
        .expect("expires");
    stdin
        .write_all(format!("{p}\n").as_bytes())
        .await
        .expect("types");
    let said = refusal_of(child).await;
    assert!(said.contains(MARK_CHANGED), "{said}");
    assert_eq!(orders(&rig.pool).await, 0);
}

/// The operator is told of the author's mark over one edit. While they
/// read, that edit expires and the author writes and removes another: the
/// post wears a mark again, and not the one they were told of.
///
/// Another mark in the place of the one the operator was told of refuses.
/// ´claim:removal:command-another-mark-refuses´
#[sqlx::test(migrations = "../../migrations")]
async fn another_mark_than_the_one_told_refuses(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let edit = || json!({ "id": p, "title": TITLE, "content": WORDS });
    let (first, act) = unsealed_edit(&rig, &sol, edit()).await;
    let input = json!({ "record": act, "includeRevisions": false });
    prepared(&rig, &sol, REMOVE, input).await;

    let (child, mut stdin, _out) = until_asked(&rig.pool, &p).await;
    staged::expire_one(&rig.pool, first, 0)
        .await
        .expect("expires");
    let (_, act) = unsealed_edit(&rig, &sol, edit()).await;
    let input = json!({ "record": act, "includeRevisions": false });
    prepared(&rig, &sol, REMOVE, input).await;
    stdin
        .write_all(format!("{p}\n").as_bytes())
        .await
        .expect("types");
    let said = refusal_of(child).await;
    assert!(said.contains(MARK_CHANGED), "{said}");
    assert_eq!(orders(&rig.pool).await, 0);
}

/// An edit of a post, signed by its author and on screen, that the host
/// has not sealed: its staged row and its act.
async fn unsealed_edit(rig: &WireRig, m: &Member, edit: Value) -> (Uuid, String) {
    let payload = prepared(rig, m, PREPARE_POST_EDIT, edit).await;
    let staged_id: Uuid = payload["writes"][0]["id"]
        .as_str()
        .expect("id")
        .parse()
        .expect("uuid");
    let write = staged::load(&rig.pool, staged_id).await.expect("loads");
    let pre = PreSignedParts::from(&PreSigned::sign(&m.key, write.proposal.clone()));
    let at = staged::record_pre_signed(&rig.pool, staged_id, &pre)
        .await
        .expect("the leg is recorded");
    api::content::stage_pending(&rig.pool, &write, at)
        .await
        .expect("the words are on screen");
    (staged_id, write.proposal.body.act_id().to_string())
}

/// The author removed an edit that never landed, so the post wears their
/// mark. The edit expires while the operator reads, and the mark with it:
/// readers see the post again, which is not what the operator was told.
///
/// A mark that goes while the operator reads refuses the order, as a new one does.
/// ´claim:removal:command-a-mark-that-went-is-asked-again´
#[sqlx::test(migrations = "../../migrations")]
async fn a_mark_that_went_while_the_operator_read_refuses(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let edit = json!({ "id": p, "title": TITLE, "content": WORDS });
    let (staged_id, act) = unsealed_edit(&rig, &sol, edit).await;
    let input = json!({ "record": act, "includeRevisions": false });
    prepared(&rig, &sol, REMOVE, input).await;
    let (_, said) = operate(&rig.pool, &["show", "post", &p], "").await;
    assert!(said.contains("mark: removed by its author at "), "{said}");

    let (child, mut stdin, _out) = until_asked(&rig.pool, &p).await;
    staged::expire_one(&rig.pool, staged_id, 0)
        .await
        .expect("expires");
    stdin
        .write_all(format!("{p}\n").as_bytes())
        .await
        .expect("types");
    let said = refusal_of(child).await;
    assert!(
        said.contains(
            "nothing changed: the mark it had when you asked is gone, and readers see the post \
             again: run the command again to see what stands\n"
        ),
        "{said}"
    );
    assert_eq!(orders(&rig.pool).await, 0);
}

/// The author removed the whole post with an edit that waited for its
/// landing. The edit is gone since, rows and staged write alike, and its
/// picture is still public. Only the unit the author's own removal wrote
/// knows that picture. The refusal, what the command says, and the run go
/// by the same pictures.
///
/// A picture only an archive unit of the piece still names counts as a part of it, whoever archived it.
/// ´claim:removal:command-a-picture-only-a-unit-names-still-stands´
#[sqlx::test(migrations = "../../migrations")]
async fn a_picture_only_a_unit_names_still_stands(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let picture = asset(&rig.pool, sol.id, 0x51, "4:5").await;
    let p = post(&rig, &sol, &[]).await;
    let mut edit = post_input(&[picture]);
    let fields = edit.as_object_mut().expect("an input");
    fields.remove("license");
    fields.remove("pDirected");
    fields.insert("id".to_string(), json!(p));
    let payload = prepared(&rig, &sol, PREPARE_POST_EDIT, edit).await;
    rig.sign_prepared(&sol.token, &sol.key, &payload["writes"])
        .await;
    removed_by_author(&rig, &sol, &p).await;
    sqlx::raw_sql(&format!(
        "DELETE FROM post_attachments a USING post_versions v
         WHERE v.version_id = a.post_version_id AND v.pending;
         DELETE FROM post_versions WHERE pending;
         DELETE FROM staged_writes;
         UPDATE media_attachments SET held_at = NULL WHERE id = '{picture}';"
    ))
    .execute(&rig.pool)
    .await
    .expect("the edit is gone and its picture public");

    let (succeeded, said) = operate(&rig.pool, &removing("post", &p), &p).await;
    assert!(succeeded, "{said}");
    assert!(
        said.contains("\nstill standing: versions: 0, pictures: 1\n"),
        "{said}"
    );
    assert_eq!(tick(&rig).await, [p.parse::<Uuid>().expect("uuid")]);
    let held: bool =
        sqlx::query_scalar("SELECT held_at IS NOT NULL FROM media_attachments WHERE id = $1")
            .bind(picture)
            .fetch_one(&rig.pool)
            .await
            .expect("reads");
    assert!(held);

    sqlx::query("DELETE FROM content_removals")
        .execute(&rig.pool)
        .await
        .expect("forgets the order, to ask the same again");
    let (succeeded, said) = operate(&rig.pool, &removing("post", &p), &p).await;
    assert!(!succeeded, "{said}");
    assert!(
        said.contains("nothing changed: already removed by its author at "),
        "{said}"
    );
}

/// A case number is `C-`, a year and a number, and an operator is `op` and
/// a number: a name, a note or a file number of a court fits in neither,
/// for the command and for the table alike.
///
/// Neither the command nor the table takes a case number or an operator with words in it.
/// ´claim:removal:command-no-free-text-gets-in´
#[sqlx::test(migrations = "../../migrations")]
async fn no_free_text_gets_in(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let refused = [
        ("C-2026-sol", "op1", "the case number"),
        ("sol", "op1", "the case number"),
        ("C-2026-", "op1", "the case number"),
        ("C-2026-123456", "op1", "the case number"),
        ("C-26-1", "op1", "the case number"),
        ("C-2026-1 sol", "op1", "the case number"),
        ("C-2026-1\n", "op1", "the case number"),
        ("", "op1", "the case number"),
        ("C-2026-1", "sol", "the operator"),
        ("C-2026-1", "op", "the operator"),
        ("C-2026-1", "op1234", "the operator"),
        ("C-2026-1", "op1 sol", "the operator"),
        ("C-2026-1", "", "the operator"),
    ];
    for (case, by, names) in refused {
        let args = [
            "remove", "post", &p, "--cause", "legal", "--case", case, "--by", by,
        ];
        let (succeeded, said) = operate(&rig.pool, &args, &format!("{p}\n")).await;
        assert!(!succeeded, "{case:?} {by:?}: {said}");
        assert!(said.contains(names), "{case:?} {by:?}: {said}");
    }
    let write = |case: &'static str, by: &'static str| {
        let pool = rig.pool.clone();
        let content: Uuid = p.parse().expect("uuid");
        let author = sol.id;
        async move {
            sqlx::query(
                "INSERT INTO content_removals
                     (id, kind, content_id, node_id, author_id, cause, case_number, operator,
                      mark_from)
                 VALUES ($1, 'post', $2, 'node', $3, 'legal', $4, $5, 1)",
            )
            .bind(Uuid::new_v4())
            .bind(content)
            .bind(author)
            .bind(case)
            .bind(by)
            .execute(&pool)
            .await
        }
    };
    for (case, by, _) in refused {
        let error = write(case, by).await.expect_err("the table refuses");
        let sqlx::Error::Database(error) = error else {
            panic!("{case:?} {by:?}: {error}");
        };
        assert!(error.is_check_violation(), "{case:?} {by:?}: {error}");
    }
    write("C-2026-12345", "op999").await.expect("numbers fit");
}

/// On a database whose migrations are not the command's own, neither act
/// touches it.
///
/// The command refuses a database whose migrations are not its own.
/// ´claim:removal:the-command-refuses-a-database-it-does-not-match´
#[sqlx::test(migrations = "../../migrations")]
async fn it_refuses_a_database_it_does_not_match(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let newest = MIGRATOR.iter().last().expect("migrations").version;
    sqlx::query("UPDATE _sqlx_migrations SET checksum = '\\x00' WHERE version = $1")
        .bind(newest)
        .execute(&rig.pool)
        .await
        .expect("changes");
    let line = format!(
        "refused, nothing changed: migration {newest} in the database differs from the one this \
         command carries"
    );
    for args in [&removing("post", &p)[..], &["show", "post", &p]] {
        let (succeeded, said) = operate(&rig.pool, args, &format!("{p}\n")).await;
        assert!(!succeeded, "{said}");
        assert!(said.contains(&line), "{said}");
    }
    assert_eq!(orders(&rig.pool).await, 0);
}

/// A post with a picture, edited without it, of which the author then
/// removed the newest version alone.
async fn partly_removed(rig: &WireRig, m: &Member, fill: u8) -> (String, Uuid) {
    let picture = asset(&rig.pool, m.id, fill, "4:5").await;
    let p = post(rig, m, &[picture]).await;
    let edit = json!({ "id": p, "title": TITLE, "content": WORDS });
    landed(rig, m, PREPARE_POST_EDIT, edit).await;
    let newest: String = sqlx::query_scalar(
        "SELECT act_id FROM staged_writes WHERE actor_id = $1 AND family = 'publish'
         ORDER BY seq DESC LIMIT 1",
    )
    .bind(m.id)
    .fetch_one(&rig.pool)
    .await
    .expect("the edit's act");
    let input = json!({ "record": newest, "includeRevisions": false });
    prepared(rig, m, REMOVE, input).await;
    (p, picture)
}

/// The piece wears a mark and its first version stands behind it, once per
/// mark a piece can wear. The command says so, says that the mark stays,
/// and orders the rest. Asked again when nothing is left, it has nothing
/// to do. Whose removal it was is what the operator is told of the mark;
/// what readers see is the mark as it is served, which does not say
/// whether the account went with the piece.
///
/// Only a piece of which nothing is left is refused as already removed.
/// ´claim:removal:command-what-still-stands-can-be-removed´
#[sqlx::test(migrations = "../../migrations")]
async fn what_still_stands_behind_a_mark_can_be_removed(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    for (fill, reason, by, readers) in [
        (
            0x41,
            "user-content-removal",
            "by its author",
            "removed by its author",
        ),
        (
            0x42,
            "user-account-deletion",
            "with its author's account, which its holder deleted,",
            "removed by its author",
        ),
        (
            0x43,
            "platform-rules",
            "with its author's account, which CoGra deleted,",
            "removed by CoGra",
        ),
        (0x44, "a-verdict", "by moderation", "removed by moderation"),
    ] {
        let (p, picture) = partly_removed(&rig, &sol, fill).await;
        sqlx::query(
            "UPDATE post_versions SET redaction_reason = $2
             WHERE post_id = $1 AND redaction_reason IS NOT NULL",
        )
        .bind(p.parse::<Uuid>().expect("uuid"))
        .bind(reason)
        .execute(&rig.pool)
        .await
        .expect("the mark");

        let (succeeded, said) = operate(&rig.pool, &removing("post", &p), &p).await;
        assert!(succeeded, "{reason}: {said}");
        assert!(
            said.contains(&format!("\nalready removed {by} at ")),
            "{said}"
        );
        for line in [
            "still standing: versions: 1, pictures: 1".to_string(),
            format!(
                "Readers keep seeing the mark it has, for as long as it lasts: {readers}. CoGra \
                 takes what still stands. \
                 This cannot be undone."
            ),
        ] {
            assert!(
                said.lines().any(|l| l == line),
                "{line:?} is no line of:\n{said}"
            );
        }
        assert!(!said.contains("Readers see that CoGra"), "{said}");

        assert_eq!(tick(&rig).await, [p.parse::<Uuid>().expect("uuid")]);
        let gone: bool = sqlx::query_scalar(
            "SELECT held_at IS NOT NULL
                    AND NOT EXISTS (SELECT 1 FROM post_versions
                                    WHERE post_id = $2 AND redaction_reason IS NULL)
             FROM media_attachments WHERE id = $1",
        )
        .bind(picture)
        .bind(p.parse::<Uuid>().expect("uuid"))
        .fetch_one(&rig.pool)
        .await
        .expect("reads");
        assert!(gone, "{reason}");
        sqlx::query("DELETE FROM content_removals")
            .execute(&rig.pool)
            .await
            .expect("forgets the order, to ask the same again");
        let (succeeded, said) = operate(&rig.pool, &removing("post", &p), &p).await;
        assert!(!succeeded, "{reason}: {said}");
        assert!(
            said.contains(&format!("nothing changed: already removed {by} at ")),
            "{said}"
        );
    }
}

/// The order is ten minutes old: no server took it, every run of it
/// failed, or none left the piece gone. `show` and a second `remove` say
/// that it is not finishing, for which reasons, and where to look.
///
/// An order open past a few of the executor's intervals reads as not finishing.
/// ´claim:removal:command-an-order-that-does-not-finish-is-named´
#[sqlx::test(migrations = "../../migrations")]
async fn an_order_that_does_not_finish_is_named(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let (succeeded, said) = operate(&rig.pool, &removing("post", &p), &p).await;
    assert!(succeeded, "{said}");
    sqlx::query("UPDATE content_removals SET ordered_at = NOW() - INTERVAL '10 minutes'")
        .execute(&rig.pool)
        .await
        .expect("ages");
    for args in [&["show", "post", &p][..], &removing("post", &p)] {
        let (succeeded, said) = operate(&rig.pool, args, "").await;
        assert!(succeeded, "{said}");
        assert!(
            said.contains(
                "cause legal, open for 10 minutes and NOT finishing: no server is running, its \
                 run fails each time, or a part of the piece still stands after each run. The \
                 server's log names the class\n"
            ),
            "{said}"
        );
    }
}

/// The operator orders a post and then CoGra deletes the whole account
/// before the run: the post went with the account.
///
/// show names the account's deletion when that, not the order, removed the piece.
/// ´claim:removal:command-the-accounts-deletion-is-named´
#[sqlx::test(migrations = "../../migrations")]
async fn a_piece_that_went_with_its_account_is_shown_so(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await;
    let (succeeded, said) = operate(&rig.pool, &removing("post", &p), &p).await;
    assert!(succeeded, "{said}");
    swept_by_cogra(&rig, &sol).await;
    assert_eq!(tick(&rig).await.len(), 1);
    let (_, said) = operate(&rig.pool, &["show", "post", &p], "").await;
    assert!(
        said.contains("mark: removed with its author's account, which CoGra deleted, at "),
        "{said}"
    );
}

/// An id copied in upper case is the same id, as an argument of both
/// commands and as the answer.
///
/// The id is compared as an id, whatever its case.
/// ´claim:removal:command-an-id-in-upper-case-is-the-same´
#[sqlx::test(migrations = "../../migrations")]
async fn an_id_in_upper_case_is_the_same_id(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, &[]).await.to_uppercase();
    let (succeeded, said) = operate(&rig.pool, &removing("post", &p), &format!("{p}\n")).await;
    assert!(succeeded, "{said}");
    assert_eq!(orders(&rig.pool).await, 1);
    let (succeeded, said) = operate(&rig.pool, &["show", "post", &p], "").await;
    assert!(succeeded, "{said}");
    assert!(
        said.contains(&format!("post {}\norder: ordered by op1", p.to_lowercase())),
        "{said}"
    );
}

/// The holder's own deletion of the account, claimed and not finished: its
/// executor stopped after the claim.
async fn claimed_by_holder(rig: &WireRig, m: &Member, include_content: bool) {
    let token = m.id.as_bytes().to_vec();
    auth_store::open_account_deletion(
        &rig.pool,
        Uuid::new_v4(),
        m.id,
        &token,
        include_content,
        chrono::Utc::now() + chrono::Duration::hours(1),
    )
    .await
    .expect("opens");
    auth_store::confirm_account_deletion(&rig.pool, &token, include_content, 0.0)
        .await
        .expect("confirms")
        .expect("the link confirms");
    deletion::claim(&rig.pool, m.id)
        .await
        .expect("asks")
        .expect("claims");
}

/// The author's account is being deleted while the operator orders one of
/// its posts away. Readers are told that CoGra removed a piece, never
/// whether it went with its account, so CoGra's deletion changes nothing
/// for them. The holder's reads as the author's removal, and there the
/// first removal's mark stands. A deletion that leaves the posts alone
/// changes nothing either. `show` still tells the operator which it was.
///
/// The command says whose mark readers will see on a piece of an account whose deletion is running.
/// ´claim:removal:command-a-running-deletion-changes-what-readers-see´
#[sqlx::test(migrations = "../../migrations")]
async fn a_running_deletion_changes_what_readers_see(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let kel = member(&rig, "kel").await;
    let mia = member(&rig, "mia").await;
    let with_cogra = post(&rig, &sol, &[]).await;
    let with_holder = post(&rig, &kel, &[]).await;
    let left_alone = post(&rig, &mia, &[]).await;
    freeze::apply(&rig.pool, sol.id, freeze::Act::Freeze)
        .await
        .expect("freezes");
    deletion::claim_for_platform(&rig.pool, sol.id, PlatformCause::Rules)
        .await
        .expect("asks")
        .expect("claims");
    claimed_by_holder(&rig, &kel, true).await;
    claimed_by_holder(&rig, &mia, false).await;

    let alone = "Readers see that CoGra removed it. This cannot be undone.";
    for (id, line) in [
        (&with_cogra, alone),
        (
            &with_holder,
            "Its author's account is being deleted with everything it wrote. The first removal's \
             mark stands: readers see it as removed by its author, or by CoGra. This cannot be \
             undone.",
        ),
        (&left_alone, alone),
    ] {
        let (succeeded, said) = operate(&rig.pool, &removing("post", id), id).await;
        assert!(succeeded, "{said}");
        assert!(
            said.lines().any(|l| l == line),
            "{line:?} is no line of:\n{said}"
        );
        assert_eq!(said.contains(alone), line == alone, "{said}");
    }

    assert_eq!(tick(&rig).await.len(), 3);
    for (id, mark) in [
        (
            &with_cogra,
            "mark: removed with its author's account, which CoGra deleted, at ",
        ),
        (&left_alone, "mark: removed by CoGra at "),
    ] {
        let (_, said) = operate(&rig.pool, &["show", "post", id], "").await;
        assert!(said.contains(mark), "{mark:?}: {said}");
        let read = rig
            .gql(
                None,
                "query($id: UUID!) { post(id: $id) { removal { by } } }",
                json!({ "id": id }),
            )
            .await;
        assert_eq!(read["post"]["removal"]["by"], "PLATFORM", "{mark}");
    }
}
