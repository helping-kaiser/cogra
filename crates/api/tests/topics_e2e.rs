//! Topics, end to end through the real HTTP surface (roadmap.md slice
//! 2.3): the Tag hyper-edge in the creation batch and standalone, the
//! naming service's refusals, the current-topics fold as the read
//! surface serves it, and the follow / unfollow round trip that rides
//! the generic stance toward a Type.

use std::sync::Arc;

use api::topics::MAX_LIVE_TOPICS_PER_ARTIFACT;
use axum::body::Body;
use axum::http::Request;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use common::l1::census::{LegRole, leg_params};
use common::l1::client::ActorKey;
use common::l1::wire;
use http_body_util::BodyExt;
use l1_standin::StandIn;
use postgres_store::PgPool;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

mod rig;
use rig::{MEMBER_PASSWORD, TestMailer};

const GC: i64 = 8;

struct Rig {
    app: axum::Router,
    pool: PgPool,
    standin: StandIn,
}

struct Signed {
    id: String,
    pre: common::l1::proposal::PreSigned,
    act: common::l1::proposal::SealedAct,
}

impl Rig {
    async fn new(pool: PgPool) -> Self {
        let mailer = Arc::new(TestMailer::default());
        let (app, standin) = rig::connect_info_app_with_standin(
            pool.clone(),
            mailer,
            api::ratelimit::RateLimitConfig::unlimited(),
        );
        Self { app, pool, standin }
    }

    async fn gql_raw(&self, token: Option<&str>, query: &str, variables: Value) -> Value {
        let mut builder = Request::builder()
            .method("POST")
            .uri("/graphql")
            .header("content-type", "application/json");
        if let Some(token) = token {
            builder = builder.header("authorization", format!("Bearer {token}"));
        }
        let body = json!({ "query": query, "variables": variables }).to_string();
        let response = self
            .app
            .clone()
            .oneshot(builder.body(Body::from(body)).expect("request"))
            .await
            .expect("response");
        let bytes = response
            .into_body()
            .collect()
            .await
            .expect("body")
            .to_bytes();
        serde_json::from_slice(&bytes).unwrap_or_else(|e| {
            panic!(
                "non-JSON response ({e}): {}",
                String::from_utf8_lossy(&bytes)
            )
        })
    }

    async fn gql(&self, token: Option<&str>, query: &str, variables: Value) -> Value {
        let json = self.gql_raw(token, query, variables).await;
        assert!(
            json.get("errors").is_none(),
            "unexpected transport errors: {json}"
        );
        json["data"].clone()
    }

    async fn seed_member(&self, handle: &str, email: &str) -> (Uuid, ActorKey) {
        self.seed_member_funded(handle, email, 10_000_000).await
    }

    /// A member whose burn credits the given balance, in micro-units.
    async fn seed_member_funded(&self, handle: &str, email: &str, burn: i64) -> (Uuid, ActorKey) {
        let key = ActorKey::generate();
        let id = Uuid::new_v4();
        let mut conn = self.pool.acquire().await.expect("conn");
        postgres_store::genesis::insert_actor(
            &mut conn,
            id,
            "user",
            handle,
            &key.public_key_bytes(),
            &key.address(),
        )
        .await
        .expect("actor");
        drop(conn);
        postgres_store::genesis::insert_credentials(
            &self.pool,
            id,
            email,
            &api::auth::hash_password(MEMBER_PASSWORD).expect("hash"),
        )
        .await
        .expect("credentials");
        self.standin
            .credit_burn(&key.address(), burn)
            .await
            .expect("burn");
        (id, key)
    }

    async fn log_in(&self, email: &str) -> String {
        let login = self
            .gql(
                None,
                r#"mutation($input: LogInInput!) {
                     logIn(input: $input) { auth { accessToken } userErrors { code } }
                   }"#,
                json!({ "input": { "email": email, "password": MEMBER_PASSWORD }}),
            )
            .await;
        login["logIn"]["auth"]["accessToken"]
            .as_str()
            .expect("session")
            .to_string()
    }

    async fn close_and_ingest(&self) {
        self.standin.close_epoch().await.expect("closes");
        let outcome = api::ingest::ingest_pending(
            &api::l1::StandInBoundary(self.standin.clone()),
            &self.pool,
            GC,
        )
        .await
        .expect("ingests");
        assert!(
            outcome.promotion_failures.is_empty(),
            "confirm-side promotion failed: {:?}",
            outcome.promotion_failures
        );
    }

    async fn pre_sign(&self, token: &str, key: &ActorKey, writes: &Value) -> Vec<Signed> {
        let mut signed = Vec::new();
        for write in writes.as_array().expect("writes") {
            let id = write["id"].as_str().expect("id").to_string();
            let proposal = wire::decode_proposal(
                &B64.decode(write["canonicalProposal"].as_str().expect("proposal"))
                    .expect("b64"),
            )
            .expect("decodes");
            let pre = common::l1::proposal::PreSigned::sign(key, proposal);
            let sealed = self
                .gql(
                    Some(token),
                    "mutation($input: SubmitProposalsInput!) {
                       submitProposals(input: $input) {
                         stagedWrites { id verifiedAct } userErrors { code message }
                       }
                     }",
                    json!({ "input": { "proposals": [{
                        "stagedWriteId": id,
                        "signature": B64.encode(pre.pre_commitment_blob().encode()),
                    }]}}),
                )
                .await;
            let act = common::l1::proposal::SealedAct::decode(
                &B64.decode(
                    sealed["submitProposals"]["stagedWrites"][0]["verifiedAct"]
                        .as_str()
                        .unwrap_or_else(|| panic!("seal refused: {sealed}")),
                )
                .expect("b64"),
            )
            .expect("decodes");
            signed.push(Signed { id, pre, act });
        }
        signed
    }

    async fn approve(&self, token: &str, key: &ActorKey, signed: &[Signed]) {
        let host_key = self.standin.host_public_key().await.expect("host key");
        for write in signed {
            let witness = write
                .pre
                .approve(key, &write.act, &host_key)
                .expect("approves");
            let approved = self
                .gql(
                    Some(token),
                    "mutation($input: ApproveActsInput!) {
                       approveActs(input: $input) {
                         stagedWrites { state } userErrors { code message }
                       }
                     }",
                    json!({ "input": { "approvals": [{
                        "stagedWriteId": write.id,
                        "signature": B64.encode(witness.approval_signature),
                    }]}}),
                )
                .await;
            assert_eq!(
                approved["approveActs"]["userErrors"]
                    .as_array()
                    .expect("array"),
                &Vec::<Value>::new(),
                "approval refused: {approved}"
            );
        }
    }

    /// The whole path for a batch of prepared writes, to landed.
    async fn land(&self, token: &str, key: &ActorKey, writes: &Value) {
        let signed = self.pre_sign(token, key, writes).await;
        self.approve(token, key, &signed).await;
        self.close_and_ingest().await;
    }

    /// Prepares a post carrying the given topics, without landing it.
    async fn prepare_post(&self, token: &str, title: &str, tags: Value) -> Value {
        self.gql(
            Some(token),
            PREPARE_POST,
            json!({ "input": {
                "title": title,
                "content": "a body",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "tags": tags,
            }}),
        )
        .await
    }

    /// A post with its topics, driven all the way to landed.
    async fn landed_post(&self, token: &str, key: &ActorKey, title: &str, tags: Value) -> String {
        let prepared = self.prepare_post(token, title, tags).await;
        assert_eq!(
            prepared["preparePost"]["userErrors"]
                .as_array()
                .expect("array"),
            &Vec::<Value>::new(),
            "post refused: {prepared}"
        );
        let node = prepared["preparePost"]["node"]
            .as_str()
            .expect("node")
            .to_string();
        self.land(token, key, &prepared["preparePost"]["writes"])
            .await;
        node
    }

    async fn landed_comment(
        &self,
        token: &str,
        key: &ActorKey,
        target: &str,
        tags: Value,
    ) -> String {
        let prepared = self
            .gql(
                Some(token),
                PREPARE_COMMENT,
                json!({ "input": {
                    "target": target,
                    "content": "a reply",
                    "license": { "attribution": 0.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                    "pInterest": 0.1,
                    "tags": tags,
                }}),
            )
            .await;
        let node = prepared["prepareComment"]["node"]
            .as_str()
            .expect("node")
            .to_string();
        self.land(token, key, &prepared["prepareComment"]["writes"])
            .await;
        node
    }

    async fn prepare_tag(&self, token: &str, target: &str, tag: Value) -> Value {
        let mut input = json!({ "target": target });
        merge(&mut input, tag);
        self.gql(Some(token), PREPARE_TAG, json!({ "input": input }))
            .await
    }

    /// One standalone tag, landed.
    async fn land_tag(&self, token: &str, key: &ActorKey, target: &str, tag: Value) {
        let prepared = self.prepare_tag(token, target, tag).await;
        assert_eq!(
            prepared["prepareTag"]["userErrors"]
                .as_array()
                .expect("array"),
            &Vec::<Value>::new(),
            "tag refused: {prepared}"
        );
        self.land(token, key, &prepared["prepareTag"]["writes"])
            .await;
    }

    async fn prepare_stance(&self, token: &str, target: Value, p_d: f64, p_i: f64) -> Value {
        let mut input = json!({ "pDirected": p_d, "pInterest": p_i });
        merge(&mut input, target);
        self.gql(Some(token), PREPARE_STANCE, json!({ "input": input }))
            .await
    }

    /// A follow, landed. `target` names the topic the way a client
    /// would — by name, since a topic page reaches an untagged topic.
    async fn follow_topic(&self, token: &str, key: &ActorKey, name: &str, p_d: f64, p_i: f64) {
        let prepared = self
            .prepare_stance(token, json!({ "topicName": name }), p_d, p_i)
            .await;
        assert_eq!(
            prepared["prepareStance"]["userErrors"]
                .as_array()
                .expect("array"),
            &Vec::<Value>::new(),
            "follow refused: {prepared}"
        );
        self.land(token, key, &prepared["prepareStance"]["writes"])
            .await;
    }

    async fn prepare_severance(&self, token: &str, target: Value) -> Value {
        self.gql(Some(token), PREPARE_SEVERANCE, json!({ "input": target }))
            .await
    }

    /// The registry rows CoGra's naming service holds.
    async fn registry_names(&self) -> Vec<String> {
        sqlx::query_scalar::<_, String>("SELECT name FROM hashtags ORDER BY name")
            .fetch_all(&self.pool)
            .await
            .expect("registry")
    }

    /// A post's chip row, as a client reads it.
    async fn post_topics(&self, token: Option<&str>, id: &str, include_pending: bool) -> Value {
        let data = self
            .gql(
                token,
                r#"query($id: UUID!, $ip: Boolean!) {
                     post(id: $id) {
                       topics(includePending: $ip) {
                         relevance confidence pending
                         hashtag { id name { value status } moderationStatus }
                       }
                     }
                   }"#,
                json!({ "id": id, "ip": include_pending }),
            )
            .await;
        data["post"]["topics"].clone()
    }

    async fn comment_topics(&self, token: Option<&str>, id: &str) -> Value {
        let data = self
            .gql(
                token,
                r#"query($id: UUID!) {
                     comment(id: $id) { topics { hashtag { name { value } } } }
                   }"#,
                json!({ "id": id }),
            )
            .await;
        data["comment"]["topics"].clone()
    }

    async fn hashtag(&self, token: Option<&str>, name: &str) -> Value {
        let data = self
            .gql(
                token,
                r#"query($n: String!) {
                     hashtag(name: $n) {
                       id
                       name { value status }
                       moderationStatus
                       taggedContent {
                         relevance confidence pending
                         node { id ... on Post { title { value } } }
                       }
                       viewerStance { pDirected pInterest recordCount severed }
                     }
                   }"#,
                json!({ "n": name }),
            )
            .await;
        data["hashtag"].clone()
    }
}

/// Folds a tag object into a mutation input object.
fn merge(into: &mut Value, from: Value) {
    let object = from.as_object().expect("tag object").clone();
    let target = into.as_object_mut().expect("input object");
    for (k, v) in object {
        target.insert(k, v);
    }
}

const PREPARE_POST: &str = r#"mutation($input: PreparePostInput!) {
  preparePost(input: $input) {
    node writes { id family canonicalProposal } userErrors { code message field }
  }
}"#;

const PREPARE_COMMENT: &str = r#"mutation($input: PrepareCommentInput!) {
  prepareComment(input: $input) {
    node writes { id family canonicalProposal } userErrors { code message field }
  }
}"#;

const PREPARE_TAG: &str = r#"mutation($input: PrepareTagInput!) {
  prepareTag(input: $input) {
    writes { id family canonicalProposal } userErrors { code message field }
  }
}"#;

const PREPARE_STANCE: &str = r#"mutation($input: PrepareStanceInput!) {
  prepareStance(input: $input) {
    writes { id family canonicalProposal } userErrors { code message field }
  }
}"#;

const PREPARE_SEVERANCE: &str = r#"mutation($input: PrepareSeveranceInput!) {
  prepareSeverance(input: $input) {
    writes { id family canonicalProposal } userErrors { code message field }
  }
}"#;

fn tag(name: &str) -> Value {
    json!({ "name": name, "pDirected": 0.1, "pInterest": 1.0 })
}

fn errors(payload: &Value, mutation: &str) -> Value {
    payload[mutation]["userErrors"].clone()
}

/// The creation batch stages one act per topic, on top of the minting
/// record.
///
/// A creation batch stages one act per topic on top of the minting record.
/// ´claim:topics:one-act-per-topic´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_with_topics_stages_one_act_per_topic(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let prepared = rig
        .prepare_post(&token, "A post", json!([tag("rust"), tag("graphs")]))
        .await;
    let writes = prepared["preparePost"]["writes"]
        .as_array()
        .expect("writes");
    assert_eq!(writes.len(), 3, "one Publish plus two Tags: {prepared}");
    assert_eq!(writes[0]["family"], "PUBLISH", "the minting record leads");
    assert_eq!(writes[1]["family"], "TAG");
    assert_eq!(writes[2]["family"], "TAG");
}

/// (´claim:topics:one-act-per-topic´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_without_topics_stages_only_its_minting_record(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let prepared = rig.prepare_post(&token, "A post", json!([])).await;
    assert_eq!(
        prepared["preparePost"]["writes"]
            .as_array()
            .expect("writes")
            .len(),
        1
    );
}

/// (´claim:topics:one-act-per-topic´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_comment_carries_topics_too(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;

    let prepared = rig
        .gql(
            Some(&token),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": post,
                "content": "a reply",
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.1,
                "tags": [tag("rust")],
            }}),
        )
        .await;
    let writes = prepared["prepareComment"]["writes"]
        .as_array()
        .expect("writes");
    assert_eq!(writes.len(), 2, "{prepared}");
    assert_eq!(writes[0]["family"], "REVIEW");
    assert_eq!(writes[1]["family"], "TAG");
}

/// A comment's Tag enters the Comment the Review's terminal leg mints,
/// not the post the Review's A leg entered.
///
/// A comment's Tag enters the Comment the review minted, never the post the review entered.
/// ´claim:topics:a-comments-tag-enters-the-comment´
#[sqlx::test(migrations = "../../migrations")]
async fn a_comments_tag_enters_the_comment(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;
    rig.landed_comment(&token, &ak, &post, json!([tag("rust")]))
        .await;

    let listing = rig
        .gql(
            None,
            r#"query($a: UUID!) {
                 records(author: $a, family: TAG, first: 10) {
                   edges { node { targetId terminalId } }
                 }
               }"#,
            json!({ "a": author_id.to_string() }),
        )
        .await;
    let node = &listing["records"]["edges"][0]["node"];
    assert_eq!(node["terminalId"], "name:rust");
    assert!(
        node["targetId"]
            .as_str()
            .expect("target")
            .ends_with(":review"),
        "the middle is the minted Comment: {node}"
    );
}

/// The whole batch lands through one signing loop, and the Tag's middle
/// is the node the Publish minted — which only exists once prepare has
/// allocated the sequence value.
///
/// The whole batch lands through one signing loop, the Tag's middle being a node that exists only once prepare has allocated its sequence value.
/// ´claim:topics:the-batch-lands-through-one-signing-loop´
#[sqlx::test(migrations = "../../migrations")]
async fn the_batch_lands_whole(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    rig.landed_post(&token, &ak, "A post", json!([tag("rust")]))
        .await;

    let listing = rig
        .gql(
            None,
            r#"query($a: UUID!) {
                 records(author: $a, family: TAG, first: 10) {
                   edges { node { id family targetId terminalId pDirected pInterest } }
                 }
               }"#,
            json!({ "a": author_id.to_string() }),
        )
        .await;
    let edges = listing["records"]["edges"].as_array().expect("edges");
    assert_eq!(edges.len(), 1, "the Tag landed: {listing}");
    let node = &edges[0]["node"];
    assert_eq!(
        node["terminalId"], "name:rust",
        "the terminal leg names the Type"
    );
    assert!(
        node["targetId"]
            .as_str()
            .expect("target")
            .starts_with("mint:act:"),
        "the middle is the minted content node: {node}"
    );
}

/// A record that ends at a Type serves that topic, typed: a Tag's terminal
/// leg and a binary stance toward a topic alike, the aside the chronicle
/// and the trace print (`Tagged a post` … `#rust`). A record whose far end
/// is no Type — the post's own Publish — serves none.
///
/// A record ending at a Type serves that topic typed, and a record ending anywhere else serves none.
/// ´claim:topics:a-record-names-the-topic-it-ends-at´
#[sqlx::test(migrations = "../../migrations")]
async fn a_record_names_the_topic_it_ends_at(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    rig.landed_post(&token, &ak, "A post", json!([tag("rust")]))
        .await;
    rig.follow_topic(&token, &ak, "saltmaps", 0.5, 0.5).await;

    let listing = rig
        .gql(
            None,
            r#"query($a: UUID!) {
                 records(author: $a, first: 20) {
                   edges { node { family topic { id name { value status } } } }
                 }
               }"#,
            json!({ "a": author_id.to_string() }),
        )
        .await;
    let edges = listing["records"]["edges"].as_array().expect("edges");
    let topic_of = |family: &str| -> Vec<Value> {
        edges
            .iter()
            .map(|edge| &edge["node"])
            .filter(|node| node["family"] == family)
            .map(|node| node["topic"].clone())
            .collect()
    };
    let tags = topic_of("TAG");
    assert_eq!(tags.len(), 1, "{listing}");
    assert_eq!(tags[0]["name"]["value"], "rust");
    assert_eq!(tags[0]["name"]["status"], "NORMAL");
    assert_eq!(
        tags[0]["id"],
        common::hashtag_uuid("rust").to_string(),
        "the Hashtag the topic page reads"
    );
    let stances = topic_of("AFFINITY");
    assert_eq!(
        stances.len(),
        1,
        "the follow is an Affinity toward the Type: {listing}"
    );
    assert_eq!(stances[0]["name"]["value"], "saltmaps");
    let publishes = topic_of("PUBLISH");
    assert!(!publishes.is_empty(), "{listing}");
    assert!(
        publishes.iter().all(Value::is_null),
        "a post is no topic: {listing}"
    );
}

/// Prepare only — no signing, no landing. The registry row is written in
/// the transaction that stages the act (D5), because the composer needs
/// the name the moment it is declared.
///
/// A topic's registry row is written in the transaction that stages the act, because the composer needs the name the moment it is declared.
/// ´claim:topics:staging-registers-the-name´
#[sqlx::test(migrations = "../../migrations")]
async fn staging_a_tag_registers_its_name(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let before = rig.registry_names().await;
    assert!(!before.contains(&"rust".to_string()));

    rig.prepare_post(&token, "A post", json!([tag("#Rust")]))
        .await;

    assert!(
        rig.registry_names().await.contains(&"rust".to_string()),
        "the canonical name is registered at prepare"
    );
}

/// The first of the refusals, every one of which lands before a single
/// act is staged.
///
/// Every batch refusal lands before a single act is staged.
/// ´claim:topics:a-refusal-stages-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn an_illegal_name_refuses_the_whole_batch(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    for bad in ["", "has space", "münchen", "colon:inside"] {
        let refused = rig
            .prepare_post(&token, "A post", json!([tag("ok"), tag(bad)]))
            .await;
        assert_eq!(
            errors(&refused, "preparePost")[0]["code"],
            "BAD_INPUT",
            "for {bad:?}: {refused}"
        );
        assert_eq!(
            errors(&refused, "preparePost")[0]["field"],
            json!(["tags", "1", "name"]),
            "for {bad:?}"
        );
        assert!(
            refused["preparePost"]["writes"].is_null(),
            "nothing staged for {bad:?}"
        );
    }
    assert!(
        rig.registry_names().await.is_empty(),
        "a refused batch registers no name"
    );
}

/// (´claim:topics:canonical-duplicates-are-refused´)
#[sqlx::test(migrations = "../../migrations")]
async fn duplicate_names_after_canonicalization_are_refused(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let refused = rig
        .prepare_post(
            &token,
            "A post",
            json!([tag("rust"), tag("Rust"), tag("#rust")]),
        )
        .await;
    assert_eq!(errors(&refused, "preparePost")[0]["code"], "BAD_INPUT");
    assert_eq!(
        errors(&refused, "preparePost")[0]["field"],
        json!(["tags", "1", "name"]),
        "{refused}"
    );
    assert!(refused["preparePost"]["writes"].is_null());
}

/// (´claim:topics:the-batch-caps-at-ten´)
#[sqlx::test(migrations = "../../migrations")]
async fn the_batch_cap_admits_ten_and_refuses_eleven(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let ten: Vec<Value> = (0..10).map(|i| tag(&format!("t{i}"))).collect();
    let accepted = rig.prepare_post(&token, "Ten", json!(ten)).await;
    assert_eq!(
        errors(&accepted, "preparePost").as_array().expect("array"),
        &Vec::<Value>::new(),
        "ten is at the cap: {accepted}"
    );
    assert_eq!(
        accepted["preparePost"]["writes"]
            .as_array()
            .expect("writes")
            .len(),
        11,
        "the minting record plus ten tags"
    );

    let eleven: Vec<Value> = (0..11).map(|i| tag(&format!("t{i}"))).collect();
    let refused = rig.prepare_post(&token, "Eleven", json!(eleven)).await;
    assert_eq!(errors(&refused, "preparePost")[0]["code"], "BAD_INPUT");
    assert_eq!(
        errors(&refused, "preparePost")[0]["field"],
        json!(["tags"]),
        "the batch is the offender, not one entry: {refused}"
    );
    assert!(refused["preparePost"]["writes"].is_null());
}

/// Confidence is narrower than its scalar: `Dimension` admits `[-1, 1]`
/// but the census bounds Tag confidence to `[0, 1]`, so a negative
/// confidence is a field-level refusal rather than a formation fault
/// dressed up as an internal error (D12).
///
/// (´claim:topics:confidence-is-narrower-than-its-scalar´)
#[sqlx::test(migrations = "../../migrations")]
async fn negative_confidence_is_a_field_level_refusal(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let refused = rig
        .prepare_post(
            &token,
            "A post",
            json!([{ "name": "rust", "pDirected": 0.1, "pInterest": -0.5 }]),
        )
        .await;
    assert_eq!(errors(&refused, "preparePost")[0]["code"], "BAD_INPUT");
    assert_eq!(
        errors(&refused, "preparePost")[0]["field"],
        json!(["tags", "0", "pInterest"]),
        "{refused}"
    );
}

/// Out of the scalar's own range is a transport fault, as everywhere
/// else `Dimension` is used.
///
/// A parameter outside the scalar's own range is a transport fault, as everywhere else that scalar is used.
/// ´claim:topics:the-scalars-range-is-a-transport-boundary´
#[sqlx::test(migrations = "../../migrations")]
async fn a_parameter_off_the_dimension_scale_is_a_transport_fault(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let refused = rig
        .gql_raw(
            Some(&token),
            PREPARE_POST,
            json!({ "input": {
                "title": "A post",
                "content": "a body",
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "tags": [{ "name": "rust", "pDirected": 0.1, "pInterest": 1.5 }],
            }}),
        )
        .await;
    assert!(refused.get("errors").is_some(), "{refused}");
}

/// The standalone gesture: a tag declared on its own rather than inside
/// a creation batch stages exactly one act.
///
/// A tag declared on its own rather than inside a creation batch stages exactly one act.
/// ´claim:topics:a-standalone-tag-stages-one-act´
#[sqlx::test(migrations = "../../migrations")]
async fn a_standalone_tag_stages_one_act(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;

    let prepared = rig.prepare_tag(&token, &post, tag("rust")).await;
    let writes = prepared["prepareTag"]["writes"].as_array().expect("writes");
    assert_eq!(writes.len(), 1, "{prepared}");
    assert_eq!(writes[0]["family"], "TAG");
}

/// A standalone tag's refusals name its own fields, there being no batch entry to index.
/// ´claim:topics:a-standalone-refusal-names-its-own-fields´
#[sqlx::test(migrations = "../../migrations")]
async fn a_standalone_tag_names_its_own_fields_on_refusal(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;

    let bad_name = rig.prepare_tag(&token, &post, tag("has space")).await;
    assert_eq!(errors(&bad_name, "prepareTag")[0]["field"], json!(["name"]));

    let bad_confidence = rig
        .prepare_tag(
            &token,
            &post,
            json!({ "name": "rust", "pDirected": 0.1, "pInterest": -0.1 }),
        )
        .await;
    assert_eq!(
        errors(&bad_confidence, "prepareTag")[0]["field"],
        json!(["pInterest"])
    );
}

/// Only content is taggable, so a target that is not content is refused.
/// ´claim:topics:only-content-is-taggable´
#[sqlx::test(migrations = "../../migrations")]
async fn tagging_something_that_is_not_content_is_refused(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let refused = rig
        .prepare_tag(&token, &Uuid::new_v4().to_string(), tag("rust"))
        .await;
    assert_eq!(errors(&refused, "prepareTag")[0]["code"], "BAD_INPUT");
    assert_eq!(
        errors(&refused, "prepareTag")[0]["field"],
        json!(["target"]),
        "{refused}"
    );
}

/// A reply's topics take the same rules as a post's (api-spec.md
/// `PrepareCommentInput.tags`: "same rules as on a Post"): an eleventh
/// topic refuses the list, an illegal name and a canonical repeat refuse
/// at their entry's name, a negative confidence at its entry's
/// confidence — each refusing the whole batch, comment and all.
///
/// A reply's topics are refused by the post's rules, each refusal naming the same field and staging nothing.
/// ´claim:topics:a-replys-topics-take-the-posts-rules´
#[sqlx::test(migrations = "../../migrations")]
async fn a_replys_topics_take_the_posts_refusals(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;

    let eleven: Vec<Value> = (0..11).map(|i| tag(&format!("t{i}"))).collect();
    let cases = [
        (json!(eleven), json!(["tags"])),
        (
            json!([tag("ok"), tag("has space")]),
            json!(["tags", "1", "name"]),
        ),
        (
            json!([tag("rust"), tag("#Rust")]),
            json!(["tags", "1", "name"]),
        ),
        (
            json!([{ "name": "rust", "pDirected": 0.1, "pInterest": -0.5 }]),
            json!(["tags", "0", "pInterest"]),
        ),
    ];
    for (tags, field) in cases {
        let refused = rig
            .gql(
                Some(&token),
                PREPARE_COMMENT,
                json!({ "input": {
                    "target": post,
                    "content": "a reply",
                    "license": { "attribution": 0.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                    "pInterest": 0.1,
                    "tags": tags,
                }}),
            )
            .await;
        let refusals = errors(&refused, "prepareComment");
        assert_eq!(refusals[0]["code"], "BAD_INPUT", "for {tags}: {refused}");
        assert_eq!(refusals[0]["field"], field, "for {tags}: {refused}");
        assert!(
            refused["prepareComment"]["writes"].is_null(),
            "nothing staged for {tags}"
        );
    }
    assert!(
        rig.registry_names().await.is_empty(),
        "a refused batch registers no name"
    );
}

/// A standalone tag is a priced act like any other: an author whose
/// balance cannot carry one act is refused at prepare with the write
/// rule's code and no field (api-spec.md "Errors are tiered": the
/// failed write-rule pre-check is the canonical expected failure).
///
/// A standalone tag the balance cannot carry is refused by the write rule, staging nothing.
/// ´claim:topics:an-unaffordable-tag-fails-the-write-rule´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unaffordable_standalone_tag_fails_the_write_rule(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;

    rig.seed_member_funded(
        "broke",
        "broke@example.com",
        l1_standin::REFERENCE_THETA_MICRO / 2,
    )
    .await;
    let broke = rig.log_in("broke@example.com").await;
    let refused = rig.prepare_tag(&broke, &post, tag("rust")).await;
    let refusals = errors(&refused, "prepareTag");
    assert_eq!(refusals[0]["code"], "WRITE_RULE_FAILED", "{refused}");
    assert_eq!(refusals[0]["field"], Value::Null, "{refused}");
    assert!(refused["prepareTag"]["writes"].is_null(), "{refused}");
}

/// Tagging needs a member session.
/// ´claim:topics:tagging-is-member-gated´
#[sqlx::test(migrations = "../../migrations")]
async fn a_guest_cannot_tag(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let refused = rig
        .gql_raw(
            None,
            PREPARE_TAG,
            json!({ "input": { "target": Uuid::new_v4().to_string(), "name": "rust", "pDirected": 0.1, "pInterest": 1.0 }}),
        )
        .await;
    assert!(refused.get("errors").is_some(), "{refused}");
}

/// The un-tag: a further Tag at `(0,0)`, an ordinary priced record
/// that the fold reads as withdrawn — never an erasure (hashtag.md §4).
///
/// An un-tag is a further Tag at (0,0), an ordinary priced record the fold reads as withdrawn rather than an erasure.
/// ´claim:topics:an-un-tag-is-a-further-record´
#[sqlx::test(migrations = "../../migrations")]
async fn un_tagging_is_a_further_tag_at_zero_zero(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig
        .landed_post(&token, &ak, "A post", json!([tag("rust")]))
        .await;

    rig.land_tag(
        &token,
        &ak,
        &post,
        json!({ "name": "rust", "pDirected": 0.0, "pInterest": 0.0 }),
    )
    .await;

    let listing = rig
        .gql(
            None,
            r#"query($a: UUID!) {
                 records(author: $a, family: TAG, first: 10) {
                   edges { node { pDirected pInterest } }
                 }
               }"#,
            json!({ "a": author_id.to_string() }),
        )
        .await;
    assert_eq!(
        listing["records"]["edges"].as_array().expect("edges").len(),
        2,
        "the withdrawal is a record of its own: {listing}"
    );
}

/// Pinned as the server answers today (the retry hazard, audit defect 5):
/// `prepareTag` checks only the standing cap, so a second identical tag
/// prepare while the first is sealed and awaits its approval stages a
/// second Tag, and both land as two priced records. The fold is
/// newest-wins per Type (hashtag.md §4), so a reader still gets one chip
/// at the signed values and the topic lists the post once: the second
/// record costs the author a price and changes nothing anyone reads.
///
/// A second identical tag prepare while the first awaits approval stages a second Tag; both land, and the reader's fold is unchanged.
/// ´claim:topics:a-second-tag-prepare-in-flight-lands-a-second-record´
#[sqlx::test(migrations = "../../migrations")]
async fn a_second_tag_prepare_while_the_first_awaits_approval_lands_a_second_record(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;
    const STATE: &str = r#"query($id: UUID!) { stagedWrite(id: $id) { state } }"#;

    let first = rig.prepare_tag(&token, &post, tag("rust")).await;
    assert_eq!(errors(&first, "prepareTag"), json!([]), "{first}");
    let first_signed = rig
        .pre_sign(&token, &ak, &first["prepareTag"]["writes"])
        .await;
    assert_eq!(first_signed.len(), 1);
    let state = rig
        .gql(Some(&token), STATE, json!({ "id": first_signed[0].id }))
        .await;
    assert_eq!(state["stagedWrite"]["state"], "AWAITING_APPROVAL");

    let second = rig.prepare_tag(&token, &post, tag("rust")).await;
    assert_eq!(errors(&second, "prepareTag"), json!([]), "{second}");
    let second_writes = &second["prepareTag"]["writes"];
    assert_eq!(second_writes.as_array().expect("writes").len(), 1);
    assert_eq!(second_writes[0]["family"], "TAG");
    assert_ne!(second_writes[0]["id"], first_signed[0].id);
    let state = rig
        .gql(Some(&token), STATE, json!({ "id": first_signed[0].id }))
        .await;
    assert_eq!(
        state["stagedWrite"]["state"], "AWAITING_APPROVAL",
        "the first attempt stays parked beside the second"
    );

    rig.approve(&token, &ak, &first_signed).await;
    rig.land(&token, &ak, second_writes).await;
    for id in [json!(first_signed[0].id), second_writes[0]["id"].clone()] {
        let state = rig.gql(Some(&token), STATE, json!({ "id": id })).await;
        assert_eq!(state["stagedWrite"]["state"], "LANDED", "{id}");
    }

    let listing = rig
        .gql(
            None,
            r#"query($a: UUID!) {
                 records(author: $a, family: TAG, first: 10) { edges { node { id } } }
               }"#,
            json!({ "a": author_id.to_string() }),
        )
        .await;
    assert_eq!(
        listing["records"]["edges"].as_array().expect("edges").len(),
        2,
        "two Tag records landed: {listing}"
    );

    let topics = rig.post_topics(None, &post, false).await;
    let chips = topics.as_array().expect("array");
    assert_eq!(chips.len(), 1, "one chip: {topics}");
    assert_eq!(chips[0]["hashtag"]["name"]["value"], "rust");
    assert_eq!(chips[0]["relevance"], 0.1);
    assert_eq!(chips[0]["confidence"], 1.0);
    let hashtag = rig.hashtag(None, "rust").await;
    let tagged = hashtag["taggedContent"].as_array().expect("array");
    assert_eq!(tagged.len(), 1, "the topic lists the post once: {hashtag}");
    assert_eq!(tagged[0]["node"]["id"], post);
}

/// The target selects the family, so the same `prepareStance` that
/// carries an Opinion toward a Post carries an Affinity toward a Type —
/// no per-act family choice anywhere (edges.md §1). Affinity is binary,
/// so the Type is the target leg and there is no terminal leg to carry
/// it.
///
/// The target selects the family, so the one stance gesture carries an Affinity toward a Type as readily as an Opinion toward a Post, with no per-act family choice anywhere.
/// ´claim:topics:the-target-selects-the-family´
#[sqlx::test(migrations = "../../migrations")]
async fn following_a_topic_writes_an_affinity(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    rig.follow_topic(&token, &ak, "rust", 0.1, 0.1).await;

    let listing = rig
        .gql(
            None,
            r#"query($a: UUID!) {
                 records(author: $a, first: 10) {
                   edges { node { family targetId terminalId pDirected pInterest } }
                 }
               }"#,
            json!({ "a": author_id.to_string() }),
        )
        .await;
    let node = &listing["records"]["edges"][0]["node"];
    assert_eq!(node["family"], "AFFINITY", "{listing}");
    assert_eq!(node["targetId"], "name:rust");
    assert!(node["terminalId"].is_null(), "{node}");
    assert_eq!(node["pDirected"], 0.1);
    assert_eq!(node["pInterest"], 0.1);
}

/// A topic nobody has tagged has no registry row, and its id derives
/// one-way from its name — so the id spelling cannot reach it and the
/// name spelling must (D4).
///
/// A topic nobody has tagged has no registry row and an identifier derived one-way from its name, so only the name spelling can reach it.
/// ´claim:topics:an-unregistered-topic-is-reachable-by-name-alone´
#[sqlx::test(migrations = "../../migrations")]
async fn a_never_tagged_topic_is_followable_by_name(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    assert!(rig.registry_names().await.is_empty());

    rig.follow_topic(&token, &ak, "#Untouched", 0.1, 0.1).await;

    assert_eq!(
        rig.registry_names().await,
        vec!["untouched".to_string()],
        "the follow registers the canonical name, as any record naming it does"
    );
}

/// Once a name has a registry row the id spelling works too — which is
/// what lets a chip carry an id straight into the follow control.
///
/// Once a name has a registry row the identifier spelling works too, which is what lets a chip carry one straight into the follow control.
/// ´claim:topics:a-registered-topic-is-reachable-by-id´
#[sqlx::test(migrations = "../../migrations")]
async fn a_registered_topic_is_followable_by_id(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    rig.landed_post(&token, &ak, "A post", json!([tag("rust")]))
        .await;

    let id = common::hashtag_uuid("rust").to_string();
    let prepared = rig
        .prepare_stance(&token, json!({ "target": id }), 0.1, 0.1)
        .await;
    assert_eq!(
        errors(&prepared, "prepareStance")
            .as_array()
            .expect("array"),
        &Vec::<Value>::new(),
        "{prepared}"
    );
    rig.land(&token, &ak, &prepared["prepareStance"]["writes"])
        .await;

    let listing = rig
        .gql(
            None,
            r#"query($a: UUID!) {
                 records(author: $a, family: AFFINITY, first: 10) {
                   edges { node { targetId } }
                 }
               }"#,
            json!({ "a": author_id.to_string() }),
        )
        .await;
    assert_eq!(
        listing["records"]["edges"][0]["node"]["targetId"],
        "name:rust"
    );
}

/// Unfollowing is `prepareSeverance` on the topic — the same generic
/// gesture every other stance target gets (D9).
///
/// Unfollowing is the same generic severance every other stance target gets.
/// ´claim:topics:unfollowing-is-ordinary-severance´
#[sqlx::test(migrations = "../../migrations")]
async fn unfollowing_a_topic_severs_the_affinity_bundle(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    rig.follow_topic(&token, &ak, "rust", 0.1, 0.1).await;
    let severed = rig
        .prepare_severance(&token, json!({ "topicName": "rust" }))
        .await;
    let writes = severed["prepareSeverance"]["writes"]
        .as_array()
        .unwrap_or_else(|| panic!("severance refused: {severed}"));
    assert_eq!(writes.len(), 1, "one counter-record suffices: {severed}");
    assert_eq!(writes[0]["family"], "AFFINITY");
    rig.land(&token, &ak, &severed["prepareSeverance"]["writes"])
        .await;

    let listing = rig
        .gql(
            None,
            r#"query($a: UUID!) {
                 records(author: $a, family: AFFINITY, first: 10) {
                   edges { node { pDirected pInterest } }
                 }
               }"#,
            json!({ "a": author_id.to_string() }),
        )
        .await;
    let edges = listing["records"]["edges"].as_array().expect("edges");
    assert_eq!(edges.len(), 2, "nothing was erased: {listing}");
    let sum: f64 = edges
        .iter()
        .map(|e| e["node"]["pDirected"].as_f64().expect("number"))
        .sum();
    assert!(sum.abs() < 1e-9, "the bundle nets to zero: {listing}");
}

/// Severing a topic the viewer does not follow is refused, there being no bundle to walk back.
/// ´claim:topics:severing-an-unfollowed-topic-is-refused´
#[sqlx::test(migrations = "../../migrations")]
async fn severing_an_unfollowed_topic_is_refused(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let refused = rig
        .prepare_severance(&token, json!({ "topicName": "rust" }))
        .await;
    assert_eq!(errors(&refused, "prepareSeverance")[0]["code"], "BAD_INPUT");
    assert!(refused["prepareSeverance"]["writes"].is_null(), "{refused}");
}

/// Exactly one spelling of the target, in both stance mutations: naming
/// neither leaves the gesture pointing nowhere, and naming both makes
/// the record's endpoint a guess.
///
/// Both stance mutations take exactly one spelling of the target: naming neither points the gesture nowhere, and naming both makes the record's endpoint a guess.
/// ´claim:topics:a-stance-names-exactly-one-target´
#[sqlx::test(migrations = "../../migrations")]
async fn a_stance_names_exactly_one_target(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let id = common::hashtag_uuid("rust").to_string();

    for target in [json!({}), json!({ "target": id, "topicName": "rust" })] {
        let refused = rig.prepare_stance(&token, target.clone(), 0.1, 0.1).await;
        assert_eq!(
            errors(&refused, "prepareStance")[0]["code"],
            "BAD_INPUT",
            "for {target}: {refused}"
        );
        assert_eq!(
            errors(&refused, "prepareStance")[0]["field"],
            json!(["target"]),
            "for {target}"
        );
        assert!(refused["prepareStance"]["writes"].is_null());

        let refused = rig.prepare_severance(&token, target.clone()).await;
        assert_eq!(
            errors(&refused, "prepareSeverance")[0]["code"],
            "BAD_INPUT",
            "for {target}: {refused}"
        );
    }
}

/// (´claim:topics:an-illegal-name-names-its-field´)
#[sqlx::test(migrations = "../../migrations")]
async fn an_illegal_topic_name_refuses_the_follow(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let refused = rig
        .prepare_stance(&token, json!({ "topicName": "has space" }), 0.1, 0.1)
        .await;
    assert_eq!(errors(&refused, "prepareStance")[0]["code"], "BAD_INPUT");
    assert_eq!(
        errors(&refused, "prepareStance")[0]["field"],
        json!(["topicName"]),
        "{refused}"
    );
    assert!(
        rig.registry_names().await.is_empty(),
        "a refused follow registers nothing"
    );
}

/// Every well-formed name already denotes a Type, and a read never
/// writes the registry (D4).
///
/// Every well-formed name already denotes a Type, and a read never writes the registry.
/// ´claim:topics:a-name-denotes-without-being-registered´
#[sqlx::test(migrations = "../../migrations")]
async fn an_untagged_name_resolves_without_a_registry_row(pool: PgPool) {
    let rig = Rig::new(pool).await;

    let hashtag = rig.hashtag(None, "#Nobody-Has-Tagged-This").await;
    assert_eq!(
        hashtag["name"]["value"], "nobody-has-tagged-this",
        "canonicalized on the way in: {hashtag}"
    );
    assert_eq!(
        hashtag["id"],
        common::hashtag_uuid("nobody-has-tagged-this").to_string(),
        "the id is derived, not looked up"
    );
    assert_eq!(hashtag["moderationStatus"], "NORMAL");
    assert_eq!(
        hashtag["taggedContent"].as_array().expect("array"),
        &Vec::<Value>::new()
    );
    assert!(
        rig.registry_names().await.is_empty(),
        "reading a topic wrote a row"
    );
}

/// A name the substrate could never carry resolves to nothing rather than to an error.
/// ´claim:topics:an-impossible-name-resolves-to-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_name_the_substrate_could_never_carry_resolves_to_nothing(pool: PgPool) {
    let rig = Rig::new(pool).await;
    for bad in ["", "has space", "münchen"] {
        let data = rig
            .gql(
                None,
                r#"query($n: String!) { hashtag(name: $n) { id } }"#,
                json!({ "n": bad }),
            )
            .await;
        assert!(data["hashtag"].is_null(), "for {bad:?}: {data}");
    }
}

/// A `Hashtag` is not a `Node`: it has no minting record, so there is
/// nothing to date and nothing to land (D2).
///
/// A hashtag is no node: it has no minting record, so there is nothing to date and nothing to land.
/// ´claim:topics:a-hashtag-is-no-node´
#[sqlx::test(migrations = "../../migrations")]
async fn a_hashtag_carries_no_node_fields(pool: PgPool) {
    let rig = Rig::new(pool).await;
    for field in ["createdAt", "updatedAt", "landing { state }"] {
        let refused = rig
            .gql_raw(
                None,
                &format!("query {{ hashtag(name: \"rust\") {{ {field} }} }}"),
                json!({}),
            )
            .await;
        assert!(
            refused.get("errors").is_some(),
            "Hashtag answered {field}: {refused}"
        );
    }
}

/// An artifact's chip row serves the author's current topics as the fold has them.
/// ´claim:topics:the-chip-row-is-the-authors-current-fold´
#[sqlx::test(migrations = "../../migrations")]
async fn a_posts_chip_row_serves_the_authors_current_topics(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig
        .landed_post(
            &token,
            &ak,
            "A post",
            json!([{ "name": "#Rust", "pDirected": 0.8, "pInterest": 0.9 }]),
        )
        .await;

    let topics = rig.post_topics(None, &post, true).await;
    let chips = topics.as_array().expect("array");
    assert_eq!(chips.len(), 1, "{topics}");
    assert_eq!(chips[0]["hashtag"]["name"]["value"], "rust");
    assert_eq!(chips[0]["relevance"], 0.8);
    assert_eq!(chips[0]["confidence"], 0.9);
    assert_eq!(chips[0]["pending"], false);
}

/// The pair lands exactly as sent: the clients' pre-fill (a modest
/// relevance held with full confidence, D13) is a value the user saw and
/// signed, not one the server supplied.
///
/// (´claim:topics:parameters-are-written-as-sent´)
#[sqlx::test(migrations = "../../migrations")]
async fn the_sent_parameters_land_as_signed(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig
        .landed_post(&token, &ak, "A post", json!([tag("rust")]))
        .await;

    let topics = rig.post_topics(None, &post, true).await;
    assert_eq!(topics[0]["relevance"], 0.1);
    assert_eq!(topics[0]["confidence"], 1.0);
}

/// The user signs only values they chose, so a tag missing either
/// parameter — in a creation batch or standalone — is refused by the
/// schema before any resolver runs. Nothing is staged, so nothing can
/// land; the server never fills the hole.
///
/// A tag with a stance parameter left out is refused whole and nothing lands.
/// ´claim:topics:an-omitted-parameter-is-refused-whole´
#[sqlx::test(migrations = "../../migrations")]
async fn an_omitted_tag_parameter_refuses_the_whole_request(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;

    for (partial, missing) in [
        (json!({ "name": "rust", "pInterest": 1.0 }), "pDirected"),
        (json!({ "name": "rust", "pDirected": 0.1 }), "pInterest"),
    ] {
        let mut standalone = json!({ "target": post });
        merge(&mut standalone, partial.clone());
        let refused = rig
            .gql_raw(Some(&token), PREPARE_TAG, json!({ "input": standalone }))
            .await;
        assert!(refused["data"].is_null(), "no resolver ran: {refused}");
        assert!(
            refused["errors"][0]["message"]
                .as_str()
                .expect("message")
                .contains(missing),
            "the refusal names {missing}: {refused}"
        );

        let batch = rig
            .gql_raw(
                Some(&token),
                PREPARE_POST,
                json!({ "input": {
                    "title": "Another",
                    "content": "a body",
                    "license": { "attribution": 1.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                    "tags": [partial],
                }}),
            )
            .await;
        assert!(batch["data"].is_null(), "no resolver ran: {batch}");
        assert!(batch["errors"].as_array().is_some_and(|e| !e.is_empty()));
    }

    rig.close_and_ingest().await;
    assert_eq!(
        rig.post_topics(None, &post, true).await,
        json!([]),
        "nothing was staged, so nothing landed"
    );
}

/// Zero relevance alone is not the un-tag: the newest claim at `(0, 1)`
/// is routing-inert but still a claim — "a gesture and not nothing"
/// (hashtag.md §4) — so its chip stays on the row.
///
/// A tag at zero relevance alone keeps its chip, being a claim rather than the (0,0) un-tag.
/// ´claim:topics:a-one-axis-zero-tag-keeps-its-chip´
#[sqlx::test(migrations = "../../migrations")]
async fn a_tag_at_zero_relevance_alone_keeps_its_chip(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig
        .landed_post(&token, &ak, "A post", json!([tag("rust"), tag("graphs")]))
        .await;

    rig.land_tag(
        &token,
        &ak,
        &post,
        json!({ "name": "rust", "pDirected": 0.0, "pInterest": 1.0 }),
    )
    .await;

    let topics = rig.post_topics(None, &post, true).await;
    let chips = topics.as_array().expect("array");
    assert_eq!(
        chips.len(),
        2,
        "(0, 1) is a claim, not a withdrawal: {topics}"
    );
}

/// The un-tag, read through the fold: `(0,0)` is a record like any
/// other, and the chip is gone without anything being erased. Re-tagging
/// brings it back, the fold reading the newest record rather than a
/// tombstone.
///
/// (´claim:topics:an-un-tag-is-a-further-record´)
#[sqlx::test(migrations = "../../migrations")]
async fn un_tagging_takes_the_chip_off_the_row(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig
        .landed_post(&token, &ak, "A post", json!([tag("rust"), tag("graphs")]))
        .await;
    assert_eq!(
        rig.post_topics(None, &post, true)
            .await
            .as_array()
            .map(Vec::len),
        Some(2)
    );

    rig.land_tag(
        &token,
        &ak,
        &post,
        json!({ "name": "rust", "pDirected": 0.0, "pInterest": 0.0 }),
    )
    .await;

    let topics = rig.post_topics(None, &post, true).await;
    let chips = topics.as_array().expect("array");
    assert_eq!(chips.len(), 1, "the withdrawn claim is gone: {topics}");
    assert_eq!(chips[0]["hashtag"]["name"]["value"], "graphs");

    rig.land_tag(&token, &ak, &post, tag("rust")).await;
    assert_eq!(
        rig.post_topics(None, &post, true)
            .await
            .as_array()
            .map(Vec::len),
        Some(2)
    );
}

/// Third-party claims are the ranker's to weight, so 2.3's chip row
/// carries only the content-intrinsic channel (D8) — and neither does
/// such a claim reach the topic page's author-owned channel.
///
/// A third party's claim is the ranker's to weight, so the chip row carries only the content-intrinsic channel and the topic page only the author-owned one.
/// ´claim:topics:a-third-partys-tag-stays-off-both-rows´
#[sqlx::test(migrations = "../../migrations")]
async fn a_strangers_tag_stays_off_the_chip_row(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (_, sk) = rig.seed_member("stranger", "stranger@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let stranger = rig.log_in("stranger@example.com").await;
    let post = rig
        .landed_post(&token, &ak, "A post", json!([tag("rust")]))
        .await;

    rig.land_tag(&stranger, &sk, &post, tag("spam")).await;

    let topics = rig.post_topics(None, &post, true).await;
    let chips = topics.as_array().expect("array");
    assert_eq!(
        chips.len(),
        1,
        "the stranger's claim is not the post's: {topics}"
    );
    assert_eq!(chips[0]["hashtag"]["name"]["value"], "rust");

    let spam = rig.hashtag(None, "spam").await;
    assert_eq!(
        spam["taggedContent"].as_array().expect("array"),
        &Vec::<Value>::new(),
        "{spam}"
    );
}

/// A tag still in flight is the author's own content from the moment
/// they sign it — and nobody else's business until it lands.
///
/// A tag still in flight is its author's own content from the moment they sign it, and nobody else's business until it lands.
/// ´claim:topics:a-staged-tag-shows-to-its-author-alone´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pending_tag_shows_to_its_author_only(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    rig.seed_member("other", "other@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let other = rig.log_in("other@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;

    let prepared = rig.prepare_tag(&token, &post, tag("rust")).await;
    rig.pre_sign(&token, &ak, &prepared["prepareTag"]["writes"])
        .await;

    let mine = rig.post_topics(Some(&token), &post, true).await;
    assert_eq!(mine.as_array().map(Vec::len), Some(1), "{mine}");
    assert_eq!(mine[0]["pending"], true);

    let landed_only = rig.post_topics(Some(&token), &post, false).await;
    assert_eq!(
        landed_only.as_array().expect("array"),
        &Vec::<Value>::new(),
        "the L1 view carries only what landed"
    );

    let theirs = rig.post_topics(Some(&other), &post, true).await;
    assert_eq!(
        theirs.as_array().expect("array"),
        &Vec::<Value>::new(),
        "an unlanded act is not on the graph"
    );
}

/// (´claim:topics:the-chip-row-is-the-authors-current-fold´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_comments_chip_row_reads_the_same_fold(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;
    let comment = rig
        .landed_comment(&token, &ak, &post, json!([tag("rust")]))
        .await;

    let topics = rig.comment_topics(None, &comment).await;
    assert_eq!(topics.as_array().map(Vec::len), Some(1), "{topics}");
    assert_eq!(topics[0]["hashtag"]["name"]["value"], "rust");
    assert_eq!(
        rig.post_topics(None, &post, true)
            .await
            .as_array()
            .map(Vec::len),
        Some(0),
        "the comment's topic is not the post's"
    );
}

/// A topic page lists the content tagged with it.
/// ´claim:topics:a-topic-page-lists-its-content´
#[sqlx::test(migrations = "../../migrations")]
async fn a_topic_page_lists_the_content_tagged_with_it(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    rig.landed_post(&token, &ak, "Tagged", json!([tag("rust")]))
        .await;
    rig.landed_post(&token, &ak, "Untagged", json!([])).await;

    let hashtag = rig.hashtag(None, "rust").await;
    let listed = hashtag["taggedContent"].as_array().expect("array");
    assert_eq!(listed.len(), 1, "{hashtag}");
    assert_eq!(listed[0]["node"]["title"]["value"], "Tagged");
    assert_eq!(listed[0]["relevance"], 0.1);
    assert_eq!(listed[0]["pending"], false);
}

/// The tagged-content list refuses over-asking rather than silently clamping.
/// ´claim:topics:the-tagged-content-list-refuses-over-asking´
#[sqlx::test(migrations = "../../migrations")]
async fn the_tagged_content_limit_refuses_over_asking(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let refused = rig
        .gql_raw(
            None,
            r#"query { hashtag(name: "rust") { taggedContent(limit: 101) { pending } } }"#,
            json!({}),
        )
        .await;
    assert!(refused.get("errors").is_some(), "{refused}");
}

/// The follow control's read: the topic page shows where the viewer's
/// own Affinity bundle stands, and what severing it would cost.
///
/// A topic page shows where the viewer's own Affinity bundle stands and what severing it would cost.
/// ´claim:topics:a-topic-page-reads-the-viewers-own-follow´
#[sqlx::test(migrations = "../../migrations")]
async fn a_topic_page_reads_the_viewers_own_follow(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    rig.seed_member("other", "other@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let other = rig.log_in("other@example.com").await;

    assert!(
        rig.hashtag(None, "rust").await["viewerStance"].is_null(),
        "a guest reads no bundle"
    );

    rig.follow_topic(&token, &ak, "rust", 0.1, 0.1).await;

    let mine = rig.hashtag(Some(&token), "rust").await;
    assert_eq!(mine["viewerStance"]["pDirected"], 0.1, "{mine}");
    assert_eq!(mine["viewerStance"]["recordCount"], 1);
    assert_eq!(mine["viewerStance"]["severed"], false);

    let theirs = rig.hashtag(Some(&other), "rust").await;
    assert_eq!(
        theirs["viewerStance"]["recordCount"], 0,
        "the fold never nets across authors: {theirs}"
    );
}

/// Follow, then unfollow, then read: the round trip a topic page runs.
///
/// Follow, unfollow and read round-trip through the topic page as a client runs them.
/// ´claim:topics:the-follow-control-round-trips´
#[sqlx::test(migrations = "../../migrations")]
async fn follow_and_unfollow_round_trip_through_the_topic_page(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    rig.follow_topic(&token, &ak, "rust", 0.6, 0.6).await;
    assert_eq!(
        rig.hashtag(Some(&token), "rust").await["viewerStance"]["severed"],
        false
    );

    let severed = rig
        .prepare_severance(&token, json!({ "topicName": "rust" }))
        .await;
    rig.land(&token, &ak, &severed["prepareSeverance"]["writes"])
        .await;

    let after = rig.hashtag(Some(&token), "rust").await;
    assert_eq!(after["viewerStance"]["pDirected"], 0.0, "{after}");
    assert_eq!(after["viewerStance"]["severed"], true);
    assert_eq!(
        after["viewerStance"]["recordCount"], 2,
        "the follow and its counter-record both stand"
    );
}

/// Inserts one landed Tag record straight into the mirror, deriving the
/// T-leg's stored orientation from the census so the fixture cannot
/// disagree with the write path about which column is which.
async fn seed_tag(
    pool: &PgPool,
    record: &str,
    author: &str,
    node: &str,
    name: &str,
    (relevance, confidence): (f64, f64),
) {
    sqlx::query(
        "INSERT INTO mirror_records
             (record_id, family, author, epoch, act_time, position,
              payload_marked, payload_witness)
         VALUES ($1, 'tag', $2, 1, 0,
                 (SELECT COALESCE(MAX(position), 0) + 1 FROM mirror_records WHERE epoch = 1),
                 FALSE, '\\x00')",
    )
    .bind(record)
    .bind(author)
    .execute(pool)
    .await
    .expect("record row");

    let (t_pd, t_pi) = leg_params(LegRole::T, relevance, confidence);
    sqlx::query(
        "INSERT INTO mirror_record_legs
             (record_id, leg, source, target, p_d, p_i, domain,
              mask_a00, mask_a01, mask_a10, mask_a11, tier, tau,
              family, epoch, act_time, position)
         VALUES ($1, 't', $2, $3, $4, $5, 'tribal',
                 TRUE, TRUE, TRUE, TRUE, 'full', 1.0,
                 'tag', 1, 0, (SELECT position FROM mirror_records WHERE record_id = $1))",
    )
    .bind(record)
    .bind(node)
    .bind(format!("name:{name}"))
    .bind(t_pd)
    .bind(t_pi)
    .execute(pool)
    .await
    .expect("leg row");
}

/// The author's address and the post's minted node identifier — the
/// pair the topics fold is keyed by, which a fixture has to name to seed
/// into the same row the cap then reads.
async fn fold_key(pool: &PgPool, author: Uuid, post: &str) -> (String, String) {
    let address = postgres_store::auth::actor_identity(pool, author)
        .await
        .expect("identity")
        .expect("row")
        .realization_address
        .expect("address");
    let node = postgres_store::content::post(pool, post.parse().expect("uuid"))
        .await
        .expect("reads")
        .expect("post row")
        .l1_node_id;
    (address, node)
}

/// Seeds one author's standing topic set on one artifact, with entry 0
/// optionally withdrawn at `(0,0)` so a test can state a set that is
/// one short of the cap without changing its length.
///
/// The record identifiers are well-formed `act:<author>:<seq>:<family>`
/// rather than opaque labels: `allocate_seq` reads the author's highest
/// landed sequence out of the mirror by splitting the identifier, so a
/// fixture seeding under an author who then prepares has to speak the
/// same grammar the write path allocates in.
async fn seed_standing_topics(
    pool: &PgPool,
    address: &str,
    node: &str,
    count: usize,
    first_withdrawn: bool,
) {
    for i in 0..count {
        let claim = if i == 0 && first_withdrawn {
            (0.0, 0.0)
        } else {
            (0.1, 1.0)
        };
        seed_tag(
            pool,
            &format!("act:{address}:{}:tag", 9000 + i),
            address,
            node,
            &format!("live{i}"),
            claim,
        )
        .await;
    }
}

/// D22's standing-set cap on the tag family. The batch cap bounds one
/// gesture; this bounds what the gestures accumulate into, and the
/// standalone tag is the only one that meets an artifact already
/// carrying a set.
///
/// (´claim:topics:the-standing-set-caps-at-fifty´)
#[sqlx::test(migrations = "../../migrations")]
async fn the_standing_topic_cap_refuses_the_tag_past_fifty(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;
    let (address, node) = fold_key(&rig.pool, author, &post).await;
    seed_standing_topics(
        &rig.pool,
        &address,
        &node,
        MAX_LIVE_TOPICS_PER_ARTIFACT,
        false,
    )
    .await;

    let refused = rig.prepare_tag(&token, &post, tag("fresh")).await;
    assert_eq!(errors(&refused, "prepareTag")[0]["code"], "BAD_INPUT");
    assert_eq!(
        errors(&refused, "prepareTag")[0]["field"],
        json!(["name"]),
        "{refused}"
    );
}

/// The cap counts the fold's view: a topic withdrawn at `(0,0)` has
/// left the chip row, and the tag that takes its place is admitted.
///
/// (´claim:topics:the-standing-cap-counts-what-stands´)
#[sqlx::test(migrations = "../../migrations")]
async fn an_untagged_topic_frees_a_slot_under_the_standing_topic_cap(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;
    let (address, node) = fold_key(&rig.pool, author, &post).await;
    seed_standing_topics(
        &rig.pool,
        &address,
        &node,
        MAX_LIVE_TOPICS_PER_ARTIFACT,
        true,
    )
    .await;

    let prepared = rig.prepare_tag(&token, &post, tag("fresh")).await;
    let writes = prepared["prepareTag"]["writes"].as_array().expect("writes");
    assert_eq!(writes.len(), 1, "{prepared}");
}

/// Withdrawing stays possible on a full artifact: an un-tag claims no
/// slot, so the cap can never trap an author inside it.
///
/// (´claim:topics:the-cap-never-traps-the-author´)
#[sqlx::test(migrations = "../../migrations")]
async fn the_un_tag_is_admitted_on_an_artifact_at_the_standing_topic_cap(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post", json!([])).await;
    let (address, node) = fold_key(&rig.pool, author, &post).await;
    seed_standing_topics(
        &rig.pool,
        &address,
        &node,
        MAX_LIVE_TOPICS_PER_ARTIFACT,
        false,
    )
    .await;

    let prepared = rig
        .prepare_tag(
            &token,
            &post,
            json!({ "name": "live0", "pDirected": 0.0, "pInterest": 0.0 }),
        )
        .await;
    let writes = prepared["prepareTag"]["writes"].as_array().expect("writes");
    assert_eq!(writes.len(), 1, "{prepared}");
}

const HELD_TOPICS: &str = r#"query($ip: Boolean!, $first: Int, $after: String, $last: Int, $before: String) {
  me {
    heldTopics(includePending: $ip, first: $first, after: $after, last: $last, before: $before) {
      totalCount
      edges { cursor pDirected pInterest pending node { id name { value } } }
      pageInfo { hasNextPage hasPreviousPage startCursor endCursor }
    }
  }
}"#;

impl Rig {
    /// Several follows staged and landed as one batch — one epoch rather
    /// than one per topic.
    async fn follow_topics(&self, token: &str, key: &ActorKey, follows: &[(&str, f64, f64)]) {
        let mut writes = Vec::new();
        for (name, p_d, p_i) in follows {
            let prepared = self
                .prepare_stance(token, json!({ "topicName": name }), *p_d, *p_i)
                .await;
            writes.extend(
                prepared["prepareStance"]["writes"]
                    .as_array()
                    .unwrap_or_else(|| panic!("follow refused: {prepared}"))
                    .iter()
                    .cloned(),
            );
        }
        self.land(token, key, &Value::Array(writes)).await;
    }

    /// The viewer's held-topics page, raw — errors included.
    async fn held_raw(&self, token: Option<&str>, variables: Value) -> Value {
        let mut vars = json!({ "ip": true });
        merge(&mut vars, variables);
        self.gql_raw(token, HELD_TOPICS, vars).await
    }

    /// The viewer's held-topics page.
    async fn held(&self, token: &str, variables: Value) -> Value {
        let json = self.held_raw(Some(token), variables).await;
        assert!(json.get("errors").is_none(), "unexpected errors: {json}");
        json["data"]["me"]["heldTopics"].clone()
    }
}

/// The names a held-topics page lists, in its order.
fn held_names(page: &Value) -> Vec<String> {
    page["edges"]
        .as_array()
        .expect("edges")
        .iter()
        .map(|e| {
            e["node"]["name"]["value"]
                .as_str()
                .expect("name")
                .to_string()
        })
        .collect()
}

/// Your topics lists every topic held, strongest first by association,
/// down past nothing into the topics held against — and the count is the
/// list's length, which is what Explore's door reads.
///
/// The held topics stand strongest first by association, a topic held against among them, and the count is the list's length.
/// ´claim:topics:held-topics-stand-strongest-first´
#[sqlx::test(migrations = "../../migrations")]
async fn held_topics_stand_strongest_first_with_the_ones_held_against_last(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("reader", "reader@example.com").await;
    let token = rig.log_in("reader@example.com").await;
    rig.follow_topics(
        &token,
        &ak,
        &[
            ("tidetables", 0.15, 0.5),
            ("wellness", -0.65, -0.3),
            ("saltmaps", 0.6, 0.35),
            ("coastroad", 0.45, 0.7),
        ],
    )
    .await;

    let page = rig.held(&token, json!({})).await;
    assert_eq!(
        held_names(&page),
        ["saltmaps", "coastroad", "tidetables", "wellness"],
        "{page}"
    );
    assert_eq!(page["totalCount"], 4);
    let wellness = &page["edges"][3];
    assert_eq!(wellness["pDirected"], -0.65, "{wellness}");
    assert_eq!(wellness["pInterest"], -0.3);
    assert_eq!(wellness["pending"], false);
    assert_eq!(
        wellness["node"]["id"],
        common::hashtag_uuid("wellness").to_string()
    );

    let count = rig.held(&token, json!({ "first": 0 })).await;
    assert_eq!(count["totalCount"], 4, "the door's read: {count}");
    assert_eq!(count["edges"], json!([]));
}

/// The pair is the netted bundle, not its newest record: two follows of
/// one topic sum, and the sum is clipped the way the stance read clips it.
///
/// A held topic's pair is its records summed and clipped, never the newest record alone.
/// ´claim:topics:a-held-pair-is-the-netted-bundle´
#[sqlx::test(migrations = "../../migrations")]
async fn a_held_topics_pair_is_the_netted_bundle_not_the_newest_record(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("reader", "reader@example.com").await;
    let token = rig.log_in("reader@example.com").await;
    rig.follow_topics(&token, &ak, &[("rust", 0.3, 0.2), ("go", 0.8, 0.1)])
        .await;
    rig.follow_topics(&token, &ak, &[("rust", 0.3, 0.2), ("go", 0.8, 0.1)])
        .await;

    let page = rig.held(&token, json!({})).await;
    assert_eq!(held_names(&page), ["go", "rust"], "{page}");
    assert_eq!(page["edges"][0]["pDirected"], 1.0, "1.6 clips to 1: {page}");
    assert_eq!(page["edges"][0]["pInterest"], 0.2);
    assert_eq!(page["edges"][1]["pDirected"], 0.6);
    assert_eq!(page["edges"][1]["pInterest"], 0.4);
    let stance = rig.hashtag(Some(&token), "rust").await;
    assert_eq!(
        (
            stance["viewerStance"]["pDirected"].clone(),
            stance["viewerStance"]["pInterest"].clone()
        ),
        (
            page["edges"][1]["pDirected"].clone(),
            page["edges"][1]["pInterest"].clone()
        ),
        "the list reads the same fold the topic page's control reads"
    );
}

/// A walk-back that nets a topic to `(0, 0)` takes it off the list once it
/// lands; a bundle at zero on one axis only is still held.
///
/// A topic walked back to (0, 0) leaves the held list, while one at zero on a single axis stays.
/// ´claim:topics:a-walked-back-topic-leaves-the-held-list´
#[sqlx::test(migrations = "../../migrations")]
async fn a_topic_walked_back_to_zero_leaves_the_held_list(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("reader", "reader@example.com").await;
    let token = rig.log_in("reader@example.com").await;
    rig.follow_topics(&token, &ak, &[("rust", 0.4, 0.3), ("inert", 0.5, 0.0)])
        .await;
    assert_eq!(
        held_names(&rig.held(&token, json!({})).await),
        ["inert", "rust"]
    );

    let severed = rig
        .prepare_severance(&token, json!({ "topicName": "rust" }))
        .await;
    rig.land(&token, &ak, &severed["prepareSeverance"]["writes"])
        .await;

    let page = rig.held(&token, json!({})).await;
    assert_eq!(held_names(&page), ["inert"], "{page}");
    assert_eq!(page["totalCount"], 1);
    assert_eq!(page["edges"][0]["pInterest"], 0.0);
}

/// The L2 view counts the viewer's own follow in flight and marks it
/// pending; the L1 view counts only what has landed. A follow is in flight
/// from its approval: pre-signed alone it is in neither view.
///
/// A follow in flight is held, marked pending, in the L2 view and absent from the L1 view.
/// ´claim:topics:a-pending-follow-is-held-in-the-l2-view´
#[sqlx::test(migrations = "../../migrations")]
async fn a_follow_in_flight_is_held_and_pending_only_in_the_l2_view(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("reader", "reader@example.com").await;
    let token = rig.log_in("reader@example.com").await;
    rig.follow_topics(&token, &ak, &[("rust", 0.4, 0.3)]).await;
    let prepared = rig
        .prepare_stance(&token, json!({ "topicName": "fieldnotes" }), 0.3, 0.15)
        .await;
    let signed = rig
        .pre_sign(&token, &ak, &prepared["prepareStance"]["writes"])
        .await;

    let unapproved = rig.held(&token, json!({})).await;
    assert_eq!(held_names(&unapproved), ["rust"], "{unapproved}");
    assert_eq!(unapproved["totalCount"], 1);

    rig.approve(&token, &ak, &signed).await;
    let l2 = rig.held(&token, json!({})).await;
    assert_eq!(held_names(&l2), ["rust", "fieldnotes"], "{l2}");
    assert_eq!(l2["edges"][0]["pending"], false);
    assert_eq!(l2["edges"][1]["pending"], true);
    assert_eq!(l2["totalCount"], 2);

    let l1 = rig.held(&token, json!({ "ip": false })).await;
    assert_eq!(held_names(&l1), ["rust"], "{l1}");
    assert_eq!(l1["totalCount"], 1);
}

/// Pages walk the whole list forward and back without a skip or a repeat;
/// equal associations — two clipped to the same bound among them — fall
/// to the name, so the order is total and a cursor is a position.
///
/// Held-topic pages cover the list exactly once in either direction, ties broken by name.
/// ´claim:topics:held-pages-walk-the-list-exactly-once´
#[sqlx::test(migrations = "../../migrations")]
async fn held_topic_pages_walk_the_list_exactly_once_either_way(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("reader", "reader@example.com").await;
    let token = rig.log_in("reader@example.com").await;
    rig.follow_topics(
        &token,
        &ak,
        &[
            ("delta", 0.8, 0.1),
            ("alpha", 1.0, 0.1),
            ("echo", 0.2, 0.1),
            ("charlie", 0.2, 0.1),
            ("bravo", -0.5, 0.1),
        ],
    )
    .await;
    rig.follow_topics(&token, &ak, &[("delta", 0.8, 0.1)]).await;
    let whole = ["alpha", "delta", "charlie", "echo", "bravo"];
    assert_eq!(held_names(&rig.held(&token, json!({})).await), whole);

    let mut forward = Vec::new();
    let mut after = Value::Null;
    loop {
        let page = rig
            .held(&token, json!({ "first": 2, "after": after }))
            .await;
        forward.extend(held_names(&page));
        if page["pageInfo"]["hasNextPage"] != true {
            break;
        }
        after = page["pageInfo"]["endCursor"].clone();
    }
    assert_eq!(forward, whole);

    let mut backward: Vec<String> = Vec::new();
    let mut before = Value::Null;
    loop {
        let page = rig
            .held(&token, json!({ "last": 2, "before": before }))
            .await;
        let mut names = held_names(&page);
        names.append(&mut backward);
        backward = names;
        if page["pageInfo"]["hasPreviousPage"] != true {
            break;
        }
        before = page["pageInfo"]["startCursor"].clone();
    }
    assert_eq!(backward, whole);
}

/// The list is the viewer's own: anyone else — another member, or a
/// reader with no session — reads null, never the topics.
///
/// Another reader's held topics resolve to null, signed in or anonymous.
/// ´claim:topics:held-topics-are-the-viewers-own´
#[sqlx::test(migrations = "../../migrations")]
async fn another_readers_held_topics_are_null(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("reader", "reader@example.com").await;
    rig.seed_member("other", "other@example.com").await;
    let token = rig.log_in("reader@example.com").await;
    let other = rig.log_in("other@example.com").await;
    rig.follow_topics(&token, &ak, &[("rust", 0.4, 0.3)]).await;

    let query =
        r#"query { user(handle: "reader") { heldTopics { totalCount edges { cursor } } } }"#;
    for session in [Some(other.as_str()), None] {
        let data = rig.gql(session, query, json!({})).await;
        assert!(data["user"]["heldTopics"].is_null(), "{data}");
    }
    let own = rig.gql(Some(&token), query, json!({})).await;
    assert_eq!(own["user"]["heldTopics"]["totalCount"], 1, "{own}");
}

/// A cursor this list did not issue, and paging arguments past the
/// budget, refuse as BAD_INPUT.
///
/// A foreign cursor or a page past the budget refuses the held-topics read as bad input.
/// ´claim:topics:a-foreign-held-cursor-is-bad-input´
#[sqlx::test(migrations = "../../migrations")]
async fn a_foreign_cursor_or_an_oversized_page_is_bad_input(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("reader", "reader@example.com").await;
    let token = rig.log_in("reader@example.com").await;
    let foreign = B64.encode("hidden:0:00000000-0000-0000-0000-000000000000");

    for variables in [
        json!({ "after": foreign }),
        json!({ "last": 2, "before": "garbage" }),
        json!({ "first": 101 }),
        json!({ "first": 2, "last": 2 }),
    ] {
        let json = rig.held_raw(Some(&token), variables.clone()).await;
        assert_eq!(
            json["errors"][0]["extensions"]["code"], "BAD_INPUT",
            "for {variables}: {json}"
        );
    }
}

/// The proposals a prepare handed back, decoded as the device decodes
/// them before signing.
fn proposals(writes: &Value) -> Vec<common::l1::handshake::Proposal> {
    writes
        .as_array()
        .expect("writes array")
        .iter()
        .map(|w| {
            wire::decode_proposal(
                &B64.decode(w["canonicalProposal"].as_str().expect("proposal"))
                    .expect("b64"),
            )
            .expect("decodes")
        })
        .collect()
}

fn withdrawal(name: &str) -> Value {
    json!({ "name": name, "pDirected": 0.0, "pInterest": 0.0 })
}

impl Rig {
    /// One standalone tag, staged and pre-signed: in flight, its approval
    /// not yet given.
    async fn sealed_tag(
        &self,
        token: &str,
        key: &ActorKey,
        target: &str,
        tag: Value,
    ) -> Vec<Signed> {
        let prepared = self.prepare_tag(token, target, tag).await;
        assert_eq!(
            errors(&prepared, "prepareTag"),
            json!([]),
            "tag refused: {prepared}"
        );
        self.pre_sign(token, key, &prepared["prepareTag"]["writes"])
            .await
    }

    async fn staged_state(&self, id: &str) -> String {
        sqlx::query_scalar::<_, String>("SELECT state FROM staged_writes WHERE id = $1::uuid")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .expect("reads the state")
    }
}

/// A later Tag declares the author's earlier records of the same bundle
/// still in flight, beside nothing landed: under newest-wins any of them
/// landing after it would undo it.
///
/// (´claim:topics:a-later-tag-lands-after-the-earlier-ones´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_tag_withdrawal_declares_the_in_flight_tag_it_withdraws(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &key, "A post", json!([])).await;
    let tagged = rig.sealed_tag(&token, &key, &post, tag("saltmaps")).await;

    let withdrawn = rig.prepare_tag(&token, &post, withdrawal("saltmaps")).await;
    let staged = proposals(&withdrawn["prepareTag"]["writes"]);
    assert_eq!(staged.len(), 1, "{withdrawn}");
    assert_eq!(staged[0].deps, vec![tagged[0].pre.act_id()]);
}

/// The behaviour the declaration buys. A tag is in flight, its approval
/// held; its withdrawal is approved and a close runs: nothing orders the
/// withdrawal ahead of the tag. Once the tag is approved one close lands
/// both, the tag first, and the topic reads withdrawn — never the tag
/// standing again after the reader took it back.
///
/// A later Tag lands only after the earlier records of its bundle, so a withdrawn tag never stands again.
/// ´claim:topics:a-later-tag-lands-after-the-earlier-ones´
#[sqlx::test(migrations = "../../migrations")]
async fn a_tag_withdrawn_while_in_flight_never_stands_again(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &key, "A post", json!([])).await;
    let tagged = rig.sealed_tag(&token, &key, &post, tag("saltmaps")).await;
    let withdrawn = rig
        .sealed_tag(&token, &key, &post, withdrawal("saltmaps"))
        .await;
    rig.approve(&token, &key, &withdrawn).await;
    rig.close_and_ingest().await;
    assert_ne!(
        rig.staged_state(&withdrawn[0].id).await,
        "landed",
        "no close orders the withdrawal ahead of the tag it withdraws"
    );

    rig.approve(&token, &key, &tagged).await;
    rig.close_and_ingest().await;
    assert_eq!(rig.staged_state(&tagged[0].id).await, "landed");
    assert_eq!(rig.staged_state(&withdrawn[0].id).await, "landed");
    assert_eq!(rig.post_topics(Some(&token), &post, false).await, json!([]));
}

/// The same rule the other way: a re-tag over a withdrawal still in
/// flight lands after it, approved first or not, and the topic stands at
/// the re-tag.
///
/// (´claim:topics:a-later-tag-lands-after-the-earlier-ones´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_retag_over_an_in_flight_withdrawal_stands(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &key, "A post", json!([])).await;
    rig.land_tag(&token, &key, &post, tag("saltmaps")).await;
    let withdrawn = rig
        .sealed_tag(&token, &key, &post, withdrawal("saltmaps"))
        .await;
    let retagged = rig
        .sealed_tag(
            &token,
            &key,
            &post,
            json!({ "name": "saltmaps", "pDirected": 0.6, "pInterest": 0.6 }),
        )
        .await;
    rig.approve(&token, &key, &retagged).await;
    rig.approve(&token, &key, &withdrawn).await;
    rig.close_and_ingest().await;

    let topics = rig.post_topics(Some(&token), &post, false).await;
    assert_eq!(topics.as_array().expect("topics").len(), 1, "{topics}");
    assert_eq!(topics[0]["relevance"], json!(0.6), "{topics}");
}

/// The two facts a tag's card reads beside its first rows, and the longest
/// list the contract serves, which holds every row these tests make.
const TAG_FACTS: &str = r#"query($n: String!, $p: Boolean!) {
  hashtag(name: $n) {
    taggedContent(limit: 100, includePending: $p) {
      node {
        id
        ... on Post { removal { at } }
        ... on Comment { removal { at } }
        ... on User { handle }
      }
    }
    taggedContentCount(includePending: $p)
    newestUnremovedContent(includePending: $p) { pending node { id } }
  }
}"#;

/// Whether a row `taggedContent` served is a removed thing, as the thing
/// says it itself: a post's or a comment's mark, a deleted account's handle.
fn is_removed(node: &Value) -> bool {
    !node["removal"].is_null()
        || node["handle"]
            .as_str()
            .is_some_and(|handle| handle.starts_with("redacted-user-"))
}

/// Moves a seeded record past every landed epoch, so its claim is the
/// newest.
async fn make_newest(pool: &PgPool, record: &str) {
    for statement in [
        "UPDATE mirror_records SET epoch = 1000 WHERE record_id = $1",
        "UPDATE mirror_record_legs SET epoch = 1000 WHERE record_id = $1",
    ] {
        sqlx::query(statement)
            .bind(record)
            .execute(pool)
            .await
            .expect("moves the record");
    }
}

impl Rig {
    /// `(taggedContentCount, newestUnremovedContent's node id)` for one
    /// viewer and one `includePending`. Every read is held against the list
    /// it stands beside: the count is the list's length, and the newest
    /// unremoved thing is the list's first row that is not removed.
    async fn tag_facts(
        &self,
        token: Option<&str>,
        name: &str,
        include_pending: bool,
    ) -> (i64, Option<String>) {
        let data = self
            .gql(token, TAG_FACTS, json!({ "n": name, "p": include_pending }))
            .await;
        let hashtag = &data["hashtag"];
        let rows = hashtag["taggedContent"].as_array().expect("rows");
        let first_unremoved = rows
            .iter()
            .map(|row| &row["node"])
            .find(|node| !is_removed(node))
            .map(|node| node["id"].as_str().expect("id").to_string());
        let facts = (
            hashtag["taggedContentCount"].as_i64().expect("count"),
            hashtag["newestUnremovedContent"]["node"]["id"]
                .as_str()
                .map(str::to_string),
        );
        assert_eq!(
            facts,
            (rows.len() as i64, first_unremoved),
            "the count and the newest unremoved thing disagree with the list: {hashtag}"
        );
        facts
    }

    /// Removes a post or a comment its author owns, every revision with it.
    async fn remove(&self, token: &str, kind: &str, id: &str) {
        let data = self
            .gql(
                Some(token),
                &format!("query($id: UUID!) {{ {kind}(id: $id) {{ genesisRecordId }} }}"),
                json!({ "id": id }),
            )
            .await;
        let removed = self
            .gql(
                Some(token),
                r#"mutation($input: RemoveContentInput!) {
                     removeContent(input: $input) { userErrors { code message field } }
                   }"#,
                json!({ "input": {
                    "record": data[kind]["genesisRecordId"],
                    "includeRevisions": true,
                }}),
            )
            .await;
        assert_eq!(
            removed["removeContent"]["userErrors"],
            json!([]),
            "removal refused: {removed}"
        );
    }
}

/// Five things carry the tag and the newest three were removed. The count
/// still says five, "removed things included, their content redacted but
/// the things still there" (FeedTagShapes.md:19), and the newest that was
/// not removed is the fourth, which a card reading three rows never meets
/// (FeedTagShapes.md:21).
///
/// A topic's count is exactly the number of rows its tagged-content list would serve without a limit, for the same viewer and view.
/// ´claim:topics:the-tag-count-is-the-unlimited-lists-length´
#[sqlx::test(migrations = "../../migrations")]
async fn a_tags_facts_step_past_the_three_newest_removed(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let tags = || json!([tag("rust")]);

    let oldest = rig.landed_post(&token, &key, "oldest", tags()).await;
    let fourth = rig.landed_comment(&token, &key, &oldest, tags()).await;
    let third = rig.landed_post(&token, &key, "third", tags()).await;
    let second = rig.landed_comment(&token, &key, &oldest, tags()).await;
    let newest = rig.landed_post(&token, &key, "newest", tags()).await;
    assert_eq!(
        rig.tag_facts(None, "rust", true).await,
        (5, Some(newest.clone())),
        "nothing removed yet"
    );

    rig.remove(&token, "post", &newest).await;
    rig.remove(&token, "comment", &second).await;
    rig.remove(&token, "post", &third).await;

    for viewer in [Some(token.as_str()), None] {
        for include_pending in [true, false] {
            assert_eq!(
                rig.tag_facts(viewer, "rust", include_pending).await,
                (5, Some(fourth.clone())),
                "pending {include_pending}"
            );
        }
    }
}

/// Everything carrying the tag was removed: the count stays, it is the
/// card's `{n} removed things aren't shown.` (FeedTagShapes.md:29), and
/// there is no thing to name.
///
/// The newest unremoved thing carrying a topic is the first row of the list that was not removed, and nothing when every one was.
/// ´claim:topics:the-newest-unremoved-thing-is-the-lists-first-one´
#[sqlx::test(migrations = "../../migrations")]
async fn a_tag_whose_every_thing_was_removed_names_none(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let tags = || json!([tag("rust")]);
    let post = rig.landed_post(&token, &key, "a post", tags()).await;
    let comment = rig.landed_comment(&token, &key, &post, tags()).await;

    rig.remove(&token, "comment", &comment).await;
    rig.remove(&token, "post", &post).await;

    assert_eq!(rig.tag_facts(Some(&token), "rust", true).await, (2, None));
    assert_eq!(rig.tag_facts(None, "rust", false).await, (2, None));
}

/// Nothing carries the tag: zero and nothing, for a name no record ever
/// used and for one whose only claim was withdrawn.
///
/// (´claim:topics:the-tag-count-is-the-unlimited-lists-length´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_tag_nothing_carries_counts_zero(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig
        .landed_post(&token, &key, "a post", json!([tag("rust")]))
        .await;
    rig.land_tag(&token, &key, &post, withdrawal("rust")).await;

    assert_eq!(rig.tag_facts(None, "never-used", true).await, (0, None));
    assert_eq!(rig.tag_facts(Some(&token), "rust", true).await, (0, None));
}

/// A claim still in flight counts for its own author asking for pending
/// ones, and for nobody else; both fields default to asking, as the list
/// does.
///
/// (´claim:topics:the-tag-count-is-the-unlimited-lists-length´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_tags_facts_take_the_lists_pending_view(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    rig.seed_member("other", "other@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let other = rig.log_in("other@example.com").await;
    let landed = rig
        .landed_post(&token, &key, "landed claim", json!([tag("rust")]))
        .await;
    let in_flight = rig
        .landed_post(&token, &key, "claim in flight", json!([]))
        .await;
    rig.sealed_tag(&token, &key, &in_flight, tag("rust")).await;

    assert_eq!(
        rig.tag_facts(Some(&token), "rust", true).await,
        (2, Some(in_flight)),
        "its author's own pending view"
    );
    for (viewer, include_pending) in [
        (Some(token.as_str()), false),
        (Some(other.as_str()), true),
        (Some(other.as_str()), false),
        (None, true),
        (None, false),
    ] {
        assert_eq!(
            rig.tag_facts(viewer, "rust", include_pending).await,
            (1, Some(landed.clone())),
            "pending {include_pending}"
        );
    }

    let defaulted = rig
        .gql(
            Some(&token),
            r#"query { hashtag(name: "rust") {
                 taggedContentCount newestUnremovedContent { pending }
               } }"#,
            json!({}),
        )
        .await;
    assert_eq!(
        defaulted["hashtag"],
        json!({ "taggedContentCount": 2, "newestUnremovedContent": { "pending": true } }),
        "includePending defaults to true, as on the list"
    );
}

/// The mirror reaches further than the display store: a claim on a node
/// CoGra carries no row for is dropped by the list, so it is not counted,
/// and the newest thing is the one behind it.
///
/// (´claim:topics:the-tag-count-is-the-unlimited-lists-length´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_claim_with_no_display_row_is_not_counted(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig
        .landed_post(&token, &key, "a post", json!([tag("rust")]))
        .await;
    let (address, _) = fold_key(&rig.pool, author, &post).await;
    let record = format!("act:{address}:9000:tag");
    let rowless = format!("mint:act:{address}:8999:publish");
    seed_tag(&rig.pool, &record, &address, &rowless, "rust", (0.1, 1.0)).await;
    make_newest(&rig.pool, &record).await;

    assert_eq!(rig.tag_facts(None, "rust", true).await, (1, Some(post)));
}

/// A record made elsewhere can put a tag on its author's own profile, and
/// the list serves it. A deleted account's profile is a removed thing like
/// any other: counted, never named.
///
/// (´claim:topics:the-newest-unremoved-thing-is-the-lists-first-one´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_deleted_accounts_tagged_profile_is_counted_and_never_named(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig
        .landed_post(&token, &key, "a post", json!([tag("rust")]))
        .await;
    let (address, _) = fold_key(&rig.pool, author, &post).await;
    let record = format!("act:{address}:9000:tag");
    let profile = format!("prof:{address}");
    seed_tag(&rig.pool, &record, &address, &profile, "rust", (0.1, 1.0)).await;
    make_newest(&rig.pool, &record).await;
    assert_eq!(
        rig.tag_facts(None, "rust", true).await,
        (2, Some(author.to_string()))
    );

    sqlx::query("UPDATE actors SET handle = $2 WHERE id = $1")
        .bind(author)
        .bind(postgres_store::deletion::redacted_handle(author))
        .execute(&rig.pool)
        .await
        .expect("marks the account deleted");
    assert_eq!(rig.tag_facts(None, "rust", true).await, (2, Some(post)));
}
