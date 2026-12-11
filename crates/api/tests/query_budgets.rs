//! The per-query demand budgets (roadmap.md slice 1.1): depth and
//! complexity limits in both postures, the introspection posture, and
//! the connection page-size budget. Requires a live Postgres
//! (`make up`) — the schema context wants a pool, though rejected
//! queries never reach it.

use std::sync::Arc;

use sqlx::PgPool;

use api::schema::types::{
    DEFAULT_PAGE_SIZE, FOLD_LIST_BOUND, MAX_PAGE_SIZE, connection_cost, offset_connection,
};
use api::schema::{
    ApiSchema, COMPLEXITY_CEILING, QueryBudgets, REACH_READ_COST, REACH_READS_PER_REQUEST,
    build_with, reach_read_cost,
};

mod rig;

fn schema(pool: PgPool, budgets: QueryBudgets) -> ApiSchema {
    let (ctx, _auth) = rig::api_context(
        pool,
        Arc::new(api::mailer::DevMailer::new(None)),
        api::ratelimit::RateLimitConfig::unlimited(),
    );
    build_with(ctx, budgets)
}

/// Executes a query with the context the HTTP handler injects per
/// request. A query that fails validation never reads that context, which
/// is what lets the budget tests run against an anonymous viewer.
async fn execute(schema: &ApiSchema, query: &str) -> async_graphql::Response {
    let request = async_graphql::Request::new(query).data(Option::<api::auth::Viewer>::None);
    schema.execute(request).await
}

fn first_error(response: &async_graphql::Response) -> String {
    response
        .errors
        .first()
        .map(|e| e.message.clone())
        .unwrap_or_default()
}

/// A viewer-rooted chain nested `levels` deep: each level is one
/// `invitedBy` hop through the Actor union.
fn nested_query(levels: usize) -> String {
    let mut inner = "handle".to_string();
    for _ in 0..levels {
        inner = format!("invitedBy {{ ... on User {{ {inner} }} }}");
    }
    format!("{{ me {{ {inner} }} }}")
}

/// Fifteen `invitedBy` hops under `me` come to 17 field levels, past the
/// budget.
///
/// The depth budget cuts at its stated level, rejecting a query past it during validation.
/// ´claim:budgets:the-depth-budget-cuts-where-it-says´
#[sqlx::test(migrations = "../../migrations")]
async fn a_query_past_the_depth_budget_is_rejected(pool: PgPool) {
    let schema = schema(pool, QueryBudgets::release());
    let response = execute(&schema, &nested_query(15)).await;
    assert_eq!(first_error(&response), "Query is nested too deep.");
}

/// Ten hops come to depth 12, inside the budget. The anonymous viewer
/// resolves `me` to null; the point is that validation let the query
/// through at all.
///
/// (´claim:budgets:the-depth-budget-cuts-where-it-says´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_query_within_the_depth_budget_passes_validation(pool: PgPool) {
    let schema = schema(pool, QueryBudgets::release());
    let response = execute(&schema, &nested_query(10)).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// 100 posts × 100 comments × 100 replies is over a million fields —
/// the multiplicative blowup the complexity budget exists to refuse.
/// Two connection levels no longer reach it: the clients themselves
/// page three deep, so the ceiling that admits them sits above any
/// two-level product.
///
/// The complexity budget refuses the multiplicative blowup of nested full pages while sitting above any product the clients' own paging reaches.
/// ´claim:budgets:the-complexity-budget-refuses-the-blowup´
#[sqlx::test(migrations = "../../migrations")]
async fn nested_full_page_connections_exceed_the_complexity_budget(pool: PgPool) {
    let schema = schema(pool, QueryBudgets::release());
    let query = "{ posts(first: 100) { edges { node {
        comments(first: 100) { edges { node {
            replies(first: 100) { edges { node { id } } }
        } } }
    } } } }";
    let response = execute(&schema, query).await;
    assert_eq!(first_error(&response), "Query is too complex.");
}

/// (´claim:budgets:the-complexity-budget-refuses-the-blowup´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_modest_connection_query_fits_the_budget(pool: PgPool) {
    let schema = schema(pool, QueryBudgets::release());
    let query = "{ me { inviteLinks(first: 20) { edges { node { id singleUse } } } } }";
    let response = execute(&schema, query).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// An author-owned fold list takes no page argument, so nothing in the
/// query says what it costs — `FOLD_LIST_BOUND` does. Pinning the exact
/// flip point is what keeps that bound from drifting silently: one
/// `relevance` per row prices the whole read at `1 + (50 + 1)` — the
/// `post` field, then the fold field plus its bound many one-cost rows.
///
/// A field taking no page argument charges the bound it declares, and pinning the flip point exactly is what keeps that bound from drifting silently.
/// ´claim:budgets:an-unpaged-field-charges-its-declared-bound´
#[sqlx::test(migrations = "../../migrations")]
async fn a_fold_list_charges_its_stated_bound(pool: PgPool) {
    let query = "{ post(id: \"00000000-0000-0000-0000-000000000000\") { topics { relevance } } }";
    let cost = 1 + (FOLD_LIST_BOUND as usize + 1);
    let budgets = |complexity| QueryBudgets {
        depth: 15,
        complexity,
        introspection_enabled: false,
    };
    let under = schema(pool.clone(), budgets(cost - 1));
    assert_eq!(
        first_error(&execute(&under, query).await),
        "Query is too complex."
    );
    let exact = schema(pool, budgets(cost));
    let response = execute(&exact, query).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// With no `first`/`last` the field prices at the default page size,
/// 20 × child. A budget sized just under that rejects the bare read,
/// which is what proves omission is not free.
///
/// (´claim:budgets:a-connection-prices-the-requested-or-default-page´)
#[sqlx::test(migrations = "../../migrations")]
async fn an_unpriced_connection_charges_the_default_page(pool: PgPool) {
    let schema = schema(
        pool,
        QueryBudgets {
            depth: 15,
            complexity: 15,
            introspection_enabled: false,
        },
    );
    let response = execute(&schema, "{ me { inviteLinks { edges { node { id } } } } }").await;
    assert_eq!(first_error(&response), "Query is too complex.");
}

/// `search` is public and keystroke-driven with no read budget of its
/// own, so the query budget is its bound: it prices as a connection — the
/// requested page times the per-edge selection, a union member's fields
/// included — and its `totalCount` rides free. The flip point pins both:
/// `edges { node { ... on Post { id } } }` is three per edge.
///
/// (´claim:budgets:a-connection-prices-the-requested-or-default-page´)
#[sqlx::test(migrations = "../../migrations")]
async fn search_prices_as_a_connection(pool: PgPool) {
    let query = "{ search(query: \"\", first: 100) {
        totalCount edges { node { ... on Post { id } } }
    } }";
    let cost = connection_cost(Some(100), None, 3);
    let budgets = |complexity| QueryBudgets {
        depth: 15,
        complexity,
        introspection_enabled: false,
    };
    let under = schema(pool.clone(), budgets(cost - 1));
    assert_eq!(
        first_error(&execute(&under, query).await),
        "Query is too complex."
    );
    let exact = schema(pool, budgets(cost));
    let response = execute(&exact, query).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// The seen-list prices as a connection too: the requested page times the
/// per-edge selection — `edges { firstSeenAt node { ... on Post { id } } }`
/// is four per edge — plus one for `me`, with `totalCount` riding free.
///
/// (´claim:budgets:a-connection-prices-the-requested-or-default-page´)
#[sqlx::test(migrations = "../../migrations")]
async fn view_history_prices_as_a_connection(pool: PgPool) {
    let query = "{ me { viewHistory(first: 100) {
        totalCount edges { firstSeenAt node { ... on Post { id } } }
    } } }";
    let cost = 1 + connection_cost(Some(100), None, 4);
    let budgets = |complexity| QueryBudgets {
        depth: 15,
        complexity,
        introspection_enabled: false,
    };
    let under = schema(pool.clone(), budgets(cost - 1));
    assert_eq!(
        first_error(&execute(&under, query).await),
        "Query is too complex."
    );
    let exact = schema(pool, budgets(cost));
    let response = execute(&exact, query).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// The Saved list prices as a connection: the requested page times the
/// per-edge selection — `edges { bookmarkedAt node { ... on Post { id
/// viewerBookmarkedAt } } }` is five per edge, the batched
/// `viewerBookmarkedAt` costing one like any scalar — plus one for `me`,
/// with `totalCount` riding free.
///
/// (´claim:budgets:a-connection-prices-the-requested-or-default-page´)
#[sqlx::test(migrations = "../../migrations")]
async fn bookmarks_price_as_a_connection(pool: PgPool) {
    let query = "{ me { bookmarks(first: 100) {
        totalCount edges { bookmarkedAt node { ... on Post { id viewerBookmarkedAt } } }
    } } }";
    let cost = 1 + connection_cost(Some(100), None, 5);
    let budgets = |complexity| QueryBudgets {
        depth: 15,
        complexity,
        introspection_enabled: false,
    };
    let under = schema(pool.clone(), budgets(cost - 1));
    assert_eq!(
        first_error(&execute(&under, query).await),
        "Query is too complex."
    );
    let exact = schema(pool, budgets(cost));
    let response = execute(&exact, query).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// The hidden-actors list prices as a connection: the requested page times
/// `edges { hiddenAt node { id } }` — four per edge — plus one for `me`,
/// with `totalCount` riding free.
///
/// (´claim:budgets:a-connection-prices-the-requested-or-default-page´)
#[sqlx::test(migrations = "../../migrations")]
async fn hidden_actors_price_as_a_connection(pool: PgPool) {
    let query = "{ me { hiddenActors(first: 100) {
        totalCount edges { hiddenAt node { id } }
    } } }";
    let cost = 1 + connection_cost(Some(100), None, 4);
    let budgets = |complexity| QueryBudgets {
        depth: 15,
        complexity,
        introspection_enabled: false,
    };
    let under = schema(pool.clone(), budgets(cost - 1));
    assert_eq!(
        first_error(&execute(&under, query).await),
        "Query is too complex."
    );
    let exact = schema(pool, budgets(cost));
    let response = execute(&exact, query).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// `totalCount` is one aggregate per connection, not one per edge, but
/// async-graphql hands a connection field a single `child_complexity` —
/// a flat sum over the whole selection set, drawing no line between the
/// connection's own fields and its edges. `connection_cost` multiplies
/// that sum by the page size, so a `totalCount` carrying any weight at
/// all would be charged once per row it does not read. Pinning both
/// queries to the same flip point is what keeps that weight at zero: the
/// `post` field, then the connection at its requested page times
/// `edges { node { id } }` — three, and three only.
///
/// (´claim:budgets:a-connection-prices-the-requested-or-default-page´)
#[sqlx::test(migrations = "../../migrations")]
async fn total_count_is_not_charged_per_edge(pool: PgPool) {
    const NIL_ID: &str = "00000000-0000-0000-0000-000000000000";
    let page = "edges { node { id } }";
    let edges_only =
        format!("{{ post(id: \"{NIL_ID}\") {{ comments(first: 100) {{ {page} }} }} }}");
    let with_count =
        format!("{{ post(id: \"{NIL_ID}\") {{ comments(first: 100) {{ totalCount {page} }} }} }}");

    let cost = 1 + connection_cost(Some(100), None, 3);
    let budgets = |complexity| QueryBudgets {
        depth: 15,
        complexity,
        introspection_enabled: false,
    };

    let exact = schema(pool.clone(), budgets(cost));
    for query in [&edges_only, &with_count] {
        let response = execute(&exact, query).await;
        assert!(
            response.errors.is_empty(),
            "asking for the count must not raise the price: {:?}",
            response.errors
        );
    }

    let under = schema(pool, budgets(cost - 1));
    assert_eq!(
        first_error(&execute(&under, &edges_only).await),
        "Query is too complex.",
        "the pinned cost has to be the real flip point"
    );
}

/// The canonical introspection query GraphiQL and codegen tools issue —
/// ~13 levels deep through the TypeRef ofType recursion.
const INTROSPECTION_QUERY: &str = r#"
query IntrospectionQuery {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types { ...FullType }
    directives { name description locations args { ...InputValue } }
  }
}
fragment FullType on __Type {
  kind name description
  fields(includeDeprecated: true) {
    name description
    args { ...InputValue }
    type { ...TypeRef }
    isDeprecated deprecationReason
  }
  inputFields { ...InputValue }
  interfaces { ...TypeRef }
  enumValues(includeDeprecated: true) { name description isDeprecated deprecationReason }
  possibleTypes { ...TypeRef }
}
fragment InputValue on __InputValue {
  name description
  type { ...TypeRef }
  defaultValue
}
fragment TypeRef on __Type {
  kind name
  ofType { kind name
    ofType { kind name
      ofType { kind name
        ofType { kind name
          ofType { kind name
            ofType { kind name
              ofType { kind name }
            }
          }
        }
      }
    }
  }
}
"#;

/// The regression guard for async-graphql's limits, which carve out
/// nothing for introspection: the dev budgets have to keep admitting the
/// playground's own schema fetch. Depth is what that costs — 13 `ofType`
/// levels — not complexity, which comes to 181.
///
/// The dev budgets keep admitting the playground's own schema fetch, which the library's limits carve out nothing for.
/// ´claim:budgets:the-dev-budgets-admit-introspection´
#[sqlx::test(migrations = "../../migrations")]
async fn the_dev_budgets_admit_the_standard_introspection_query(pool: PgPool) {
    let schema = schema(pool, QueryBudgets::dev());
    let response = execute(&schema, INTROSPECTION_QUERY).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// The release posture serves no introspection at all.
/// ´claim:budgets:the-release-posture-hides-the-schema´
#[sqlx::test(migrations = "../../migrations")]
async fn the_release_posture_serves_no_introspection(pool: PgPool) {
    let schema = schema(pool, QueryBudgets::release());
    let response = execute(&schema, "{ __schema { queryType { name } } }").await;
    let data = response.data.into_json().expect("json");
    assert!(
        data.get("__schema").map(|v| v.is_null()).unwrap_or(true),
        "no schema data may resolve: {data}"
    );
}

/// A page past the cap refuses rather than being silently clamped down to it.
/// ´claim:budgets:an-over-sized-page-refuses´
#[tokio::test]
async fn pages_over_the_cap_refuse_instead_of_clamping() {
    let items: Vec<String> = (0..3).map(|i| i.to_string()).collect();
    for (first, last) in [
        (Some(MAX_PAGE_SIZE + 1), None),
        (None, Some(MAX_PAGE_SIZE + 1)),
    ] {
        match offset_connection(items.clone(), None, None, first, last, |s| s).await {
            Err(over) => {
                assert!(over.message.contains("at most 100"), "{}", over.message)
            }
            Ok(_) => panic!("a page over the cap must refuse"),
        }
    }
}

/// A read that names no page size is served the declared default.
/// ´claim:budgets:an-unqualified-read-gets-the-default´
#[tokio::test]
async fn an_unqualified_read_gets_the_default_page() {
    let items: Vec<String> = (0..(DEFAULT_PAGE_SIZE as usize + 5))
        .map(|i| i.to_string())
        .collect();
    let connection = offset_connection(items, None, None, None, None, |s| s)
        .await
        .expect("connection");
    assert_eq!(connection.edges.len(), DEFAULT_PAGE_SIZE as usize);
    assert!(connection.has_next_page);
}

/// A `first` at the cap is served, and a bare `last` pages from the end
/// without picking up the default page size on the way.
///
/// (´claim:budgets:an-over-sized-page-refuses´)
#[tokio::test]
async fn explicit_pages_at_the_cap_still_work() {
    let items: Vec<String> = (0..5).map(|i| i.to_string()).collect();
    let connection = offset_connection(items.clone(), None, None, Some(MAX_PAGE_SIZE), None, |s| s)
        .await
        .expect("first at the cap");
    assert_eq!(connection.edges.len(), 5);
    let connection = offset_connection(items, None, None, None, Some(2), |s| s)
        .await
        .expect("last only");
    assert_eq!(connection.edges.len(), 2);
    assert_eq!(connection.edges[0].node, "3");
}

/// `feed` hydrates a ranker's window and prices as a connection: the
/// requested page times `edges { node { ... on Post { id } } }`, three per
/// edge.
///
/// (´claim:budgets:a-connection-prices-the-requested-or-default-page´)
#[sqlx::test(migrations = "../../migrations")]
async fn feed_prices_as_a_connection(pool: PgPool) {
    let query = "{ feed(orderedIds: [], first: 100) {
        edges { node { ... on Post { id } } }
    } }";
    let cost = connection_cost(Some(100), None, 3);
    let budgets = |complexity| QueryBudgets {
        depth: 15,
        complexity,
        introspection_enabled: false,
    };
    let under = schema(pool.clone(), budgets(cost - 1));
    assert_eq!(
        first_error(&execute(&under, query).await),
        "Query is too complex."
    );
    let exact = schema(pool, budgets(cost));
    let response = execute(&exact, query).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// The ranker pages the slice at the house cap with every leg selected.
/// A record has at most two legs, so `legs` is a bounded list and the
/// whole page — nodes and records at 100 — fits the release budget.
///
/// The ranker's slice page at the cap, legs included, fits the release budget.
/// ´claim:budgets:the-slice-page-fits-the-release-budget´
#[sqlx::test(migrations = "../../migrations")]
async fn a_full_slice_page_with_legs_fits_the_release_budget(pool: PgPool) {
    let query = "{ feedSlice(viewer: \"00000000-0000-0000-0000-000000000000\") {
        asOfEpoch
        nodes(first: 100) { totalCount pageInfo { hasNextPage endCursor }
            edges { cursor node { graphId id kind genesis { landingEpoch position } } } }
        records(first: 100) { totalCount pageInfo { hasNextPage endCursor }
            edges { cursor node { id family authorId landingEpoch position
                legs { role sourceId targetId pDirected pInterest maturity censusUnknown } } } }
    } }";
    let response = execute(&schema(pool, QueryBudgets::release()), query).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// A full page of the person's chronicle at the cap fits the release
/// budget with the Everything view's whole row on every kind: a record's
/// row as the clients' `ProfileChronicle` reads it, and the settling post's
/// and comment's light rows beside it. A union row prices at the sum of
/// its kinds, so this is the dearest page a client can ask of it.
///
/// A full chronicle page at the cap, every kind's row selected, fits the release budget.
/// ´claim:budgets:a-full-chronicle-page-fits-the-release-budget´
#[sqlx::test(migrations = "../../migrations")]
async fn a_full_chronicle_page_fits_the_release_budget(pool: PgPool) {
    let query = "{ user(id: \"00000000-0000-0000-0000-000000000000\") {
        chronicle(first: 100) { pageInfo { hasNextPage endCursor }
            edges { cursor node {
                __typename
                ... on Record {
                    id family act targetId terminalId topic { name { value } }
                    landedAt pDirected pInterest severed
                    target { __typename
                        ... on User { id handle }
                        ... on Post { id title { value } content { value } removal { at by } }
                        ... on Comment { id content { value } removal { at by }
                            target { __typename ... on Post { id } } } }
                    terminal { __typename
                        ... on Comment { id content { value } target { __typename ... on Post { id } } }
                        ... on Post { id title { value } content { value } }
                        ... on User { id handle avatar { url } } }
                }
                ... on Post { id landing { state } title { value } content { value }
                    removal { at by } }
                ... on Comment { id landing { state } content { value } removal { at by }
                    target { __typename ... on Post { id } ... on Comment { id } } }
            } } }
    } }";
    let response = execute(&schema(pool, QueryBudgets::release()), query).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// The client's whole `feedRanking` selection (ranked-feed-api §12) fits
/// the release budget. Its lists are a ranking snapshot, not connections:
/// each field prices once however many rows come back, so the snapshot's
/// length is never a validation question.
///
/// The client's feedRanking selection fits the release budget.
/// ´claim:budgets:the-feed-ranking-selection-fits´
#[sqlx::test(migrations = "../../migrations")]
async fn the_feed_ranking_selection_fits_the_release_budget(pool: PgPool) {
    let query = "{ feedRanking(viewer: \"00000000-0000-0000-0000-000000000000\",
                              filter: { kinds: [POST], topic: null }) {
        asOfEpoch
        entries { targetId kind score mark newestIndex }
        settling { targetId kind mark rankedPosition newestPosition }
    } }";
    let response = execute(&schema(pool, QueryBudgets::release()), query).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// One reach read each, with the smallest selection its type allows, so
/// a request of several prices at little more than the reach reads
/// themselves.
const REACH_READS: [&str; 4] = [
    "feedSlice(viewer: \"00000000-0000-0000-0000-000000000000\") { asOfEpoch }",
    "feedRanking(viewer: \"00000000-0000-0000-0000-000000000000\") { asOfEpoch }",
    "feedTrace(viewer: \"00000000-0000-0000-0000-000000000000\",
               target: \"00000000-0000-0000-0000-000000000000\") { score }",
    "search(query: \"a\", order: RANKED,
            viewer: \"00000000-0000-0000-0000-000000000000\", first: 1) { totalCount }",
];

/// `count` aliases of one read in one request.
fn aliased(read: &str, count: usize) -> String {
    let fields: Vec<String> = (0..count).map(|i| format!("r{i}: {read}")).collect();
    format!("{{ {} }}", fields.join("\n"))
}

/// A reach read walks the viewer's whole reach or relays to the ranker
/// container, so aliases must not multiply it inside one request: one
/// past the cap is too complex under both postures, whichever reach
/// read it is and however the reads are mixed.
///
/// One request carries at most two reach reads, whatever the aliases or the mix.
/// ´claim:budgets:a-request-carries-at-most-two-reach-reads´
#[sqlx::test(migrations = "../../migrations")]
async fn reach_reads_past_the_cap_are_too_complex(pool: PgPool) {
    let over = REACH_READS_PER_REQUEST + 1;
    for budgets in [QueryBudgets::release(), QueryBudgets::dev()] {
        let schema = schema(pool.clone(), budgets);
        for read in REACH_READS {
            let response = execute(&schema, &aliased(read, over)).await;
            assert_eq!(first_error(&response), "Query is too complex.", "{read}");
        }
        let mixed = format!(
            "{{ a: {} b: {} c: {} }}",
            REACH_READS[0], REACH_READS[2], REACH_READS[3]
        );
        let response = execute(&schema, &mixed).await;
        assert_eq!(first_error(&response), "Query is too complex.", "mixed");
    }
}

/// A ranked order bound through a variable is priced like a literal
/// one: the price reads the request's variables, so the order cannot
/// hide behind them.
///
/// (´claim:budgets:a-request-carries-at-most-two-reach-reads´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_ranked_order_from_a_variable_is_priced(pool: PgPool) {
    let schema = schema(pool, QueryBudgets::release());
    let read = "search(query: \"a\", order: $order,
                       viewer: \"00000000-0000-0000-0000-000000000000\", first: 1) { totalCount }";
    let fields: Vec<String> = (0..=REACH_READS_PER_REQUEST)
        .map(|i| format!("r{i}: {read}"))
        .collect();
    let query = format!("query Q($order: ReadOrder) {{ {} }}", fields.join("\n"));
    let request = async_graphql::Request::new(query)
        .variables(async_graphql::Variables::from_json(
            serde_json::json!({ "order": "RANKED" }),
        ))
        .data(Option::<api::auth::Viewer>::None);
    let response = schema.execute(request).await;
    assert_eq!(first_error(&response), "Query is too complex.");
}

/// Up to the cap, reach reads still pass validation — the empty mirror
/// answers each with null before any ranker is asked — and a search
/// newest first is no reach read at all, so three of them pass.
///
/// (´claim:budgets:a-request-carries-at-most-two-reach-reads´)
#[sqlx::test(migrations = "../../migrations")]
async fn reach_reads_up_to_the_cap_and_newest_searches_pass(pool: PgPool) {
    let schema = schema(pool, QueryBudgets::release());
    for read in &REACH_READS[..3] {
        let response = execute(&schema, &aliased(read, REACH_READS_PER_REQUEST)).await;
        assert!(response.errors.is_empty(), "{read}: {:?}", response.errors);
    }
    let newest = "search(query: \"a\", order: NEWEST, first: 1) { totalCount }";
    let response = execute(&schema, &aliased(newest, REACH_READS_PER_REQUEST + 1)).await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
}

/// The reach price is a share of the ceiling: the cap's worth fits with
/// room for its selections, and one more does not fit at all.
///
/// (´claim:budgets:a-request-carries-at-most-two-reach-reads´)
#[test]
fn the_reach_price_admits_exactly_the_cap() {
    const { assert!(REACH_READ_COST * REACH_READS_PER_REQUEST < COMPLEXITY_CEILING) };
    const { assert!(REACH_READ_COST * (REACH_READS_PER_REQUEST + 1) > COMPLEXITY_CEILING) };
    assert_eq!(reach_read_cost(7), REACH_READ_COST + 7);
    assert_eq!(QueryBudgets::release().complexity, COMPLEXITY_CEILING);
    assert_eq!(QueryBudgets::dev().complexity, COMPLEXITY_CEILING);
}

/// Pricing follows the slice math: `first` wins when both are present,
/// an omitted page charges the default, and out-of-range arguments price
/// at the bounds — the resolver refuses those separately, so the cost
/// function never has to.
///
/// A connection prices at the page it was asked for, at the default when it named none, and at the bounds when the argument is out of range, the resolver refusing those separately.
/// ´claim:budgets:a-connection-prices-the-requested-or-default-page´
#[test]
fn connection_cost_prices_the_requested_or_default_page() {
    assert_eq!(connection_cost(Some(10), None, 3), 31);
    assert_eq!(connection_cost(None, Some(50), 1), 51);
    assert_eq!(connection_cost(Some(10), Some(50), 1), 11);
    assert_eq!(
        connection_cost(None, None, 2),
        DEFAULT_PAGE_SIZE as usize * 2 + 1
    );
    assert_eq!(connection_cost(Some(-5), None, 7), 1);
    assert_eq!(
        connection_cost(Some(MAX_PAGE_SIZE + 900), None, 1),
        MAX_PAGE_SIZE as usize + 1
    );
}
