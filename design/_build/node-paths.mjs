// The data-node join (design ⇄ impl seam 002): the implementation side's
// conformance harness diffs the BUILT boards element by element, and needs
// every element it names to carry a stable identity. The identity is split
// where the markup is written, and joined here, after render:
//
// - A MASTER names its own parts with LOCAL segments — `data-node="face"` on
//   the stance control's face — and names nothing unless its placer named it:
//   every annotated master takes a `node` prop, and its parts' segments only
//   render when that prop is set. So a master placed without a name stays
//   silent, and its parts can never attach to the wrong ancestor.
// - The PLACER names what it places: `<PostCard node="card" />`.
// - The SCREEN supplies the prefix: a registered screen exports `NODE`
//   (`export const NODE = "feed";`), and only a registered screen keeps its
//   annotations — every other board renders with them stripped, so a name
//   reaches a built board only once it is registered in `nodes.json`.
//
// The join walks the rendered markup and rewrites each segment to its full
// path: the prefix, then the segment of every annotated ancestor, outermost
// first — `feed` + `card` + `actionRow` + `score` = `feed.card.actionRow.score`.
// A repeated instance carries `data-node-key` (a stable content key, never DOM
// order where content has one), and every node inside it carries the same key,
// so each node's two attributes are its whole identity: nested keyed
// instances join their keys outermost first with `/` (`ada/photography`).
// Two nodes with one (path, key) on one board fail the build.
//
// A COUNT OF PATHS counts distinct node names, never key-expanded instances
// (seam 086): a board's count is the number of paths in its registry entry, a
// keyed node rendered under three keys counting once, and a registry total is
// the sum of its boards' counts.
//
// A CHIP-DRAWN STATE DUPLICATE carries the SAME path, with its chip's value as
// its key (jakob 2026-10-06, seam 069). Where a board's tweak chip draws an
// element once per value — one copy shown at a time, `HistoryNone`'s `cause`
// chip drawing the field, the trigger and the empty state once for `search`
// and once for `kinds` — the copies are one element in two states, so they
// take one path and the differ tells them apart by key: `history.searchField`
// under `search` and under `kinds`. The screen marks each copy where it draws
// it, on the element that holds that value's copy and nothing else:
// `data-node-chip="cause" data-node-key="search"`, with no `data-node` — a copy
// adds no segment. The value must be one of the chip's options (the screen's
// PROPS), every node inside the copy carries it as a key like any keyed
// instance's, and the copy's outermost nodes record the chip rule as their key
// rule. The marker itself never reaches the built board.
//
// A CHIP COPY OF A KEYED INSTANCE carries the same path with the INSTANCE'S
// OWN key (jakob 2026-10-07, ruling 39). Where the element a chip draws once
// per value is itself a keyed instance — `Invites`' `revoke` chip drawing the
// first live link's card at rest and again in flight — the copies are that one
// instance in two states, so each copy's keyed node takes its own key and not
// the chip's value: `invites.link` under the link's id in both copies, one
// shown at a time. The marker is the same and so is everything else; only
// this case changes, three ways. The keyed node sits DIRECTLY in the copy (a
// node between them keeps the chip's value as above), records its own key
// rule, and its (path, key) may repeat once per value of that one chip and
// nowhere else — a second copy under the same value, or a repeat outside the
// chip's copies, still fails. The registry lists such a key once.
//
// Because a path follows the annotated ancestry, two rules keep paths stable
// once registered. A wrapper that holds named nodes is named when they are, or
// never: naming it later renames every node inside it, which render-screens'
// append-only guard refuses. And no node wraps named content in only some
// states — a veil drawn around a gallery would move the gallery's paths with
// the state; an element like that is named as a leaf beside what it covers.
//
// The markup is React's static render, which is regular enough to walk with a
// tokenizer: every non-void element is closed, attribute values are quoted and
// escaped (no raw `<`, `>` or `"` inside one), and no comments are emitted. The
// walk is strict anyway — a close tag that does not match its open tag, or a
// board that ends with elements open, throws with the board's name, so markup
// the walk cannot read fails loudly instead of yielding wrong paths.

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const SEGMENT = /^[a-z][a-zA-Z0-9]*$/;
const KEY = /^[a-z0-9][a-z0-9_-]*$/;
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)\s*(\/?)>/g;
const ATTR = /\s+([^\s"'>/=]+)(?:="([^"]*)")?/g;
const STRIP = / data-node(?:-key|-chip)?="[^"]*"/g;

// How each keyed instance's key is derived — the rule the implementation side
// computes the same key from. Keyed by the instance's own segment; a keyed
// node whose segment has no rule here fails the build, so no key ships
// without its rule written down.
export const KEY_RULES = {
  account: "the hidden person's id, the lowercase UUID the wire carries (the hidden-accounts sheet)",
  act: "the act's position in the chronicle, newest first, counted from 1 (the profile's chronicle)",
  actRow: "the row's position in the acts card, counted from 1 (ActsCard)",
  application: "the application's id, the lowercase UUID the wire carries (Invites' applications, a kept approval's row among them)",
  axis: "the axis's name as the terms print it, lowercased, each run of other characters one - (LicenseTerms)",
  block: "the kind of thing the block holds — post, comment, person or tag (FeedEntryKinds' blocks)",
  card: "the post's id, the lowercase UUID the wire carries (PostCard)",
  claim: "the tagged thing's id, the lowercase UUID the wire carries — the post's or the comment's the claim stands above (TaggedRow, the tag page)",
  citation: "the citation's position in the list, newest first, counted from 1 (the cited-by sheet)",
  commentCard: "the comment's id, the lowercase UUID the wire carries (CommentCard)",
  dateline: "the release's version, lowercased, each run of other characters one - (What's new's datelines)",
  day: "the divider's words, lowercased, each run of other characters one - (History's day dividers)",
  didntLand: "the card's position among the did-not-land cards at the feed's head, newest first, counted from 1, whatever their kinds (ComposeExpired)",
  entry: "the saved thing's title, or an untitled post's stand-in (a words post's first line, a media post's kind and author's handle: Pictures by @ada, A video by @ada), lowercased, each run of other characters one - (Saved)",
  expiryOption: "the expiry's length as its row prints it, lowercased, each run of other characters one - (the invite's expiry chooser)",
  frame: "the picture's position in its post's or its comment's media, counted from 1 (MediaGallery)",
  group: "the id of the invite link its applications came through, the link's last path segment (Invites' application groups)",
  heading: "the heading's position among the text's own headings, counted from 1 (the legal pages' text)",
  heldTag: "the held tag's name, without # (Your tags)",
  jump: "the section's position in the text, counted from 1, its heading's key (the legal pages' Contents)",
  link: "the invite link's id, the link's last path segment (Invites' live links)",
  list: "the list's position among the text's own lists, counted from 1, what stands inside another element not counted (the legal pages' text)",
  notification: "the notification's position in the list, newest first, counted from 1 (Notifications)",
  opinion: "the opinion holder's id, the lowercase UUID the wire carries (the opinions sheet)",
  picture: "the picture's position in the post's media, counted from 1 (PickedSheet)",
  pick: "the kept pick's position in the kept picks' review, counted from 1 (KeptPicksReview)",
  person: "the person's id, the lowercase UUID the wire carries (Invites' people you let in)",
  paragraph: "the paragraph's position among the text's own paragraphs, counted from 1, what stands inside another element not counted (the legal pages' text)",
  path: "the path's position in the list, strongest first, counted from 1 (the score's trace)",
  profileCard: "the person's id, the lowercase UUID the wire carries (the profile feed card)",
  quote: "the set-apart block's position among the text's own set-apart blocks, counted from 1, what stands inside another element not counted (the legal pages' text)",
  record: "the record's key, as the row prints it (the score's trace)",
  recent: "the recent query's words, lowercased, each run of other characters one -, none leading or trailing (Explore's recents)",
  reference: "the reference's position in the References section, counted from 1 (the tags-and-references sheet)",
  redactedAccount: "the deleted account's id, the lowercase UUID the wire carries (the hidden-accounts sheet)",
  redactedTag: "the held tag's id, as the wire carries it (Your tags, where a name moderation took away leaves no name to key by)",
  redactedPerson: "the deleted person's id, the lowercase UUID the wire carries (Invites' people you let in, a person whose account was deleted)",
  redactedRow: "the deleted account's id, the lowercase UUID the wire carries (the opinions page)",
  redactedOpinion: "the deleted holder's id, the lowercase UUID the wire carries (the opinions sheet)",
  release: "the release's version, lowercased, each run of other characters one - (What's new's release cards)",
  row: "the id of the person the row names, the lowercase UUID the wire carries — the opinion's holder on the On tab, the one it is held on on the By tab (the opinions page)",
  result: "the result's position in the results, counted from 1, the rows past the seam counting on (Explore's search)",
  subheading: "the subheading's position among the text's own subheadings, counted from 1 (the legal pages' text)",
  table: "the table's position among the text's own tables, counted from 1, what stands inside another element not counted (the legal pages' text)",
  tag: "the tag's name, without # (TopicsLine, TopicRemovable)",
  tagCard: "the tag's id, the lowercase UUID the wire carries (the tag feed card)",
  topic: "the topic's title, lowercased, each run of other characters one -, none leading or trailing (About's topics)",
  thumb: "the picture's position in the draft's media, counted from 1 (PickedRow)",
  unsigned: "the act's position on the Didn't sign page, newest first, counted from 1 (DidntSign)",
  tier: "the reading's position on its license axis, the least asked first, counted from 1 (LicenseAxis)",
  seam: "the section the seam splits — people, tags or content — each section standing its own ranked head, then its own rest (Explore's search)",
  session: "the session's position in the list, this device first, counted from 1 (Settings' sessions)",
  stagedReference: "the reference's position in the staged set, counted from 1 (the screen that stages it)",
  step: "the step's position along its path, from the path's start, counted from 1 (the score's trace)",
  viewReplies: "the comment's id, the lowercase UUID the wire carries — the key of the card the line hangs under (CommentCard)",
};

// WHAT HAS AN ID ON THE WIRE IS KEYED BY THAT ID (round 33, seam 264): a post,
// comment, profile or tag card, and a row that names a person, keys by its
// thing's id as the wire carries it — never by a handle or a name, which two
// instances on one list can share (one author's two cards). A rule is
// reworded only in a named, announced breaking change (the readme's registry
// law).
//
// A PATH'S OWN RULE, where its segment's rule cannot tell its instances apart:
// keyed by full path, it wins over `KEY_RULES`. None stands today.
export const PATH_KEY_RULES = {};

// The key rule of a chip-drawn state duplicate (above): one rule for every
// chip, named by the chip, since the key is the chip's value wherever it is.
export const chipKeyRule = (chip) =>
  `the ${chip} chip's value — the board draws this once per value, one shown at a time (a chip-drawn state duplicate)`;

export const isSegment = (s) => SEGMENT.test(s);

/** Every node attribute out of markup that belongs to no registered screen. */
export function stripNodes(markup) {
  return markup.replace(STRIP, "");
}

/**
 * Joins a registered screen's local segments into full paths. `chips` is the
 * screen's PROPS (its tweak chips), which a chip-drawn copy's value is held to.
 * Returns the rewritten markup and the nodes in document order: { path, key }.
 */
export function joinNodePaths(markup, prefix, board, chips = null) {
  const fail = (why) => {
    throw new Error(`data-node join, ${board}: ${why}`);
  };
  if (!SEGMENT.test(prefix)) fail(`NODE "${prefix}" is not a camelCase segment`);
  // A frame's `copy` is the chip copy it sits in with no node between (its chip,
  // value, and the keys outside it); `ownCopy` marks everything inside a keyed
  // instance that sits directly in a copy — the one place a (path, key) may
  // repeat, once per value of that chip.
  const stack = [{ tag: null, path: [prefix], keys: [], chipRule: null, copy: null, ownCopy: null }];
  const nodes = [];
  const seen = new Map();
  let out = "";
  let last = 0;
  let m;
  TAG.lastIndex = 0;
  while ((m = TAG.exec(markup))) {
    const [whole, close, tag, attrs, selfClose] = m;
    if (close) {
      const top = stack.pop();
      if (!top || top.tag !== tag) fail(`</${tag}> closes <${top?.tag ?? "nothing"}> at offset ${m.index}`);
      continue;
    }
    const parent = stack[stack.length - 1];
    let seg;
    let key;
    let chip;
    for (const [, name, value] of attrs.matchAll(ATTR)) {
      if (name === "data-node") seg = value;
      else if (name === "data-node-key") key = value;
      else if (name === "data-node-chip") chip = value;
    }
    let frame = { tag, path: parent.path, keys: parent.keys, chipRule: parent.chipRule, copy: parent.copy, ownCopy: parent.ownCopy };
    if (chip !== undefined) {
      // A chip-drawn copy: no segment, its chip's value as the key of all inside.
      if (seg !== undefined) fail(`<${tag}> carries data-node-chip="${chip}" and data-node="${seg}" — a chip-drawn copy adds no segment`);
      const options = chips?.[chip]?.options;
      if (!Array.isArray(options)) fail(`data-node-chip="${chip}" names no chip the screen's PROPS draws with options`);
      if (key === undefined || !options.includes(key)) fail(`the ${chip} chip's copy carries data-node-key="${key ?? ""}" — the key is one of its values: ${options.join(", ")}`);
      if (!KEY.test(key)) fail(`the ${chip} chip's value "${key}" cannot be a key — a key is lowercase letters, digits, - and _`);
      if (parent.chipRule !== null) fail(`the ${chip} chip's copy sits inside another chip's copy with no node between them`);
      out += markup.slice(last, m.index) + `<${tag}${attrs.replace(STRIP, "")}${selfClose ? "/" : ""}>`;
      last = m.index + whole.length;
      frame = {
        tag,
        path: parent.path,
        keys: [...parent.keys, key],
        chipRule: chipKeyRule(chip),
        copy: { chip, value: key, keys: parent.keys },
        ownCopy: parent.ownCopy,
      };
    } else if (seg !== undefined || key !== undefined) {
      if (seg === undefined) fail(`<${tag}> carries data-node-key="${key}" and no data-node`);
      if (!SEGMENT.test(seg)) fail(`data-node="${seg}" is not one camelCase segment`);
      if (key !== undefined && !KEY.test(key)) fail(`data-node-key="${key}" on ${seg} — a key is lowercase letters, digits, - and _`);
      const segRule = PATH_KEY_RULES[[...parent.path, seg].join(".")] ?? KEY_RULES[seg];
      if (key !== undefined && segRule === undefined) fail(`${seg} is keyed but KEY_RULES names no rule for it`);
      // A keyed instance directly in a chip copy keeps its own key, not the
      // chip's value (ruling 39, above).
      const ownKeyed = key !== undefined && parent.chipRule !== null;
      const ownCopy = ownKeyed ? { chip: parent.copy.chip, value: parent.copy.value } : parent.ownCopy;
      const path = [...parent.path, seg];
      const keys = key === undefined ? parent.keys : [...(ownKeyed ? parent.copy.keys : parent.keys), key];
      const full = path.join(".");
      const chain = keys.join("/");
      const identity = `${full}\u0000${chain}`;
      if (seen.has(identity)) {
        const prior = seen.get(identity);
        const repeats = ownCopy !== null && prior !== null && prior.chip === ownCopy.chip && !prior.values.has(ownCopy.value);
        if (!repeats) {
          fail(
            chain
              ? `two nodes share path ${full} and key ${chain} — the instances' key rule does not tell them apart`
              : `two nodes share path ${full} with no key — a repeated instance needs a data-node-key`,
          );
        }
        prior.values.add(ownCopy.value);
      } else {
        seen.set(identity, ownCopy === null ? null : { chip: ownCopy.chip, values: new Set([ownCopy.value]) });
      }
      nodes.push({ path: full, key: chain || null, rule: key === undefined ? parent.chipRule : segRule });
      const rest = attrs.replace(STRIP, "");
      const rewritten = `<${tag}${rest} data-node="${full}"${chain ? ` data-node-key="${chain}"` : ""}${selfClose ? "/" : ""}>`;
      out += markup.slice(last, m.index) + rewritten;
      last = m.index + whole.length;
      frame = { tag, path, keys, chipRule: null, copy: null, ownCopy };
    }
    if (!selfClose && !VOID.has(tag)) stack.push(frame);
  }
  if (stack.length !== 1) fail(`${stack.length - 1} element(s) left open at the end of the board`);
  return { markup: out + markup.slice(last), nodes };
}

/**
 * The registry entry for one board: the key rule of every keyed instance, and
 * every path in sorted order with the keys it renders under (document order,
 * each once — a chip copy of a keyed instance renders its key once per value;
 * empty for a node outside any keyed instance).
 */
//
// AN ELEMENT SEVERAL CHIPS DRAW (seam 248): where one element's copies stand
// under more than one chip — `EditCompose`'s `Sign the edit`, drawn at rest and
// in flight by the `signing` chip, disabled by the `upload` chip's `failed` and
// `refused`, and held by `last`'s `settling` and `opened`'s `elsewhere` — each
// copy keeps its own chip's value as its key, and the path's rule names every
// chip, in the copies' document order.
// The keys must still differ, which the join's (path, key) check enforces.
const CHIP_RULE = /^the (\S+) chip's value — (.*)$/;
function joinRules(path, set) {
  const list = [...set];
  if (list.length === 1) return list[0];
  const chips = list.map((rule) => rule.match(CHIP_RULE));
  if (chips.some((m) => m === null) || new Set(chips.map((m) => m[2])).size !== 1) {
    throw new Error(`data-node join: ${path} carries two key rules that are not both chip rules — ${list.join(" | ")}`);
  }
  return `the ${chips.map((m) => m[1]).join(" or ")} chip's value — ${chips[0][2]}`;
}

export function boardEntry(prefix, nodes) {
  const byPath = new Map();
  const rules = new Map();
  for (const { path, key, rule } of nodes) {
    if (!byPath.has(path)) byPath.set(path, []);
    if (key !== null && !byPath.get(path).includes(key)) byPath.get(path).push(key);
    if (rule !== null) {
      if (!rules.has(path)) rules.set(path, new Set());
      rules.get(path).add(rule);
    }
  }
  for (const [path, set] of rules) rules.set(path, joinRules(path, set));
  const sorted = (map) => Object.fromEntries([...map.keys()].sort().map((p) => [p, map.get(p)]));
  return { prefix, keys: sorted(rules), nodes: sorted(byPath) };
}
