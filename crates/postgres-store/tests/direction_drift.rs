//! The queries that stand in the crate more than once, checked against
//! each other.
//!
//! A paged read walks two ways, and each way is its own query text: sqlx's
//! macros take a string literal and nothing that expands to one, and a
//! direction flag inside one query sorts by `CASE`, which can cost the
//! index. The record filter is copied for the same reason, twice into the
//! page and once into each of its two counts. A clause edited in one copy
//! and not in the others makes a page and its way back, or a page and its
//! count, read different rows.
//!
//! What can be shared is the check. This test needs no database: it reads
//! the crate's own sources, subfolders included.

use std::fs;
use std::path::{Path, PathBuf};

/// Every read that holds one query text per direction, by name and sorted;
/// `records` is the mirror's and the slice's.
const PAIRED: [&str; 15] = [
    "bookmarks",
    "comments_by_author_landed",
    "comments_by_author_pending",
    "comments_landed",
    "comments_pending",
    "find_in",
    "find_scoped",
    "hidden_actors",
    "list",
    "list_posts_landed",
    "list_posts_pending",
    "list_releases",
    "records",
    "records",
    "view_history",
];

/// Where the record filter begins in every query that carries it.
const FILTER_START: &str = " FROM mirror_records r WHERE ";

/// Every Rust source under `dir`, subfolders included.
fn sources(dir: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    for entry in fs::read_dir(dir).expect("src is readable") {
        let path = entry.expect("entry").path();
        if path.is_dir() {
            found.extend(sources(&path));
        } else if path.extension().is_some_and(|e| e == "rs") {
            found.push(path);
        }
    }
    found.sort();
    found
}

/// One top-level `async fn` of the crate: its name, its text from the name
/// on, and its raw string literals, flattened.
struct Function {
    name: String,
    text: String,
    queries: Vec<String>,
}

/// The top-level `async fn`s of one source text. rustfmt puts such a
/// function's closing brace alone at the line's start and nothing else of
/// it there.
fn functions(source: &str) -> Vec<Function> {
    let mut found = Vec::new();
    let mut rest = source;
    while let Some(at) = rest.find("async fn ") {
        let line = rest[..at].rfind('\n').map_or(0, |n| n + 1);
        let top_level = !rest[line..].starts_with([' ', '/']);
        rest = &rest[at + "async fn ".len()..];
        if !top_level {
            continue;
        }
        let end = rest.find("\n}").expect("the function closes");
        let text = &rest[..end];
        let name = text
            .split(['(', '<'])
            .next()
            .expect("a name before the parameters");
        found.push(Function {
            name: name.to_string(),
            text: text.to_string(),
            queries: raw_strings(text),
        });
        rest = &rest[end..];
    }
    found
}

/// The `r#"..."#` literals of `text`, in order, flattened.
fn raw_strings(text: &str) -> Vec<String> {
    text.split("r#\"")
        .skip(1)
        .map(|after| flatten(after.split("\"#").next().expect("the literal closes")))
        .collect()
}

/// Collapses every whitespace run to one space and drops the space inside
/// a parenthesis, so the two texts' line breaks compare as the same text.
fn flatten(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .replace("( ", "(")
        .replace(" )", ")")
}

fn crate_functions() -> Vec<Function> {
    sources(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src"))
        .iter()
        .flat_map(|path| {
            let source =
                fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
            functions(&source)
        })
        .collect()
}

/// A backward text split from the re-sort some of them wrap around the
/// page to hand it back in the forward order: the page, and the order the
/// wrapper states.
fn without_re_sort(backward: &str) -> (&str, Option<&str>) {
    backward
        .strip_prefix("SELECT * FROM (")
        .and_then(|inner| inner.rsplit_once(") page ORDER BY "))
        .map_or((backward, None), |(page, order)| (page, Some(order)))
}

/// The number of the bound parameter `text` begins with, if it begins with
/// one, inside a row's parenthesis or not.
fn leading_parameter(text: &str) -> Option<&str> {
    let after = text.strip_prefix('(').unwrap_or(text).strip_prefix('$')?;
    let digits = after
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(after.len());
    Some(&after[..digits])
}

/// Whether the comparison whose right side is `right` places a row against
/// the page's cursor, which is what turns with the direction. Every other
/// strict comparison states the same rule both ways: one between two
/// columns, one with a constant, and the one with the walk's horizon,
/// which is the only bound a query requires to be present.
fn compares_with_cursor(query: &str, right: &str) -> bool {
    leading_parameter(right).is_some_and(|n| !query.contains(&format!("${n}::bigint IS NOT NULL")))
}

/// `query` read the other way: every comparison with the cursor and every
/// order a page is cut from turned around, all else left as it stands. An
/// order inside the query that picks one version of a row is not a page's
/// and carries no bound limit.
fn reversed(query: &str) -> String {
    let mut turned = String::new();
    let mut rest = query;
    while let Some(at) = rest.find(' ') {
        turned.push_str(&rest[..=at]);
        rest = &rest[at + 1..];
        for (sign, other) in [("< ", "> "), ("> ", "< ")] {
            if let Some(right) = rest.strip_prefix(sign)
                && compares_with_cursor(query, right)
            {
                turned.push_str(other);
                rest = right;
                break;
            }
        }
        if let Some(order) = rest.strip_prefix("ORDER BY ")
            && let Some((keys, _)) = order.split_once(" LIMIT $")
            && !keys.contains(['(', ')'])
            && !keys.contains(" LIMIT ")
        {
            turned.push_str("ORDER BY ");
            turned.push_str(&reversed_keys(keys));
            rest = &order[keys.len()..];
        }
    }
    turned.push_str(rest);
    turned
}

fn reversed_keys(keys: &str) -> String {
    keys.split(", ")
        .map(|key| match key.rsplit_once(' ') {
            Some((column, "ASC")) => format!("{column} DESC"),
            Some((column, "DESC")) => format!("{column} ASC"),
            _ => panic!("a page's sort key states no direction: {key}"),
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// The order a query's page is cut from, its columns without their alias,
/// as a wrapper around the page has to name them.
fn page_order(query: &str) -> String {
    let (_, order) = query.rsplit_once("ORDER BY ").expect("a page is ordered");
    let (keys, _) = order.split_once(" LIMIT $").expect("a page is limited");
    keys.split(", ")
        .map(|key| key.split_once('.').map_or(key, |(_, column)| column))
        .collect::<Vec<_>>()
        .join(", ")
}

/// The first place two texts part, with some of each, for a failure that
/// points at the clause.
fn parting(a: &str, b: &str) -> String {
    let (a, b): (Vec<&str>, Vec<&str>) = (a.split(' ').collect(), b.split(' ').collect());
    let at = a
        .iter()
        .zip(&b)
        .position(|(x, y)| x != y)
        .unwrap_or(a.len().min(b.len()));
    let near = |words: &[&str]| words[at.saturating_sub(6)..(at + 10).min(words.len())].join(" ");
    format!("`{}` against `{}`", near(&a), near(&b))
}

/// Every read that walks both ways states the same query both ways: the
/// backward text, turned around, is the forward text, and a wrapper that
/// re-sorts the backward page names the forward order. The list of such
/// reads is held too, so a new one is compared from its first commit.
///
/// A paged read's backward query is its forward query with only the direction turned.
/// ´claim:pages:both-directions-state-one-query´
#[test]
fn paired_page_queries_differ_only_in_direction() {
    let mut paired: Vec<Function> = crate_functions()
        .into_iter()
        .filter(|f| f.text.contains("if backward {") && f.queries.len() > 1)
        .collect();
    paired.sort_by(|a, b| a.name.cmp(&b.name));
    let names: Vec<&str> = paired.iter().map(|f| f.name.as_str()).collect();
    assert_eq!(names, PAIRED, "the reads with a query per direction");

    for Function { name, queries, .. } in &paired {
        let [backward, forward] = queries.as_slice() else {
            panic!(
                "{name}: {} query texts, not one per direction",
                queries.len()
            );
        };
        let (page, re_sort) = without_re_sort(backward);
        let turned = reversed(page);
        assert!(
            turned == *forward,
            "{name}: the backward query turned around is not the forward one: {}",
            parting(&turned, forward)
        );
        if let Some(order) = re_sort {
            assert_eq!(order, page_order(forward), "{name}: the re-sorted page");
        }
    }
}

/// The filter of one of the record reads: its condition without the
/// page's cursor, order and limit, its parameters renumbered in the order
/// they first appear, since each query binds its own.
fn record_filter(query: &str) -> String {
    let (page, _) = without_re_sort(query);
    let (_, condition) = page
        .split_once(FILTER_START)
        .expect("a record read filters the mirror's records");
    let filter = match condition.rsplit_once(" ORDER BY ") {
        Some((whole, _)) => {
            whole
                .rsplit_once(" AND ($")
                .expect("the cursor is the page's last condition")
                .0
        }
        None => condition,
    };
    let mut seen: Vec<&str> = Vec::new();
    let mut parts = filter.split('$');
    let mut renumbered = parts.next().unwrap_or_default().to_string();
    for part in parts {
        let digits = part
            .find(|c: char| !c.is_ascii_digit())
            .unwrap_or(part.len());
        let number = &part[..digits];
        let place = seen.iter().position(|n| *n == number).unwrap_or_else(|| {
            seen.push(number);
            seen.len() - 1
        });
        renumbered.push_str(&format!("${}{}", place + 1, &part[digits..]));
    }
    renumbered
}

/// The record filter stands four times, in the page's two directions, the
/// record count and the bundle count, and reads the same rows in each.
///
/// The records page and both its counts filter the mirror by one condition.
/// ´claim:mirror:the-record-filter-is-written-one-way´
#[test]
fn the_record_filter_never_drifts_between_the_page_and_its_counts() {
    let filters: Vec<(String, String)> = crate_functions()
        .iter()
        .filter(|f| f.text.contains("filter: &RecordFilter"))
        .flat_map(|f| {
            f.queries
                .iter()
                .map(move |q| (f.name.clone(), record_filter(q)))
        })
        .collect();
    let mut names: Vec<&str> = filters.iter().map(|(name, _)| name.as_str()).collect();
    names.sort_unstable();
    assert_eq!(
        names,
        ["count_bundles", "count_records", "records", "records"],
        "the reads that carry the record filter"
    );
    let (first, filter) = &filters[0];
    for (name, other) in &filters[1..] {
        assert!(
            other == filter,
            "{name} filters otherwise than {first}: {}",
            parting(other, filter)
        );
    }
}
