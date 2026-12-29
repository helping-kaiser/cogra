// Flow-number stamps for the JSX-rendered boards (backlog item 22): after a
// screen renders, each marker locates an element in the markup and stamps
// data-flow="n" onto its opening tag — the number graph.json's edges reference
// as `via`, drawn as a badge by the shell. Annotation stays a canvas concern:
// the design-system components never carry flow ids.
//
// A marker is { n, find, tag, all? }: `find` is a substring inside (or right
// after the opening tag of) the target element, `tag` names the opening tag to
// walk back to, `all: true` stamps every occurrence (repeated per-post
// controls carry the same number on every instance — one edge covers them).
// A marker that matches nothing throws: markup drift breaks the build loudly
// instead of silently shedding a badge.

const nav = (base) => [
  // Each slot's accessible name is its word (round 63: the word is dropped
  // above 1.3×, the name never is).
  { n: base, find: 'aria-label="Feed"', tag: "button" },
  { n: base + 1, find: 'aria-label="Explore"', tag: "button" },
  { n: base + 2, find: 'aria-label="New post"', tag: "button" },
  { n: base + 3, find: 'aria-label="Wallet"', tag: "button" },
  { n: base + 4, find: 'aria-label="Profile"', tag: "button" },
];

// The shared per-post anatomy; `at` maps slot -> number for the board.
const post = (at) => [
  { n: at.author, find: '<a href="/u/', tag: "a", all: true },
  { n: at.menu, find: 'aria-label="More on this post"', tag: "button", all: true },
  { n: at.media, find: "aspect-ratio:1.91 / 1", tag: "div" },
  { n: at.more, find: ">More</button>", tag: "button" },
  { n: at.topic, find: '<a href="/t/', tag: "a", all: true },
  { n: at.refs, find: ">· 1 reference<", tag: "button" },
  { n: at.stance, find: 'aria-label="Give your opinion on this post"', tag: "button", all: true },
  { n: at.score, find: ">Feed score</span>", tag: "button", all: true },
  { n: at.comments, find: 'aria-label="3 comments"', tag: "button" },
];

const filter = { n: 1, find: 'what your feed shows"', tag: "button" };
const landingDoors = [
  { n: 1, find: ">Sign in</button>", tag: "button" },
  { n: 2, find: ">Enter your invite</button>", tag: "button" },
  { n: 3, find: ">Just looking? Browse the feed", tag: "button" },
  { n: 4, find: ">On Android? Download the app (APK)", tag: "button" },
  { n: 5, find: ">About CoGra</button>", tag: "button" },
];
const guestBand = [
  { n: 2, find: ">Sign in or join</button>", tag: "button" },
  { n: 3, find: ">On Android? Download the app (APK)</span>", tag: "span" },
];
const secondComments = (n) => ({ n, find: 'aria-label="1 comment"', tag: "button" });

// The two readings every post menu carries (round 49, M1): arrived after the
// rows were numbered, so they take the next free numbers on each board — the
// badge is an identity, not a position.
const postReadingMarks = (n) => [
  { n, find: ">Cited by</button>", tag: "button" },
  { n: n + 1, find: ">Opinions on this</button>", tag: "button" },
];

// The card menus on their hosts (round 36): `FeedPostMenu`'s, `FeedPostMenuOwn`'s,
// `CommentMenu`'s and `CommentMenuOwn`'s numbers, the first row's words and the
// Hide row's handle per board.
const readerMenuMarks = (save, hide) => [
  { n: 1, find: save, tag: "button" },
  { n: 2, find: ">Cite in a new post</button>", tag: "button" },
  { n: 3, find: hide, tag: "button" },
  { n: 4, find: ">License terms</button>", tag: "button" },
  { n: 5, find: 'class="cg-scrim-in"', tag: "div" },
  { n: 6, find: ">Report</button>", tag: "button" },
  ...postReadingMarks(7),
];
const ownPostMenuMarks = [
  { n: 1, find: ">Save</button>", tag: "button" },
  { n: 2, find: ">Edit</button>", tag: "button" },
  { n: 3, find: ">Mark as sensitive</button>", tag: "button" },
  { n: 4, find: ">Remove</button>", tag: "button" },
  { n: 5, find: ">License terms</button>", tag: "button" },
  { n: 6, find: 'class="cg-scrim-in"', tag: "div" },
  { n: 7, find: ">Cite in a new post</button>", tag: "button" },
  ...postReadingMarks(8),
];
// The Hide row (round 51, jakob 2026-11-17, impl 349-1) arrived after the
// rows were numbered, so it takes the next free number, 8.
const commentMenuMarks = (save, hide) => [
  { n: 1, find: save, tag: "button" },
  { n: 2, find: ">Cite in a new post</button>", tag: "button" },
  { n: 3, find: ">License terms</button>", tag: "button" },
  { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
  { n: 5, find: ">Opinions on this</button>", tag: "button" },
  { n: 6, find: ">Cited by</button>", tag: "button" },
  { n: 7, find: ">Report</button>", tag: "button" },
  { n: 8, find: hide, tag: "button" },
];
// The removed menus on their hosts (round 55): `FeedRemovedMenu`'s,
// `FeedRemovedMenuOwn`'s and `CommentRemovedMenu`'s numbers, the first row's
// words per board; one wash, the host's.
const removedMenuMarks = (save) => [
  { n: 1, find: save, tag: "button" },
  { n: 2, find: ">Cite in a new post</button>", tag: "button" },
  { n: 3, find: ">Hide @ada</button>", tag: "button" },
  { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
  { n: 5, find: ">Report</button>", tag: "button" },
  { n: 6, find: ">License terms</button>", tag: "button" },
  ...postReadingMarks(7),
];
const ownRemovedMenuMarks = (save) => [
  { n: 1, find: save, tag: "button" },
  { n: 2, find: ">Cite in a new post</button>", tag: "button" },
  { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
  { n: 5, find: ">License terms</button>", tag: "button" },
  ...postReadingMarks(6),
];
const ownRemovedCommentMenuMarks = [
  { n: 1, find: ">Save</button>", tag: "button" },
  { n: 2, find: ">Cite in a new post</button>", tag: "button" },
  { n: 3, find: ">License terms</button>", tag: "button" },
  { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
  { n: 5, find: ">Opinions on this</button>", tag: "button" },
  { n: 6, find: ">Cited by</button>", tag: "button" },
];
const ownCommentMenuMarks = [
  { n: 1, find: ">Save</button>", tag: "button" },
  { n: 2, find: ">Cite in a new post</button>", tag: "button" },
  { n: 3, find: ">License terms</button>", tag: "button" },
  { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
  { n: 5, find: ">Opinions on this</button>", tag: "button" },
  { n: 6, find: ">Cited by</button>", tag: "button" },
  { n: 7, find: ">Remove</button>", tag: "button" },
  // Edit (round 41, jakob 2026-11-11): the own comment's door to its edit.
  { n: 8, find: ">Edit</button>", tag: "button" },
];

// The details stage's controls, shared by the stage and by the stage drawn
// against its caps — one anatomy, so one marker list.
const composeDetails = [
  { n: 12, find: "aria-label=\"#fieldnotes — set how it relates\"", tag: "button" },
  { n: 12, find: "aria-label=\"#coastroad — set how it relates\"", tag: "button" },
  { n: 13, find: "aria-label=\"The long way home — @ada — set how it relates\"", tag: "button" },
  { n: 1, find: 'aria-label="Back a step"', tag: "a" },
  { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
  { n: 3, find: 'aria-label="Manage the pictures"', tag: "button" },
  { n: 4, find: 'data-field="Title"', tag: "div" },
  { n: 5, find: 'data-field="Description"', tag: "div" },
  { n: 6, find: 'aria-label="Remove #fieldnotes"', tag: "button" },
  { n: 6, find: 'aria-label="Remove #coastroad"', tag: "button" },
  { n: 7, find: "+ Add a tag", tag: "button" },
  { n: 8, find: 'aria-label="Remove The long way home', tag: "button" },
  { n: 9, find: "+ Cite something", tag: "button" },
  { n: 10, find: ">Next</button>", tag: "button" },
  { n: 11, find: ">Describe the pictures</button>", tag: "button" },
];

// The words stage, likewise — the body box is found by its own outline, which
// is the one thing the cap state changes about it.
const composeWords = (bodyOutline) => [
  { n: 1, find: 'aria-label="Back a step"', tag: "a" },
  { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
  { n: 3, find: ">Next</button>", tag: "button" },
  { n: 4, find: ">Add pictures instead</button>", tag: "button" },
  { n: 5, find: bodyOutline, tag: "div" },
];

export const FLOW_MARKERS = {
  Main: [
    filter,
    ...guestBand,
    ...post({ author: 4, menu: 5, media: 6, more: 7, topic: 8, refs: 9, stance: 10, score: 11, comments: 12 }),
    secondComments(12),
    ...nav(13),
  ],
  FeedBare: [
    filter,
    ...guestBand,
    // The borrowed view's faces (round 63): each anchor is spoken as the
    // view's opinion, `@genesis_mod's opinion on this post`, held or hollow.
    ...post({ author: 4, menu: 5, media: 6, more: 7, topic: 8, refs: 9, stance: 10, score: 11, comments: 12 }).filter((m) => m.n !== 10),
    { n: 10, find: 'aria-label="@genesis_mod&#x27;s opinion on this post', tag: "button", all: true },
    secondComments(12),
    ...nav(13),
  ],
  ApplicantFeed: [
    filter,
    { n: 2, find: ">Resend the link</button>", tag: "button" },
    { n: 3, find: ">Create my key</button>", tag: "button" },
    ...post({ author: 4, menu: 5, media: 6, more: 7, topic: 8, refs: 9, stance: 10, score: 11, comments: 12 }),
    ...nav(13),
    // The door to DidntSign (round 71, the `didntSign` chip).
    { n: 23, find: ">Review</button>", tag: "button" },
  ],
  ApplicantWaiting: [
    ...post({ author: 1, menu: 2, media: 3, more: 4, topic: 5, refs: 6, stance: 7, score: 8, comments: 9 }),
    secondComments(9),
    ...nav(10),
    { n: 17, find: ">Got it</button>", tag: "button" },
    // The band's filter came after the sweeps had numbered the shell, so it
    // takes the next free number rather than ApplicantFeed's 1.
    { n: 19, find: 'what your feed shows"', tag: "button" },
    { n: 20, find: 'aria-label="Copy your ask link"', tag: "button" },
  ],
  // ApplicantWaiting's shell with the card flipped, numbered to the number;
  // the card's one control — the key-absent variant's restore — takes 17,
  // the card's own number on the waiting board.
  ApplicantLanding: [
    ...post({ author: 1, menu: 2, media: 3, more: 4, topic: 5, refs: 6, stance: 7, score: 8, comments: 9 }),
    secondComments(9),
    ...nav(10),
    { n: 17, find: ">Restore the key</button>", tag: "button" },
    { n: 19, find: 'what your feed shows"', tag: "button" },
  ],
  // The approval that fell through (ruling 60): ApplicantWaiting's shell and
  // ApplicantWaiting's numbers, the card's dismissal at its 17 and its copy
  // control at its 20 — the waiting card's two controls, in this card's words.
  ApplicantFellThrough: [
    ...post({ author: 1, menu: 2, media: 3, more: 4, topic: 5, refs: 6, stance: 7, score: 8, comments: 9 }),
    secondComments(9),
    ...nav(10),
    { n: 17, find: ">Got it</button>", tag: "button" },
    { n: 19, find: 'what your feed shows"', tag: "button" },
    { n: 20, find: 'aria-label="Copy your ask link"', tag: "button" },
  ],
  VouchBack: [
    filter,
    { n: 2, find: ">Got it</button>", tag: "button" },
    { n: 3, find: 'aria-label="Give your opinion on @mira"', tag: "button" },
    { n: 3, find: ">Choose your opinion on @mira</button>", tag: "button" },
    ...post({ author: 4, menu: 5, media: 6, more: 7, topic: 8, refs: 9, stance: 10, score: 11, comments: 12 }),
    ...nav(13),
  ],
  // The `pad` chip's `help` copy (round 48) repeats the pad: the same numbers
  // on both, and the help's way back the next free one.
  VouchBackPad: [
    { n: 1, find: 'aria-label="Your vouch back"', tag: "button", all: true },
    { n: 2, find: 'aria-label="Opinion', tag: "div", all: true },
    { n: 2, find: ">Choose your opinion on @mira</button>", tag: "button", all: true },
    { n: 3, find: ">Cancel</button>", tag: "button", all: true },
    { n: 4, find: ">Set</button>", tag: "button", all: true },
    { n: 5, find: ">Back to the pad", tag: "button" },
  ],
  // The same pad with a history behind it, so `StanceControl` draws the
  // walk-away as well: it takes the third number and the two decisions shift
  // past it. The help label is the ordinary feed card's default, because that
  // is what this is — a named pad belongs to a board that named it.
  PadStanding: [
    { n: 1, find: 'aria-label="How opinions work"', tag: "button" },
    { n: 2, find: 'aria-label="Opinion', tag: "div" },
    { n: 2, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 3, find: ">Walk it back</button>", tag: "button" },
    { n: 4, find: ">Cancel</button>", tag: "button" },
    { n: 5, find: ">Set</button>", tag: "button" },
    // The `landing` chip's unreachable landing: its 🤔 is a door of its own.
    { n: 6, find: 'aria-label="Interested, no side taken"', tag: "button" },
  ],
  /* The ceremony has exactly one control, which is the whole point of it. */
  VouchedIn: [{ n: 1, find: ">Go to your feed</button>", tag: "button" }],
  KeyElsewhere: [
    filter,
    { n: 2, find: ">Restore the key</button>", tag: "button" },
    ...post({ author: 3, menu: 4, media: 5, more: 6, topic: 7, refs: 8, stance: 9, score: 10, comments: 11 }).filter(
      (m) => m.find !== 'aria-label="Give your opinion on this post"'
    ),
    { n: 9, find: 'aria-label="Your opinion on this post', tag: "button" },
    { n: 9, find: ">Choose your opinion on this post</button>", tag: "button" },
    ...nav(12),
  ],
};

// The Money & Wallet page. In V1.0 it holds the wallet slot's door alone (the
// V1.0 scope cut: the eleven wallet boards live in the post-MVP tree, their
// markers with the post-MVP rounds below). The door has no controls of its
// own, so it numbers like `WalletApplicant` did: the bar first, then the band's
// chats and bell in the sweeps further down (the active tab's edge is `self`).
Object.assign(FLOW_MARKERS, {
  WalletComingSoon: [...nav(1)],
});

// The Feed & Search page. Signed-in post cards carry standings, so the stance
// anchor differs from the entry boards'; the hidden "Choose your opinion"
// skip-link shares the stance number. Sheet boards are scanExempt — only the
// sheet layer (and its scrim, the tap-outside dismiss) is stamped.
const signedPost = (at) => [
  { n: at.author, find: '<a href="/u/', tag: "a", all: true },
  { n: at.menu, find: 'aria-label="More on this post"', tag: "button", all: true },
  { n: at.more, find: ">More</button>", tag: "button", all: true },
  { n: at.topic, find: '<a href="/t/', tag: "a", all: true },
  { n: at.stance, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
  { n: at.stance, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
  { n: at.score, find: ">Feed score</span>", tag: "button", all: true },
];
const searchShell = (fieldText, nRow) => [
  { n: 1, find: fieldText, tag: "div" },
  { n: 2, find: 'what the search shows"', tag: "button" },
  { n: 3, find: 'aria-label="How searching works"', tag: "button" },
  ...nav(nRow),
];

Object.assign(FLOW_MARKERS, {
  // The Sky hero carries no number: it announces rather than opens (jakob
  // 2026-09-14), and a board's numbers are its controls.
  Explore: [
    { n: 1, find: "Search people, posts, tags", tag: "div", all: true },
    { n: 2, find: ">@sol salt</span>", tag: "button" },
    { n: 2, find: ">#saltmaps</span>", tag: "button" },
    { n: 2, find: ">coast road</span>", tag: "button" },
    ...nav(3),
    /* The topics door takes the board's next free number, the way the band's
       chats and bell and the card's share all did — the page's numbering is
       append-only, so a row added above the recents does not renumber them. */
    { n: 10, find: ">Your tags</span>", tag: "button" },
  ],
  /* Every row on Your tags opens the same page, so they share one via —
       the tag page in its HELD state, because a row on this list is held by
       definition. */
  YourTopics: [
    { n: 1, find: 'aria-label="Back to Explore"', tag: "a" },
    { n: 2, find: ">#saltmaps<", tag: "button" },
    { n: 2, find: ">#coastroad<", tag: "button" },
    { n: 2, find: ">#fieldnotes<", tag: "button" },
    { n: 2, find: ">#tidetables<", tag: "button" },
    { n: 2, find: ">#wellness<", tag: "button" },
    // The next page that did not come (jakob 2026-12-28, X7).
    { n: 3, find: ">Retry</button>", tag: "button", all: true },
  ],
  /* V1.0's rows only (readme §13, the V1.0 scope cut): posts, a comment, a
     tag. The rows number in reading order, the bar follows them, and the tag
     row keeps the last number, where the tag round appended it. The `order`
     chip draws the rows once per order (ruling 24), and each copy of a row
     keeps that row's number. */
  ExploreSearch: [
    { n: 11, find: ">saltmaps<", tag: "button", all: true },
    ...searchShell("@sol salt", 6),
    { n: 4, find: "Salt maps of the coast road", tag: "button", all: true },
    { n: 4, find: "First try at a rubbing", tag: "button", all: true },
    { n: 5, find: "The wax-stick ones read like weather charts", tag: "button", all: true },
    // The field's clear × (seam 248), the next free number.
    { n: 12, find: 'aria-label="Clear search"', tag: "button" },
    // The next page that did not come (jakob 2026-12-28, X7).
    { n: 13, find: ">Retry</button>", tag: "button", all: true },
  ],
  /* The Profiles row (ruling 23): `ExploreSearch`'s numbering, the person's
     row taking the comment row's 5 — the one row each board has that the
     other has not. */
  ExplorePerson: [
    { n: 11, find: ">saltmaps<", tag: "button", all: true },
    ...searchShell(">sal<", 6),
    { n: 4, find: "Salt maps of the coast road", tag: "button", all: true },
    { n: 5, find: ">Sal Torres<", tag: "button" },
    { n: 5, find: ">Ines Salas<", tag: "button" },
    { n: 5, find: ">Salome Ward<", tag: "button" },
    /* The people section's door (round 14, sectioned search (a)) takes the
       board's next free number — the numbering is append-only. */
    { n: 12, find: ">See all profiles</button>", tag: "button" },
    // Seam 248: the topics' and the content's rests, numbered as their kinds
    // are, and the field's clear ×, the next free number.
    { n: 11, find: ">saltcrust<", tag: "button", all: true },
    // The tags' third (round 88, lane E) and their door, the next free number.
    { n: 11, find: ">saltmarsh<", tag: "button" },
    { n: 14, find: ">See all tags</button>", tag: "button" },
    { n: 4, find: "Two hives moved inland", tag: "button", all: true },
    { n: 13, find: 'aria-label="Clear search"', tag: "button" },
  ],
  ExploreFilter: [
    { n: 1, find: 'aria-label="How the filter works"', tag: "button" },
    { n: 2, find: 'role="switch"', tag: "button", all: true },
    { n: 3, find: "aria-pressed=", tag: "button", all: true },
    // No 4: search carries no seen toggle (round 44, seam 296).
    { n: 5, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 6, find: ">Done</button>", tag: "button" },
    { n: 7, find: ">Reset</button>", tag: "button" },
  ],
  ExploreNone: [...searchShell("brackish cartography", 4), { n: 9, find: 'aria-label="Clear search"', tag: "button" }],
  // The `kinds` chip draws the trigger row twice (seam 248), so the trigger
  // and the "?" are stamped in both copies.
  ExploreUnscoped: [
    { n: 1, find: "salt flats", tag: "div" },
    { n: 2, find: 'what the search shows"', tag: "button", all: true },
    { n: 3, find: 'aria-label="How searching works"', tag: "button", all: true },
    ...nav(4),
    { n: 9, find: 'aria-label="Clear search"', tag: "button" },
  ],
  Feed: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    ...signedPost({ author: 2, menu: 3, more: 5, topic: 6, stance: 8, score: 9 }),
    { n: 4, find: "aspect-ratio:1.91 / 1", tag: "div" },
    { n: 7, find: ">· 1 reference<", tag: "button" },
    { n: 10, find: 'aria-label="3 comments"', tag: "button" },
    { n: 10, find: 'aria-label="1 comment"', tag: "button" },
    ...nav(11),
    // The door to DidntSign (round 71, the `didntSign` chip).
    { n: 19, find: ">Review</button>", tag: "button" },
  ],
  /* The sheet's chips all share via 2: every chip in here stages in place,
     which is one act whatever it narrows, and WHICH feed the reader lands on
     is what via 7 — `Done`, the commit (the sheet law) — enumerates. The
     commit takes the next free number. */
  FeedSheet: [
    { n: 1, find: 'aria-label="How the filter works"', tag: "button" },
    { n: 2, find: 'role="switch"', tag: "button", all: true },
    { n: 3, find: "aria-pressed=", tag: "button", all: true },
    { n: 4, find: "already seen", tag: "label" },
    { n: 5, find: ">Reset</button>", tag: "button" },
    { n: 6, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 7, find: ">Done</button>", tag: "button" },
    // The People rows (ruling 77): one choice, two rows, one number — on
    // both of the `people` chip's copies.
    { n: 8, find: 'data-people="everyone"', tag: "label", all: true },
    { n: 8, find: 'data-people="yourPeople"', tag: "label", all: true },
    // The sign row under Your people (item 7): one choice, three words, the
    // next free number. Drawn on the chip's `your-people` copy.
    { n: 9, find: 'data-sign="', tag: "label", all: true },
  ],
  // Round 48 (seam 323-2): `FeedSheet` with no kind that has forms — the same
  // numbers, the sign row not drawn.
  FeedSheetFormsOff: [
    { n: 1, find: 'aria-label="How the filter works"', tag: "button" },
    { n: 2, find: 'role="switch"', tag: "button", all: true },
    { n: 3, find: "aria-pressed=", tag: "button", all: true },
    { n: 4, find: "already seen", tag: "label" },
    { n: 5, find: ">Reset</button>", tag: "button" },
    { n: 6, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 7, find: ">Done</button>", tag: "button" },
    { n: 8, find: 'data-people="', tag: "label", all: true },
  ],
  FeedNarrowed: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    ...signedPost({ author: 2, menu: 3, more: 5, topic: 6, stance: 8, score: 9 }),
    { n: 4, find: "aspect-ratio:1.91 / 1", tag: "div" },
    { n: 4, find: "scroll-snap-type:x mandatory", tag: "div" },
    { n: 7, find: ">· 1 reference<", tag: "button" },
    { n: 10, find: 'aria-label="3 comments"', tag: "button" },
    { n: 10, find: 'aria-label="2 comments"', tag: "button" },
    ...nav(11),
  ],
  // The feed three screens down, the band scrolled back and the pill under it.
  // The same pair `FeedNarrowed` draws, so the same numbering — the pill takes
  // the next free number after the band's own.
  FeedScrolled: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    ...signedPost({ author: 2, menu: 3, more: 5, topic: 6, stance: 8, score: 9 }),
    { n: 4, find: "aspect-ratio:1.91 / 1", tag: "div" },
    { n: 4, find: "scroll-snap-type:x mandatory", tag: "div" },
    { n: 7, find: ">· 1 reference<", tag: "button" },
    { n: 10, find: 'aria-label="3 comments"', tag: "button" },
    { n: 10, find: 'aria-label="2 comments"', tag: "button" },
    { n: 19, find: ">Back to top</button>", tag: "button" },
    ...nav(11),
  ],
  // The feed a moment after Hide @ada: her card gone, the ranker's next posts
  // moved up, and the act's own line over them. Neither card carries a
  // reference, so the numbering closes over the slot `Feed` keeps for one.
  FeedHidden: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    ...signedPost({ author: 2, menu: 3, more: 5, topic: 6, stance: 7, score: 8 }),
    { n: 4, find: "scroll-snap-type:x mandatory", tag: "div" },
    { n: 9, find: 'aria-label="1 comment"', tag: "button" },
    { n: 9, find: 'aria-label="2 comments"', tag: "button" },
    { n: 18, find: ">Undo</button>", tag: "button" },
    ...nav(10),
  ],
  FeedNothing: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    { n: 2, find: ">Show posts again</button>", tag: "button" },
    ...nav(3),
  ],
  FeedFar: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    ...signedPost({ author: 2, menu: 3, more: 5, topic: 6, stance: 8, score: 9 }),
    { n: 4, find: "aspect-ratio:1.91 / 1", tag: "div" },
    { n: 4, find: "scroll-snap-type:x mandatory", tag: "div" },
    { n: 7, find: ">· 1 reference<", tag: "button" },
    { n: 10, find: 'aria-label="3 comments"', tag: "button" },
    { n: 10, find: 'aria-label="2 comments"', tag: "button" },
    ...nav(11),
  ],
  /* The feed with all four kinds on (the three-feed-cards round). Numbered in
     reading order down the column: each card's own door takes its own number
     because each lands somewhere different, and what the cards repeat — the
     author chip, the tag chips, the share, the score — takes one number each
     (`all`). The comment's double door is two numbers — its head row (2, the
     post) and its words (8, its thread at the comment) — and its reply glyph
     keeps the reply's 7. The faces share one via with their skip-links, the
     feed's convention, except the topic's: its pad is an Affinity's, so it
     keeps its own number the way `TagPage`'s does. The band's chats and bell
     close the list rather than joining the sweeps below, since this board has
     no older numbering for a sweep to extend; the tag's compose glyph, the
     last to arrive, takes the next free number, 26. */
  FeedKinds: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    { n: 2, find: 'aria-label="On “', tag: "button" },
    { n: 3, find: '<a href="/u/', tag: "a", all: true },
    { n: 4, find: 'aria-label="More on this comment"', tag: "button" },
    { n: 5, find: '<a href="/t/', tag: "a", all: true },
    { n: 6, find: 'aria-label="Give your opinion on this comment"', tag: "button" },
    { n: 6, find: ">Choose your opinion on this comment</button>", tag: "button" },
    { n: 6, find: 'aria-label="Give your opinion on @mira"', tag: "button" },
    { n: 6, find: ">Choose your opinion on @mira</button>", tag: "button" },
    { n: 6, find: 'aria-label="Your opinion on this post', tag: "button" },
    { n: 6, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 7, find: 'aria-label="Reply to @tobias"', tag: "button" },
    { n: 8, find: ">That stretch after the second bend", tag: "a" },
    { n: 9, find: 'aria-label="More about @mira"', tag: "button" },
    { n: 10, find: ">Runs the stand by the sea wall", tag: "a" },
    { n: 11, find: 'aria-label="Share ', tag: "button", all: true },
    { n: 12, find: ">Low tide at six tomorrow", tag: "a" },
    { n: 13, find: 'aria-label="Give your opinion on #saltmaps"', tag: "button" },
    { n: 13, find: ">Choose your opinion on #saltmaps</button>", tag: "button" },
    { n: 14, find: 'aria-label="More on this post"', tag: "button" },
    { n: 15, find: ">More</button>", tag: "button" },
    { n: 16, find: "scroll-snap-type:x mandatory", tag: "div" },
    { n: 17, find: ">Feed score</span>", tag: "button", all: true },
    { n: 18, find: 'aria-label="2 comments"', tag: "button" },
    ...nav(19),
    { n: 24, find: 'aria-label="Chats"', tag: "button" },
    { n: 25, find: 'aria-label="Notifications"', tag: "button" },
    { n: 26, find: 'aria-label="Tag a new post with it"', tag: "button" },
    // The comment card's reference count, a door since the master's K13.3
    // conform — the next free number, so no via renumbers.
    { n: 27, find: ">· 1 reference<", tag: "button" },
  ],
});

// The Comments page. Sheet boards are scanExempt; badges stamped on under-scrim
// repeats sit dimmed beneath the wash, which reads correctly.
Object.assign(FLOW_MARKERS, {
  ReplyEntry: [
    { n: 1, find: '<a href="/u/', tag: "a", all: true },
    { n: 2, find: 'aria-label="More on this comment"', tag: "button", all: true },
    { n: 3, find: '<a href="/t/', tag: "a", all: true },
    { n: 4, find: 'aria-label="Your opinion on this comment', tag: "button", all: true },
    { n: 4, find: 'aria-label="Give your opinion on this comment"', tag: "button", all: true },
    { n: 4, find: ">Choose your opinion on this comment</button>", tag: "button", all: true },
    { n: 4, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 5, find: ">Reply</button>", tag: "button", all: true },
    { n: 6, find: "View 2 replies", tag: "button" },
    { n: 7, find: ">Add a comment</span>", tag: "span" },
    { n: 8, find: 'class="cg-scrim-in"', tag: "div" },
    // A comment card's reference count, a door as on every card (the
    // TopicsLine master) — the next free number; the post's line beneath the
    // sheet is a span inside its own opener, so `</button>` finds only the
    // comments'.
    { n: 9, find: ">· 1 reference</button>", tag: "button", all: true },
  ],
  // The same sheet at the end of the reply flow (item 85): the same controls,
  // minus the "View n replies" line the landing has already opened — so every
  // number below the sixth shifts up by one.
  ReplySettled: [
    { n: 1, find: '<a href="/u/', tag: "a", all: true },
    { n: 2, find: 'aria-label="More on this comment"', tag: "button", all: true },
    { n: 3, find: '<a href="/t/', tag: "a", all: true },
    { n: 4, find: 'aria-label="Your opinion on this comment', tag: "button", all: true },
    { n: 4, find: 'aria-label="Give your opinion on this comment"', tag: "button", all: true },
    { n: 4, find: ">Choose your opinion on this comment</button>", tag: "button", all: true },
    { n: 4, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 5, find: ">Reply</button>", tag: "button", all: true },
    { n: 6, find: ">Add a comment</span>", tag: "span" },
    { n: 7, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 8, find: ">· 1 reference</button>", tag: "button", all: true },
  ],
  // The thread after the reader's own Remove (the comment-removal round): the
  // same sheet with the same controls, so ReplyEntry's numbers. The removed
  // comment has no ⋮ left; its author chip, its opinion and its Reply ride
  // the thread's own numbers.
  CommentRemoved: [
    { n: 1, find: '<a href="/u/', tag: "a", all: true },
    { n: 2, find: 'aria-label="More on this comment"', tag: "button", all: true },
    { n: 3, find: '<a href="/t/', tag: "a", all: true },
    { n: 4, find: 'aria-label="Your opinion on this comment', tag: "button", all: true },
    { n: 4, find: 'aria-label="Give your opinion on this comment"', tag: "button", all: true },
    { n: 4, find: ">Choose your opinion on this comment</button>", tag: "button", all: true },
    { n: 4, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 5, find: ">Reply</button>", tag: "button", all: true },
    { n: 6, find: "View 2 replies", tag: "button" },
    { n: 7, find: ">Add a comment</span>", tag: "span" },
    { n: 8, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 9, find: ">· 1 reference</button>", tag: "button", all: true },
  ],
  // Another's comment removed (round 57): CommentRemoved's numbers; its branch
  // stands unfolded, so no View n replies line is drawn, and its tags and
  // reference count went with its words, so 3 and 9 stand nowhere.
  CommentRemovedOther: [
    { n: 1, find: '<a href="/u/', tag: "a", all: true },
    { n: 2, find: 'aria-label="More on this comment"', tag: "button", all: true },
    { n: 4, find: 'aria-label="Your opinion on this comment', tag: "button", all: true },
    { n: 4, find: 'aria-label="Give your opinion on this comment"', tag: "button", all: true },
    { n: 4, find: ">Choose your opinion on this comment</button>", tag: "button", all: true },
    { n: 4, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 5, find: ">Reply</button>", tag: "button", all: true },
    { n: 7, find: ">Add a comment</span>", tag: "span" },
    { n: 8, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  ReplyMedia: [
    { n: 1, find: '<a href="/u/', tag: "a", all: true },
    { n: 2, find: 'aria-label="More on this comment"', tag: "button", all: true },
    { n: 3, find: "scroll-snap-type:x mandatory", tag: "div" },
    { n: 4, find: 'aria-label="Your opinion on this comment', tag: "button", all: true },
    { n: 4, find: 'aria-label="Give your opinion on this comment"', tag: "button", all: true },
    { n: 4, find: ">Choose your opinion on this comment</button>", tag: "button", all: true },
    { n: 4, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 5, find: ">Reply</button>", tag: "button", all: true },
    { n: 7, find: ">Add a comment</span>", tag: "span" },
    { n: 8, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 9, find: 'aria-label="Turn sound on"', tag: "button" },
  ],
  CommentEdit: [
    { n: 14, find: "aria-label=\"#glovebox — set how it relates\"", tag: "button" },
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the edit is discarded"', tag: "button" },
    { n: 3, find: 'aria-label="Editing"', tag: "button" },
    { n: 4, find: 'data-field="Words"', tag: "div" },
    { n: 5, find: 'aria-label="Remove this picture"', tag: "button" },
    // The add row's words are the `body` chip's hole (round 30).
    { n: 6, find: "{{addLabel}}", tag: "button" },
    { n: 7, find: ">Describe the pictures</button>", tag: "button" },
    // The comment's crop door above the describe door (round 53 act 2).
    { n: 21, find: ">Crop the pictures</button>", tag: "button" },
    { n: 8, find: 'aria-label="Remove #glovebox"', tag: "button" },
    // The `tag` chip's refused second tag (round 50): the same two controls
    // every tag chip carries, and the line's Remove it.
    { n: 14, find: "aria-label=\"#saltmaps — set how it relates\"", tag: "button" },
    { n: 8, find: 'aria-label="Remove #saltmaps"', tag: "button" },
    { n: 19, find: ">Remove it</button>", tag: "button" },
    { n: 9, find: "+ Add a tag", tag: "button" },
    { n: 10, find: "+ Cite something", tag: "button" },
    { n: 11, find: "signing 5 things", tag: "button" },
    // The `part` chip: what is left of an edit that landed in part.
    { n: 11, find: "signing 1 thing", tag: "button", all: true },
    // Every copy of the commit — at rest and the `recrop-failed` disabled one
    // (round 53 act 2) — is the same act.
    { n: 12, find: ">Sign the edit</button>", tag: "button", all: true },
    { n: 12, find: ">Signing the edit…</button>", tag: "button" },
    { n: 13, find: ">Mark</button>", tag: "button" },
    { n: 15, find: "aria-label=\"Sunday at the tide market — @mira — set how it relates\"", tag: "button" },
    { n: 16, find: 'aria-label="Remove Sunday at the tide market — @mira"', tag: "button" },
    // The `target` chip's removed-target row: the same row, named by its mark.
    { n: 15, find: 'aria-label="Post, Removed by its author — set how it relates"', tag: "button" },
    { n: 16, find: 'aria-label="Remove this citation: Post, Removed by its author"', tag: "button" },
    // Its `moderated` copy (round 83, question 74): the same row, the platform's mark.
    { n: 15, find: 'aria-label="Post, Removed under the platform&#x27;s rules — set how it relates"', tag: "button" },
    { n: 16, find: 'aria-label="Remove this citation: Post, Removed under the platform&#x27;s rules"', tag: "button" },
    { n: 17, find: 'aria-label="Undo withdrawing #coastroad"', tag: "button" },
    { n: 18, find: 'aria-label="Undo withdrawing Tide tables and the third headland — @juno"', tag: "button" },
    // Round 53 act 2: the `recrop-failed` line's Retry and the gate's come
    // first in the markup, one act; the line's Undo after them.
    { n: 22, find: ">Retry</button>", tag: "button" },
    { n: 22, find: ">Retry</button>", tag: "button", skip: 1 },
    { n: 23, find: ">Undo</button>", tag: "button" },
    // The `fault` chip's two answers (round 51): one Retry, one act, the next free number.
    { n: 20, find: ">Retry</button>", tag: "button", skip: 2 },
    { n: 20, find: ">Retry</button>", tag: "button", skip: 3 },
    // The `fault` chip's `bug` (round 74): `SealFaultBug`'s three ways out,
    // the next free numbers, as `ReplySeal` numbers its own.
    { n: 24, find: ">Try again</button>", tag: "button" },
    { n: 25, find: ">Report a problem</button>", tag: "button" },
    { n: 26, find: ">Discard the edit</button>", tag: "button" },
    // The `tag` chip's `several` and the `part` chip's `both-refused` (jakob
    // 2026-12-29, points 7 and 8): their counts, and the line's Remove them.
    { n: 11, find: "signing 6 things", tag: "button" },
    { n: 11, find: "signing 2 things", tag: "button" },
    { n: 27, find: ">Remove them</button>", tag: "button" },
  ],
  CommentEditActs: [
    { n: 1, find: ">Done</button>", tag: "button" },
    { n: 2, find: 'class="cg-scrim-in"', tag: "div" },
    // The sheet's ? (round 46, question 12).
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
  ],
  ReplyPictures: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button", all: true },
    { n: 4, find: "almost catches it.", tag: "p" },
    { n: 5, find: 'aria-label="Remove this picture"', tag: "button", all: true },
    { n: 6, find: ">Describe the pictures</button>", tag: "button" },
    { n: 7, find: "+ Add pictures · 2 of 4", tag: "button" },
    // The failed picture's line (the `upload` chip, jakob 2026-10-05, P17),
    // and the refused one's `Remove it` alone (round 52).
    { n: 8, find: ">Retry</button>", tag: "button" },
    { n: 9, find: ">Remove it</button>", tag: "button", all: true },
  ],
  ReplyVideo: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: "if the light comes through at all.", tag: "p" },
    { n: 5, find: 'aria-label="Remove this video"', tag: "button" },
    { n: 6, find: ">Describe the video</button>", tag: "button" },
    // The `cover` chip draws the row once per value (round 52 act 3).
    { n: 7, find: 'class="cg-cover-frame"', tag: "div", all: true },
    { n: 8, find: 'class="cg-cover-own"', tag: "div", all: true },
    // The `batch` chip's second clip, refused (round 27): its one way out.
    { n: 9, find: ">Remove it</button>", tag: "button" },
    // The cover's tile beside the clip (round 52 act 3): the dashed door, or the chosen cover's.
    { n: 10, find: ">Add a cover</span>", tag: "button" },
    { n: 10, find: 'aria-label="Change the cover"', tag: "button", all: true },
  ],
  ReplyMediaErrors: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: "the ones that survived.", tag: "p" },
    { n: 5, find: ">Remove it</button>", tag: "button", all: true },
    { n: 6, find: "+ Add pictures · 4 of 4</button>", tag: "button" },
    { n: 7, find: 'aria-label="Remove this picture"', tag: "button", all: true },
    { n: 8, find: ">Describe the pictures</button>", tag: "button" },
  ],
  // The comment's square crop (round 52): CoverCrop's stage and ComposeCrop's strip.
  ReplyCrop: [
    { n: 1, find: 'aria-label="{{backLabel}}"', tag: "a" },
    { n: 2, find: 'aria-label="{{leaveLabel}}"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: "transform:scale(1.15)", tag: "div" },
    { n: 5, find: 'data-field="Zoom"', tag: "div", all: true },
    { n: 6, find: "position:relative;width:48px", tag: "div", all: true },
    // The `held` chip's `failed`: the picture asked for again.
    { n: 7, find: ">Retry</button>", tag: "button" },
  ],
  ReplyPicturesWeb: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: "almost catches it.", tag: "p" },
    { n: 5, find: 'aria-label="Remove this picture"', tag: "button" },
    { n: 6, find: ">Describe the pictures</button>", tag: "button" },
    { n: 7, find: "+ Add pictures · 2 of 4", tag: "button" },
    { n: 8, find: "…or drop pictures or a video here.", tag: "span" },
  ],
});

// The Compose page's boards. The sheet boards are scanExempt; only the sheet
// layer and its scrim are stamped.
Object.assign(FLOW_MARKERS, {
  ReferencePicker: [
    { n: 1, find: 'aria-label="Back to the post"', tag: "a" },
    { n: 2, find: 'aria-label="Citing"', tag: "button" },
    { n: 3, find: ">salt<", tag: "div" },
    { n: 4, find: 'what the search shows"', tag: "button" },
    { n: 5, find: ">Sal Torres<", tag: "button" },
    { n: 6, find: ">Done</button>", tag: "button" },
    // The staged section's × (the closing batch, 2026-10-01), appended so no
    // via renumbers.
    { n: 7, find: 'aria-label="Remove Salt maps of the coast road"', tag: "button", all: true },
    // The `filter` state's kinds-only sheet (seam 248, GAP A), appended: the
    // kind chips share one via, as `ExploreFilter`'s do, then the foot's pair
    // and the scrim.
    { n: 8, find: 'role="switch"', tag: "button", all: true },
    { n: 9, find: 'data-node="referencePicker.filterSheet.foot.reset"', tag: "button" },
    { n: 10, find: 'data-node="referencePicker.filterSheet.foot.done"', tag: "button" },
    { n: 11, find: 'class="cg-scrim-in"', tag: "div" },
    // The `fault` state's Retry (round 25, the fault family), appended.
    { n: 12, find: 'data-node="referencePicker.fault.retry"', tag: "button" },
    // Round 31: the staged rows past the first, the × of each one via 7's
    // edge, and the door under the three, appended.
    { n: 7, find: 'aria-label="Remove First try at a rubbing"', tag: "button" },
    { n: 7, find: 'aria-label="Remove Kel Moreau"', tag: "button" },
    { n: 7, find: 'aria-label="Remove Nadia Rask"', tag: "button" },
    { n: 7, find: 'aria-label="Remove Salome Ward"', tag: "button" },
    { n: 7, find: 'aria-label="Remove Ines Salas"', tag: "button" },
    { n: 13, find: ">Show all</button>", tag: "button", all: true },
  ],
  /* A reference row per V1.0 kind, each its own edge to its own board (readme
     §13, the V1.0 scope cut): the person, the posts, the comment, numbered in
     reading order, the scrim last. */
  RefsSheet: [
    { n: 1, find: ">photography<", tag: "button" },
    { n: 1, find: ">coastroad<", tag: "button" },
    { n: 2, find: ">Mira Voss<", tag: "button" },
    { n: 3, find: ">Salt maps of the coast road<", tag: "button" },
    { n: 3, find: ">Low tide at six tomorrow, anyone walking the flats?<", tag: "button" },
    // The `target` chip's removed rows stay doors (jakob 2026-12-09, hand test H1).
    { n: 3, find: ">Removed by its author<", tag: "button" },
    { n: 3, find: ">Removed under the platform&#x27;s rules<", tag: "button" },
    { n: 4, find: ">That stretch after the second bend…<", tag: "button" },
    { n: 5, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  RemoveMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Edit</button>", tag: "button" },
    { n: 3, find: ">Mark as sensitive</button>", tag: "button" },
    { n: 4, find: ">Remove</button>", tag: "button" },
    { n: 5, find: ">License terms</button>", tag: "button" },
    { n: 6, find: 'class="cg-scrim-in"', tag: "div" },
    // Citing arrived after this sheet was numbered and took the next free
    // number rather than the second one it reads at — the settings page's
    // rule, for its reason: the badge is an identity, not a position.
    { n: 7, find: ">Cite in a new post</button>", tag: "button" },
    ...postReadingMarks(8),
  ],
  // The menus round: four sheet boards, one per surface a ⋮ opens on. Each is
  // scanExempt, so only the sheet's own rows and its scrim carry numbers, and
  // the numbers run in the order the rows are read.
  ReaderPostMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Cite in a new post</button>", tag: "button" },
    { n: 3, find: ">Hide @ada</button>", tag: "button" },
    { n: 4, find: ">License terms</button>", tag: "button" },
    { n: 5, find: 'class="cg-scrim-in"', tag: "div" },
    // Report arrived at the sheet tail (ruling 75) and takes the next free
    // number — the badge is an identity, not a position.
    { n: 6, find: ">Report</button>", tag: "button" },
    ...postReadingMarks(7),
  ],
  // The same sheet on a phone too narrow for four actions: share has moved in
  // from the action row and leads, so every number below it shifts by one.
  ReaderPostMenuNarrow: [
    { n: 1, find: ">Share this post</button>", tag: "button" },
    { n: 2, find: ">Save</button>", tag: "button" },
    { n: 3, find: ">Cite in a new post</button>", tag: "button" },
    { n: 4, find: ">Hide @ada</button>", tag: "button" },
    { n: 5, find: ">License terms</button>", tag: "button" },
    { n: 6, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 7, find: ">Report</button>", tag: "button" },
    ...postReadingMarks(8),
  ],
  // The feed's own menu state (ruling 84): the same sheet on its second host,
  // scanExempt like the detail's, numbered as ReaderPostMenu numbers it.
  FeedPostMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Cite in a new post</button>", tag: "button" },
    { n: 3, find: ">Hide @ada</button>", tag: "button" },
    { n: 4, find: ">License terms</button>", tag: "button" },
    { n: 5, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 6, find: ">Report</button>", tag: "button" },
    ...postReadingMarks(7),
  ],
  // The own menu off the detail (seam 248, RM-G9): `RemoveMenu`'s sheet on the
  // feed, scanExempt like it, numbered as it numbers its rows; the confirm on
  // the same host numbered as `RemoveConfirm`. The removed card is an
  // exemplar of the feed's shell: only its own controls carry numbers.
  FeedPostMenuOwn: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Edit</button>", tag: "button" },
    { n: 3, find: ">Mark as sensitive</button>", tag: "button" },
    { n: 4, find: ">Remove</button>", tag: "button" },
    { n: 5, find: ">License terms</button>", tag: "button" },
    { n: 6, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 7, find: ">Cite in a new post</button>", tag: "button" },
    ...postReadingMarks(8),
  ],
  // The host-card menus (round 36, backlog 149): each host's sheet numbered as
  // the feed's or the detail's numbers the same sheet — the badge is an
  // identity, not a position — scanExempt like every menu board.
  // Round 41 (M1): the `author` chip's hidden copy of the hide row, at 9 since
  // round 49 gave 7 and 8 to the two readings every reader menu numbers so.
  HistoryPostMenu: [...readerMenuMarks(">Save</button>", ">Hide @ada</button>"), { n: 9, find: ">Unhide @ada</button>", tag: "button" }],
  // A hidden person's profile card in History (round 41, M1): `FeedProfileMenu`'s
  // numbers, the hide row reading Unhide.
  HistoryProfileMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Mention in a new post</button>", tag: "button" },
    { n: 3, find: ">Unhide @mira</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 5, find: ">Report</button>", tag: "button" },
  ],
  SavedPostMenu: readerMenuMarks(">Unsave</button>", ">Hide @ada</button>"),
  TagPageMenu: readerMenuMarks(">Save</button>", ">Hide @tobias</button>"),
  ProfilePostsMenu: readerMenuMarks(">Save</button>", ">Hide @ada</button>"),
  HistoryPostMenuOwn: ownPostMenuMarks,
  ProfilePostsMenuOwn: ownPostMenuMarks,
  // Round 51: the `author` chip's hidden copy of the hide row at 9, as on
  // `HistoryPostMenu`.
  HistoryCommentMenu: [...commentMenuMarks(">Save</button>", ">Hide @tobias</button>"), { n: 9, find: ">Unhide @tobias</button>", tag: "button" }],
  SavedCommentMenu: commentMenuMarks(">Unsave</button>", ">Hide @tobias</button>"),
  ProfileCommentsMenu: commentMenuMarks(">Save</button>", ">Hide @ada</button>"),
  // A removed comment's menu on the profile (round 46, point C): the same rows.
  ProfileCommentsRemovedMenu: commentMenuMarks(">Save</button>", ">Hide @ada</button>"),
  HistoryCommentMenuOwn: ownCommentMenuMarks,
  // Round 48 (seam 320-14): the feed's comment card menus and your own comment in Saved.
  FeedCommentMenu: commentMenuMarks(">Save</button>", ">Hide @tobias</button>"),
  FeedCommentMenuOwn: ownCommentMenuMarks,
  SavedCommentMenuOwn: [{ n: 1, find: ">Unsave</button>", tag: "button" }, ...ownCommentMenuMarks.filter((m) => m.n !== 1)],
  ProfileCommentsMenuOwn: ownCommentMenuMarks,
  // Round 55 (backlog 223): the menu hosts the sidecars named and no board
  // drew, each numbered as its twin numbers the same sheet.
  SavedPostMenuOwn: [{ n: 1, find: ">Unsave</button>", tag: "button" }, ...ownPostMenuMarks.filter((m) => m.n !== 1)],
  TagPageMenuOwn: ownPostMenuMarks,
  SavedProfileMenu: [
    { n: 1, find: ">Unsave</button>", tag: "button" },
    { n: 2, find: ">Mention in a new post</button>", tag: "button" },
    { n: 3, find: ">Hide @mira</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 5, find: ">Report</button>", tag: "button" },
  ],
  // The deleted account's card: `FeedProfileMenu`'s numbers, Mention gone.
  FeedProfileDeletedMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 3, find: ">Hide this account</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 5, find: ">Report</button>", tag: "button" },
  ],
  HistoryRemovedMenu: removedMenuMarks(">Save</button>"),
  SavedRemovedMenu: removedMenuMarks(">Unsave</button>"),
  HistoryRemovedMenuOwn: ownRemovedMenuMarks(">Save</button>"),
  SavedRemovedMenuOwn: ownRemovedMenuMarks(">Unsave</button>"),
  ProfilePostsRemovedMenuOwn: ownRemovedMenuMarks(">Save</button>"),
  HistoryCommentRemovedMenuOwn: ownRemovedCommentMenuMarks,
  ProfileCommentsRemovedMenuOwn: ownRemovedCommentMenuMarks,
  // Round 57 (backlog 223 and 275): each numbered as its host's twin numbers
  // the same sheet.
  ProfilePostsRemovedMenu: readerMenuMarks(">Save</button>", ">Hide @ada</button>"),
  TagPageRemovedMenu: readerMenuMarks(">Save</button>", ">Hide @tobias</button>"),
  TagPageRemovedMenuOwn: ownRemovedMenuMarks(">Save</button>"),
  // Round 60 (backlog 284): a tagged comment's four menus, each numbered as
  // its profile twin numbers the same sheet.
  TagPageCommentMenu: commentMenuMarks(">Save</button>", ">Hide @ada</button>"),
  TagPageCommentMenuOwn: ownCommentMenuMarks,
  TagPageCommentRemovedMenu: commentMenuMarks(">Save</button>", ">Hide @ada</button>"),
  TagPageCommentRemovedMenuOwn: ownRemovedCommentMenuMarks,
  ProfileDeletedPostMenu: readerMenuMarks(">Save</button>", ">Hide this account</button>"),
  ProfileDeletedRemovedMenu: readerMenuMarks(">Save</button>", ">Hide this account</button>"),
  // The profile card's menu (round 36, H2): `ProfileMenu`'s rows less Share,
  // Report at the tail.
  FeedProfileMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Mention in a new post</button>", tag: "button" },
    { n: 3, find: ">Hide @mira</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 5, find: ">Report</button>", tag: "button" },
  ],
  // A removed post's card, its menu open (jakob 2026-11-12, the re-ask's
  // eleventh): the reader's post menu whole, License terms kept — scanExempt like
  // every menu board.
  FeedRemovedMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Cite in a new post</button>", tag: "button" },
    { n: 3, find: ">Hide @ada</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 5, find: ">Report</button>", tag: "button" },
    { n: 6, find: ">License terms</button>", tag: "button" },
    ...postReadingMarks(7),
  ],
  // Your own removed post's menu open (round 46, question 18).
  FeedRemovedMenuOwn: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Cite in a new post</button>", tag: "button" },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 5, find: ">License terms</button>", tag: "button" },
    ...postReadingMarks(6),
  ],
  FeedRemoveConfirm: [
    { n: 1, find: ">Remove</button>", tag: "button" },
    { n: 2, find: ">Keep it</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
    // The `closedFailed` line under the card (round 74): its Retry, the
    // first in the markup (the failed dialog's Retry stands after the feed).
    { n: 4, find: ">Retry</button>", tag: "button" },
  ],
  FeedRemoved: [
    { n: 1, find: '<a href="/u/sol', tag: "a" },
    { n: 2, find: 'aria-label="Your opinion on this post', tag: "button" },
    { n: 3, find: ">Feed score</span>", tag: "button" },
    { n: 4, find: 'aria-label="2 comments"', tag: "button" },
    { n: 5, find: 'aria-label="Share ', tag: "button" },
    // Your removed post keeps its menu (round 46, question 18).
    { n: 6, find: 'aria-label="More on this post"', tag: "button" },
  ],
  // The feed-hosted report confirm and license sheet (FC-G10): scanExempt
  // like the detail's, numbered as ReportConfirm and PostLicense number them.
  FeedReportConfirm: [
    { n: 1, find: ">Report</button>", tag: "button" },
    { n: 2, find: ">Cancel</button>", tag: "button", all: true },
    // Round 51 act 2: the `answer` chip's failed sheets, Report reading Retry — one act.
    { n: 1, find: ">Retry</button>", tag: "button", all: true },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  FeedPostLicense: [{ n: 1, find: 'class="cg-scrim-in"', tag: "div" }],
  // The report confirm (ruling 75): scanExempt like every menu board, so the
  // sheet's own pair and its scrim are all that carries numbers.
  ReportConfirm: [
    { n: 1, find: ">Report</button>", tag: "button" },
    { n: 2, find: ">Cancel</button>", tag: "button", all: true },
    // Round 51 act 2: the `answer` chip's failed sheets, Report reading Retry — one act.
    { n: 1, find: ">Retry</button>", tag: "button", all: true },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  // TWO WASHES on this board — the thread's, and the menu's stacked over the
  // thread it dims — and both take the same number: the edge is "tap outside",
  // and outside the menu is the whole screen.
  CommentMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Cite in a new post</button>", tag: "button" },
    { n: 3, find: ">License terms</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div", all: true },
    { n: 5, find: ">Opinions on this</button>", tag: "button" },
    { n: 6, find: ">Cited by</button>", tag: "button" },
    { n: 7, find: ">Report</button>", tag: "button" },
    { n: 8, find: ">Hide @tobias</button>", tag: "button" },
    { n: 9, find: ">Undo</button>", tag: "button" },
  ],
  // Your own comment's menu (the comment-removal round): CommentMenu's rows
  // keep their numbers — the badge is an identity, not a position — and
  // Remove takes the next free one.
  CommentMenuOwn: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Cite in a new post</button>", tag: "button" },
    { n: 3, find: ">License terms</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div", all: true },
    { n: 5, find: ">Opinions on this</button>", tag: "button" },
    { n: 6, find: ">Cited by</button>", tag: "button" },
    { n: 7, find: ">Remove</button>", tag: "button" },
    // Edit (round 41, jakob 2026-11-11): a row in the menu, never on the card.
    { n: 8, find: ">Edit</button>", tag: "button" },
  ],
  // Another's removed comment's menu (round 57): CommentMenu's numbers, row for row.
  CommentRemovedOtherMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Cite in a new post</button>", tag: "button" },
    { n: 3, find: ">License terms</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div", all: true },
    { n: 5, find: ">Opinions on this</button>", tag: "button" },
    { n: 6, find: ">Cited by</button>", tag: "button" },
    { n: 7, find: ">Report</button>", tag: "button" },
    { n: 8, find: ">Hide @tobias</button>", tag: "button" },
  ],
  // Your removed comment's menu (round 46, jakob 2026-11-13, point C): CommentMenuOwn's numbers, Edit and Remove gone.
  CommentRemovedMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Cite in a new post</button>", tag: "button" },
    { n: 3, find: ">License terms</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div", all: true },
    { n: 5, find: ">Opinions on this</button>", tag: "button" },
    { n: 6, find: ">Cited by</button>", tag: "button" },
  ],
  ProfileMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Mention in a new post</button>", tag: "button" },
    { n: 3, find: ">Share this profile</button>", tag: "button" },
    { n: 4, find: ">Hide @ada</button>", tag: "button" },
    { n: 5, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 6, find: ">Report</button>", tag: "button" },
  ],
  // A deleted account's menu: the master's rows minus Mention, which stages a
  // Reference at a person and has no handle left to spell.
  ProfileDeletedMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Share this profile</button>", tag: "button" },
    { n: 3, find: ">Hide this account</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 5, find: ">Report</button>", tag: "button" },
  ],
  // Your own profile's menu (the private-viewer-state round): the two private
  // lists and the share row, over the page they belong to.
  ProfileOwnMenu: [
    { n: 1, find: ">Saved</button>", tag: "button" },
    { n: 2, find: ">History</button>", tag: "button" },
    { n: 3, find: ">Share your profile</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  // The license sheet, over the post and over the thread. Both are scanExempt:
  // the terms are a block to read, not a set of controls, so the only thing
  // either board wires is the wash that drops the sheet. CommentLicense has two
  // — the thread's and the sheet's stacked over it — and they take the same
  // number, as on CommentMenu: outside the sheet is outside it.
  PostLicense: [{ n: 1, find: 'class="cg-scrim-in"', tag: "div" }],
  CommentLicense: [{ n: 1, find: 'class="cg-scrim-in"', tag: "div", all: true }],
  ComposeCited: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'data-field="Title"', tag: "div" },
    { n: 4, find: "+ Add a tag", tag: "button" },
    { n: 5, find: 'aria-label="Remove The long way home', tag: "button" },
    { n: 6, find: "+ Cite something", tag: "button" },
    { n: 7, find: ">Next</button>", tag: "button" },
    { n: 8, find: "aria-label=\"The long way home — @ada — set how it relates\"", tag: "button" },
  ],
  ComposeDetails: composeDetails,
  ComposeDetailsCaps: composeDetails,
  // The stage with its media already published: the stage's own numbers, and
  // the marker's door under the media row as the next free one.
  ComposeDetailsReused: [
    ...composeDetails,
    { n: 14, find: ">Already in your post from 12 September.</button>", tag: "button" },
  ],
  // The words path's details: the picture stage's controls minus the media
  // row, the describe row and the Description, numbered in reading order.
  ComposeDetailsWords: [
    { n: 9, find: "aria-label=\"#fieldnotes — set how it relates\"", tag: "button" },
    { n: 9, find: "aria-label=\"#coastroad — set how it relates\"", tag: "button" },
    { n: 10, find: "aria-label=\"The long way home — @ada — set how it relates\"", tag: "button" },
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'data-field="Title"', tag: "div" },
    { n: 4, find: 'aria-label="Remove #fieldnotes"', tag: "button" },
    { n: 4, find: 'aria-label="Remove #coastroad"', tag: "button" },
    { n: 5, find: "+ Add a tag", tag: "button" },
    { n: 6, find: 'aria-label="Remove The long way home', tag: "button" },
    { n: 7, find: "+ Cite something", tag: "button" },
    { n: 8, find: ">Next</button>", tag: "button" },
  ],
  RemoveConfirm: [
    { n: 1, find: ">Remove</button>", tag: "button" },
    { n: 2, find: ">Keep it</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
    // The `closedFailed` line in the card's slot (round 83 part g): its Retry,
    // the first in the markup (the failed dialog's Retry stands after the post).
    { n: 4, find: ">Retry</button>", tag: "button" },
  ],
  // The same dialog at comment scale, over the thread (the comment-removal
  // round): the post's numbers, because it is the post's dialog. The thread
  // beneath is wired on `ReplyEntry`.
  CommentRemoveConfirm: [
    { n: 1, find: ">Remove</button>", tag: "button" },
    { n: 2, find: ">Keep it</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  Removed: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: '<a href="/u/', tag: "a", all: true },
    { n: 3, find: 'aria-label="Give your opinion on this post"', tag: "button", all: true },
    { n: 3, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 4, find: ">Feed score</span>", tag: "button", all: true },
    { n: 5, find: 'aria-label="2 comments"', tag: "button" },
    ...nav(6),
    // Your removed post keeps its menu (round 46, question 18).
    { n: 12, find: 'aria-label="More on this post"', tag: "button" },
  ],
  // Another's removed post in detail (round 46): Removed's numbers, its menu at 12.
  RemovedOther: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: '<a href="/u/', tag: "a", all: true },
    { n: 3, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 3, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 4, find: ">Feed score</span>", tag: "button", all: true },
    { n: 5, find: 'aria-label="3 comments"', tag: "button" },
    ...nav(6),
    { n: 11, find: 'aria-label="Share this post"', tag: "button" },
    { n: 12, find: 'aria-label="More on this post"', tag: "button" },
  ],
  ComposeLanded: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 3, find: '<a href="/u/', tag: "a", all: true },
    { n: 4, find: "scroll-snap-type:x mandatory", tag: "div" },
    { n: 5, find: 'aria-label="Tags and references"', tag: "button" },
    { n: 6, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 6, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 7, find: ">Feed score</span>", tag: "button", all: true },
    { n: 8, find: 'aria-label="0 comments"', tag: "button" },
    ...nav(9),
  ],
  ComposeExpired: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    { n: 2, find: ">Dismiss</button>", tag: "button" },
    { n: 3, find: ">Open the draft</button>", tag: "button" },
    { n: 4, find: '<a href="/u/', tag: "a", all: true },
    { n: 5, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 6, find: 'src="post-photo.jpg"', tag: "div" },
    { n: 7, find: ">More</button>", tag: "button" },
    { n: 8, find: '<a href="/t/', tag: "a", all: true },
    { n: 9, find: ">· 1 reference<", tag: "button" },
    { n: 10, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 10, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 11, find: ">Feed score</span>", tag: "button", all: true },
    { n: 12, find: 'aria-label="3 comments"', tag: "button" },
    ...nav(13),
  ],
});

// The compose wizard's LEGACY BOARDS, converted (the conformance round): ten
// boards that were hand-authored `.dc.html` with no source behind them now
// render from `screens/`, so their inline `data-flow` stamps become markers
// here. Same numbers, same elements, same edges — only the authorship moved.
// The seal's three sheet boards are scanExempt; only the sheet layer and its
// scrim are stamped, and the seal beneath them is inert in those states.
Object.assign(FLOW_MARKERS, {
  ComposeWords: composeWords("1px solid var(--border-field)"),
  ComposeWordsCaps: composeWords("1px solid var(--error)"),
  ComposePick: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: ">Write words instead</button>", tag: "button" },
    { n: 5, find: ">Show all</button>", tag: "button" },
    { n: 7, find: 'aria-label="Remove this picture"', tag: "button", all: true },
    // The region's one button, the platform's own picker (round 89).
    { n: 8, find: ">Choose from your gallery</button>", tag: "button" },
  ],
  ComposeCrop: [
    // The `opener` chip names both (round 52 act 3).
    { n: 1, find: 'aria-label="{{backLabel}}"', tag: "a" },
    { n: 2, find: 'aria-label="{{leaveLabel}}"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    // The `shape` chip draws the chips once per value (round 44): every copy.
    { n: 4, find: ">Tall 4:5</button>", tag: "button", all: true },
    { n: 4, find: ">Square 1:1</button>", tag: "button", all: true },
    { n: 4, find: ">Wide 1.91:1</button>", tag: "button", all: true },
    { n: 5, find: "transform:scale(1.15)", tag: "div" },
    { n: 6, find: "position:relative;width:48px", tag: "div", all: true },
    { n: 7, find: 'data-field="Zoom"', tag: "div", all: true },
    // The `held` chip's `failed`: the picture asked for again.
    { n: 8, find: ">Retry</button>", tag: "button" },
  ],
  // The same crop in a short, wide window (round 52): ComposeCrop's marks.
  ComposeCropShort: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: ">Tall 4:5</button>", tag: "button", all: true },
    { n: 4, find: ">Square 1:1</button>", tag: "button", all: true },
    { n: 4, find: ">Wide 1.91:1</button>", tag: "button", all: true },
    { n: 5, find: "transform:scale(1.15)", tag: "div" },
    { n: 6, find: "position:relative;width:48px", tag: "div", all: true },
    { n: 7, find: 'data-field="Zoom"', tag: "div" },
  ],
  ComposeCover: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    // The `cover` chip draws the preview and the strip once per value (round 52).
    { n: 3, find: "transform:translate(-50%, -50%)", tag: "span", all: true },
    { n: 4, find: 'class="cg-cover-frame"', tag: "div", all: true },
    { n: 5, find: 'class="cg-cover-own"', tag: "div", all: true },
    { n: 6, find: ">Next</button>", tag: "button" },
  ],
  ComposeCoverPlaying: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'aria-label="Pause"', tag: "button" },
    { n: 4, find: 'aria-label="Back ten seconds"', tag: "button" },
    { n: 4, find: 'aria-label="Forward ten seconds"', tag: "button" },
    { n: 5, find: 'aria-label="Seek"', tag: "div" },
    { n: 6, find: 'aria-label="Turn sound on"', tag: "button" },
    { n: 7, find: 'class="cg-cover-frame"', tag: "div", all: true },
    { n: 8, find: 'class="cg-cover-own"', tag: "div" },
    { n: 9, find: ">Next</button>", tag: "button" },
  ],
  ComposeDraft: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: ">Discard</button>", tag: "button" },
    { n: 4, find: ">Continue</button>", tag: "button" },
    /* The region's shield (the re-review, 2026-09-15; the region since round
       89): one control over a region that is out of reach, so a tap on it
       reaches the discard instead of nothing. The dimmed button beneath the
       shield wears the shield's number: a tap there lands on the shield. */
    { n: 5, find: 'aria-label="Answer your draft before starting a new post"', tag: "button" },
    { n: 5, find: ">Choose from your gallery</button>", tag: "button" },
  ],
  /* The same stage with the shield's answer raised. Only the DIALOG's pair is
     stamped — the body beneath the scrim is inert and every one of its controls
     is wired on `ComposeDraft`. Its words carry their object for the reason the
     board gives: a bare `Discard` already stands, inert, behind the wash. */
  ComposeDraftDiscard: [
    { n: 1, find: ">Discard it</button>", tag: "button" },
    { n: 2, find: ">Keep the draft</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  /* The body fork's ask over the words stage (ruling 14). Only the dialog's
     pair is stamped — the stage beneath the scrim is inert and every one of
     its controls is wired on `ComposeWords`. */
  ComposeBodyDiscard: [
    { n: 1, find: ">Keep them</button>", tag: "button" },
    { n: 2, find: ">Discard</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  ComposeSeal: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: ">Change</button>", tag: "button" },
    { n: 5, find: ">Adjust</button>", tag: "button" },
    { n: 6, find: ">Mark</button>", tag: "button" },
    // The foot is drawn once per `state` value (round 49, backlog 220): rest's
    // and tag-refused's copies carry the same two numbers.
    { n: 7, find: ">Sign and publish</button>", tag: "button", all: true },
    { n: 8, find: ">Back</button>", tag: "button", all: true },
    { n: 7, find: ">Signing and publishing…</button>", tag: "button" },
    { n: 8, find: ">Close</button>", tag: "button" },
    // The `state` chip's `tag-refused` (round 30): the unlanded tag's line.
    { n: 9, find: ">Remove it</button>", tag: "button" },
  ],
  // The seal at more than one staged citation (item 70): `ComposeSeal`'s own
  // eight controls, and the References row that has become a door.
  ComposeSealCited: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: ">Change</button>", tag: "button" },
    { n: 5, find: ">Adjust</button>", tag: "button" },
    { n: 6, find: ">Mark</button>", tag: "button" },
    { n: 7, find: ">Sign and publish</button>", tag: "button" },
    { n: 8, find: ">Back</button>", tag: "button" },
    { n: 9, find: 'aria-label="Manage the 3 citations"', tag: "button" },
  ],
  // The seal at more tags than the row holds (jakob 2026-09-15): the same
  // eight controls, and the Tags row that has become a door — the References
  // row beside it is the single reading, which carries no control of its own.
  ComposeSealTagged: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: ">Change</button>", tag: "button" },
    { n: 5, find: ">Adjust</button>", tag: "button" },
    { n: 6, find: ">Mark</button>", tag: "button" },
    { n: 7, find: ">Sign and publish</button>", tag: "button" },
    { n: 8, find: ">Back</button>", tag: "button" },
    { n: 9, find: 'aria-label="Manage the 7 tags"', tag: "button" },
  ],
  // What that door opens. The board is scanExempt, so only the sheet's own
  // controls and its scrim carry numbers; the three rows' name-buttons share
  // one number and their ×s another, one edge covering each control.
  ComposeCitations: [
    { n: 1, find: 'aria-label="The long way home — @ada — set how it relates"', tag: "button" },
    { n: 1, find: 'aria-label="Mira Voss — set how it relates"', tag: "button" },
    { n: 1, find: 'aria-label="Tide tables and the third headland — @juno — set how it relates"', tag: "button" },
    { n: 2, find: 'aria-label="Remove The long way home — @ada"', tag: "button" },
    { n: 2, find: 'aria-label="Remove Mira Voss"', tag: "button" },
    { n: 2, find: 'aria-label="Remove Tide tables and the third headland — @juno"', tag: "button" },
    { n: 3, find: ">Done</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  // The tags door's twin of the sheet above (item 95). scanExempt likewise, so
  // only the sheet's own controls and its scrim carry numbers; the seven pills'
  // name-buttons share one number and their ×s another, one edge covering each
  // control — `ComposeCitations`' rule, arriving at the row above it.
  ComposeTags: [
    { n: 1, find: "— set how it relates\"", tag: "button", all: true },
    { n: 2, find: 'aria-label="Remove #', tag: "button", all: true },
    { n: 3, find: ">Done</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  // Round 31: the pickers' Show all sheets, `ComposeTags` and
  // `ComposeCitations` over the picker. scanExempt likewise: only the sheet's
  // controls and its scrim are numbered; `skip` steps over the picker
  // beneath, whose staged ×s (eight on the tag picker, nine on the citation
  // picker, every state's copy) and Done come first in the markup.
  TagPickerShowAll: [
    { n: 1, find: "— set how it relates\"", tag: "button", all: true },
    { n: 2, find: 'aria-label="Remove #', tag: "button", all: true },
    { n: 3, find: ">Done</button>", tag: "button", skip: 1 },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  ReferencePickerShowAll: [
    { n: 1, find: "— set how it relates\"", tag: "button", all: true },
    { n: 2, find: 'aria-label="Remove ', tag: "button", all: true, skip: 9 },
    { n: 3, find: ">Done</button>", tag: "button", skip: 1 },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
  ],  ComposeKeyAbsent: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: ">Change</button>", tag: "button" },
    { n: 4, find: 'aria-label="Your key"', tag: "button" },
    { n: 5, find: ">Restore the key</button>", tag: "button" },
    { n: 6, find: ">Keep the draft, restore later</button>", tag: "button" },
    // The header's "?" beside the notice's (the stopper exception, A3 of the
    // 2026-10-01 night round), appended so no via renumbers.
    { n: 7, find: 'aria-label="How signing works"', tag: "button" },
  ],
  ComposeLicense: [
    { n: 1, find: 'aria-label="License"', tag: "button" },
    { n: 2, find: 'data-axis="credit"', tag: "label", all: true },
    { n: 3, find: 'data-axis="record"', tag: "label", all: true },
    { n: 4, find: ">Done</button>", tag: "button" },
    { n: 5, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  ComposeSensitive: [
    { n: 1, find: 'aria-label="Sensitive"', tag: "button" },
    { n: 2, find: 'role="switch"', tag: "button" },
    { n: 3, find: 'data-field="Why?"', tag: "div" },
    { n: 4, find: ">Done</button>", tag: "button" },
    { n: 5, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  ComposePad: [
    { n: 1, find: 'aria-label="Your backing on your post"', tag: "button" },
    { n: 2, find: 'aria-label="Backing pad', tag: "div" },
    { n: 2, find: ">Set an exact value for your backing</button>", tag: "button" },
    { n: 3, find: ">Cancel</button>", tag: "button" },
    { n: 4, find: ">Set</button>", tag: "button" },
    { n: 5, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  // The one-axis pad over a post edit (jakob 2026-10-16, PR-101) —
  // `ComposePad`'s five numbers, the edit beneath inert under the wash, and
  // the walk-back that parks the pick at the raw sum's opposite.
  EditPad: [
    { n: 1, find: 'aria-label="Your backing on your post"', tag: "button" },
    { n: 2, find: 'aria-label="Backing pad for your own post"', tag: "div" },
    { n: 2, find: ">Set an exact value for your backing</button>", tag: "button" },
    { n: 3, find: ">Cancel</button>", tag: "button" },
    { n: 4, find: ">Set</button>", tag: "button" },
    { n: 5, find: "background:var(--scrim-dialog)", tag: "div" },
    { n: 6, find: ">Walk it all back</button>", tag: "button" },
  ],
});

// The Media page.
Object.assign(FLOW_MARKERS, {
  FeedGallery: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    { n: 2, find: '<a href="/u/', tag: "a", all: true },
    { n: 3, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 4, find: "scroll-snap-type:x mandatory", tag: "div" },
    { n: 5, find: ">More</button>", tag: "button" },
    { n: 6, find: '<a href="/t/', tag: "a", all: true },
    { n: 7, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 7, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 8, find: ">Feed score</span>", tag: "button", all: true },
    { n: 9, find: 'aria-label="2 comments"', tag: "button" },
    { n: 9, find: 'aria-label="1 comment"', tag: "button" },
    ...nav(10),
  ],
  ComposePicked: [
    { n: 1, find: "cursor:grab", tag: "button", all: true },
    { n: 2, find: ">Describe</button>", tag: "button", all: true },
    { n: 3, find: 'aria-label="Remove the cover"', tag: "button" },
    { n: 3, find: 'aria-label="Remove picture ', tag: "button", all: true },
    { n: 4, find: ">Done</button>", tag: "button" },
    { n: 5, find: "background:var(--scrim-dialog)", tag: "div" },
    { n: 6, find: ">Make it the cover</button>", tag: "button", all: true },
  ],
  ComposePickedErrors: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: ">Write words instead</button>", tag: "button" },
    { n: 5, find: ">Show all</button>", tag: "button" },
    { n: 6, find: 'aria-label="Remove this picture"', tag: "button", all: true },
    { n: 7, find: ">Remove it</button>", tag: "button", all: true },
    { n: 8, find: ">Choose from your gallery</button>", tag: "button" },
  ],
  ComposeDescribe: [
    { n: 1, find: 'aria-label="Describing pictures"', tag: "button" },
    { n: 2, find: 'data-field="What&#x27;s in the picture"', tag: "div" },
    { n: 3, find: ">Done</button>", tag: "button" },
    { n: 4, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  ComposeDescribeVideo: [
    { n: 1, find: 'aria-label="Describing pictures"', tag: "button" },
    { n: 2, find: 'data-field="What&#x27;s in the video"', tag: "div" },
    { n: 3, find: ">Done</button>", tag: "button" },
    { n: 4, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  ComposePickVideo: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: ">Write words instead</button>", tag: "button" },
    { n: 5, find: 'aria-label="Remove this video"', tag: "button" },
  ],
  // The same step once a cover exists: one anatomy, so one marker list.
  ComposePickVideoCover: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: ">Write words instead</button>", tag: "button" },
    { n: 5, find: 'aria-label="Remove this video"', tag: "button" },
    // The cover beside the clip, its own door (round 52).
    { n: 6, find: 'aria-label="Change the cover"', tag: "button" },
  ],
  CoverCrop: [
    { n: 1, find: 'aria-label="{{backLabel}}"', tag: "a" },
    { n: 2, find: 'aria-label="{{leaveLabel}}"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: "transform:scale(1.15)", tag: "div" },
    { n: 5, find: 'data-field="Zoom"', tag: "div" },
  ],
  // The video-cover round's two wizard boards. The cover step with no frames
  // keeps ComposeCover's numbering minus the strip and the preview's disc,
  // which is what "the same step, smaller" means in the graph as well.
  ComposeCoverNoFrames: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    // The `cover` chip draws the row once per value (round 52).
    { n: 3, find: 'class="cg-cover-own"', tag: "div", all: true },
    { n: 4, find: ">Next</button>", tag: "button" },
  ],
  ComposeDetailsVideo: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: ">Describe the video</button>", tag: "button" },
    // The cover tile beside the clip (round 52): the dashed door, or the chosen cover's.
    { n: 4, find: ">Add a cover</span>", tag: "button" },
    { n: 4, find: 'aria-label="Change the cover"', tag: "button" },
    { n: 5, find: 'data-field="Title"', tag: "div" },
    { n: 6, find: 'data-field="Description"', tag: "div" },
    { n: 7, find: "+ Add a tag", tag: "button" },
    { n: 8, find: "+ Cite something", tag: "button" },
    { n: 9, find: ">Next</button>", tag: "button" },
    { n: 10, find: 'aria-label="Remove this video"', tag: "button", all: true },
  ],
  ReplyVideoFailed: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: "if the light comes through at all.", tag: "p" },
    { n: 5, find: ">Retry</button>", tag: "button" },
    { n: 6, find: ">Remove it</button>", tag: "button" },
    { n: 7, find: ">Describe the video</button>", tag: "button" },
    // The dashed cover tile beside the clip (round 52 act 3) — a tall clip's
    // one door to its cover row (round 53: the text door under `Cover` went).
    { n: 9, find: ">Add a cover</span>", tag: "button" },
  ],
  CommentEditVideo: [
    { n: 14, find: "aria-label=\"#glovebox — set how it relates\"", tag: "button" },
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the edit is discarded"', tag: "button" },
    { n: 3, find: 'aria-label="Editing"', tag: "button" },
    { n: 4, find: 'data-field="Words"', tag: "div" },
    // The `clip` chip draws the clip's tile and its describe row once per value (round 44).
    { n: 5, find: 'aria-label="Remove this video"', tag: "button", all: true },
    { n: 6, find: ">Describe the video</button>", tag: "button", all: true },
    // The kept cover's and the picked-cover copy's tile beside the clip (round 52).
    { n: 7, find: 'aria-label="Change the cover"', tag: "button", all: true },
    { n: 8, find: 'aria-label="Remove #glovebox"', tag: "button" },
    { n: 9, find: "+ Add a tag", tag: "button" },
    { n: 10, find: "+ Cite something", tag: "button" },
    // Both `upload` copies count alike: a new face rides the Edit record (seam 248).
    { n: 11, find: "signing 3 things", tag: "button", all: true },
    // At rest, and disabled under the `clip` chip's failed copy.
    { n: 12, find: ">Sign the edit</button>", tag: "button", all: true },
    { n: 12, find: ">Signing the edit…</button>", tag: "button" },
    { n: 13, find: ">Mark</button>", tag: "button" },
    // The withdrawn tag's Undo (the readme's edit-withdrawal law), as on CommentEdit.
    { n: 15, find: 'aria-label="Undo withdrawing #coastroad"', tag: "button" },
    // The `clip` chip's picked clip (round 44, seam 295-3): the cover door,
    // and the failure's and the refusal's ways out in their copies — the
    // dashed door beside the clip in each of those copies (round 52).
    { n: 16, find: ">Add a cover</span>", tag: "button", all: true },
    { n: 17, find: ">Retry</button>", tag: "button", all: true },
    { n: 18, find: ">Remove it</button>", tag: "button", all: true },
    // The `fault` chip's two answers (round 52, round 51's rule): one Retry, one act.
    { n: 19, find: 'data-node="commentEdit.fault.retry"', tag: "button", all: true },
  ],
  EditComposeVideo: [
    { n: 14, find: "aria-label=\"#coastroad — set how it relates\"", tag: "button" },
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the edit is discarded"', tag: "button" },
    { n: 3, find: 'aria-label="Editing"', tag: "button" },
    { n: 4, find: 'aria-label="Remove this video"', tag: "button" },
    { n: 5, find: ">Describe the video</button>", tag: "button" },
    // The cover's tile beside the clip (round 52): the dashed door, and the
    // `upload` chip's chosen-cover half — the same picker, through the same crop.
    { n: 6, find: ">Add a cover</span>", tag: "button" },
    { n: 6, find: 'aria-label="Change the cover"', tag: "button" },
    { n: 7, find: 'data-field="Title"', tag: "div" },
    { n: 8, find: 'data-field="Description"', tag: "div" },
    { n: 9, find: 'aria-label="Remove #coastroad"', tag: "button" },
    { n: 10, find: "+ Add a tag", tag: "button" },
    // Both `upload` copies count alike: a new face rides the Edit record (seam 248).
    { n: 11, find: "signing 4 things", tag: "button", all: true },
    { n: 12, find: ">Sign the edit</button>", tag: "button" },
    { n: 12, find: ">Signing the edit…</button>", tag: "button" },
    { n: 13, find: ">Mark</button>", tag: "button" },
    // The withdrawn tag's Undo (the readme's edit-withdrawal law), as on EditCompose.
    { n: 15, find: 'aria-label="Undo withdrawing #photography"', tag: "button" },
    { n: 16, find: ">Adjust</button>", tag: "button" },
    // The References block (seam 248), the next free number.
    { n: 17, find: "+ Cite something", tag: "button" },
    // The `fault` chip's two answers (round 52, round 51's rule): one Retry, one act.
    { n: 18, find: 'data-node="postEdit.fault.retry"', tag: "button", all: true },
  ],
  ComposeUploading: [
    { n: 12, find: "aria-label=\"#tidemarket — set how it relates\"", tag: "button" },
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'aria-label="Manage the pictures"', tag: "button" },
    { n: 4, find: ">Retry</button>", tag: "button" },
    { n: 5, find: ">Remove it</button>", tag: "button" },
    { n: 6, find: ">Describe the pictures</button>", tag: "button" },
    { n: 7, find: 'data-field="Title"', tag: "div" },
    { n: 8, find: 'data-field="Description"', tag: "div" },
    { n: 9, find: 'aria-label="Remove #tidemarket"', tag: "button" },
    { n: 10, find: "+ Add a tag", tag: "button" },
    { n: 11, find: ">Next</button>", tag: "button" },
  ],
  ReplyCited: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: "+ Add a tag", tag: "button" },
    { n: 5, find: "+ Cite something", tag: "button" },
    { n: 6, find: ">Adjust</button>", tag: "button" },
    { n: 7, find: ">Change</button>", tag: "button" },
    { n: 8, find: ">Mark</button>", tag: "button" },
    { n: 9, find: ">Sign comment</button>", tag: "button" },
    { n: 10, find: ">Back</button>", tag: "button" },
    { n: 11, find: 'aria-label="Remove Tide tables', tag: "button" },
    { n: 12, find: "aria-label=\"Tide tables and the third headland — set how it relates\"", tag: "button" },
  ],
  // The same seal counting its citations (item 70). Ten of the eleven numbers
  // are `ReplyCited`'s own — the states differ in one row — and 11, which was
  // the staged row's ×, is here the door the counting row has become.
  ReplyCitedMany: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: "+ Add a tag", tag: "button" },
    { n: 5, find: "+ Cite something", tag: "button" },
    { n: 6, find: ">Adjust</button>", tag: "button" },
    { n: 7, find: ">Change</button>", tag: "button" },
    { n: 8, find: ">Mark</button>", tag: "button" },
    { n: 9, find: ">Sign comment</button>", tag: "button" },
    { n: 10, find: ">Back</button>", tag: "button" },
    { n: 11, find: 'aria-label="Manage the 3 citations"', tag: "button" },
  ],
  ComposeSealUploading: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: ">Change</button>", tag: "button" },
    { n: 5, find: ">Adjust</button>", tag: "button" },
    { n: 6, find: ">Mark</button>", tag: "button" },
    { n: 7, find: ">Sign and publish</button>", tag: "button" },
    { n: 8, find: ">Back</button>", tag: "button" },
    { n: 7, find: ">Signing and publishing…</button>", tag: "button" },
    { n: 8, find: ">Close</button>", tag: "button" },
  ],
  ComposePickWeb: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: ">Write words instead</button>", tag: "button" },
    { n: 5, find: ">Show all</button>", tag: "button" },
    { n: 6, find: 'aria-label="Remove this picture"', tag: "button", all: true },
    { n: 6, find: 'aria-label="Remove this video"', tag: "button" },
    { n: 7, find: "1px dashed var(--border-field)", tag: "div", all: true },
    { n: 8, find: ">Choose from your files</button>", tag: "button" },
  ],
  AvatarCrop: [
    { n: 1, find: 'aria-label="{{backLabel}}"', tag: "a" },
    { n: 2, find: 'aria-label="Leave"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: "transform:scale(1.2)", tag: "div" },
    { n: 5, find: 'data-field="Zoom"', tag: "div" },
  ],
  AvatarSeal: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave"', tag: "button" },
    { n: 3, find: 'aria-label="Changing your picture"', tag: "button" },
    // `all`: the `upload-failed` foot draws the pair a second time.
    { n: 4, find: ">Sign the change</button>", tag: "button", all: true },
    { n: 5, find: ">Back</button>", tag: "button", all: true },
    { n: 4, find: ">Signing the change…</button>", tag: "button" },
    { n: 5, find: ">Close</button>", tag: "button" },
    // Round 50: the gate's Retry at the upload's fault reading.
    { n: 6, find: ">Retry</button>", tag: "button" },
  ],
});

// The reel round's boards (item 33). The stream and the viewer draw their own
// chrome, so their markers name the controls rather than the card anatomy; the
// two viewer boards are scanExempt (the detail beneath the scrim is inactive)
// and their transport markers stamp `all`, so the under-scrim repeat carries the
// same badge, dimmed beneath the wash.
Object.assign(FLOW_MARKERS, {
  FeedCover: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    { n: 2, find: '<a href="/u/', tag: "a", all: true },
    { n: 3, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 4, find: "aspect-ratio:4 / 5", tag: "div" },
    { n: 4, find: "aspect-ratio:16 / 9", tag: "div" },
    { n: 5, find: ">More</button>", tag: "button", all: true },
    { n: 6, find: '<a href="/t/', tag: "a", all: true },
    { n: 7, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 7, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 8, find: ">Feed score</span>", tag: "button", all: true },
    { n: 9, find: 'aria-label="2 comments"', tag: "button" },
    { n: 9, find: 'aria-label="1 comment"', tag: "button" },
    { n: 10, find: 'aria-label="Turn sound on"', tag: "button" },
    { n: 11, find: 'aria-label="Play this video"', tag: "button" },
    ...nav(12),
  ],
  Reel: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "button" },
    { n: 2, find: 'aria-label="Turn sound on"', tag: "button" },
    { n: 3, find: '<a href="/u/', tag: "a" },
    { n: 4, find: 'aria-label="Give your opinion on this post"', tag: "button" },
    { n: 4, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 5, find: 'aria-label="2 comments"', tag: "button" },
    { n: 6, find: 'aria-label="Share this post"', tag: "button" },
    // The score door is drawn once per face the `state` chip shows (the
    // figure, settling's bare glyph, the dash): one door, one number.
    { n: 7, find: ">Feed score</span>", tag: "button", all: true },
    // The caption's opener reads More or, unfolded, Less (the `caption`
    // chip, round 73): one control, one number.
    { n: 8, find: ">{{moreLabel}}</button>", tag: "button" },
    // The clip, at either shape the `shape` chip draws (round 73).
    { n: 9, find: 'alt="A man standing at the edge', tag: "img" },
    { n: 9, find: 'alt="Two hands turning a bunch of grapes', tag: "img" },
    // The `shape` chip's 4:5 clip (round 83, question 21).
    { n: 9, find: 'alt="A person holding a film camera"', tag: "img" },
    { n: 10, find: 'aria-label="Seek"', tag: "div" },
    ...nav(11),
    // The slice-3 round's faces (jakob 2026-10-12): the card's play disc under
    // suppressed autoplay, the face's row line's Retry beside it (the rail
    // comes before the caption, so the first bare Retry is the face's), and
    // the load-more fault's Retry at the caption's head.
    { n: 16, find: 'aria-label="Play this video"', tag: "button" },
    // The bare Retries in markup order: the stage's two (`unloaded`, round 50
    // act 3; `unloaded-bare`, round 73), the caption's load-more (18, by its
    // label), then the error snackbar's (jakob 2026-12-09): `unsigned`'s
    // signs again (17), `no-word-back`'s asks the server first (21).
    { n: 17, find: ">Retry</button>", tag: "button", skip: 3 },
    { n: 18, find: 'aria-label="Retry loading more"', tag: "button" },
    // The rail's ⋮ (round 49, M2): the post's menu over the stream.
    { n: 19, find: 'aria-label="More on this post"', tag: "button" },
    // A clip that cannot load (round 50 act 3, C6): its cover's Retry, and the
    // same Retry alone on the black where the cover did not load (round 73).
    { n: 20, find: ">Retry</button>", tag: "button" },
    { n: 20, find: ">Retry</button>", tag: "button", skip: 1 },
    { n: 21, find: ">Retry</button>", tag: "button", skip: 4 },
    // The error snackbar's close control, drawn in each of its three copies
    // (the `device` chip's desktop shows it): one control, one number.
    { n: 22, find: 'aria-label="Close"', tag: "button", all: true },
    // The caption's tags line (round 88, point 5c): the detail's one control,
    // opening the post's tags-and-references sheet over the stream.
    { n: 23, find: 'aria-label="Tags and references"', tag: "button" },
  ],
  ReelSensitive: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "button" },
    { n: 2, find: '<a href="/u/', tag: "a" },
    { n: 3, find: 'aria-label="Give your opinion on this post"', tag: "button" },
    { n: 3, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 4, find: 'aria-label="2 comments"', tag: "button" },
    { n: 5, find: 'aria-label="Share this post"', tag: "button" },
    { n: 6, find: ">Feed score</span>", tag: "button" },
    { n: 7, find: ">More</button>", tag: "button" },
    { n: 8, find: ">Show</button>", tag: "button" },
    { n: 9, find: 'aria-label="Sensitive — tap to view.', tag: "button" },
    ...nav(10),
    { n: 15, find: 'aria-label="More on this post"', tag: "button" },
    // The caption's tags line (round 88, point 5c), readable over the veil.
    { n: 16, find: 'aria-label="Tags and references"', tag: "button" },
  ],
  // The stream's ⋮ open (round 49, M2): scanExempt like every menu board, the
  // `whose` chip's two copies of the sheet sharing one number per row.
  ReelMenu: [
    { n: 1, find: ">Save</button>", tag: "button", all: true },
    { n: 2, find: ">Cite in a new post</button>", tag: "button", all: true },
    { n: 3, find: ">Hide @mira</button>", tag: "button" },
    { n: 4, find: ">Cited by</button>", tag: "button", all: true },
    // The row carries the page's count words (round 88, point 5e).
    { n: 5, find: ">6 opinions on this post</button>", tag: "button", all: true },
    { n: 6, find: ">License terms</button>", tag: "button", all: true },
    { n: 7, find: ">Report</button>", tag: "button" },
    { n: 8, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 9, find: ">Edit</button>", tag: "button" },
    { n: 10, find: ">Mark as sensitive</button>", tag: "button" },
    { n: 11, find: ">Remove</button>", tag: "button" },
    // `emptied` (round 73): the hide's snackbar, its Undo.
    { n: 12, find: ">Undo</button>", tag: "button" },
    // `own-remove-failed` (round 83 part g): the closed removal's Retry, on the
    // error snackbar (jakob 2026-12-09), and its close control on a desktop.
    { n: 13, find: ">Retry</button>", tag: "button" },
    { n: 14, find: 'aria-label="Close"', tag: "button" },
  ],
  // The `pick` chip (round 27) draws the post three times, one shown: every
  // control on the card stamps each copy (`all`), one number per control.
  PostDetail: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: 'aria-label="More on this post"', tag: "button" },
    { n: 3, find: '<a href="/u/', tag: "a", all: true },
    { n: 4, find: "scroll-snap-type:x mandatory", tag: "div", all: true },
    { n: 5, find: 'aria-label="Tags and references"', tag: "button", all: true },
    // The `reader` chip (round 89): the anchor's spoken name is a hole at rest.
    { n: 6, find: 'aria-label="{{readerPostName}}"', tag: "button", all: true },
    { n: 6, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 6, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 7, find: ">Feed score</span>", tag: "button", all: true },
    { n: 8, find: 'aria-label="2 comments"', tag: "button", all: true },
    { n: 9, find: 'aria-label="Share this post"', tag: "button", all: true },
    ...nav(10),
    // The `counts` chip (jakob 2026-12-29, point 5): both lines are holes.
    { n: 15, find: "{{opinionsLine}}", tag: "button", all: true },
    { n: 16, find: "{{citedByLine}}", tag: "button", all: true },
    // The edited-while-you-read line (the `read` chip's `changed`, 2026-10-12).
    { n: 17, find: ">Edited since you opened it", tag: "button" },
  ],
  // The detail a moment after Hide @ada (ruling 65): `PostDetail`'s numbers,
  // to the number, on the post the menu's board draws — which carries no
  // Cited-by line, so 16 stays unused — and the snackbar's Undo as the next
  // free number.
  PostDetailHidden: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: 'aria-label="More on this post"', tag: "button" },
    { n: 3, find: '<a href="/u/', tag: "a" },
    { n: 4, find: "aspect-ratio:1.91 / 1", tag: "div" },
    { n: 5, find: 'aria-label="Tags and references"', tag: "button" },
    { n: 6, find: 'aria-label="Give your opinion on this post"', tag: "button" },
    { n: 6, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 7, find: ">Feed score</span>", tag: "button" },
    { n: 8, find: 'aria-label="3 comments"', tag: "button" },
    { n: 9, find: 'aria-label="Share this post"', tag: "button" },
    ...nav(10),
    { n: 15, find: 'opinions on this post</span>', tag: "button" },
    { n: 17, find: ">Undo</button>", tag: "button" },
  ],
  PostDetailVideo: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: 'aria-label="More on this post"', tag: "button" },
    // The landscape clip's 16:9 frame (round 88, point 5h).
    { n: 3, find: "aspect-ratio:16 / 9", tag: "div" },
    { n: 4, find: 'aria-label="Pause"', tag: "button" },
    { n: 5, find: 'aria-label="Seek"', tag: "div" },
    { n: 6, find: 'aria-label="Turn sound on"', tag: "button" },
    { n: 7, find: '<a href="/u/', tag: "a" },
    { n: 8, find: 'aria-label="Tags and references"', tag: "button" },
    { n: 9, find: 'aria-label="Give your opinion on this post"', tag: "button" },
    { n: 9, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 10, find: ">Feed score</span>", tag: "button" },
    { n: 11, find: 'aria-label="1 comment"', tag: "button" },
    { n: 12, find: 'aria-label="Share this post"', tag: "button" },
    ...nav(13),
    { n: 18, find: 'aria-label="Back ten seconds"', tag: "button" },
    { n: 18, find: 'aria-label="Forward ten seconds"', tag: "button" },
    { n: 19, find: 'aria-label="Full screen"', tag: "button" },
    { n: 20, find: 'opinions on this post</span>', tag: "button" },
  ],
  PostDetailVideoSensitive: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: 'aria-label="More on this post"', tag: "button" },
    { n: 3, find: 'aria-label="Sensitive — tap to view.', tag: "button" },
    { n: 4, find: '<a href="/u/', tag: "a" },
    { n: 5, find: ">Show</button>", tag: "button" },
    { n: 6, find: 'aria-label="Tags and references"', tag: "button" },
    { n: 7, find: 'opinions on this post</span>', tag: "button" },
    { n: 8, find: 'aria-label="Give your opinion on this post"', tag: "button" },
    { n: 8, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 9, find: ">Feed score</span>", tag: "button" },
    { n: 10, find: 'aria-label="1 comment"', tag: "button" },
    { n: 11, find: 'aria-label="Share this post"', tag: "button" },
    ...nav(12),
  ],
  ViewerPicture: [
    { n: 1, find: 'aria-label="Close"', tag: "button" },
    { n: 2, find: 'class="cg-viewer-stage"', tag: "div" },
  ],
  ViewerVideo: [
    { n: 1, find: 'aria-label="Close"', tag: "button" },
    { n: 2, find: 'aria-label="Pause"', tag: "button" },
    { n: 3, find: 'aria-label="Seek"', tag: "div" },
    { n: 4, find: 'aria-label="Turn sound on"', tag: "button" },
    { n: 5, find: 'aria-label="Back ten seconds"', tag: "button" },
    { n: 5, find: 'aria-label="Forward ten seconds"', tag: "button" },
    // A clip that cannot load (round 53, the reel's twin): its cover's Retry.
    { n: 6, find: ">Retry</button>", tag: "button" },
  ],
  ViewerLandscape: [
    { n: 1, find: 'aria-label="Close"', tag: "button" },
    { n: 2, find: 'aria-label="Pause"', tag: "button" },
    { n: 3, find: 'aria-label="Seek"', tag: "div" },
    { n: 4, find: 'aria-label="Turn sound on"', tag: "button" },
    { n: 5, find: 'aria-label="Back ten seconds"', tag: "button" },
    { n: 5, find: 'aria-label="Forward ten seconds"', tag: "button" },
  ],
});

// The Profile page's boards (profile round, item 23). The own-profile boards
// share the band cluster and the header anatomy; the chats marker for these
// boards lives here (not in BAND_CHATS below) so each list reads complete.
const ownProfile = () => [
  { n: 1, find: 'aria-label="Chats"', tag: "button" },
  { n: 2, find: 'aria-label="More on your profile"', tag: "button" },
  { n: 3, find: 'aria-label="Settings"', tag: "button" },
  { n: 4, find: 'aria-label="Change your picture"', tag: "button" },
  // The two opinion doors (round 45): On at the one door's old number, By at
  // each board's next free one.
  { n: 5, find: ' Opinions received"', tag: "button" },
  { n: 6, find: ">Edit profile</button>", tag: "button" },
  // The waiting dot rides inside the button (the invites round), so the label
  // is no longer the last thing before the closing tag: the find stops at the
  // word, which matches the applicant's dotless button just as well.
  { n: 7, find: ">Invites<", tag: "button" },
  // `all`: a landing board's `tab` chip draws the row twice (round 49).
  { n: 8, find: 'aria-label="Posts"', tag: "button", all: true },
  { n: 8, find: 'aria-label="Comments"', tag: "button", all: true },
  { n: 8, find: 'aria-label="Everything"', tag: "button", all: true },
];
// The landing's post card (round 49, the profile lands on Posts): the card
// controls `ProfilePosts` / `ProfilePostsOwn` number, at each board's next
// free numbers.
const otherLandingCard = (base) => [
  { n: base, find: '<a href="/u/', tag: "a", all: true },
  { n: base + 1, find: 'aria-label="More on this post"', tag: "button", all: true },
  { n: base + 2, find: "aspect-ratio:1.91 / 1", tag: "div" },
  { n: base + 3, find: ">More</button>", tag: "button", all: true },
  { n: base + 4, find: '<a href="/t/', tag: "a", all: true },
  { n: base + 5, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
  { n: base + 5, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
  { n: base + 6, find: ">Feed score</span>", tag: "button", all: true },
  { n: base + 7, find: ">· 1 reference<", tag: "button" },
  { n: base + 8, find: 'aria-label="3 comments"', tag: "button" },
  { n: base + 9, find: 'aria-label="Share this post"', tag: "button", all: true },
];
Object.assign(FLOW_MARKERS, {
  // The own profile's Posts and Comments views (round 41, M2): `Profile`'s
  // head to the number, the bell at `Profile`'s 15, the cards after.
  ProfilePostsOwn: [
    ...ownProfile(),
    { n: 23, find: ' Opinions given"', tag: "button" },
    { n: 9, find: '<a href="/u/', tag: "a", all: true },
    { n: 10, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 11, find: ">More</button>", tag: "button", all: true },
    { n: 12, find: '<a href="/t/', tag: "a", all: true },
    { n: 13, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 13, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    // The `posts` chip's settling-two second post (round 62) holds no opinion yet.
    { n: 13, find: 'aria-label="Give your opinion on this post"', tag: "button", all: true },
    { n: 14, find: ">Feed score</span>", tag: "button", all: true },
    // Both copies of the `posts` chip's card (round 57).
    { n: 16, find: 'aria-label="2 comments"', tag: "button", all: true },
    { n: 16, find: 'aria-label="1 comment"', tag: "button", all: true },
    { n: 17, find: 'aria-label="Share this post"', tag: "button", all: true },
    ...nav(18),
    { n: 15, find: 'aria-label="Notifications"', tag: "button" },
    // The load chip's failed first page (round 45): its Retry, unkeyed.
    { n: 24, find: 'data-node="profile.posts.moreFault.retry">', tag: "button" },
    // The load chip's next page that did not come (round 68), the next free number.
    { n: 25, find: 'data-node="profile.posts.moreFault.retry" data-node-key="more"', tag: "button" },
  ],
  ProfileCommentsOwn: [
    ...ownProfile(),
    { n: 21, find: ' Opinions given"', tag: "button" },
    { n: 9, find: '<a href="/u/', tag: "a", all: true },
    { n: 10, find: 'aria-label="More on this comment"', tag: "button", all: true },
    { n: 11, find: 'aria-label="Give your opinion on this comment"', tag: "button", all: true },
    { n: 11, find: ">Choose your opinion on this comment</button>", tag: "button", all: true },
    { n: 12, find: ">Reply</button>", tag: "button", all: true },
    { n: 14, find: ">On “", tag: "button", all: true },
    { n: 15, find: 'aria-label="Notifications"', tag: "button" },
    ...nav(16),
    // The load chip's failed first page (round 45): its Retry, unkeyed.
    { n: 22, find: 'data-node="profile.comments.moreFault.retry">', tag: "button" },
    // The load chip's next page that did not come (round 68), the next free number.
    { n: 23, find: 'data-node="profile.comments.moreFault.retry" data-node-key="more"', tag: "button" },
  ],
  Profile: [
    ...ownProfile(),
    { n: 17, find: ' Opinions given"', tag: "button" },
    // `all`: the `chronicle` chip's settling act (round 61) is the same door.
    { n: 9, find: 'data-node-key="1">Salt maps of the coast road</span', tag: "button", all: true },
    { n: 9, find: "The third headland light is real", tag: "button" },
    { n: 9, find: "Three weekends of walking the same stretch", tag: "button" },
    // The `chronicle` chip's removed act (round 58) opens as the live one does;
    // `all`: the `act` chip's tag and citation acts open their post (round 62).
    { n: 9, find: ">Removed by its author</span></span>", tag: "button", all: true },
    ...nav(10),
    // The landing's own post card (round 49): `ProfilePostsOwn`'s card controls.
    { n: 18, find: '<a href="/u/', tag: "a", all: true },
    { n: 19, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 20, find: ">More</button>", tag: "button", all: true },
    { n: 21, find: '<a href="/t/', tag: "a", all: true },
    { n: 22, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 22, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 23, find: ">Feed score</span>", tag: "button", all: true },
    { n: 24, find: 'aria-label="2 comments"', tag: "button" },
    { n: 25, find: 'aria-label="Share this post"', tag: "button", all: true },
  ],
  // The failed next page is this board's whole subject; the profile beneath it
  // is `Profile`'s and is wired there (the pattern-exemplar exemption).
  ProfileMoreFailed: [{ n: 1, find: ">Retry</button>", tag: "button" }],
  ProfileNotFound: [{ n: 1, find: 'aria-label="Back to feed"', tag: "a" }, ...nav(2)],
  PostNotFound: [{ n: 1, find: 'aria-label="Back to feed"', tag: "a" }, ...nav(2)],
  PostUnreachable: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: ">Retry</button>", tag: "button" },
    ...nav(3),
  ],
  // The web's alone, with one way on and no bar (jakob 2026-12-28, F).
  PageNotFound: [{ n: 1, find: 'aria-label="Back to CoGra"', tag: "a" }],
  CommentNotFound: [{ n: 1, find: 'aria-label="Back to feed"', tag: "a" }, ...nav(2)],
  ProfileUnreachable: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: ">Retry</button>", tag: "button" },
    ...nav(3),
  ],
  ProfileApplicant: [
    ...ownProfile(),
    { n: 17, find: ' Opinions given"', tag: "button" },
    ...nav(10),
    // The ask link's permanent home (jakob 2026-10-02): the next free number
    // after the bell's 15. The `application` chip draws the card twice, open
    // and closed (jakob 2026-10-05, D9); both copy controls carry the number.
    { n: 16, find: 'aria-label="Copy your ask link"', tag: "button", all: true },
    // The `load` chip's refresh-failed (the inspection round, jakob
    // 2026-12-08): the failed pull's Retry over each empty tab, one control.
    { n: 18, find: ">Retry</button>", tag: "button", all: true },
  ],
  ProfileOther: [
    // The way back is the `from` chip's hole (round 45), as ProfileStances' is.
    { n: 1, find: 'aria-label="{{backLabel}}"', tag: "a" },
    { n: 2, find: 'aria-label="More about @ada"', tag: "button" },
    { n: 3, find: ' Opinions received"', tag: "button" },
    { n: 13, find: ' Opinions given"', tag: "button" },
    // The `reader` chip (round 63): the anchor's spoken name is a hole.
    { n: 4, find: 'aria-label="{{readerPersonName}}"', tag: "button" },
    { n: 4, find: ">Choose your opinion on @ada</button>", tag: "button" },
    { n: 5, find: ">Message</button>", tag: "button" },
    { n: 6, find: 'aria-label="Posts"', tag: "button", all: true },
    { n: 6, find: 'aria-label="Comments"', tag: "button", all: true },
    { n: 6, find: 'aria-label="Everything"', tag: "button", all: true },
    // `all`: the `chronicle` chip's settling act (round 61) is the same door.
    { n: 7, find: 'data-node-key="1">The long way home</span', tag: "button", all: true },
    { n: 7, find: "The glovebox camera earns its keep", tag: "button" },
    // The older Published a post act, by its own title (round 83).
    { n: 7, find: 'data-node-key="4">Fog over the north pier</span', tag: "button" },
    // The `chronicle` chip's removed act (round 58) opens as the live one does.
    { n: 7, find: ">Removed by its author</span></span>", tag: "button" },
    ...nav(8),
    ...otherLandingCard(14).filter((m) => !m.find.startsWith('aria-label="Your opinion on this post')),
    { n: 19, find: 'aria-label="{{readerPostName}}"', tag: "button" },
  ],
  // The page a moment after Hide @ada (ruling 65): `ProfileOther`'s numbers,
  // to the number, and the snackbar's Undo as the next free one.
  ProfileOtherHidden: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: 'aria-label="More about @ada"', tag: "button" },
    { n: 3, find: ' Opinions received"', tag: "button" },
    { n: 14, find: ' Opinions given"', tag: "button" },
    { n: 4, find: 'aria-label="Give your opinion on @ada"', tag: "button" },
    { n: 4, find: ">Choose your opinion on @ada</button>", tag: "button" },
    { n: 5, find: ">Message</button>", tag: "button" },
    { n: 6, find: 'aria-label="Posts"', tag: "button", all: true },
    { n: 6, find: 'aria-label="Comments"', tag: "button", all: true },
    { n: 6, find: 'aria-label="Everything"', tag: "button", all: true },
    { n: 7, find: 'data-node-key="1">The long way home</span', tag: "button" },
    { n: 7, find: "The glovebox camera earns its keep", tag: "button" },
    // The older Published a post act, by its own title (round 83).
    { n: 7, find: 'data-node-key="4">Fog over the north pier</span', tag: "button" },
    ...nav(8),
    { n: 13, find: ">Undo</button>", tag: "button" },
    // The landing's post card (round 49), the board's `tab` chip at `posts`.
    ...otherLandingCard(15),
  ],
  ProfileOtherHeld: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: 'aria-label="More about @ada"', tag: "button" },
    { n: 3, find: ' Opinions received"', tag: "button" },
    { n: 13, find: ' Opinions given"', tag: "button" },
    { n: 4, find: 'aria-label="Your opinion on @ada', tag: "button" },
    { n: 4, find: ">Choose your opinion on @ada</button>", tag: "button" },
    { n: 5, find: ">Message</button>", tag: "button" },
    { n: 6, find: 'aria-label="Posts"', tag: "button" },
    { n: 6, find: 'aria-label="Comments"', tag: "button" },
    { n: 6, find: 'aria-label="Everything"', tag: "button" },
    ...nav(8),
    // The landing's post card (round 49); 7, the chronicle's row, is not drawn.
    ...otherLandingCard(14),
  ],
  ProfileStances: [
    // The tabs read `Received` and `Given` on every page (jakob 2026-12-08),
    // and the tab row is drawn once per `tab` value: one tab, one number, on
    // both copies.
    { n: 1, find: 'aria-label="{{backLabel}}"', tag: "a" },
    { n: 2, find: ">Received</button>", tag: "button", all: true },
    { n: 3, find: ">Given</button>", tag: "button", all: true },
    { n: 4, find: ">Tobias Lindqvist</span>", tag: "button" },
    { n: 4, find: ">Sol Ferreira</span>", tag: "button" },
    { n: 4, find: ">Mira Voss</span>", tag: "button" },
    { n: 4, find: ">Kel Moreau</span>", tag: "button" },
    { n: 4, find: ">Juno Baptiste</span>", tag: "button" },
    // A deleted account's row (round 27): `a person`, its case the husk.
    { n: 4, find: ">Deleted account</span>", tag: "button" },
    ...nav(6),
  ],
  ProfilePosts: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: 'aria-label="More about @ada"', tag: "button" },
    { n: 3, find: ' Opinions received"', tag: "button" },
    { n: 22, find: ' Opinions given"', tag: "button" },
    { n: 4, find: 'aria-label="Give your opinion on @ada"', tag: "button" },
    { n: 4, find: ">Choose your opinion on @ada</button>", tag: "button" },
    { n: 4, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 5, find: ">Message</button>", tag: "button" },
    { n: 6, find: 'aria-label="Posts"', tag: "button" },
    { n: 6, find: 'aria-label="Comments"', tag: "button" },
    { n: 6, find: 'aria-label="Everything"', tag: "button" },
    { n: 7, find: '<a href="/u/', tag: "a", all: true },
    { n: 8, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 9, find: "aspect-ratio:1.91 / 1", tag: "div" },
    { n: 10, find: ">More</button>", tag: "button", all: true },
    { n: 11, find: '<a href="/t/', tag: "a", all: true },
    { n: 12, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 12, find: 'aria-label="Give your opinion on this post"', tag: "button", all: true },
    { n: 13, find: ">Feed score</span>", tag: "button", all: true },
    // `all`: the `posts` chip's settling-two copy of the first post (round 62).
    { n: 14, find: ">· 1 reference<", tag: "button", all: true },
    { n: 15, find: 'aria-label="3 comments"', tag: "button", all: true },
    { n: 15, find: 'aria-label="1 comment"', tag: "button", all: true },
    ...nav(16),
    // The load chip's failed first page (round 45): its Retry, unkeyed.
    { n: 23, find: 'data-node="profile.posts.moreFault.retry">', tag: "button" },
    // The load chip's next page that did not come (round 68), the next free number.
    { n: 24, find: 'data-node="profile.posts.moreFault.retry" data-node-key="more"', tag: "button" },
  ],
  ProfileComments: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: 'aria-label="More about @ada"', tag: "button" },
    { n: 3, find: ' Opinions received"', tag: "button" },
    { n: 18, find: ' Opinions given"', tag: "button" },
    { n: 4, find: 'aria-label="Give your opinion on @ada"', tag: "button" },
    { n: 5, find: ">Message</button>", tag: "button" },
    { n: 6, find: 'aria-label="Posts"', tag: "button" },
    { n: 6, find: 'aria-label="Comments"', tag: "button" },
    { n: 6, find: 'aria-label="Everything"', tag: "button" },
    { n: 7, find: '<a href="/u/', tag: "a", all: true },
    { n: 8, find: 'aria-label="More on this comment"', tag: "button", all: true },
    { n: 9, find: 'aria-label="Your opinion on this comment', tag: "button", all: true },
    { n: 9, find: 'aria-label="Give your opinion on this comment"', tag: "button", all: true },
    { n: 9, find: ">Choose your opinion on this comment</button>", tag: "button", all: true },
    /* The own-profile skip-link ("@ada") is the profile's own stance control's
       accessible-text twin, not the comment's — via 4 (its face two rows up),
       matching ProfileOther's convention of stamping both the aria-label and
       the skip-link text under the same via (jakob 2026-09-10). */
    { n: 4, find: ">Choose your opinion on @ada</button>", tag: "button" },
    { n: 10, find: ">Reply</button>", tag: "button", all: true },
    // A list's comment card carries no replies' line (jakob 2026-11-13): via 11
    // is the card itself, the door to its thread.
    // `all`: the `comments` chip's settling-two copy (round 62) is the same door.
    { n: 11, find: ">The glovebox camera earns its keep", tag: "a", all: true },
    // `all`: the `comments` chip's settling copy (round 61) is the same door.
    { n: 11, find: ">Low tide is kinder to the rubbings", tag: "a", all: true },
    { n: 17, find: ">On “", tag: "button", all: true },
    // The `target` chip's hole (round 59): the second card's pointer, both copies.
    { n: 17, find: ">On {{targetLine}}", tag: "button", all: true },
    ...nav(12),
    // The load chip's failed first page (round 45): its Retry, unkeyed.
    { n: 19, find: 'data-node="profile.comments.moreFault.retry">', tag: "button" },
    // The second comment's tags line (round 63, seam 419): its tag and its
    // count, the next free numbers; `all`, its settling copy too.
    { n: 20, find: '<a href="/t/', tag: "a", all: true },
    { n: 21, find: ">· 1 reference</button>", tag: "button", all: true },
    // The `comments` chip's clip (round 64, seam 424): its sound, as
    // `TagPage`'s 17, the next free number.
    { n: 22, find: 'aria-label="Turn sound on"', tag: "button" },
    // The load chip's next page that did not come (round 68), the next free number.
    { n: 23, find: 'data-node="profile.comments.moreFault.retry" data-node-key="more"', tag: "button" },
  ],
  ProfileEdit: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="Change picture"', tag: "button" },
    // Round 66: the `name-reserved` copy of the field carries the same 3.
    { n: 3, find: 'data-field="Display name"', tag: "div", all: true },
    { n: 4, find: 'data-field="Bio"', tag: "div" },
    { n: 5, find: 'data-field="Website"', tag: "div" },
    { n: 6, find: ">Save</button>", tag: "button" },
    // Round 50: the picture's removal, its failed upload's two ways out and
    // the write rule's "?" on Save (the `state` chip).
    { n: 7, find: 'aria-label="Remove picture"', tag: "button" },
    // Act 3 (jakob 2026-11-17, C2): a staged removal's Undo, where Remove stood;
    // the same Undo after a new pick (jakob 2026-12-21, point 42).
    { n: 11, find: 'aria-label="{{undoName}}"', tag: "button" },
    { n: 8, find: ">Retry</button>", tag: "button" },
    // 9 is retired: `Remove it` left the upload lines, Undo the one way back
    // (jakob 2026-12-21, F4).
    { n: 10, find: 'aria-label="Why signing waits"', tag: "button" },
  ],
  ProfileEditSeal: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave"', tag: "button" },
    { n: 3, find: 'aria-label="Changing your profile"', tag: "button" },
    // `all`: the upload gate's two feet draw the pair again (act 3).
    { n: 4, find: ">Sign the change</button>", tag: "button", all: true },
    { n: 5, find: ">Back</button>", tag: "button", all: true },
    { n: 4, find: ">Signing the change…</button>", tag: "button" },
    { n: 5, find: ">Close</button>", tag: "button" },
    { n: 6, find: ">Retry</button>", tag: "button" },
  ],
});

/* The settings round's three boards. A `SettingsRow` is anchored on its own
   label — the words are what a reader presses, and the row is the element the
   marker walks back to whichever variant it is (a button, or the label around
   a choice's radio). The stance choice's three radios share one number the way
   the chronicle's three tabs do: one control, one edge. */
Object.assign(FLOW_MARKERS, {
  Settings: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">Light</button>", tag: "button" },
    { n: 2, find: ">Dark</button>", tag: "button" },
    { n: 2, find: ">Auto</button>", tag: "button" },
    { n: 3, find: 'name="settings-stance-input"', tag: "label", all: true },
    { n: 5, find: ">Default license</span>", tag: "button" },
    { n: 6, find: ">What your feed shows</span>", tag: "button" },
    { n: 7, find: ">Show exact values</span>", tag: "button" },
    { n: 8, find: ">Recovery code</span>", tag: "button" },
    { n: 9, find: ">Your key</span>", tag: "button" },
    { n: 10, find: ">Revoke</button>", tag: "button", all: true },
    { n: 11, find: ">Sign out everywhere else</span>", tag: "button" },
    // The Password and Email rows are drawn again on the `forms` chip (round
    // 43, round 46): the rest row, its inert waiting copies, and the failed
    // one — the rest and the failed are the same control, so one number; the
    // waiting copies refuse a tap and carry none.
    { n: 12, find: ">Password</span>", tag: "button" },
    { n: 12, find: ">Password</span>", tag: "button", skip: 2 },
    { n: 13, find: ">Handle</span>", tag: "button" },
    { n: 13, find: ">That handle is taken.</span>", tag: "button" },
    // Retry on a failed row — the handle change's: the same change asked again.
    { n: 29, find: ">Retry</button>", tag: "button", all: true },
    { n: 14, find: ">Email</span>", tag: "button" },
    { n: 14, find: ">Email</span>", tag: "button", skip: 3 },
    { n: 15, find: ">Don&#x27;t remember this account on this device</span>", tag: "button" },
    { n: 16, find: ">Sign out</span>", tag: "button" },
    // The People group arrived after the page was numbered, and a row inserted
    // mid-page would renumber nine edges to say nothing new: the badge is an
    // identity, not a position.
    { n: 17, find: ">Hidden accounts</span>", tag: "button" },
    // Deleting the account is the page's last row and its next free number —
    // the same rule the People group followed, for the same reason.
    { n: 18, find: ">Delete account</span>", tag: "button" },
    // The About group, likewise: four rows added after the page was numbered,
    // taking the next four free numbers rather than the four they read at.
    { n: 19, find: ">Watch the intro again</span>", tag: "button" },
    { n: 20, find: ">About CoGra</span>", tag: "button" },
    { n: 21, find: ">Privacy Policy</span>", tag: "button" },
    { n: 22, find: ">Terms</span>", tag: "button" },
    // The support stack (2026-10-01), three rows inside the About group,
    // numbered by the same identity rule — the next three free numbers.
    { n: 23, find: ">What&#x27;s new</span>", tag: "button" },
    { n: 24, find: ">Report a problem</span>", tag: "button" },
    { n: 25, find: ">Contact</span>", tag: "button" },
    // The kept picks' row (backlog item 113), inside the Key backup group and
    // numbered by the same identity rule — the next free number.
    { n: 26, find: " kept picks waiting</span>", tag: "button" },
    // The sensitive-content switch (jakob 2026-10-09), its own group after
    // People, numbered by the same identity rule — the next free number.
    { n: 27, find: ">Always unveil sensitive content</span>", tag: "button" },
    // The wipe (jakob 2026-10-13), the Clearing data group's one row,
    // numbered by the same identity rule — the next free number.
    { n: 28, find: ">Erase everything from this browser</span>", tag: "button" },
    // The install row (round 39), leading the Clearing data group on the
    // `install` chip — the next free number.
    { n: 30, find: ">Add CoGra to your home screen</span>", tag: "button" },
    // Round 43: the two section "?" (jakob 2026-11-12) and their dialogs on
    // the `help` chip — the next free numbers; the two dialogs' Close and
    // scrim are one control each, so one number each.
    { n: 31, find: 'aria-label="Giving an opinion"', tag: "button" },
    { n: 32, find: 'aria-label="Reading"', tag: "button" },
    { n: 33, find: ">Close</button>", tag: "button", all: true },
    { n: 34, find: "background:var(--scrim-dialog)", tag: "div", all: true },
  ],
  // The install row's help where the browser cannot ask (round 39): the
  // `HelpDialog` pair, the page beneath wired on `Settings`.
  SettingsInstallHelp: [
    { n: 1, find: ">Close</button>", tag: "button" },
    { n: 2, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  // The release chronicle: the way out, and one door per release — the same
  // control drawn three times, so one number.
  WhatsNew: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: ">See it on GitHub</button>", tag: "button", all: true },
  ],
  // The behind state: the way out, the line's `Update now`, and the cards'
  // release doors — one control drawn four times, so one number.
  WhatsNewBehind: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: ">Update now</button>", tag: "button" },
    { n: 3, find: ">See it on GitHub</button>", tag: "button", all: true },
  ],
  ReportProblem: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="What happened"', tag: "div" },
    { n: 3, find: ">Send by email</button>", tag: "button" },
    // Round 70 (jakob 2026-11-30, 28d): the `To` row's copy control, the next
    // free number.
    { n: 4, find: 'aria-label="Copy the address"', tag: "button" },
  ],
  // The same page before a word (jakob 2026-10-01): the same three controls,
  // the commit live from an empty field (jakob 2026-10-05, D6) — so the same
  // numbers, and the `To` row's copy control the same fourth.
  ReportProblemEmpty: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="What happened"', tag: "div" },
    { n: 3, find: ">Send by email</button>", tag: "button" },
    { n: 4, find: 'aria-label="Copy the address"', tag: "button" },
  ],
  // The hidden-accounts sheet over the settings page (the private-viewer-state
  // round). scanExempt like its two siblings, so only the sheet is numbered —
  // and every Unhide is one control drawn three times, so they share a number.
  SettingsHidden: [
    { n: 1, find: ">Unhide</button>", tag: "button", all: true },
    { n: 2, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  // The same sheet a moment after an unhide (ruling 65): its numbers, and the
  // snackbar's Undo raised over it as the next free one.
  SettingsUnhidden: [
    { n: 1, find: ">Unhide</button>", tag: "button", all: true },
    { n: 2, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 3, find: ">Undo</button>", tag: "button" },
  ],
  /* Saved as a feed (the Saved redesign, jakob 2026-10-14), History's own
     construction: the header's arrow and the search field, then the cards in
     reading order down the column, FeedKinds' grammar — each card's own door
     its own number, and what the cards repeat (author chip, tag chips, faces,
     share, score, the post's ⋮) one number each (`all`). Each ⋮ is the card's
     own Save, its first row reading Unsave here. The bar closes the list. */
  Saved: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">Search what you saved<", tag: "div" },
    // The `pick` chip (round 27) draws the first post and the comment three
    // times, one shown: their controls stamp each copy (`all`).
    { n: 3, find: '<a href="/u/', tag: "a", all: true },
    { n: 4, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 5, find: ">More</button>", tag: "button", all: true },
    { n: 6, find: "aspect-ratio:1.91 / 1", tag: "div", all: true },
    { n: 7, find: '<a href="/t/', tag: "a", all: true },
    { n: 8, find: ">· 1 reference<", tag: "button", all: true },
    { n: 9, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 9, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 9, find: 'aria-label="Give your opinion on this comment"', tag: "button", all: true },
    { n: 9, find: 'aria-label="Your opinion on this comment', tag: "button", all: true },
    { n: 9, find: ">Choose your opinion on this comment</button>", tag: "button", all: true },
    { n: 9, find: 'aria-label="Give your opinion on @mira"', tag: "button" },
    { n: 9, find: ">Choose your opinion on @mira</button>", tag: "button" },
    { n: 10, find: ">Feed score</span>", tag: "button", all: true },
    { n: 11, find: 'aria-label="3 comments"', tag: "button", all: true },
    { n: 11, find: 'aria-label="1 comment"', tag: "button" },
    { n: 12, find: 'aria-label="Share ', tag: "button", all: true },
    { n: 13, find: 'aria-label="On “', tag: "button", all: true },
    { n: 14, find: 'aria-label="More on this comment"', tag: "button", all: true },
    { n: 15, find: ">That stretch after the second bend", tag: "a", all: true },
    { n: 16, find: 'aria-label="Reply to @tobias"', tag: "button", all: true },
    { n: 17, find: 'aria-label="More about @mira"', tag: "button" },
    { n: 18, find: ">Runs the stand by the sea wall", tag: "a" },
    ...nav(19),
    // The `comment` chip (round 65, seam 424): @ada's comment in the comment
    // card's place, its door and reply the comment's 15 and 16, both copies;
    // its clip's sound, as `ProfileComments`' 22, the next free number.
    { n: 15, find: ">Low tide is kinder to the rubbings", tag: "a", all: true },
    { n: 16, find: 'aria-label="Reply to @ada"', tag: "button", all: true },
    { n: 24, find: 'aria-label="Turn sound on"', tag: "button" },
    // The header's "?" (round 88, jakob 2026-12-16, point 6): the next free
    // numbers, its dialog's Close and scrim after it, `TagPage`'s pattern.
    { n: 25, find: 'aria-label="How searching works"', tag: "button" },
    { n: 26, find: ">Close</button>", tag: "button" },
    { n: 27, find: "background:var(--scrim-dialog)", tag: "div" },
    // The next page that did not come (jakob 2026-12-28, X7).
    { n: 28, find: ">Retry</button>", tag: "button", all: true },
  ],
  /* Saved a moment after an unsave: the top viewport of the same page with
     the post that went gone — the field, the comment, the person and the
     words post — so it numbers its own subset in reading order, and the
     snackbar's Undo takes the next free number after it. */
  SavedUndo: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">Search what you saved<", tag: "div" },
    { n: 3, find: 'aria-label="On “', tag: "button" },
    { n: 4, find: '<a href="/u/', tag: "a", all: true },
    { n: 5, find: 'aria-label="More on this comment"', tag: "button" },
    { n: 6, find: ">That stretch after the second bend", tag: "a" },
    { n: 7, find: '<a href="/t/', tag: "a", all: true },
    { n: 8, find: 'aria-label="Give your opinion on this comment"', tag: "button" },
    { n: 8, find: ">Choose your opinion on this comment</button>", tag: "button" },
    { n: 8, find: 'aria-label="Give your opinion on @mira"', tag: "button" },
    { n: 8, find: ">Choose your opinion on @mira</button>", tag: "button" },
    { n: 8, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 8, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 9, find: 'aria-label="Reply to @tobias"', tag: "button" },
    { n: 10, find: ">Feed score</span>", tag: "button", all: true },
    { n: 11, find: 'aria-label="Share ', tag: "button", all: true },
    { n: 12, find: 'aria-label="More about @mira"', tag: "button" },
    { n: 13, find: ">Runs the stand by the sea wall", tag: "a" },
    { n: 14, find: 'aria-label="More on this post"', tag: "button" },
    { n: 15, find: 'aria-label="1 comment"', tag: "button" },
    { n: 16, find: ">Undo</button>", tag: "button" },
    ...nav(17),
    // The @tobias comment's count (round 64), as `Saved`'s 8: the next free number.
    { n: 22, find: ">· 1 reference<", tag: "button" },
    // The header's "?" (round 88): the next free number.
    { n: 23, find: 'aria-label="How searching works"', tag: "button" },
  ],
  /* Saved searched to people (round 14, sectioned search): the arrow, the
     field, then the people section top-down — each card's own controls one
     number each across the three (`all`) — the door, the post, the bar. */
  SavedSearch: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">@m<", tag: "div" },
    { n: 3, find: '<a href="/u/', tag: "a", all: true },
    { n: 4, find: 'aria-label="More about @mira"', tag: "button" },
    { n: 4, find: 'aria-label="More about @maren"', tag: "button" },
    { n: 4, find: 'aria-label="More about @mateo"', tag: "button" },
    { n: 5, find: ">Runs the stand by the sea wall", tag: "a" },
    { n: 5, find: ">Charts the tide pools", tag: "a" },
    { n: 5, find: ">Boat repairs, mostly", tag: "a" },
    { n: 6, find: 'aria-label="Give your opinion on @', tag: "button", all: true },
    { n: 6, find: ">Choose your opinion on @", tag: "button", all: true },
    { n: 6, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 6, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 7, find: ">Feed score</span>", tag: "button", all: true },
    { n: 8, find: 'aria-label="Share ', tag: "button", all: true },
    { n: 9, find: ">See all profiles</button>", tag: "button" },
    { n: 10, find: 'aria-label="More on this post"', tag: "button" },
    { n: 11, find: 'aria-label="1 comment"', tag: "button" },
    ...nav(12),
    // The header's "?" (round 88): the next free number.
    { n: 17, find: 'aria-label="How searching works"', tag: "button" },
  ],
  SavedEmpty: [{ n: 1, find: 'aria-label="Back to your profile"', tag: "a" }, ...nav(2)],
  /* Saved searched to nothing (the Saved redesign): the arrow, the field
     holding the query, the empty state's one action, the bar. */
  SavedNone: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">brackish cartography<", tag: "div" },
    { n: 3, find: ">Show everything</button>", tag: "button" },
    ...nav(4),
    // The header's "?" (round 88): the next free number.
    { n: 9, find: 'aria-label="How searching works"', tag: "button" },
  ],
  /* History as a feed (the History redesign, 2026-10-05): the header's arrow,
     the search field and the trigger, then the cards in reading order down
     the column, FeedKinds' grammar — each card's own door its own number, and
     what the cards repeat (author chip, tag chips, faces, share, score) one
     number each (`all`). The bar closes the list; the header has no band, so
     there is no chats or bell. */
  History: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">Search your history<", tag: "div" },
    { n: 3, find: 'what your history shows"', tag: "button" },
    // The `pick` chip (round 27) draws the first comment and the first post
    // three times, one shown: their controls stamp each copy (`all`).
    { n: 4, find: 'aria-label="On “', tag: "button", all: true },
    { n: 5, find: '<a href="/u/', tag: "a", all: true },
    { n: 6, find: 'aria-label="More on this comment"', tag: "button", all: true },
    { n: 7, find: ">That stretch after the second bend", tag: "a", all: true },
    { n: 8, find: '<a href="/t/', tag: "a", all: true },
    { n: 9, find: 'aria-label="Give your opinion on this comment"', tag: "button", all: true },
    { n: 9, find: 'aria-label="Your opinion on this comment', tag: "button", all: true },
    { n: 9, find: ">Choose your opinion on this comment</button>", tag: "button", all: true },
    { n: 9, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 9, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 9, find: 'aria-label="Give your opinion on @mira"', tag: "button" },
    { n: 9, find: ">Choose your opinion on @mira</button>", tag: "button" },
    { n: 10, find: 'aria-label="Reply to @tobias"', tag: "button", all: true },
    { n: 11, find: 'aria-label="Share ', tag: "button", all: true },
    { n: 12, find: ">Feed score</span>", tag: "button", all: true },
    { n: 13, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 14, find: ">More</button>", tag: "button", all: true },
    { n: 15, find: "aspect-ratio:1.91 / 1", tag: "div", all: true },
    { n: 16, find: ">· 1 reference<", tag: "button", all: true },
    { n: 17, find: 'aria-label="3 comments"', tag: "button", all: true },
    { n: 17, find: 'aria-label="1 comment"', tag: "button" },
    { n: 18, find: 'aria-label="More about @mira"', tag: "button" },
    { n: 19, find: ">Runs the stand by the sea wall", tag: "a" },
    { n: 20, find: ">Low tide at six tomorrow", tag: "a" },
    { n: 21, find: 'aria-label="Give your opinion on #saltmaps"', tag: "button" },
    { n: 21, find: ">Choose your opinion on #saltmaps</button>", tag: "button" },
    { n: 22, find: 'aria-label="Tag a new post with it"', tag: "button" },
    ...nav(23),
    // The `comment` chip (round 65, seam 424): @ada's comment in the first
    // comment card's place, its door and reply the comment's 7 and 10, both
    // copies; its clip's sound, as `ProfileComments`' 22, the next free number.
    { n: 7, find: ">Low tide is kinder to the rubbings", tag: "a", all: true },
    { n: 10, find: 'aria-label="Reply to @ada"', tag: "button", all: true },
    { n: 28, find: 'aria-label="Turn sound on"', tag: "button" },
    // The header's "?" (round 88, jakob 2026-12-16, point 6): the next free
    // numbers, its dialog's Close and scrim after it, `TagPage`'s pattern.
    { n: 29, find: 'aria-label="History"', tag: "button" },
    { n: 30, find: ">Close</button>", tag: "button" },
    { n: 31, find: "background:var(--scrim-dialog)", tag: "div" },
    // The next page that did not come (jakob 2026-12-28, X7).
    { n: 32, find: ">Retry</button>", tag: "button", all: true },
  ],
  /* History a moment after a hide (item 83): the top viewport of the same
     page — the header trio, the day divider, the comment card and the post
     whose ⋮ the hide was made from — so each element keeps History's own
     number; the snackbar's Undo takes the next free one after the subset. */
  HistoryHidden: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">Search your history<", tag: "div" },
    { n: 3, find: 'what your history shows"', tag: "button" },
    { n: 4, find: 'aria-label="On “', tag: "button" },
    { n: 5, find: '<a href="/u/', tag: "a", all: true },
    { n: 6, find: 'aria-label="More on this comment"', tag: "button" },
    { n: 7, find: ">That stretch after the second bend", tag: "a" },
    { n: 8, find: '<a href="/t/', tag: "a", all: true },
    { n: 9, find: 'aria-label="Give your opinion on this comment"', tag: "button" },
    { n: 9, find: ">Choose your opinion on this comment</button>", tag: "button" },
    { n: 9, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 9, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 10, find: 'aria-label="Reply to @tobias"', tag: "button" },
    { n: 11, find: 'aria-label="Share ', tag: "button", all: true },
    { n: 12, find: ">Feed score</span>", tag: "button", all: true },
    { n: 13, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 14, find: ">More</button>", tag: "button" },
    { n: 15, find: "aspect-ratio:1.91 / 1", tag: "div" },
    // `all` (round 64): the @tobias comment's count is the same door.
    { n: 16, find: ">· 1 reference<", tag: "button", all: true },
    { n: 17, find: 'aria-label="3 comments"', tag: "button" },
    { n: 18, find: ">Undo</button>", tag: "button" },
    ...nav(19),
    // The header's "?" (round 88): the next free number.
    { n: 24, find: 'aria-label="History"', tag: "button" },
  ],
  /* History searched to people (round 14, sectioned search): `SavedSearch`'s
     construction, the trigger taking 3 after the field. */
  HistorySearch: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">m<", tag: "div" },
    { n: 3, find: 'what your history shows"', tag: "button" },
    { n: 4, find: '<a href="/u/', tag: "a", all: true },
    { n: 5, find: 'aria-label="More about @mira"', tag: "button" },
    { n: 5, find: 'aria-label="More about @maren"', tag: "button" },
    { n: 5, find: 'aria-label="More about @mateo"', tag: "button" },
    { n: 6, find: ">Runs the stand by the sea wall", tag: "a" },
    { n: 6, find: ">Charts the tide pools", tag: "a" },
    { n: 6, find: ">Boat repairs, mostly", tag: "a" },
    { n: 7, find: 'aria-label="Give your opinion on @', tag: "button", all: true },
    { n: 7, find: ">Choose your opinion on @", tag: "button", all: true },
    { n: 7, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
    { n: 7, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 8, find: ">Feed score</span>", tag: "button", all: true },
    { n: 9, find: 'aria-label="Share ', tag: "button", all: true },
    { n: 10, find: ">See all profiles</button>", tag: "button" },
    { n: 11, find: ">Low tide at six tomorrow", tag: "a", all: true },
    // #midsummer's empty face (seam 248): the card's door is its one line.
    { n: 11, find: ">Nothing carries this tag right now.", tag: "a" },
    // #millpond's all-removed face (round 88, the `leftOut` chip's `card`): its one line.
    { n: 11, find: ">2 removed things aren", tag: "a" },
    { n: 12, find: 'aria-label="Give your opinion on #', tag: "button", all: true },
    { n: 12, find: ">Choose your opinion on #", tag: "button", all: true },
    { n: 13, find: 'aria-label="Tag a new post with it"', tag: "button", all: true },
    { n: 14, find: ">See all tags</button>", tag: "button" },
    { n: 15, find: 'aria-label="More on this post"', tag: "button" },
    { n: 16, find: 'aria-label="1 comment"', tag: "button" },
    ...nav(17),
    // The header's "?" (round 88): the next free number.
    { n: 22, find: 'aria-label="History"', tag: "button" },
  ],
  HistoryEmpty: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    ...nav(2),
    // The header's "?" (round 88, lane E): the next free number.
    { n: 7, find: 'aria-label="History"', tag: "button" },
  ],
  /* History narrowed to nothing (the final brief, 2026-10-05). The `cause`
     chip draws the field, the trigger and the empty state twice, one shown
     at a time — the same control in each, so one number each. */
  HistoryNone: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">brackish cartography<", tag: "div" },
    { n: 2, find: ">Search your history<", tag: "div" },
    { n: 3, find: 'what your history shows"', tag: "button", all: true },
    { n: 4, find: ">Show everything</button>", tag: "button", all: true },
    ...nav(5),
    // The header's "?" (round 88): the next free number.
    { n: 10, find: 'aria-label="History"', tag: "button" },
  ],
  // The history's filter sheet. scanExempt like the feed's and search's, so
  // only the sheet's own controls and its scrim carry numbers.
  HistoryFilter: [
    { n: 1, find: 'role="switch"', tag: "button", all: true },
    { n: 2, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 3, find: ">Done</button>", tag: "button" },
    { n: 4, find: ">Reset</button>", tag: "button" },
  ],
  SettingsBackup: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: 'data-field="Current recovery code"', tag: "div" },
    { n: 3, find: ">Create a new recovery code</button>", tag: "button" },
  ],
  YourKey: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: 'aria-label="Copy the PEM block"', tag: "button" },
    { n: 3, find: 'aria-label="Copy the raw hex"', tag: "button" },
  ],
  // Both key-absent twins carry the same three controls in the same order —
  // the back arrow, the panel's one "?", and the restore — because they draw
  // the same notice over two bodies.
  SettingsBackupKeyAbsent: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: 'aria-label="Your key"', tag: "button" },
    { n: 3, find: ">Restore the key</button>", tag: "button" },
  ],
  YourKeyAbsent: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: 'aria-label="Your key"', tag: "button" },
    { n: 3, find: ">Restore the key</button>", tag: "button" },
  ],
});

// The settings subpages (jakob's review 2026-09-09): the two sheets its rows
// open, and the three credential screens behind its Credentials rows.
//
// THE TWO SHEETS DRAW THE SETTINGS PAGE BENEATH THEM, which is why neither
// takes `FeedSheet`'s or `ComposeLicense`'s markers verbatim: the page under
// the wash has switches and a segmented pill of its own, so a `role="switch"`
// or `aria-pressed=` sweep would badge the theme control through the scrim.
// The sheet's own controls are matched by what only they carry — the chip's
// pill geometry, the order options' words.
Object.assign(FLOW_MARKERS, {
  SettingsLicense: [
    { n: 1, find: 'aria-label="License"', tag: "button" },
    { n: 2, find: 'data-axis="credit"', tag: "label", all: true },
    { n: 3, find: 'data-axis="record"', tag: "label", all: true },
    { n: 4, find: ">Done</button>", tag: "button" },
    { n: 5, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  SettingsReading: [
    { n: 1, find: 'aria-label="How the filter works"', tag: "button" },
    { n: 2, find: 'style="display:inline-flex;align-items:center;position:relative;height:32px', tag: "button", all: true },
    { n: 3, find: ">Ranked</button>", tag: "button" },
    { n: 3, find: ">Newest</button>", tag: "button" },
    { n: 4, find: "already seen", tag: "label" },
    { n: 5, find: ">Reset</button>", tag: "button" },
    { n: 6, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 7, find: ">Done</button>", tag: "button" },
    // The People rows (ruling 77): one choice, two rows, one number — on
    // both of the `people` chip's copies.
    { n: 8, find: 'data-people="everyone"', tag: "label", all: true },
    { n: 8, find: 'data-people="yourPeople"', tag: "label", all: true },
    // The sign row under Your people (item 7): one choice, three words, the
    // next free number. Drawn on the chip's `your-people` copy.
    { n: 9, find: 'data-sign="', tag: "label", all: true },
  ],
  // Three password fields, one reveal affordance: the toggle is the same control
  // drawn twice, so it carries one number on both — the rule the repeated
  // per-post controls keep.
  // The `submit` chip's `pending` (round 43) draws the header again with its
  // arrow named `Close`: the same control, so the arrow's number — on the
  // three settings forms and on `ApplicantEmail`.
  ChangePassword: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 1, find: 'aria-label="Close"', tag: "a" },
    { n: 2, find: 'data-field="Current password"', tag: "div", all: true },
    { n: 3, find: 'data-field="New password"', tag: "div", all: true },
    { n: 4, find: 'aria-label="Show password"', tag: "button", all: true },
    { n: 5, find: ">Change password</button>", tag: "button" },
    { n: 5, find: ">Changing password…</button>", tag: "button" },
    { n: 6, find: 'data-field="Repeat password"', tag: "div", all: true },
  ],
  ChangeHandle: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: 'data-field="New handle"', tag: "div" },
    { n: 3, find: ">Change handle</button>", tag: "button" },
  ],
  // The think-twice dialog over the handle change (jakob 2026-10-05, D5).
  // scanExempt like every dialog board: the page beneath is wired on
  // `ChangeHandle`.
  ChangeHandleConfirm: [
    { n: 1, find: ">Change it</button>", tag: "button" },
    { n: 2, find: ">Keep it</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  // The `fault` chip draws the fields three times, one shown at a time — the
  // same controls, so the same numbers on every instance.
  ChangeEmail: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 1, find: 'aria-label="Close"', tag: "a" },
    { n: 2, find: 'data-field="New email"', tag: "div", all: true },
    { n: 3, find: 'data-field="Current password"', tag: "div", all: true },
    { n: 4, find: 'aria-label="Show password"', tag: "button", all: true },
    { n: 5, find: ">Change email</button>", tag: "button", all: true },
    { n: 5, find: ">Changing email…</button>", tag: "button" },
  ],
  ChangeEmailConfirm: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 1, find: 'aria-label="Close"', tag: "a" },
    { n: 2, find: 'data-field="Confirmation code"', tag: "div", all: true },
    { n: 3, find: ">Confirm the code</button>", tag: "button" },
    { n: 3, find: ">Confirming the code…</button>", tag: "button" },
  ],
});

// The entry round's boards, componentized off the real masters (input-errors
// bite 1, 2026-09-03): PasswordField and Checkbox bring their own real
// <input>/<button> elements the hand markup only drew as shapes, so every
// field and toggle carries its own number now, matched by `id` where the
// field starts empty (no distinguishing value text to key off).
Object.assign(FLOW_MARKERS, {
  // The `answer` chip's `failed` (round 46) draws the fields and the commit
  // again: the same controls, so the same numbers.
  Join: [
    { n: 8, find: 'aria-label="About CoGra"', tag: "button" },
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Handle"', tag: "div", all: true },
    { n: 3, find: 'data-field="Email"', tag: "div", all: true },
    { n: 4, find: 'data-field="Password"', tag: "div", all: true },
    // One reveal control drawn on both password fields (ChangePassword's rule).
    { n: 5, find: 'aria-label="Show password"', tag: "button", all: true },
    { n: 6, find: ">Create account</button>", tag: "button", all: true },
    { n: 7, find: ">Already have an account? Sign in</button>", tag: "button" },
    // The password asked twice (round 38, jakob's J2).
    { n: 11, find: 'data-field="Repeat password"', tag: "div", all: true },
    // The two legal doors (jakob 2026-10-09, ruling 76): the accept
    // sentence's Terms above the commit, the privacy notice at the foot.
    { n: 9, find: ">Terms</a>", tag: "a" },
    { n: 10, find: ">Privacy Policy</a>", tag: "a" },
    // The date of birth's three typed fields (round 89; jakob 2026-12-04,
    // B1), each its own control, on the rest form and its `failed` copy.
    { n: 12, find: 'data-field="Day"', tag: "div", all: true },
    { n: 13, find: 'data-field="Month"', tag: "div", all: true },
    { n: 14, find: 'data-field="Year"', tag: "div", all: true },
  ],
  // The landing (round 89): its five doors, the same numbers at both widths.
  // The walk is decoration and carries no number (jakob 2026-12-21, L4).
  Landing: landingDoors,
  LandingWide: landingDoors,
  SignIn: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Email"', tag: "div", all: true },
    { n: 3, find: 'data-field="Password"', tag: "div", all: true },
    { n: 4, find: 'aria-label="Show password"', tag: "button", all: true },
    { n: 5, find: "Don&#x27;t remember this account on this device", tag: "label", all: true },
    // Round 82: the `lock` chip's refused form is the same form drawn again,
    // so its controls take the same numbers.
    { n: 6, find: ">Sign in</button>", tag: "button", all: true },
    { n: 7, find: ">Forgot password?</button>", tag: "button" },
    { n: 8, find: ">New here? Enter your invite</button>", tag: "button" },
    { n: 9, find: ">Just looking? Browse the feed", tag: "button" },
    { n: 10, find: ">On Android? Download the app (APK)</button>", tag: "button" },
  ],
  // Signed out mid-session: `SignIn` with its welcome line swapped, so its
  // numbers are SignIn's.
  SignInExpired: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Email"', tag: "div" },
    { n: 3, find: 'data-field="Password"', tag: "div" },
    { n: 4, find: 'aria-label="Show password"', tag: "button" },
    { n: 5, find: "Don&#x27;t remember this account on this device", tag: "label" },
    { n: 6, find: ">Sign in</button>", tag: "button" },
    { n: 7, find: ">Forgot password?</button>", tag: "button" },
    { n: 8, find: ">New here? Enter your invite</button>", tag: "button" },
    { n: 9, find: ">Just looking? Browse the feed", tag: "button" },
    { n: 10, find: ">On Android? Download the app (APK)</button>", tag: "button" },
  ],
  Restore: [
    { n: 1, find: 'aria-label="Back"', tag: "a", all: true },
    { n: 2, find: 'data-field="Recovery code"', tag: "div", all: true },
    { n: 3, find: "Don&#x27;t remember this account on this device", tag: "label", all: true },
    { n: 4, find: ">Restore the key</button>", tag: "button", all: true },
  ],
  // Round 83 part c: the `state` chip's copies of the card carry the same
  // three controls, so each marker tags every copy.
  RecoveryCode: [
    { n: 1, find: ">Copy</button>", tag: "button", all: true },
    { n: 2, find: 'data-field="Type or paste the code to confirm"', tag: "div", all: true },
    { n: 3, find: ">I&#x27;ve written it down</button>", tag: "button", all: true },
  ],
});

/* The errored boards (input-errors bite 3, 2026-09-03): each copies its
   parent's control anatomy exactly, so its markers reuse the parent's
   `find` patterns 1:1 — the error props change styling and a supporting
   line, never the elements a reader can tap. */
Object.assign(FLOW_MARKERS, {
  JoinErrors: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Handle"', tag: "div" },
    { n: 3, find: 'data-field="Email"', tag: "div" },
    { n: 4, find: 'data-field="Password"', tag: "div" },
    { n: 5, find: 'aria-label="Show password"', tag: "button", all: true },
    { n: 6, find: ">Create account</button>", tag: "button" },
    { n: 7, find: ">Already have an account? Sign in</button>", tag: "button" },
    { n: 10, find: 'data-field="Repeat password"', tag: "div" },
    // The two legal doors, as on Join (jakob 2026-10-09, ruling 76).
    { n: 8, find: ">Terms</a>", tag: "a" },
    { n: 9, find: ">Privacy Policy</a>", tag: "a" },
    // Round 46 (seam 316): the header's "?", Join's own — the next free number.
    { n: 11, find: 'aria-label="About CoGra"', tag: "button" },
    // Round 89: the date of birth's three fields, as on Join; the `date`
    // chip's two groups are the same controls, so the same numbers.
    { n: 12, find: 'data-field="Day"', tag: "div", all: true },
    { n: 13, find: 'data-field="Month"', tag: "div", all: true },
    { n: 14, find: 'data-field="Year"', tag: "div", all: true },
  ],
  SignInError: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Email"', tag: "div" },
    { n: 3, find: 'data-field="Password"', tag: "div" },
    { n: 4, find: 'aria-label="Show password"', tag: "button" },
    { n: 5, find: "Don&#x27;t remember this account on this device", tag: "label" },
    { n: 6, find: ">Sign in</button>", tag: "button" },
    { n: 7, find: ">Forgot password?</button>", tag: "button" },
    { n: 8, find: ">New here? Enter your invite</button>", tag: "button" },
    { n: 9, find: ">Just looking? Browse the feed", tag: "button" },
    { n: 10, find: ">On Android? Download the app (APK)</button>", tag: "button" },
  ],
  RestoreError: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Recovery code"', tag: "div" },
    { n: 3, find: "Don&#x27;t remember this account on this device", tag: "label" },
    { n: 4, find: ">Restore the key</button>", tag: "button" },
  ],
  RecoveryCodeMismatch: [
    { n: 1, find: ">Copy</button>", tag: "button" },
    { n: 2, find: 'data-field="Type or paste the code to confirm"', tag: "div" },
    { n: 3, find: ">I&#x27;ve written it down</button>", tag: "button" },
  ],
});

/* The entry-and-keys family, converted off the masters (legacy-conversion lane
   A, 2026-09-04): the eight boards that had only hand markup until now. The
   via numbers are the hand boards' own — every one of them re-anchored to the
   element the master renders in that slot, so graph.json needed no edit. The
   fields key off `id` (they start empty, so there is no value text to key
   off), and the back arrows off PageHeader's accessible name. */
Object.assign(FLOW_MARKERS, {
  InviteEntry: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Invite link"', tag: "div" },
    { n: 3, find: ">Continue</button>", tag: "button" },
    { n: 4, find: ">Already have an account? Sign in</button>", tag: "button" },
    { n: 5, find: ">Just looking? Browse the feed", tag: "button" },
  ],
  InviteEntryError: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Invite link"', tag: "div" },
    { n: 3, find: ">Continue</button>", tag: "button" },
    { n: 4, find: ">Already have an account? Sign in</button>", tag: "button" },
    { n: 5, find: ">Just looking? Browse the feed", tag: "button" },
  ],
  JoinInvalid: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Invite link"', tag: "div" },
    { n: 3, find: ">Continue</button>", tag: "button" },
    { n: 4, find: ">Already have an account? Sign in</button>", tag: "button" },
    { n: 5, find: ">Just looking? Browse the feed", tag: "button" },
  ],
  // The `request` chip's `sent` copy (round 48) carries the same field and commit.
  Reset: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Email"', tag: "div", all: true },
    { n: 3, find: ">Send reset link</button>", tag: "button", all: true },
  ],
  // No back arrow: a mail link has no previous screen of ours behind it.
  ResetNew: [
    { n: 1, find: 'data-field="New password"', tag: "div" },
    { n: 2, find: 'aria-label="Show password"', tag: "button", all: true },
    { n: 3, find: ">Set the new password</button>", tag: "button" },
    { n: 4, find: 'data-field="Repeat password"', tag: "div" },
    // The `link` chip's fault and rate-limit copies (round 48): one Retry.
    { n: 5, find: ">Retry</button>", tag: "button", all: true },
  ],
  // Round 46 (seam 316, entry 5): the mismatch in place, `JoinErrors`' way —
  // the base form's numbers.
  ResetNewErrors: [
    { n: 1, find: 'data-field="New password"', tag: "div" },
    { n: 2, find: 'aria-label="Show password"', tag: "button", all: true },
    { n: 3, find: ">Set the new password</button>", tag: "button" },
    { n: 4, find: 'data-field="Repeat password"', tag: "div" },
  ],
  ChangePasswordErrors: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: 'data-field="Current password"', tag: "div" },
    { n: 3, find: 'data-field="New password"', tag: "div" },
    { n: 4, find: 'aria-label="Show password"', tag: "button", all: true },
    { n: 5, find: ">Change password</button>", tag: "button" },
    { n: 6, find: 'data-field="Repeat password"', tag: "div" },
  ],
  KeyCeremony: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: ">Create my recovery code</button>", tag: "button" },
    { n: 3, find: ">Not now</button>", tag: "button" },
  ],
  // The ceremony's two dialogs. Both are scanExempt: the arrow and the words
  // beneath the scrim are inactive while the ask is open, so only the
  // dialog's own pair and the scrim it sits on carry numbers — the scrim
  // (and system Back with it) takes the safe answer (the key-loss round).
  KeyConfirm: [
    { n: 1, find: ">Cancel</button>", tag: "button" },
    { n: 2, find: ">Show my code</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  KeyDecline: [
    { n: 1, find: ">I accept the risk</button>", tag: "button" },
    { n: 2, find: ">Go back</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
    // The `answer` chip's `failed` and `refused`: I accept the risk reading
    // Retry, the same control, so the same number.
    { n: 1, find: ">Retry</button>", tag: "button", all: true },
  ],
  // Round 82: the link check's Retry (the `link` chip), `ResetNew`'s.
  Verified: [{ n: 1, find: ">Back to CoGra</button>", tag: "button" }, { n: 2, find: ">Retry</button>", tag: "button", all: true }],
  // Neither draws a back arrow: a mail link has no previous screen of ours.
  VerifiedApp: [{ n: 1, find: ">{{onwardLabel}}</button>", tag: "button" }, { n: 2, find: ">Retry</button>", tag: "button", all: true }],
  AppCrash: [{ n: 1, find: ">Reload</button>", tag: "button" }],
  VerifyExpired: [
    { n: 1, find: ">Resend the link</button>", tag: "button" },
    { n: 2, find: ">{{onwardLabel}}</button>", tag: "button" },
  ],
  // The spent reset link (jakob 2026-10-05, B4), VerifyExpired's pair.
  ResetExpired: [
    { n: 1, find: ">Reset your password</button>", tag: "button" },
    { n: 2, find: ">Sign in</button>", tag: "button" },
  ],
  // The ask over the borrowed view, also scanExempt. TWO "Sign in or join"
  // buttons stand on this board — the band's and the ask's — and both take
  // the number, the way the comments page's under-scrim repeats do: one edge
  // covers them, because both words lead to the same screen.
  GuestGate: [
    { n: 1, find: ">Keep browsing</button>", tag: "button" },
    { n: 2, find: ">Sign in or join</button>", tag: "button", all: true },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
});

/* THE ENTRY FUNNEL'S ROUND (jakob 2026-10-01, the audit's K3 blockers). The
   new task pages number like the credential screens they borrow from — the
   way back, the fields, the commitment. The shell board is an exemplar, so
   only its card's controls carry numbers. Controls added to a wired
   board take its next free number (the identity rule: a badge is not a
   position). */
FLOW_MARKERS.ApplicantFeed.push({ n: 21, find: ">Wrong address?</button>", tag: "button" });
// Round 66: the `keyCard` chip's failed attach — `Retry` in `Create my key`'s
// place, the next free number.
// Round 88 (lane E): the verify card's failed resend draws its own Retry
// first in the page, so the attach's is the second.
FLOW_MARKERS.ApplicantFeed.push({ n: 22, find: ">Retry</button>", tag: "button", skip: 1 });
// Round 88 (lane E): the `verify` chip's failed resend — `Retry` in the
// button's place, the next free number.
FLOW_MARKERS.ApplicantFeed.push({ n: 27, find: 'data-node="feed.verifyCard.resendLine.retry"', tag: "button" });
// Round 70: the `vouchCard` chip's failed `Got it` — `Retry` in `Got it`'s
// place, the next free number.
FLOW_MARKERS.VouchBack.push({ n: 21, find: ">Retry</button>", tag: "button" });
// Round 72: the feed's own first page (the `load` chip) — the failed first
// read's Retry and the failed refresh's, the next free numbers; on the
// applicant's feed the application's read fault first.
FLOW_MARKERS.Feed.push(
  { n: 20, find: 'data-node="feed.fault.retry"', tag: "button" },
  { n: 21, find: 'data-node="feed.refreshFault.retry"', tag: "button" },
);
FLOW_MARKERS.ApplicantFeed.push(
  { n: 24, find: 'data-node="feed.applicationFault.retry"', tag: "button" },
  { n: 25, find: 'data-node="feed.fault.retry"', tag: "button" },
  { n: 26, find: 'data-node="feed.refreshFault.retry"', tag: "button" },
);
// Round 72: the landing card's refused handshake — `Retry` at the line's end.
FLOW_MARKERS.ApplicantLanding.push({ n: 20, find: ">Retry</button>", tag: "button" });
// Round 72: the Everything tab's failed first page (the `load` chip).
FLOW_MARKERS.Profile.push({ n: 26, find: 'data-node="profile.chronicle.moreFault.retry"', tag: "button" });
FLOW_MARKERS.ProfileOther.push({ n: 24, find: 'data-node="profile.chronicle.moreFault.retry"', tag: "button" });
// Round 83 part g: the feed's next page that did not come (`load` = `more`),
// the post page's failed refresh (`read` = `refresh-failed`) and the
// Everything tab's failed pull (`load` = `refresh-failed`) — each Retry the
// board's next free number.
FLOW_MARKERS.Feed.push({ n: 22, find: 'data-node="feed.moreFault.retry"', tag: "button" });
FLOW_MARKERS.PostDetail.push({ n: 18, find: 'data-node="postDetail.refreshFault.retry"', tag: "button", all: true });
FLOW_MARKERS.Profile.push({ n: 27, find: 'data-node="profile.chronicle.refreshFault.retry"', tag: "button" });
FLOW_MARKERS.ProfileOther.push({ n: 25, find: 'data-node="profile.chronicle.refreshFault.retry"', tag: "button" });
// Round 83 part h: the Posts and Comments tabs' failed pull (`load` =
// `refresh-failed`), each Retry the board's next free number.
FLOW_MARKERS.ProfilePostsOwn.push({ n: 26, find: 'data-node="profile.posts.refreshFault.retry"', tag: "button" });
FLOW_MARKERS.ProfilePosts.push({ n: 25, find: 'data-node="profile.posts.refreshFault.retry"', tag: "button" });
FLOW_MARKERS.ProfileCommentsOwn.push({ n: 24, find: 'data-node="profile.comments.refreshFault.retry"', tag: "button" });
FLOW_MARKERS.ProfileComments.push({ n: 24, find: 'data-node="profile.comments.refreshFault.retry"', tag: "button" });
Object.assign(FLOW_MARKERS, {
  ApplicantEmail: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 1, find: 'aria-label="Close"', tag: "a" },
    { n: 2, find: 'data-field="New email"', tag: "div", all: true },
    { n: 3, find: 'data-field="Current password"', tag: "div", all: true },
    { n: 4, find: 'aria-label="Show password"', tag: "button", all: true },
    { n: 5, find: ">Change email</button>", tag: "button" },
    { n: 5, find: ">Changing email…</button>", tag: "button" },
  ],
  // SignInError's anatomy to the element, so SignInError's numbers.
  SignInLimited: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Email"', tag: "div" },
    { n: 3, find: 'data-field="Password"', tag: "div" },
    { n: 4, find: 'aria-label="Show password"', tag: "button" },
    { n: 5, find: "Don&#x27;t remember this account on this device", tag: "label" },
    { n: 6, find: ">Sign in</button>", tag: "button" },
    { n: 7, find: ">Forgot password?</button>", tag: "button" },
    { n: 8, find: ">New here? Enter your invite</button>", tag: "button" },
    { n: 9, find: ">Just looking? Browse the feed", tag: "button" },
    { n: 10, find: ">On Android? Download the app (APK)</button>", tag: "button" },
  ],
  FeedSecurityNotice: [
    { n: 1, find: ">Change password</button>", tag: "button" },
    { n: 2, find: ">Got it</button>", tag: "button" },
  ],
  FeedLockLost: [
    { n: 1, find: ">Got it</button>", tag: "button" },
    { n: 2, find: ">Delete account</button>", tag: "button" },
  ],
  VouchAskUnusable: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    // Found by its name: the label is `NameInLine`'s line (long-text audit).
    { n: 2, find: 'data-node="vouchAsk.profileDoor"', tag: "button" },
  ],
  // The ask link that resolves to nobody (the fix round, jakob 2026-10-02):
  // the arrow is its one control.
  VouchAskInvalid: [{ n: 1, find: 'aria-label="Back"', tag: "a" }],
  // The email change's link and its in-flight row. The landing's one way on
  // reads by the side chip, so it is found by its hole.
  ChangeEmailLinked: [{ n: 1, find: ">{{linkedWay}}</button>", tag: "button" }],
  ChangeEmailLinkedSignedOut: [{ n: 1, find: ">Sign in</button>", tag: "button" }],
  // The deletion link's dead landing (ER-G1): one way on, its label the
  // session chip's hole.
  DeleteLinkExpired: [{ n: 1, find: ">{{deadWay}}</button>", tag: "button" }],
  SettingsEmailPending: [{ n: 1, find: ">Email</span>", tag: "button" }],
  // The deletion's confirmation landing, its grace on settings, and the
  // screen the row then opens.
  DeleteAccountConfirmed: [
    { n: 1, find: ">Also remove what I posted</span>", tag: "label" },
    { n: 2, find: ">Add it to the deletion</button>", tag: "button" },
    { n: 3, find: ">{{onwardLabel}}</button>", tag: "button" },
    // The `answer` chip's fault and rate-limit copies (round 27): one Try again.
    { n: 4, find: ">Try again</button>", tag: "button", all: true },
  ],
  SettingsDeleting: [
    { n: 1, find: ">Cancel</button>", tag: "button" },
    { n: 2, find: ">Delete account</span>", tag: "button" },
    // The band's refused Cancel (round 88, lane E; the cancel chip's failed): its Retry.
    { n: 3, find: 'data-node="settings.deletionBand.fault.retry"', tag: "button" },
  ],
  DeleteAccountPending: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: ">Cancel</button>", tag: "button" },
  ],
});
FLOW_MARKERS.ChangeEmailConfirm.push(
  { n: 4, find: ">Resend</button>", tag: "button" },
  // Round 46: the pending copy's held Cancel is the same control.
  { n: 5, find: ">Cancel the change</button>", tag: "button", all: true },
);

/* The reply and edit wizards, the two overlays and the pattern boards
   (legacy-conversion lane C, 2026-09-04): the last nine boards that had only
   hand markup. Their via numbers are the hand boards' own — every one
   re-anchored to the element the master renders in that slot, so graph.json
   needed no edit. Five of the nine are overlay states and were already drawn
   with only the top layer live; they take a `scanExempt` line saying so, and
   `NetworkError` takes one saying why a pattern exemplar wires only its
   retry. */
Object.assign(FLOW_MARKERS, {
  ReplyCompose: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    // The words the reply is made of — the body itself is the "control",
    // the way the composer boards stamp their fields.
    { n: 4, find: "The third headland light is real", tag: "p" },
    { n: 5, find: "+ Add pictures or a video", tag: "button" },
  ],
  ReplyPad: [
    { n: 1, find: 'aria-label="Toward what you answer"', tag: "button" },
    { n: 2, find: 'aria-label="Opinion pad for what you answer"', tag: "div" },
    { n: 3, find: ">Cancel</button>", tag: "button" },
    { n: 4, find: ">Set</button>", tag: "button" },
    { n: 5, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  // The bare seal. `ReplyCited` is this list plus its staged reference's ×.
  // The `tags` and `state` chips (round 29) draw every acts card they can
  // reach, one shown at a time, so the card's controls stamp every copy; the
  // refused copies carry the staged reference and its line, the bug foot its
  // three ways out.
  ReplySeal: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: "+ Add a tag", tag: "button", all: true },
    { n: 5, find: "+ Cite something", tag: "button", all: true },
    { n: 6, find: ">Adjust</button>", tag: "button" },
    { n: 7, find: ">Change</button>", tag: "button" },
    { n: 8, find: ">Mark</button>", tag: "button" },
    // The foot is drawn once per `state` value (round 49, backlog 220): rest's,
    // refused's and tag-refused's copies carry the same two numbers.
    { n: 9, find: ">Sign comment</button>", tag: "button", all: true },
    { n: 10, find: ">Back</button>", tag: "button", all: true },
    { n: 9, find: ">Signing comment…</button>", tag: "button" },
    { n: 10, find: ">Close</button>", tag: "button" },
    { n: 11, find: 'aria-label="Manage the 7 tags"', tag: "button", all: true },
    { n: 12, find: ">Remove it</button>", tag: "button", all: true },
    { n: 13, find: 'aria-label="Remove Tide tables', tag: "button", all: true },
    { n: 14, find: "aria-label=\"Tide tables and the third headland — set how it relates\"", tag: "button", all: true },
    { n: 15, find: ">Try again</button>", tag: "button" },
    { n: 16, find: ">Report a problem</button>", tag: "button" },
    { n: 17, find: ">Discard the reply</button>", tag: "button" },
    // The `state` chip's `bug-part-landed` (jakob 2026-12-29, point 11): the
    // same two doors, and Close in the discard's place.
    { n: 15, find: ">Try again</button>", tag: "button", skip: 1 },
    { n: 16, find: ">Report a problem</button>", tag: "button", skip: 1 },
    { n: 18, find: ">Close</button>", tag: "button", skip: 1 },
  ],
  // The composer and the seal answering a comment (the reply pack): the same
  // surfaces as `ReplyCompose` and `ReplySeal`, so the same numbers.
  ReplyComposeComment: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: ">Next</button>", tag: "button" },
    { n: 4, find: "The third headland light is real", tag: "p" },
    { n: 5, find: "+ Add pictures or a video", tag: "button" },
  ],
  ReplySealComment: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the reply is discarded"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: "+ Add a tag", tag: "button" },
    { n: 5, find: "+ Cite something", tag: "button" },
    { n: 6, find: ">Adjust</button>", tag: "button" },
    { n: 7, find: ">Change</button>", tag: "button" },
    { n: 8, find: ">Mark</button>", tag: "button" },
    { n: 9, find: ">Sign comment</button>", tag: "button" },
    { n: 10, find: ">Back</button>", tag: "button" },
  ],
  // The key elsewhere at the reply's door: the notice's own three, and the
  // wash it sits on. The thread beneath is `ReplyEntry`'s, wired there.
  ReplyKeyAbsent: [
    { n: 1, find: 'aria-label="Your key"', tag: "button" },
    { n: 2, find: ">Restore the key</button>", tag: "button" },
    { n: 3, find: ">Not now</button>", tag: "button" },
    { n: 4, find: "place-items:center;background:var(--scrim-dialog)", tag: "div" },
  ],
  // The seal's key-absent fallback, a pattern exemplar: only the notice and
  // the discard under it carry numbers; the rest is `ReplySeal`'s.
  ReplySealKeyAbsent: [
    { n: 1, find: 'aria-label="Your key"', tag: "button" },
    { n: 2, find: ">Restore the key</button>", tag: "button" },
    { n: 3, find: ">Discard the reply</button>", tag: "button" },
  ],
  // The reply's gated seal and its fault, pattern exemplars likewise: only the
  // gate's own controls carry numbers; the rest is `ReplySeal`'s.
  ReplySealUploading: [{ n: 1, find: ">Sign comment</button>", tag: "button" }],
  ReplySealUploadFailed: [
    { n: 1, find: ">Retry</button>", tag: "button" },
    { n: 2, find: ">Sign comment</button>", tag: "button" },
  ],
  EditCompose: [
    { n: 14, find: "aria-label=\"#fieldnotes — set how it relates\"", tag: "button" },
    { n: 14, find: "aria-label=\"#saltmaps — set how it relates\"", tag: "button" },
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the edit is discarded"', tag: "button" },
    { n: 3, find: 'aria-label="Editing"', tag: "button" },
    // The `upload` chip's `failed` draws the row a second time, its second
    // tile marked; the `signing` chip's `slow` draws the footer a second time
    // with its subline, and the commit in flight; `failed` the commit disabled.
    { n: 4, find: 'aria-label="Manage the pictures"', tag: "button", all: true },
    { n: 5, find: 'data-field="Title"', tag: "div" },
    { n: 6, find: 'data-field="Description"', tag: "div" },
    { n: 7, find: 'aria-label="Remove #fieldnotes"', tag: "button" },
    { n: 7, find: 'aria-label="Remove #saltmaps"', tag: "button" },
    { n: 8, find: "+ Add a tag", tag: "button" },
    { n: 9, find: 'aria-label="Remove The long way home', tag: "button" },
    { n: 10, find: "+ Cite something", tag: "button" },
    { n: 11, find: "signing 5 things", tag: "button", all: true },
    // The `part` chip: what is left of an edit that landed in part.
    { n: 11, find: "signing 1 thing", tag: "button", all: true },
    { n: 12, find: ">Sign the edit</button>", tag: "button", all: true },
    { n: 12, find: ">Signing the edit…</button>", tag: "button" },
    // A failed upload's two Retries — the row's and the gate's — are one act.
    // The `fault` chip's two (round 51) stand after them, in the commit's
    // place: the signing asked again, the next free number.
    // Round 53 act 2: the `recrop-failed` row line's Retry is the same act,
    // standing second in the markup; its Undo is the next free number.
    { n: 19, find: ">Retry</button>", tag: "button" },
    { n: 19, find: ">Retry</button>", tag: "button", skip: 1 },
    { n: 19, find: ">Retry</button>", tag: "button", skip: 2 },
    { n: 23, find: ">Retry</button>", tag: "button", skip: 3 },
    { n: 23, find: ">Retry</button>", tag: "button", skip: 4 },
    // The `fault` chip's `no-word-back` (round 71): Retry asks the server
    // first, its own act, the next free number.
    { n: 25, find: ">Retry</button>", tag: "button", skip: 5 },
    // The `fault` chip's `bug` (round 74): `SealFaultBug`'s three ways out,
    // the next free numbers, as `ReplySeal` numbers its own.
    { n: 26, find: ">Try again</button>", tag: "button" },
    { n: 27, find: ">Report a problem</button>", tag: "button" },
    { n: 28, find: ">Discard the edit</button>", tag: "button" },
    { n: 24, find: ">Undo</button>", tag: "button" },
    { n: 20, find: ">Remove it</button>", tag: "button" },
    // Round 51 act 2: the `upload` chip's `refused` row line, the same act.
    { n: 20, find: ">Remove it</button>", tag: "button", skip: 1 },
    { n: 13, find: ">Mark</button>", tag: "button" },
    { n: 15, find: "aria-label=\"The long way home — @ada — set how it relates\"", tag: "button" },
    // The `target` chip's removed-target row: the same row, named by its mark.
    { n: 15, find: 'aria-label="Post, Removed by its author — set how it relates"', tag: "button" },
    { n: 9, find: 'aria-label="Remove this citation: Post, Removed by its author"', tag: "button" },
    // Its `moderated` copy (round 83, question 74): the same row, the platform's mark.
    { n: 15, find: 'aria-label="Post, Removed under the platform&#x27;s rules — set how it relates"', tag: "button" },
    { n: 9, find: 'aria-label="Remove this citation: Post, Removed under the platform&#x27;s rules"', tag: "button" },
    { n: 16, find: "+ Add pictures · 2 of 10", tag: "button" },
    { n: 17, find: 'aria-label="Undo withdrawing #coastroad"', tag: "button" },
    { n: 18, find: 'aria-label="Undo withdrawing Tide tables and the third headland — @juno"', tag: "button" },
    // The opinion row's Adjust (jakob 2026-10-16, PR-101): the one-axis pad over the edit.
    { n: 21, find: ">Adjust</button>", tag: "button" },
    // The `tag` chip's refused tag (round 50): its line's Remove it, after the
    // failed upload's.
    { n: 22, find: ">Remove it</button>", tag: "button", skip: 2 },
    // The `tag` chip's `several` and the `part` chip's `both-refused` (jakob
    // 2026-12-29, points 7 and 8): their counts, and the line's Remove them.
    { n: 11, find: "signing 6 things", tag: "button" },
    { n: 11, find: "signing 2 things", tag: "button" },
    { n: 29, find: ">Remove them</button>", tag: "button" },
    { n: 14, find: "aria-label=\"#tidemarket — set how it relates\"", tag: "button" },
    { n: 7, find: 'aria-label="Remove #tidemarket"', tag: "button" },
  ],
  /* The same edit with an empty batch — `EditCompose`'s markers, minus the one
     control that stops being one. The acts footer is a plain span at zero, so
     it carries no number and has no edge; the Sign is still a button, disabled,
     and its edge says out loud that it goes nowhere. */
  EditComposeUnchanged: [
    { n: 14, find: "aria-label=\"#fieldnotes — set how it relates\"", tag: "button" },
    { n: 14, find: "aria-label=\"#saltmaps — set how it relates\"", tag: "button" },
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the edit is discarded"', tag: "button" },
    { n: 3, find: 'aria-label="Editing"', tag: "button" },
    { n: 4, find: 'aria-label="Manage the pictures"', tag: "button" },
    { n: 5, find: 'data-field="Title"', tag: "div" },
    { n: 6, find: 'data-field="Description"', tag: "div" },
    { n: 7, find: 'aria-label="Remove #fieldnotes"', tag: "button" },
    { n: 7, find: 'aria-label="Remove #saltmaps"', tag: "button" },
    { n: 8, find: "+ Add a tag", tag: "button" },
    { n: 9, find: 'aria-label="Remove The long way home', tag: "button" },
    { n: 10, find: "+ Cite something", tag: "button" },
    { n: 12, find: ">Sign the edit</button>", tag: "button" },
    { n: 13, find: ">Mark</button>", tag: "button" },
    { n: 15, find: "aria-label=\"The long way home — @ada — set how it relates\"", tag: "button" },
    { n: 16, find: "+ Add pictures · 2 of 10", tag: "button" },
    { n: 17, find: ">Adjust</button>", tag: "button" },
  ],
  // Show all over the edit. The sheet is the same `PickedSheet` ComposePicked
  // draws, so the markers are its markers — but the REMOVE anchors are spelled
  // exactly rather than by the "Remove" prefix, because the edit beneath this
  // sheet has remove buttons of its own (its tag chips, its staged citation)
  // and a prefix match with `all` would badge them through the scrim.
  EditPicked: [
    { n: 1, find: "cursor:grab", tag: "button", all: true },
    { n: 2, find: ">Describe</button>", tag: "button" },
    { n: 3, find: 'aria-label="Remove the cover"', tag: "button" },
    { n: 3, find: 'aria-label="Remove picture 2"', tag: "button" },
    { n: 4, find: ">Done</button>", tag: "button" },
    { n: 5, find: "background:var(--scrim-dialog)", tag: "div" },
    { n: 6, find: ">Make it the cover</button>", tag: "button", all: true },
    // Every picture's own crop door (round 53).
    { n: 9, find: ">Crop</button>", tag: "button", all: true },
  ],
  // The words edit. Marker 4 is the growing body box, anchored on the field
  // border: it is the FIRST such border on the board, standing above the
  // title's own field, and `applyFlowMarkers` takes the first match.
  EditWords: [
    { n: 12, find: "aria-label=\"#fieldnotes — set how it relates\"", tag: "button" },
    { n: 12, find: "aria-label=\"#saltmaps — set how it relates\"", tag: "button" },
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — the edit is discarded"', tag: "button" },
    { n: 3, find: 'aria-label="Editing"', tag: "button" },
    { n: 4, find: "1px solid var(--border-field)", tag: "div" },
    { n: 5, find: "+ Add pictures or a video", tag: "button" },
    { n: 6, find: 'data-field="Title"', tag: "div" },
    { n: 7, find: 'aria-label="Remove #fieldnotes"', tag: "button" },
    { n: 7, find: 'aria-label="Remove #saltmaps"', tag: "button" },
    { n: 8, find: "+ Add a tag", tag: "button" },
    { n: 9, find: "signing 3 things", tag: "button" },
    { n: 10, find: ">Sign the edit</button>", tag: "button" },
    { n: 10, find: ">Signing the edit…</button>", tag: "button" },
    { n: 11, find: ">Mark</button>", tag: "button" },
    { n: 13, find: 'aria-label="Undo withdrawing #coastroad"', tag: "button" },
    { n: 14, find: ">Adjust</button>", tag: "button" },
  ],
  EditActs: [
    { n: 1, find: ">Done</button>", tag: "button" },
    { n: 2, find: 'class="cg-scrim-in"', tag: "div" },
    // The sheet's ? (round 46, question 12).
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
  ],
  NetworkError: [{ n: 1, find: ">Retry</button>", tag: "button" }],
  /* THE FAILURE PACK'S WIRED BOARDS (2026-09-30). The two seal states are
     `ComposeSeal`'s body, so they take its numbering — header, facts, commit,
     Back — with the refused row's `Remove it` next, and the notice's way out
     in the commit's slot. `PadFailed` is `PadStanding` with Set's slot
     reading Retry, so it takes that board's five numbers. */
  SealFaultRow: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: ">Change</button>", tag: "button" },
    { n: 5, find: ">Adjust</button>", tag: "button" },
    { n: 6, find: ">Mark</button>", tag: "button" },
    { n: 7, find: ">Sign and publish</button>", tag: "button" },
    { n: 8, find: ">Back</button>", tag: "button" },
    { n: 9, find: ">Remove it</button>", tag: "button" },
  ],
  WriteRuleFailed: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: ">Change</button>", tag: "button" },
    { n: 5, find: ">Adjust</button>", tag: "button" },
    { n: 6, find: ">Mark</button>", tag: "button" },
    { n: 7, find: ">Keep the draft, sign later</button>", tag: "button" },
    // The panel's own "?" (the stopper exception, 2026-10-01), appended so no
    // via renumbers.
    { n: 8, find: 'aria-label="Why signing waits"', tag: "button" },
  ],
  /* The bug register (2026-10-01) is the same seal again — header and facts
     keep `ComposeSeal`'s numbers — with its three ways out where the commit
     stood, and the discard ask's pair over it, `ComposeDraftDiscard`'s way. */
  SealFaultBug: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a", all: true },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button", all: true },
    { n: 3, find: 'aria-label="How signing works"', tag: "button", all: true },
    { n: 4, find: ">Change</button>", tag: "button", all: true },
    { n: 5, find: ">Adjust</button>", tag: "button", all: true },
    { n: 6, find: ">Mark</button>", tag: "button", all: true },
    { n: 7, find: ">Try again</button>", tag: "button", all: true },
    { n: 8, find: ">Report a problem</button>", tag: "button", all: true },
    { n: 9, find: ">Discard the post</button>", tag: "button", all: true },
    // The `landed` chip's `part` (jakob 2026-12-28, G): the X named Close, and
    // Close in the discard's place.
    { n: 2, find: 'aria-label="Close"', tag: "button" },
    { n: 10, find: ">Close</button>", tag: "button" },
    { n: 11, find: 'aria-label="Manage the 2 citations"', tag: "button" },
  ],
  SealDiscardConfirm: [
    { n: 1, find: ">Discard it</button>", tag: "button" },
    { n: 2, find: ">Keep the draft</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  PadFailed: [
    { n: 1, find: 'aria-label="How opinions work"', tag: "button" },
    { n: 2, find: 'aria-label="Opinion', tag: "div" },
    { n: 2, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 3, find: ">Walk it back</button>", tag: "button" },
    { n: 4, find: ">Cancel</button>", tag: "button" },
    { n: 5, find: ">Retry</button>", tag: "button" },
    // The `moment` chip's `no-word-back` (round 71): its Retry asks first.
    { n: 6, find: ">Retry</button>", tag: "button", skip: 1 },
    // The half-signed act's notice (jakob 2026-12-28, answers 143).
    { n: 7, find: ">Sign it</button>", tag: "button", all: true },
    { n: 8, find: ">Drop it</button>", tag: "button", all: true },
  ],
  // The write rule's pad (2026-10-01): `PadFailed`'s first two numbers, then
  // the notice's own "?" and its way out where the commit row stood.
  PadWriteRule: [
    { n: 1, find: 'aria-label="How opinions work"', tag: "button" },
    { n: 2, find: 'aria-label="Opinion', tag: "div" },
    { n: 2, find: ">Choose your opinion on this post</button>", tag: "button" },
    { n: 3, find: 'aria-label="Why signing waits"', tag: "button" },
    { n: 4, find: ">Not now</button>", tag: "button" },
  ],
  // TWO "Restore the key" buttons stand on this board — the feed's own card
  // beneath the wash and the pad's notice above it — and both take the number,
  // the way the guest gate's two asks do: one edge covers them, because both
  // words lead to the same screen.
  PadKeyAbsent: [
    { n: 1, find: 'aria-label="Your key"', tag: "button" },
    { n: 2, find: ">Restore the key</button>", tag: "button", all: true },
    { n: 3, find: ">Keep it pending, restore later</button>", tag: "button" },
    // The wash is the outside press, and the system's Back rides it: both
    // drop the pick — only the text button keeps (the key-loss round).
    { n: 4, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  // The pad's one irreversible gesture. scanExempt like every dialog board, so
  // only the dialog's own pair and the scrim it sits on carry numbers. The
  // `answer` chip draws the dialog twice: both copies' `Keep it` and scrim take
  // their numbers, and `Walk it back` only the asking copy's — the write
  // rule's copy dims it, and a dimmed control leads nowhere.
  SeveranceConfirm: [
    { n: 1, find: ">Walk it back</button>", tag: "button" },
    { n: 2, find: ">Keep it</button>", tag: "button", all: true },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div", all: true },
  ],
  // The empty sign, the walk-back's neighbour: scanExempt the same way, so only
  // the dialog's own pair and the scrim it sits on carry numbers. The
  // `context` chip draws the dialog twice, one copy shown at a time, and both
  // copies take the numbers: one edge covers each pair.
  EmptySignConfirm: [
    { n: 1, find: ">Set it anyway</button>", tag: "button", all: true },
    { n: 2, find: ">Keep it</button>", tag: "button", all: true },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div", all: true },
  ],
  HelpDialog: [
    { n: 1, find: ">Close</button>", tag: "button" },
    { n: 2, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  ReplyPadHelp: [
    { n: 1, find: ">Close</button>", tag: "button" },
    { n: 2, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  DiscardConfirm: [
    { n: 1, find: ">Keep writing</button>", tag: "button" },
    { n: 2, find: ">Discard</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
});

/* THE NOTIFICATIONS ROUND'S THREE BOARDS. The list borrows the chronicle's row
   anatomy, and each row is its own via — seven kinds, seven destinations. The
   lit feed is `Feed`'s numbering exactly; only its bell's accessible name
   differs, which is why that marker sits here and not in the sweep below. */
Object.assign(FLOW_MARKERS, {
  Notifications: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: "> commented on your post</span>", tag: "button" },
    { n: 2, find: ">A deleted account commented on your post</span>", tag: "button" },
    { n: 3, find: "> replied to your comment</span>", tag: "button" },
    { n: 3, find: ">A deleted account replied to your comment</span>", tag: "button" },
    { n: 4, find: "> gave an opinion on you</span>", tag: "button" },
    { n: 4, find: ">A deleted account gave an opinion on you</span>", tag: "button" },
    // Each kind twice: the `actor` chip's deleted copy (round 62) is the same
    // door, its sentence opening `A deleted account`.
    { n: 5, find: "> mentioned you</span>", tag: "button" },
    { n: 5, find: ">A deleted account mentioned you</span>", tag: "button" },
    // Round 82: the citation's verb is the `piece` chip's (`cited your
    // comment`), so the row is found by its hole.
    { n: 6, find: "> {{citeAct}}</span>", tag: "button" },
    { n: 6, find: ">A deleted account {{citeAct}}</span>", tag: "button" },
    { n: 7, find: "> landed through your vouch</span>", tag: "button" },
    { n: 7, find: ">A deleted account landed through your vouch</span>", tag: "button" },
    { n: 8, find: "> approved your application</span>", tag: "button" },
    { n: 8, find: ">A deleted account approved your application</span>", tag: "button" },
    ...nav(9),
    // The eighth kind arrived after the list was numbered, and a row inserted
    // mid-list would renumber five nav edges to say nothing new: the badge is
    // an identity, not a position (the settings page's own rule).
    { n: 14, find: "> is ready for your approval</span>", tag: "button" },
    { n: 14, find: ">A deleted account is ready for your approval</span>", tag: "button" },
    // The ninth, the eighth's twin (the reject extension), taking its next
    // free number for the same reason.
    { n: 15, find: "> closed your application</span>", tag: "button" },
    { n: 15, find: ">A deleted account closed your application</span>", tag: "button" },
    // The tenth, the opinion row's sibling (PR-72), the next free number.
    { n: 16, find: "> walked back their opinion on you</span>", tag: "button" },
    { n: 16, find: ">A deleted account walked back their opinion on you</span>", tag: "button" },
    // The `load` chip's two Retries (seam 248), the next free numbers.
    { n: 17, find: 'data-node="notifications.list.moreFault.retry"', tag: "button" },
    { n: 18, find: 'data-node="notifications.list.fault.retry"', tag: "button" },
    // CoGra's two rows, the `actor` chip's `cogra` (round 89), the next free
    // numbers.
    { n: 19, find: ">CoGra updated the Terms.</span>", tag: "button" },
    { n: 20, find: ">CoGra updated the Privacy Policy.</span>", tag: "button" },
  ],
  /* ── The Feed score’s drill-down (backlog item 13) ─────────────────────
     The path rows and the step rows carry one number each: they are one control
     the reader meets four times and twice, exactly as a repeated per-post control
     is, so one edge covers them (readme §13, canvas pages and flows). Each is
     found by the words it ends on rather than by an accessible name, because the
     row IS its content — a label naming it "a path" would say less than the
     trace already does. */
  FeedEntry: [
    // The way back is the `from` chip's hole (round 88), as ProfileOther's is.
    { n: 1, find: 'aria-label="{{backLabel}}"', tag: "a" },
    { n: 2, find: ">Through ", tag: "button", all: true },
    ...nav(4),
  ],
  FeedEntryMoved: [
    { n: 1, find: `aria-label="Back to feed"`, tag: "a" },
    ...nav(2),
  ],
  RankPath: [
    { n: 1, find: `aria-label="Back to the paths"`, tag: "a" },
    { n: 2, find: "border-radius:var(--radius-medium);background:var(--surface-card);padding:var(--space-3)", tag: "button", all: true },
    ...nav(3),
  ],
  RankHop: [
    { n: 1, find: `aria-label="Back to the path"`, tag: "a" },
    { n: 2, find: ">Show them</button>", tag: "button" },
    ...nav(3),
  ],
  RankRecords: [
    { n: 1, find: `aria-label="Back to the step"`, tag: "a" },
    ...nav(2),
  ],
  /* The opinions sheet (backlog item 55). Its rows are `StanceRow`s and carry no
     accessible name of their own — the person IS the row — so the marker finds
     the master’s own geometry, the way the media markers find a crop’s
     aspect ratio. */
  PostOpinions: [
    { n: 1, find: "min-height:56px;border:0;background:none;padding:6px 16px", tag: "button", all: true },
    { n: 2, find: `class="cg-scrim-in"`, tag: "div", all: true },
    // The rows not coming (jakob 2026-12-28, X10).
    { n: 3, find: ">Retry</button>", tag: "button" },
  ],
  CommentOpinionsEmpty: [
    { n: 1, find: `class="cg-scrim-in"`, tag: "div", all: true },
  ],
  /* The inbound sheet and its empty twin — the opinions pair's anatomy exactly,
     because they are the same two doors onto a different list. */
  CitedBy: [
    { n: 1, find: "min-height:var(--touch-target-min);width:100%;border:0", tag: "button", all: true },
    { n: 2, find: `class="cg-scrim-in"`, tag: "div", all: true },
    // The rows not coming (jakob 2026-12-28, X10).
    { n: 3, find: ">Retry</button>", tag: "button" },
  ],
  CommentCitedByEmpty: [
    { n: 1, find: `class="cg-scrim-in"`, tag: "div", all: true },
  ],
  // The comment's tags-and-references sheet over the thread (round 62, B5):
  // `RefsSheet`'s doors, the thread's wash the way back.
  CommentRefsSheet: [
    { n: 1, find: ">glovebox<", tag: "button" },
    { n: 1, find: ">coastroad<", tag: "button" },
    { n: 2, find: ">Salt maps of the coast road<", tag: "button" },
    { n: 3, find: `class="cg-scrim-in"`, tag: "div", all: true },
  ],
  NotificationsEmpty: [{ n: 1, find: 'aria-label="Back to feed"', tag: "a" }, ...nav(2)],
  /* The chats coming-soon screen (item 68) numbers like the bell's empty list:
     the same back-plus-nav anatomy, because it is the same list surface with
     nothing in it. */
  ChatsComingSoon: [{ n: 1, find: 'aria-label="Back to feed"', tag: "a" }, ...nav(2)],
  FeedUnread: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    ...signedPost({ author: 2, menu: 3, more: 5, topic: 6, stance: 8, score: 9 }),
    { n: 4, find: "aspect-ratio:1.91 / 1", tag: "div" },
    { n: 7, find: ">· 1 reference<", tag: "button" },
    { n: 10, find: 'aria-label="3 comments"', tag: "button" },
    { n: 10, find: 'aria-label="1 comment"', tag: "button" },
    ...nav(11),
    { n: 18, find: 'aria-label="Notifications — something new"', tag: "button" },
  ],
});

/* The account-deletion round (jakob 2026-09-11). The request screen and its
   mail state are task-flow columns and number like the credential screens; the
   grace state and its cancel are `Feed`'s numbering exactly, for `FeedUnread`'s
   reason — they draw the same root under a band and a snackbar, so a different
   numbering would say the surface changed when only the shell did. The band's
   Cancel takes the board's next free number after the three sweeps below. */
Object.assign(FLOW_MARKERS, {
  DeleteAccount: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: ">Also remove what I posted</span>", tag: "label" },
    { n: 3, find: ">Send the confirmation link</button>", tag: "button" },
    // The applicant's case (its reader chip): the commitment that deletes at
    // once, appended so no via renumbers.
    { n: 4, find: ">Delete my account</button>", tag: "button" },
  ],
  DeleteAccountMail: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: ">Resend the link</button>", tag: "button" },
  ],
  FeedDeleting: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    ...signedPost({ author: 2, menu: 3, more: 5, topic: 6, stance: 8, score: 9 }),
    { n: 4, find: "aspect-ratio:1.91 / 1", tag: "div" },
    { n: 7, find: ">· 1 reference<", tag: "button" },
    { n: 10, find: 'aria-label="3 comments"', tag: "button" },
    { n: 10, find: 'aria-label="1 comment"', tag: "button" },
    ...nav(11),
    { n: 19, find: ">Cancel</button>", tag: "button" },
    // The band's refused Cancel (round 88, lane E; the cancel chip's failed): its Retry.
    { n: 20, find: 'data-node="feed.deletionBand.fault.retry"', tag: "button" },
  ],
  DeleteAccountCanceled: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    ...signedPost({ author: 2, menu: 3, more: 5, topic: 6, stance: 8, score: 9 }),
    { n: 4, find: "aspect-ratio:1.91 / 1", tag: "div" },
    { n: 7, find: ">· 1 reference<", tag: "button" },
    { n: 10, find: 'aria-label="3 comments"', tag: "button" },
    { n: 10, find: 'aria-label="1 comment"', tag: "button" },
    ...nav(11),
  ],
  // The husk's page is the other-profile page with its identity placeholdered
  // (the redacted-actor law), so it wires like one — minus Message, which needs
  // a person there is none of. The ⋮ is appended last (jakob 2026-09-12), so no
  // via on this board renumbers behind it.
  ProfileDeleted: [
    { n: 1, find: 'aria-label="Back to feed"', tag: "a" },
    { n: 2, find: ' Opinions received"', tag: "button" },
    { n: 12, find: ' Opinions given"', tag: "button" },
    // The `reader` chip: each anchor's spoken name is a hole, as `ProfileOther`'s.
    { n: 3, find: 'aria-label="{{readerPersonName}}"', tag: "button" },
    { n: 3, find: ">Choose your opinion on this account</button>", tag: "button" },
    { n: 4, find: 'aria-label="Posts"', tag: "button", all: true },
    { n: 4, find: 'aria-label="Comments"', tag: "button", all: true },
    { n: 4, find: 'aria-label="Everything"', tag: "button", all: true },
    // Whole lines, end and all: the landing's card carries the first one's words (round 49).
    { n: 5, find: "Three mornings on the wall, watching the tide come in over the flats.</span", tag: "button" },
    { n: 5, find: "The tunnel is faster", tag: "button" },
    { n: 5, find: "Low sun on the salt crust", tag: "button" },
    // The `contents` chip's swept acts (round 58) open as the kept ones do.
    { n: 5, find: ">Removed by its author</span></span>", tag: "button", all: true },
    ...nav(6),
    { n: 11, find: 'aria-label="More about this account"', tag: "button" },
    // The Posts landing's card, kept or removed (round 49, jakob 2026-11-17).
    { n: 13, find: '<a href="/u/marlow"', tag: "a", all: true },
    { n: 14, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 15, find: 'aria-label="{{readerPostName}}"', tag: "button", all: true },
    { n: 15, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
    { n: 16, find: ">Feed score</span>", tag: "button", all: true },
    { n: 17, find: 'aria-label="2 comments"', tag: "button", all: true },
    { n: 18, find: 'aria-label="Share this post"', tag: "button", all: true },
  ],
});

/* THE REJECT EXTENSION'S TWO BOARDS (jakob 2026-09-15). They are declared
   ABOVE the three band sweeps on purpose: a sweep pushes onto
   `FLOW_MARKERS[board] ??= []`, so an Object.assign running after one would
   replace the array it filled and drop the markers it had just added.

   `ApplicantRejected` IS `ApplicantWaiting`'S NUMBERING, to the number. It is
   the same shell with one card swapped, so every control it shares keeps the
   badge it already had — the three sweeps below name it beside its sibling at
   the same numbers — and the card's own control takes 17, the number the
   dismissal it replaced was using. A board that renumbers what it inherited
   makes two boards of one anatomy disagree for no reason.

   `VouchAskPad` IS `ApprovePad`'S, for the same reason: the same pad doing the
   same act, so the same four numbers in the same order. Its card's `Not now`
   and its way back sit under the wash and carry none, exactly as
   `VouchBackPad`'s `Got it` does — they carry their numbers one board
   earlier instead, on `VouchAsk`, which is the same surface with the pad
   closed and nothing dimmed. The landing numbers what a landing has: the way back, the decline,
   and the affordance that opens the pad. */
Object.assign(FLOW_MARKERS, {
  ApplicantRejected: [
    ...post({ author: 1, menu: 2, media: 3, more: 4, topic: 5, refs: 6, stance: 7, score: 8, comments: 9 }),
    secondComments(9),
    ...nav(10),
    { n: 17, find: 'aria-label="Copy your ask link"', tag: "button" },
    { n: 20, find: 'what your feed shows"', tag: "button" },
  ],
  VouchAsk: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: ">Not now</button>", tag: "button" },
    { n: 3, find: 'aria-label="Give your opinion on @noor"', tag: "button" },
    { n: 3, find: ">Choose your opinion on @noor</button>", tag: "button" },
  ],
  VouchAskPad: [
    { n: 1, find: 'aria-label="How vouching works"', tag: "button" },
    { n: 2, find: 'aria-label="Opinion', tag: "div" },
    { n: 2, find: ">Choose your opinion on @noor</button>", tag: "button" },
    { n: 3, find: ">Cancel</button>", tag: "button" },
    { n: 4, find: ">Set</button>", tag: "button" },
  ],
});

/* THE WORDS-ONLY VEIL (the check round's Q5, 2026-10-06): `Feed`'s anatomy and
   `Feed`'s numbers — the band sweeps below name it at Feed's own — and the
   veil's `Show` as the next free number. Declared above the sweeps for the
   reject extension's reason. */
Object.assign(FLOW_MARKERS, {
  FeedWordsSensitive: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    ...signedPost({ author: 2, menu: 3, more: 5, topic: 6, stance: 8, score: 9 }),
    { n: 4, find: "aspect-ratio:1.91 / 1", tag: "div" },
    { n: 7, find: ">· 1 reference<", tag: "button" },
    { n: 10, find: 'aria-label="3 comments"', tag: "button" },
    { n: 10, find: 'aria-label="1 comment"', tag: "button" },
    ...nav(11),
    { n: 19, find: ">Show</button>", tag: "button" },
  ],
});

/* The band's Chats affordance (jakob 2026-09-01): CograBand carries it on
   every tab root, so every wired band board gets the marker in one sweep —
   the number is each board's next free one, the edge points at the chat
   surface's gap (guest boards: the guest gate's). */
const BAND_CHATS = {
  Main: 18, FeedBare: 18, ApplicantFeed: 18, ApplicantWaiting: 15,
  ApplicantRejected: 15, ApplicantLanding: 15, ApplicantFellThrough: 15,
  VouchBack: 18, KeyElsewhere: 17, ComposeExpired: 18, Explore: 8,
  Feed: 16, FeedUnread: 16, FeedScrolled: 16, FeedDeleting: 16, DeleteAccountCanceled: 16,
  FeedNarrowed: 16, FeedNothing: 8, FeedFar: 16, FeedHidden: 15,
  FeedGallery: 15, FeedCover: 17, FeedWordsSensitive: 16,
  WalletComingSoon: 6,
};
for (const [board, n] of Object.entries(BAND_CHATS)) {
  (FLOW_MARKERS[board] ??= []).push({ n, find: 'aria-label="Chats"', tag: "button" });
}

/* THE BELL RIDES THE BAND (jakob 2026-09-11), right-most on every bottom-bar
   root, so it sweeps exactly as chats does: each board's next free number, and
   one edge each into the notifications list. The guest boards are absent
   because they opt out of the bell — nothing can be addressed to an account
   that does not exist. `FeedUnread` is absent because its bell wears the unread
   name and carries its marker in its own list above. */
const BAND_BELL = {
  ApplicantFeed: 20, ApplicantWaiting: 18, VouchBack: 20, KeyElsewhere: 19,
  ApplicantRejected: 18, ApplicantLanding: 18, ApplicantFellThrough: 18,
  ComposeExpired: 20, Explore: 9,
  Feed: 18, FeedScrolled: 18, FeedDeleting: 18, DeleteAccountCanceled: 18,
  FeedNarrowed: 18, FeedNothing: 9, FeedFar: 18, FeedGallery: 17, FeedHidden: 17,
  FeedCover: 19, FeedWordsSensitive: 18,
  WalletComingSoon: 7,
  Profile: 15, ProfileApplicant: 15,
};
for (const [board, n] of Object.entries(BAND_BELL)) {
  (FLOW_MARKERS[board] ??= []).push({ n, find: 'aria-label="Notifications"', tag: "button" });
}

/* SHARE JOINED THE ACTION ROW (jakob, review round 1), so every board drawing a
   post card grew one control. Like the band's chats, it is stamped in one sweep
   at each board's next free number — one edge each, all of them handing off to
   the platform's own sheet. */
const CARD_SHARE = {
  Main: 19, FeedBare: 19, ApplicantFeed: 19, ApplicantWaiting: 16, VouchBack: 19,
  ApplicantRejected: 16, ApplicantLanding: 16, ApplicantFellThrough: 16,
  KeyElsewhere: 18, Feed: 17, FeedUnread: 17, FeedDeleting: 17, DeleteAccountCanceled: 17,
  FeedNarrowed: 17, FeedScrolled: 17, FeedFar: 17, FeedGallery: 16, FeedHidden: 16,
  FeedCover: 18, ComposeExpired: 19, ComposeLanded: 14, Removed: 11, ProfilePosts: 21, FeedWordsSensitive: 17,
};
for (const [board, n] of Object.entries(CARD_SHARE)) {
  (FLOW_MARKERS[board] ??= []).push({ n, find: 'aria-label="Share this post"', tag: "button", all: true });
}

/* THE TAG ROUND'S FIVE BOARDS. The page borrows the feed card's whole anatomy,
   so it borrows the feed boards' numbering with it; the two picker states
   borrow `ReferencePicker`'s.

   ONE VIA STILL CARRIES EVERY SKIP-LINK ON THE PAGE (backlog item 46.1). The
   skip-link's text now names its target — `StanceControl`'s `targetLabel`,
   the same source the face beside it reads — so the three on this page (two
   posts, one comment) no longer share one anonymous "Choose your opinion". The
   VIA NUMBERING ITSELF is unchanged here: it is still one edge for all three,
   where each FACE keeps its own (a post's, a comment's). Splitting the via to
   match is a graph.json call, left standing for jakob to rule on. THE TOPIC'S
   OWN skip-link (the topic round, 2026-09-14) joins via 2 under that same
   convention \u2014 it is the page's accessible path, and the page has one; its
   FACE takes the next free number, 15, because every other face on the page
   has its own. THE TOPIC ROW'S SHARE (2026-10-01) joins the posts' share at
   11: one glyph, one outcome — the platform's own sheet — whatever it shares.

   BOTH STATES OF THE PAGE READ THE SAME LIST. The body is one helper
   (`TagPageBody`), so the markers are one list too: `topicStance` is the only
   thing the held state changes, since an anchor with a bundle behind it says so
   in its accessible name. */
const tagPageBody = ({ topicStance }) => [
  { n: 1, find: 'aria-label="Back to Explore"', tag: "a" },
  { n: 2, find: ">Choose your opinion on #saltmaps</button>", tag: "button" },
  { n: 2, find: ">Choose your opinion on this post</button>", tag: "button", all: true },
  // `all`: `TagPage`'s `comment` chip draws the comment row twice (round 58).
  { n: 2, find: ">Choose your opinion on this comment</button>", tag: "button", all: true },
  { n: 3, find: '<a href="/u/', tag: "a", all: true },
  { n: 4, find: 'aria-label="More on this post"', tag: "button", all: true },
  { n: 5, find: ">More</button>", tag: "button", all: true },
  { n: 6, find: "scroll-snap-type:x mandatory", tag: "div" },
  { n: 7, find: '<a href="/t/', tag: "a", all: true },
  { n: 8, find: 'aria-label="Your opinion on this post', tag: "button", all: true },
  { n: 9, find: ">Feed score</span>", tag: "button", all: true },
  // `all`: `TagPage`'s `post` chip draws the first row twice (round 57).
  { n: 10, find: 'aria-label="2 comments"', tag: "button" },
  { n: 10, find: 'aria-label="1 comment"', tag: "button", all: true },
  { n: 11, find: 'aria-label="Share this post"', tag: "button", all: true },
  { n: 11, find: 'aria-label="Share #saltmaps"', tag: "button" },
  { n: 12, find: ">On \u201c", tag: "button", all: true },
  { n: 13, find: 'aria-label="More on this comment"', tag: "button", all: true },
  { n: 14, find: 'aria-label="Your opinion on this comment', tag: "button", all: true },
  { n: 15, find: topicStance, tag: "button" },
  // The tagged comment's tags line (round 63): its count, the door to the
  // comment's tags-and-references sheet — after `TagPage`'s 16 and 17.
  { n: 18, find: ">· 1 reference</button>", tag: "button", all: true },
];

Object.assign(FLOW_MARKERS, {
  // The `load` chip's `failed` copy (round 48) repeats the header's back and adds Retry.
  TagPage: [
    { n: 1, find: 'aria-label="Back to Explore"', tag: "a", all: true },
    // The `reader` chip (round 63): each anchor's spoken name is a hole, the
    // member's or the borrowed view's (`ANCHOR_NAME`), so its find is the hole.
    ...tagPageBody({ topicStance: 'aria-label="{{readerTopicName}}"' }).filter((m) => m.n !== 1 && m.n !== 14),
    { n: 8, find: 'aria-label="{{readerTobiasName}}"', tag: "button" },
    { n: 8, find: 'aria-label="{{readerSolName}}"', tag: "button" },
    { n: 14, find: 'aria-label="{{readerAdaName}}"', tag: "button", all: true },
    { n: 16, find: ">Retry</button>", tag: "button" },
    // The `comment` chip's clip (round 62): its sound, the next free number.
    { n: 17, find: 'aria-label="Turn sound on"', tag: "button" },
    // The `leftOut` chip (round 83; blessed 2026-12-04): the quiet line's "?", its
    // dialog's Close and scrim, Settings' section-help numbers' pattern.
    // `all`: the `all` value's copy under its empty sentence (round 83 part h).
    { n: 19, find: 'aria-label="Removed things"', tag: "button", all: true },
    { n: 20, find: ">Close</button>", tag: "button" },
    { n: 21, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  /* The page a moment after a hide (item 83): the same body, so the same
     markers; the snackbar's Undo takes the next free number. */
  TagPageHidden: [
    ...tagPageBody({ topicStance: 'aria-label="Give your opinion on #saltmaps"' }),
    { n: 16, find: ">Undo</button>", tag: "button" },
  ],
  /* The same page with the topic held \u2014 the same markers, one find apart: an
     anchor with a bundle behind it says so in its own accessible name. */
  TagPageHeld: tagPageBody({ topicStance: 'aria-label="Your opinion on #saltmaps' }),
  /* The topic's own pad, bloomed over the held page. `PadStanding`'s five
     numbers exactly — same anatomy, the walk-away taking the third and the two
     decisions shifting past it — because the record family changes the words
     at the edges and nothing else. Only the PAD's controls are stamped: the
     page beneath is drawn whole and its own controls are `TagPageHeld`'s, read
     on that board. The "?" keeps the ordinary control's name, since a named
     pad belongs to a board that named it (ruling A7) and this one does not. */
  TagPageHeldPad: [
    { n: 1, find: 'aria-label="How opinions work"', tag: "button" },
    { n: 2, find: 'aria-label="Opinion pad for #saltmaps"', tag: "div" },
    { n: 2, find: ">Choose your opinion on #saltmaps</button>", tag: "button" },
    { n: 3, find: ">Disconnect</button>", tag: "button" },
    { n: 4, find: ">Cancel</button>", tag: "button" },
    { n: 5, find: ">Set</button>", tag: "button" },
  ],
  /* The emptied page carries the topic's own row and nothing else, so the two
     numbers the row needs are the two it gets: the page's accessible path at 2,
     by the family's convention, and the face at the next free number — which
     here is 3, because no post or comment face stands between them. The
     row's share, which closes it, takes 4. */
  TagPageEmpty: [
    { n: 1, find: 'aria-label="Back to Explore"', tag: "a" },
    { n: 2, find: ">Choose your opinion on #slipwaylight</button>", tag: "button" },
    { n: 3, find: 'aria-label="{{readerTopicName}}"', tag: "button" },
    { n: 4, find: 'aria-label="Share #slipwaylight"', tag: "button" },
  ],
  TagPicker: [
    { n: 1, find: 'aria-label="Back to the post"', tag: "a" },
    { n: 2, find: 'aria-label="Tagging"', tag: "button" },
    { n: 3, find: ">salt<", tag: "div" },
    { n: 4, find: 'data-node-key="salt"', tag: "button" },
    { n: 4, find: ">saltmaps<", tag: "button" },
    { n: 4, find: ">saltcrust<", tag: "button" },
    { n: 5, find: ">Done</button>", tag: "button" },
    // The staged section's × (the closing batch, 2026-10-01), appended so no
    // via renumbers.
    { n: 6, find: 'aria-label="Remove saltmarsh"', tag: "button" },
    { n: 6, find: 'aria-label="Remove saltflats"', tag: "button" },
    // The `fault` state's Retry (round 25, the fault family), appended.
    { n: 7, find: 'data-node="tagPicker.fault.retry"', tag: "button" },
    // Round 31: the staged rows of `seven` and `cap`, each × via 6's edge,
    // and the door under the three, appended.
    { n: 6, find: 'aria-label="Remove lowtide"', tag: "button", all: true },
    { n: 6, find: 'aria-label="Remove cartography"', tag: "button" },
    { n: 6, find: 'aria-label="Remove estuary"', tag: "button" },
    { n: 6, find: 'aria-label="Remove tidetables"', tag: "button" },
    { n: 6, find: 'aria-label="Remove photography"', tag: "button" },
    { n: 8, find: ">Show all</button>", tag: "button", all: true },
  ],
  TagPickerTyping: [
    { n: 1, find: 'aria-label="Back to the post"', tag: "a" },
    { n: 2, find: 'aria-label="Tagging"', tag: "button" },
    { n: 3, find: ">#SaltMaps<", tag: "div" },
    { n: 4, find: ">saltmaps<", tag: "button" },
    { n: 5, find: ">Done</button>", tag: "button" },
  ],
  TagPickerRefused: [
    { n: 1, find: 'aria-label="Back to the post"', tag: "a" },
    { n: 2, find: 'aria-label="Tagging"', tag: "button" },
    // The typed name is the `refusal` chip's hole (round 48).
    { n: 3, find: ">{{typed}}<", tag: "div" },
    { n: 4, find: ">Done</button>", tag: "button" },
  ],
  TagPad: [
    { n: 1, find: 'aria-label="The pair this tag signs"', tag: "div" },
    { n: 2, find: ">Un-tag</button>", tag: "button" },
    { n: 3, find: ">Done</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 5, find: ">Set exact values for #saltmaps</button>", tag: "button" },
  ],
  // The composer's twin of the pad. It has no `Withdraw` — nothing is signed on
  // that path yet — so its live things are the pad, `Done`, the scrim and the
  // non-drag route hidden until focused.
  TagPadCompose: [
    { n: 1, find: 'aria-label="The pair this tag signs"', tag: "div" },
    { n: 2, find: ">Done</button>", tag: "button" },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 4, find: ">Set exact values for #coastroad</button>", tag: "button" },
  ],
  // The citation's twin of TagPad — the same pad over two signed axes, because
  // both of a citation's parameters are signed. Same controls.
  RefPair: [
    { n: 1, find: 'aria-label="The pair this citation signs"', tag: "div" },
    { n: 2, find: ">Done</button>", tag: "button" },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 4, find: ">Set exact values for The long way home — @ada</button>", tag: "button" },
  ],
  // The standing citation's sheet on an edit — RefPair's controls, and the
  // removal in the walk-away's slot.
  RefPairEdit: [
    { n: 1, find: 'aria-label="The pair this citation signs"', tag: "div" },
    { n: 2, find: ">Remove citation</button>", tag: "button" },
    { n: 3, find: ">Done</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 5, find: ">Set exact values for {{refName}}</button>", tag: "button" },
  ],
});

export function applyFlowMarkers(name, html) {
  const markers = FLOW_MARKERS[name];
  if (!markers) return html;
  for (const { n, find, tag, all, skip = 0 } of markers) {
    let from = 0;
    let hits = 0;
    let skipped = 0;
    for (;;) {
      const at = html.indexOf(find, from);
      if (at === -1) break;
      /* `skip`: the first matches belong to a covered layer beneath, the
         same markup a sheet over it repeats (round 31's pickers); only the
         sheet's are stamped. */
      if (skipped < skip) {
        skipped += 1;
        from = at + find.length;
        continue;
      }
      const tagStart = html.lastIndexOf(`<${tag}`, at);
      if (tagStart === -1) throw new Error(`${name}: no <${tag}> before marker ${n} (${find})`);
      const stamped = html.slice(tagStart).replace(new RegExp(`^<(${tag})(?=[\\s>])`), `<$1 data-flow="${n}"`);
      if (stamped === html.slice(tagStart)) throw new Error(`${name}: marker ${n} failed to stamp <${tag}>`);
      html = html.slice(0, tagStart) + stamped;
      from = at + find.length + 16;
      hits += 1;
      if (!all) break;
    }
    if (hits === 0) throw new Error(`${name}: marker ${n} (${find}) matched nothing — markup drifted`);
  }
  return html;
}

/* THE INVITES ROUND'S SEVEN BOARDS (2026-09-15).

   `Invites` IS THE ONLY ONE THAT SCANS. The other five over it are `scanExempt`
   — a sheet, a wash or a dialog covers the page, and what is covered is inert —
   so they number the surface on top and nothing beneath it.

   A REPEATED CONTROL KEEPS ONE NUMBER, the rule the feed's post cards and the
   Saved list's Unsave already follow. Two live-link cards means two copies and
   two Revokes, and on `InviteCreated` a third copy inside the sheet: one act,
   one outcome, one edge. The sheet carries one copy control and it is the
   link's: the link is the only shape the capability takes on screen.

   THE CLOSE IS ONE CONTROL ON TWO ROWS, so one edge covers it — and the dialog
   it raises names one of them, the way `SeveranceConfirm` names one target for
   the two routes into it. */
Object.assign(FLOW_MARKERS, {
  Invites: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">New invite</button>", tag: "button" },
    { n: 3, find: ">@imke<", tag: "button" },
    { n: 3, find: ">@vora81<", tag: "button" },
    { n: 3, find: ">@vora82<", tag: "button" },
    { n: 3, find: ">@vora83<", tag: "button" },
    { n: 4, find: ">@rafa<", tag: "button" },
    { n: 5, find: 'aria-label="Close @imke&#x27;s application"', tag: "button" },
    { n: 5, find: 'aria-label="Close @vora81&#x27;s application"', tag: "button" },
    { n: 5, find: 'aria-label="Close @vora82&#x27;s application"', tag: "button" },
    { n: 5, find: 'aria-label="Close @vora83&#x27;s application"', tag: "button" },
    { n: 5, find: 'aria-label="Close @rafa&#x27;s application"', tag: "button" },
    { n: 6, find: 'aria-label="Copy the link"', tag: "button", all: true },
    { n: 7, find: ">Revoke</button>", tag: "button", all: true },
    // The `revoke` chip's in-flight reading of the same control.
    { n: 7, find: ">Revoking…</button>", tag: "button" },
    // The `revoke` chip's failed: the line's Retry, last on the card
    // (backlog 385), at the next free number.
    { n: 15, find: 'data-node="invites.link.revokeFault.retry"', tag: "button" },
    { n: 8, find: ">Close all</button>", tag: "button" },
    // The kept approval's row (the `kept` chip), head of Applications.
    { n: 9, find: ">@noor<", tag: "button" },
    { n: 5, find: 'aria-label="Close @noor&#x27;s application"', tag: "button" },
    // The people you let in (the `letIn` chip; round 38, jakob's J3): every
    // row opens its person's profile, a deleted one's the deleted account's
    // page — one act, one edge.
    { n: 11, find: 'data-node="invites.person"', tag: "button", all: true },
    { n: 11, find: 'data-node="invites.redactedPerson"', tag: "button" },
    // Round 40: the list's door under its third row (the `letIn` chip's
    // `more`), appended so no via renumbers.
    { n: 12, find: 'data-node="invites.peopleDoor"', tag: "button" },
    // Round 43: the queue's door under its third row (the `applications`
    // chip's `capped`), appended so no via renumbers.
    { n: 13, find: 'data-node="invites.applicationsDoor"', tag: "button" },
    // Round 46: Live links' door under the third link (the `links` chip).
    { n: 14, find: 'data-node="invites.linksDoor"', tag: "button" },
  ],
  RejectAllConfirm: [
    { n: 1, find: ">Close them</button>", tag: "button" },
    { n: 2, find: ">Keep them</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
    // Round 82: the closing failed after Close (`answer`'s `closedFailed`),
    // the group's Retry, `FeedRemoveConfirm`'s fourth.
    { n: 4, find: ">Retry</button>", tag: "button" },
  ],
  InvitesEmpty: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">Create invite</button>", tag: "button" },
    // Round 43: the "?" beside Create invite.
    { n: 3, find: 'aria-label="How vouching works"', tag: "button" },
  ],
  InviteNew: [
    { n: 1, find: ">Only one person can use it</span>", tag: "button" },
    { n: 2, find: ">Expires after</span>", tag: "button" },
    { n: 3, find: ">Create invite</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  // Two sheets, two washes, one number: outside the sheet is outside it
  // (`CommentMenu`'s own rule, cited).
  InviteExpiry: [
    { n: 1, find: 'name="invite-expiry"', tag: "label", all: true },
    { n: 2, find: 'class="cg-scrim-in"', tag: "div", all: true },
  ],
  InviteCreated: [
    { n: 1, find: 'aria-label="Copy the link"', tag: "button", all: true },
    { n: 2, find: ">Share link</button>", tag: "button" },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  // The pad's own anatomy, `VouchBackPad`'s numbering exactly — the same four
  // controls in the same order, because it is the same master doing the same
  // job from the other side of the handshake. No `Walk it back`: a first vouch
  // has no bundle to walk back, so the third number is Cancel here as it is
  // there. The wash carries no edge, likewise: it is a wash, and the pad's own
  // Cancel is the way out.
  ApprovePad: [
    { n: 1, find: 'aria-label="How vouching works"', tag: "button" },
    { n: 2, find: 'aria-label="Opinion', tag: "div" },
    { n: 2, find: ">Choose your opinion on @rafa</button>", tag: "button" },
    { n: 3, find: ">Cancel</button>", tag: "button" },
    { n: 4, find: ">Set</button>", tag: "button" },
  ],
  RejectConfirm: [
    { n: 1, find: ">Close it</button>", tag: "button" },
    { n: 2, find: ">Keep it</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
    // Round 82: the closing failed after Close (`answer`'s `closedFailed`),
    // its row's Retry, `FeedRemoveConfirm`'s fourth.
    { n: 4, find: ">Retry</button>", tag: "button" },
  ],
});

// The onboarding intro (the batch-rulings round). Two controls per card and the
// same two numbers on all five, because it is one frame drawn five times: Skip
// leads, the way it stands top-right on every card, and the forward button
// follows. The pager dots carry no number — they are an indicator, not a
// control (`_shared.jsx`, the intro block).
// The About page: the way out, and the nine topic rows.
Object.assign(FLOW_MARKERS, {
  About: [
    { n: 1, find: 'aria-label="{{pageBack}}"', tag: "a" },
    // Nine rows, one control doing the same thing to its own topic — so they
    // share a number the way a feed's repeated per-post controls do, and one
    // edge covers them all.
    { n: 2, find: "aria-expanded=", tag: "button", all: true },
  ],
  // The legal pair's reading pages: the way out, then what the text carries.
  // 2 is TermsAccept's Accept, so the shared controls count from 3 on all three.
  Terms: [
    { n: 1, find: 'aria-label="{{pageBack}}"', tag: "a" },
    { n: 3, find: 'data-node="terms.text.language"', tag: "button" },
    { n: 4, find: ">{{contentsWord}}</span>", tag: "button" },
    // Contents' entries and the links inside the text that point at this page:
    // one act, one number.
    { n: 5, find: 'href="#section-', tag: "a", all: true },
    { n: 6, find: 'href="https://example.org/', tag: "a", all: true },
    { n: 7, find: 'href="mailto:', tag: "a", all: true },
    { n: 8, find: 'href="/privacy"', tag: "a", all: true },
    { n: 9, find: ">Retry</button>", tag: "button" },
  ],
  Privacy: [
    { n: 1, find: 'aria-label="{{pageBack}}"', tag: "a" },
    { n: 3, find: 'data-node="privacy.text.language"', tag: "button" },
    { n: 4, find: ">{{contentsWord}}</span>", tag: "button" },
    // Contents' entries and the links inside the text that point at this page:
    // one act, one number.
    { n: 5, find: 'href="#section-', tag: "a", all: true },
    { n: 6, find: 'href="https://example.org/', tag: "a", all: true },
    { n: 7, find: 'href="mailto:', tag: "a", all: true },
    { n: 8, find: 'href="/terms"', tag: "a", all: true },
    { n: 9, find: ">Retry</button>", tag: "button" },
  ],
  // The Imprint, the third reading page (round 89), at the shared numbers it
  // has: no language line, no Contents, no link into itself or to the others.
  Imprint: [
    { n: 1, find: 'aria-label="{{pageBack}}"', tag: "a" },
    { n: 6, find: 'href="https://example.org/', tag: "a", all: true },
    { n: 7, find: 'href="mailto:', tag: "a", all: true },
    { n: 9, find: ">Retry</button>", tag: "button" },
  ],
  // The accept step (round 89): the way out, then Accept at the text's end.
  TermsAccept: [
    { n: 1, find: 'aria-label="Back to Notifications"', tag: "a" },
    { n: 2, find: 'data-node="terms.text.consent"', tag: "button" },
    { n: 3, find: 'data-node="terms.text.language"', tag: "button" },
    { n: 4, find: ">{{contentsWord}}</span>", tag: "button" },
    // Contents' entries and the links inside the text that point at this page:
    // one act, one number.
    { n: 5, find: 'href="#section-', tag: "a", all: true },
    { n: 6, find: 'href="https://example.org/', tag: "a", all: true },
    { n: 7, find: 'href="mailto:', tag: "a", all: true },
    { n: 8, find: 'href="/privacy"', tag: "a", all: true },
    { n: 9, find: ">Retry</button>", tag: "button" },
  ],
  // The locked door's answer (round 89): only the snackbar's action.
  FeedTermsLocked: [{ n: 1, find: ">Read them</button>", tag: "button" }],
});

const introCard = (forward) => [
  { n: 1, find: ">Skip</button>", tag: "button" },
  { n: 2, find: `>${forward}</button>`, tag: "button" },
];

Object.assign(FLOW_MARKERS, {
  OnboardingSteps: introCard("Next"),
  OnboardingShape: introCard("Next"),
  OnboardingPublic: introCard("Next"),
  OnboardingLayers: introCard("Next"),
  OnboardingVouch: introCard("Start reading"),
});

/* THE KEY-LOSS ROUND'S BOARDS (2026-09-30). Each copies the anatomy of the
   board it is a state of, so its markers reuse that board's `find` patterns;
   the two shell exemplars number only the card that is their subject, the
   rest of their shell being wired on the board that owns it (readme §13,
   Canvas pages and flows — the pattern-exemplar rule). */
Object.assign(FLOW_MARKERS, {
  KeyCeremonyUnsupported: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'href="/downloads/app-debug.apk"', tag: "a" },
  ],
  ApplicantKeyElsewhere: [
    { n: 1, find: ">Restore the key</button>", tag: "button" },
    { n: 2, find: ">Make a new key</button>", tag: "button" },
  ],
  RestoreLength: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'data-field="Recovery code"', tag: "div" },
    { n: 3, find: "Don&#x27;t remember this account on this device", tag: "label" },
    { n: 4, find: ">Restore the key</button>", tag: "button" },
  ],
  // The kept picks' review (backlog item 113): every row's × is one control
  // drawn three times, so the rows share a number — the pickers' rule.
  KeptPicksReview: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="Remove ', tag: "button", all: true },
    { n: 3, find: ">Sign them</button>", tag: "button" },
    // The kept approval's door (the `approval` chip, jakob 2026-10-05, B7).
    { n: 4, find: ">Open Invites</button>", tag: "button" },
  ],
  // Everything that did not sign (round 71): every row's Retry is one
  // control drawn per row, and so is a row's body where it opens something.
  DidntSign: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: ">Retry</button>", tag: "button", all: true },
    { n: 3, find: "border:0;background:none;padding:0", tag: "button", all: true },
    // An opinion's, a walk-back's or a vouch's half-signed row (same day).
    { n: 5, find: ">Drop it</button>", tag: "button", all: true },
  ],
  // Its seal: `ProfileEditSeal`'s five controls, in the same order.
  KeptPicksSeal: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your picks are kept"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: ">Sign the picks</button>", tag: "button" },
    { n: 5, find: ">Back</button>", tag: "button" },
    { n: 4, find: ">Signing the picks…</button>", tag: "button" },
    { n: 5, find: ">Close</button>", tag: "button" },
    { n: 6, find: ">Open Invites</button>", tag: "button" },
  ],
  YourKeyGate: [
    // The field and Show my key stand once per `fault` value: one number each.
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: 'data-field="Current recovery code"', tag: "div", all: true },
    { n: 3, find: ">Show my key</button>", tag: "button", all: true },
  ],
  SettingsBackupNone: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: ">Create my recovery code</button>", tag: "button" },
    // The `keyIs` chip's `elsewhere`: the no-backup notice's "?".
    { n: 3, find: 'aria-label="Your key"', tag: "button" },
    // The `load` chip's `failed`: whether a backup exists was not read.
    { n: 4, find: ">Retry</button>", tag: "button" },
  ],
  SettingsBackupError: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: 'data-field="Current recovery code"', tag: "div" },
    { n: 3, find: ">Create a new recovery code</button>", tag: "button" },
  ],
  // The settings page beneath is wired on `Settings`; the dialog's three
  // answers and its scrim carry this board's numbers.
  SignOutConfirm: [
    { n: 1, find: ">Make a recovery code</button>", tag: "button" },
    { n: 2, find: ">Sign out, keep them locked</button>", tag: "button" },
    { n: 3, find: ">Erase them and sign out</button>", tag: "button" },
    { n: 4, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  // The sign-out-and-clear dialog (jakob 2026-12-09): scanExempt like every
  // dialog board; its two answers and its scrim carry this board's numbers,
  // stamped on the `asking` copy.
  SignOutClear: [
    { n: 1, find: ">Cancel</button>", tag: "button" },
    { n: 2, find: ">Sign out</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  // The veil's window (jakob 2026-12-04, V1; 2026-12-21, O-V1 to O-V3):
  // scanExempt like every dialog board, the feed beneath wired on its own
  // board. The window's Show stands after the words-only veil's own Show in
  // the markup, so it is the second; the `failed` copy's snackbar carries
  // the Retry.
  ShowSensitiveConfirm: [
    { n: 1, find: ">Cancel</button>", tag: "button" },
    { n: 2, find: ">Show</button>", tag: "button", skip: 1 },
    { n: 3, find: ">Always show</button>", tag: "button" },
    { n: 4, find: "background:var(--scrim-dialog)", tag: "div" },
    { n: 5, find: ">Retry</button>", tag: "button" },
  ],
  // The switch's window (jakob 2026-12-04, V1): scanExempt like every
  // dialog board; the settings page beneath is wired on `Settings`.
  AlwaysShowConfirm: [
    { n: 1, find: ">Cancel</button>", tag: "button" },
    { n: 2, find: ">Turn on</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  // scanExempt like every dialog board: the settings page beneath is wired on
  // `Settings`. The erase is drawn once per backup chip value — one control
  // in two states, so one number.
  EraseConfirm: [
    { n: 1, find: ">Make a recovery code</button>", tag: "button" },
    { n: 2, find: ">Erase everything and sign out</button>", tag: "button", all: true },
    { n: 3, find: ">Cancel</button>", tag: "button" },
    { n: 4, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
  // scanExempt like every dialog board: the backup screen beneath is wired on
  // `SettingsBackup`, so only the warning's pair and its scrim carry numbers.
  NoScreenLock: [
    { n: 1, find: ">Go on anyway</button>", tag: "button" },
    { n: 2, find: ">Cancel</button>", tag: "button" },
    { n: 3, find: "background:var(--scrim-dialog)", tag: "div" },
  ],
});

/* THE POST-MVP TREE'S BOARDS (the push round, 2026-09-22).

   THIS TABLE IS KEYED BY BOARD NAME ACROSS EVERY TREE, which is why a
   post-MVP board never takes a canonical board's name: two `Settings` would
   stamp one tree's numbers onto the other's markup, and the mismatch would
   surface as a marker matching nothing rather than as the wrong badge — but
   only if the two boards happened to differ. The names carry their round.

   ONLY THE ROUND'S OWN CONTROLS ARE NUMBERED. The push page is not wired: its
   settings boards are EXCERPTS, and the rows on either side of the new group
   lead to canonical boards this tree's graph cannot name (readme §14 — a
   tree's graph stops at the tree). Numbering them would owe each one an edge,
   and the only honest edge available would be a gap that is not a gap. They
   get their numbers when the round migrates. */
Object.assign(FLOW_MARKERS, {
  PushSettings: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">Push notifications</span>", tag: "button" },
  ],
  PushKinds: [
    { n: 1, find: 'aria-label="Back to settings"', tag: "a" },
    { n: 2, find: ">Push notifications</span>", tag: "button" },
    { n: 3, find: ">Comments on your posts</span>", tag: "button" },
    { n: 4, find: ">Replies to your comments</span>", tag: "button" },
    { n: 5, find: ">Mentions of you</span>", tag: "button" },
    { n: 6, find: ">Citations of your posts and comments</span>", tag: "button" },
    { n: 7, find: ">Opinions on you</span>", tag: "button" },
    { n: 8, find: ">Applicants ready for your approval</span>", tag: "button" },
    { n: 9, find: ">People landing through your invites</span>", tag: "button" },
    { n: 10, find: ">Your application approved</span>", tag: "button" },
    { n: 11, find: ">Your application closed</span>", tag: "button" },
    { n: 12, find: ">Invitations to chats</span>", tag: "button" },
    { n: 13, find: ">Requests to join your chats</span>", tag: "button" },
    { n: 14, find: ">Your requests to join approved</span>", tag: "button" },
    { n: 15, find: ">New messages</span>", tag: "button" },
  ],
  NotificationsOffer: [
    { n: 1, find: ">Want these announced as they happen?<", tag: "button" },
    { n: 2, find: 'aria-label="No thanks', tag: "button" },
  ],
  PushDenied: [{ n: 1, find: 'aria-label="Back to your profile"', tag: "a" }],

  // ── The change-histories round (post-MVP) ────────────────────────────────
  // A version card's own door is its text link, and the two versions are told
  // apart by the href the board gives each one — the one part of a card that
  // is a version's own address rather than shared anatomy.
  PostHistory: [
    { n: 1, find: 'aria-label="Back to the post"', tag: "a" },
    { n: 2, find: 'href="/p/salt-maps/v/12-september"', tag: "a" },
    { n: 3, find: 'href="/p/salt-maps/v/8-september"', tag: "a" },
  ],
  PostHistoryOwn: [
    { n: 1, find: 'aria-label="Back to the post"', tag: "a" },
    { n: 2, find: ">Remove the whole post</button>", tag: "button" },
    { n: 3, find: ">Remove this version</button>", tag: "button" },
    { n: 4, find: 'href="/p/salt-maps/v/12-september"', tag: "a" },
    { n: 5, find: 'href="/p/salt-maps/v/8-september"', tag: "a" },
  ],
  PostVersionDetail: [
    { n: 1, find: 'aria-label="Back to the edit history"', tag: "a" },
    { n: 2, find: ">See the current version</button>", tag: "button" },
  ],
  PostVersionDetailMedia: [
    { n: 1, find: 'aria-label="Back to the edit history"', tag: "a" },
    { n: 2, find: ">See the current version</button>", tag: "button" },
  ],
  VersionRemoveConfirm: [
    { n: 1, find: ">Remove version</button>", tag: "button" },
    { n: 2, find: ">Keep it</button>", tag: "button" },
  ],
  CommentHistory: [{ n: 1, find: 'aria-label="Back to the comment"', tag: "a" }],
  ProfileHistory: [{ n: 1, find: 'aria-label="Back to the profile"', tag: "a" }],
  // The registers' per-version act is marked on its FIRST row only — the
  // repeated-element convention; one edge covers every version that carries it.
  CommentHistoryOwn: [
    { n: 1, find: 'aria-label="Back to the comment"', tag: "a" },
    { n: 2, find: ">Remove the whole comment</button>", tag: "button" },
    { n: 3, find: ">Remove this version</button>", tag: "button" },
  ],
  ProfileHistoryOwn: [
    { n: 1, find: 'aria-label="Back to the profile"', tag: "a" },
    { n: 2, find: ">Remove every version</button>", tag: "button" },
    { n: 3, find: ">Remove this version</button>", tag: "button" },
  ],
  HistoryMenu: [{ n: 1, find: ">Edit history</button>", tag: "button" }],
  EditedMarkerDoor: [{ n: 1, find: ">Edited</button>", tag: "button" }],
  // The split row: the two halves are marked on the FIRST row only, the
  // repeated-element convention — one edge covers every row, and two badges on
  // five rows would bury the row the split is being shown on.
  OpinionsRowDoors: [
    { n: 1, find: ">Mira Voss</span>", tag: "button" },
    { n: 2, find: 'aria-label="See how this opinion built"', tag: "button" },
  ],
  ProfileStancesDoors: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: ">Tobias Lindqvist</span>", tag: "button" },
    { n: 3, find: 'aria-label="See how this opinion built"', tag: "button" },
  ],
  PadHistoryDoor: [{ n: 1, find: ">Current opinion · see how it built</button>", tag: "button" }],
  // The timeline sheets' one "?", on the title row (`SheetTitle`'s trailing).
  StanceTimeline: [{ n: 1, find: 'aria-label="How opinions build"', tag: "button" }],
  StanceTimelinePost: [{ n: 1, find: 'aria-label="How opinions build"', tag: "button" }],
  // Two washes stack under this dialog — the sheet's and its own — so the scrim
  // is found by the DIALOG's wrapper, the one that centres the surface; the
  // bare wash string would land on the sheet's.
  TimelineHelp: [
    { n: 1, find: ">Close</button>", tag: "button" },
    { n: 2, find: "place-items:center;background:var(--scrim-dialog)", tag: "div" },
  ],

  // ── The chats round (post-MVP) ───────────────────────────────────────────
  // A list's row is marked on its FIRST row only, the repeated-element
  // convention: one edge covers every row, and its cases say where each kind
  // of row lands. The explorer's two join words are marked where each first
  // appears, for the same reason. A row's tap and its long-press are one
  // element and one number — the edge's two outcomes say which gesture lands
  // where — and the same holds for the send arrow's tap and hold. A bubble's
  // long-press lands on the bubble, found by the `data-message` name the
  // board gives it.
  ChatsHome: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="How chats work"', tag: "button" },
    { n: 3, find: ">All chats</button>", tag: "button" },
    { n: 4, find: 'aria-label="New chat"', tag: "button" },
    { n: 5, find: ">Coast walkers</span>", tag: "button" },
  ],
  ChatsExplore: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="How chats work"', tag: "button" },
    { n: 3, find: ">Your chats</button>", tag: "button" },
    { n: 4, find: ">Hide chats you", tag: "button" },
    { n: 5, find: ">Harbour office</span>", tag: "button" },
    { n: 6, find: ">Join</button>", tag: "button" },
    { n: 7, find: ">Ask to join</button>", tag: "button" },
    { n: 8, find: 'aria-label="New chat"', tag: "button" },
    { n: 9, find: ">You&#x27;re invited</button>", tag: "button" },
  ],
  // The foot's field is found by its wrapper — a replaced element cannot host
  // the badge (`TextField`'s own note) — and the seal by its accessible name.
  ChatThread: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: ">Show the encrypted text</button>", tag: "button" },
    { n: 4, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 5, find: 'data-field="Message"', tag: "div" },
    { n: 6, find: 'aria-label="Sign and send"', tag: "button" },
    { n: 7, find: 'data-message="boots"', tag: "div" },
    { n: 8, find: 'aria-label="Search in this chat"', tag: "button" },
  ],
  ChatCreate: [
    { n: 1, find: 'aria-label="Back to the people you picked"', tag: "a" },
    { n: 2, find: ">Choose a picture</button>", tag: "button" },
    { n: 3, find: 'data-field="Name"', tag: "div" },
    { n: 4, find: 'data-field="Description"', tag: "div" },
    { n: 5, find: ">Open</span>", tag: "label" },
    { n: 6, find: ">Next</button>", tag: "button" },
  ],
  ChatRowMenu: [
    { n: 1, find: ">Mute</button>", tag: "button" },
    { n: 2, find: ">Chat details</button>", tag: "button" },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  ChatMessageMenu: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Cite in a new post</button>", tag: "button" },
    { n: 3, find: ">Give your opinion</button>", tag: "button" },
    { n: 4, find: ">Reply</button>", tag: "button" },
    { n: 5, find: ">Cited by</button>", tag: "button" },
    { n: 6, find: ">Opinions on this</button>", tag: "button" },
    { n: 7, find: ">License terms</button>", tag: "button" },
    { n: 8, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  ChatPicker: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: ">Search people<", tag: "div" },
    { n: 3, find: ">New group chat</span>", tag: "button" },
    { n: 4, find: ">Ada Okonkwo<", tag: "button" },
  ],
  ChatPickerGroup: [
    { n: 1, find: 'aria-label="Back to new chat"', tag: "a" },
    { n: 2, find: ">Search people<", tag: "div" },
    { n: 3, find: 'aria-label="Remove Ada Okonkwo"', tag: "button" },
    { n: 4, find: ">Mira Voss<", tag: "button" },
    { n: 5, find: ">Next</button>", tag: "button" },
  ],
  // Dialogs are found by their own wrapper's wash, `TimelineHelp`'s way.
  ChatExistingAsk: [
    { n: 1, find: ">Open that chat</button>", tag: "button" },
    { n: 2, find: ">Start a new chat</button>", tag: "button" },
    { n: 3, find: "place-items:center;background:var(--scrim-dialog)", tag: "div" },
  ],
  ChatSignSheet: [
    { n: 1, find: 'aria-label="How signing works"', tag: "button" },
    { n: 2, find: ">Sign and send</button>", tag: "button" },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 4, find: ">Adjust</button>", tag: "button" },
  ],
  ChatsHelp: [
    { n: 1, find: ">Close</button>", tag: "button" },
    { n: 2, find: "place-items:center;background:var(--scrim-dialog)", tag: "div" },
  ],
  ChatThreadMedia: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: 'alt="A pot of dark honey', tag: "div" },
    { n: 4, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 5, find: 'data-field="Message"', tag: "div" },
    { n: 6, find: 'aria-label="Record a voice message"', tag: "button" },
    { n: 7, find: 'aria-label="Turn sound on"', tag: "button" },
    { n: 8, find: 'aria-label="Search in this chat"', tag: "button" },
  ],
  ChatThreadKeyboard: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 4, find: 'data-field="Message"', tag: "div" },
    { n: 5, find: 'aria-label="Sign and send"', tag: "button" },
    { n: 6, find: 'aria-label="Search in this chat"', tag: "button" },
  ],
  ChatThreadReader: [
    { n: 1, find: 'aria-label="Back to all chats"', tag: "a" },
    { n: 2, find: 'aria-label="Harbour office — chat details"', tag: "button" },
    { n: 3, find: ">Show the encrypted text</button>", tag: "button" },
    { n: 4, find: ">Ask to join</button>", tag: "button" },
    { n: 5, find: 'aria-label="Search in this chat"', tag: "button" },
  ],
  ChatCreateSeal: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — nothing is started"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: ">Sign and start the chat</button>", tag: "button" },
    { n: 5, find: ">Back</button>", tag: "button" },
    { n: 6, find: 'aria-label="Your opinion on Low-tide walks', tag: "button" },
    { n: 6, find: ">Choose your opinion on Low-tide walks</button>", tag: "button" },
  ],

  // ── The chat details round (post-MVP) ───────────────────────────────────
  // The opinion face and its skip-link are one control and one number
  // (`ProfileOther`'s pair). A member list's row is marked on its FIRST row
  // only, the repeated-element convention — the edge's cases say where each
  // kind of row lands — and so are its role door, the chronicle's remove
  // act, the gallery's first tile and the search's first result. The thread
  // headers' search glyph takes the next free number on each thread board.
  ChatDetails: [
    { n: 1, find: 'aria-label="Back to the chat"', tag: "a" },
    { n: 2, find: 'aria-label="Give your opinion on Coast walkers"', tag: "button" },
    { n: 2, find: ">Choose your opinion on Coast walkers</button>", tag: "button" },
    { n: 3, find: ">Edit chat</button>", tag: "button" },
    { n: 4, find: ">Media in this chat</span>", tag: "button" },
    { n: 5, find: ">Add people</span>", tag: "button" },
    { n: 6, find: ">Sol Ferreira</span>", tag: "button" },
    { n: 7, find: 'aria-label="Admin — change the role"', tag: "button" },
    { n: 8, find: ">Mute this chat</span>", tag: "button" },
    { n: 9, find: ">Edit history</span>", tag: "button" },
    { n: 10, find: ">Leave this chat</span>", tag: "button" },
  ],
  ChatDetailsReader: [
    { n: 1, find: 'aria-label="Back to the chat"', tag: "a" },
    { n: 2, find: 'aria-label="Give your opinion on Harbour office"', tag: "button" },
    { n: 2, find: ">Choose your opinion on Harbour office</button>", tag: "button" },
    { n: 3, find: ">Ask to join</button>", tag: "button" },
    { n: 4, find: ">Media in this chat</span>", tag: "button" },
    { n: 5, find: ">Tobias Lindqvist</span>", tag: "button" },
    { n: 6, find: ">Edit history</span>", tag: "button" },
  ],
  ChatEdit: [
    { n: 1, find: 'aria-label="Back to chat details"', tag: "a" },
    { n: 2, find: ">Change picture</button>", tag: "button" },
    { n: 3, find: 'data-field="Name"', tag: "div" },
    { n: 4, find: 'data-field="Description"', tag: "div" },
    { n: 5, find: ">Save</button>", tag: "button" },
  ],
  ChatEditSeal: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: ">Sign the change</button>", tag: "button" },
    { n: 5, find: ">Back</button>", tag: "button" },
  ],
  ChatHistory: [
    { n: 1, find: 'aria-label="Back to chat details"', tag: "a" },
    { n: 2, find: ">Remove this version</button>", tag: "button" },
  ],
  ChatSearchIn: [
    { n: 1, find: 'aria-label="Back to the chat"', tag: "a" },
    { n: 2, find: ">tide<", tag: "div" },
    { n: 3, find: ">Mira Voss</span>", tag: "button" },
  ],
  ChatMediaGallery: [
    { n: 1, find: 'aria-label="Back to chat details"', tag: "a" },
    { n: 2, find: 'alt="A pot of dark honey', tag: "div" },
    { n: 3, find: 'aria-label="Turn sound on"', tag: "button" },
  ],
  // The dialog's field by its wrapper (`TextField`'s own note), its scrim by
  // the dialog's own wash, `TimelineHelp`'s way.
  ChatLeaveConfirm: [
    { n: 1, find: 'data-field="Why?"', tag: "div" },
    { n: 2, find: ">Leave</button>", tag: "button" },
    { n: 3, find: ">Stay</button>", tag: "button" },
    { n: 4, find: "place-items:center;background:var(--scrim-dialog)", tag: "div" },
  ],

  // ── The chats governance round (post-MVP) ───────────────────────────────
  // A decision's act is found by its spoken name, which carries what it agrees
  // to — two cards in one thread would otherwise share one `>Agree<`. The
  // details' decision row is marked on its FIRST row (the repeated-element
  // convention), its door and its act as two numbers, `RoleDoor`'s split. A
  // sheet or dialog over a surface marks only its own controls, as the leave
  // dialog and the message's seal do.
  ChatThreadDecisions: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Salt-crust rubbings — chat details"', tag: "button" },
    { n: 3, find: 'aria-label="Agree — Mira Voss wants to remove Kel Moreau from the chat"', tag: "button" },
    { n: 4, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 5, find: 'data-field="Message"', tag: "div" },
    { n: 6, find: 'aria-label="Record a voice message"', tag: "button" },
    { n: 7, find: 'aria-label="Search in this chat"', tag: "button" },
    { n: 8, find: ' — see the decision"', tag: "button", all: true },
    { n: 9, find: 'aria-label="Disagree — Mira Voss wants to remove Kel Moreau from the chat"', tag: "button" },
  ],
  // The vote's small seal marks only its own controls, `ChatSignSheet`'s way.
  ChatAgreeSheet: [
    { n: 1, find: 'aria-label="How signing works"', tag: "button" },
    { n: 2, find: ">Sign and agree</button>", tag: "button" },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  // A vote row is marked on its FIRST row, the repeated-element convention.
  ChatDecisionDetail: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: ">Mira Voss<", tag: "button" },
    { n: 3, find: ">Disagree instead</button>", tag: "button" },
    { n: 4, find: ">Take back your vote</button>", tag: "button" },
    { n: 5, find: 'aria-label="Open the proposed picture"', tag: "button" },
  ],
  ChatDetailsDecisions: [
    { n: 1, find: 'aria-label="Back to the chat"', tag: "a" },
    { n: 2, find: 'aria-label="Give your opinion on Salt-crust rubbings"', tag: "button" },
    { n: 2, find: ">Choose your opinion on Salt-crust rubbings</button>", tag: "button" },
    { n: 3, find: ">Edit chat</button>", tag: "button" },
    { n: 4, find: ">Media in this chat</span>", tag: "button" },
    { n: 5, find: 'aria-label="Mira Voss wants to remove Kel Moreau from the chat, 2 of 5 so far — see the decision"', tag: "button" },
    { n: 6, find: 'aria-label="Agree — Mira Voss wants to remove Kel Moreau from the chat"', tag: "button" },
    { n: 7, find: ">Add people</span>", tag: "button" },
    { n: 8, find: ">Juno Baptiste</span>", tag: "button" },
    { n: 9, find: 'aria-label="Admin — change the role"', tag: "button" },
    { n: 10, find: ">Mute this chat</span>", tag: "button" },
    { n: 11, find: ">Edit history</span>", tag: "button" },
    { n: 12, find: ">Leave this chat</span>", tag: "button" },
    { n: 13, find: 'aria-label="Disagree — Mira Voss wants to remove Kel Moreau from the chat"', tag: "button" },
  ],
  ChatInvitePicker: [
    { n: 1, find: 'aria-label="Back to chat details"', tag: "a" },
    { n: 2, find: ">Search people<", tag: "div" },
    { n: 3, find: 'aria-label="Remove Wren Aliyev"', tag: "button" },
    { n: 4, find: ">Sal Torres<", tag: "button" },
    { n: 5, find: ">Next</button>", tag: "button" },
  ],
  ChatInviteSeal: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — nobody is invited"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: ">Sign and invite</button>", tag: "button" },
    { n: 5, find: ">Back</button>", tag: "button" },
    { n: 6, find: 'data-field="Message"', tag: "div" },
  ],
  ChatThreadInvited: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: 'aria-label="Night fishing crew — chat details"', tag: "button" },
    { n: 3, find: ">Show the encrypted text</button>", tag: "button" },
    { n: 4, find: ">Join</button>", tag: "button" },
    { n: 5, find: 'aria-label="Search in this chat"', tag: "button" },
  ],
  ChatJoinSeal: [
    { n: 1, find: 'aria-label="How signing works"', tag: "button" },
    { n: 2, find: ">Sign and join</button>", tag: "button" },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 4, find: 'aria-label="Your opinion on Night fishing crew', tag: "button" },
    { n: 4, find: ">Choose your opinion on Night fishing crew</button>", tag: "button" },
  ],
  // The pad over a seal marks only the pad's own controls, `PadStanding`'s way;
  // the seal beneath is under the wash.
  ChatJoinSealPad: [
    { n: 1, find: 'aria-label="How opinions work"', tag: "button" },
    { n: 2, find: 'aria-label="Opinion', tag: "div" },
    { n: 3, find: ">Cancel</button>", tag: "button" },
    { n: 4, find: ">Set</button>", tag: "button" },
  ],
  ChatMessagePad: [
    { n: 1, find: 'aria-label="How opinions work"', tag: "button" },
    { n: 2, find: 'aria-label="Opinion', tag: "div" },
    { n: 3, find: ">Cancel</button>", tag: "button" },
    { n: 4, find: ">Set</button>", tag: "button" },
  ],
  // The opinions sheet's rows split person and value (`OpinionsRowDoors`'
  // grammar), marked on the FIRST row, the repeated-element convention.
  ChatMessageOpinions: [
    { n: 1, find: ">Sol Ferreira</span>", tag: "button" },
    { n: 2, find: 'aria-label="See how this opinion built"', tag: "button" },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  ChatThreadRecording: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: ">Describe</button>", tag: "button" },
    { n: 4, find: 'aria-label="Delete the recording"', tag: "button" },
    { n: 5, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 6, find: 'aria-label="Pause the recording"', tag: "button" },
    { n: 7, find: 'aria-label="Sign and send"', tag: "button" },
    { n: 8, find: 'aria-label="Search in this chat"', tag: "button" },
    { n: 9, find: ">Show the encrypted text</button>", tag: "button" },
  ],
  ChatThreadRecordingPaused: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: ">Describe</button>", tag: "button" },
    { n: 4, find: 'aria-label="Delete the recording"', tag: "button" },
    { n: 5, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 6, find: 'aria-label="Keep recording"', tag: "button" },
    { n: 7, find: 'aria-label="Sign and send"', tag: "button" },
    { n: 8, find: 'aria-label="Search in this chat"', tag: "button" },
    { n: 9, find: ">Show the encrypted text</button>", tag: "button" },
  ],
  ChatThreadRequested: [
    { n: 1, find: 'aria-label="Back to all chats"', tag: "a" },
    { n: 2, find: 'aria-label="Harbour office — chat details"', tag: "button" },
    { n: 3, find: ">Show the encrypted text</button>", tag: "button" },
    { n: 4, find: 'aria-label="Search in this chat"', tag: "button" },
    { n: 5, find: ' — see the decision"', tag: "button" },
  ],
  ChatThreadApproved: [
    { n: 1, find: 'aria-label="Back to all chats"', tag: "a" },
    { n: 2, find: 'aria-label="Harbour office — chat details"', tag: "button" },
    { n: 3, find: ">Show the encrypted text</button>", tag: "button" },
    { n: 4, find: ">Join</button>", tag: "button" },
    { n: 5, find: 'aria-label="Search in this chat"', tag: "button" },
  ],
  ChatRequestApprove: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Headland honey — chat details"', tag: "button" },
    { n: 3, find: 'aria-label="Approve — Sal Torres asks to join"', tag: "button" },
    { n: 4, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 5, find: 'data-field="Message"', tag: "div" },
    { n: 6, find: 'aria-label="Record a voice message"', tag: "button" },
    { n: 7, find: 'aria-label="Search in this chat"', tag: "button" },
    { n: 8, find: ' — see the decision"', tag: "button" },
  ],
  // The choice rows are found by their words; the details beneath print the
  // same role words only inside the role doors' buttons.
  ChatRoleSheet: [
    { n: 1, find: ">Admin</span>", tag: "label" },
    { n: 2, find: ">Member</span>", tag: "label" },
    { n: 3, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  ChatVersionRemoveConfirm: [
    { n: 1, find: ">Remove version</button>", tag: "button" },
    { n: 2, find: ">Keep it</button>", tag: "button" },
    { n: 3, find: "place-items:center;background:var(--scrim-dialog)", tag: "div" },
  ],
  ChatHistoryRemoved: [
    { n: 1, find: 'aria-label="Back to chat details"', tag: "a" },
    { n: 2, find: ">Remove this version</button>", tag: "button" },
  ],

  // ── The chats integration round (post-MVP) ──────────────────────────────
  // An empty foot carries the mic where the arrow stood, found by its
  // accessible name. A trace, a play control and a quote door recur per
  // bubble and are one edge each (`all`), the repeated-element convention. A
  // stance face and its skip-link are one control and one number
  // (`ChatDetails`' pair). Excerpts of canonical surfaces number only the
  // round's own controls and the rows standing beside them.
  ChatThreadReactions: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: ">Show the encrypted text</button>", tag: "button" },
    { n: 4, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 5, find: 'data-field="Message"', tag: "div" },
    { n: 6, find: 'aria-label="Record a voice message"', tag: "button" },
    { n: 7, find: 'data-message="boots"', tag: "div" },
    { n: 8, find: 'aria-label="Search in this chat"', tag: "button" },
    { n: 9, find: 'aria-label="Opinions on this — ', tag: "button", all: true },
  ],
  ChatThreadReply: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 4, find: 'data-field="Message"', tag: "div" },
    { n: 5, find: 'aria-label="Sign and send"', tag: "button" },
    { n: 6, find: 'aria-label="Cancel the reply"', tag: "button" },
    { n: 7, find: 'aria-label="Replying to Mira Voss: ', tag: "button" },
    { n: 8, find: 'aria-label="Search in this chat"', tag: "button" },
    { n: 9, find: 'data-message="boots"', tag: "div" },
  ],
  ChatThreadVoice: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: 'aria-label="Play — ', tag: "button", all: true },
    { n: 4, find: 'aria-label="Seek"', tag: "div", all: true },
    { n: 5, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 6, find: 'data-field="Message"', tag: "div" },
    { n: 7, find: 'aria-label="Record a voice message"', tag: "button" },
    { n: 8, find: 'aria-label="Search in this chat"', tag: "button" },
  ],
  ChatThreadSealedMedia: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: 'alt="A pot of dark honey', tag: "div" },
    { n: 4, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 5, find: 'data-field="Message"', tag: "div" },
    { n: 6, find: 'aria-label="Record a voice message"', tag: "button" },
    { n: 7, find: 'aria-label="Search in this chat"', tag: "button" },
  ],
  ChatThreadPending: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: ">Dismiss</button>", tag: "button" },
    { n: 4, find: ">Try again</button>", tag: "button" },
    { n: 5, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 6, find: 'data-field="Message"', tag: "div" },
    { n: 7, find: 'aria-label="Record a voice message"', tag: "button" },
    { n: 8, find: 'aria-label="Search in this chat"', tag: "button" },
    { n: 9, find: 'data-message="boots"', tag: "div" },
  ],
  ChatThreadRemoved: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: 'aria-label="Replying to You: ', tag: "button" },
    { n: 4, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 5, find: 'data-field="Message"', tag: "div" },
    { n: 6, find: 'aria-label="Record a voice message"', tag: "button" },
    { n: 7, find: 'aria-label="Search in this chat"', tag: "button" },
  ],
  ChatMessageMenuOwn: [
    { n: 1, find: ">Save</button>", tag: "button" },
    { n: 2, find: ">Cite in a new post</button>", tag: "button" },
    { n: 3, find: ">Give your opinion</button>", tag: "button" },
    { n: 4, find: ">Reply</button>", tag: "button" },
    { n: 5, find: ">Remove</button>", tag: "button" },
    { n: 6, find: ">Cited by</button>", tag: "button" },
    { n: 7, find: ">Opinions on this</button>", tag: "button" },
    { n: 8, find: ">License terms</button>", tag: "button" },
    { n: 9, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  ChatMessageRemoveConfirm: [
    { n: 1, find: ">Remove</button>", tag: "button" },
    { n: 2, find: ">Keep it</button>", tag: "button" },
    { n: 3, find: "place-items:center;background:var(--scrim-dialog)", tag: "div" },
  ],
  ChatThreadSentPost: [
    { n: 1, find: 'aria-label="Back to your chats"', tag: "a" },
    { n: 2, find: 'aria-label="Coast walkers — chat details"', tag: "button" },
    { n: 3, find: ">Sunday at the tide market<", tag: "button" },
    { n: 4, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 5, find: 'data-field="Message"', tag: "div" },
    { n: 6, find: 'aria-label="Record a voice message"', tag: "button" },
    { n: 7, find: 'aria-label="Search in this chat"', tag: "button" },
    { n: 8, find: 'data-message="boots"', tag: "div" },
  ],
  // The sheet marks only its own controls, `ChatSignSheet`'s way; a chat row
  // is marked on its FIRST row, the repeated-element convention.
  ChatSendSheet: [
    { n: 1, find: ">Search your chats<", tag: "div" },
    { n: 2, find: ">Share outside CoGra</span>", tag: "button" },
    { n: 3, find: ">Coast walkers</span>", tag: "label" },
    { n: 4, find: 'aria-label="Encrypt end to end"', tag: "button" },
    { n: 5, find: 'data-field="Message"', tag: "div" },
    { n: 6, find: 'aria-label="Sign and send"', tag: "button" },
    { n: 7, find: 'class="cg-scrim-in"', tag: "div" },
  ],
  ChatAskSheet: [
    { n: 1, find: 'aria-label="How signing works"', tag: "button" },
    { n: 2, find: 'data-field="Message"', tag: "div" },
    { n: 3, find: ">Sign and ask</button>", tag: "button" },
    { n: 4, find: 'class="cg-scrim-in"', tag: "div" },
    { n: 5, find: 'aria-label="Your opinion on Harbour office', tag: "button" },
    { n: 5, find: ">Choose your opinion on Harbour office</button>", tag: "button" },
  ],
  ChatNotifications: [
    { n: 1, find: 'aria-label="Back"', tag: "a" },
    { n: 2, find: "> invited you to Night fishing crew</span>", tag: "button" },
    { n: 3, find: "> asks to join Headland honey</span>", tag: "button" },
    { n: 4, find: ">Harbour office approved your request to join</span>", tag: "button" },
    { n: 5, find: "> commented on your post</span>", tag: "button" },
    { n: 5, find: "> replied to your comment</span>", tag: "button" },
  ],
  // Three real `PostCard`s: each card's own door (its text link) takes its own
  // number because each lands somewhere different; the affordances every card
  // repeats — the face, the score, the comments, the share, the ⋮ — are one
  // number each across all three (`all`), the per-post convention.
  ChatFeedCards: [
    { n: 1, find: 'what your feed shows"', tag: "button" },
    { n: 2, find: ">Honey is back on the stand from Saturday.<", tag: "a" },
    { n: 3, find: ">Six it is. Meet at the harbour office.", tag: "a" },
    { n: 4, find: '<a href="/u/', tag: "a", all: true },
    { n: 5, find: 'aria-label="Give your opinion on', tag: "button", all: true },
    { n: 5, find: ">Choose your opinion on", tag: "button", all: true },
    { n: 6, find: ">Feed score</span>", tag: "button", all: true },
    { n: 7, find: 'aria-label="4 comments"', tag: "button" },
    { n: 7, find: 'aria-label="1 comment"', tag: "button" },
    { n: 7, find: 'aria-label="2 comments"', tag: "button" },
    { n: 8, find: 'aria-label="Share ', tag: "button", all: true },
    { n: 9, find: 'aria-label="More on this post"', tag: "button", all: true },
    { n: 10, find: ">Salt maps of the coast road —", tag: "a" },
    { n: 11, find: '<a href="/t/', tag: "a", all: true },
  ],
  ChatSearchResults: [
    { n: 1, find: "harbour", tag: "div" },
    { n: 2, find: 'what the search shows"', tag: "button" },
    { n: 3, find: 'aria-label="How searching works"', tag: "button" },
    { n: 4, find: ">Harbour office<", tag: "button" },
    { n: 4, find: ">Harbour seal watch<", tag: "button" },
    { n: 5, find: ">Harbour Rowing Club<", tag: "button" },
    { n: 5, find: ">Harbour lights at dusk<", tag: "button" },
  ],
  ChatSaved: [
    { n: 1, find: 'aria-label="Back to your profile"', tag: "a" },
    { n: 2, find: ">Six it is. Meet at the harbour office.<", tag: "button" },
    { n: 3, find: 'aria-label="Unsave ', tag: "button", all: true },
    { n: 4, find: ">Salt maps of the coast road<", tag: "button" },
    { n: 4, find: ">The third headland light is real<", tag: "button" },
  ],
});

/* THE WALLET (post-MVP since the V1.0 scope cut, readme §13). The eleven
   boards came across from canonical's Money & Wallet page with the numbers
   they carried there, minus the shell's: the bottom bar and the band's chats
   and bell are canonical's controls, and a tree's graph stops at the tree
   (readme §14), so on this side they carry no numbers — the push round's rule,
   "only the round's own controls are numbered". The wallet's own controls keep
   theirs unchanged, which is why no board here was renumbered: the shell's
   numbers always came after them. `WalletApplicant` has no control of its own
   and so no entry. PageHeader/WizardHeader backs render as <a href>. */
Object.assign(FLOW_MARKERS, {
  Wallet: [
    { n: 1, find: 'aria-label="What is CGT?"', tag: "button" },
    { n: 2, find: "Payouts land at", tag: "button" },
    { n: 3, find: 'aria-label="Settlement', tag: "button", all: true },
    { n: 4, find: "1 open · start a new one", tag: "button" },
    { n: 5, find: "Payout · settling", tag: "button" },
    { n: 6, find: "Campaign settled", tag: "button" },
    { n: 7, find: "Campaign return ·", tag: "button" },
    { n: 8, find: "Tip from @tobias", tag: "button" },
  ],
  WalletEmpty: [
    { n: 1, find: 'aria-label="What is CGT?"', tag: "button" },
    { n: 2, find: 'aria-label="Copy the address"', tag: "button" },
    { n: 3, find: ">Change</button>", tag: "button" },
  ],
  WalletSetup: [
    { n: 1, find: 'aria-label="Your wallet key"', tag: "button" },
    { n: 2, find: ">Create and publish</button>", tag: "button" },
  ],
  WalletAddressSeal: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: 'aria-label="Copy the address"', tag: "button" },
    { n: 5, find: ">Sign and publish</button>", tag: "button" },
    { n: 6, find: ">Back</button>", tag: "button" },
  ],
  WalletChange: [
    { n: 1, find: 'aria-label="Back a step"', tag: "a" },
    { n: 2, find: 'aria-label="Leave — your draft is kept"', tag: "button" },
    { n: 3, find: 'aria-label="How signing works"', tag: "button" },
    { n: 4, find: 'aria-label="Copy the address"', tag: "button" },
    { n: 5, find: ">Sign the change</button>", tag: "button" },
    { n: 6, find: ">Back</button>", tag: "button" },
  ],
  WalletKeyAbsent: [
    { n: 1, find: ">Restore the key</button>", tag: "button" },
    { n: 2, find: 'aria-label="What is CGT?"', tag: "button" },
    { n: 3, find: "Campaign settled", tag: "button" },
    { n: 4, find: "Tip from @tobias", tag: "button" },
  ],
  WalletGuest: [
    { n: 1, find: ">Keep browsing</button>", tag: "button" },
    { n: 2, find: ">Sign in or join</button>", tag: "button" },
  ],
  WalletCampaign: [
    { n: 1, find: 'aria-label="Back to the wallet"', tag: "a" },
    { n: 2, find: "Campaign deposit", tag: "button" },
  ],
  WalletCampaigns: [
    { n: 1, find: 'aria-label="Back to the wallet"', tag: "a" },
    { n: 2, find: ">Start a campaign</button>", tag: "button" },
    { n: 3, find: ">Yours</button>", tag: "button" },
    { n: 4, find: ">You took part</button>", tag: "button" },
    { n: 5, find: "In escrow · ends in 6 days", tag: "button" },
    { n: 6, find: "Settled 3d", tag: "button" },
    { n: 6, find: "Settled 12.07.2026", tag: "button" },
  ],
});

// The key step and the frozen account (round 89, the launch round): the key
// step's two copies on the boards that carry it, appended so no via
// renumbers; the two frozen screens.
FLOW_MARKERS.SignOutConfirm.push(
  { n: 5, find: 'aria-label="Copy the PEM block"', tag: "button" },
  { n: 6, find: 'aria-label="Copy the raw hex"', tag: "button" },
);
FLOW_MARKERS.DeleteAccount.push(
  { n: 5, find: 'aria-label="Copy the PEM block"', tag: "button" },
  { n: 6, find: 'aria-label="Copy the raw hex"', tag: "button" },
  // The `gate` chip's other two forms (as `AccountFrozen`'s), the next free
  // numbers: the code's field and its Show my key, then the cancelled form's.
  { n: 7, find: 'data-field="Current recovery code"', tag: "div", all: true },
  { n: 8, find: ">Show my key</button>", tag: "button" },
  // The same button on the `no-backup` form, live.
  { n: 8, find: 'data-node="deleteAccount.export.show.action" data-node-key="no-backup"', tag: "button" },
  { n: 9, find: 'data-node="deleteAccount.export.show.action" data-node-key="cancelled"', tag: "button" },
);
FLOW_MARKERS.DeleteAccountPending.push(
  { n: 3, find: 'aria-label="Copy the PEM block"', tag: "button" },
  { n: 4, find: 'aria-label="Copy the raw hex"', tag: "button" },
  // The `gate` chip's other two forms (as `AccountFrozen`'s), the next free
  // numbers: the code's field and its Show my key, then the cancelled form's.
  { n: 5, find: 'data-field="Current recovery code"', tag: "div", all: true },
  { n: 6, find: ">Show my key</button>", tag: "button" },
  // The same button on the `no-backup` form, live.
  { n: 6, find: 'data-node="deleteAccount.export.show.action" data-node-key="no-backup"', tag: "button" },
  { n: 7, find: 'data-node="deleteAccount.export.show.action" data-node-key="cancelled"', tag: "button" },
);
Object.assign(FLOW_MARKERS, {
  AccountFrozen: [
    { n: 1, find: 'aria-label="Copy the PEM block"', tag: "button" },
    { n: 2, find: 'aria-label="Copy the raw hex"', tag: "button" },
    { n: 3, find: 'data-field="Current recovery code"', tag: "div", all: true },
    { n: 4, find: ">Show my key</button>", tag: "button" },
    // The same button on the `no-backup` form, live.
    { n: 4, find: 'data-node="frozen.export.show.action" data-node-key="no-backup"', tag: "button" },
    { n: 5, find: ">Sign out</button>", tag: "button" },
    // The `cancelled` gate's Show my key, which asks the phone's unlock again
    // (jakob 2026-12-21, K6), the next free number.
    { n: 6, find: 'data-node="frozen.export.show.action" data-node-key="cancelled"', tag: "button" },
  ],
  AccountFrozenHold: [{ n: 1, find: ">Sign out</button>", tag: "button" }],
});

// THE LEGAL DOORS (round 89; jakob 2026-12-23): the line's three links in the
// key places that carry it, `GuestGate`'s ask among them, and Settings' Imprint
// row; each board's next free numbers.
FLOW_MARKERS.Settings.push({ n: 35, find: ">Imprint</span>", tag: "button" });
const LEGAL_DOORS = {
  Landing: [6, "landing.foot"],
  LandingWide: [6, "landing.foot"],
  SignIn: [11, "signIn"],
  SignInError: [11, "signIn"],
  SignInExpired: [11, "signIn"],
  SignInLimited: [11, "signIn"],
  About: [3, "about"],
  Terms: [10, "terms"],
  Privacy: [10, "privacy"],
  Imprint: [10, "imprint"],
  GuestGate: [4, "guestGate"],
};
for (const [board, [n, prefix]] of Object.entries(LEGAL_DOORS)) {
  ["imprint", "privacy", "terms"].forEach((door, i) => {
    FLOW_MARKERS[board].push({ n: n + i, find: `data-node="${prefix}.legal.${door}"`, tag: "a" });
  });
}
// The guest's copy of the band on the two tab roots that draw it (the `reader`
// chip): one chats door, one number.
for (const board of ["Explore", "WalletComingSoon"]) {
  for (const marker of FLOW_MARKERS[board]) if (marker.find === 'aria-label="Chats"') marker.all = true;
}
