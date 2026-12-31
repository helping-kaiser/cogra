/* Prepended to every screen by render-screens.mjs. Screen-level helpers only —
   anything reusable across PRODUCTS belongs in components/, not here. */

const {
  PostCard,
  CommentCard,
  OverflowMenu,
  ReferenceRow,
  CograBand,
  BandIcon,
  BackToTop,
  BottomNav,
  ALL_SLOTS,
  PageHeader,
  BorrowedViewBand,
  DeletionBand,
  MonogramAvatar,
  ActorChip,
  HIDE_ACTOR_LABEL,
  UNHIDE_ACTOR_LABEL,
  NameInText,
  NameInLine,
  REDACTED_ACTOR_NAME,
  ProfileHeader,
  EmptyState,
  LoadingState,
  ComingSoonCard,
  Snackbar,
  StanceControl,
  ANCHOR_NAME,
  TopicChip,
  Card,
  Button,
  InlineAction,
  Icon,
  MediaGallery,
  MediaAttachment,
  PendingMarker,
  EditedMarker,
  JoinPrompt,
  DialogSurface,
  BottomSheet,
  SheetItem,
  SheetTitle,
  TextField,
  FieldLabel,
  FieldSupport,
  PasswordField,
  RecoveryCode,
  SearchBar,
  Chip,
  SegmentedFilter,
  Checkbox,
  FeedFilter,
  FeedFilterSheet,
  FeedPeopleRows,
  FilterTrigger,
  FilterFoot,
  FilterSection,
  OrderSection,
  FEED_KINDS,
  FEED_FILTER_DEFAULT,
  HelpDot: SystemHelpDot,
  MediaThumb,
  PickTray,
  PickPrompt,
  PickedRow,
  DescribeCounter,
  PickedSheet,
  CitedSheet,
  TagsSheet,
  DescribeSheet,
  UploadStatusLine,
  UploadErrorLine,
  ActsCard,
  WizardHeader,
  PayoutAddress,
  StancePad,
  AttachmentPad,
  SeveranceConfirm,
  EmptySignConfirm,
  StanceReadout,
  AttachmentReadout,
  AttachmentStanding,
  AttachmentLandingLine,
  StanceValue,
  StanceSlider,
  StanceStanding,
  StanceLandingLine,
  TAG_RANGES,
  TaggedRow,
  TransportError,
  SigningPending,
  NoticePanel,
  NoticeLine,
  SensitiveVeil,
  SensitiveScope,
  COGRA_SENSITIVE_REASON,
  RedactedContent,
  MediaDisc,
  VideoTransport,
  SeekLine,
  ShareButton,
  GlyphAction,
  ExplainableNumber,
  MediaViewer,
  ReelRail,
  ReelRailScore,
  ReelPlate,
  ReelCaption,
  DetailClip,
  WalkDrawing,
  WALK_LANDING,
  Wordmark,
  EntryHead,
  ENTRY_SHEET,
  ENTRY_QUIET,
  LICENSE_MENU_LABEL,
  LicenseTerms,
  ATTRIBUTION_TIERS,
  PROVENANCE_TIERS,
  LicenseSummary,
  LICENSE_SUMMARY,
  NodeMark,
  TopicRemovable,
  StagedReference,
  RefusedFile,
  ActsFooter,
  SealFooter,
  WizardFooter,
  FactRow,
  QuotedRow,
  CoverRow,
  CoverTile,
  Caret,
  SectionLabel,
  SettingsGroup,
  SettingsRow,
  Switch,
  QuietNote,
  StanceRow,
  TabBar,
  ContentRow,
  CropViewport,
  CropZoom,
  CROP_PAN_NAME,
} = components;

/* Visually hidden, still read aloud — `StanceReadout`'s own constant, spelled
   here because a board reaches the bundle's components and not its helpers. */
const SR_ONLY = {
  position: "absolute",
  width: "1px",
  height: "1px",
  padding: 0,
  margin: "-1px",
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
  border: 0,
};

/* THE NUMBERS IN A SENTENCE (readme §13, the geek round). A help or coaching
   line that speaks a pair leads with the face and carries the digits in a
   trailing `cg-exact` span, so the sentence follows the reading mode the way
   every readout does. The painted tail is `aria-hidden` and `spoken` says the
   same fact to a screen reader in both modes — the mode draws, it never
   redacts. */
function ExactTail({ exact, spoken }) {
  return (
    <>
      <span className="cg-exact" aria-hidden="true">{exact}</span>
      <span style={SR_ONLY}>{spoken}</span>
    </>
  );
}

/* THE PICKERS' QUIET ANNOUNCEMENT (jakob 2026-10-01). A pick moves its row out
   of the list into the staged section above it, and a staged row's × moves it
   back — a change an eye sees and an ear does not. So `TagPicker` and
   `ReferencePicker` carry one status message, the WCAG 4.1.3 pattern in
   `Snackbar`'s own wiring: `role="status"`, `aria-live="polite"`, mounted
   whether or not it has anything to say, because assistive technology only
   announces changes to a region it was already watching. It is the
   confirmation's register, never the field error's `role="alert"`: polite, so
   it waits behind what is already being read rather than cutting it off.

   SPOKEN ONLY, IT DRAWS NOTHING. Not a `Snackbar`: the row's move is already
   the visible confirmation, and a toast over a picker the reader is still
   working would cover the list they are picking from. A pick says `Added — in
   the staged list.`; the × says `Removed from the staged list.` */
function PickAnnouncement({ said = "", node }) {
  return (
    <div role="status" aria-live="polite" style={SR_ONLY} data-node={node}>
      {said}
    </div>
  );
}

/* THE PICKERS' CAP LINE (seam 248, GAP B): the batch's ten reached, said once
   in the fixed head — under the naming rule on the tag picker, under the
   filter on the citation picker (jakob 2026-11-11) — so it stays in sight
   however the list below is scrolled. The naming rule's register and its
   padding, a fact and not a fault, so never `--error`. */
const PICKER_NOTE = {
  margin: 0,
  padding: "0 24px 8px",
  fontSize: "var(--text-body-small)",
  fontWeight: "var(--text-body-small--font-weight)",
  lineHeight: "var(--text-body-small--line-height)",
  letterSpacing: "var(--text-body-small--letter-spacing)",
  color: "var(--text-secondary)",
};



/* An opinion of one gentle record — the vouch-back default made a bundle. */
function mkBundle(pDirected, pInterest) {
  const pair = { pDirected, pInterest };
  return { current: pair, rawSum: pair, records: 1 };
}

/* The people of the canonical canvas (readme: mock people and photos).

   EVERY SAMPLE THING WITH AN ID ON THE WIRE CARRIES ONE (round 33, seam
   264): what has an id on the wire is keyed by that id, so a named card or
   row keys by its thing's `id` — the lowercase UUID the wire carries, the
   form `ProfilePosts` first drew. Each id is spelled once, beside its thing,
   so one sample post, comment, person or tag carries one id on every board
   that draws it. */
const ADA = { id: "86982040-67f1-48a7-bb2d-6d3439c510c1", handle: "ada", displayName: "Ada Okonkwo" };
const TOBIAS = { id: "42fa3a4f-a350-4812-bd79-26561c2ffca3", handle: "tobias", displayName: "Tobias Lindqvist" };
const SOL = { id: "155e1af5-bf6b-4aec-aa14-f94dcdadc189", handle: "sol", displayName: "Sol Ferreira" };
const MIRA = { id: "cdbd41fc-faec-4c16-9813-7f718b8a0989", handle: "mira", displayName: "Mira Voss" };
const MAREN = { id: "a650f0bb-e923-4745-9d77-43d75d5c944a", handle: "maren", displayName: "Maren Holt" };
const MATEO = { id: "4919da08-40fc-47f5-8f62-bff07dd183f3", handle: "mateo", displayName: "Mateo Ruiz" };

/* @tobias's comment at the thread's top — spelled once, because the thread
   draws it and the reply composer aimed at it quotes it; History, Saved and
   the feed draw the same comment, so it keys by the same id there. */
const TOBIAS_COMMENT = "That stretch after the second bend is the reason I keep a camera in the glovebox.";
const TOBIAS_COMMENT_ID = "8c7296e7-8e4b-45b1-9889-279e7a713f9c";
/* @sol's reply just signed under @tobias's comment (`ReplySettled`). */
const SETTLED_REPLY_ID = "3f6b2c1e-9a47-4d2b-8e51-7c0a9d4e6b28";
/* @ada's comment on @sol's salt maps, tagged #saltmaps — the tag page's third
   row and `ProfileComments`' second card, one comment, so one id. */
const ADA_TAGGED_COMMENT_ID = "c4d2e6f8-1a3b-4d5c-8e9f-6a7b8c9d0e1f";

/* Genesis content always declares a license, so every card has at least that
   menu entry — without one the dot vanishes, and it must not. Citing rides the
   same menu on every content (readme §13), and so does saving (the private-
   viewer-state round): both act on the thing itself, whoever wrote it.

   THE HIDE ROW IS NOT HERE, and that is the difference between a card's menu
   and a menu board: hiding names the author, so it is spelled where the author
   is known rather than handed to every card as one string.

   A row's `node` is its data-node name (design ⇄ impl seam 059): a menu board
   that registers hands it to the row's `SheetItem`, so a row keeps one name on
   every menu it stands in, whatever its label reads in the state drawn. */
const CITE_ROW = { label: "Cite in a new post", onSelect: () => {}, node: "cite" };
const SAVE_ROW = { label: "Save", onSelect: () => {}, node: "save" };
const CARD_MENU = [SAVE_ROW, CITE_ROW];
/* THE REPORT ROW, AT THE SHEET TAIL OF EVERY OTHER-PERSON MENU (jakob
   2026-10-09, ruling 75). Minimal and via mail for MVP: the row opens a
   confirm sheet naming the thing (`ReportConfirm`), the commit sends the
   report out, and no report machinery exists until proposals/moderation
   land. It sits LAST — below even the license — because it is the one row
   a reader reaches for about someone else's conduct, not about using the
   thing, and the tail is where the rows that take or send something have
   always lived. It NEVER connects to Report-a-problem: reporting content
   must not read as reporting the app (jakob). Own menus carry no Report —
   a reader has nothing to report themselves for. `tail` tells a card's own ⋮
   the same: the card appends the license, and the row stays after it. */
const REPORT_ROW = { label: "Report", onSelect: () => {}, node: "report", tail: true };
/* THE TWO READINGS — WHO HOLDS AN OPINION ON THIS, AND WHAT CITES IT (backlog
   item 55; the topic round, 2026-09-14; jakob 2026-11-13, M1: "they belong on
   a details screen and in the menu"). Every content menu carries both rows,
   a post's and a comment's, live or removed, your own or another's. A post
   has two doors to each list: the count line on its detail and the row in
   its menu. A comment, which has no detail surface of its own, has the row.

   A ROW STANDS WHATEVER THE COUNT IS, which is the difference between a menu
   row and a count line: the line drops away at zero because a tap that can
   only open an empty list is a tap spent on nothing, while a menu row that
   came and went with a number would make the menu a different menu every
   time. So the row is the door to an empty list — the post's sheets'
   `list: empty` and the comment's `CommentOpinionsEmpty` /
   `CommentCitedByEmpty` — and on a removed post, whose detail carries no
   count lines, the row is the one door.

   THEY SIT AFTER THE ACTS AND BEFORE THE LICENSE. A menu leads with the acts
   it was opened for and closes on the license (`CARD_MENU`'s order); reading
   who holds an opinion, or what points at a thing, is not an act, so the two
   fall between. Inbound before opinions, because it is a fact about the
   artifact and the other is a fact about people. */
const CITED_BY_ROW = { label: "Cited by", onSelect: () => {}, node: "citedBy" };
const OPINIONS_ROW = { label: "Opinions on this", onSelect: () => {}, node: "opinions" };
/* A POST CARD'S OWN ⋮ IS THE MENU THE BOARDS DRAW (round 36): the reader's
   post menu (`READER_POST_MENU`) less the license the card appends — Save,
   Cite, Hide with the author's handle, Cited by, Opinions on this, then
   Report after the license — so a card and the sheet its ⋮ raises cannot
   disagree. A board drawing a card of the reader's own hands it the own rows
   instead (`FeedPostMenuOwn`). */
const readerCardMenu = (handle) => [
  SAVE_ROW,
  CITE_ROW,
  { label: HIDE_ACTOR_LABEL("@" + handle), onSelect: () => {}, node: "hide" },
  CITED_BY_ROW,
  OPINIONS_ROW,
  REPORT_ROW,
];

/* A POST'S BODY IS WORDS XOR MEDIA (post.md). Every fixture with a picture
   carries its words as the DESCRIPTION — the caption beside the body — and no
   `content`; only the text posts below have one. */
const ADA_POST = {
  id: "7c1e4b2a-3f5d-4a8e-9b6c-1d2e3f4a5b6c",
  author: ADA,
  title: "The long way home",
  description: "Took the coast road instead of the tunnel. Four hours longer, worth every minute. The light over the third headland alone paid for the detour.",
  timestamp: "2h",
  media: [{ src: "post-photo.jpg", ratio: "wide", fit: "cover" }],
  topics: ["photography", "coastroad"],
  references: 1,
  score: "15.20",
  comments: 3,
  opinions: 9,
  license: { attribution: 1, provenance: 0 },
  menuItems: readerCardMenu("ada"),
};

const TOBIAS_POST = {
  id: "dd44f5de-d68c-4931-aabc-915cefadab7f",
  author: TOBIAS,
  content: "Low tide at six tomorrow, anyone walking the flats?",
  timestamp: "1h",
  score: "3.10",
  comments: 1,
  opinions: 2,
  license: { attribution: 0, provenance: 0 },
  menuItems: readerCardMenu("tobias"),
};

const SOL_POST = {
  id: "734cd530-6c98-4f22-9027-2ff4ff46b5b5",
  author: SOL,
  title: "Salt maps of the coast road",
  description:
    "Rubbings from three weekends at low tide. Paper against the salt crust, the side of a wax stick, and whatever the wind allowed.",
  timestamp: "3d",
  media: [
    { src: "post-photo.jpg", ratio: "square", fit: "cover" },
    { src: "inviter.jpg", ratio: "square", fit: "cover" },
  ],
  topics: ["fieldnotes", "saltmaps"],
  score: "9.10",
  comments: 2,
  opinions: 4,
  license: { attribution: 0.5, provenance: 0.5 },
  menuItems: readerCardMenu("sol"),
};

/* @mira's words post — the one History's and Saved's searches both find. */
const MIRA_WORDS_POST = {
  id: "d6d4651b-1dfe-467b-8142-85ea954558c3",
  author: MIRA,
  content: "Honey's back at the stand by the sea wall, the first jars since June.",
  timestamp: "5h",
  score: "4.30",
  comments: 1,
  opinions: 3,
  license: { attribution: 0, provenance: 0 },
  menuItems: readerCardMenu("mira"),
};

/* The gallery post (media slice, 2026-08-31): four pictures at one crop shape,
   one frame swiped, dots only. Shared the moment its detail view needed it too. */
const MIRA_GALLERY_POST = {
  id: "d5d08554-f939-4573-be35-529614cd5373",
  author: MIRA,
  title: "Sunday at the tide market",
  description:
    "Everything the flats give up in one morning. The stand by the sea wall had honey from the headland hives again.",
  timestamp: "4h",
  media: [
    { src: "gallery-market.jpg", ratio: "tall", fit: "cover", alt: "Crates of strawberries on a market stand." },
    { src: "gallery-veg.jpg", ratio: "tall", fit: "cover", alt: "Vegetables laid out on a cutting board." },
    { src: "gallery-honey.jpg", ratio: "tall", fit: "cover", alt: "A jar of honey in low sun." },
    { src: "gallery-grapes.jpg", ratio: "tall", fit: "cover", alt: "Two hands holding a bunch of grapes." },
  ],
  topics: ["tidemarket", "coastroad"],
  score: "6.40",
  comments: 2,
  opinions: 9,
  license: { attribution: 0, provenance: 0 },
  menuItems: readerCardMenu("mira"),
};

/* CograBand moved into the system (components/navigation/CograBand.jsx) the
   moment a second canvas needed it — destructured above like every master. */

/* The dev-phase APK line riding the collapsing top (readme §13, entry). The
   web draws it and the app does not: the line offers a browser visitor the app
   they are not in. */
function ApkLine() {
  return (
    <div style={{ padding: "0 16px 12px 16px" }}>
      <span
        style={{
          fontSize: "var(--text-label-medium)",
          lineHeight: "var(--text-label-medium--line-height)",
          fontWeight: "var(--text-label-medium--font-weight)",
          letterSpacing: "var(--text-label-medium--letter-spacing)",
          color: "var(--primary)",
        }}
      >
        On Android? Download the app (APK)
      </span>
    </div>
  );
}

/* THE REGISTRATION'S TWO LEGAL LINES (jakob 2026-10-09, ruling 76; §305(2)
   BGB needs a conspicuous reference and readable terms, not a checkbox).
   The accept sentence stands DIRECTLY ABOVE the commit — the one place a
   reader's eye crosses on the way to `Create account` — with `Terms` as a
   door, and no checkbox anywhere: ticking a box is ceremony the law does not
   ask for and the form does not need. The sentence is blessed verbatim.

   THE PRIVACY POLICY IS A NOTICE, NEVER PART OF THE ACCEPTANCE (the same
   ruling; GDPR's information duty is owed, not agreed to). It stands as its
   own linked line at the form's foot, apart from the accept sentence, so
   nothing reads as if a reader consented to data handling by registering.

   Both live here because `Join` and `JoinErrors` draw one form, and a legal
   line spelled twice is a legal line that drifts.

   The names are the `join` prefix's (round 28): the lines are `terms` and
   `privacy`, as Settings' About rows name the same two documents, and each
   line's door is its `open`. */
function JoinTermsLine() {
  return (
    <p
      style={{
        margin: 0,
        textAlign: "center",
        fontSize: "var(--text-body-small)",
        fontWeight: "var(--text-body-small--font-weight)",
        lineHeight: "var(--text-body-small--line-height)",
        letterSpacing: "var(--text-body-small--letter-spacing)",
        color: "var(--text-secondary)",
      }}
      data-node="terms"
    >
      By creating your account you accept the <a href="#" data-node="open">Terms</a>.
    </p>
  );
}

function JoinPrivacyNotice() {
  return (
    <p
      style={{
        margin: 0,
        textAlign: "center",
        fontSize: "var(--text-body-small)",
        fontWeight: "var(--text-body-small--font-weight)",
        lineHeight: "var(--text-body-small--line-height)",
        letterSpacing: "var(--text-body-small--letter-spacing)",
        color: "var(--text-secondary)",
      }}
      data-node="privacy"
    >
      How CoGra handles your data: the <a href="#" data-node="open">Privacy Policy</a>.
    </p>
  );
}

/* THE DOORS TO THE LEGAL PAGES, SIGNED OUT (jakob 2026-12-23): one quiet line
   of three links, `Imprint`, `Privacy Policy`, `Terms`, in key places only, on
   the web and in the app: the landing, sign in in all its states, About CoGra,
   the three legal pages, and the foot of the ask `Join the conversation`
   (`GuestGate`). A signed-in reader's doors are Settings' About rows, so a
   page both can read draws the line for the signed-out reader alone (`shown`,
   the board's own display hole).

   THE FOOT IS THE CONTENT'S END, never a pinned bar: at the screen's bottom
   where the content is shorter than the screen, after the last line where it
   is longer, scrolling with it, so it never stands over a field's keyboard.
   The landing's foot takes it among what that foot holds (`place` =
   `landing`); the ask carries it as its last line, under its answers
   (`place` = `ask`).

   `here` is the legal page the line stands on: its own door stays, marked as
   the current page, and a press returns the page to its top.

   Named `legal` under the board's own prefix, each door by its document. */
const LEGAL_DOORS = [
  ["imprint", "Imprint"],
  ["privacy", "Privacy Policy"],
  ["terms", "Terms"],
];
const LEGAL_DOORS_PLACE = {
  foot: { justifyContent: "center", marginTop: "auto", paddingTop: "var(--space-6)" },
  landing: { justifyContent: "flex-start", marginLeft: "calc(-1 * var(--space-2))" },
  ask: { justifyContent: "center", marginTop: "var(--space-2)" },
};
function LegalDoors({ shown = "flex", place = "foot", here, style }) {
  return (
    <div style={{ flex: "none", display: shown, flexWrap: "wrap", columnGap: "var(--space-2)", ...LEGAL_DOORS_PLACE[place], ...style }} data-node="legal">
      {LEGAL_DOORS.map(([page, words]) => (
        <a
          key={page}
          href="#"
          aria-current={here === page ? "page" : undefined}
          className="cg-state cg-focus"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            boxSizing: "border-box",
            minWidth: 48,
            minHeight: 48,
            padding: "0 var(--space-2)",
            borderRadius: "var(--radius-small)",
            fontSize: "var(--text-body-small)",
            fontWeight: "var(--text-body-small--font-weight)",
            lineHeight: "var(--text-body-small--line-height)",
            letterSpacing: "var(--text-body-small--letter-spacing)",
            color: "var(--text-secondary)",
            textDecoration: "underline",
          }}
          data-node={page}
        >
          {words}
        </a>
      ))}
    </div>
  );
}

/* What a chip draws for a signed-out reader on a screen a signed-in one also
   sees: who is reading (`reader`), whether this device holds a session
   (`session`), and which door opened a reading page (`from`, which words its
   back arrow and draws the legal doors). */
const READER_DRAWN_VALS = `memberDrawn: this.props.reader === "guest" ? "none" : "contents", guestDrawn: this.props.reader === "guest" ? "contents" : "none"`;
const SESSION_CHIP = { session: { editor: "enum", options: ["in", "out"], default: "in" } };
const LEGAL_FROM_CHIP = { from: { editor: "enum", options: ["settings", "signed-out"], default: "settings" } };
const LEGAL_FROM_VALS = `doorsShown: this.props.from === "signed-out" ? "flex" : "none", pageBack: this.props.from === "signed-out" ? "Back" : "Back to settings"`;

/* EVERYTHING IS PUBLIC, SAID BEFORE THE ACCOUNT EXISTS (jakob 2026-12-04,
   J1: "eeeeeverything you upload (profile info, post, comment, etc) is fully
   public. to everyone."). One line in the commit stack, under the failure
   line when one stands and directly above the Terms line (jakob 2026-12-21,
   O-J1), in the legal lines' own quiet face: it is a fact the reader accepts
   with the account, not a warning. Named `public` under the `join` prefix. */
function JoinPublicLine() {
  return (
    <p
      style={{
        margin: 0,
        textAlign: "center",
        fontSize: "var(--text-body-small)",
        fontWeight: "var(--text-body-small--font-weight)",
        lineHeight: "var(--text-body-small--line-height)",
        letterSpacing: "var(--text-body-small--letter-spacing)",
        color: "var(--text-secondary)",
      }}
      data-node="public"
    >
      Everything you put on CoGra is public, to everyone.
    </p>
  );
}

/* THE DATE OF BIRTH (jakob 2026-12-04, B1 and B2; 2026-12-08, B3 and B4;
   the words 2026-12-21, O-B1 to O-B3). Three empty typed fields, `Day` ·
   `Month` · `Year` in that order, under the one label `Date of birth`: no
   preset, no picker that opens on a date, and no hint, because nothing on
   the form may name an age or a date that would pass (Play's neutral age
   screen, whose own example is exactly these three fields).

   ONE GROUP, ONE LINE. The three are a `<fieldset>` whose `<legend>` is the
   label (the W3C's grouping of related controls; GOV.UK's date input is the
   same anatomy), each part labelled by its own word. A refusal belongs to
   the date, not to a part, so the group carries ONE supporting line under
   the row, `FieldSupport`'s slot (the field family's), and every part takes
   the error state with it: `You can't create an account.` for a date under
   the age, `That date doesn't exist.` for one that is no date. The fields
   keep what was typed and stay open to correction (B4); CoGra keeps nothing
   of a refusal on the device (B3; jakob 2026-12-23, M16).

   The parts take the numeric keyboard and the platform's own birthday fill
   tokens (`bday-day`, `bday-month`, `bday-year`, HTML's autofill field
   names); the year, wider for its four digits, is the form's last field, so
   its return key is `go`.

   REGISTERED under the `join` prefix as `birthDate`: the group's `label`,
   the parts `day`, `month` and `year` (each with its `label` and `input`),
   and the group's `support`. `named` false draws an unnamed copy (Join's
   `answer` chip's rule: the copies carry no names). */
const BIRTH_PARTS = [
  { key: "day", label: "Day", grow: 1, fill: "bday-day", enter: "next" },
  { key: "month", label: "Month", grow: 1, fill: "bday-month", enter: "next" },
  { key: "year", label: "Year", grow: 2, fill: "bday-year", enter: "go" },
];

function BirthDateFields({ id = "birth", values = ["", "", ""], error, named = true }) {
  const supportId = `${id}-support`;
  const n = (name) => (named ? name : undefined);
  const labelFace = {
    fontSize: "var(--text-body-small)",
    fontWeight: "var(--text-body-small--font-weight)",
    lineHeight: "var(--text-body-small--line-height)",
    letterSpacing: "var(--text-body-small--letter-spacing)",
    color: error ? "var(--error)" : "var(--text-secondary)",
  };
  return (
    <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: "var(--space-1)" }} data-node={n("birthDate")}>
      <legend
        style={{
          padding: 0,
          marginBottom: "var(--space-1)",
          fontSize: "var(--text-label-large)",
          lineHeight: "var(--text-label-large--line-height)",
          letterSpacing: "var(--text-label-large--letter-spacing)",
          fontWeight: "var(--text-label-large--font-weight)",
          color: error ? "var(--error)" : undefined,
        }}
        data-node={n("label")}
      >
        Date of birth
      </legend>
      <div style={{ display: "flex", gap: "var(--space-3)" }}>
        {BIRTH_PARTS.map((part, i) => (
          <div key={part.key} data-field={part.label} style={{ flex: `${part.grow} 1 0`, minWidth: 0, display: "flex", flexDirection: "column", gap: "var(--space-1)" }} data-node={n(part.key)}>
            <label htmlFor={`${id}-${part.key}`} style={labelFace} data-node={n("label")}>
              {part.label}
            </label>
            <input
              id={`${id}-${part.key}`}
              type="text"
              inputMode="numeric"
              autoComplete={part.fill}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint={part.enter}
              value={values[i]}
              onChange={() => {}}
              aria-describedby={error ? supportId : undefined}
              aria-invalid={error ? "true" : undefined}
              style={{
                borderRadius: "var(--radius-extra-small)",
                border: error ? "1px solid var(--error)" : "1px solid var(--border-field)",
                background: "transparent",
                color: "var(--on-surface)",
                padding: "8px 12px",
                fontFamily: "var(--font-sans)",
                fontSize: "var(--text-body-large)",
                letterSpacing: "var(--text-body-large--letter-spacing)",
                fontWeight: "var(--text-body-large--font-weight)",
                lineHeight: "var(--text-body-large--line-height)",
                minWidth: 0,
                width: "100%",
                boxSizing: "border-box",
              }}
              data-node={n("input")}
            />
          </div>
        ))}
      </div>
      <FieldSupport id={supportId} error={error} node={n("support")} />
    </fieldset>
  );
}

/* The feed column: full-width rounded cards, 8px of surface as the seam. */
/* THE KEPT PICK ON EVERY HOST (round 27, seam 252, item 1). The stance
   control's `pending` line — `Waiting for your key`, or `Waiting for your
   review` once the key is back and the kept picks' review waits — stands
   wherever the control stands, so every host that registers the control draws
   it once: a board's `pick` chip draws one card three times, one copy shown at
   a time — `none` as the board always drew it, `key` and `review` with a pick
   kept on it (`PadPending`'s +0.10 / +0.10). The card sits directly in each
   copy, so it keeps its own key (ruling 39) and the copies add only the
   control's `pending` to the registry. `draw` is handed the copy's stance
   props. The anatomy is `PadPending`'s and `PadPendingReview`'s on the feed;
   nothing else about the host changes. `hole` names the copies' display
   holes, so a host whose card a second chip replaces (`commentPick` under
   `COMMENT_MEDIA_VALS`) hides that card's copies alone. */
const PICK_CHIP = { pick: { editor: "enum", options: ["none", "key", "review"], default: "none" } };
const PICK_VALS = `pickNone: this.props.pick === "none" ? "contents" : "none", pickKey: this.props.pick === "key" ? "contents" : "none", pickReview: this.props.pick === "review" ? "contents" : "none"`;
const KEPT_PICK = { pDirected: 0.1, pInterest: 0.1 };
function PickCopies({ draw, hole = "pick" }) {
  return (
    <>
      <div style={{ display: `{{${hole}None}}` }} data-node-chip="pick" data-node-key="none">
        {draw({})}
      </div>
      <div style={{ display: `{{${hole}Key}}` }} data-node-chip="pick" data-node-key="key">
        {draw({ stancePendingPick: KEPT_PICK })}
      </div>
      <div style={{ display: `{{${hole}Review}}` }} data-node-chip="pick" data-node-key="review">
        {draw({ stancePendingPick: KEPT_PICK, stancePendingReview: true })}
      </div>
    </>
  );
}

/* A COMMENT'S MEDIA ON HISTORY AND SAVED (round 65, seam 424; backlog 305
   (b)). The `comment` chip draws @ada's tag-page comment — `TagPage`'s and
   `ProfileComments`' media comment, `REPLY_MEDIA_*` — as the feed's card in
   @tobias's place, once with its pictures and once with its clip, and the
   @tobias card's `pick` copies stand only at `none`. The card sits directly
   in each copy and keeps its own key (ruling 39): its id repeats under this
   one chip only, so the registry gains `commentCard.media` and its parts.
   It answers @sol's post, as on the tag page; its figure is the place's. */
const COMMENT_MEDIA_CHIP = { comment: { editor: "enum", options: ["none", "pictures", "clip"], default: "none" } };
const COMMENT_MEDIA_VALS = `commentPickNone: this.props.comment === "none" && this.props.pick === "none" ? "contents" : "none", commentPickKey: this.props.comment === "none" && this.props.pick === "key" ? "contents" : "none", commentPickReview: this.props.comment === "none" && this.props.pick === "review" ? "contents" : "none", commentPictures: this.props.comment === "pictures" ? "contents" : "none", commentClip: this.props.comment === "clip" ? "contents" : "none"`;
function CommentMediaCopies({ score }) {
  return [["pictures", "commentPictures", REPLY_MEDIA_PICTURES], ["clip", "commentClip", REPLY_MEDIA_CLIP]].map(([value, hole, media]) => (
    <div key={value} style={{ display: `{{${hole}}}` }} data-node-chip="comment" data-node-key={value}>
      <CommentFeedCard
        id={ADA_TAGGED_COMMENT_ID}
        author={ADA}
        content="Low tide is kinder to the rubbings than noon ever was."
        timestamp="4d"
        parent={SOL_POST}
        media={media}
        {...TAGGED_COMMENT_LINE}
        score={score}
        node="commentCard"
      />
    </div>
  ));
}

function FeedList({ children }) {
  return (
    <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", gap: 8, padding: "8px 0 0 0" }}>
      {children}
    </div>
  );
}

/* HISTORY'S DAY DIVIDER (jakob 2026-10-05, the final brief's 4: "the post I
   saw three days ago"). A quiet line naming the day the things under it were
   first seen — `Today`, `Yesterday`, then the dateline's date (`2 October`,
   the year only when it is not the current one). It is the chat thread's
   divider construction, the one day divider the system draws: label-small,
   secondary, centred, no rule and no fill. It belongs to the list, never to
   a card — no card anatomy changes for it. Strings blessed (jakob 2026-10-05;
   copy-voice, *Ages*).

   Its placer names it (design ⇄ impl seam 062/063): `History` registers each
   divider as `day`, keyed by its own words — two days never read alike. */
function HistoryDayDivider({ children, node, nodeKey }) {
  return (
    <div
      role="heading"
      aria-level={2}
      data-node={node}
      data-node-key={node && nodeKey}
      style={{
        alignSelf: "center",
        padding: "4px 0",
        fontSize: "var(--text-label-small)",
        fontWeight: "var(--text-label-small--font-weight)",
        lineHeight: "var(--text-label-small--line-height)",
        letterSpacing: "var(--text-label-small--letter-spacing)",
        color: "var(--text-secondary)",
      }}
    >
      {children}
    </div>
  );
}

/* An application step riding the feed as a card (readme §13, entry).

   IT IS THE PRODUCT SPEAKING, AND IT HAS TO LOOK LIKE IT (jakob 2026-09-15, on
   `ApplicantRejected` and "maybe other of these aswell": "maybe some cogra
   branding (color shade or sth at the corners?)"). Every other card in a feed
   column is somebody's post — a person, with a handle and a face. These carry
   no author because their author is CoGra, and in the feed card's own dress
   they read as a text post from nobody, which is how a reader scrolls past the
   one card in the column that is addressed to them.

   THE BRAND RIDES THE EDGE, NOT THE GROUND (jakob 2026-09-15: "wash of the box
   is not what i meant.. this just looks bad.. i was thinking about some
   gradient"). A tinted ground reads as a stain on a card rather than a mark on
   one, and it is the half of the card a reader is trying to read through. So
   the ground goes back to the feed card's own colour and the card takes a
   `--ring-task` edge instead: the brand's own sweep, at the brand wash's angle,
   drawn as a hairline no post card in the column can wear. It is the story
   ring's grammar — a ring around something ordinary is the one decoration every
   reader already reads as "the system put this here".

   THE RING NEEDS THE MARK BESIDE IT, so the mark stays. The ring says a card is
   marked; only the mark says by WHOM, and a ring alone is exactly the signal a
   reader could mistake for a post somebody had emphasised. It is `aria-hidden`
   and carries no words — the title already says what the card is; the mark and
   the ring are both for the eye mid-scroll.

   THE TITLE KEEPS ITS ROW. The mark shares the heading's line rather than
   taking one of its own, so a task card is the height it always was and the
   column's rhythm does not change around it. `border-box` keeps the ring inside
   the card's own width wherever the card is not a stretched feed child.

   A CARD THAT NEEDS THE READER'S ACTION WEARS THE OLIVE (jakob 2026-10-02,
   the olive split). `tone="notice"` puts the card on the account-notice
   register — `tertiary-container` with its `on-` pair, the ground
   `NoticePanel` wears — so a step the reader still owes (verify the email,
   restore the key, the security notice) cannot be scrolled past as one more
   post. Its filled action is `Button`'s `inverse`, the register's own. A card
   that only says how things stand (waiting, approved and landing) keeps the
   feed card's ground, so the olive keeps its force. The ring and the mark
   ride both: they say who speaks, the ground says whether it asks.

   ON THE OLIVE, EVERY INK IS THE REGISTER'S. `primary` on `tertiary-container`
   measures 2.8:1 in the light theme and about 1:1 in the dark — under §10's
   AA floor for a label and under 3:1 for the mark — and the page's own inks
   fare no better (`on-surface-variant` 4.0:1 light, `on-surface` 1.8:1
   dark). So the card scopes `--primary`, `--outline`, `--on-surface`,
   `--on-surface-variant`, `--text-secondary` and `--text-failure` to
   `on-tertiary-container` (4.6:1): the mark, an outlined or text button, an
   inline action, a master drawn inside the card (the ask link's block) and a
   fault line all read in the panel's own pair — the reason `inverse` exists,
   carried to the rest. A fault line on the olive says its failure in words
   and `Retry`, never in the error colour, which measures 3.4:1 light and
   1.2:1 dark on this ground. `NOTICE_INKS` is the set, shared with the vouch
   card's lines. */
const NOTICE_INKS = {
  color: "var(--on-tertiary-container)",
  "--primary": "var(--on-tertiary-container)",
  "--outline": "var(--on-tertiary-container)",
  "--on-surface": "var(--on-tertiary-container)",
  "--on-surface-variant": "var(--on-tertiary-container)",
  "--text-secondary": "var(--on-tertiary-container)",
  "--text-failure": "var(--on-tertiary-container)",
};
function TaskCard({ title, body, bodyDisplay, tone, children, node, nodeKey }) {
  const notice = tone === "notice";
  const ground = notice ? "var(--tertiary-container)" : "var(--surface-card)";
  return (
    <Card
      node={node}
      nodeKey={nodeKey}
      style={{
        flex: "none",
        boxSizing: "border-box",
        border: "var(--ring-task-width) solid transparent",
        background: `linear-gradient(${ground}, ${ground}) padding-box, var(--ring-task) border-box`,
        ...(notice ? NOTICE_INKS : {}),
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        {/* TEXT THAT WRAPS (round 40): the title and the body wrap at their
            spaces; the handle is one unit (`nameInText`) — `All set — waiting
            on @…` takes the handle whole to its own line, end-cut past one. */}
        <h2
          style={{
            margin: 0,
            minWidth: 0,
            overflowWrap: "anywhere",
            fontSize: "var(--text-title-medium)",
            letterSpacing: "var(--text-title-medium--letter-spacing)",
            lineHeight: "var(--text-title-medium--line-height)",
            fontWeight: "var(--text-title-medium--font-weight)",
          }}
          data-node={node && "title"}
        >
          <NameInText text={title} />
        </h2>
        <Icon name="mark" size={20} pickColor="var(--primary-container)" style={{ flex: "none", color: "var(--primary)" }} />
      </div>
      {/* A card says its title alone where nothing else is novel (jakob
          2026-11-12); `bodyDisplay` is the hole a chip shows it through. */}
      {body && <p style={{ margin: 0, overflowWrap: "anywhere", fontSize: "var(--text-body-medium)", letterSpacing: "var(--text-body-medium--letter-spacing)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)", color: "var(--text-secondary)", display: bodyDisplay }} data-node={node && "body"}><NameInText text={body} /></p>}
      {children}
    </Card>
  );
}

/* THE DOOR TO `DidntSign` (jakob 2026-11-30, 16b + 22), one card on every
   feed head that draws it (`Feed`, `ApplicantFeed`): the count line as the
   card's title — `1 thing didn't sign.`, `{n} things didn't sign.` — and
   `Review` at its end, `ComposeExpired`'s small filled action in
   `Open the draft`'s place. The feed card's ground (see `Feed`). The
   `didntSign` chip shows it; `none` draws nothing, so the head is as it was.
   A board that draws where a failure goes after Close (`SigningAfterClose`,
   `FeedRemoveConfirm`) shows it unnamed through its own hole (`shown`). */
const DIDNT_SIGN_CARD_VALS = `didntSignShown: this.props.didntSign === "none" ? "none" : "block", didntSignTitle: this.props.didntSign === "one" ? "1 thing didn't sign." : "2 things didn't sign."`;
function DidntSignCard({ shown } = {}) {
  const named = shown === undefined;
  return (
    <div style={{ display: named ? "{{didntSignShown}}" : shown }}>
      <TaskCard title={named ? "{{didntSignTitle}}" : "1 thing didn't sign."} node={named ? "didntSign" : undefined}>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button size="sm" node={named ? "review" : undefined}>
            Review
          </Button>
        </div>
      </TaskCard>
    </div>
  );
}

/* THE FEED'S OWN FIRST PAGE (jakob 2026-11-30, 16e; the feed-moments
   proposal's section 5, with his change: the noun is "the feed", never
   "posts", which would lie the moment the filter shows more than posts).
   Drawn on `Feed` and `ApplicantFeed` by the `load` chip, `ProfilePosts`'
   twin, every line BELOW the head cards (the security notice, the
   applicant's cards, the vouch card, a notice card and the didn't-sign
   card) in the posts' place: the head cards come from other reads, and a
   fault is said where the thing it is about stands.
   · `loading`: nothing for the first 200ms, then `LoadingState`'s
     `Loading…` in the posts' place — no spinner, no skeleton, no empty line
     meanwhile (the profile tab's wait, `ProfileTabFirstPage`).
   · `failed`: the first read with nothing on screen — the whole list's
     fault, `Notifications`' shape: `Can't reach the server — the feed can't
     load right now.` over an outlined `Retry`.
   · `refresh-failed`: a refresh that did not come with posts on screen — the
     same line with `Retry` directly above the first post, `TransportError`'s
     own refresh form (its prompt), the posts readable under it.
   · `empty`: the existing line in the posts' place — `Nothing here yet —
     write the first post.` for a member, `Nothing here yet.` for an
     applicant, who cannot post — only when the seen tail admits no row
     (`FeedSeenTail`).
   Named under the feed's prefix: `loading`, `fault` and its `retry`,
   `refreshFault` and its `retry`, `empty`, each keyed by the chip's value. */
const FEED_LOAD_CHIP = { load: { editor: "enum", options: ["loaded", "loading", "failed", "refresh-failed", "empty"], default: "loaded" } };
const FEED_LOAD_VALS = `feedPostsShown: this.props.load === "loaded" || this.props.load === "refresh-failed" ? "contents" : "none", feedLoadingShown: this.props.load === "loading" ? "block" : "none", feedFailedShown: this.props.load === "failed" ? "block" : "none", feedRefreshFailedShown: this.props.load === "refresh-failed" ? "block" : "none", feedEmptyShown: this.props.load === "empty" ? "block" : "none"`;
function FeedFirstPage({ empty }) {
  return (
    <>
      <div style={{ display: "{{feedLoadingShown}}", padding: "0 16px" }} data-node-chip="load" data-node-key="loading">
        <div data-node="loading">
          <LoadingState />
        </div>
      </div>
      <div style={{ display: "{{feedFailedShown}}", padding: "0 16px" }} data-node-chip="load" data-node-key="failed">
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "var(--space-3)", padding: "var(--space-2) 0" }} data-node="fault">
          <TransportError message="Can't reach the server — the feed can't load right now." />
          <Button variant="outline" size="sm" selfStart node="retry">
            Retry
          </Button>
        </div>
      </div>
      <div style={{ display: "{{feedRefreshFailedShown}}", padding: "0 16px" }} data-node-chip="load" data-node-key="refresh-failed">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }} data-node="refreshFault">
          <TransportError message="Can't reach the server — the feed can't load right now." />
          <Button variant="outline" size="sm" node="retry">
            Retry
          </Button>
        </div>
      </div>
      <div style={{ display: "{{feedEmptyShown}}", padding: "0 16px" }} data-node-chip="load" data-node-key="empty">
        <EmptyState title={empty} node="empty" />
      </div>
    </>
  );
}

/* The key ceremony, as the two dialogs find it (readme §13, entry). KeyConfirm
   and KeyDecline are the SAME screen under a different ask, so the screen is
   written once and the boards differ only in the dialog stacked on it — the
   ThreadDetail rule: a body on a second board stops being board-local. The
   ceremony's own second paragraph and its two buttons belong to KeyCeremony,
   where they are still reachable; under a modal they are not, and drawing
   controls the dialog has taken away would be drawing a lie. The pledge's
   platform noun is the board's `wording` chip, `pledgeBody` in its VALS
   (jakob 2026-10-05, E13; `KEY_PLEDGE_VALS`). */
const KEY_PLEDGE_VALS = `pledgeBody: this.props.wording === "app" ? "Everything you publish is signed with a key that is created in this app and stays in your hands — CoGra never holds it and can never reissue it." : "Everything you publish is signed with a key that is created on this browser and stays in your hands — CoGra never holds it and can never reissue it."`;
function KeyPledge() {
  return (
    <>
      <PageHeader backHref="#" backLabel="Back" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "8px 24px 32px", overflow: "hidden" }}>
        <h1
          style={{
            margin: 0,
            fontSize: "var(--text-headline-small)",
            letterSpacing: "var(--text-headline-small--letter-spacing)",
            lineHeight: "var(--text-headline-small--line-height)",
            fontWeight: "var(--text-headline-small--font-weight)",
          }}
        >
          Your key
        </h1>
        <p
          style={{
            margin: "8px 0 0",
            fontSize: "var(--text-body-large)",
            fontWeight: "var(--text-body-large--font-weight)",
            lineHeight: "var(--text-body-large--line-height)",
            letterSpacing: "var(--text-body-large--letter-spacing)",
          }}
        >
          {"{{pledgeBody}}"}
        </p>
      </div>
    </>
  );
}

/* The detail surface's header: back plus the ONE overflow. On a detail view the
   menu lives up here and the card's own dot yields (PostCard hides it in
   detail) — two dots would be two menus for one post.

   THE ARROW IS HISTORY AND ITS LABEL NAMES THE ORIGIN (the layer law, readme
   §4, *Navigation*): `Back to Saved`, `Back to the search`, `Back to #saltmaps`
   — the post detail's noun table, readme §13, the navigation-and-sheets round.
   `Back to feed` is what the boards draw, because it is the cold entry's label
   as well as the feed's: the state that stands with no route behind it. */
function DetailHeader({ items, node }) {
  return (
    <PageHeader
      backHref="#"
      backLabel="Back to feed"
      action={<OverflowMenu items={items} ariaLabel="More on this post" node={node && "menu"} />}
      node={node}
    />
  );
}

/* What the one menu holds — the author's post vs someone else's.

   ONE MECHANISM, SPELLED TWICE. A card mounts its own menu and closes whatever
   `menuItems` it was handed with the license row; a DETAIL surface hides the
   card's dot and the header carries the menu instead, so these lists are that
   same menu written out for the header, and they take the row's words from the
   master's atom rather than spelling them again. Both keep the card's own
   order: the acts the menu was opened for lead, and the license row closes it,
   the license being the rarest read in the product.

   SAVE IS THE ROW THAT CARRIES ITS OWN STATE (readme §13, the private-viewer-
   state round). Nothing outside this menu says a thing is saved — the action
   row stays opinion · score · comments · share — so the row reads `Save` while
   it is not and `Unsave` while it is: one word (jakob 2026-09-11). A control
   says what will happen (§3), which is why the saved form is a verb and not
   the word Saved.

   SAVE IS ON YOUR OWN POSTS TOO (jakob 2026-09-11), and it LEADS. Saving is
   private, so whose post it is has nothing to do with whether a reader may
   keep it — and the Saved list is a shelf, which is exactly what a person
   reaches for on their own work. It takes the first row on every menu that
   has it, post, comment and profile alike: the thumb learns one position, and
   the one menu that also holds Remove is the last place to move the rows
   around — save where a control moved off the card into the menu: that row
   takes the first place (`ReaderPostMenuNarrow`'s `Share this post`; jakob
   2026-11-13, M3). The license closes this menu as it closes the others. */
const LICENSE_ROW = { label: LICENSE_MENU_LABEL, onSelect: () => {}, node: "license" };
/* CITING RIDES THIS MENU TOO (backlog item 100, ruled the batch-rulings
   round). `CARD_MENU`'s own note says citing acts on the thing itself,
   whoever wrote it — the argument Save was already given — and self-citation
   is a real thing an author does: a post that builds on their own earlier one
   points at it exactly the way it would point at anyone else's. It takes the
   reader menu's own position, second, so the thumb finds one row in one place
   on every menu that has it. */
/* THE AUTHOR'S REMOVAL, one row on every own menu that has it — the post's and
   the comment's (the comment-removal round). It stands as the LAST of the acts,
   where the post's menu has always put it: the rarest act, and the one that
   takes the content away. */
const REMOVE_ROW = { label: "Remove", onSelect: () => {}, node: "remove" };
/* THE AUTHOR'S EDIT, one row on every own menu — the post's and the comment's
   (jakob 2026-11-11: "this belongs in the three dot bottom sheet as always"):
   after Save and Cite, before the rest of the acts. Never a button on a card. */
const EDIT_ROW = { label: "Edit", onSelect: () => {}, node: "edit" };
const OWN_POST_MENU = [
  SAVE_ROW,
  CITE_ROW,
  EDIT_ROW,
  { label: "Mark as sensitive", onSelect: () => {}, node: "markSensitive" },
  REMOVE_ROW,
  CITED_BY_ROW,
  OPINIONS_ROW,
  LICENSE_ROW,
];
/* YOUR OWN REMOVED POST KEEPS A MENU (jakob 2026-11-12, question 18: "i can
   still cite this (maybe in a folloup post to explain why i deleted it)";
   and on License terms: "even if the media is now removed someone might have
   used my content already under its license regulations"; and 2026-11-13,
   point B: Mark as sensitive "goes"): `OWN_POST_MENU` less Edit, Mark as
   sensitive and Remove — Save, Cite in a new post, Cited by, Opinions on
   this, License terms, in the own menu's order. The detail's header carries it whole; a card's ⋮ is handed
   it less the license, which `PostCard` appends. */
const OWN_REMOVED_POST_MENU = OWN_POST_MENU.filter((row) => row !== EDIT_ROW && row !== REMOVE_ROW && row.node !== "markSensitive");
const OWN_REMOVED_CARD_MENU = OWN_REMOVED_POST_MENU.filter((row) => row !== LICENSE_ROW);
/* The reader's post menu for a post by `handle`, so a host whose drawn card
   is someone else's than @ada's names its author in the Hide row
   (`TagPageMenu`'s @tobias). */
const readerPostMenu = (handle) => [...CARD_MENU, { label: HIDE_ACTOR_LABEL("@" + handle), onSelect: () => {}, node: "hide" }, CITED_BY_ROW, OPINIONS_ROW, LICENSE_ROW, REPORT_ROW];
const READER_POST_MENU = readerPostMenu("ada");
/* SAVED'S MENUS READ `Unsave` FIRST (Saved.md: every card there is kept), the
   row keeping its one name, `save`, whatever its label reads. */
const UNSAVE_ROW = { ...SAVE_ROW, label: "Unsave" };
const keptMenu = (rows) => rows.map((row) => (row === SAVE_ROW ? UNSAVE_ROW : row));
/* THE COMMENT'S MENU carries the two readings (`CITED_BY_ROW`,
   `OPINIONS_ROW`) as every content menu does; a comment has no detail
   surface, so the rows are its one door to each list.

   HIDE STANDS IN THE POST MENU'S SLOT (jakob 2026-11-17, impl 349-1: the
   hand test's decision 1, "all as rec"): someone else's comment reads Save ·
   Cite in a new post · `Hide @tobias` · Cited by · Opinions on this ·
   License terms · Report, the reader's post menu row for row, the row naming
   the comment's author. Hiding is an act on the person, so a comment is as
   good a place to meet it as a post (RULINGS, a removed post keeps Hide: "hide
   targets the user"); your own comment's menus take none, as your own post's
   take none. */
const readerCommentMenu = (handle) => [...CARD_MENU, { label: HIDE_ACTOR_LABEL("@" + handle), onSelect: () => {}, node: "hide" }, CITED_BY_ROW, OPINIONS_ROW, LICENSE_ROW, REPORT_ROW];
/* YOUR OWN COMMENT'S MENU (the comment-removal round, 2026-10-01; round 41):
   the reader's menu with `Edit` and `Remove` joined among the acts — after
   Save and Cite, before the two readings, the license closing it. That is
   `OWN_POST_MENU`'s place for both rows, and `Remove` is the one
   `ChatMessageMenuOwn` already took at message scale. `Edit` is the one door
   to the comment's edit on every host, as the post's is (jakob 2026-11-11);
   no card carries an Edit button.

   NO SENSITIVE ROW, though the post's own menu has one: a comment's sensitive
   mark rides its edit, which is where the post's row sends the reader too. */
const OWN_COMMENT_MENU = [...CARD_MENU, EDIT_ROW, REMOVE_ROW, CITED_BY_ROW, OPINIONS_ROW, LICENSE_ROW];
/* A COMMENT CARD'S OWN ⋮ IS THE COMMENT'S MENU (round 36), the post card's
   rule (`readerCardMenu`): the rows less the license the card appends, the
   report row standing after it. */
const readerCommentCardMenu = (handle) => readerCommentMenu(handle).filter((row) => row !== LICENSE_ROW);
const OWN_COMMENT_CARD_MENU = OWN_COMMENT_MENU.filter((row) => row !== LICENSE_ROW);
/* A REMOVED COMMENT'S MENUS FOLLOW THE POST'S (jakob 2026-11-13, point C):
   another's raises the reader's comment menu whole (`readerCommentMenu`, the
   license row and `Hide` kept — hide targets the person, who outlives the
   removal); your own raises `OWN_COMMENT_MENU` less Edit and Remove
   — Save, Cite in a new post, Cited by, Opinions on this, License terms. The
   card's ⋮ takes each less the license, which `CommentCard` appends. */
const OWN_REMOVED_COMMENT_MENU = OWN_COMMENT_MENU.filter((row) => row !== EDIT_ROW && row !== REMOVE_ROW);
const OWN_REMOVED_COMMENT_CARD_MENU = OWN_REMOVED_COMMENT_MENU.filter((row) => row !== LICENSE_ROW);

/* THE THINK-TWICE DIALOG BEHIND AN AUTHOR'S `Remove`, ONE ANATOMY PER KIND
   (`RemoveConfirm`'s, shared the moment the comment's confirm drew it a second
   time). The nouns swap per kind and nothing else moves (jakob 2026-09-23,
   copy-voice): what goes, the mark that stays in its place, that it is
   immediate and permanent — and the safe answer is the filled one, `Remove`
   carrying no colour, because a removal is not an error (jakob 2026-09-15). */
const REMOVE_CONFIRM_COPY = {
  post: {
    title: "Remove this post?",
    body: `The words and pictures leave every reader's view, along with every earlier version's. A visible mark stays in their place.`,
  },
  comment: {
    title: "Remove this comment?",
    body: `The words and pictures leave every reader's view, along with every earlier version's. A visible mark stays in their place.`,
  },
};

/* `overSheet` lifts the dialog above a sheet it is raised over — the comments
   thread — by `ReplyKeyAbsent`'s one layer of board glue: `DialogSurface` sits
   on the base wash layer and the sheet one above it, so the dialog is the
   thing raised last. Over the post detail there is no sheet to clear.

   `failed` IS THE REMOVAL THAT GOT NO ANSWER (seam 248, RM-G7; the failure
   pack's grammar at dialog scale, `SeveranceConfirm`'s): the dialog never
   closed — the act waits for its answer — so it stays up with its pair,
   `That didn't send. Try again.` stands above it in the dialog's `line`
   slot, and `Remove`'s own slot reads `Retry`, still a text button in no
   colour. `Keep it` keeps its place: the way out is the way out it was.
   `refused` IS THE REMOVAL THE SERVER ANSWERED NO (round 51, jakob
   2026-11-17, impl 348: the words follow the answer, the shape the host):
   the same dialog, its line `That didn't go through. Try again.`.
   One anatomy for both kinds, so the post and the comment fail alike. */
/* `removing` IS THE REMOVAL IN FLIGHT (round 37, jakob 2026-11-11: the
   remove and reject dialogs take the same Close while they answer): past
   200ms `Remove` reads `Removing…`, inert and never dimmed, and `Keep it` —
   reading `Close` from the press itself — closes the dialog while the
   removal goes on, its wait and its answer on the removed thing's own row.
   A board draws it unnamed beside the named copies, so no path moves. */
function RemoveDialog({ kind, overSheet = false, failed = false, refused = false, removing = false, node }) {
  const { title, body } = REMOVE_CONFIRM_COPY[kind];
  const dialog = (
    <DialogSurface
      onScrimPress={() => {}}
      title={title}
      body={[body, "This is immediate and permanent."]}
      line={failed ? "That didn't send. Try again." : refused ? "That didn't go through. Try again." : undefined}
      actions={
        <>
          <Button variant="text" busy={removing} busyLabel="Removing…" node={node && "remove"}>{failed || refused ? "Retry" : "Remove"}</Button>
          <Button node={node && "keep"}>{removing ? "Close" : "Keep it"}</Button>
        </>
      }
      node={node}
    />
  );
  return overSheet ? <div style={{ position: "fixed", inset: 0, zIndex: 43 }}>{dialog}</div> : dialog;
}
/* WHAT THE LICENSE ROW OPENS (readme §13, the menus round). The terms come up
   from the bottom edge over the surface the reader asked from, and go back to
   it the way any sheet does — the scrim, the swipe, Escape. A block unfolded
   inside a post had no such way back, which is the whole reason this is a
   sheet.

   BOARD GLUE, not a master — the `DetailHeader` rule: masters stacked with the
   sheet's own gutter and no new drawing between them. `LicenseTerms` draws the
   terms here exactly as the read side has always drawn them.

   IT CARRIES NO `SheetTitle`. The inset heads itself — its caption is the words
   the reader tapped, and the public-domain word rides that same line — so a
   title above it would say License terms twice, a few pixels apart, in two
   sizes. The sheet's name lives on the `aria-label`, which is where a screen
   reader asks for it.

   `stacked` is for the copy that comes up over the comments thread: a sheet over
   a sheet takes the layer above, so its wash dims the thread and its surface
   takes the next rung. Over the post detail there is nothing to stack on.

   `node` names the sheet where a registered board places it (the feed's,
   FC-G10; the detail's and the thread's, round 11): the surface takes it,
   the terms block inside takes `terms`, and the block names its axis rows. */
function LicenseSheet({ license, stacked = false, node }) {
  return (
    <BottomSheet open stacked={stacked} ariaLabel="License terms" maxHeight="88%" node={node}>
      <div style={{ padding: "0 24px" }}>
        <LicenseTerms license={license} node={node && "terms"} />
      </div>
    </BottomSheet>
  );
}

/* THE REPORT CONFIRM over a post (ruling 75) — `ReportConfirm` draws it over
   the detail and `FeedReportConfirm` over the feed (FC-G10), one sheet on
   two hosts, so the two cannot disagree. Board glue, not a master: the
   sheet, its title and the `Cancel`/`Report` pair, each
   named under the placer's `reportSheet`.

   A FAILED REPORT KEEPS THE SHEET UP (round 51 act 2, jakob 2026-11-17, B6:
   the rule's dialog shape, never the snackbar). `answer` draws it: the line
   stands in the sheet above the pair, in the failure voice — `failed`, no
   answer, `That didn't send. Try again.`; `refused`, an answered refusal
   (the thing gone), `That didn't go through. Try again.` — and `Report`
   itself reads `Retry`. `Cancel` keeps its place. `limited`, the day's
   reports spent (jakob 2026-12-03, question 37), reads `Limit reached for
   now. Try again in a little while.` (jakob 2026-12-15) in the same place, and `Report` keeps its
   word: asking again at once meets the same answer, so no `Retry`. The
   failed copies are drawn unnamed beside the named sheet, so no path moves. */
const REPORT_FAULT_LINES = { failed: "That didn't send. Try again.", refused: "That didn't go through. Try again.", limited: "Limit reached for now. Try again in a little while." };
function ReportPostSheet({ answer } = {}) {
  const line = REPORT_FAULT_LINES[answer];
  const n = (segment) => (line ? undefined : segment);
  return (
    <BottomSheet open ariaLabel="Report this post" node={n("reportSheet")}>
      <SheetTitle node={n("title")}>Report this post?</SheetTitle>
      {line && (
        <div style={{ padding: "var(--space-2) var(--space-6) 0" }}>
          <TransportError message={line} />
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--space-2)", padding: "var(--space-2) var(--space-6) 0" }}>
        <Button variant="text" node={n("cancel")}>Cancel</Button>
        <Button node={n("report")}>{line && answer !== "limited" ? "Retry" : "Report"}</Button>
      </div>
    </BottomSheet>
  );
}

/* Another's profile: no license (a profile declares none) and no citing — the
   word for referencing a person is mentioning (readme §13, the menus round). A
   person is saveable like anything else, and hiding one is the read-side
   comfort this menu is the natural home of (the private-viewer-state round).
   Hide stands last among the acts, before the report row at the sheet's tail
   (ruling 75): it is the rarest act and the one that takes something away. */
const PROFILE_MENU = [
  SAVE_ROW,
  { label: "Mention in a new post", onSelect: () => {}, node: "mention" },
  { label: "Share this profile", onSelect: () => {}, node: "share" },
  { label: HIDE_ACTOR_LABEL("@ada"), onSelect: () => {}, node: "hide" },
  REPORT_ROW,
];

/* A DELETED ACCOUNT'S MENU (jakob 2026-09-12): the three rows that work on a
   nameless actor. Saving keeps a pointer, sharing sends a page, and hiding acts
   on an ACTOR — none of the three needs a name, and the actor is still there,
   still authoring, still ranking into the reader's feed. Mentioning is the one
   row that does: it stages a Reference at a PERSON and spells their handle in
   the composer, and a redacted actor has no handle to spell. The hide row takes
   its own wording from `HIDE_ACTOR_LABEL`, which is where the master already
   answers the same question. */
const PROFILE_DELETED_MENU = [
  SAVE_ROW,
  { label: "Share this profile", onSelect: () => {}, node: "share" },
  { label: HIDE_ACTOR_LABEL(null, true), onSelect: () => {}, node: "hide" },
  REPORT_ROW,
];

/* Your own profile's menu (the private-viewer-state round): the two private
   lists, then share. Saved and History are the only surfaces in the product
   nobody but the reader can see, and the band's ⋮ is where they hang. */
const OWN_PROFILE_MENU = [
  { label: "Saved", onSelect: () => {}, node: "saved" },
  { label: "History", onSelect: () => {}, node: "history" },
  { label: "Share your profile", onSelect: () => {}, node: "share" },
];

/* A device-local recent query — a quiet row, never a record (readme §13), on
   one line: a query too long for it, a 128-character tag among them, ends in
   "…" (round 62; jakob 2026-11-23, no wrapping for tags in lists).
   Named by its placer (design ⇄ impl seam 062/063): `Explore` registers each
   row as `recent`, keyed by its query's words, with its `glyph` and `query`. */
function RecentRow({ text, node, nodeKey }) {
  return (
    <button
      type="button"
      data-node={node}
      data-node-key={node && nodeKey}
      className="cg-state cg-focus"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: "var(--touch-target-min)",
        width: "100%",
        border: 0,
        background: "none",
        padding: "0 24px",
        cursor: "pointer",
        fontFamily: "var(--font-sans)",
        color: "var(--on-surface)",
        textAlign: "left",
      }}
    >
      <span style={{ display: "inline-flex", color: "var(--text-secondary)" }} data-node={node && "glyph"}>
        <Icon name="search" size={18} />
      </span>
      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "var(--text-body-medium)", letterSpacing: "var(--text-body-medium--letter-spacing)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)" }} data-node={node && "query"}>
        {text}
      </span>
    </button>
  );
}

/* The Sky, teased — token colours only: item 16's galaxy, hinted.

   TWO RUNGS OF POINT, AND `secondaryContainer` IS NOT ONE OF THEM. The field
   spends `outline` (far) and `primaryContainer` (near), plus `primary` for the
   most-weighted point — three values that read on both grounds,
   `primaryContainer` being literally the same #ef6c1a in either theme.
   `secondaryContainer` cannot carry a rung here: dark it is #743918, which
   sinks into the ground hard enough to invert the reading (CR 1.38 on the dark
   card against `outline`'s 3.89), so the nearer points came out dimmer than the
   far ones. Size and colour must climb together — a mid-weight point never
   reads fainter than a small one. */
function SkyField({ height = 180 }) {
  return (
    <Raw
      style={{ display: "block", lineHeight: 0 }}
      html={`<svg viewBox="0 0 358 ${height}" width="100%" height="${height}" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
        <line x1="40" y1="${height * 0.55}" x2="140" y2="${height * 0.3}" stroke="var(--border-hairline)" stroke-width="1"/>
        <line x1="140" y1="${height * 0.3}" x2="230" y2="${height * 0.62}" stroke="var(--border-hairline)" stroke-width="1"/>
        <line x1="230" y1="${height * 0.62}" x2="318" y2="${height * 0.38}" stroke="var(--border-hairline)" stroke-width="1"/>
        <line x1="140" y1="${height * 0.3}" x2="196" y2="${height * 0.14}" stroke="var(--border-hairline)" stroke-width="1"/>
        <circle cx="40" cy="${height * 0.55}" r="7" fill="var(--primary-container)"/>
        <circle cx="140" cy="${height * 0.3}" r="12" fill="var(--primary)"/>
        <circle cx="196" cy="${height * 0.14}" r="4" fill="var(--outline)"/>
        <circle cx="230" cy="${height * 0.62}" r="9" fill="var(--primary-container)"/>
        <circle cx="318" cy="${height * 0.38}" r="6" fill="var(--primary-container)"/>
        <circle cx="286" cy="${height * 0.78}" r="3" fill="var(--outline)"/>
        <circle cx="90" cy="${height * 0.82}" r="4" fill="var(--outline)"/>
      </svg>`}
    />
  );
}

/* The seam — where the ranked results end and the newest tail begins. Named by
   its placer (seam 062/063), with its words as `label`.

   THE FEED'S SEEN TAIL WEARS THE SAME SEAM (jakob 2026-10-14, round 11): the
   hairline with its centred quiet label is the one list-splitting line the
   system draws, so the feed's `Already seen` separator is this drawing with
   its own words, never a second construction. `children` carries the words;
   Explore's stay the default.

   ONE SEAM PER SECTION (seam 248). A search answer is sectioned — people,
   then topics, then content — and each section stands its own ranked head
   and then its own rest (api-spec, *Search*, Order), so under Ranked each
   section that has an unscored rest closes its head with its own seam, keyed
   by the section it splits: `people`, `topics`, `content`. */
function Seam({ node, nodeKey, children = "Beyond your reach — newest first" }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 24px" }} data-node={node} data-node-key={nodeKey}>
      <span style={{ flex: 1, height: 1, background: "var(--border-hairline)" }} />
      <span
        style={{
          flex: "none",
          fontSize: "var(--text-label-small)",
          letterSpacing: "var(--text-label-small--letter-spacing)",
          lineHeight: "var(--text-label-small--line-height)",
          fontWeight: "var(--text-label-small--font-weight)",
          color: "var(--text-secondary)",
        }}
        data-node={node && "label"}
      >
        {children}
      </span>
      <span style={{ flex: 1, height: 1, background: "var(--border-hairline)" }} />
    </div>
  );
}

/* The searching view's trigger row: the master FilterTrigger (the FeedFilter
   idiom — deviations only, "Everything" at rest) with the "?" on the far edge.

   The two controls are the `explore` prefix's `filterTrigger` and `help`
   (design ⇄ impl seam 062/063) — the trigger named as the feed's and
   History's is. The row holding them is never named; every board that does
   not register renders the names stripped. */
function SearchTriggerRow({ reading }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4, padding: "0 16px 8px 16px" }}>
      <FilterTrigger reading={reading} ariaLabel="What the search shows" node="filterTrigger" />
      <HelpDot node="help" />
    </div>
  );
}

/* The "?" — the master, defaulted to this canvas's usual label. Everything else
   the master takes passes straight through; a shim that swallows props is a
   second component wearing the master's name. */
function HelpDot({ ariaLabel = "How searching works", ...rest }) {
  return <SystemHelpDot ariaLabel={ariaLabel} {...rest} />;
}

/* The own-profile band cluster (profile round): the gear as the profile's own
   trailing control — chats and the bell arrive built into the band itself.
   Shared by the member and applicant own-profile boards.

   THE GEAR IS ALL THE BAND CARRIES (the band law, jakob 2026-09-11). Settings
   is this tab's own screen-level control, so it is what `trailing` holds, and
   the ⋮ went down to the actions row beside the other things the page does.
   What the dot holds did not change — Saved, History, Share your profile, the
   private state's one door (readme §13, the private-viewer-state round) — only
   where the reader reaches for it. */
function ProfileBand({ unread = false, children, node }) {
  return (
    <CograBand unread={unread} trailing={<BandIcon name="settings" label="Settings" node={node && "gear"} />} node={node}>
      {children}
    </CograBand>
  );
}

/* Your own profile's ⋮, in the one place it now stands: closing the actions
   row, after Edit profile and Invites. Written once, so the three boards that
   draw your own header cannot disagree about what the dot holds. */
const ownProfileMenu = () => <OverflowMenu placement="row" ariaLabel="More on your profile" items={OWN_PROFILE_MENU} node="menu" />;

/* Another person's ⋮, likewise: closing their actions row after Message. */
const otherProfileMenu = () => <OverflowMenu placement="row" ariaLabel="More about @ada" items={PROFILE_MENU} node="menu" />;

/* A deleted account's ⋮, closing a row that has no Message to stand after. Its
   name says `this account` for `StanceControl`'s reason on the same row: the
   handle went with the rest of the identity, and naming it back in the one
   string a screen reader reads aloud would undo the redaction. */
const deletedProfileMenu = () => (
  <OverflowMenu placement="row" ariaLabel="More about this account" items={PROFILE_DELETED_MENU} node="menu" />
);

/* The chronicle's tab row (profile round, 2026-09-01): the `TabBar` master
   holding the chronicle's own three glyphs. What lives here is the tab data —
   the row itself is the one every list-choosing surface draws, and the icon
   cells take their accessible names from these labels, which is the only way
   an icon-only control gets one.

   The chronicle's cards are `ContentRow`'s `chronicle` variant, written where
   they are read: each act its own card on the surface-card ground, a leading
   disc carrying the act's kind (a glyph, or the stance record's own face),
   the verb and its snippet, the time on the trailing edge, Still settling
   where a post or a comment pends. A card with somewhere to go is a button; a record with
   no destination is the same card, `inert`. */
const CHRONICLE_TABS = [
  { id: "posts", icon: "dynamic_feed", label: "Posts" },
  { id: "comments", icon: "chat_bubble", label: "Comments" },
  { id: "everything", icon: "history", label: "Everything" },
];
/* The tab strip's own name, assigned beside the tabs it names — a decided copy
   string is an atom (readme, Masters and atoms), and five boards spelling it
   out is five chances for one of them to say something else. */
const CHRONICLE_TABS_LABEL = "What the chronicle shows";

/* The chronicle column: cards on 8px of surface, the wallet history's seam. */
function ChronicleList({ children, node }) {
  return (
    <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", gap: 8, padding: "8px 16px 0" }} data-node={node}>
      {children}
    </div>
  );
}

/* A REMOVED ENTRY ON THE EVERYTHING TAB (round 58; jakob 2026-11-18, C1 "as
   rec"): an act whose post or comment was removed keeps its card, its verb,
   its disc and its age, and its second line reads the mark's own line,
   `Removed by its author`, where the words were, in the row's quiet second
   line; the card still opens the removed thing's detail, its mark there.
   `removed` draws the act one way: `false` live, `true` removed, or a chip —
   `{ chip, live, removed }`, the chip's name and the two values the board's
   VALS hand it — both copies behind the chip, the act keyed by its position
   in each, as `ProfilePosts`' card is by its id.

   A STILL-SETTLING POST OR COMMENT ON THE EVERYTHING TAB (round 61; jakob
   2026-11-19, B2 (a): "the profile should not lag behind just because sth is
   still settling"; narrowed 2026-11-23, point 6 (a): the tab shows a person's
   still-settling posts and comments, every other act once landed), on every
   profile: the act stands among the landed ones in its place by newness, its
   age `now`, and `ContentRow`'s own `pending` marker reads `Still settling`
   under the age, as `ProfilePosts`' `settling` draws the post. The drawn act
   is a published post. The chip object's `settling`
   pair draws that copy beside the live one; `removed` may be absent, so an
   act carries only the copies its board draws. */
const CHRONICLE_CHIP = { chronicle: { editor: "enum", options: ["some", "removed", "settling"], default: "some" } };
const CHRONICLE_VALS = `chronicleLive: this.props.chronicle === "removed" ? "none" : "contents", chronicleRemoved: this.props.chronicle === "removed" ? "contents" : "none", chronicleSteady: this.props.chronicle === "some" ? "contents" : "none", chronicleUnsettled: this.props.chronicle === "settling" ? "none" : "contents", chronicleSettling: this.props.chronicle === "settling" ? "contents" : "none"`;
const CHRONICLE_REMOVED = { chip: "chronicle", live: ["some", "{{chronicleLive}}"], removed: ["removed", "{{chronicleRemoved}}"] };
/* The own chronicle's newest act carries both: removed (round 58) and
   settling (round 61). Another's newest act carries the settling copy alone,
   its 5d act the removed one — a pending act stands at the head, newest
   first. */
const CHRONICLE_OWN_FIRST = { chip: "chronicle", live: ["some", "{{chronicleSteady}}"], removed: ["removed", "{{chronicleRemoved}}"], settling: ["settling", "{{chronicleSettling}}"] };
const CHRONICLE_SETTLING = { chip: "chronicle", live: ["some", "{{chronicleUnsettled}}"], settling: ["settling", "{{chronicleSettling}}"] };
function ChronicleAct({ removed = false, second, ...row }) {
  if (removed === true) return <ContentRow {...row} second="Removed by its author" />;
  if (!removed) return <ContentRow {...row} second={second} />;
  return (
    <>
      <div style={{ display: removed.live[1] }} data-node-chip={removed.chip} data-node-key={removed.live[0]}>
        <ContentRow {...row} second={second} />
      </div>
      {removed.removed && (
        <div style={{ display: removed.removed[1] }} data-node-chip={removed.chip} data-node-key={removed.removed[0]}>
          <ContentRow {...row} second="Removed by its author" />
        </div>
      )}
      {removed.settling && (
        <div style={{ display: removed.settling[1] }} data-node-chip={removed.chip} data-node-key={removed.settling[0]}>
          <ContentRow {...row} second={second} trailing="now" pending />
        </div>
      )}
    </>
  );
}

/* The post-detail column: the read surface a card opens into. */
/* THE EDITED-WHILE-YOU-READ LINE (jakob 2026-10-09, seam 120; drawn
   2026-10-12, the slice-3 round). A detail HOLDS the post as it was opened —
   nothing changes under a reader mid-sentence — and when a fresh read finds
   the post changed, this one line says so between the header and the post.
   The tap swaps the newest version in place and the line goes. A change to
   the post's tags or citations raises the same line in the same words: on the
   graph those are acts of their own, not edits of the post, but a reader
   reading it is owed the newer state either way, and one rule needs no
   taxonomy. A redaction is never held behind it — it patches through at once.

   IT IS IN THE PAGE'S FLOW, never pinned: it scrolls away with the header's
   content beneath it, full width, its 48dp target the row itself. One line of
   `label-medium` in `primary`, because it is an offer and a fact at once —
   the words say what happened, the colour says it can be acted on. Announced
   politely: it is news, not a fault. */
function EditedSinceLine({ node, display }) {
  return (
    <div role="status" aria-live="polite" style={{ display }}>
      <button
        type="button"
        className="cg-state cg-focus"
        style={{
          display: "flex",
          alignItems: "center",
          width: "100%",
          minHeight: "var(--touch-target-min)",
          border: 0,
          background: "none",
          padding: "0 16px",
          cursor: "pointer",
          fontFamily: "var(--font-sans)",
          fontSize: "var(--text-label-medium)",
          lineHeight: "var(--text-label-medium--line-height)",
          letterSpacing: "var(--text-label-medium--letter-spacing)",
          fontWeight: "var(--text-label-medium--font-weight)",
          color: "var(--primary)",
          textAlign: "left",
          boxSizing: "border-box",
        }}
        data-node={node}
      >
        Edited since you opened it
      </button>
    </div>
  );
}

function DetailColumn({ children }) {
  return (
    <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", gap: 12, padding: "0 0 8px 0" }}>
      {children}
    </div>
  );
}

/* ── The thread, and the post it hangs under (readme §13, the menus round) ──
   Both were ReplyEntry's alone until the comment's overflow menu needed the
   same thread with a second sheet over it. A body on a second screen stops
   being screen-local — so the sheet and the detail beneath it moved here whole,
   and the two boards differ only by what is stacked on top.

   The detail's element names are the `postDetail` prefix's, as `PostDetail`
   names them (design ⇄ impl seam 086): `CommentMenu` and `CommentMenuOwn`
   register them, and every other board this detail stands on renders them
   stripped. The thread's sheet stays unnamed until a board registers it. */

function ThreadDetail({ menuItems = READER_POST_MENU }) {
  return (
    <>
      <DetailHeader items={menuItems} node="header" />
      <DetailColumn>
        <PostCard {...ADA_POST} variant="detail" node="card" />
      </DetailColumn>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}

/* Your own profile, whole — shared the moment the band's ⋮ opened a sheet over
   it (readme §13, the private-viewer-state round). The page is now drawn on
   three boards, and one drawing is what keeps the three from disagreeing about
   what your own profile holds.

   `tail` is the chronicle's last slot: the row a page-failure puts where the
   next page would have been. Given none, the list simply ends.

   The element names are the `profile` prefix's (design ⇄ impl seam 059/061):
   `Profile` and `ProfileOwnMenu` register them, and every other board this
   page stands on renders them stripped. The chronicle's acts are keyed by their
   position, newest first — two acts can read alike, and an act shows nothing
   else that is its own.

   `headLine` is the line under the head: where a profile or picture change
   closed on while it signs shows its wait and its failure (round 41, S3;
   `SigningAfterClose`'s edit form, the head standing as it was until the
   change is taken). Given none, nothing stands there. */
/* A PROFILE LANDS ON ITS POSTS TAB (jakob 2026-11-13, the android hand test:
   "i'd rather have it land on posts as the default (learned behavior from
   other socials)"), every profile, your own and another's. `ProfileTabs`
   draws the tab row and what stands under it: `posts` (the landing),
   `everything` (the chronicle, reached by its tab), or `chip` — both, the
   board's `tab` chip choosing (`TAB_CHIP` / `TAB_VALS`): the row drawn once
   per value, keyed by it, and the two lists behind holes, so each keeps its
   own names and keys. */
const TAB_CHIP = { tab: { editor: "enum", options: ["posts", "everything"], default: "posts" } };
const TAB_VALS = `tabPostsShown: this.props.tab === "everything" ? "none" : "flex", tabEverythingShown: this.props.tab === "everything" ? "flex" : "none"`;
function ProfileTabs({ tab = "posts", posts, chronicle }) {
  const postsList = (
    <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", gap: 8, padding: "8px 0 0 0" }} data-node="posts">
      {posts}
    </div>
  );
  if (tab === "posts") {
    return (
      <>
        <TabBar ariaLabel={CHRONICLE_TABS_LABEL} value="posts" tabs={CHRONICLE_TABS} node="tabRow" />
        {postsList}
      </>
    );
  }
  if (tab === "everything") {
    return (
      <>
        <TabBar ariaLabel={CHRONICLE_TABS_LABEL} value="everything" tabs={CHRONICLE_TABS} node="tabRow" />
        {chronicle}
      </>
    );
  }
  return (
    <>
      <div style={{ display: "{{tabPostsShown}}", flexDirection: "column" }} data-node-chip="tab" data-node-key="posts">
        <TabBar ariaLabel={CHRONICLE_TABS_LABEL} value="posts" tabs={CHRONICLE_TABS} node="tabRow" />
      </div>
      <div style={{ display: "{{tabEverythingShown}}", flexDirection: "column" }} data-node-chip="tab" data-node-key="everything">
        <TabBar ariaLabel={CHRONICLE_TABS_LABEL} value="everything" tabs={CHRONICLE_TABS} node="tabRow" />
      </div>
      <div style={{ display: "{{tabPostsShown}}", flex: 1, minHeight: 0, flexDirection: "column" }}>{postsList}</div>
      <div style={{ display: "{{tabEverythingShown}}", flex: 1, minHeight: 0, flexDirection: "column" }}>{chronicle}</div>
    </>
  );
}
/* AN ACT WHOSE TARGET WAS REMOVED (round 61; the pointer rule blessed
   2026-11-19, round 58's chronicle rule): an opinion, a tag or a citation on
   a post keeps its verb, its aside and its disc, and its second line reads
   `Removed by its author` where the post's title would stand — never the
   title. A deleted account's post reads the same: kept, its title, as any
   post's; swept, the mark. `Profile`'s `act` chip draws the three on the
   third act — `opinion` the act as drawn, on @mira — each copy the act keyed
   by its position. The opinion's act stays inert; a tag's or a citation's
   act opens the tagged or cited post, its mark there once removed (round 62;
   jakob 2026-11-23, B2 (a)), as `Published a post` opens its post — a card
   with somewhere to go is a button. */
const ACT_CHIP = { act: { editor: "enum", options: ["opinion", "opinion-removed", "tag-removed", "citation-removed"], default: "opinion" } };
const ACT_VALS = `actOpinion: this.props.act === "opinion" ? "contents" : "none", actOpinionRemoved: this.props.act === "opinion-removed" ? "contents" : "none", actTagRemoved: this.props.act === "tag-removed" ? "contents" : "none", actCitationRemoved: this.props.act === "citation-removed" ? "contents" : "none"`;
function ChronicleTargetActs() {
  const act = { variant: "chronicle", chevron: false, trailing: "5d", inert: true, node: "act", nodeKey: "3" };
  return (
    <>
      <div style={{ display: "{{actOpinion}}" }} data-node-chip="act" data-node-key="opinion">
        <ContentRow {...act} face={{ pDirected: 0.4, pInterest: 0.5 }} title="Gave an opinion" titleAside="on @mira" />
      </div>
      <div style={{ display: "{{actOpinionRemoved}}" }} data-node-chip="act" data-node-key="opinion-removed">
        <ContentRow {...act} face={{ pDirected: 0.4, pInterest: 0.5 }} title="Gave an opinion" titleAside="on a post" second="Removed by its author" />
      </div>
      <div style={{ display: "{{actTagRemoved}}" }} data-node-chip="act" data-node-key="tag-removed">
        <ContentRow {...act} inert={false} onOpen={() => {}} letter="#" title="Tagged a post" titleAside="#saltmaps" second="Removed by its author" />
      </div>
      <div style={{ display: "{{actCitationRemoved}}" }} data-node-chip="act" data-node-key="citation-removed">
        <ContentRow {...act} inert={false} onOpen={() => {}} glyph="dynamic_feed" title="Cited a post" second="Removed by its author" />
      </div>
    </>
  );
}
/* THE EVERYTHING TAB'S FIRST PAGE (jakob 2026-11-30, 10: `this activity`,
   the tab staying `Everything`; it reads like its sibling tabs). The `load`
   chip on `Profile` and `ProfileOther`, `ProfileTabFirstPage`'s twin in the
   chronicle's own column: `loading` nothing for the first 200ms, then
   `Loading…` in the list's place; `failed` the first-page family's quiet
   row, `Can't reach the server — this activity can't load right now.` with
   `Retry` ending the line, never `--error`. A `load` other than `loaded`
   shows the Everything tab (`TAB_LOAD_VALS`). Named as the posts tab names
   its own, under the chronicle: `loading`, `moreFault` and its `retry`.
   `refresh-failed` (round 83, part g; jakob 2026-12-04, question 10) is a
   pull that did not come with acts on screen: the feed's refresh shape
   with copy-voice's noun, `Can't reach the server — this profile can't
   load right now.` with `Retry`, above the first row, the acts on screen
   staying; one rule for the reader's own profile and another's, both
   pulled the same way (`Profile.md`, `ProfileOther.md`). Named
   `refreshFault` and its `retry`, the feed's names, under the chronicle.
   `load` false draws the acts bare, as every other board has them. */
const CHRONICLE_LOAD_CHIP = { load: { editor: "enum", options: ["loaded", "loading", "failed", "refresh-failed"], default: "loaded" } };
const CHRONICLE_LOAD_VALS = `chronicleRowsShown: this.props.load === "loaded" || this.props.load === "refresh-failed" ? "contents" : "none", chronicleRefreshFailedShown: this.props.load === "refresh-failed" ? "flex" : "none", chronicleLoadingShown: this.props.load === "loading" ? "block" : "none", chronicleFailedShown: this.props.load === "failed" ? "block" : "none"`;
const TAB_LOAD_VALS = `tabPostsShown: this.props.tab === "everything" || this.props.load !== "loaded" ? "none" : "flex", tabEverythingShown: this.props.tab === "everything" || this.props.load !== "loaded" ? "flex" : "none"`;
function ChronicleRows({ load = false, children }) {
  if (!load) return children;
  return (
    <>
      <div style={{ display: "{{chronicleRefreshFailedShown}}", alignItems: "center", gap: 12 }} data-node="refreshFault">
        <TransportError message="Can't reach the server — this profile can't load right now." />
        <Button variant="outline" size="sm" node="retry">
          Retry
        </Button>
      </div>
      <div style={{ display: "{{chronicleRowsShown}}" }}>{children}</div>
      <div style={{ display: "{{chronicleLoadingShown}}" }}>
        <div data-node="loading">
          <LoadingState />
        </div>
      </div>
      <div style={{ display: "{{chronicleFailedShown}}" }}>
        <p style={{ ...PROFILE_TAB_FAULT, padding: "0 0 16px" }} data-node="moreFault">
          Can&apos;t reach the server — this activity can&apos;t load right now. <InlineAction size="sm" node="retry">Retry</InlineAction>
        </p>
      </div>
    </>
  );
}
/* YOUR OWN PROFILE IS ALWAYS THE PROFILE TAB'S ROOT (jakob 2026-12-04,
   question 6: "whenever we click our own profile we should actually arive
   on our profile and light up the profile bottom nav item"): reached from
   the stream, a card, a thread or a mention, it opens as the tab's root,
   the band with its gear, chats and bell, the handle under the name,
   Profile lit; never a drill-in in another tab's stack (`Profile.md`). */
function ProfileOwnBody({ tail = null, headLine = null, tab = "posts", chronicle = false, act = false, load = false }) {
  return (
    <>
      <ProfileBand node="band" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "0 16px" }}>
          <ProfileHeader
            node="identity"
            handle="sol"
            displayName="Sol Ferreira"
            bio="Field notes from the flats. Salt, paper, and whatever the wind allows."
            website="solferreira.art"
            posts={5}
            stancesOn={5}
            stancesTaken={5}
            own
            /* AN APPLICATION IS WAITING (the invites round). @rafa's proofs
               are both in and nobody but Sol can act on it, so the row that
               opens the queue wears the bell's dot. It is the one way the
               queue's owner learns without going looking — and the count, which
               would turn a fact into an errand, waits in the list itself. */
            invitesWaiting
            onEdit={() => {}}
            onInvites={() => {}}
            onAvatarChange={() => {}}
            onCounts={() => {}}
            menu={ownProfileMenu()}
          />
        </div>
        {headLine}
        <ProfileTabs
          tab={tab}
          posts={<PostCard {...SOL_POST} menuItems={OWN_POST_MENU.filter((row) => row !== LICENSE_ROW)} bundle={mkBundle(0.1, 1)} node="card" />}
          chronicle={
            <ChronicleList node="chronicle">
              <ChronicleRows load={load}>
                <ChronicleAct removed={chronicle} variant="chronicle" chevron={false} glyph="dynamic_feed" title="Published a post" trailing="3d" second="Salt maps of the coast road" onOpen={() => {}} node="act" nodeKey="1" />
                <ContentRow variant="chronicle" chevron={false} glyph="chat_bubble" title="Commented" trailing="4d" second="The third headland light is real. I have a print from 2019 that almost catches it." onOpen={() => {}} node="act" nodeKey="2" />
                {act ? <ChronicleTargetActs /> : <ContentRow variant="chronicle" chevron={false} face={{ pDirected: 0.4, pInterest: 0.5 }} title="Gave an opinion" titleAside="on @mira" trailing="5d" inert node="act" nodeKey="3" />}
                <ContentRow variant="chronicle" chevron={false} glyph="dynamic_feed" title="Published a post" trailing="7d" second="Three weekends of walking the same stretch at low tide." onOpen={() => {}} node="act" nodeKey="4" />
                <ContentRow variant="chronicle" chevron={false} glyph="person" title="Updated your profile" trailing="14d" inert node="act" nodeKey="5" />
                {tail}
              </ChronicleRows>
            </ChronicleList>
          }
        />
      </div>
      <BottomNav active="profile" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}

/* Someone else's profile, whole — shared the moment its own overflow menu
   needed the same page with a sheet over it (readme §13, the menus round).

   THE HEADER BAR CARRIES ONLY THE WAY BACK (the band law, jakob 2026-09-11).
   The ⋮ came down into the actions row, where Message gave up the half of the
   row it did not need; a detail surface's top bar is where a reader looks for
   the way out, and this page's rare acts belong beside its common ones.

   THE WAY BACK NAMES WHERE IT GOES — the profile's origin-noun table (readme
   §13, the navigation-and-sheets round). The board draws `Back to feed`, the
   cold entry's label and the feed's alike.

   Named as `ProfileOwnBody` names its page, under the same `profile` prefix:
   `ProfileOther` and `ProfileMenu` register it. */
function ProfileOtherBody({ bundle, backLabel = "Back to feed", displayName = "Ada Okonkwo", nameSize, nameLineHeight, tab = "posts", chronicle = false, aside = false, vantageHoles, load = false } = {}) {
  return (
    <>
      <PageHeader title="@ada" backHref="#" backLabel={backLabel} node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "0 16px" }}>
          <ProfileHeader
            node="identity"
            handle="ada"
            displayName={displayName}
            nameSize={nameSize}
            nameLineHeight={nameLineHeight}
            avatarSrc="comment-camera.jpg"
            bio="A dozen tries at the third headland light and counting."
            posts={12}
            stancesOn={6}
            stancesTaken={6}
            bundle={bundle}
            vantage={vantageHoles ? GUEST_VANTAGE : undefined}
            vantageHoles={vantageHoles && { ...vantageHoles, label: "{{readerPersonName}}" }}
            onCounts={() => {}}
            onCommit={() => {}}
            onMessage={() => {}}
            menu={otherProfileMenu()}
            showHandle={false}
          />
        </div>
        <ProfileTabs
          tab={tab}
          posts={<PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} stanceVantageHoles={vantageHoles && { label: "{{readerPostName}}" }} node="card" />}
          chronicle={
            <ChronicleList node="chronicle"><ChronicleRows load={load}>
              <ChronicleAct removed={chronicle ? CHRONICLE_SETTLING : false} variant="chronicle" chevron={false} glyph="dynamic_feed" title="Published a post" trailing="2h" second="The long way home" onOpen={() => {}} node="act" nodeKey="1" />
              <ContentRow variant="chronicle" chevron={false} glyph="chat_bubble" title="Commented" trailing="1d" second="The glovebox camera earns its keep. This is the print from 2019." onOpen={() => {}} node="act" nodeKey="2" />
              {aside ? (
                <>
                  <div style={{ display: "{{asideHandle}}" }} data-node-chip="aside" data-node-key="handle">
                    <ContentRow variant="chronicle" chevron={false} face={{ pDirected: 0.6, pInterest: 0.3 }} title="Gave an opinion" titleAside="on @tobias" trailing="2d" inert node="act" nodeKey="3" />
                  </div>
                  {/* An opinion on an account since deleted (round 59, the
                      proposal): the aside names it as the pointers do,
                      `a deleted account`, the handle never printed. */}
                  <div style={{ display: "{{asideDeleted}}" }} data-node-chip="aside" data-node-key="deleted">
                    <ContentRow variant="chronicle" chevron={false} face={{ pDirected: 0.6, pInterest: 0.3 }} title="Gave an opinion" titleAside="on a deleted account" trailing="2d" inert node="act" nodeKey="3" />
                  </div>
                  {/* The two verbs that take the person bare (round 62; jakob
                      2026-11-23, B3 (a)): the fragment alone, no `on`. The
                      mention's disc is the person's picture, so the reserved
                      disc stands in it (`ContentRow`'s `discRedacted`); the
                      vouch's is the record's face, as the opinion's. */}
                  <div style={{ display: "{{asideMentioned}}" }} data-node-chip="aside" data-node-key="mentioned-deleted">
                    <ContentRow variant="chronicle" chevron={false} discRedacted title="Mentioned" titleAside="a deleted account" trailing="2d" inert node="act" nodeKey="3" />
                  </div>
                  <div style={{ display: "{{asideVouched}}" }} data-node-chip="aside" data-node-key="vouched-deleted">
                    <ContentRow variant="chronicle" chevron={false} face={{ pDirected: 0.6, pInterest: 0.3 }} title="Vouched for" titleAside="a deleted account" trailing="2d" inert node="act" nodeKey="3" />
                  </div>
                </>
              ) : (
                <ContentRow variant="chronicle" chevron={false} face={{ pDirected: 0.6, pInterest: 0.3 }} title="Gave an opinion" titleAside="on @tobias" trailing="2d" inert node="act" nodeKey="3" />
              )}
              <ChronicleAct removed={chronicle} variant="chronicle" chevron={false} glyph="dynamic_feed" title="Published a post" trailing="5d" second="Fog over the north pier" onOpen={() => {}} node="act" nodeKey="4" />
              <ContentRow variant="chronicle" chevron={false} glyph="person" title="Updated their profile" trailing="7d" inert node="act" nodeKey="5" />
            </ChronicleRows></ChronicleList>
          }
        />
      </div>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}

/* A deleted account's profile, whole — shared for the same reason
   `ProfileOtherBody` is: its own ⋮ needs this page with a sheet over it, and a
   husk drawn twice would drift. The page's reasoning lives on `ProfileDeleted`;
   what matters here is that the sheet board gets the identical husk, so the two
   boards differ by the sheet alone. Named as `ProfileOtherBody` names its
   page; the mark in the bio's place is `removalMark`. */
/* IT LANDS ON POSTS TOO (jakob 2026-11-17: "if they chose to remove contents
   aswell then there is just removal marks there, if they chose to keep
   contents on the page then the posts still exist"). The `tab` chip draws the
   landing and the chronicle; the `contents` chip draws both tabs' two
   readings: `kept`, the posts as any card under the redacted actor's chip
   (`Deleted account`, the reserved disc) and the chronicle's acts with their
   words; `removed`, each post its removal mark — `Removed by its author`,
   swept content's mark (copy-voice) — and each post's and comment's act that
   mark's line where its words were (round 58). */
const DELETED_POST = {
  id: "d71c3a8e-5b29-4f60-9a14-2e8b7c05d913",
  author: { handle: "marlow", redacted: true },
  content: "Three mornings on the wall, watching the tide come in over the flats.",
  timestamp: "9d",
  score: "3.20",
  comments: 2,
  license: { attribution: 0, provenance: 0 },
  menuItems: [SAVE_ROW, CITE_ROW, { label: HIDE_ACTOR_LABEL(null, true), onSelect: () => {}, node: "hide" }, CITED_BY_ROW, OPINIONS_ROW, REPORT_ROW],
};
const CONTENTS_CHIP = { contents: { editor: "enum", options: ["kept", "removed"], default: "kept" } };
const CONTENTS_VALS = `contentsKept: this.props.contents === "removed" ? "none" : "contents", contentsRemoved: this.props.contents === "removed" ? "contents" : "none"`;
/* WHO DELETED THE ACCOUNT (the launch round; jakob 2026-12-21, point 7):
   `person`, the person whose account it was, the account's own mark; `cogra`,
   an account CoGra deleted under the platform's rules, the platform's line in
   the same place, `Deleted under the platform's rules` (jakob 2026-12-21,
   K1); `unknown`, the short window while a deletion runs, before the server
   says who deleted the account: the mark's two body sentences alone, no first
   line and no moment (jakob 2026-12-23, answers 139, 3). Drawn on
   `ProfileDeleted`. */
const DELETED_BY_CHIP = { deletedBy: { editor: "enum", options: ["person", "cogra", "unknown"], default: "person" } };
const DELETED_BY_VALS = `deletedByPerson: this.props.deletedBy === "cogra" || this.props.deletedBy === "unknown" ? "none" : "contents", deletedByCogra: this.props.deletedBy === "cogra" ? "contents" : "none", deletedByUnknown: this.props.deletedBy === "unknown" ? "contents" : "none"`;
/* The post menu a deleted account's card raises on its page (round 57,
   backlog 275): the card's rows with the license the card appends, before
   Report — the reader's post menu whole, Hide reading `Hide this account`. */
const DELETED_POST_MENU = [...DELETED_POST.menuItems.filter((row) => row !== REPORT_ROW), LICENSE_ROW, REPORT_ROW];
/* `contents` fixes the `contents` chip's state for a board drawing one state
   alone (`ProfileDeletedPostMenu`, `ProfileDeletedRemovedMenu`); left as
   `chip`, both copies stand behind the chip. */
/* `vantageHoles` is `ProfileOtherBody's`: the `reader` chip's guest names the
   borrowed view on the wide anchor and in each face's spoken name. */
function ProfileDeletedBody({ tab = "everything", contents = "chip", deletedByChip = false, vantageHoles } = {}) {
  /* The chronicle follows the `contents` chip too (round 58): swept, each
     post's and comment's act reads the mark's line where its words were, the
     opinion's act as it stands. */
  const swept = contents === "removed" ? true : contents === "kept" ? false : { chip: "contents", live: ["kept", "{{contentsKept}}"], removed: ["removed", "{{contentsRemoved}}"] };
  const posts = contents === "kept" ? (
    <PostCard {...DELETED_POST} node="card" />
  ) : contents === "removed" ? (
    <PostCard id={DELETED_POST.id} author={DELETED_POST.author} timestamp="9d" redacted={{ reason: "author", when: "3d" }} score="3.20" comments={2} menuItems={DELETED_POST.menuItems} node="card" />
  ) : (
    <>
      <div style={{ display: "{{contentsKept}}" }} data-node-chip="contents" data-node-key="kept">
        <PostCard {...DELETED_POST} stanceVantageHoles={vantageHoles && { label: "{{readerPostName}}" }} node="card" />
      </div>
      <div style={{ display: "{{contentsRemoved}}" }} data-node-chip="contents" data-node-key="removed">
        <PostCard id={DELETED_POST.id} author={DELETED_POST.author} timestamp="9d" redacted={{ reason: "author", when: "3d" }} score="3.20" comments={2} menuItems={DELETED_POST.menuItems} stanceVantageHoles={vantageHoles && { label: "{{readerPostName}}" }} node="card" />
      </div>
    </>
  );
  return (
    <>
      <PageHeader backHref="#" backLabel="Back to feed" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "0 16px" }}>
          <ProfileHeader
            node="identity"
            handle="marlow"
            redacted
            bio={
              deletedByChip ? (
                <>
                  <div style={{ display: "{{deletedByPerson}}" }}>
                    <RedactedContent reason="account" when="3d" node="removalMark" />
                  </div>
                  <div style={{ display: "{{deletedByCogra}}" }} data-node-chip="deletedBy" data-node-key="cogra">
                    <RedactedContent reason="accountEnded" when="3d" node="removalMark" />
                  </div>
                  <div style={{ display: "{{deletedByUnknown}}" }} data-node-chip="deletedBy" data-node-key="unknown">
                    <RedactedContent reason="accountUnknown" node="removalMark" />
                  </div>
                </>
              ) : (
                <RedactedContent reason="account" when="3d" node="removalMark" />
              )
            }
            posts={7}
            stancesOn={6}
            stancesTaken={6}
            onCounts={() => {}}
            onCommit={() => {}}
            menu={deletedProfileMenu()}
            vantage={vantageHoles ? GUEST_VANTAGE : undefined}
            vantageHoles={vantageHoles && { ...vantageHoles, label: "{{readerPersonName}}" }}
            showHandle={false}
          />
        </div>
        <ProfileTabs
          tab={tab}
          posts={posts}
          chronicle={
            <ChronicleList node="chronicle">
              <ChronicleAct removed={swept} variant="chronicle" chevron={false} glyph="dynamic_feed" title="Published a post" trailing="9d" second="Three mornings on the wall, watching the tide come in over the flats." onOpen={() => {}} node="act" nodeKey="1" />
              <ChronicleAct removed={swept} variant="chronicle" chevron={false} glyph="chat_bubble" title="Commented" trailing="12d" second="The tunnel is faster; the coast road is the reason to drive at all." onOpen={() => {}} node="act" nodeKey="2" />
              <ContentRow variant="chronicle" chevron={false} face={{ pDirected: 0.5, pInterest: 0.3 }} title="Gave an opinion" titleAside="on @sol" trailing="14d" inert node="act" nodeKey="3" />
              <ChronicleAct removed={swept} variant="chronicle" chevron={false} glyph="dynamic_feed" title="Published a post" trailing="21d" second="Low sun on the salt crust, and nobody else out there." onOpen={() => {}} node="act" nodeKey="4" />
            </ChronicleList>
          }
        />
      </div>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}

/* THE REPLY WIZARD'S FIRST STAGE, whole (legacy conversion, lane C): the thing
   being answered, the words being written, the way to add pictures to them, and
   the foot. It lives here for the KeyPledge reason — `DiscardConfirm` draws
   this same composer under its dialog, and a body on a second board stops being
   board-local. Drawn once, the two boards cannot disagree about what the
   composer's "+ Add" offers, which is exactly what the hand copies had done. */
/* WHAT A REPLY ANSWERS, AS ITS SURFACES NAME IT (the reply pack, jakob
   2026-09-30). A reply answers a post or a comment, and the substrate is the
   same either way — the reply reviews what it answers, and its stance is
   toward that — so the composer and the seal are one surface each, and only
   the lines that NAME the target differ. Every other word on them is
   target-neutral.

   A post is named by its title and its author's handle. A comment has no
   title, so it is named by its author's handle alone, and its words are the
   quote's taste. The composer pre-fills nothing — a typed @handle is text,
   never a record, and the thread shows what a reply answers by where it
   stands. */
const REPLY_TARGETS = {
  post: {
    quoted: {
      title: "The long way home — @ada",
      snippet: "The light does something at the third headland that I have never managed…",
      name: "Ada Okonkwo",
      src: "comment-camera.jpg",
    },
    note: 'Reply to "The long way home"',
    act: "Reply to @ada's post",
  },
  comment: {
    quoted: { title: "@tobias", snippet: TOBIAS_COMMENT, name: "Tobias Lindqvist" },
    note: "Reply to @tobias",
    act: "Reply to @tobias's comment",
  },
};

/* THE REPLY'S WORDS ARE A FIELD (jakob, 2026-10-01): `WordsBody`'s box at a
   minimum of three lines — `CommentEdit`'s own minimum for the same words —
   capped at a comment's 2,000 characters. Every reply composer board draws it
   from these two numbers, so the composer cannot disagree with itself. */
const REPLY_WORDS_ROWS = 3;
const REPLY_WORDS_CAP = 2000;

function ReplyDraft({ target = "post" } = {}) {
  return (
    <>
      <WizardHeader title="Reply" leaveLabel="Leave — the reply is discarded" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16, padding: "8px 24px 24px", overflow: "hidden" }}>
        <QuotedRow {...REPLY_TARGETS[target].quoted} />

        <WordsBody rows={REPLY_WORDS_ROWS} cap={REPLY_WORDS_CAP} paragraphs={["The third headland light is real. I have a print from 2019 that almost catches it. Almost."]} />

        <InlineAction size="sm" selfStart>+ Add pictures or a video</InlineAction>

        <div style={{ flex: 1 }} />

        <QuietNote>Words first — pictures can join them.</QuietNote>
        <Button style={{ width: "100%" }}>Next</Button>
      </div>
    </>
  );
}

/* THE COMPOSE WIZARD OPENED ON A DRAFT, whole. It lives here for `ReplyDraft`'s
   reason — `ComposeDraftDiscard` draws this same stage under its dialog — and
   for a second one: this is the shape both clients hold to, so a body copied
   per board is a divergence waiting to be shipped twice.

   THE SHAPE IS WEB'S, EVERYWHERE (jakob 2026-09-15: "yes web everywhere"). Web
   dims the pick region AND takes it out of reach — pointer, keyboard and
   assistive tech together — while Android dims it and leaves it tappable, so
   the same screen answers a tap in two different ways. One of those is the
   drawing: the region under an unanswered draft is not operable.

   THE DRAFT IS PROMINENT, AND IT IS PROMINENT THE WAY EVERY OTHER CARD THE
   PRODUCT SPEAKS THROUGH IS (jakob: "maybe we should make the draft more
   prominent.. right now it is easy to just wonder why you cant act"). It wears
   `--ring-task`, the same brand edge a `TaskCard` wears in a feed, because it
   is the same fact: this card is the product addressing the reader, and it is
   the one thing on the screen that can be acted on. The dim beneath it stays at
   its blessed 0.55 — the ruling asked for a louder draft, not a fainter
   region, and both clients already hold that number.

   WHAT DIMS IS THE PICK STEP'S REGION (jakob 2026-12-21), `PickRegion` held:
   the region as the fresh step draws it, its button included, at 0.55.

   AND A TAP ON THE REGION ANSWERS (jakob 2026-09-15: "i guess clicking the
   images should also start the discard process (open the popup).. else people
   might just click the images and wonder why nothing happens"; carried to the
   region 2026-12-21). Inert content that swallows taps is the failure the
   ruling names, so the region carries a shield: one transparent control over
   the whole of it, named for what it will say, raising the draft's own pair as
   a dialog. It is a CONTROL and not a handler on a dead region, so the keyboard
   and a screen reader reach the same answer the thumb does — and the button
   underneath stays unreachable, which is what keeps the draft's pair the only
   pair on the board. */
function ComposeDraftBody() {
  return (
    <>
      <WizardHeader title="New post" backLabel="Back" />

      <Card
        style={{
          flex: "none",
          margin: "8px 24px",
          boxSizing: "border-box",
          border: "var(--ring-task-width) solid transparent",
          background:
            "linear-gradient(var(--surface-card), var(--surface-card)) padding-box, var(--ring-task) border-box",
        }}
      >
        <h2 style={{ margin: 0, fontSize: "var(--text-title-medium)", letterSpacing: "var(--text-title-medium--letter-spacing)", lineHeight: "var(--text-title-medium--line-height)", fontWeight: "var(--text-title-medium--font-weight)" }}>
          Your draft is here
        </h2>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <MediaThumb src="post-photo.jpg" size={40} />
          {/* The draft's title is a row title: one line, cut with "…"
              (jakob 2026-12-21, long-text audit, Q3). */}
          <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: "var(--text-body-medium)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)", letterSpacing: "var(--text-body-medium--letter-spacing)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              Salt maps of the coast road
            </span>
            <span style={{ fontSize: "var(--text-body-small)", fontWeight: "var(--text-body-small--font-weight)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", color: "var(--text-secondary)" }}>
              2 pictures — kept on this device
            </span>
          </span>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button variant="text">Discard</Button>
          <Button>Continue</Button>
        </div>
      </Card>

      {/* The pick region, waiting: dimmed and out of reach, with the shield over it. */}
      <div style={{ position: "relative", flex: 1, display: "flex", flexDirection: "column" }}>
        <PickRegion look="held" foot={24} />
        <button
          type="button"
          aria-label="Answer your draft before starting a new post"
          className="cg-focus"
          style={{ position: "absolute", inset: 0, border: 0, background: "none", padding: 0, cursor: "pointer" }}
        />
      </div>
    </>
  );
}

/* THE REPLY SEAL'S ADD-ROWS — a primary word where a value would sit, so what
   you could still add lines up with what you have already added. They are
   `ActsCard`'s action rows: the whole row is the control, because a word whose
   only slot clips its overflow is a word whose 48px target is cut back to the
   ink. Truncation belongs to the value slot, and an action row has none.

   They live here because BOTH reply seals draw them — the bare one and the one
   with a reference staged are one surface in two states, and a row spelled
   twice is a row that drifts. */
const ADD_ROWS = [
  { label: "", action: "+ Add a tag", count: "1 more" },
  { label: "", action: "+ Cite something", count: "1 more" },
];

/* ── THE SEAL'S REFERENCES ROW, IN ITS TWO READINGS (jakob's rulings
   2026-09-14, backlog item 70) ───────────────────────────────────────────────
   ONE staged citation reads back as itself — the name, and the pair that rides
   with it — because a seal is a read-back and one thing read back is the thing.
   TWO OR MORE read back as their COUNT: "3 cited", one line, and the row is a
   DOOR to `CitedSheet`. Ten names stacked in an act row is a seal that scrolls,
   and a seal that scrolls has stopped being a read-back; a count with no way
   through to what it counts is a number the reader cannot check. The row flat
   and the list one tap behind it is what keeps both promises.

   THE TRAILING COUNT IS THE CITATIONS, BARE. The list's length and nothing else
   — one number, one fact, which is `RefsSheet`'s ruling said again on this side
   of the composer. It is not the signature's act total: that number is the
   card's own footer and already says what it counts.

   THE SAME RULE GOVERNS BOTH SEALS. It is about citations, not about which
   composer staged them — so the reply's seal counts at two exactly as the
   post's does, and both doors open the one sheet. What differs is the single
   reading each seal was drawn with, which this round does not touch.

   THE DOOR'S NAME CARRIES THE COUNT (jakob's ruling 2026-09-14, ruling 8). An
   `aria-label` REPLACES what it names, so the row's whole reading — the hidden
   digit and the "3 citations" paired with it — went unheard behind "Manage the
   citations": a listener was given the verb at the price of the number, which
   is the one thing the row exists to say. The name carries it, bare count and
   the row's own noun, the regular plural the card adds to `countNoun` said
   here in the same words. ONE FACTORY WRITES BOTH SEALS' ROW, so the compose
   seal and the reply seal changed together and cannot disagree. Nothing is
   drawn differently. */
const citedRow = (count) => ({
  label: "References",
  value: `${count} cited`,
  count: String(count),
  countNoun: "citation",
  onOpen: () => {},
  openLabel: `Manage the ${count} ${count === 1 ? "citation" : "citations"}`,
});

/* THE ONE STAGED CITATION, READ BACK. It carries its own pair, so the row is
   two lines: what is cited, and what signing it says about the citer. ONE
   FACTORY WRITES IT FOR BOTH SEALS THAT DRAW IT (seam 245, ask 4) — the
   post's seal and its key-absent twin: the missing key stops the signing,
   not the read-back, so the twin reads the row exactly as the seal does, name
   over pair, and the two cannot drift apart again. `fault` is the seal's
   unlanded-citation line. */
const citedOneRow = (fault) => ({
  label: "References",
  countNoun: "citation",
  value: (
    <span style={{ display: "flex", flexDirection: "column", padding: "6px 0", minWidth: 0 }}>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>The long way home — @ada</span>
      <StanceReadout pair={{ pDirected: 0.1, pInterest: 0.1 }} />
    </span>
  ),
  count: "1",
  ...(fault ? { fault } : null),
});

/* ── THE SEAL'S TAGS ROW, IN ITS TWO READINGS (jakob's ruling 2026-09-15) ────
   THE CHIPS ARE THE READING WHILE THEY FIT. Two short names are shorter than
   the sentence that would count them, and a seal is a read-back: what you
   signed, in the words you chose. Past what the slot holds the row went on
   drawing chips the value slot then clipped — two and a half pills beside a
   count that said seven — which is the same defect `citedRow` closes one row
   below, arriving from the other direction.

   SO THE OVERFLOW IS THE REFERENCES' SHAPE, not a second invention of it:
   "7 tags", one line, and the row a DOOR. The seal stays one screen tall at
   any number of tags, and the count stays checkable — the pair of promises
   that rule exists for.

   THE NOUN IS THE READER'S. A `#name` is a TAG on screen and a topic in the
   record (copy-voice.md, *Naming*), so the row counts tags — the word
   `TopicsLine` already uses where the feed folds a tag list into its
   remainder, said again on this side of the composer.

   WHERE THE DOOR LEADS IS `TagsSheet`, OVER THE SEAL — the References row's
   own destination with tags in it (backlog item 95, ruled the batch-rulings
   round). The two rows fold for one reason and promise one thing, so they open
   one kind of door; the seal has one grammar and not two.

   THE TWO FOLDS STILL DIFFER, AND THEY DIFFER DELIBERATELY (backlog item 96,
   ruled the same round). `TopicsLine` keeps sample chips beside its remainder
   because the reader's glance wants SCENT — enough of the list to judge whether
   to look. A seal is a read-back before a signature, so its row folds WHOLLY
   and its door shows the complete list, exactly as its References sibling does.
   One surface is being skimmed and the other is being checked; a single fold
   would serve one of them badly. */
const tagsRow = (count) => ({
  label: "Tags",
  value: count === 1 ? "1 tag" : `${count} tags`,
  count: String(count),
  countNoun: "tag",
  onOpen: () => {},
  openLabel: `Manage the ${count} ${count === 1 ? "tag" : "tags"}`,
});

/* What the seal was drawn holding, and what a well-tagged post holds. Spelled
   once because two states draw them: the row that reads the names back and
   the row that counts them. */
const SEAL_TAGS = ["fieldnotes", "coastroad"];
const SEAL_TAGS_MANY = ["fieldnotes", "coastroad", "saltmaps", "tidal", "estuary", "cartography", "lowtide"];

/* HOW MANY CHIPS THE ROW HOLDS — the capacity of the value slot the card
   leaves between its 76px label and its count, not a taste. The fold begins
   where the drawing stops being readable. */
const TAGS_ROW_HOLDS = 2;

/* THE ROW COUNTS WHEN THE CHIPS STOP FITTING (readme, the seal's Tags row;
   round 62): at most two chips, and only while they fit the value slot whole —
   a readout chip is never cut, so one tag too long for the slot (a name up to
   128 characters) folds the row to `1 tag`, as a card's tags line falls to
   its words. A static drawing cannot measure, so the board judges fit on the
   strings, measured (round 62, `ComposeSeal`: 181px at 360, so 211px in the
   390 frame); a readout chip costs 16px of padding and at most 6.5px a character
   (`#fieldnotes` 78px, `#coastroad` 78px), 6px between two. The clients run
   the same fold measured. */
const SEAL_TAGS_SLOT_PX = 211;
const SEAL_TAG_CHAR_PX = 6.5;
const SEAL_TAG_PILL_PX = 16;
const SEAL_TAG_GAP_PX = 6;
const sealTagsFit = (tags) =>
  tags.length <= TAGS_ROW_HOLDS &&
  tags.reduce((width, tag, index) => width + (index ? SEAL_TAG_GAP_PX : 0) + SEAL_TAG_PILL_PX + (tag.length + 1) * SEAL_TAG_CHAR_PX, 0) <= SEAL_TAGS_SLOT_PX;

/* THE TAGS ROW IN EITHER READING, for a staged set: the chips while they fit,
   the count and its door past that. ONE FACTORY FOR BOTH SEALS, `citedRow`'s
   reason — the reply seal reads its staged tags as the post seal does (seam
   254 item 10, jakob 2026-11-10: "the reply seal mirrors the post seal
   exactly"). */
/* `fault` is the unlanded tag's line (round 30, jakob 2026-11-11, Q7):
   `This tag didn't land.` with `Remove it` under the chips, no reason given —
   the unlanded citation's row (`citedOneRow`'s `fault`), at the Tags row. */
const SEAL_UNLANDED_TAG = "This tag didn't land.";
const sealTagsRow = (tags, fault) =>
  !sealTagsFit(tags)
    ? tagsRow(tags.length)
    : {
        label: "Tags",
        value: (
          <span style={{ display: "flex", gap: 6, overflow: "hidden", alignItems: "center" }}>
            {tags.map((tag) => (
              <Chip key={tag} label={`#${tag}`} tone="readout" />
            ))}
          </span>
        ),
        count: String(tags.length),
        countNoun: "tag",
        ...(fault ? { fault } : null),
      };

/* The post's staged set past the first, written once: the seal that COUNTS
   these and the sheet that LISTS them are two boards of one moment, and a
   count drawn beside a list it disagreed with would be the very defect this
   round closes. A post and a person among them on purpose — a cite stages a
   post and a mention stages a person, and the block cannot tell them apart
   because there is nothing to tell apart. */
const SEAL_CITATIONS = [
  { kind: "post", name: "The long way home — @ada", sub: "Post", src: "post-photo.jpg", pair: { pDirected: 0.1, pInterest: 0.1 }, onRemove: () => {}, onEdit: () => {} },
  { kind: "person", name: "Mira Voss", sub: "Person", pair: { pDirected: 0.4, pInterest: 0.3 }, onRemove: () => {}, onEdit: () => {} },
  { kind: "post", name: "Tide tables and the third headland — @juno", sub: "Post", pair: { pDirected: -0.2, pInterest: 0.1 }, onRemove: () => {}, onEdit: () => {} },
];

/* THE KEPT PICKS, written once (backlog item 113, the kept picks' review):
   the review that lists them and the seal that signs them are two boards of
   one batch, and a seal reading back a set the review disagreed with would
   be the drift this constant exists to stop — and the settings row that
   reopens the review counts this list, so it cannot drift either. The first is `PadPending`'s own pick
   on @ada's post; a person among them on purpose, since every pad that meets
   the key's absence can keep its pick (`PadKeyAbsent` is the master for all
   of them). Each pair is read the readout's way on both boards — the face,
   the digits in geek mode, and the anchor's word with both axes spoken
   (`StagedReference`'s `stance` on the review, `StanceReadout` on the
   seal).

   THE THREE ROWS ARE THE REVIEW'S THREE STATES (jakob 2026-10-02, the
   fix-fix round's 21). @ada's post is a plain pick. Mira's pick nets the
   reader's standing bundle toward her to nothing — it is the exact opposite
   of what they had said — so its row carries `consequence`, the person's
   landing words. @juno's post was removed by its author while its pick
   waited, so its row carries `removed`, the target's removal mark, and both
   boards draw the mark where the name stood.

   THE FOURTH IS A TOPIC (seam 248): a feeling about #saltmaps, kept from the
   tag page's pad while the key was away — the Affinity family, which the
   batch signs beside the opinions. Its pair is read in the Affinity pad's
   own axis words, never an opinion's (`AFFINITY_AXES`, handed at render),
   and the seal's acts row names its family as a feeling — the register the
   trace's `How you feel about #saltmaps` speaks, never the word Affinity
   (copy-voice). */
const KEPT_PICKS = [
  { kind: "post", name: "The long way home — @ada", sub: "Post", src: "post-photo.jpg", pair: { pDirected: 0.1, pInterest: 0.1 } },
  { kind: "person", name: "Mira Voss", sub: "Person", pair: { pDirected: 0.55, pInterest: 0.2 }, consequence: "This takes you back to zero." },
  { kind: "post", name: "Tide tables and the third headland — @juno", sub: "Post", pair: { pDirected: -0.15, pInterest: 0.15 }, removed: "Removed by its author" },
  { kind: "topic", name: "saltmaps", sub: "Tag", pair: { pDirected: 0.6, pInterest: 0.35 } },
];
/* The family word a kept pick's seal row names it by: an opinion on a post
   or a person, a feeling about a topic. */
const keptPickFamily = (pick) => (pick.kind === "topic" ? { label: "Feeling", countNoun: "feeling" } : { label: "Opinion", countNoun: "opinion" });

/* A KEPT APPROVAL, NAMED BESIDE THE KEPT PICKS (jakob 2026-10-05, the B
   round's 7, amended: "maybe we should add a link/indicator from the held
   picks to the pending approval? else someone re-enabling their key and
   signing their held pick might expect that his approval also happened").
   A kept approval never joins this batch — it signs through the approval pad
   on Invites — so when one also waits, the review and its seal each carry one
   quiet line saying so, with the door to Invites at its end, the
   newer-version line's construction (`WhatsNewBody`). Signing the picks
   never implies the approval happened, and the line is a call to act — the
   approval waits for the reader, nothing signs it for them.
   `shown` is the boards' `approval` chip. The wording is jakob's own,
   blessed (jakob 2026-10-05). */
function KeptApprovalLine({ shown, node }) {
  return (
    <p
      data-node={node}
      style={{
        display: shown,
        margin: 0,
        fontSize: "var(--text-body-medium)",
        fontWeight: "var(--text-body-medium--font-weight)",
        lineHeight: "var(--text-body-medium--line-height)",
        letterSpacing: "var(--text-body-medium--letter-spacing)",
        color: "var(--text-secondary)",
      }}
    >
      An approval waits in your invites.{" "}
      <InlineAction size="sm" onClick={() => {}} node={node && "open"}>
        Open Invites
      </InlineAction>
    </p>
  );
}

/* The one citation the reply's seal was drawn holding. It is a constant rather
   than a board's literal because two states of that seal name it — the one
   that reads it back and the × that drops it. */
const REPLY_CITATION = "Tide tables and the third headland";

/* ── WHAT AN OVERLAY SITS ON (jakob's ruling, 2026-09-08) ──────────────────
   A sheet, a dialog or a wash covers the surface the reader came from, and
   that surface is the real one — not a shortened stand-in of it. An overlay
   board therefore draws the board beneath it whole, and each of those bodies
   is written once here for the `KeyPledge` reason: a body on a second board
   stops being board-local, and three sketches of one seal are three chances
   to disagree about it.

   The bodies stay inert under their overlay — the boards say so in their
   `scanExempt` lines — so nothing here is wired; it is drawn. */

/* THE POST'S SEAL, whole — `ComposeSeal` itself, and what the opinion pad, the
   license sheet, the sensitive sheet and the "?" dialog stand on.

   `state` IS WHAT BECAME OF THE COMMIT (the failure pack, jakob 2026-09-30).
   One body, so the seal a fault is drawn on is the seal the reader was on:
   - `signing` — past 200ms without an answer: the commit reads its present
     participle and goes inert, and the ways out with it (`SealSigning`).
   - `slow` — the same signing past 5s: the acts card's subline swaps to the
     slow line in olive, and nothing else changes (`SealSigningSlow`).
   - `offline` — no answer at all: the fault takes the commit's place,
     `TransportError`'s line over an outlined Retry and the same way back
     (`NetworkError`).
   - `noNetwork` — `offline`'s foot in the words a device that knows it has
     no network says (jakob 2026-12-28, O; `NetworkError`'s `answer` chip).
   - `refused` — a cited post that never landed: its row says so with Remove
     it, and the commit stays, because nothing was staged (`SealFaultRow`).
   - `bug` — any other refusal of one staged act, which the picking stage
     should have blocked: the commit's place takes `NoticePanel` in the bug's
     words, with Try again, and Report a problem and Discard the post under
     it (`SealFaultBug`).
   - `bugPartLanded` — `bug` where part of the press landed (jakob
     2026-12-28, G): `partLanded`'s card over the same notice, its fact
     without `Nothing was signed`, and `Close` in the discard's place, the
     post being out (`SealFaultBug`'s `landed` chip).
   - `bugTagAlone` — `bug` where a tag or a citation of the new post was taken
     and the post itself was not (jakob 2026-12-29, answers 147, point 10):
     that part cannot stand without the post and lapses by itself, so the
     seal reads as `bug` reads, save the fact's `Nothing was signed`
     (`SealFaultBug`'s and `SealDiscardConfirm`'s `landed` chip).
   - `writeRule` — the write rule's refusal: nothing failed and nothing was
     spent, so the commit's place takes `NoticePanel`, and the way out keeps
     the draft (`WriteRuleFailed`). */
const SEAL_UNLANDED_CITATION = "This post didn't land, so it can't be cited.";
const SEAL_BUG_TITLE = "This shouldn't have happened";
const SEAL_BUG_FACT = "That's a fault on our side, not yours. Nothing was signed, and telling us helps us fix it.";
/* The same fact where part of the press landed (jakob 2026-12-28, G): its
   claim that nothing was signed would be false, so it goes. */
const SEAL_BUG_PART_FACT = "That's a fault on our side, not yours. Telling us helps us fix it.";
const WRITE_RULE_TITLE = "You've reached the signing limit";
const WRITE_RULE_FACT =
  "Only so much can be signed in a short time. Nothing was signed — your draft is kept.";
/* The write rule's own "?" — the stopper exception (jakob 2026-10-01). The
   header's "?" explains signing; this one explains how the stop resolves, so
   it rides the notice panel and is named by its dialog (copy-voice, *The "?"
   dialogs*). The pad's notice carries the same one. */
const WRITE_RULE_HELP = "Why signing waits";
/* The slow line (jakob 2026-10-01: past 5s, an honest line and no fake
   progress), blessed (copy-voice, *Faults by code*). The edits carry it too,
   under `ActsFooter` (jakob 2026-10-05). */
const SEAL_SLOW_LINE = "Still signing — the network is slow right now.";

/* `chipped` is `ComposeSeal`'s own drawing of its `state` chip (round 30):
   the acts card at rest and the card whose one staged tag never landed —
   `state` `tag-refused` stages that tag alone, as the reply seal's `refused`
   stages its one citation — each behind its hole (`ComposeSeal`'s VALS). */
/* A BATCH THAT LANDED IN PART (jakob 2026-11-30, 25: the seal says what
   landed and offers the rest as its own signing; a PROPOSAL drawn). The
   post and its tags are out, the two citations are not: each landed row
   reads `Landed` in its count's slot — the count's own quiet register, the
   pending marker's — because this signing no longer signs it; the total
   counts what remains in its existing words, `2 things, signed together`;
   and the commit signs only the rest, `Sign 2 things`, the way out reading
   `Close`. `NetworkError`'s `answer` chip, `part-landed`. */
const LANDED = { count: "Landed", countNoun: undefined };
function composeSealCard({ cited, tags, state, node }) {
  if (state === "partLanded" || state === "bugPartLanded") {
    return (
      <ActsCard
        node={node}
        rows={[
          { label: "Post", value: "Salt maps of the coast road", ...LANDED },
          { ...sealTagsRow(tags), ...LANDED },
          citedRow(cited),
        ]}
        total={`${cited} things, signed together`}
      />
    );
  }
  return (
    <ActsCard
      node={node}
      rows={[
        { label: "Post", value: "Salt maps of the coast road", count: "1", countNoun: "post" },
        sealTagsRow(tags, state === "tagRefused" ? { message: SEAL_UNLANDED_TAG, onRemove: () => {} } : undefined),
        cited > 1
          ? citedRow(cited)
          : citedOneRow(state === "refused" ? { message: SEAL_UNLANDED_CITATION, onRemove: () => {} } : undefined),
      ]}
      total={`${1 + tags.length + cited} things, signed together`}
      note={state === "slow" ? SEAL_SLOW_LINE : undefined}
      noteTone={state === "slow" ? "slow" : "quiet"}
    />
  );
}

function ComposeSealBody({ cited = 1, tags = SEAL_TAGS, state, chipped = false }) {
  /* From the press on Sign and publish the way out only closes the seal and
     the post goes on (round 37): Back reads `Close`, the X is named so, and
     the wait and the answer stand at the feed's head (`SigningAfterClose`).
     A chipped board draws the signing moment as its `state` chip's
     `signing`, the label swapped past 200ms. */
  const signing = state === "signing" || state === "slow" || state === "noWordBack" || state === "partLanded" || state === "bugPartLanded";
  /* Named only where `ComposeSeal` draws it (`chipped`, registered under
     `composeSeal`, backlog 220): the overlay boards that stand on this body
     register none of it. Each chip value draws its own copy of the card and
     of the foot, one shown at a time, so the registry keys each copy by that
     one value (`node-paths.mjs`). */
  const n = (segment) => (chipped ? segment : undefined);
  const stateCopy = (value) => ({ "data-node-chip": "state", "data-node-key": value });
  return (
    <>
      <WizardHeader title="What you sign" help="How signing works" closing={signing} node={n("header")} />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16, padding: "8px 24px 24px", overflow: "hidden" }}>
        <QuietNote node={n("summary")}>Salt maps of the coast road — 2 pictures.</QuietNote>

        {chipped ? (
          <>
            <div style={{ display: "{{restShown}}", flexDirection: "column" }} {...stateCopy("rest")}>{composeSealCard({ cited, tags, state, node: "acts" })}</div>
            <div style={{ display: "{{tagRefusedShown}}", flexDirection: "column" }} {...stateCopy("tag-refused")}>{composeSealCard({ cited, tags: [tags[0]], state: "tagRefused", node: "acts" })}</div>
            <div style={{ display: "{{signingShown}}", flexDirection: "column" }} {...stateCopy("signing")}>{composeSealCard({ cited, tags, state, node: "acts" })}</div>
          </>
        ) : (
          composeSealCard({ cited, tags, state })
        )}

        <div style={{ display: "flex", flexDirection: "column" }} data-node={n("facts")}>
          <FactRow label="License" value={LICENSE_SUMMARY()} action="Change" endsPaddedRow node={n("license")} />
          {/* One number: the post's own record is a Publish, whose one free
              parameter is the author's attachment — their backing; the second
              is pinned by the census (jakob 2026-10-16, PR-101). It starts at
              +0.10. Backing is the authoring bundle; the author's opinion is
              the one the post's face takes once it is out. */}
          <FactRow
            label="Your backing"
            value={<AttachmentReadout pDirected={0.1} node={n("value")} />}
            action="Adjust"
            node={n("backing")}
          />
          <FactRow label="Sensitive" value="Not marked" action="Mark" last node={n("sensitive")} />
        </div>

        <div style={{ flex: 1 }} />

        {state === "offline" || state === "noNetwork" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <TransportError message={state === "noNetwork" ? "You're offline. Check your connection and try again." : "That didn't send. Try again."} />
            <Button variant="outline" style={{ width: "100%" }}>Retry</Button>
            <Button variant="text" style={{ width: "100%" }}>Back</Button>
          </div>
        ) : state === "noWordBack" ? (
          /* NO WORD BACK ON THE APPROVAL (jakob 2026-11-30, 18a + 20): the
             post may or may not be out, so the seal stays locked as it is
             while it signs — the way out reads `Close`, the fact rows do not
             open — and `Retry` first asks the server what became of it. */
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <TransportError message="Can't reach the server — this may or may not have gone through." />
            <Button variant="outline" style={{ width: "100%" }}>Retry</Button>
            <Button variant="text" style={{ width: "100%" }}>Close</Button>
          </div>
        ) : state === "partLanded" ? (
          <SealFooter signLabel={`Sign ${cited} things`} busyLabel="Signing and publishing…" closing />
        ) : state === "writeRule" ? (
          <>
            <NoticePanel title={WRITE_RULE_TITLE} helpLabel={WRITE_RULE_HELP} onHelp={() => {}}>
              <NoticeLine>{WRITE_RULE_FACT}</NoticeLine>
            </NoticePanel>
            <Button variant="text" style={{ width: "100%" }}>Keep the draft, sign later</Button>
          </>
        ) : state === "bug" || state === "bugPartLanded" || state === "bugTagAlone" ? (
          <>
            {/* Not a fault in `--error`, and not the write rule's notice: the
                reader did nothing wrong and nothing was signed, so it is the
                tertiary panel, and its words own the bug. */}
            <NoticePanel title={SEAL_BUG_TITLE}>
              <NoticeLine>{state === "bug" ? SEAL_BUG_FACT : SEAL_BUG_PART_FACT}</NoticeLine>
              <Button variant="inverse" style={{ width: "100%" }}>Try again</Button>
            </NoticePanel>
            <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
              <Button variant="text" style={{ width: "100%" }}>Report a problem</Button>
              <Button variant="text" style={{ width: "100%" }}>{state === "bugPartLanded" ? "Close" : "Discard the post"}</Button>
            </div>
          </>
        ) : chipped ? (
          <>
            <div style={{ display: "{{restShown}}", flexDirection: "column" }} {...stateCopy("rest")}>
              <SealFooter signLabel="Sign and publish" busyLabel="Signing and publishing…" node="footer" />
            </div>
            <div style={{ display: "{{tagRefusedShown}}", flexDirection: "column" }} {...stateCopy("tag-refused")}>
              <SealFooter signLabel="Sign and publish" busyLabel="Signing and publishing…" node="footer" />
            </div>
            <div style={{ display: "{{signingShown}}", flexDirection: "column" }} {...stateCopy("signing")}>
              <SealFooter signLabel="Sign and publish" busy busyLabel="Signing and publishing…" node="footer" />
            </div>
          </>
        ) : (
          <SealFooter signLabel="Sign and publish" busy={signing} busyLabel="Signing and publishing…" />
        )}
      </div>
    </>
  );
}

/* THE REPLY'S SEAL, whole — `ReplySeal` itself, and what the reply's opinion pad
   stands on. */
/* The reply's parked pad over its seal — `ReplyPad`'s whole drawing, lifted
   here the moment a second board needed it (the help dialog opened from its
   "?"). Same rule as `ReplySealBody` and `ProfileOtherBody`: what a modal
   covers is inert, not shortened, so the board underneath must be the real
   one and not a stand-in — and the way to guarantee that is one markup, two
   screens. */
function ReplyPadBody() {
  return (
    <>
      <ReplySealBody />

      {/* The wash over the shell; the parked pad above it stays sharp. */}
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "var(--scrim-dialog)" }} />

      <div
        style={{
          position: "absolute",
          left: 30,
          right: 30,
          bottom: 16,
          display: "flex",
          flexDirection: "column",
          gap: 12,
          borderRadius: "var(--radius-extra-large)",
          background: "var(--surface-dialog)",
          color: "var(--on-surface)",
          padding: "var(--card-padding)",
          boxSizing: "border-box",
        }}
      >
        <span style={{ position: "absolute", top: 4, right: 4 }}>
          <HelpDot ariaLabel="Toward what you answer" />
        </span>

        {/* The pick's readout, above the field where a thumb cannot cover it:
            what the pick is toward, then the face and the pair under it. The
            readout clears the corner the "?" sits in. It is the master's
            polite live region (`StanceStanding`; P6, K13.17): the pick
            speaks once it rests, never at every step. */}
        <div aria-live="polite" style={{ display: "flex", flexDirection: "column", paddingRight: 40 }}>
          <span aria-hidden="true" style={{ fontSize: "var(--text-label-small)", lineHeight: "var(--text-label-small--line-height)", fontWeight: "var(--text-label-small--font-weight)", letterSpacing: "var(--text-label-small--letter-spacing)", color: "var(--text-secondary)" }}>
            Toward what you answer
          </span>
          <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "baseline", gap: 8 }}>
            <span style={{ fontSize: "var(--text-title-large)", letterSpacing: "var(--text-title-large--letter-spacing)", fontWeight: "var(--text-title-large--font-weight)", lineHeight: 1.2 }}>🙂</span>
            <span className="cg-exact" style={{ fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", whiteSpace: "nowrap" }}>+0.10 / +0.10</span>
          </span>
          <span style={SR_ONLY}>
            Nice, For or against +0.10, How much reaches you +0.10
          </span>
        </div>

        <div role="group" aria-label="Opinion pad for what you answer" style={{ alignSelf: "stretch" }}>
          <StancePad value={{ pDirected: 0.1, pInterest: 0.1 }} />
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button variant="text" size="sm">Cancel</Button>
          <Button size="sm">Set</Button>
        </div>
      </div>
    </>
  );
}

/* THE REPLY'S ONE STAGED CITATION, as the comment's seal was drawn holding it:
   the name that opens the citation's pair, and the × that drops it, each naming
   the citation it acts on (`StagedReference`'s rule, jakob 2026-09-10). The
   label is singular here — it names the EDGE staged rather than the block it
   sits in (copy-voice), and one edge is a reference. `fault` is the seal's
   unlanded-citation line, `citedOneRow`'s: the row reads back as before and
   the line stands under its value (seam 254 item 11).

   THE NAME STANDS OVER ITS PAIR (round 30, jakob 2026-11-11, Q8 (c)): the
   row keeps its singular label and its ×, and under the name it reads the
   pair the citation signs, `citedOneRow`'s two lines — the gentle default
   the post seal's one citation draws. */
const replyCitedRow = (fault) => ({
  label: "Reference",
  countNoun: "citation",
  value: (
    <span style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
      <span style={{ flex: 1, display: "flex", flexDirection: "column", padding: "6px 0", minWidth: 0 }}>
        <button
          type="button"
          aria-label={`${REPLY_CITATION} — set how it relates`}
          className="cg-state cg-focus"
          style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", border: 0, background: "none", padding: 0, borderRadius: "var(--radius-small)", color: "inherit", font: "inherit", letterSpacing: "inherit", textAlign: "left", cursor: "pointer" }}
        >
          {REPLY_CITATION} — @juno
        </button>
        <StanceReadout pair={{ pDirected: 0.1, pInterest: 0.1 }} />
      </span>
      <button
        type="button"
        aria-label={`Remove ${REPLY_CITATION}`}
        className="cg-state cg-focus"
        style={{ flex: "none", display: "grid", placeItems: "center", height: 32, width: 32, border: 0, background: "none", borderRadius: "var(--radius-full)", color: "var(--text-secondary)", cursor: "pointer", padding: 0 }}
      >
        <Icon name="close" size={18} />
      </button>
    </span>
  ),
  count: "1",
  ...(fault ? { fault } : null),
});

/* THE REPLY'S SEAL IS ONE SURFACE IN THREE STATES, and `cited` is which one:
   nothing staged, the one citation read back, or the count and its door. A
   comment's seal is also its details stage, so the add-rows ride along in every
   state — what could still be added, lined up with what has been.

   `target` is what the reply answers (`REPLY_TARGETS`): only the read-back
   line and the act row's value name it. `keyAbsent` is the seal with the key
   elsewhere (`ReplySealKeyAbsent`) — every row unchanged, the key notice where
   the footer stood, and the header's "?" kept beside the notice's own, by the
   stopper exception (readme §13, *The failure fixes and the support stack*).

   `uploading` is the seal gated on the reply's media (jakob's ruling, the night
   batch 2026-10-01 — audit K6.2): `{ done, total }` while they go up, `{ failed:
   true }` once one has not, with `media: "video"` for a clip so the line
   reads `…signing waits for the video.` (jakob 2026-10-02, pads 3). Every
   row is unchanged; `UploadStatusLine` stands over the foot. While the
   uploads run, `Sign comment` stays enabled and, pressed, swaps to `Signing
   comment…` until the bytes land and the signing answers (the fix-fix
   round's 20, `ReplySealUploading`); at the failed reading it is disabled
   (`ReplySealUploadFailed`).

   `tags` is the staged set, read as the post seal reads it (`sealTagsRow`,
   seam 254 item 10): none draws no row, while they fit the chips, past that
   the count and its door. The row stands where the post seal's stands, under
   the act and above the references.

   `state` is what became of the commit, the post seal's own two refusals at
   reply scale (seam 254 item 11, `ComposeSealBody`'s `refused` and `bug`):
   `refused` — the one staged citation's post never landed, so its row says so
   with `Remove it` and the commit stays (`SealFaultRow`); `bug` — any other
   refusal of one staged act: `This shouldn't have happened` takes the
   commit's place, with `Try again`, then `Report a problem` and `Discard the
   reply` (`SealFaultBug`, whose docblock names the reply's noun);
   `tagRefused` — the one staged tag never landed, so the Tags row says
   `This tag didn't land.` with `Remove it`, the commit staying (round 30,
   the post seal's own state at reply scale).

   `chipped` is `ReplySeal`'s own drawing of both as chips: every card the
   `tags` and `state` chips can draw, and both feet, each behind its hole
   (`ReplySeal`'s VALS). */
const REPLY_TAG_SETS = { none: [], two: SEAL_TAGS, seven: SEAL_TAGS_MANY };

/* `partLanded` (jakob 2026-12-29, answers 147, point 11): the reply and its
   tags are out and its citation was refused by a fault of ours, `NetworkError`'s
   part-landed card at reply scale. */
function replySealCard({ named, cited, tags, refused, tagRefused = false, partLanded = false, node }) {
  const acts = partLanded ? cited : 1 + tags.length + cited;
  return (
    <ActsCard
      node={node}
      rows={[
        { label: "Comment", value: named.act, count: "1", countNoun: "comment", ...(partLanded ? LANDED : null) },
        ...(tags.length ? [{ ...sealTagsRow(tags, tagRefused ? { message: SEAL_UNLANDED_TAG, onRemove: () => {} } : undefined), ...(partLanded ? LANDED : null) }] : []),
        ...(cited === 1 ? [replyCitedRow(refused ? { message: SEAL_UNLANDED_CITATION, onRemove: () => {} } : undefined)] : cited > 1 ? [citedRow(cited)] : []),
        ...ADD_ROWS,
      ]}
      total={acts > 1 ? `${acts} things, signed together` : "1 thing, signed"}
    />
  );
}

/* `named` is `ReplySeal`'s registered copy (round 74, seam 508 and 510): the
   foot keyed `bug` as every other `state` value's foot is, a box-less
   wrapper so not a pixel moves, the panel its `notice` (`title`, `body`,
   `retry`), then `report` and `discard` — the edits' `fault` `bug` names. */
function ReplySealBugFoot({ named = false, partLanded = false } = {}) {
  const n = (segment) => (named ? segment : undefined);
  const foot = (
    <>
      <NoticePanel title={SEAL_BUG_TITLE} node={n("notice")}>
        <NoticeLine node={n("body")}>{partLanded ? SEAL_BUG_PART_FACT : SEAL_BUG_FACT}</NoticeLine>
        <Button variant="inverse" style={{ width: "100%" }} node={n("retry")}>Try again</Button>
      </NoticePanel>
      <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
        <Button variant="text" style={{ width: "100%" }} node={n("report")}>Report a problem</Button>
        {partLanded ? (
          <Button variant="text" style={{ width: "100%" }} node={n("back")}>Close</Button>
        ) : (
          <Button variant="text" style={{ width: "100%" }} node={n("discard")}>Discard the reply</Button>
        )}
      </div>
    </>
  );
  return named ? <div style={{ display: "contents" }} data-node="footer">{foot}</div> : foot;
}

function ReplySealBody({ cited = 0, tags = [], state, target = "post", keyAbsent = false, uploading = null, chipped = false, signChip = false }) {
  const named = REPLY_TARGETS[target];
  /* From the press on Sign comment the way out only closes the seal and the
     reply goes on (round 37): Back reads `Close`, the X is named so, and the
     wait and the answer stand on the parent it answers (`SigningAfterClose`). A
     board drawing that moment passes `chipped` (its `state` chip's
     `signing`) or `signChip` (a `state` chip of its own). */
  /* Named only where `ReplySeal` draws it (`chipped`, registered under
     `replySeal`, backlog 220). The card is drawn once per `state` value and,
     inside each, once per `tags` value: a chip's copy inside another chip's
     copy needs a named node between them, so the state copy holds `card`, a
     box-less wrapper (`display: contents`), and the tags copies stand in it,
     each card `acts`. A tag that never landed (`tag-refused`) stages its one
     tag whatever `tags` reads, so that copy holds the card alone. The foot is
     drawn once per `state` value. */
  const n = (segment) => (chipped ? segment : undefined);
  const copy = (chip, value) => ({ "data-node-chip": chip, "data-node-key": value });
  const REPLY_STATES = [
    ["rest", "stRest"],
    ["refused", "stRefused"],
    ["bug", "stBug"],
    ["tag-refused", "stTagRefused"],
    ["signing", "stSigning"],
    ["bug-part-landed", "stBugPart"],
  ];
  const TAG_HOLES = { none: "tagsNone", two: "tagsTwo", seven: "tagsSeven" };
  return (
    <>
      <WizardHeader
        title="What you sign"
        leaveLabel={chipped || signChip ? "{{leaveLabel}}" : "Leave — the reply is discarded"}

        help="How signing works"
        node={n("header")}
      />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 12, padding: "8px 24px 24px", overflow: "hidden" }}>
        <QuietNote node={n("summary")}>{named.note} — 89 characters.</QuietNote>

        {/* The all-or-nothing subline appears the moment a signature carries
            more than one thing (`ActsCard`'s rule), so the bare comment —
            one act signed — draws neither it nor the plural total. */}
        {chipped
          ? REPLY_STATES.map(([value, hole]) => (
              <div key={value} style={{ display: `{{${hole}}}`, flexDirection: "column" }} {...copy("state", value)}>
                <div style={{ display: "contents" }} data-node="card">
                  {value === "tag-refused"
                    ? replySealCard({ named, cited: 0, tags: [SEAL_TAGS[0]], tagRefused: true, node: "acts" })
                    : Object.entries(REPLY_TAG_SETS).map(([set, staged]) => (
                        <div key={set} style={{ display: `{{${TAG_HOLES[set]}}}`, flexDirection: "column" }} {...copy("tags", set)}>
                          {replySealCard({ named, cited: value === "refused" || value === "bug-part-landed" ? 1 : 0, tags: staged, refused: value === "refused", partLanded: value === "bug-part-landed", node: "acts" })}
                        </div>
                      ))}
                </div>
              </div>
            ))
          : replySealCard({ named, cited, tags, refused: state === "refused", tagRefused: state === "tagRefused" })}

        <div style={{ display: "flex", flexDirection: "column" }} data-node={n("facts")}>
          <FactRow
            label="Toward what you answer"
            value={<StanceReadout pair={{ pDirected: 0.1, pInterest: 0.1 }} node={n("value")} />}
            action="Adjust"
            node={n("toward")}
          />
          <FactRow label="License" value={LICENSE_SUMMARY()} action="Change" endsPaddedRow node={n("license")} />
          <FactRow label="Sensitive" value="Not marked" action="Mark" last node={n("sensitive")} />
        </div>

        {/* The opinion the reply carries is a fact about replying, not about
            this row — so it stands under the ruled block rather than inside
            it, where `FactRow` has no slot for it. */}
        <QuietNote node={n("note")}>Replying also signs an opinion on what it answers.</QuietNote>

        <div style={{ flex: 1 }} />

        {keyAbsent ? (
          <>
            <KeyAbsentNotice line="A reply can't wait as pending — restore the key to sign this one." />
            <Button variant="text" style={{ width: "100%" }}>Discard the reply</Button>
          </>
        ) : chipped ? (
          <>
            {REPLY_STATES.map(([value, hole]) =>
              value === "bug" || value === "bug-part-landed" ? (
                <div key={value} style={{ display: `{{${hole}}}`, flexDirection: "column", gap: 12 }} {...copy("state", value)}>
                  <ReplySealBugFoot named partLanded={value === "bug-part-landed"} />
                </div>
              ) : (
                <div key={value} style={{ display: `{{${hole}}}`, flexDirection: "column" }} {...copy("state", value)}>
                  <SealFooter signLabel="Sign comment" busy={value === "signing"} busyLabel="Signing comment…" node="footer" />
                </div>
              ),
            )}
          </>
        ) : state === "bug" ? (
          <ReplySealBugFoot />
        ) : (
          <>
            {uploading &&
              (uploading.failed ? (
                <UploadStatusLine failed onRetry={() => {}} />
              ) : (
                <UploadStatusLine done={uploading.done} total={uploading.total} media={uploading.media} />
              ))}
            {signChip ? (
              <>
                <div style={{ display: "{{restFootShown}}", flexDirection: "column" }}>
                  <SealFooter signLabel="Sign comment" busyLabel="Signing comment…" disabled={Boolean(uploading && uploading.failed)} />
                </div>
                <div style={{ display: "{{signFootShown}}", flexDirection: "column" }}>
                  <SealFooter signLabel="Sign comment" busy busyLabel="Signing comment…" />
                </div>
              </>
            ) : (
              <SealFooter signLabel="Sign comment" busyLabel="Signing comment…" disabled={Boolean(uploading && uploading.failed)} />
            )}
          </>
        )}
      </div>
    </>
  );
}

/* THE KEY NOTICE AT REPLY SCALE — `ComposeKeyAbsent`'s panel, which is
   `PadKeyAbsent`'s: `NoticePanel` at the `medium` corner, a
   `tertiary-container` block (a waiting state, never `error`), the "?" in `HelpDot`'s `inverse` naming the
   key, one line, and the restore button in `Button`'s `inverse`. Written once
   here because the reply's door and the reply's seal both draw it.

   For a reader with no backup it takes `KeyElsewhereNoBackup`'s two changes,
   like every key-absent notice: the line becomes that card's no-backup
   sentence, and the restore button is not drawn. */
function KeyAbsentNotice({ line }) {
  return (
    <NoticePanel title="Your key isn't on this browser" helpLabel="Your key">
      <NoticeLine>{line}</NoticeLine>
      <Button variant="inverse" style={{ width: "100%" }}>Restore the key</Button>
    </NoticePanel>
  );
}

/* THE GROWING BODY FIELD — the box a words body is written in. It is NOT a
   `TextField`: the master's field is a `<textarea rows={n}>`, a fixed number
   of lines holding one string, and neither this height nor these paragraphs
   survive one. So it is spelled at `TextField`'s own values — the extra-small
   corner, the field border, `body-large` inside — and the caret is the
   system's `Caret`, because the field is always shown mid-writing.

   It lives here because the words STAGE and the words EDIT both draw it, and
   a body on a second board stops being board-local (`ReplyDraft`'s reason).
   The caret rides the last paragraph wherever the box is drawn.

   IT CARRIES THE LATE COUNTER LIKE ANY OTHER CAPPED FIELD. The box is not a
   `TextField`, so it renders the atom's own `FieldSupport` row rather than
   inheriting it — one reading, one threshold, one formatter, one geometry under
   the field, whatever the field is made of.
   `used` is what the counter counts here: a body near 5,000 characters is far
   longer than the box shows, and the paragraphs drawn are the visible tail of
   it, so a count taken from them would be a lie about what is written. Over the
   cap the box takes the `--error` outline and the surface's own refusal renders
   under it, which is `TextField`'s arrangement exactly.

   `rows` IS THE GROWTH LAW'S MINIMUM (readme §13, the sheets-and-video round).
   Without it the box takes the whole column, which is the post's body: the
   post IS its words. Given, the box opens at that many lines and grows with
   the writing — `TextField`'s own `rows` rule — which is the reply composer's
   words, written above what they answer and the pictures that join them. The
   board draws the minimum, as every field does. */
/* `node` names the body where a registered board places it (seam 248), in
   `TextField`'s words: the box `input`, the counter `support`. */
function WordsBody({ paragraphs, cap, used, error, rows, node }) {
  const spent = used ?? [...paragraphs.join("\n\n")].length;
  const over = cap != null && spent > cap;
  const sized = rows != null;
  return (
    <div style={sized ? { flex: "none", display: "flex", flexDirection: "column", gap: "var(--space-1)" } : { flex: 1, display: "flex", flexDirection: "column", gap: "var(--space-1)", minHeight: 0 }} data-node={node}>
      <div
        data-node={node && "input"}
        style={{
          flex: sized ? "none" : 1,
          minHeight: sized ? `calc(${rows} * var(--text-body-large--line-height) + 26px)` : undefined,
          display: "flex",
          flexDirection: "column",
          gap: 16,
          padding: 12,
          borderRadius: "var(--radius-extra-small)",
          border: over ? "1px solid var(--error)" : "1px solid var(--border-field)",
          overflow: "hidden",
          boxSizing: "border-box",
        }}
      >
        {paragraphs.map((text, index) => (
          <p
            key={text}
            style={{ margin: 0, fontSize: "var(--text-body-large)", fontWeight: "var(--text-body-large--font-weight)", lineHeight: "var(--text-body-large--line-height)", letterSpacing: "var(--text-body-large--letter-spacing)", overflowWrap: "anywhere" }}
          >
            {text}
            {index === paragraphs.length - 1 && <Caret />}
          </p>
        ))}
      </div>
      <FieldSupport error={error} cap={cap} used={spent} node={node && "support"} />
    </div>
  );
}

/* THE WORDS PATH'S FIRST STAGE, whole — `ComposeWords` itself, and the same
   stage drawn against its cap (`ComposeWordsCaps`). One markup for both, the
   `ReplyDraft` reason again: the stage is not a different stage because the
   body has grown long, and two copies of it would drift about the prompt, the
   escape and the foot.

   `used` IS THE WHOLE BODY, THE PARAGRAPHS ARE WHAT IS ON SCREEN. A body near
   five thousand characters does not fit the box it is written in — a writer
   that far in sees the last few lines and nothing above them — so the caps
   board draws the tail and states the length. */
const WORDS_STAGE_BODY = [
  "Three weekends of walking the same stretch at low tide, tracing where the salt crust draws its lines.",
  "The rubbings pick up what the light misses. Paper against the crust, the side of a wax stick, and whatever the wind allows. None of them took longer than the walk out to make.",
  "If you ever drive it, stop at the third headland and look down for once.",
];

function ComposeWordsBody({ paragraphs = WORDS_STAGE_BODY, used, error, nextDisabled = false }) {
  return (
    <>
      <WizardHeader title="New post" />
      <PickPrompt escapeLabel="Add pictures instead" />

      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4, padding: "8px 24px 24px", overflow: "hidden" }}>
        <FieldLabel>What do you want to publish?</FieldLabel>
        <WordsBody cap={5000} paragraphs={paragraphs} used={used} error={error} />
        <Button style={{ width: "100%", marginTop: 12 }} disabled={nextDisabled}>Next</Button>
      </div>
    </>
  );
}

/* THE PICTURE PATH'S DETAILS STAGE, whole — `ComposeDetails` itself, and what
   the reference pair sheet stands on. Factored for `ReplySealBody`'s reason: a
   sheet covers the surface the reader came from, and that surface has to be the
   real one, so the two boards share one markup.

   THE TWO CAPPED FIELDS TAKE THEIR CONTENT FROM THE BOARD (the caps-affordance
   round), so the stage near its caps is this stage and not a copy of it. The
   defaults are the canonical fixtures; `ComposeDetailsCaps` passes longer ones
   and the refusal that belongs to the surface, and `nextDisabled` is what a
   field over its cap does to the step. Nothing else about the stage moves.

   `words` IS THE SAME STAGE ON THE WORDS PATH (jakob 2026-10-02, curate 2):
   no media row, no describe row and no Description — a words post carries
   no description — and everything else as it stands here
   (`ComposeDetailsWords`). */
function ComposeDetailsBody({
  title = "Salt maps of the coast road",
  titleError,
  description = "Rubbings from three weekends at low tide. Paper against the salt crust.",
  descriptionError,
  nextDisabled = false,
  words = false,
  publishedOn,
}) {
  /* The element names are `ComposeDetails`'s calibration IDs (seam 002). They
     reach a built board only where the screen is registered (`NODE`); every
     other board this body stands on renders them stripped.

     `publishedOn` draws the already-published marker under the media row
     (copy-voice, *The already-published marker*; `ComposeDetailsReused`). */
  return (
    <>
      <WizardHeader title="Details" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 14, padding: "12px 24px 16px", overflow: "hidden" }}>
        {!words && (
          <>
            <PickedRow
              items={[{ src: "post-photo.jpg" }, { src: "inviter.jpg" }]}
              caption="2 pictures — the body"
              onManage={() => {}}
              node="mediaRow"
            />
            {publishedOn && <EditedMarker label={`Already in your post from ${publishedOn}.`} onInspect={() => {}} node="published" />}
            <DescribeCounter described={0} total={2} onDescribe={() => {}} node="describeRow" />
          </>
        )}

        <TextField label="Title" corner="Optional" cap={100} value={title} error={titleError} node="title" />

        {!words && <TextField label="Description" corner="Optional" rows={3} cap={500} value={description} error={descriptionError} node="description" />}

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-node="tags">
          <FieldLabel node="label">Tags</FieldLabel>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <TopicRemovable topic="fieldnotes" onEdit={() => {}} node="tag" />
            <TopicRemovable topic="coastroad" onEdit={() => {}} node="tag" />
          </div>
          <InlineAction size="sm" selfStart node="add">
            + Add a tag
          </InlineAction>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-node="references">
          <FieldLabel node="label">References</FieldLabel>
          <StagedReference
            kind="post"
            name="The long way home — @ada"
            sub="Post"
            src="post-photo.jpg"
            pair={{ pDirected: 0.1, pInterest: 0.1 }}
            onEdit={() => {}}
            node="stagedReference"
            nodeKey="1"
          />
          <InlineAction size="sm" selfStart node="add">
            + Cite something
          </InlineAction>
        </div>

        <div style={{ flex: 1 }} />

        <Button style={{ width: "100%" }} disabled={nextDisabled} node="next">
          Next
        </Button>
      </div>
    </>
  );
}

/* THE POST EDIT, whole — `EditCompose` itself, and what its acts sheet, its
   tag pair sheet and its picture manager stand on.

   THE BODY IS ALTERABLE (jakob's ruling, 2026-09-10). An edit carries the
   post's complete new content state, so the gallery is not a readout of what
   was published: the row opens the manager over THIS surface (`EditPicked`)
   and the add control takes more pictures, in the same words the composer
   and the comment edit use — the count of what is held, against the cap.

   THE LINE UNDER IT IS THE BLESSED ONE (copy-voice, *Editing a media post*),
   and this is the board it was written for: it says why no words field
   stands where the gallery is. It states the body's rule, not a lock — take
   the last picture away in the manager and the words field is what the edit
   becomes (`EditWords`). */
/* `unchanged` IS THE GUARD, AND THE GATE IS THE BATCH (the topic round,
   2026-09-14): an edit signs when its acts batch has something in it, never
   when the bytes happen to differ. A byte comparison would refuse an author who
   typed a word and took it back — and, worse, would accept one whose only
   change was whitespace the record does not carry. The batch already knows: it
   is what the acts sheet lists and what the footer counts, so the guard reads
   the number that was always there. */
/* A STAGED WITHDRAWAL, READ BACK WHERE THE THING STOOD, WITH ITS WAY BACK
   (jakob's ruling, the night batch 2026-10-01 — audit K5.3). A tag taken off a
   post, or a citation removed from it, is a record in the edit's batch, not an
   erasure: the chip or the row leaves its block, and this line stands under the
   block naming what goes. `Undo` unstages that one withdrawal — the chip or the
   row returns as it stood, and the acts card counts its records off again. One
   line per item, so each carries its own `Undo`.

   RE-PICKING A WITHDRAWN NAME IS THE SAME UNDO. Choosing `#coastroad` again in
   the tag picker, or the same post in the reference picker, unstages its
   withdrawal rather than staging a second, cancelling record: one staged act
   per name (behavior/TagPicker.md, behavior/ReferencePicker.md). */
/* A TAG THE SERVER REFUSES AT SIGN, ON AN EDIT (round 50, jakob 2026-11-17,
   his 19 as recommended; impl's seam 336). The seals' blessed line (copy-voice,
   *One staged act refused*): `This tag didn't land.` in the failure voice with
   `Remove it`, under the chips, no reason and never Retry; `Sign the edit`
   stays. `Remove it` unstages that pick, as the chip's × does. With more than
   one tag on the row the refused chip wears the error ring — the picker
   field's (`SearchBar`'s `error` outline) — so the reader sees which. The
   `tag` chip's `refused` draws it on `EditCompose` and `CommentEdit`; the
   ring rides a box-less wrapper, so at `landed` the row is drawn as before
   (`{{tagRing}}`, `{{tagRefusedShown}}`). MORE THAN ONE REFUSED TAG IS ONE
   LINE (jakob 2026-12-29, answers 147, point 7): `2 tags didn't land.` with
   `Remove them`, every refused chip ringed, the `tag` chip's `several`; a
   drawn copy, carrying no name. A ringed chip that leads its row stands in
   by the ring's 1px, which the scrolling box would cut. */
// The ring holds the pill to the row (`maxWidth`, `minWidth`), so a
// 128-character tag is cut with "…" inside it, its × kept (long-text audit).
const EDIT_TAG_RING = { display: "inline-flex", maxWidth: "100%", minWidth: 0, borderRadius: "var(--radius-full)", outline: "{{tagRing}}" };
function editTagRefusedLine(several = false) {
  return (
    <>
      <div style={{ display: "{{tagRefusedShown}}" }}>
        <UploadErrorLine message={SEAL_UNLANDED_TAG} onRemove={() => {}} node="refused" />
      </div>
      {several && (
        <div style={{ display: "{{tagSeveralShown}}" }}>
          <UploadErrorLine message="2 tags didn't land." several onRemove={() => {}} />
        </div>
      )}
    </>
  );
}

function WithdrawnLine({ name, node }) {
  return (
    <QuietNote node={node}>
      {/* A wrapping sentence: the tag or the handle in it is one unit
          (`nameInText`; jakob 2026-11-23, point 4). */}
      Withdrawn: <NameInText text={name} />{" "}
      <InlineAction size="sm" ariaLabel={`Undo withdrawing ${name}`} node={node && "undo"}>
        Undo
      </InlineAction>
    </QuietNote>
  );
}

/* What the post edit's References block holds withdrawn — another author's
   post the edit stops citing. Its removal stages `withdrawalCost` counter-records,
   and this one was revised upward past 1, so it stages two. */
const EDIT_WITHDRAWN_CITATION = `${REPLY_CITATION} — @juno`;

/* THE EDIT'S TWO CHIP-DRAWN CASES (jakob 2026-10-05, the 134 residue's 3a and
   3b), passed as `holes` by the edit boards themselves and by nothing drawn
   over them:
   - `{{liveShown}}` / `{{removedShown}}` — the standing citation as it
     stands, or with its target removed, wearing `KeptPicksReview`'s
     removed-mark face (`StagedReference`'s `removed`): the tile empty,
     `Removed by its author` in the name's place, the pair and both controls
     kept. It still stands, so the count does not move.
   - `{{gateShown}}` — the edit took new pictures and they are still going up:
     the seal's gate over the foot (`UploadStatusLine`), `Sign the edit`
     drawn at rest and enabled.
   `EditCompose` alone adds the 136 round's two (jakob 2026-10-05) —
   `EditComposeBody` turns the helpers' `faultHoles` on with its `holes`, and
   `CommentEditBody` never does:
   - an upload running (`{{rowUploadingShown}}`): the second tile's ring;
   - an upload failed (`{{rowShown}}` / `{{rowFailedShown}}`,
     `{{errorShown}}`, `{{gateFailedShown}}`, `{{signFailedShown}}`): the
     compose media row's failure — the tile marked, `UploadErrorLine` under
     the row with `Retry · Remove it` — with the gate's fault reading over the
     foot and `Sign the edit` disabled;
   - the signing past 5s (`{{footQuietShown}}` / `{{footSlowShown}}`,
     `{{signRestShown}}`, `{{signBusyShown}}`): `ActsFooter`'s slow subline
     under the count, and `Sign the edit` reading `Signing the edit…`.
   `RefPairEdit` passes `targetHoles` alone: the standing citation's two
   faces, the sheet over it naming the same one. The acts sheets pass
   `tagHoles` alone: the edit under them after part of it landed. */
/* THE EDITS' NAMES (seam 248): `postEdit` and `commentEdit` register these
   bodies, and every other board they stand on renders them stripped. Where a
   board's chip draws an element once per value, each copy is marked with its
   chip and value (`chipCopy`), so the element keeps one path, keyed by the
   value — `Sign the edit` under the `signing` chip's `none` and `slow` and the
   `upload` chip's `failed`. The marks ride only with `holes`, the boards that
   draw the chips; a copy is never marked on a board that draws one state. */
const chipCopy = (chip, value) => ({ "data-node-chip": chip, "data-node-key": value });

function EditCitationRow({ holes, removedProps, ...props }) {
  const row = { ...props, node: "stagedReference", nodeKey: "1" };
  if (!holes) return <StagedReference {...row} />;
  return (
    <>
      <div style={{ display: "{{liveShown}}" }} {...chipCopy("target", "live")}>
        <StagedReference {...row} />
      </div>
      <div style={{ display: "{{removedShown}}" }} {...chipCopy("target", "removed")}>
        <StagedReference {...row} {...removedProps} removed="Removed by its author" />
      </div>
      {/* `moderated` (jakob 2026-12-03, question 74 (a)): a passed proposal
          removed the target; the platform's mark wraps and the row grows. */}
      <div style={{ display: "{{moderatedShown}}" }} {...chipCopy("target", "moderated")}>
        <StagedReference {...row} {...removedProps} removed="Removed under the platform's rules" />
      </div>
    </>
  );
}

function EditGate({ holes, faultHoles, done, total }) {
  if (!holes) return null;
  if (!faultHoles) {
    return (
      <div style={{ display: "{{gateShown}}" }}>
        <UploadStatusLine done={done} total={total} node="gate" />
      </div>
    );
  }
  return (
    <>
      <div style={{ display: "{{gateShown}}" }} {...chipCopy("upload", "uploading")}>
        <UploadStatusLine done={done} total={total} node="gate" />
      </div>
      <div style={{ display: "{{gateFailedShown}}" }} {...chipCopy("upload", "failed")}>
        <UploadStatusLine failed message="{{editGateFaultMessage}}" onRetry={() => {}} node="gate" />
      </div>
      <div style={{ display: "{{gateRefusedShown}}" }} {...chipCopy("upload", "refused")}>
        <UploadStatusLine refused node="gate" />
      </div>
    </>
  );
}

/* The post edit's picked row, and with `faultHoles` its two upload readings:
   at `uploading` the second picture — the one still going up — wears the
   compose row's ring on its tile (jakob 2026-10-05, the residue's 1: the
   edit's row is the compose row), and at `failed` it is marked on its tile,
   the compose rule's line under the row. */
const EDIT_PICTURES = [{ src: "post-photo.jpg" }, { src: "inviter.jpg" }];

function EditPickedRow({ faultHoles }) {
  const row = (items) => <PickedRow items={items} caption="2 pictures — the body" onManage={() => {}} node="mediaRow" />;
  if (!faultHoles) return row(EDIT_PICTURES);
  return (
    <>
      <div style={{ display: "{{rowShown}}" }} {...chipCopy("upload", "none")}>{row(EDIT_PICTURES)}</div>
      <div style={{ display: "{{rowUploadingShown}}" }} {...chipCopy("upload", "uploading")}>{row([EDIT_PICTURES[0], { ...EDIT_PICTURES[1], progress: 0.55 }])}</div>
      <div style={{ display: "{{rowFailedShown}}" }} {...chipCopy("upload", "failed")}>{row([EDIT_PICTURES[0], { ...EDIT_PICTURES[1], failed: true }])}</div>
      <div style={{ display: "{{errorShown}}" }}>
        <UploadErrorLine message="{{editRowFaultMessage}}" onRetry={() => {}} onRemove={() => {}} node="uploadError" />
      </div>
      {/* `refused` (round 51 act 2, jakob 2026-11-17, B3): the server refused
          the picture — the tile marked as at `failed`, the row's line with
          `Remove it` alone; the line is a drawn copy and carries no name. */}
      <div style={{ display: "{{rowRefusedShown}}" }} {...chipCopy("upload", "refused")}>{row([EDIT_PICTURES[0], { ...EDIT_PICTURES[1], failed: true }])}</div>
      <div style={{ display: "{{rowRefusedShown}}" }}>
        <UploadErrorLine onRemove={() => {}} />
      </div>
      {/* `recrop-failed` (round 53 act 2, jakob 2026-11-17, B2 = (b)): the
          first picture, which the post already carries, was re-framed in the
          crop and its new cut-out did not upload. Its tile is marked; the
          line offers `Retry · Undo`, never `Remove it` — `Undo` drops the
          re-crop and the published picture stands. The gate and the commit
          read as at `failed`. The line is a drawn copy and carries no name,
          as the refused line. */}
      <div style={{ display: "{{rowRecropShown}}" }} {...chipCopy("upload", "recrop-failed")}>{row([{ ...EDIT_PICTURES[0], failed: true }, EDIT_PICTURES[1]])}</div>
      <div style={{ display: "{{rowRecropShown}}" }}>
        <UploadErrorLine onRetry={() => {}} onUndo={() => {}} />
      </div>
    </>
  );
}

/* The post edit's foot, its two slots kept as two children so the boards that
   draw no chip render exactly as before: the count, and `Sign the edit`. With
   `faultHoles` the count also draws the slow subline under it, and the commit
   its in-flight and failed readings. The footer's wrappers are flex columns,
   so the line's button stretches as it does standing alone. The count's two
   copies are the `signing` chip's; `Sign the edit`'s rest and in-flight
   copies are the `signing` chip's too, its disabled copy the `upload` chip's
   `failed`, which overrides a slow signing (the board's VALS). */
/* `left` is what is left to sign on a board that draws an edit landed in part
   without the chips (`DiscardConfirm`). */
function editFootCount({ unchanged, faultHoles, left = 5 }) {
  if (!faultHoles) return <ActsFooter count={unchanged ? 0 : left} node="acts" />;
  return (
    <>
      <div style={{ display: "{{footQuietShown}}", flexDirection: "column" }} {...chipCopy("signing", "none")}>
        <ActsFooter count={5} node="acts" />
      </div>
      <div style={{ display: "{{footSlowShown}}", flexDirection: "column" }} {...chipCopy("signing", "slow")}>
        <ActsFooter count={5} subline={SEAL_SLOW_LINE} node="acts" />
      </div>
      {editFootPart()}
      <EditSettlingLine />
      <EditElsewhereLine />
    </>
  );
}

/* AN EDIT OPENED SOMEWHERE ELSE (jakob 2026-12-03, question 45): the open
   edit the server dropped, unsigned, because the same edit was prepared in
   another tab or on another device. The settling line's shape, in the
   footer's place and its quiet voice, announced as a status; `Sign the edit`
   stands inert beside it (the settling copy), and the fields keep what was
   typed for copying. The `opened` chip of `EditCompose` and `CommentEdit`
   draws it; named
   `elsewhere` and its `line`. */
function EditElsewhereLine() {
  return (
    <div role="status" style={{ display: "{{elsewhereShown}}", alignItems: "center", justifyContent: "center" }} data-node="elsewhere">
      <QuietNote node="line">This edit was opened somewhere else. It can't be signed from here, but your text stays to copy.</QuietNote>
    </div>
  );
}

/* ONE EDIT IN FLIGHT (round 77; jakob 2026-11-30, 21: "one edit or profile
   change in flight, the line `Your last change is still settling.` with
   `Save` dimmed"). `ProfileEdit`'s `settling`, mirrored: the edit opened
   while the last edit of this post or comment has not landed keeps `Sign the
   edit` visible and inert, and the line stands in the place the footer's
   `Nothing to sign yet` takes (`EditComposeUnchanged`), in its quiet voice,
   announced as a status — never the bug notice. The edit's `Withdrawn:`
   lines stand while it is held, as in every state (jakob 2026-12-04,
   question 24; `EditCompose.md`). The `last` chip's `settling` draws
   it on `EditCompose` and `CommentEdit`; named `settling` and its `line`, as
   the profile's. */
function EditSettlingLine() {
  return (
    <div role="status" style={{ display: "{{settlingShown}}", alignItems: "center", justifyContent: "center" }} data-node="settling">
      <QuietNote node="line">Your last change is still settling.</QuietNote>
    </div>
  );
}

/* The withdrawn line's wrapper on the boards that draw the `last` chip,
   shown at every value: the lines stay while the edit is held (jakob
   2026-12-04, question 24). A withdrawal that landed while the rest of its
   edit did not has nothing left to undo, so its line is gone (`part`). */
function editWithdrawn(holes, line) {
  return holes ? <div style={{ display: "{{withdrawnShown}}" }}>{line}</div> : line;
}

/* AN EDIT THAT LANDED IN PART (jakob 2026-12-28, G): the footer counts only
   what is left. The `part` chip of `EditCompose` and `CommentEdit` draws it, a
   drawn copy carrying no name. `both-refused` leaves two, the tag and the
   edit's own record; the `tag` chip's `several`, and `CommentEdit`'s `refused`,
   stage one act more than the board at rest (jakob 2026-12-29, answers 147, points 7 and 8). */
function editFootPart() {
  return [["footPartShown", 1], ["footBothShown", 2], ["footSeveralShown", 6]].map(([hole, count]) => (
    <div key={hole} style={{ display: `{{${hole}}}`, flexDirection: "column" }}>
      <ActsFooter count={count} />
    </div>
  ));
}

function editFootSign({ unchanged, faultHoles }) {
  if (!faultHoles) return <Button style={{ width: "100%" }} disabled={unchanged} node="sign">Sign the edit</Button>;
  return (
    <>
      <div style={{ display: "{{signRestShown}}" }} {...chipCopy("signing", "none")}>
        <Button style={{ width: "100%" }} node="sign">Sign the edit</Button>
      </div>
      <div style={{ display: "{{signBusyShown}}" }} {...chipCopy("signing", "slow")}>
        <Button style={{ width: "100%" }} busy busyLabel="Signing the edit…" node="sign">Sign the edit</Button>
      </div>
      <div style={{ display: "{{signFailedShown}}" }} {...chipCopy("upload", "failed")}>
        <Button style={{ width: "100%" }} disabled node="sign">Sign the edit</Button>
      </div>
      <div style={{ display: "{{signRefusedShown}}" }} {...chipCopy("upload", "refused")}>
        <Button style={{ width: "100%" }} disabled node="sign">Sign the edit</Button>
      </div>
      {/* `last` = settling (round 77) and `opened` = elsewhere (jakob
          2026-12-03, question 45): the commit visible and inert, one copy per
          chip, each keyed by its own chip's value (jakob 2026-12-04,
          question 23). */}
      <div style={{ display: "{{signSettlingShown}}" }} {...chipCopy("last", "settling")}>
        <Button style={{ width: "100%" }} disabled node="sign">Sign the edit</Button>
      </div>
      <div style={{ display: "{{signElsewhereShown}}" }} {...chipCopy("opened", "elsewhere")}>
        <Button style={{ width: "100%" }} disabled node="sign">Sign the edit</Button>
      </div>
    </>
  );
}

/* THE EDIT'S FAULT, IN THE COMMIT'S PLACE (round 51; jakob 2026-11-17, impl
   348: one rule for a refused or failed act). The edit is the seal's host
   kind, so a signing that fails takes the seal's shape (`NetworkError`): the
   line stands where `Sign the edit` stood, in its code's words — no answer
   `That didn't send. Try again.`, an answered refusal `That didn't go
   through. Try again.` — and an outlined `Retry` under it asks the same
   signing again. Everything above the foot reads back unchanged, and the
   acts count stays over the line: it is the edit's read-back of the batch,
   the acts card's part on a seal. NO `Back` UNDER `Retry`: the seal draws
   one because its foot's pair at rest is commit-and-back, and the fault
   keeps the way back the surface had; an edit's foot at rest is the count
   and the commit alone, its way back the header's arrow and X, which the
   fault leaves where they are. The `fault` chip draws it on `EditCompose`
   and `CommentEdit`, keyed by the answer. */
/* `no-word-back` (jakob 2026-11-30, 18a + 20; `EditCompose` alone draws it):
   the edit's approval got no word back, so it may or may not be taken — the
   line `Can't reach the server — this may or may not have gone through.`
   over the same outlined `Retry`, which asks the server first, the fields
   locked as while it signs and the X named `Close`. */
const EDIT_FAULT_LINES = {
  unsent: "That didn't send. Try again.",
  refused: "That didn't go through. Try again.",
  "no-word-back": "Can't reach the server — this may or may not have gone through.",
};
/* `bug` (round 74, seam 508 and 510; `EditCompose` and `CommentEdit` draw
   it): a refusal naming one staged act whose target landed — a bug the
   picking stage should have stopped. `SealFaultBug`'s notice takes the
   commit's place, as the sidecars rule, with `Try again` in it and `Report a
   problem` and `Discard the edit` under it, the count kept above. Named as
   the fault's other values are, `fault` keyed by the answer, the panel its
   `notice` (`title`, `body`, `retry`), then `report` and `discard`: the
   names builds already show it under. */
const EDIT_FAULT_HOLES = { unsent: "Unsent", refused: "Refused", "no-word-back": "NoWordBack", bug: "Bug" };

function editFault(answers = ["unsent", "refused"]) {
  return answers.map((answer) => [answer, EDIT_FAULT_LINES[answer]]).map(([answer, line]) =>
    answer === "bug" ? (
      <div key={answer} style={{ display: `{{fault${EDIT_FAULT_HOLES[answer]}Shown}}`, flexDirection: "column" }} {...chipCopy("fault", answer)}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }} data-node="fault">
          <NoticePanel title={SEAL_BUG_TITLE} node="notice">
            <NoticeLine node="body">{SEAL_BUG_FACT}</NoticeLine>
            <Button variant="inverse" style={{ width: "100%" }} node="retry">Try again</Button>
          </NoticePanel>
          <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
            <Button variant="text" style={{ width: "100%" }} node="report">Report a problem</Button>
            <Button variant="text" style={{ width: "100%" }} node="discard">Discard the edit</Button>
          </div>
        </div>
      </div>
    ) : (
      <div key={answer} style={{ display: `{{fault${EDIT_FAULT_HOLES[answer]}Shown}}`, flexDirection: "column" }} {...chipCopy("fault", answer)}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }} data-node="fault">
          <TransportError message={line} />
          <Button variant="outline" style={{ width: "100%" }} node="retry">
            Retry
          </Button>
        </div>
      </div>
    ),
  );
}

/* THE POST EDIT'S BACKING ROW (jakob 2026-10-16, PR-101). An edit is an
   ordinary-role Publish toward the post — the family that minted it — so it
   carries the same one free parameter, the author's backing, and the row
   reads one number: where the backing stands with the edit. The edit's own
   record is a pick added to the bundle — 0.00 by default, which changes
   nothing — so at rest the row reads the backing as it stands, and after a
   Set on `EditPad` it reads the backing after. The record rides the edit
   itself, so it adds no act to the batch. It stands under the License row,
   the seal's order. The fixture's backing is the one the post was published
   with, the compose default +0.10. */
const EDIT_BACKING = 0.1;

function EditBackingRow() {
  return <FactRow label="Your backing" value={<AttachmentReadout pDirected={EDIT_BACKING} node="value" />} action="Adjust" node="backing" />;
}

/* The license row's lock, named `lock` where the row is named. */
function LockedLicenseRow() {
  return (
    <FactRow
      label="License"
      value="Public domain"
      action={
        <span style={{ color: "var(--text-secondary)", display: "inline-flex" }} aria-label="The license never changes" data-node="lock">
          <Icon name="lock" size={16} />
        </span>
      }
      node="license"
    />
  );
}

function EditComposeBody({ unchanged = false, holes = false, targetHoles = holes, tagHoles = holes, left } = {}) {
  return (
    <>
      {/* From the press on Sign the edit the X and the arrow only close the
          edit and the edit goes on (round 37): the X is named `Close` while it
          signs — `EditCompose`'s `signing` chip — and the wait and the answer
          stand on the edited card (`SigningAfterClose`). */}
      <WizardHeader title="Edit post" leaveLabel="Leave — the edit is discarded" help="Editing" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 14, padding: "12px 24px 16px", overflow: "hidden" }}>
        {/* The fields scroll under the pinned foot, the wizard reading: a
            form taller than the phone runs on under it, and the foot stays
            whole. */}
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 14, overflow: "hidden" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-node="body">
            <EditPickedRow faultHoles={holes} />
            <InlineAction size="sm" selfStart node="add">+ Add pictures · 2 of 10</InlineAction>
            <QuietNote node="rule">A post&apos;s body is words or media, never both.</QuietNote>
          </div>

          <TextField label="Title" corner="Optional" cap={100} value="Salt maps of the coast road" node="title" />

          <TextField
            label="Description"
            corner="Optional"
            rows={2}
            cap={500}
            value="Rubbings from three weekends at low tide. Paper against the salt crust."
            node="description"
          />

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-node="tags">
            <FieldLabel node="label">Tags</FieldLabel>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <TopicRemovable topic="fieldnotes" onEdit={() => {}} node="tag" />
              {tagHoles ? (
                <span style={EDIT_TAG_RING}>
                  <TopicRemovable topic="saltmaps" onEdit={() => {}} node="tag" />
                </span>
              ) : (
                <TopicRemovable topic="saltmaps" onEdit={() => {}} node="tag" />
              )}
              {holes && (
                <span style={{ ...EDIT_TAG_RING, display: "{{tagThirdShown}}", marginLeft: 1 }}>
                  <TopicRemovable topic="tidemarket" onEdit={() => {}} node="tag" />
                </span>
              )}
            </div>
            {tagHoles && editTagRefusedLine(holes)}
            <InlineAction size="sm" selfStart node="add">+ Add a tag</InlineAction>
            {!unchanged && editWithdrawn(tagHoles, <WithdrawnLine name="#coastroad" node="withdrawn" />)}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-node="references">
            <FieldLabel node="label">References</FieldLabel>
            {/* The composer's whole staged form, as `ComposeDetails` draws it:
                the kind under the name, and the pair the citation signs. An edit
                stages the same citation a first draft does, so it shows back the
                same facts. The row opens `RefPairEdit` — the citation already
                stands, so its pick adds a record — and its × withdraws it. */}
            <EditCitationRow
              holes={targetHoles}
              removedProps={{ src: undefined }}
              kind="post"
              name="The long way home — @ada"
              sub="Post"
              src="post-photo.jpg"
              pair={{ pDirected: 0.1, pInterest: 0.1 }}
              onEdit={() => {}}
            />
            <InlineAction size="sm" selfStart node="add">+ Cite something</InlineAction>
            {!unchanged && editWithdrawn(tagHoles, <WithdrawnLine name={EDIT_WITHDRAWN_CITATION} node="withdrawn" />)}
          </div>

          <div style={{ display: "flex", flexDirection: "column" }} data-node="facts">
            <LockedLicenseRow />
            <EditBackingRow />
            <FactRow label="Sensitive" value="Not marked" action="Mark" last node="sensitive" />
          </div>
        </div>

        {/* Five things: the edit, #saltmaps added, #coastroad withdrawn, and the
            citation's withdrawal at its two counter-records (`EditActs`). */}
        <EditGate holes={holes} faultHoles={holes} done={1} total={2} />
        {editFootCount({ unchanged, faultHoles: holes, left })}
        {editFootSign({ unchanged, faultHoles: holes })}
        {holes && editFault(["unsent", "refused", "no-word-back", "bug"])}
      </div>
    </>
  );
}

/* THE COMMENT EDIT, whole — `CommentEdit` itself, and what its acts sheet
   stands on. It is `EditComposeBody` at comment scale (backlog 126, jakob
   2026-10-02: "same semantics at comment scale"): the comment's own anatomy —
   the words, the square pictures, the tags, the citations, the locked
   license — carrying the post edit's withdrawal package unchanged.

   ITS CITATIONS STAND AS ROWS, each opening `RefPairEdit` — the same sheet the
   post edit's rows open, a master at both scales as `TagPad` already is — and
   each with the × that withdraws it. A tag or citation taken off leaves a
   `Withdrawn:` line under its block with its `Undo` (`WithdrawnLine`), the
   tag's withdrawal one record and the citation's its `withdrawalCost`
   counter-records: the one withdrawn here was revised past 1 and stages two,
   so the foot reads five. Sign is the confirmation; no dialog asks again.

   THE FIELDS SCROLL UNDER THE PINNED FOOT, the post edit's reading: a comment
   with its citations drawn runs taller than the phone.

   `bodyChip` IS `CommentEdit`'s `body` chip (round 30, jakob 2026-11-11, Q14:
   "draw it"): at `words` the comment holds words alone, so the media block
   draws only its add row, `+ Add pictures or a video` — the reply composer's
   own row under its words (`ReplyComposeBody`), since a comment holds words,
   pictures or one video (jakob 2026-11-10). The block's label, thumbnail and
   describe row stand only while a picture does; the add row stays the one
   `pictures.add`, its words a hole. */
function CommentEditBody({ holes = false, bodyChip = false, tagHoles = holes, left = 5 } = {}) {
  const shown = (hole) => (bodyChip ? `{{${hole}}}` : "flex");
  return (
    <>
      {/* From the press on Sign the edit the X and the arrow only close the
          edit and the edit goes on (round 37): the X is named `Close` and the
          commit reads `Signing the edit…` past 200ms — `CommentEdit`'s
          `signing` chip — and the wait and the answer stand on the edited
          card in the thread (`SigningAfterClose`). */}
      <WizardHeader title="Edit comment" leaveLabel="Leave — the edit is discarded" help="Editing" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 14, padding: "12px 24px 16px", overflow: "hidden" }}>
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 14, overflow: "hidden" }}>
          {/* The line names the POST, a reply's as a top-level comment's, on
              every host (jakob 2026-11-13, N5); a post that was removed is
              named as the comment card names it, `@ada's removed post`
              (jakob 2026-11-17) — `CommentEdit`'s `post` chip. */}
          {bodyChip ? (
            <>
              <div style={{ display: "{{postLiveShown}}" }} data-node-chip="post" data-node-key="live">
                <QuietNote node="target">Your comment on "The long way home".</QuietNote>
              </div>
              <div style={{ display: "{{postRemovedShown}}" }} data-node-chip="post" data-node-key="removed">
                <QuietNote node="target">Your comment on @ada's removed post.</QuietNote>
              </div>
              {/* A deleted account's post (round 61; the pointer rule blessed
                  2026-11-19): kept, it keeps its title — its stand-in here —
                  and the line, which prints no handle, reads as for any post;
                  swept, it is named by kind and `a deleted account`. */}
              <div style={{ display: "{{postDeletedShown}}" }} data-node-chip="post" data-node-key="deleted">
                <QuietNote node="target">Your comment on "Three mornings on the wall…".</QuietNote>
              </div>
              <div style={{ display: "{{postSweptShown}}" }} data-node-chip="post" data-node-key="swept">
                <QuietNote node="target">Your comment on a deleted account's removed post.</QuietNote>
              </div>
            </>
          ) : (
            <QuietNote node="target">Your comment on "The long way home".</QuietNote>
          )}

          <TextField label="Words" rows={3} cap={2000} value="The glovebox camera earns its keep. This is the print from 2019 that almost catches it." node="words" />

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-node="pictures">
            <div style={{ display: shown("picturesShown"), flexDirection: "column" }}>
              <FieldLabel node="label">Pictures</FieldLabel>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ display: shown("picturesShown") }}>
                {holes ? (
                  <>
                    <span style={{ display: "{{thumbRestShown}}" }}>
                      <MediaThumb src="comment-camera.jpg" alt="A person holding a film camera" size={56} onRemove={() => {}} node="thumb" nodeKey="1" />
                    </span>
                    {/* The `upload` chip's `recrop-failed` (round 53 act 2):
                        the comment's own picture, re-framed, its new square
                        not uploaded — the tile marked, a drawn copy. */}
                    <span style={{ display: "{{thumbRecropShown}}" }}>
                      <MediaThumb src="comment-camera.jpg" alt="A person holding a film camera" size={56} failed onRemove={() => {}} />
                    </span>
                  </>
                ) : (
                  <MediaThumb src="comment-camera.jpg" alt="A person holding a film camera" size={56} onRemove={() => {}} node="thumb" nodeKey="1" />
                )}
              </div>
              <InlineAction size="sm" node="add">{bodyChip ? "{{addLabel}}" : "+ Add pictures · 1 of 4"}</InlineAction>
            </div>
            {/* THE CROP DOOR (round 53 act 2, jakob 2026-11-17, B1 = (b)):
                `Crop the pictures` directly above the describe door, in its
                own pattern — the small inline action at the label-small
                line — and by its rule: the same words for one picture as for
                four, and no door when the comment holds words alone. It opens
                `ReplyCrop` (`opener` = edit) with every picture of the
                comment in the strip; the thumbnails stay what they are. */}
            {holes && (
              <div style={{ display: "{{thumbRecropShown}}" }}>
                <UploadErrorLine onRetry={() => {}} onUndo={() => {}} />
              </div>
            )}
            <div style={{ display: shown("picturesShown"), flexDirection: "column" }}>
              <p style={{ margin: 0, fontSize: "var(--text-label-small)", fontWeight: "var(--text-label-small--font-weight)", lineHeight: "var(--text-label-small--line-height)", letterSpacing: "var(--text-label-small--letter-spacing)" }}>
                <InlineAction size="sm" onClick={() => {}} style={{ fontSize: "inherit", lineHeight: "inherit" }} node="crop">
                  Crop the pictures
                </InlineAction>
              </p>
            </div>
            <div style={{ display: shown("picturesShown"), flexDirection: "column" }}>
              <DescribeCounter described={1} total={1} onDescribe={() => {}} node="describeRow" />
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-node="tags">
            <FieldLabel node="label">Tags</FieldLabel>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {holes ? (
                <span style={{ ...EDIT_TAG_RING, outline: "{{tagFirstRing}}", marginLeft: "{{tagFirstInset}}" }}>
                  <TopicRemovable topic="glovebox" onEdit={() => {}} node="tag" />
                </span>
              ) : (
                <TopicRemovable topic="glovebox" onEdit={() => {}} node="tag" />
              )}
              {tagHoles && (
                <span style={{ ...EDIT_TAG_RING, display: "{{tagSecondShown}}" }}>
                  <TopicRemovable topic="saltmaps" onEdit={() => {}} node="tag" />
                </span>
              )}
            </div>
            {tagHoles && editTagRefusedLine(holes)}
            <InlineAction size="sm" selfStart node="add">+ Add a tag</InlineAction>
            {editWithdrawn(tagHoles, <WithdrawnLine name="#coastroad" node="withdrawn" />)}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-node="references">
            <FieldLabel node="label">References</FieldLabel>
            <EditCitationRow
              holes={holes}
              removedProps={{ src: undefined }}
              kind="post"
              name="Sunday at the tide market — @mira"
              sub="Post"
              src="gallery-market.jpg"
              pair={{ pDirected: 0.1, pInterest: 0.1 }}
              onEdit={() => {}}
            />
            <InlineAction size="sm" selfStart node="add">+ Cite something</InlineAction>
            {editWithdrawn(tagHoles, <WithdrawnLine name={EDIT_WITHDRAWN_CITATION} node="withdrawn" />)}
          </div>

          <div style={{ display: "flex", flexDirection: "column" }} data-node="facts">
            <LockedLicenseRow />
            <FactRow label="Sensitive" value="Not marked" action="Mark" last node="sensitive" />
          </div>
        </div>

        {/* Five things: the edit, #glovebox added, #coastroad withdrawn, and the
            citation's withdrawal at its two counter-records (`CommentEditActs`). */}
        <EditGate holes={holes} done={0} total={1} />
        {/* `recrop-failed`: the gate's fault reading and the commit disabled,
            as the post edit's `failed` — drawn copies, carrying no name. */}
        {holes && (
          <div style={{ display: "{{thumbRecropShown}}" }}>
            <UploadStatusLine failed onRetry={() => {}} />
          </div>
        )}
        {holes ? (
          <>
            <div style={{ display: "{{footShown}}", flexDirection: "column" }}>
              <ActsFooter count={5} node="acts" />
            </div>
            {editFootPart()}
            <EditSettlingLine />
            <EditElsewhereLine />
          </>
        ) : (
          <ActsFooter count={left} node="acts" />
        )}
        {holes ? (
          <>
            <div style={{ display: "{{signRestShown}}" }}>
              <Button style={{ width: "100%" }} node="sign">Sign the edit</Button>
            </div>
            {/* `last` = settling (round 77): the commit visible and inert,
                named `sign` under the `last` chip's value (round 83, part c;
                seam 566, #798) — the path carried no key rule here, so the
                copy joins it without moving a registered name. */}
            {/* The one inert copy: `opened` = `elsewhere` shows it too, so the
                registered `sign` keeps its key, the `last` chip's value. */}
            <div style={{ display: "{{signSettlingShown}}" }} {...chipCopy("last", "settling")}>
              <Button style={{ width: "100%" }} disabled node="sign">Sign the edit</Button>
            </div>
            <div style={{ display: "{{signBusyShown}}" }}>
              <Button style={{ width: "100%" }} busy busyLabel="Signing the edit…">Sign the edit</Button>
            </div>
            <div style={{ display: "{{signRecropShown}}" }}>
              <Button style={{ width: "100%" }} disabled>Sign the edit</Button>
            </div>
            {editFault(["unsent", "refused", "bug"])}
          </>
        ) : (
          <Button style={{ width: "100%" }} node="sign">Sign the edit</Button>
        )}
      </div>
    </>
  );
}

/* The comment sheet's composer foot: your face, and the field-shaped door
   that opens a comment. Every sheet of comments carries it, so it is
   written once.

   THE FOOT IS A DOOR, NOT AN EDITOR (the comments-sheet round, readme §13;
   held against the growth law in the foot ruling, 2026-09-22). The tap
   lands in the full-focus composer — draft, media, and the signing ceremony
   live there, and a lighter comment path split off from that ceremony is a
   product the tree does not draw. Nothing is ever typed here, so the growth
   law does not reach this field: it is drawn at its single line and stays
   there. Whether the foot ever goes live is the chats round's question — a
   chat is an inline signed send, and this foot inherits whatever that round
   designs.

   AN APPLICANT'S FOOT IS LOCKED, NOT GONE (jakob 2026-10-02; auth.md's locked
   look): the door stands visibly inactive at the disabled opacity and stays
   tappable, the tap answering `You can comment once you're in.` `fieldOpacity`
   carries it — `ReplyEntry`'s reader chip passes the applicant's reading.

   THE FACE IS THE READER'S: @sol, the member, and — where a reader chip passes
   the `shown` holes — @juno, the canvas's applicant, in the applicant's
   reading.

   IT IS A BUTTON IN THE FIELD'S SHAPE (the K13 round). Since nothing is typed
   here, a real text area would announce "edit text" and flash the keyboard
   on its way to the composer. So the door is a `button` named by its words,
   `Add a comment`, drawn exactly as `TextField` draws a one-line field — the
   label above, the empty 1px box under it — with the state layer and focus
   ring every pressable carries, and no cap: there is nothing here to count.

   REGISTERED under the sheet that holds it (round 48, seam 320-4): the row is
   `foot`, as every sheet's foot is (`filterSheet.foot`), and the door
   `foot.addComment` — `postDetail.threadSheet.foot.addComment` wherever the
   thread is raised. The faces stay unnamed. */
const FOOT_LABEL = {
  fontSize: "var(--text-label-large)",
  lineHeight: "var(--text-label-large--line-height)",
  letterSpacing: "var(--text-label-large--letter-spacing)",
  fontWeight: "var(--text-label-large--font-weight)",
};
const FOOT_BOX = {
  display: "block",
  boxSizing: "border-box",
  width: "100%",
  height: "calc(var(--text-body-large--line-height) + 18px)",
  borderRadius: "var(--radius-extra-small)",
  border: "1px solid var(--border-field)",
};
function CommentComposerFoot({ fieldOpacity, shown, node }) {
  return (
    <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 12, padding: "12px 16px 0", borderTop: "1px solid var(--border-hairline)" }} data-node={node}>
      {shown ? (
        <>
          <span style={{ display: shown.member }}>
            <MonogramAvatar name="Sol Ferreira" />
          </span>
          <span style={{ display: shown.applicant }}>
            <MonogramAvatar name="Juno Baptiste" />
          </span>
          {shown.guest && (
            /* A guest reads through the borrowed view, so the foot wears its
               face, as the guest band does (jakob 2026-11-17, 18). */
            <span style={{ display: shown.guest }}>
              <MonogramAvatar name="Mira Voss" src="inviter.jpg" />
            </span>
          )}
        </>
      ) : (
        <MonogramAvatar name="Sol Ferreira" />
      )}
      <div style={{ flex: 1, opacity: fieldOpacity }}>
        <button
          type="button"
          className="cg-state cg-focus"
          style={{ display: "flex", flexDirection: "column", gap: "var(--space-1)", width: "100%", border: 0, background: "none", padding: 0, margin: 0, borderRadius: "var(--radius-extra-small)", fontFamily: "var(--font-sans)", color: "var(--on-surface)", textAlign: "left", cursor: "pointer" }}
          data-node={node && "addComment"}
        >
          <span style={FOOT_LABEL}>Add a comment</span>
          <span aria-hidden="true" style={FOOT_BOX} />
        </button>
      </div>
    </div>
  );
}

/* The comments sheet itself — the sheet, its title, the list the comments
   stand in, and the composer at its foot. It is BOARD GLUE, not a master: the
   readme's rule is that a shape reused across PRODUCTS becomes a component,
   and this one is reused across BOARDS of one surface. Every board that opens
   comments draws the same frame and differs only in the cards inside it, so
   the cards are the children and the frame is written once. */
/* THE SHEET TAKES THE TALLEST CLASS — `tallest`, the 72px sliver below the safe
   area, which is the ceiling every sheet is held under and this one is pinned at.
   A thread is the one surface with a list to read and a field to write in at
   once, so the surface owns the height and the list scrolls inside it; the
   composer's own growth comes out of that list (`CommentComposerFoot`). */
/* `scrolledBy` DRAWS A SHEET THE READER HAD ALREADY MOVED (the reply-return
   ruling, readme §13): the list carries a zero-height first item with a
   negative top margin, so every comment after it rides up by that much and the
   list's own `overflow: hidden` cuts what leaves at the top. The list's gap
   sits between that item and the first comment, so the margin carries it too —
   the number a board passes is the pixels of scroll, not the pixels of
   margin. */
const COMMENTS_GAP = 12;

function CommentsSheet({ children, scrolledBy = 0, footOpacity, shown, node }) {
  return (
    <BottomSheet open tallest ariaLabel="Comments" node={node}>
      <SheetTitle node={node && "title"}>Comments</SheetTitle>
      <ul style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", gap: COMMENTS_GAP, margin: 0, padding: "0 16px", listStyle: "none" }}>
        {scrolledBy > 0 && <li aria-hidden="true" style={{ flex: "none", height: 0, marginTop: -(scrolledBy + COMMENTS_GAP) }} />}
        {children}
      </ul>
      <CommentComposerFoot fieldOpacity={footOpacity} shown={shown} node={node && "foot"} />
    </BottomSheet>
  );
}

/* What @tobias's two collapsed replies are, once a landing expands them. They
   live beside the thread rather than inside the collapsed board, because the
   collapsed board counts them and never draws them — and a count drawn beside
   a list it disagreed with is the defect this canvas keeps closing. */
const TOBIAS_REPLIES = [
  {
    id: "t1",
    author: ADA,
    content: "The glovebox is the whole trick. Mine lives in the door pocket.",
    timestamp: "35m",
    onReply: () => {},
    license: { attribution: 0, provenance: 0 },
    menuItems: readerCommentCardMenu("ada"),
  },
  {
    id: "t2",
    author: MIRA,
    content: "@tobias It is the bend that does it, not the light. Prove me wrong.",
    timestamp: "28m",
    onReply: () => {},
    license: { attribution: 0, provenance: 0 },
    menuItems: readerCommentCardMenu("mira"),
  },
];

/* `landed` is the state a signed reply returns into (readme §13, the
   reply-return ruling): the parent's collapsed count has become its replies,
   and the reply just signed sits in `CommentCard`'s reserved `children` slot —
   the slot the composer stood in, which is why the words land where the reader
   left them.

   THE THREAD'S ORDER IS THE RULE'S (readme §13, *Comments live in a sheet*):
   top-level comments newest first — @tobias 1h, @mira 2h, @sol 3h — and the
   replies in a branch oldest first. The landed reply is the one place this
   sheet does not follow it yet: by the rule it ends its branch, and moving it
   there puts its words below the frame at the kept offset — which way the
   landing brings it into view is still to be ruled, so the drawing waits. */
/* `removed` DRAWS THE READER'S OWN COMMENT AFTER THEIR REMOVE (the
   comment-removal round, 2026-10-01). @sol's comment is the reader's — the
   foot's monogram says who is reading — and it is the one with a branch under
   it, which is the point: removal takes the payload, never the record
   (comment.md §5), so the card keeps its author, its time and its place in the
   order, and `RedactedContent` stands where the words were. The replies keep
   their parent and stay readable — removal never breaks a thread.

   THE MARK IS ONE LINE AND ITS DATE, as on a post (jakob 2026-11-12): the
   thread standing around it shows what remains.

   A REMOVED COMMENT KEEPS A MENU, as a removed post does (jakob 2026-11-13,
   point C): your own raises `OWN_REMOVED_COMMENT_MENU` — Save, Cite in a new
   post, Cited by, Opinions on this, License terms; another's the reader's
   comment menu whole. `CommentRemovedMenu` draws yours open. What survives is what survives a removed post — the author, the
   opinion a reader can still give, and the way to answer. */
/* WHERE THE READER STANDS IN THE THREAD for the whole removal — the menu, the
   dialog and the mark (`ReplySettled`'s `scrolledBy`, the reply-return
   ruling's offset). @sol's comment stands third, below the fold of a sheet
   drawn from its top, so the three boards keep the reader where they were when
   they opened their comment's ⋮: the comment and its branch in view, the
   thread above it cut at the sheet's top edge. One number, so the three cannot
   disagree about where that is. */
const REMOVED_COMMENT_SCROLL = 440;
/* @SOL'S COMMENTS ARE THE READER'S, AND THEY SAY SO (jakob 2026-10-01: "'own'
   should be added to the existing boards so it is clear that you can interact
   differently with your own comments"). The 3h comment and the landed reply
   carry the own menu in their ⋮ — `OWN_COMMENT_MENU`'s rows, `Edit` among
   them; the card appends the license — and their row is any comment's. The
   removed comment loses its ⋮ with its payload: there is nothing left on it
   to edit or to act on. */
const OWN_THREAD_MENU = OWN_COMMENT_CARD_MENU;

/* @sol's 3h comment, the one with a branch under it — drawn as the reader's own
   or as someone else's, so its words are written once. */
const SOL_THREAD_COMMENT = {
  id: "f2df0aa4-ae4c-4ec0-9e27-00cf6f55e220",
  author: SOL,
  content: "Which headland is the third one, counting from the ferry landing?",
  timestamp: "3h",
  onReply: () => {},
  license: { attribution: 0, provenance: 0 },
  replies: [
    {
      id: "r1",
      author: ADA,
      content: "The one past the pines. The road dips right before it.",
      timestamp: "40m",
      onReply: () => {},
      license: { attribution: 0, provenance: 0 },
      menuItems: readerCommentCardMenu("ada"),
    },
    {
      id: "r2",
      author: TOBIAS,
      content: "@ada That dip floods at spring tide, mind the sign.",
      timestamp: "22m",
      onReply: () => {},
      license: { attribution: 0, provenance: 0 },
      menuItems: readerCommentCardMenu("tobias"),
    },
  ],
};

const NESTED_LIST = { margin: 0, padding: 0, listStyle: "none" };

/* `replyOpacity` LOCKS EVERY `Reply` IN THE THREAD for an applicant reader
   (jakob 2026-10-02), the foot's `footOpacity` twin: `CommentCard` carries it
   down to the replies, so one value locks the whole thread's Reply buttons.

   `shown` DRAWS THE READER BOTH WAYS for a board's reader chip — two display
   holes, `member` and `applicant`. An applicant cannot have comments of their
   own (jakob 2026-10-02), so in the applicant's reading the foot's face is
   @juno's and @sol's comment is someone else's: the reader's ⋮.
   Each reading's copy of that comment stands in its own list item, the other
   one hidden.

   `node` NAMES THE THREAD (seam 248, the debt seam 094 left: the sheet stood
   unnamed until a board needed what is inside it). The sheet is the post
   detail's thread, so a registered board places it as `threadSheet` under
   `postDetail` — the surface that hosts every comment menu, confirm and mark
   the thread raises. Its title is `title`, and each top-level comment
   `commentCard`, keyed by its id as every comment card is; a
   branch's replies stay unnamed until a board needs them, named then as pure
   addition. The comment menus and the removal confirm are raised OVER the
   sheet, never inside it, so they keep their own names beside it
   (`postDetail.menuSheet` — jakob's item 64: one path for every menu on the
   detail, told apart by board — and `postDetail.dialog`).

   THE PATH NAMES THE SHEET, NOT THE HOST IT IS RAISED OVER (round 27, seam
   252, item 5). The thread is drawn once — `ReplyEntry`, where every host's
   comment count lands in the graph, the feed's, History's, Saved's, a
   profile's posts — so it is `postDetail.threadSheet` wherever it is raised,
   and what is raised from inside it is the detail's too: a comment's menu
   `postDetail.menuSheet`, its terms `postDetail.licenseSheet`
   (`CommentLicense`), its removal `postDetail.dialog`. Item 64's reasoning,
   one step on. A sheet a host's OWN card raises — the card's ⋮ and the rows it
   opens — is drawn over that host and takes its prefix (`feed.menuSheet`,
   `feed.licenseSheet`, `FeedPostLicense`).

   A BOARD THAT NAMES THE SHEET AND DRAWS BOTH READERS (`ReplyEntry`, round 27)
   marks the `shown` pair as its `reader` chip's copies: @sol's comment is one
   card in two readings, so each copy names it `commentCard` under its own
   key, the comment's id (ruling 39).

   `pick` DRAWS A KEPT PICK ON THE FIRST COMMENT (round 27, seam 252): given,
   @tobias's card stands in `PickCopies`, so the board's `pick` chip adds the
   stance control's `pending` line to `threadSheet.commentCard`. */
/* `removedOther` DRAWS ANOTHER'S COMMENT REMOVED (round 57; jakob 2026-11-18,
   C2 (a)): @tobias's comment as its mark, removed by him, its two replies
   unfolded under it and readable (`CommentRemoved.md`), as `removed` draws
   @sol's own. */
/* `solRowLine` AND `solRowLineShown` HAND @SOL'S OWN COMMENT ITS ROW LINE
   (round 83 part h; jakob 2026-12-07, point 5 (a)): the comment card's slot
   under its action row, for the removal closed on (`CommentRemoveConfirm`). */
/* `tobiasShown` TAKES @TOBIAS'S COMMENT OUT OF THE THREAD (round 89; jakob
   2026-12-04, H1, H2, H4): a display value for the li that holds his card
   and for the one that holds his reply under @sol's, so `CommentMenu`'s
   `moment` setting draws the thread just after `Hide @tobias`, his comment,
   its branch and his reply gone with nothing in their place.
   Given none, the card stands unwrapped, as every other board draws it. */
function CommentsThreadSheet({ landed = false, afterClose, scrolledBy = 0, removed = false, removedOther = false, footOpacity, replyOpacity, shown, pick = false, solRowLine, solRowLineShown, tobiasShown, node }) {
  const card = node && "commentCard";
  /* A REPLY SENT AND CLOSED ON (round 37, `SigningAfterClose`): the branch
     opens as a landing opens it, and where the new card settles on its
     parent the reply's wait stands instead — the commit's own in-flight
     label in the pending marker's quiet register. Nothing is drawn as a
     card before its signature is taken; a failure is a row on `DidntSign`. */
  const expanded = landed || afterClose !== undefined || removedOther;
  const closeLine = afterClose === undefined ? null : (
    <div style={{ padding: "var(--space-2) 0 0 var(--space-6)" }}>
      <PendingMarker label="Signing comment…" />
    </div>
  );
  const readerCopy = (value) => (node ? { "data-node-chip": "reader", "data-node-key": value } : null);
  /* The settled reply is named as every thread comment is (`ReplySettled`,
     round 87): `commentCard` keyed by its id, its marker `pending`. It stands
     in its parent's `children`, outside the parent's card, so its path is the
     thread's own `threadSheet.commentCard`, never nested under the parent's. */
  const settledReply = (
    <ul style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)", margin: 0, padding: 0 }}>
      <CommentCard
        node={card}
        id={SETTLED_REPLY_ID}
        depth={1}
        pending
        author={SOL}
        content="The third headland light is real. I have a print from 2019 that almost catches it. Almost."
        timestamp="now"
        onReply={() => {}}
        replyOpacity={replyOpacity}
        license={{ attribution: 0, provenance: 0 }}
        menuItems={OWN_THREAD_MENU}
      />
    </ul>
  );
  const solComment = { ...SOL_THREAD_COMMENT, replyOpacity };
  /* With `tobiasShown`, @sol's replies are drawn here rather than by the card,
     in the card's own list, so @tobias's reply under @sol takes the same
     display hole as his comment: every comment of his leaves (H1). */
  const solReplies = tobiasShown === undefined ? undefined : (
    <ul style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)", margin: 0, padding: 0 }}>
      {SOL_THREAD_COMMENT.replies.map((reply) =>
        reply.author === TOBIAS ? (
          <li key={reply.id} style={{ display: tobiasShown, flexDirection: "column", listStyle: "none" }}>
            <ul style={NESTED_LIST}>
              <CommentCard {...reply} depth={1} replyOpacity={replyOpacity} />
            </ul>
          </li>
        ) : (
          <CommentCard key={reply.id} {...reply} depth={1} replyOpacity={replyOpacity} />
        ),
      )}
    </ul>
  );
  const ownSol = (
    <CommentCard
      {...solComment}
      replies={solReplies === undefined ? solComment.replies : []}
      menuItems={removed ? OWN_REMOVED_COMMENT_CARD_MENU : OWN_THREAD_MENU}
      redacted={removed ? { reason: "author", when: "now" } : undefined}
      rowLine={solRowLine}
      rowLineShown={solRowLineShown}
      node={card}
    >
      {solReplies}
    </CommentCard>
  );
  const tobias = (stance) => (
    <CommentCard
      node={card}
      id={TOBIAS_COMMENT_ID}
      author={TOBIAS}
      content={TOBIAS_COMMENT}
      timestamp="1h"
      bundle={mkBundle(0.1, 0.1)}
      {...stance}
      onReply={() => {}}
      replyOpacity={replyOpacity}
      replyCount={2}
      onOpenReplies={expanded ? undefined : () => {}}
      replies={expanded ? TOBIAS_REPLIES : []}
      topics={["glovebox", "coastroad"]}
      references={1}
      license={{ attribution: 0, provenance: 0 }}
      menuItems={readerCommentCardMenu("tobias")}
      redacted={removedOther ? { reason: "author", when: "now" } : undefined}
    >
      {landed ? settledReply : closeLine}
    </CommentCard>
  );
  return (
    <CommentsSheet scrolledBy={scrolledBy} footOpacity={footOpacity} shown={shown} node={node}>
      {tobiasShown === undefined ? (
        pick ? <PickCopies draw={tobias} /> : tobias({})
      ) : (
        <li style={{ display: tobiasShown, flexDirection: "column", listStyle: "none" }}>
          <ul style={NESTED_LIST}>{tobias({})}</ul>
        </li>
      )}
      {/* The veiled comment sits SECOND, where the frame still shows it
          whole: the thread is taller than the sheet, and a state drawn
          below the fold is a state nobody can check. The whole body — the
          words and the two pictures with them — is under one
          comment-scale block, while the author, the timestamp and the
          opinion stay readable. */}
      <CommentCard
        node={card}
        id="ffa1b4f3-1efd-4363-9237-3ad8e739b8f5"
        author={MIRA}
        content="The gulls had been at it before the tide came back. Two frames, both grim."
        timestamp="2h"
        media={[
          { src: "comment-shingle.jpg", ratio: "4 / 3", fit: "cover", alt: "A stretch of shingle at low tide." },
          { src: "comment-gulls.jpg", ratio: "1 / 1", fit: "cover", alt: "Gulls on the tideline." },
        ]}
        sensitive={{ reason: "A dead seabird in the second frame." }}
        onReply={() => {}}
        replyOpacity={replyOpacity}
        license={{ attribution: 0, provenance: 0 }}
        menuItems={readerCommentCardMenu("mira")}
      />
      {shown ? (
        <>
          <li style={{ display: shown.member, flexDirection: "column", listStyle: "none" }} {...readerCopy("member")}>
            <ul style={NESTED_LIST}>{ownSol}</ul>
          </li>
          <li style={{ display: shown.applicant, flexDirection: "column", listStyle: "none" }} {...readerCopy("applicant")}>
            <ul style={NESTED_LIST}>
              <CommentCard {...solComment} menuItems={readerCommentCardMenu("sol")} node={card} />
            </ul>
          </li>
          {shown.guest && (
            <li style={{ display: shown.guest, flexDirection: "column", listStyle: "none" }} {...readerCopy("guest")}>
              <ul style={NESTED_LIST}>
                <CommentCard {...SOL_THREAD_COMMENT} menuItems={readerCommentCardMenu("sol")} node={card} />
              </ul>
            </li>
          )}
        </>
      ) : (
        ownSol
      )}
    </CommentsSheet>
  );
}

/* ── The stream's fixtures (readme §13, the reel round) ───────────────────
   The clip and the post it belongs to. Everything the stream is BUILT from is a
   master — `ReelRail`, `ReelCaption`, `SeekLine`, `MediaDisc`, `DetailClip` —
   because the stream is the ordinary feed in a different frame, not a second
   product; what stays here is the mock material those masters are handed. */

const CLIP_LAKESIDE = {
  kind: "video",
  src: "clip-lakeside.mp4",
  poster: "clip-lakeside.jpg",
  ratio: "portrait",
  alt: "A man standing at the edge of a lake as the light drops.",
};

const MIRA_CLIP_POST = {
  id: "c5af64e2-621c-49ef-8f4c-9a6d09bce490",
  author: MIRA,
  title: "The lake, doing nothing, for forty seconds",
  description:
    "Stood there long enough that the midges found me. Worth it for the last ten seconds, when the far shore goes the colour of the water.",
  timestamp: "35m",
  media: [CLIP_LAKESIDE],
  topics: ["stillwater", "coastroad"],
  score: "7.40",
  comments: 2,
  opinions: 6,
  license: { attribution: 0, provenance: 0 },
  menuItems: readerCardMenu("mira"),
};

/* ── The other two clip shapes (video-cover round, 2026-09-10) ─────────────
   A clip keeps its own shape, clamped to tall, so three shapes reach a card
   three ways and all three are drawn on `FeedShapes`. The wide one is the
   cover-at-rest board's clip, shared rather than spelled twice; the square one
   stands on a downsampled square from the photo corpus (assets/photos/README).

   BOTH CARRY A COVER, and the vertical one does not: a horizontal or square
   clip meets the frame picker, a vertical clip's default is no cover and its
   face is the first frame. The fixtures say that by what they hold.

   The wide clip is also the rotated viewer's — it was spelled twice before a
   third screen wanted it, which is exactly when a screen-local fixture stops
   being one. */

const CLIP_CANOE = {
  kind: "video",
  src: "clip-canoe.mp4",
  /* post-photo.jpg doubles as this clip's poster — it is the same frame of
     the same lake crossing, at the same 16:9 (backlog 62). */
  poster: "post-photo.jpg",
  ratio: "landscape",
  alt: "Two canoes crossing a mountain lake.",
};

const CLIP_GRAPES = {
  kind: "video",
  src: "clip-grapes.mp4",
  /* gallery-grapes.jpg doubles as this clip's poster: the published
     canvas editor holds at most 200 files and the tree sits at that
     ceiling, so no image may serve a single board (backlog 62). */
  poster: "gallery-grapes.jpg",
  ratio: "square",
  alt: "Two hands turning a bunch of grapes in the light.",
};

const TOBIAS_CANOE_POST = {
  id: "1388f7d3-19f6-466c-9522-624227697932",
  author: TOBIAS,
  title: "Crossing at the narrows before the wind got up",
  description:
    "Four of us out, one camera wedged in the bow. The far bank is closer than it looks from the road, and further than it looks from the water.",
  timestamp: "2h",
  media: [{ ...CLIP_CANOE, resting: true }],
  topics: ["stillwater"],
  score: "4.80",
  comments: 1,
  license: { attribution: 0, provenance: 0 },
  menuItems: readerCardMenu("tobias"),
};

const ADA_GRAPES_POST = {
  id: "88fffaa4-3c4b-4dc8-a0d8-ba737e63c330",
  author: ADA,
  title: "Nine seconds of the last of the crop",
  timestamp: "5h",
  media: [{ ...CLIP_GRAPES, resting: true }],
  topics: ["tidemarket"],
  score: "3.60",
  comments: 4,
  license: { attribution: 0, provenance: 0 },
  menuItems: readerCardMenu("ada"),
};

/* The bottom bar's height — what the stream's own chrome has to clear. */
const BAND_HEIGHT = 64;

/* ── The stream's frame (jakob 2026-11-30, 29.3) ──────────────────────────
   The bottom bar wears the app's theme on the stream, exactly the bar every
   root wears, and the stream's dark scope — the stage, its black and the
   chrome over it — ends at the bar's top edge: the bar's 64px and its own 1px
   hairline above the screen's foot. `ReelFrame` stacks the two; the chrome
   is placed from that edge, where it always stood. */
const REEL_RAIL_FOOT = 95;
const REEL_CAPTION_FOOT = 65;
const REEL_SEEK_FOOT = 3;

function ReelFrame({ children, bar }) {
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column" }}>
      <div data-theme="dark" style={{ position: "relative", flex: 1, minHeight: 0, background: "#000", overflow: "hidden" }}>
        {children}
      </div>
      {bar}
    </div>
  );
}

/* A clip on the stage stands at its own shape, centred on the stream's black.
   A clip wider than 9:16 — a square, a 4:5 — stands whole, screen-wide, the
   black above and below it (`REEL_CLIP_FIT`). A clip of 9:16 or taller stands
   as tall as the stage, its sides cut evenly where the stage is the taller
   shape, as a phone's is (`REEL_CLIP_FILL`; jakob 2026-12-22, over his
   2026-11-30 word that the stream never shows less of a clip). */
const REEL_CLIP_FIT = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" };
const REEL_CLIP_FILL = { ...REEL_CLIP_FIT, objectFit: "cover" };

/* The stream's bottom wash, from the bar's top edge: the same gradient that
   ran 260px from the screen's foot at 0.62, cut at the edge, so it reads
   195px at 0.465 (0.62 × 195 / 260) and lies on the frame exactly as before. */
const REEL_WASH_BOTTOM = { position: "absolute", left: 0, right: 0, bottom: 0, height: 195, background: "linear-gradient(to top, rgba(0,0,0,0.465), rgba(0,0,0,0))" };

/* ── The license sheet's axis rows (the seal's, and the account default's) ──
   The chooser master draws the two axes as a wrapped row of native radios — a
   form control for a settings page — where a sheet is a decision surface: one
   axis per section, one reading per row, the consequence under the words it
   qualifies. Two boards now ask the same question of one reader, so the rows
   are written once and neither can say a shorter version of the other.

   THE ROW IS THE CONTROL, the way `Checkbox` makes it one: a real radio input,
   visually hidden, with the drawn dot and the words inside the label that names
   it. The dot is `SettingsRow`'s, to the pixel — a license axis and a settings
   choice are the same question asked twice.

   THE CONSEQUENCE SITS UNDER ITS READING, as supporting text — `SettingsRow`'s
   own label-over-status stack, at the same 2px. Every row is then the same
   shape and begins at the same left edge whatever its sentence costs: the
   reading names the choice, the line beneath says what it obliges, and a long
   consequence wraps across the sheet's full measure rather than into a narrow
   trailing column. The rows sit 6px apart — three times the 2px inside a row,
   so a reading and its consequence read as one block and the next choice
   reads as the next one.

   THE DOT KEEPS THE READING'S FIRST LINE: 1px is half of what the 20px reading
   line has over an 18px dot, so the dot centres on the words that name the
   choice and a two-line consequence grows the row downward beneath it. */
/* `node` names the axis and its label where a registered board places them
   (design ⇄ impl seam 002): the axis names each reading's row `tier`, keyed by
   its position on the axis, with its `dot`, `label` and `hint`. */
function LicenseAxisLabel({ children, node }) {
  return (
    <span style={{ fontSize: "var(--text-label-small)", lineHeight: "var(--text-label-small--line-height)", fontWeight: "var(--text-label-small--font-weight)", letterSpacing: "var(--text-label-small--letter-spacing)", color: "var(--text-secondary)" }} data-node={node}>
      {children}
    </span>
  );
}

function LicenseAxis({ axis, name, tiers, chosen, node }) {
  return (
    <div role="radiogroup" style={{ display: "flex", flexDirection: "column", gap: 6 }} data-node={node}>
      {tiers.map((tier, index) => (
        /* The ROW carries the flow number, not the input inside it: a visually
           hidden radio cannot show a badge, and the row is what a reader
           presses. */
        <label key={tier.label} data-axis={axis} className="cg-state cg-focus" style={{ display: "flex", alignItems: "flex-start", gap: 10, minHeight: 24, position: "relative", cursor: "pointer", borderRadius: "var(--radius-small)" }} data-node={node && "tier"} data-node-key={node && String(index + 1)}>
          <input
            type="radio"
            name={name}
            defaultChecked={index === chosen}
            style={{ position: "absolute", opacity: 0, width: "1px", height: "1px", margin: 0 }}
          />
          {/* 1px is half of what the 20px reading line has over an 18px dot: the
              dot centres on the reading, not on the row. */}
          <span
            aria-hidden="true"
            style={{
              width: 18,
              height: 18,
              flex: "none",
              marginTop: 1,
              boxSizing: "border-box",
              borderRadius: "var(--radius-full)",
              border: index === chosen ? "5px solid var(--primary)" : "1px solid var(--border-field)",
            }}
            data-node={node && "dot"}
          />
          <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: "var(--text-body-medium)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)", letterSpacing: "var(--text-body-medium--letter-spacing)" }} data-node={node && "label"}>
              {tier.label}
            </span>
            {tier.hint && (
              <span style={{ fontSize: "var(--text-body-small)", fontWeight: "var(--text-body-small--font-weight)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", color: "var(--text-secondary)" }} data-node={node && "hint"}>
                {tier.hint}
              </span>
            )}
          </span>
        </label>
      ))}
    </div>
  );
}

/* ── The settings page's body ──────────────────────────────────────────────
   What `Settings` draws, and what the two sheets it opens are drawn over. The
   ruling the round records is an ORDER, and a sheet board that redrew a few of
   its rows by hand would be a second order nobody ratified — so the page lives
   here once, and a sheet board shows the top of it under the wash exactly as a
   reader would.

   `Settings` frames the whole scroll; a sheet board keeps the phone's 844 and
   lets the page run past it, which is what a scrolling page under a sheet does.
   The three boards therefore differ in what covers the page and in nothing
   else.

   Two states of the account reach it (the key-loss round): `backup="none"`
   is a reader who declined the backup — the Recovery code row reads
   `Not made yet` and opens `SettingsBackupNone`, and the group's footnote
   stops promising a way back that does not exist — and `forget` is the
   don't-remember switch turned on. Both default to the page every other
   board draws.

   `keptPicks` is the count of picks still waiting after their review was
   left unsigned (backlog item 113, jakob's ruling B3): a quiet row in the
   Key backup group, after `Your key`, reading `4 kept picks waiting`, that
   reopens `KeptPicksReview`. It exists only while that is true — the key
   here and unsigned kept picks waiting; with the key gone again, the
   waiting-for-key state owns the surface — so it defaults to none, and
   `Settings`, which draws the page whole, draws it present to show its
   place in the order. */
/* THE SUPPORT STACK'S FIXTURES (jakob, 2026-10-01). Spelled once because the
   settings row, the release chronicle and the report's diagnostic line all
   read the running version, and three boards disagreeing about it would be
   the drift the constant exists to stop. The repo states 0.1.0; the boards
   draw two patch releases later so the chronicle has a history to show.
   Both rows lead to one address, `contact@cogra.me` (jakob 2026-12-21,
   O-M4): a problem report is support's matter, and `reports@` is for
   reports about content and people.

   THE STORE LISTING IS A PLACEHOLDER (jakob 2026-10-02, F2).
   `Update now` opens CoGra's Play Store listing, which does not exist until
   the app is published; until then the id is the repo's own `.local`
   domain's reverse name — real-shaped, and no stranger's listing can hold it. It swaps
   for the real listing when CoGra is published (backlog item 118).

   THE RELEASES' PUBLIC PAGES ARE THE CHRONICLE'S DEEPER LEVEL (jakob
   2026-10-02, the fix-fix round's ruling 0). Each release card's door opens
   `RELEASES_URL` + `/tag/v<version>` — that release's full notes and its
   code. Only the cards lead there; `Update now` leads to the download. */
const RUNNING_VERSION = "0.1.2";
const REPORT_ADDRESS = "contact@cogra.me";
const CONTACT_ADDRESS = "contact@cogra.me";
const STORE_LISTING_URL = "https://play.google.com/store/apps/details?id=local.cogra.app";
const RELEASES_URL = "https://github.com/helping-kaiser/cogra/releases";

/* THE RELEASE CHRONICLE, whole (`WhatsNew`'s anatomy, shared the moment its
   behind state drew it a second time). The notes are fixture, not copy. */
const RELEASES = [
  {
    version: RUNNING_VERSION,
    date: "30.09.2026",
    installed: true,
    notes: [
      "A reply says what it answers — a post by its title, a comment by its first words.",
      "While something signs, the button says what it's doing, and a signing that doesn't go through says so right where you were.",
    ],
  },
  {
    version: "0.1.1",
    date: "28.09.2026",
    notes: [
      "Comments, profiles and tags can join your feed — turn them on in the filter.",
      "A tag you type is always the first row, ready to add.",
    ],
  },
  {
    version: "0.1.0",
    date: "25.09.2026",
    notes: ["The first release: posts and comments, opinions, tags and citations, invites, and a key that is yours alone."],
  },
];

/* A newer release than the one running here (jakob 2026-10-01, the A10
   ruling) — the behind state's fixture, one patch on, drawn atop the
   chronicle as the newest. Its notes are fixture like the rest. */
const NEWER_RELEASE = {
  version: "0.1.3",
  date: "02.10.2026",
  newest: true,
  notes: ["The filter's Reset brings back your own default."],
};

/* The behind state's two lines — blessed (copy-voice, *The settings page*,
   About; jakob 2026-10-01): the quiet line atop the chronicle, and the
   once-per-release snackbar on a cold open's feed. Both carry `Update now`
   (jakob 2026-10-02): the reader wants the new version, not its code, so
   the door leads to the download — the store listing in the app, and on the
   web a reload into the new version. One string for both. */
const NEWER_VERSION_LINE = "A newer version exists.";
const NEWER_VERSION_SNACKBAR = "A newer version of CoGra is out.";
const UPDATE_NOW = "Update now";

/* THE DATELINE'S WORD NAMES WHAT A VERSION IS TO THIS DEVICE (jakob
   2026-10-02, curate 1): the one running here is `installed`, and a release
   past it is `newest` — never `current`, which a stale running version is
   not. The rest carry no word.

   EVERY CARD ENDS IN ITS RELEASE'S DOOR, `See it on GitHub` (ruling 0): the
   cards are the patch notes, and the door is the only way to the deeper
   level — `RELEASES_URL` + `/tag/v<version>`. The doors are named for their
   release, because controls reading the same words a thumb apart tell a
   listener the verb and not the object (copy-voice, *The settings page*,
   `Copy the PEM block`'s rule).

   REGISTERED under the `whatsNew` prefix (design ⇄ impl seam 089, the
   release-registry packet): each release is its `dateline` and its `release`
   card, both keyed by the version (`0.1.2` keys `0-1-2`), and the card's door
   is `door`. The note lines are fixture, not copy, and stay unnamed inside the
   card, as About's answer lines do inside `answer`. */
const releaseKey = (version) => version.toLowerCase().replace(/[^a-z0-9]+/g, "-");

function Release({ version, date, installed = false, newest = false, notes }) {
  const word = installed ? " · installed" : newest ? " · newest" : "";
  return (
    <>
      <SectionLabel node="dateline" nodeKey={releaseKey(version)}>{`Version ${version}${word} · ${date}`}</SectionLabel>
      <div style={{ padding: "0 16px" }}>
        <Card node="release" nodeKey={releaseKey(version)}>
          {notes.map((line) => (
            <p
              key={line}
              style={{
                margin: 0,
                fontSize: "var(--text-body-medium)",
                fontWeight: "var(--text-body-medium--font-weight)",
                lineHeight: "var(--text-body-medium--line-height)",
                letterSpacing: "var(--text-body-medium--letter-spacing)",
              }}
            >
              {line}
            </p>
          ))}
          <InlineAction selfStart ariaLabel={`See version ${version} on GitHub`} onClick={() => {}} node="door">
            See it on GitHub
          </InlineAction>
        </Card>
      </div>
    </>
  );
}

/* `newer` is the release a running app is behind, or nothing. Given, one
   quiet line stands atop the chronicle — the fact in `--text-secondary`,
   `Update now` ending it, `ProfileMoreFailed`'s line shape — and the newer
   release heads the list as the newest; nothing else changes: no badge, no
   banner, no nagging. `Update now` opens the store listing
   (`STORE_LISTING_URL`) in the app; on the web it reloads the page into the
   new version. Its spoken name says which version it brings.

   The page names its parts under the `whatsNew` prefix: the `header`, the
   behind state's `newerLine` with its `update`, each `Release`'s own, and the
   `footnote`. */
function WhatsNewBody({ newer }) {
  return (
    <>
      <PageHeader title="What's new" backHref="/settings" backLabel="Back to settings" node="header" />
      <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", padding: "0 0 16px" }}>
        {newer && (
          <p
            data-node="newerLine"
            style={{
              margin: 0,
              padding: "8px 24px 0",
              fontSize: "var(--text-body-medium)",
              fontWeight: "var(--text-body-medium--font-weight)",
              lineHeight: "var(--text-body-medium--line-height)",
              letterSpacing: "var(--text-body-medium--letter-spacing)",
              color: "var(--text-secondary)",
            }}
          >
            {NEWER_VERSION_LINE} <span aria-hidden="true">—</span>{" "}
            <InlineAction size="sm" ariaLabel={`Update to version ${newer.version}`} onClick={() => {}} node="update">
              {UPDATE_NOW}
            </InlineAction>
          </p>
        )}
        {(newer ? [newer, ...RELEASES] : RELEASES).map((release) => (
          <Release key={release.version} {...release} />
        ))}
      </div>
    </>
  );
}

/* A ROW THAT FOLDS, the words behind it opening under it: `About`'s topic,
   shared the moment a second page drew it (the legal pages' `Contents`). The
   WHOLE row is the control, title and chevron together, 48px high; the chevron
   is Material's `expand_more`, turned when open; a hairline closes the row
   under whatever is open. `open` draws one state. A board whose chip folds the
   row passes the state as display holes instead: `expanded` (the spoken state),
   `turn` (the chevron's transform) and `shown` (the open part's display). The
   open part is named by `bodyNode`. */
function FoldRow({ title, open = false, expanded = open ? "true" : "false", turn = open ? "rotate(180deg)" : undefined, shown = open ? "flex" : undefined, node, nodeKey, bodyNode, bodyStyle, children }) {
  return (
    <section style={{ display: "flex", flexDirection: "column" }} data-node={node} data-node-key={nodeKey}>
      <h2 style={{ margin: 0 }}>
        <button
          type="button"
          aria-expanded={expanded}
          data-node="row"
          className="cg-state cg-focus"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--space-3)",
            width: "100%",
            minHeight: 48,
            padding: "var(--space-2) 0",
            border: 0,
            background: "transparent",
            textAlign: "left",
            cursor: "pointer",
            fontFamily: "var(--font-sans)",
            color: "var(--on-surface)",
            fontSize: "var(--text-title-small)",
            lineHeight: "var(--text-title-small--line-height)",
            fontWeight: "var(--text-title-small--font-weight)",
            letterSpacing: "var(--text-title-small--letter-spacing)",
          }}
        >
          <span style={{ flex: 1, minWidth: 0 }} data-node="title">{title}</span>
          <span
            aria-hidden="true"
            style={{
              flex: "none",
              display: "inline-flex",
              color: "var(--text-secondary)",
              transform: turn,
            }}
            data-node="chevron"
          >
            <Icon name="expand_more" size={20} />
          </span>
        </button>
      </h2>
      {shown && (
        <div style={{ display: shown, flexDirection: "column", gap: 8, padding: "0 0 var(--space-4)", ...bodyStyle }} data-node={bodyNode}>
          {children}
        </div>
      )}
      <div aria-hidden="true" style={{ height: 1, background: "var(--border-hairline)" }} />
    </section>
  );
}

/* THE LEGAL PAGES' BODY (jakob 2026-12-03, question 31 (a): "draw the page
   now (a title, the text scrolling, Back) with placeholder paragraphs"; the
   elements of a real text, 2026-12-22). `Terms` and `Privacy` are one shape:
   the header's back arrow and the title pinned, the text scrolling under them,
   no "?", no bottom bar, a task page like every page Settings opens (`About`,
   `WhatsNew`). The titles are the documents' own, `CoGra Terms` and `Privacy
   Policy` (jakob 2026-12-04, q5; 2026-12-21, O-T5 and point 43); the doors
   that lead here keep their words. The board draws the settings origin, `Back
   to settings`, as `About` does; from the join form the arrow is a plain
   `Back`.

   THE WORDS ARE PLACEHOLDER, NOT COPY: a drawing aid replaced before release
   by jakob's text. What is drawn is how each element of a text looks. The
   specimen is awkward on purpose: a heading of twelve words, a table cell of
   eighty, an item holding a list of its own.

   THE TEXT ARRIVES AS MARKDOWN and each element has one look:
   - a paragraph, `body-medium` in the secondary ink, `About`'s; bold is the
     same size at 600 in the surface's own ink (`LANDING_KEY`'s), so a label
     opening a paragraph or an item reads before its sentence; a link wears the
     tree's link ink, underlined, wherever it leads;
   - `##`, `title-medium`, the ramp's role for a section's head, and `###`,
     `title-small`: a heading stays larger than a bold label;
   - a block quote, THE SET-APART BLOCK (jakob 2026-12-22): the filled card's
     quiet ground, the text's own type, no icon, its first line the text's own
     bold title. The summary at the top is one, and so is the Privacy Policy's
     notice of the right to object: one block style;
   - a list, bulleted or numbered, TWO LEVELS (jakob 2026-12-22);
   - a table, STACKED at every width (jakob 2026-12-22; 2026-12-23, M3): each
     row a block closed by a hairline, its first cell a bold line, every other
     cell under its column's name.
   The version line is the text's own first paragraph: nothing is drawn for it.

   THE LANGUAGE LINE heads the text (jakob 2026-12-22): one quiet underlined
   word in the secondary ink, `Deutsch` on the English text and `English` on the
   German one. A press swaps the text in place, the same version; the header and
   its title stay, and the app's own `Contents` reads `Inhalt` on the German
   text (jakob 2026-12-23, M4).

   `CONTENTS` IS ONE FOLDED ROW under the summary (jakob 2026-12-22), `About`'s
   row (`FoldRow`). It stands where the Markdown has its own list of contents;
   open, it lists the text's section headings, each a 48px row that jumps to its
   section. A link inside the text that points at the same page jumps too.

   THE READ'S OTHER MOMENTS (the `load` chip, `Notifications`' values):
   `loading` is `LoadingState`'s `Loading…` alone at the head of the text's
   place once the read is 200ms late; `failed` is `ProfileUnreachable`'s shape,
   the house line's noun form over an outlined `Retry`, the header standing.

   REGISTERED under the board's own prefix (`terms`, `privacy`): the header, the
   `text` with its `language` line, its `contents` (the `row` with `title` and
   `chevron`, the open `list` of `jump`s) and one name per element of the text,
   each keyed by its place among its own kind: `quote`, `heading`, `subheading`,
   `paragraph`, `list`, `table`; what stands inside a block, a list or a table
   is not named. `loading` and `fault` with its `retry` stand beside the text.

   `consent` IS THE ACCEPT STEP (round 89; jakob 2026-12-04, T2; 2026-12-21,
   O-T2 "as drafted"): a Terms version the member has not accepted ends its
   text with `Accept`, the page's one filled action, standing at the text's
   end and scrolling with it, never pinned, so the reader meets it having
   read down to it (`TermsAccept`). `backLabel` names where the page was
   opened from (`Back to Notifications` from CoGra's row).

   THE IMPRINT IS THE THIRD READING PAGE (`bothLanguages`; jakob
   2026-12-22): the German text first and the English after it, in the one
   text, so it has no language line; it is not versioned and has no list of
   contents of its own, so it has no version line, no summary and no
   `Contents`. Its elements are named and keyed as the others' are, counted
   through the whole text.

   `doors` NAMES THE PAGE for the signed-out foot line (`LegalDoors`), drawn
   under the text, the wait and the fault alike, on a page opened from such a
   line. `TermsAccept` is a signed-in reader's page and has none. */
const LEGAL_PLACEHOLDER = "Placeholder text. The text of this page is being written.";
const LEGAL_PLACEHOLDER_DE = "Platzhaltertext. Der Text dieser Seite wird noch geschrieben.";
const legalLines = (line, times) => Array.from({ length: times }, () => line).join(" ");
const legalOutside = (words) => ({ link: words, href: "https://example.org/" });
const legalMail = { link: "placeholder@example.org", href: "mailto:placeholder@example.org" };

/* One language's specimen, in the order a text has: the version line, the
   summary, then the sections, whose headings `Contents` lists. `tables` is the
   Privacy Policy's: the Terms have no table and no second block. */
function legalSpecimen({ line, w, sections, tables, other }) {
  const section = {
    1: [
      { p: [{ bold: w.label }, " ", line, " ", legalOutside(w.outside), " ", line] },
      { h3: w.subheading },
      { p: [line, " ", { italic: w.italic }, " ", line] },
      { p: [{ bold: w.label }, " ", legalLines(line, 2)] },
    ],
    2: [
      { p: [line] },
      {
        ul: [
          { text: [{ bold: w.label }, " ", line] },
          { text: [{ bold: w.itemLead }], list: { ul: [{ text: [line] }, { text: [w.short] }] } },
          { text: [line], list: { ol: [{ text: [w.short] }, { text: [line] }] } },
        ],
      },
      { ol: [{ text: [{ bold: w.label }, " ", line] }, { text: [legalLines(line, 2)] }, { text: [w.short], list: { ul: [{ text: [w.short] }] } }] },
    ],
    3: tables
      ? [
          { p: [line] },
          {
            table: {
              columns: w.columns,
              rows: [
                [w.cell, w.short, w.short],
                [w.cellLong, line, legalLines(line, 8)],
                [w.cell, [w.short, " ", legalMail], w.short],
              ],
            },
          },
        ]
      : [{ p: [legalLines(line, 2)] }],
    4: [{ p: [line, " ", legalMail, ". ", line] }, { h3: w.subheadingLong }, { p: [line, " ", { link: w.other, href: other }, ". ", { link: w.jump, href: "#section-2" }, "."] }],
    16: tables ? [{ quote: [{ p: [{ bold: w.blockTitle }] }, { p: [legalLines(line, 3)] }] }] : undefined,
  };
  return {
    head: [
      { p: [{ bold: w.version }, " ", { bold: { link: w.jump, href: `#section-${sections}` } }] },
      {
        quote: [
          { p: [{ bold: w.blockTitle }] },
          { p: [legalLines(line, 4)] },
          { ul: [{ text: [{ bold: w.label }, " ", line] }, { text: [w.short] }, { text: [{ bold: w.label }, " ", line] }] },
          { p: [legalLines(line, 2)] },
        ],
      },
    ],
    sections: Array.from({ length: sections }, (_, i) => ({
      heading: `${i + 1}. ${i === 3 ? w.headingLong : w.heading}`,
      blocks: section[i + 1] ?? [{ p: [line] }],
    })),
  };
}
const LEGAL_WORDS = {
  english: {
    version: "Placeholder version line.",
    jump: "Placeholder jump",
    blockTitle: "Placeholder title",
    label: "Placeholder label.",
    itemLead: "Placeholder label of an item with a list of its own",
    short: "Placeholder words.",
    italic: "Placeholder words in italics.",
    outside: "Placeholder link",
    other: "Placeholder link to the other text",
    heading: "Placeholder heading",
    headingLong: "Placeholder heading of twelve words to show how a heading wraps",
    subheading: "Placeholder subheading",
    subheadingLong: "Placeholder subheading of twelve words to show how a longer one wraps",
    columns: ["Column one", "Column two", "Column three"],
    cell: "Placeholder cell",
    cellLong: "Placeholder cell that is long enough to need a second line of its own",
  },
  german: {
    version: "Platzhalter der Versionszeile.",
    jump: "Platzhalter-Sprung",
    blockTitle: "Platzhaltertitel",
    label: "Platzhalterwort.",
    itemLead: "Platzhalter eines Punktes mit einer eigenen Liste",
    short: "Platzhalterwörter.",
    italic: "Platzhalterwörter in Kursivschrift.",
    outside: "Platzhalter-Link",
    other: "Platzhalter-Link zum anderen Text",
    heading: "Platzhalterüberschrift",
    headingLong: "Platzhalterüberschrift aus zwölf Wörtern, damit der Umbruch einer Überschrift sichtbar wird",
    subheading: "Platzhalter-Zwischenüberschrift",
    subheadingLong: "Platzhalter-Zwischenüberschrift aus zwölf Wörtern, damit auch hier der Umbruch sichtbar wird",
    columns: ["Spalte eins", "Spalte zwei", "Spalte drei"],
    cell: "Platzhalterzelle",
    cellLong: "Platzhalterzelle, die lang genug ist, um eine zweite Zeile zu brauchen",
  },
};

/* The Imprint's specimen in one language: short sections, each a heading over
   its lines, one of them holding a mail address and one a link outside. */
const imprintSpecimen = ({ line, w }) => [
  { heading: w.heading, blocks: [{ p: [w.short] }, { p: [line] }] },
  { heading: w.heading, blocks: [{ p: [{ bold: w.label }, " ", w.short] }, { p: [{ bold: w.label }, " ", legalMail] }] },
  { heading: w.headingLong, blocks: [{ p: [line] }] },
  { heading: w.heading, blocks: [{ p: [legalLines(line, 2), " ", legalOutside(w.outside), "."] }] },
];

/* The chips every legal page carries, and what they show. */
const LEGAL_PROPS = {
  load: { editor: "enum", options: ["loaded", "loading", "failed"], default: "loaded" },
  contents: { editor: "enum", options: ["folded", "open"], default: "folded" },
  language: { editor: "enum", options: ["english", "german"], default: "english" },
};
const LEGAL_VALS = `textShown: this.props.load === "loading" || this.props.load === "failed" ? "none" : "flex", loadingShown: this.props.load === "loading" ? "flex" : "none", readFaultShown: this.props.load === "failed" ? "flex" : "none", contentsExpanded: this.props.contents === "open" ? "true" : "false", contentsTurn: this.props.contents === "open" ? "rotate(180deg)" : "none", contentsShown: this.props.contents === "open" ? "flex" : "none", englishShown: this.props.language === "german" ? "none" : "contents", germanShown: this.props.language === "german" ? "contents" : "none", languageLine: this.props.language === "german" ? "English" : "Deutsch", languageCode: this.props.language === "german" ? "en" : "de", contentsWord: this.props.language === "german" ? "Inhalt" : "Contents"`;

const legalType = (role) => ({
  fontSize: `var(--text-${role})`,
  lineHeight: `var(--text-${role}--line-height)`,
  fontWeight: `var(--text-${role}--font-weight)`,
  letterSpacing: `var(--text-${role}--letter-spacing)`,
});
const LEGAL_BODY = { margin: 0, ...legalType("body-medium"), color: "var(--text-secondary)" };
const LEGAL_LIST = { ...LEGAL_BODY, display: "flex", flexDirection: "column", gap: "var(--space-2)" };

/* A list is indented by its marker's room: 20px for a bullet, 28px for a
   number, so an item past nine keeps its number inside the column. */

/* A run of words: plain, bold, italic or a link. */
function LegalWords({ words }) {
  return (Array.isArray(words) ? words : [words]).map((run, i) => {
    if (typeof run === "string") return <React.Fragment key={i}>{run}</React.Fragment>;
    if (run.bold) return <strong key={i} style={{ fontWeight: 600, color: "var(--on-surface)" }}><LegalWords words={run.bold} /></strong>;
    if (run.italic) return <em key={i}>{run.italic}</em>;
    return <a key={i} href={run.href}>{run.link}</a>;
  });
}

function LegalList({ block, level = 1, ...named }) {
  const Tag = block.ol ? "ol" : "ul";
  return (
    <Tag style={{ ...LEGAL_LIST, paddingInlineStart: block.ol ? 28 : 20, listStyleType: block.ol ? "decimal" : level === 1 ? "disc" : "circle" }} {...named}>
      {(block.ol ?? block.ul).map((item, i) => (
        <li key={i}>
          <LegalWords words={item.text} />
          {item.list && (
            <div style={{ marginTop: "var(--space-2)" }}>
              <LegalList block={item.list} level={level + 1} />
            </div>
          )}
        </li>
      ))}
    </Tag>
  );
}

/* The table, stacked: a row's first cell leads it, its other cells each
   under their column's name. */
function LegalTable({ table, ...named }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", borderTop: "1px solid var(--border-hairline)" }} {...named}>
      {table.rows.map(([lead, ...cells], i) => (
        <div key={i} style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)", padding: "var(--space-3) 0", borderBottom: "1px solid var(--border-hairline)" }}>
          <p style={LEGAL_BODY}>
            <LegalWords words={{ bold: lead }} />
          </p>
          <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
            {cells.map((cell, c) => (
              <div key={c}>
                <dt style={{ ...legalType("label-medium"), color: "var(--text-secondary)" }}>{table.columns[c + 1]}</dt>
                <dd style={LEGAL_BODY}>
                  <LegalWords words={cell} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

/* One element of the text. `name(kind)` gives a top-level element its name and
   its place among its own kind; what a block holds is drawn unnamed. */
function LegalBlock({ block, name = () => ({}) }) {
  if (block.p) return <p style={LEGAL_BODY} {...name("paragraph")}><LegalWords words={block.p} /></p>;
  if (block.h3) return <h3 style={{ margin: "var(--space-2) 0 0", ...legalType("title-small"), color: "var(--on-surface)" }} {...name("subheading")}>{block.h3}</h3>;
  if (block.table) return <LegalTable table={block.table} {...name("table")} />;
  if (block.quote) {
    const { "data-node": node, "data-node-key": nodeKey } = name("quote");
    return (
      <Card as="blockquote" style={{ margin: 0 }} node={node} nodeKey={nodeKey}>
        {block.quote.map((inner, i) => (
          <LegalBlock key={i} block={inner} />
        ))}
      </Card>
    );
  }
  return <LegalList block={block} {...name("list")} />;
}

/* `fault` IS A FAILED `Accept` (jakob 2026-12-21, T1): the line, by cause,
   stands directly above `Accept`, the deletion's three lines in
   `TransportError`'s house line, and `Accept` stays, the retry. `faultShown`
   is the board's display value, so one line serves every chip state.
   `acceptBusy` and `acceptLabel` are its wait's holes: one button in every
   state, whose word follows the chip. `sections` is how many sections the
   specimen has, the count of the real text's; `unreachable` is the page's own
   failed read. */
function LegalPageBody({ title, unreachable, sections, tables = false, other, backLabel = "Back to settings", consent = false, fault, faultShown = "block", acceptBusy, acceptLabel, bothLanguages = false, doors }) {
  const texts = bothLanguages ? [] : [
    { language: "english", lang: "en", shown: "{{englishShown}}", text: legalSpecimen({ line: LEGAL_PLACEHOLDER, w: LEGAL_WORDS.english, sections, tables, other }) },
    { language: "german", lang: "de", shown: "{{germanShown}}", text: legalSpecimen({ line: LEGAL_PLACEHOLDER_DE, w: LEGAL_WORDS.german, sections, tables, other }) },
  ].map((copy) => {
    const counts = {};
    const name = (kind) => ({ "data-node": kind, "data-node-key": String((counts[kind] = (counts[kind] ?? 0) + 1)) });
    const drawn = (blocks) => blocks.map((block, i) => <React.Fragment key={i}>{LegalBlock({ block, name })}</React.Fragment>);
    return {
      ...copy,
      head: drawn(copy.text.head),
      body: copy.text.sections.map((section, i) => (
        <section key={i} id={copy.language === "english" ? `section-${i + 1}` : undefined} style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
          <h2 style={{ margin: 0, ...legalType("title-medium"), color: "var(--on-surface)" }} {...name("heading")}>
            {section.heading}
          </h2>
          {drawn(section.blocks)}
        </section>
      )),
    };
  });
  const imprintCounts = {};
  const imprintName = (kind) => ({ "data-node": kind, "data-node-key": String((imprintCounts[kind] = (imprintCounts[kind] ?? 0) + 1)) });
  const imprint =
    bothLanguages &&
    [
      ["de", { line: LEGAL_PLACEHOLDER_DE, w: LEGAL_WORDS.german }],
      ["en", { line: LEGAL_PLACEHOLDER, w: LEGAL_WORDS.english }],
    ].map(([lang, words]) => (
      <div key={lang} lang={lang} style={{ display: "contents" }}>
        {imprintSpecimen(words).map((section, i) => (
          <section key={i} style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
            <h2 style={{ margin: 0, ...legalType("title-medium"), color: "var(--on-surface)" }} {...imprintName("heading")}>
              {section.heading}
            </h2>
            {section.blocks.map((block, b) => (
              <React.Fragment key={b}>{LegalBlock({ block, name: imprintName })}</React.Fragment>
            ))}
          </section>
        ))}
      </div>
    ));
  const inEachLanguage = (part) =>
    texts.map((copy) => (
      <div key={copy.language} lang={copy.lang} style={{ display: copy.shown }} data-node-chip="language" data-node-key={copy.language}>
        {part(copy)}
      </div>
    ));
  return (
    <>
      <PageHeader title={title} backHref="/settings" backLabel={backLabel} node="header" />
      <div style={{ flex: 1, display: "{{loadingShown}}", flexDirection: "column", padding: "8px 24px 32px" }}>
        <div data-node="loading">
          <LoadingState />
        </div>
      </div>
      <div style={{ flex: 1, display: "{{readFaultShown}}", flexDirection: "column", alignItems: "flex-start", gap: "var(--space-3)", padding: "16px 24px" }} data-node="fault">
        <TransportError message={unreachable} />
        <Button variant="outline" size="sm" selfStart node="retry">
          Retry
        </Button>
      </div>
      <div style={{ flex: 1, overflow: "hidden", display: "{{textShown}}", flexDirection: "column", gap: "var(--space-6)", padding: "8px 24px 32px", overflowWrap: "anywhere" }} data-node="text">
        {imprint}
        {!bothLanguages && <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
          <button
            type="button"
            lang="{{languageCode}}"
            className="cg-state cg-focus cg-hit"
            style={{
              alignSelf: "flex-start",
              // The 48px target ends under the header, clear of its back arrow.
              marginTop: "var(--space-2)",
              background: "none",
              border: 0,
              padding: 0,
              cursor: "pointer",
              fontFamily: "var(--font-sans)",
              ...legalType("body-medium"),
              color: "var(--text-secondary)",
              textDecoration: "underline",
            }}
            data-node="language"
          >
            {"{{languageLine}}"}
          </button>
          {inEachLanguage((copy) => copy.head)}
          <FoldRow title="{{contentsWord}}" expanded="{{contentsExpanded}}" turn="{{contentsTurn}}" shown="{{contentsShown}}" node="contents" bodyNode="list" bodyStyle={{ gap: 0 }}>
            {inEachLanguage((copy) =>
              copy.text.sections.map((section, i) => (
                <a
                  key={i}
                  href={`#section-${i + 1}`}
                  className="cg-state cg-focus"
                  style={{ display: "flex", alignItems: "center", minHeight: 48, boxSizing: "border-box", padding: "var(--space-1) 0", ...legalType("body-medium"), color: "var(--on-surface)", textDecoration: "none" }}
                  data-node="jump"
                  data-node-key={String(i + 1)}
                >
                  {section.heading}
                </a>
              ))
            )}
          </FoldRow>
        </div>}
        {inEachLanguage((copy) => copy.body)}
        {consent && (
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)", marginTop: "var(--space-2)" }}>
            {fault && (
              <div style={{ display: faultShown }} data-node="fault">
                <TransportError message={fault} />
              </div>
            )}
            <Button style={{ width: "100%" }} busy={acceptBusy} busyLabel={acceptLabel} node="consent">
              Accept
            </Button>
          </div>
        )}
      </div>
      {doors && <LegalDoors shown="{{doorsShown}}" here={doors} style={{ padding: "0 24px 32px" }} />}
    </>
  );
}

/* THE HANDLE CHANGE, whole (`ChangeHandle`'s anatomy, shared the moment its
   confirm dialog drew it a second time). `value` is what the field holds. */
/* A COMMIT WAITING ON ITS FIELDS — the disabled-until-filled law drawn
   (readme §4, *Interaction states*; jakob 2026-10-05, the collected brief's D6,
   drawn by the final brief). A form's commit that cannot go yet stands where it
   always stands, visible and disabled at the 38%, with nothing on screen about
   why: the wait is self-evident (jakob 2026-11-12, the re-ask's 1). What it
   waits for is the button's SPOKEN description alone — `reason`, in a
   visually hidden span the button names in `aria-describedby`, so a listener
   hears `Waiting for your email` with the control and a sighted reader sees
   the disabled commit and nothing more. The first character in the last empty
   field wakes the commit and the description goes with the wait. Every reason
   is blessed (jakob 2026-10-05; copy-voice, *Commits that wait*).

   `waiting` false draws the live commit alone, for a state whose fields are
   filled. `variant` passes to the button, `outline` for the cancelled key
   step's `Show my key` (jakob 2026-12-21, G3).

   `node` names the commit where a registered board places it (design ⇄ impl
   seam 002): the button is its `action`. The spoken description is no node —
   nothing of it is drawn. */
function WaitingCommit({ id, label, reason, waiting = true, variant, node }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }} data-node={node}>
      {waiting && reason && (
        <span id={`${id}-waits`} style={SR_ONLY}>
          {reason}
        </span>
      )}
      <Button style={{ width: "100%" }} variant={variant} disabled={waiting} describedBy={waiting && reason ? `${id}-waits` : undefined} node={node && "action"}>
        {label}
      </Button>
    </div>
  );
}

/* The names are the `changeHandle` prefix's (design ⇄ impl seam 082): both
   boards register them — the field is `handle`, named for what it changes, as
   the credential family names its fields, and the commit is `commit`. */
function ChangeHandleBody({ value = "" } = {}) {
  return (
    <>
      <PageHeader backHref="/settings" backLabel="Back to settings" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "8px 24px 32px", overflow: "hidden" }}>
        <h1
          style={{
            margin: 0,
            fontSize: "var(--text-headline-small)",
            letterSpacing: "var(--text-headline-small--letter-spacing)",
            lineHeight: "var(--text-headline-small--line-height)",
            fontWeight: "var(--text-headline-small--font-weight)",
          }}
          data-node="title"
        >
          Change your handle
        </h1>

        <div style={{ marginTop: 32 }}>
          <TextField
            id="new-handle"
            label="New handle"
            kind="handle"
            enterKeyHint="go"
            value={value}
            hint="3 to 30 characters: letters, numbers and underscore. Handles are always lowercase."
            node="handle"
          />
        </div>

        <div style={{ marginTop: 24 }}>
          <WaitingCommit id="change-handle" label="Change handle" reason="Waiting for a new handle" waiting={!value} node="commit" />
        </div>
      </div>
    </>
  );
}

/* THE REPORT PAGE, whole (`ReportProblem`'s anatomy, shared the moment its
   empty state drew it a second time). `words` is what the field holds.
   `Send by email` is live whatever the field holds — the carve-out from the
   disabled-until-filled law (readme §4, *Interaction states*; jakob
   2026-10-05): the law gates commits, and a handoff that only prefills
   another app's draft is not one.

   THE `To` ROW CARRIES A COPY CONTROL, ALWAYS (jakob 2026-11-30, 28d: "give
   the email adress as copy to clipboard option"): the invite link's copy
   glyph (`PayoutAddress`'s control, drawn here as `ReportCopyGlyph`), named
   `Copy the address`, the master's own name. It stands whatever the device
   has for mail, because a browser cannot know. A copy the browser refuses
   is silent: no `Copied`, the address stays selectable text, no line and no
   `Retry` (jakob 2026-12-03, question 12).

   REGISTERED under `reportProblem` (seam 505): the band `header`, the field
   `whatHappened`, the four rows `facts.to` / `.version` / `.runningOn` /
   `.time` with the copy control `facts.to.copy`, the line under them
   `note`, `Send by email`
   `commit`, and the copy's `Copied` the page's `snackbar` (`copied`, drawn
   on `ReportProblem` alone). The headline and the lead are the page's
   words, unnamed. */
function ReportCopyGlyph({ node }) {
  return (
    <button
      type="button"
      aria-label="Copy the address"
      onClick={() => {}}
      data-node={node}
      className="cg-state cg-focus cg-hit"
      style={{
        width: "32px",
        height: "32px",
        display: "grid",
        placeItems: "center",
        border: 0,
        background: "none",
        borderRadius: "var(--radius-full)",
        color: "var(--text-secondary)",
        padding: 0,
        cursor: "pointer",
        flex: "none",
      }}
    >
      <Icon name="content_copy" size={18} />
    </button>
  );
}

function ReportProblemBody({ words, copied }) {
  return (
    <>
      <PageHeader backHref="#" backLabel="Back" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "8px 24px 32px", overflow: "hidden" }}>
        <h1
          style={{
            margin: 0,
            fontSize: "var(--text-headline-small)",
            letterSpacing: "var(--text-headline-small--letter-spacing)",
            lineHeight: "var(--text-headline-small--line-height)",
            fontWeight: "var(--text-headline-small--font-weight)",
          }}
        >
          Report a problem
        </h1>
        <p
          style={{
            margin: "8px 0 0",
            fontSize: "var(--text-body-medium)",
            fontWeight: "var(--text-body-medium--font-weight)",
            lineHeight: "var(--text-body-medium--line-height)",
            letterSpacing: "var(--text-body-medium--letter-spacing)",
            color: "var(--text-secondary)",
          }}
        >
          Sending opens your email with everything below filled in — nothing goes until you send it there.
        </p>

        <div style={{ marginTop: 24 }}>
          <TextField id="report-what-happened" label="What happened" rows={4} value={words ?? ""} node="whatHappened" />
        </div>

        <div style={{ marginTop: 24, display: "flex", flexDirection: "column" }} data-node="facts">
          <FactRow label="To" value={REPORT_ADDRESS} action={<ReportCopyGlyph node="copy" />} node="to" />
          <FactRow label="Version" value={RUNNING_VERSION} node="version" />
          <FactRow label="Running on" value="Firefox on Ubuntu" cut node="runningOn" />
          <FactRow label="Time" value="01.10.2026, 14:32" last node="time" />
        </div>

        <div style={{ marginTop: 12 }}>
          <QuietNote node="note">
            That's all that goes with your words — no account, no key, nothing you've posted.
          </QuietNote>
        </div>

        <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 8 }}>
          <Button style={{ width: "100%" }} node="commit">Send by email</Button>
        </div>
      </div>
      {copied && (
        <span style={{ display: copied }}>
          <Snackbar message="Copied" offset={16} node="snackbar" />
        </span>
      )}
    </>
  );
}

/* `emailPending` and `deleting` are the two in-flight account acts the page
   reads back (jakob 2026-10-01, audit K3.21 and K3.22): an email change with
   a side still owed, and a confirmed deletion in its grace. Each changes one
   row's status, and the deletion also brings its band, which rides every
   logged-in surface and sits under an inner page's header.

   `recoveryStatus`,
   `backupFootnote` and `clearingFootnote` are the three readings `backup`
   decides, and default to its; `EraseConfirm` passes its backup chip's holes,
   so the page under its dialog agrees with the dialog. `install` is the
   install row's display (round 39) — left out, the row is not drawn.

   The element names are the `settings` prefix's (design ⇄ impl seam 059/061):
   `Settings` and `SettingsHidden` register them, and every other board this
   page stands on renders them stripped. A group is named for its heading, the
   two unheaded ones for what the page's own note calls them — leaving and
   ending — and a row by one word for what it is. The sessions are keyed by
   their position, this device first: two devices can carry one name. */
/* THE TWO SECTION "?" (jakob 2026-11-12, the re-ask's 8 (a)): Settings alone
   carries a "?" beside a section heading that needs it, and the background
   that stood on the page moves behind it whole — copy-voice, *The "?"
   dialogs*. Each opens a plain dialog titled by its heading, `HelpDialog`'s
   shape as `SettingsInstallHelp` draws it on this page. `helpChip` draws the
   two open states on `Settings` (its `help` chip); the dialogs are drawn
   copies and carry no name. */
/* Giving an opinion's text is one paragraph naming the three inputs (jakob
   2026-11-12: "one or a couple actual sentences instead of two disconnect
   ones") — drafted from the rows' labels and their old hints, review-pending. */
const GIVING_AN_OPINION_HELP = "Three ways to give an opinion: the pad opens on a tap, and you drift to where it feels right; sliders give each side of the opinion its own slider; typed values take both numbers exactly.";
const READING_HELP = "Every feed starts from what it shows, and a change made inside a feed lasts until you change it back. Both choices stay on this device.";

/* THE DELETION BAND'S REFUSED `Cancel` (jakob 2026-12-16, point 17, B), drawn
   on `FeedDeleting` and `SettingsDeleting` by their `cancel` chip: `failed`
   keeps the sentence on its line and stands `That didn't go through.` with
   `Retry` under it, `Cancel` gone (`DeletionBand`'s `fault`). */
const DELETION_CANCEL_CHIP = { cancel: { editor: "enum", options: ["rest", "failed"], default: "rest" } };
const DELETION_CANCEL_VALS = `bandFaultShown: this.props.cancel === "failed" ? "block" : "none", bandCancelShown: this.props.cancel === "failed" ? "none" : "inline-block"`;
const DELETION_BAND_HOLES = { fault: "{{bandFaultShown}}", cancel: "{{bandCancelShown}}" };

/* THE KEY STEP (the launch round; jakob 2026-12-07: "we try our very best
   that the user does not loose his key when deleting the account"). One step
   wherever a key could be lost or left behind: the sign-out without a backup
   (`SignOutConfirm`, above its three answers), the deletion's request and its
   grace page (`DeleteAccount`, `DeleteAccountPending`) and the frozen screen
   (`AccountFrozen`). The key is SHOWN, not offered behind a door, because a
   door is missable (jakob 2026-12-07, point 3). The step never blocks: the
   surface's own answers stay live beside it, and going on without copying
   is pressing one of them. The key is the person's, in their custody; the
   step only shows what this device already holds.

   ITS LEAD is the frozen screen's blessed sentence (jakob 2026-12-21, point
   17), one step and one lead everywhere: `Your key is yours to keep. Copy it
   before you go.` Then the two encodings, each with its copy, in `YourKey`'s
   labels and its copy names, so the export reads the same wherever it shows.

   THE GATES ARE `YourKey`'S. `gate` = `open` draws the key shown: a browser
   that still keeps the seed asks nothing, and Android asks the phone's own
   unlock first (a system prompt, not drawn). `code` draws a browser whose
   seed is sealed behind its backup: `YourKeyGate`'s sentence, field and
   `Show my key` in the step's place, the key shown once the code opens the
   backup. `no-backup` is that form after `Show my key` found no backup on
   the server: the field keeps what was typed and `YourKeyGate`'s line stands
   between it and `Show my key` (jakob 2026-12-23, answers 137, 2).
   `cancelled` draws Android after the phone's own unlock was
   cancelled: the lead and `Show my key`, which asks for the unlock again
   (jakob 2026-12-21, K6), outlined, so the filled action under the step
   stays the one filled button (jakob 2026-12-21, G3). `fault` draws a kept
   key that could not be read: the lead, and under it the line `YourKey` reads
   for that failure, `This browser no longer holds your key.`, in the failure
   voice, with no key, no field and no button (jakob 2026-12-23, M12 and M14).

   `unkept` draws the second line under the lead, `This device won't keep
   it.`, for an applicant deleting at once on a device whose don't-remember
   switch is on (jakob 2026-12-21, K3): `true`, or a display value the host's
   chip sets.

   REGISTERED under the host's prefix as `node` (seam 002): `lead`, `unkept`,
   the two blocks `pem` and `hex` with their `label`, `copy` and `value`; for
   the gate `sealed`, the field `current` and the commit `show`; for the
   failed read and for the missing backup the line, `fault`, the two never
   standing together. */
const KEY_STEP_PEM = "-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIHq2ZP9c1sVe0mQ4bT8xLp3RkA6yNfW5jChD7uXsG2vB\n-----END PRIVATE KEY-----";
const KEY_STEP_HEX = "7ab664ff5cd6c55ed264386d3f312e9dd1900eb235f5b98c2843eee5ec1b6bc1";
const KEY_STEP_TEXT = (role) => ({
  fontSize: `var(--text-${role})`,
  lineHeight: `var(--text-${role}--line-height)`,
  letterSpacing: `var(--text-${role}--letter-spacing)`,
  fontWeight: `var(--text-${role}--font-weight)`,
});
/* THE FROZEN LINE (jakob 2026-12-04, Z1; the address jakob 2026-12-21, point 1),
   the whole statement of both frozen screens (`AccountFrozen`,
   `AccountFrozenHold`): the same words for every kind of freeze, never a
   reason. The address is `Contact`'s, the support mailbox, and it never
   breaks across lines, its full stop kept with it. */
function FrozenLine() {
  return (
    <p style={{ margin: 0, ...KEY_STEP_TEXT("body-large"), color: "var(--on-surface)" }} data-node="line">
      This account is frozen. Write to <span style={{ whiteSpace: "nowrap" }}>{`${CONTACT_ADDRESS}.`}</span>
    </p>
  );
}
function KeyStepBlock({ label, value, copyLabel, node }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }} data-node={node}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ flex: 1, ...KEY_STEP_TEXT("label-large"), color: "var(--on-surface)" }} data-node="label">
          {label}
        </span>
        <InlineAction ariaLabel={copyLabel} onClick={() => {}} className="cg-row-action" node="copy">
          Copy
        </InlineAction>
      </div>
      <p
        data-node="value"
        style={{
          margin: 0,
          padding: "12px",
          border: "1px solid var(--border-field)",
          borderRadius: "var(--radius-extra-small)",
          fontFamily: "var(--font-mono)",
          ...KEY_STEP_TEXT("body-small"),
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          color: "var(--text-body)",
        }}
      >
        {value}
      </p>
    </div>
  );
}
function KeyStep({ gate = "open", id = "key-step", node = "export", unkept }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, textAlign: "left" }} data-node={node}>
      <p style={{ margin: 0, ...KEY_STEP_TEXT("body-medium"), color: "var(--text-secondary)" }} data-node="lead">
        Your key is yours to keep. Copy it before you go.
      </p>
      {unkept && (
        <p style={{ margin: 0, display: unkept === true ? undefined : unkept, ...KEY_STEP_TEXT("body-medium"), color: "var(--text-secondary)" }} data-node="unkept">
          This device won't keep it.
        </p>
      )}
      {gate === "cancelled" ? (
        <WaitingCommit id={`${id}-show`} label="Show my key" waiting={false} variant="outline" node="show" />
      ) : gate === "code" || gate === "no-backup" ? (
        <>
          <p style={{ margin: 0, ...KEY_STEP_TEXT("body-medium"), color: "var(--text-secondary)" }} data-node="sealed">
            On this browser your key is sealed inside its backup.
          </p>
          <TextField id={`${id}-code`} label="Current recovery code" mono enterKeyHint="go" placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX" value={gate === "no-backup" ? "7Q3ZD-XK9P2-M4TVE-0RH8N-1WYB6G" : ""} node="current" />
          {gate === "no-backup" && (
            <div data-node="fault">
              <TransportError message="There's no backup on the server to open." />
            </div>
          )}
          <WaitingCommit id={`${id}-show`} label="Show my key" reason="Waiting for your recovery code" waiting={gate !== "no-backup"} node="show" />
        </>
      ) : gate === "fault" ? (
        <div data-node="fault">
          <TransportError message="This browser no longer holds your key." />
        </div>
      ) : (
        <>
          <KeyStepBlock label="PEM (PKCS#8)" copyLabel="Copy the PEM block" value={KEY_STEP_PEM} node="pem" />
          <KeyStepBlock label="Raw hex — Ed25519 private key" copyLabel="Copy the raw hex" value={KEY_STEP_HEX} node="hex" />
        </>
      )}
    </div>
  );
}

function SettingsBody({ handleChip = false, formsChip = false, helpChip = false, answersChip = false, backup = "made", forget = false, keptPicks = 0, emailPending = false, deleting = false, hidden = "3", recoveryStatus, backupFootnote, clearingFootnote, install } = {}) {
  return (
    <>
      <PageHeader title="Settings" backHref="/profile" backLabel="Back to your profile" node="header" />
      {deleting && <DeletionBand days={6} {...(deleting === "chip" ? DELETION_BAND_HOLES : {})} node="deletionBand" />}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "var(--space-6)", padding: "24px 24px 32px" }}>
        <SettingsGroup
          bare
          label="Theme"
          node="theme"
        >
          <div>
            <SegmentedFilter
              block
              ariaLabel="Theme"
              value="auto"
              options={[
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
                { value: "auto", label: "Auto" },
              ]}
              node="picker"
            />
          </div>
        </SettingsGroup>

        <SettingsGroup
          label="Giving an opinion"
          footnote="Press and hold instead, and a small positive one is signed on the spot."
          help={<HelpDot ariaLabel="Giving an opinion" onOpen={() => {}} node="help" />}
          node="stance"
        >
          <SettingsRow
            name="settings-stance-input"
            selected
            label="The pad"
            node="pad"
          />
          <SettingsRow
            name="settings-stance-input"
            selected={false}
            label="Sliders"
            node="sliders"
          />
          <SettingsRow
            name="settings-stance-input"
            selected={false}
            label="Typed values"
            node="typed"
          />
        </SettingsGroup>

        <SettingsGroup
          label="Writing"
          footnote="A post's license is settled when it is first signed and never changes."
          node="writing"
        >
          <SettingsRow label="Default license" value="Public domain" onOpen={() => {}} node="license" />
        </SettingsGroup>

        {/* THE EXACT VALUES ARE A READING SETTING, and a client-local one —
            like the theme, never an L2 preference (jakob's ruling, backlog item
            53). Off is the drawn state because glyph-first is the product's
            default: the faces and the tag objects carry every PAIR until a
            reader asks for the digits. Scores and ranks are not pairs and are
            drawn either way. */}
        <SettingsGroup
          label="Reading"
          help={<HelpDot ariaLabel="Reading" onOpen={() => {}} node="help" />}
          node="reading"
        >
          <SettingsRow label="What your feed shows" value="Posts" onOpen={() => {}} node="feed" />
          <SettingsRow
            checked={false}
            label="Show exact values"
            status="The number pairs behind the faces."
            onOpen={() => {}}
            node="exact"
          />
        </SettingsGroup>

        {/* HIDING IS A READING SETTING THAT IS NOT THIS DEVICE'S (the private-
            viewer-state round). It sits beside Reading because that is the
            activity it belongs to — a reader who wants their feed quieter looks
            where the feed's own default lives — and in a group of its own
            because the Reading "?"'s promise, that both its choices stay
            on this device, is not true of a hidden account: that list follows
            the account everywhere. Its count is bare, the row's label having
            already said what is counted (§3); with nobody hidden the row goes
            inert and reads `None`, since a tap that can only open an empty
            sheet is a tap spent on nothing. */}
        <SettingsGroup
          label="People"
          footnote="Nothing changes for them. Your opinions on them still count in your friends' feeds until you walk them back."
          node="people"
        >
          <SettingsRow label="Hidden accounts" value={hidden} onOpen={() => {}} node="hidden" />
        </SettingsGroup>

        {/* THE VEIL IS AN ACCOUNT PREFERENCE, NOT THIS DEVICE'S (jakob
            2026-10-09): a value set on the web must reach every app — the
            iOS guideline for sensitive user content allows the unveil only
            when it is turned on via the website, so the choice travels with
            the account; Android carries the switch itself (Play has no
            web-only rule). One switch, off by default — never a sheet
            (jakob's shape). It stands in a group of its own for the same
            reason hiding does: the Reading "?"'s this-device promise
            is not true of it. */}
        <SettingsGroup label="Sensitive content" node="sensitive">
          <div>
          <div style={{ display: answersChip ? "{{unveilRestShown}}" : "block" }}>
            <SettingsRow
              checked={false}
              label="Always unveil sensitive content"
              onOpen={() => {}}
              node="unveil"
            />
          </div>
          {/* THE SWITCH'S WRITE FAILED (jakob 2026-12-03, question 66 (a)):
              the switch goes back and the row's second line reads the
              comfort's revert, `That didn't go through.` with `Retry` at its
              end. A drawn copy beside the named row, so no path moves. */}
          {answersChip && (
            <div style={{ display: "{{unveilFailedShown}}" }}>
              <SettingsRow
                label="Always unveil sensitive content"
                status={<><span role="alert" style={{ color: "var(--text-failure)" }}>That didn&apos;t go through.</span>{" "}<InlineAction size="sm" onClick={() => {}}>Retry</InlineAction></>}
                inert
                trailing={<Switch checked={false} decorative />}
              />
            </div>
          )}
          </div>
        </SettingsGroup>

        <SettingsGroup
          label="Key backup"
          footnote={
            backupFootnote ??
            (backup === "none"
              ? "Your key signs everything you publish and lives only in this browser. Until you make a recovery code, it can't be brought back."
              : "Your key signs everything you publish and lives only in this browser. Your recovery code is the only way back.")
          }
          node="backup"
        >
          <SettingsRow
            label="Recovery code"
            status={recoveryStatus ?? (backup === "none" ? "Not made yet" : "Last created 12.08.2026")}
            onOpen={() => {}}
            node="recovery"
          />
          <SettingsRow label="Your key" onOpen={() => {}} node="key" />
          {/* THE KEPT PICKS' BATCH AFTER CLOSE: `KeptPicksSeal`'s Close
              leaves for this page while the batch goes on, its wait the
              closed ring on each target; while it signs this row is gone, and
              a batch that fails is one row on `DidntSign` (jakob 2026-11-30,
              16b + 22). */}
          {keptPicks > 0 && <SettingsRow label={`${keptPicks} kept ${keptPicks === 1 ? "pick" : "picks"} waiting`} onOpen={() => {}} node="kept" />}
        </SettingsGroup>

        {/* WHAT CLEARING THIS DATA ERASES (jakob 2026-10-13, seams 164 and
            166; the settings round). A reader can clear the app's data from
            the phone's own storage screen, or uninstall, and the key goes
            with it — the one loss nothing on the server can undo. An app
            cannot write into Android's App-info page, so the warning lives
            here, and the system's own door is routed to it: the manifest's
            `android:manageSpaceActivity` turns App-info's "Clear data" into
            "Manage space", which opens settings at this group, and
            `android:hasFragileUserData="true"` makes the uninstall dialog
            offer to keep the data. The section reads device state only; no
            server field rides it.

            THE KEY LEADS, AND THE ACCOUNT IS NAMED (jakob 2026-10-13: "Even
            more emphasis on KEY. if they miss it their account is gone for
            good"). The footnote opens on where the key lives and says, in its
            second sentence, that clearing erases it and that without the
            recovery code the account is gone for good — before anything else
            is listed. With no code yet that sentence drops its condition. The
            draft, the kept picks and the choices kept on this device follow,
            and the seen list last: it is a copy of the server's and returns
            on the next sign-in (PR-52), so the words never claim it is lost.

            THE WIPE IS THE GROUP'S LAST ROW, and its one row wherever the
            install row is not shown (jakob 2026-10-13: "Settings
            needs the wipe everything from this device yes. ofcourse with
            warnings and stuff"). `Erase everything from this browser` — in
            the app `…from this app` — is an action row, quiet like `Sign
            out`: the weight of an irreversible act lives in the think-twice
            dialog it raises (`EraseConfirm`), never in a red row. It is also
            what "Manage space" opens onto, so the system's own door ends at a
            real erase, behind the warning.

            The heading is one string for both platforms, and the group
            stands after Key backup because the loss it warns of is the
            key's. */}
        <SettingsGroup
          label="Clearing data"
          footnote={
            clearingFootnote ??
            (backup === "none"
              ? "Clear CoGra's data here and the key is erased with it — your account is gone for good. Your draft, any kept picks and the choices kept on this device go too, and you're signed out."
              : "Clear CoGra's data here and the key is erased with it — without your recovery code, your account is gone for good. Your draft, any kept picks and the choices kept on this device go too, and you're signed out.")
          }
          node="clearing"
        >
          {install === undefined ? (
            <SettingsRow action label="Erase everything from this browser" onOpen={() => {}} node="erase" />
          ) : (
            /* THE INSTALL ROW (round 39, jakob 2026-11-11, seam 285): one row
               that adds the web app to the home screen, in the group whose
               rows concern the app on this device. It leads the group, the
               wipe staying last. It stands only where the browser can install
               the app and it is not installed already, so `install` is its
               display — absent on every board but `Settings`' chip. The
               hairline after it is the group's own, drawn inside the wrapper
               so an absent row leaves the card as it was. */
            <div>
              <div style={{ display: install }}>
                <SettingsRow label="Add CoGra to your home screen" onOpen={() => {}} node="install" />
                <div aria-hidden="true" style={{ height: 1, marginLeft: "var(--space-4)", background: "var(--border-hairline)" }} />
              </div>
              <SettingsRow action label="Erase everything from this browser" onOpen={() => {}} node="erase" />
            </div>
          )}
        </SettingsGroup>

        <SettingsGroup
          label="Sessions"
          node="sessions"
        >
          <SettingsRow label="Firefox on Ubuntu" status="This browser" inert cut node="session" nodeKey="1" />
          <div>
          <div style={{ display: answersChip ? "{{sessionRestShown}}" : "block" }}>
            <SettingsRow
              label="Pixel 8"
              cut
              status="Last used 2d"
              inert
              trailing={
                <InlineAction onClick={() => {}} className="cg-row-action" node="revoke">
                  Revoke
                </InlineAction>
              }
              node="session"
              nodeKey="2"
            />
          </div>
          {/* A REVOKE THAT DID NOT GO THROUGH (jakob 2026-12-03, question 60
              (a)): the session's row stays, and `That didn't go through.`
              stands last on it in the failure voice with `Retry` at its end,
              which asks the same revoke again. A drawn copy, so no path
              moves. */}
          {answersChip && (
            <div style={{ display: "{{sessionFailedShown}}" }}>
              <SettingsRow
                label="Pixel 8"
                cut
                status={<>Last used 2d<br /><span role="alert" style={{ color: "var(--text-failure)" }}>That didn&apos;t go through.</span>{" "}<InlineAction size="sm" onClick={() => {}}>Retry</InlineAction></>}
                inert
              />
            </div>
          )}
          </div>
          <SettingsRow
            label="Unnamed device"
            status="Last used 12.08.2026"
            inert
            cut
            trailing={
              <InlineAction onClick={() => {}} className="cg-row-action" node="revoke">
                Revoke
              </InlineAction>
            }
            node="session"
            nodeKey="3"
          />
          <SettingsRow action label="Sign out everywhere else" onOpen={() => {}} node="elsewhere" />
        </SettingsGroup>

        <SettingsGroup
          label="Credentials"
          node="credentials"
        >
          {formsChip ? (
            /* A FORM'S SUBMIT FAILING AFTER CLOSE (round 43; jakob 2026-11-12,
               the re-ask's 9 (a)): Close on a signed-in plain form leaves for
               settings and the submit goes on; one that does not go through
               says so on the form's own row — `That didn't go through.`, the
               Handle row's failed line, with no `Retry` (a password change
               would need the passwords typed again) — and the row's tap opens
               the form again. While the submit runs, the row reads the form's
               own in-flight label and refuses a second open, the Handle row's
               `Changing handle…` (jakob 2026-11-12, 8). The waiting and failed
               states are drawn copies; the rest row alone carries the name. */
            <div>
              <div style={{ display: "{{passwordRestShown}}" }}>
                <SettingsRow label="Password" status="Changed 21d" onOpen={() => {}} node="password" />
              </div>
              <div style={{ display: "{{passwordChangingShown}}" }}>
                <SettingsRow label="Password" status="Changing password…" inert />
              </div>
              <div style={{ display: "{{passwordFailedShown}}" }}>
                <SettingsRow
                  label="Password"
                  status={<span role="alert" style={{ color: "var(--text-failure)" }}>That didn&apos;t go through.</span>}
                  onOpen={() => {}}
                />
              </div>
            </div>
          ) : (
            <SettingsRow label="Password" status="Changed 21d" onOpen={() => {}} node="password" />
          )}
          {handleChip ? (
            /* THE HANDLE CHANGE AFTER CLOSE (round 37, jakob 2026-11-11: "yep"):
               the dialog and the form leave to settings and the change goes on;
               its wait and its answer stand on this row — the change's own
               in-flight label in the second line, the row refusing a second
               open until the answer comes (the row-line pattern); a failure as
               the hidden-accounts row says one, `That didn't go through.` with
               `Retry` in the trailing slot; a handle someone took first in the
               dialog's own words, the row still opening the form. The old
               handle stands as the value until the change is taken. The
               states are drawn copies; the rest row alone carries the names. */
            <div>
              <div style={{ display: "{{handleRestShown}}" }}>
                <SettingsRow label="Handle" value="@sol" onOpen={() => {}} node="handle" />
              </div>
              <div style={{ display: "{{handleChangingShown}}" }}>
                <SettingsRow label="Handle" value="@sol" status="Changing handle…" inert />
              </div>
              <div style={{ display: "{{handleFailedShown}}" }}>
                <SettingsRow
                  label="Handle"
                  value="@sol"
                  status={<span role="alert" style={{ color: "var(--text-failure)" }}>That didn&apos;t go through.</span>}
                  trailing={<InlineAction size="sm" onClick={() => {}}>Retry</InlineAction>}
                  inert
                />
              </div>
              <div style={{ display: "{{handleTakenShown}}" }}>
                <SettingsRow
                  label="Handle"
                  value="@sol"
                  status={<span role="alert" style={{ color: "var(--text-failure)" }}>That handle is taken.</span>}
                  onOpen={() => {}}
                />
              </div>
            </div>
          ) : (
            <SettingsRow label="Handle" value="@sol" onOpen={() => {}} node="handle" />
          )}
          {formsChip ? (
            <div>
              <div style={{ display: "{{emailRestShown}}" }}>
                <SettingsRow label="Email" value="sol@solferreira.art" status={emailPending ? "Change pending" : undefined} onOpen={() => {}} node="email" />
              </div>
              <div style={{ display: "{{emailChangingShown}}" }}>
                <SettingsRow label="Email" value="sol@solferreira.art" status="Changing email…" inert />
              </div>
              <div style={{ display: "{{emailConfirmingShown}}" }}>
                <SettingsRow label="Email" value="sol@solferreira.art" status="Confirming the code…" inert />
              </div>
              <div style={{ display: "{{emailFailedShown}}" }}>
                <SettingsRow
                  label="Email"
                  value="sol@solferreira.art"
                  status={<span role="alert" style={{ color: "var(--text-failure)" }}>That didn&apos;t go through.</span>}
                  onOpen={() => {}}
                />
              </div>
            </div>
          ) : (
            <SettingsRow
              label="Email"
              value="sol@solferreira.art"
              status={emailPending ? "Change pending" : undefined}
              onOpen={() => {}}
              node="email"
            />
          )}
        </SettingsGroup>

        {/* ABOUT SITS AFTER CREDENTIALS AND BEFORE LEAVING (jakob's ruling, the
            batch-rulings round). The page's order is frequency, not taxonomy,
            and these rows are the least-reached on it — nobody opens settings
            to re-watch an intro. They stand together because they are one kind
            of row: doors onto words about the product, or ways to answer it,
            none of them a setting.

            NO FOOTNOTE. A group's footnote carries the fact a reader needs once
            and never again, and there is none here — every row's label already
            says exactly what it opens.

            PRIVACY AND TERMS ARE DOORS ONTO PLAIN READING PAGES (jakob
            2026-12-03, question 31 (a)): `Privacy Policy` and `Terms`, a title, the
            text scrolling, Back — the shape drawn with placeholder paragraphs
            until jakob's text drops in. The join form's two doors open the
            same pages. `Imprint` stands after them, the third reading page
            (jakob 2026-12-22): these three rows are a signed-in reader's
            doors, as the foot line is a signed-out one's (`LegalDoors`).

            THE SUPPORT STACK JOINS IT (jakob, 2026-10-01): `What's new`,
            whose value is the version running here and which opens the
            release chronicle (`WhatsNew`); `Report a problem`, the structured
            report (`ReportProblem`); and `Contact`, a plain mail door kept
            apart so reports stay reports. They sit after About CoGra and
            before the legal pair — the product's own words first, then the
            ways to answer it, then the documents. Both lead to
            `contact@cogra.me` (jakob 2026-12-21, O-M4). */}
        <SettingsGroup label="About" node="about">
          <SettingsRow label="Watch the intro again" onOpen={() => {}} node="intro" />
          <SettingsRow label="About CoGra" onOpen={() => {}} node="aboutCogra" />
          <SettingsRow label="What's new" value={RUNNING_VERSION} onOpen={() => {}} node="whatsNew" />
          <SettingsRow label="Report a problem" onOpen={() => {}} node="report" />
          <SettingsRow label="Contact" value={CONTACT_ADDRESS} onOpen={() => {}} node="contact" />
          <SettingsRow label="Privacy Policy" onOpen={() => {}} node="privacy" />
          <SettingsRow label="Terms" onOpen={() => {}} node="terms" />
          <SettingsRow label="Imprint" onOpen={() => {}} node="imprint" />
        </SettingsGroup>

        <SettingsGroup ariaLabel="Sign out" node="leaving">
          <div>
          <div style={{ display: answersChip ? "{{lockIssuedShown}}" : "block" }}>
            <SettingsRow
              checked={forget}
              label="Don't remember this account on this device"
              status="Your key, your draft, any kept picks and what you've seen are cleared from this browser when you sign out."
              onOpen={() => {}}
              node="forget"
            />
          </div>
          {/* A DEVICE LOCK THE SERVER WOULD NOT ISSUE (jakob 2026-12-03,
              question 38; the place blessed by jakob 2026-12-03): turning the switch
              on asks for a lock, and a refusal reads as a comfort's failed
              switch does: the switch goes back and the row's second line
              reads the limit line, in the failure voice, with no
              `Retry`, since trying again cannot help within the hour. A drawn
              copy, so no path moves. */}
          {answersChip && (
            <div style={{ display: "{{lockRefusedShown}}" }}>
              <SettingsRow
                label="Don't remember this account on this device"
                status={<span role="alert" style={{ color: "var(--text-failure)" }}>Limit reached for now. Try again in a little while.</span>}
                inert
                trailing={<Switch checked={false} decorative />}
              />
            </div>
          )}
          </div>
          <SettingsRow action label="Sign out" onOpen={() => {}} node="leave" />
        </SettingsGroup>

        {/* DELETING THE ACCOUNT IS THE LAST ROW, IN ITS OWN GROUP, QUIET AT REST
            (jakob's ruling, the account-deletion round). The weight of this act
            lives in the flow it opens, not in a red row on a page a reader came
            to for the theme: a row shouting at eight neighbours is a row that
            makes the whole page feel dangerous, and a reader who has decided
            does not need to be argued with.

            IT IS A NAVIGATING ROW, NOT AN ACTION ROW. Sign out happens on the
            press — asking first only when it would take the only copy of an
            unbacked key (`SignOutConfirm`); this opens a surface, and the chevron is the system's one
            promise that it does. That is also why the label is a verb phrase
            where `SettingsRow`'s own note asks for a noun: the row names a task
            rather than a setting, and `Account deletion` would be the page's
            only piece of bureaucratic English. The chevron keeps the promise the
            verb might otherwise break.

            NO FOOTNOTE (jakob 2026-11-12): the chevron already promises a
            surface, and `DeleteAccount` says what goes, what stays and how
            the deletion is confirmed. */}
        <SettingsGroup ariaLabel="Delete account" node="ending">
          <div style={{ opacity: answersChip ? "{{deleteOpacity}}" : undefined }}>
            <SettingsRow label="Delete account" status={deleting ? "Deletion in 6 days" : undefined} onOpen={() => {}} node="delete" />
          </div>
        </SettingsGroup>        {/* AN APPLICANT'S DELETION REFUSED WHILE THE REGISTRATION IS SENT AND
            NOT LANDED (jakob 2026-12-03, question 61 (a); `DeleteAccount`): the request closes onto this page, the
            row wears its locked look and the snackbar answers. Drawn inline
            at the page's foot, where the row it answers ends the page, so it
            covers nothing. */}
        {answersChip && (
          <div style={{ display: "{{deleteLockedShown}}" }}>
            <Snackbar message="You can delete your account once your registration lands." inline />
          </div>
        )}
      </div>
      {helpChip && (
        <>
          <div style={{ display: "{{helpOpinionShown}}" }}>
            <DialogSurface onScrimPress={() => {}} title="Giving an opinion" body={GIVING_AN_OPINION_HELP} actions={<Button>Close</Button>} />
          </div>
          <div style={{ display: "{{helpReadingShown}}" }}>
            <DialogSurface onScrimPress={() => {}} title="Reading" body={READING_HELP} actions={<Button>Close</Button>} />
          </div>
        </>
      )}
    </>
  );
}

/* ── Restore's body (readme §13, entry; the key-loss round) ──────────────────
   What `Restore` draws, and what its two refused states draw — one body, so
   the three boards differ in the line the field wears and in nothing else.
   The heading stands alone over the field (jakob 2026-11-12). `value` seeds the field for a state
   whose line answers something typed; `error` is the field's M3 error line;
   `lockRefused` a device lock the server would not issue (round 82, jakob
   2026-12-03, question 38): the box ticked, the limit line above
   the commit in `SignInLimited`'s voice. `fault` is any other line in that
   place, the box as the reader left it (jakob 2026-12-23, answers 137, 5 and 6). */
function RestoreBody({ value = "", error, lockRefused = false, fault }) {
  const line = lockRefused ? "Limit reached for now. Try again in a little while." : fault;
  return (
    <>
      <PageHeader backHref="#" backLabel="Back" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "8px 24px 32px", overflow: "hidden" }}>
        <h1
          style={{
            margin: 0,
            fontSize: "var(--text-headline-small)",
            letterSpacing: "var(--text-headline-small--letter-spacing)",
            lineHeight: "var(--text-headline-small--line-height)",
            fontWeight: "var(--text-headline-small--font-weight)",
          }}
        >
          Restore your key
        </h1>
        <div style={{ marginTop: 32 }}>
          <TextField id="recovery-code" label="Recovery code" mono enterKeyHint="go" placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX" value={value} error={error} />
        </div>

        <div style={{ marginTop: 16 }}>
          <Checkbox label="Don't remember this account on this device" checked={lockRefused} />
        </div>

        {line && (
          <p role="alert" style={{ margin: "16px 0 0", fontSize: "var(--text-body-medium)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)", letterSpacing: "var(--text-body-medium--letter-spacing)", color: "var(--error)" }}>
            {line}
          </p>
        )}

        <div style={{ marginTop: 16 }}>
          <WaitingCommit id="restore" label="Restore the key" reason="Waiting for your recovery code" waiting={!value && !error} />
        </div>

        <p
          style={{
            margin: "24px 0 0",
            fontSize: "var(--text-body-small)",
            fontWeight: "var(--text-body-small--font-weight)",
            lineHeight: "var(--text-body-small--line-height)",
            letterSpacing: "var(--text-body-small--letter-spacing)",
            color: "var(--text-secondary)",
          }}
        >
          This is the only way to restore your key. If the code is gone too, the key can't be brought back — your sign-in still works.
        </p>
      </div>
    </>
  );
}

/* ── The backup's replace screen (readme §13, the settings round; the
   key-loss round) ─────────────────────────────────────────────────────────
   What `SettingsBackup` draws, and what its wrong-code state and the Android
   no-screen-lock warning are drawn over — one body, so the three boards
   differ in the state they draw and in nothing else.

   `app` draws Android's layout: the phone's own unlock is the proof, so there
   is no field, and no lost-code line either — the line exists because a
   browser whose code is gone cannot re-key. `error` is the field's M3 error
   line, `RestoreError`'s words for the same secret refused; `value` seeds the
   field with the code that was pressed.

   The names are the `settingsBackup` prefix's (round 28), the credential
   family's: the code asked for is the proof, `current`; the line under it
   `lostNote`; the commit `commit`; and the thing to know last
   `note`, as `KeyCeremony` names its code paragraph. */
function SettingsBackupBody({ app = false, value = "", error }) {
  return (
    <>
      <PageHeader backHref="/settings" backLabel="Back to settings" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "8px 24px 32px", overflow: "hidden" }}>
        <h1
          style={{
            margin: 0,
            fontSize: "var(--text-headline-small)",
            letterSpacing: "var(--text-headline-small--letter-spacing)",
            lineHeight: "var(--text-headline-small--line-height)",
            fontWeight: "var(--text-headline-small--font-weight)",
          }}
          data-node="title"
        >
          A new recovery code
        </h1>
        <p
          style={{
            margin: "8px 0 0",
            fontSize: "var(--text-body-medium)",
            fontWeight: "var(--text-body-medium--font-weight)",
            lineHeight: "var(--text-body-medium--line-height)",
            letterSpacing: "var(--text-body-medium--letter-spacing)",
            color: "var(--text-secondary)",
          }}
          data-node="body"
        >
          A new code replaces the old backup. Your current code was made on 12.08.2026.
        </p>

        {!app && (
          <>
            <div style={{ marginTop: 32 }}>
              <TextField
                id="settings-rekey-code"
                label="Current recovery code"
                mono
                enterKeyHint="go"
                placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX"
                value={value}
                error={error}
                node="current"
              />
            </div>
            <div style={{ marginTop: 8 }}>
              <QuietNote node="lostNote">
                Lost it? This browser can&apos;t make a new code without the current one. If the Android app holds your
                key, make the new code there.
              </QuietNote>
            </div>
          </>
        )}

        <div style={{ marginTop: app ? 32 : 16 }}>
          <WaitingCommit
            id="settings-rekey"
            label="Create a new recovery code"
            reason="Waiting for your current recovery code"
            waiting={!app && !value && !error}
            node="commit"
          />
        </div>

        <p
          style={{
            margin: "24px 0 0",
            fontSize: "var(--text-body-small)",
            fontWeight: "var(--text-body-small--font-weight)",
            lineHeight: "var(--text-body-small--line-height)",
            letterSpacing: "var(--text-body-small--letter-spacing)",
            color: "var(--text-secondary)",
          }}
          data-node="note"
        >
          The new code is shown once and never stored. Have somewhere to write it down before you go
          on — the old code keeps working until the new one is confirmed.
        </p>
      </div>
    </>
  );
}

/* ── THE POST SCORE'S DRILL-DOWN (readme §13, the score-and-opinions round) ──
   Backlog item 13, whole: FeedEntry → RankPath → RankHop → the records behind
   one step, each carrying a small cover of the post it came from.

   ITS FIVE PARTS LIVE HERE, NOT IN `components/` — the item's own instruction,
   and the bundle-exposure law agrees with it. A master is a shape reused across
   PRODUCTS; `_shared.jsx` is the shape reused across BOARDS of one surface
   (`CommentsSheet`'s rule). `ScoreOrigin`, `PathTrace`, `PathSummary`,
   `StepSummary` and `ActionLog` are drawn on five boards of one flow and
   nowhere else in the product, so they are glue. Nothing here formats a
   value the system already formats: every pair goes through `StanceValue`,
   which is where the geek mode's `cg-exact` span and its screen-reader twin
   are assigned, and every row that a master already draws — a step, a
   step's facts — IS that master.

   THE REGISTER IS GRAPH, PATHS, CONNECTIONS — never statistics, never a chart
   (jakob). So: faces and rows, a trace of avatars for a path's shape, ages on
   the ladder, and the reader's word throughout is OPINION. There is no bar, no
   meter, no percentage and no trend anywhere in these five parts, and the one
   place a magnitude appears it appears as the product's own number format.

   THE NUMBERS HERE ARE NOT PAIRS, SO THEY PAINT IN BOTH READING MODES. Geek
   mode governs the two-parameter readings a face stands in for; a score and a
   path's contribution have no glyph that could carry their magnitude, exactly
   as the Feed score itself has none (readme §13, geek mode). The pairs on these
   boards — a step's opinion, a record's own — are `StanceValue`s and follow the
   mode like every other pair in the product.

   NO PER-STEP MAGNITUDE IS DRAWN, and that is a truth claim rather than a gap.
   A path's contribution is not the product of the opinions a reader can see
   along it (feed-ranking.md §3.1, §5.1: the per-step weight is damped and
   tier-bound, and the last step alone decays) — so a surface that put a number
   on every step would invite an arithmetic that does not hold. The path states
   what it adds; the steps state what carries them and when.

   THE PARTS' NAMES ARE THE `feedEntry` PREFIX'S (round 7), all four levels
   under one, as the account screens share theirs: the held thing is `origin`
   (its `flag` and `value`, the `quote` with its `disc`, `title`, `snippet`), a
   path row `path` keyed by its place strongest first (`trace`, `through`,
   `value`, `chevron`), the fact rows by what they state (`adds`, `newest`,
   `carries`, `behind`), a record `record` keyed by the key it prints (`what`,
   `when`, `pair`, `key`). Every board these parts stand on that is not
   registered renders them stripped. */

/* The cast this flow adds to the canvas's four — the people at the far end of
   the weaker paths, and the holders on the opinions sheet. They live beside the
   drill-down rather than up with ADA/TOBIAS/SOL/MIRA because these five boards
   and the opinions sheet are everywhere they appear. */
const KEL = { id: "c4fb60a5-9b66-4db3-a043-88986744abbc", handle: "kel", displayName: "Kel Moreau" };
const WREN = { id: "59959e13-ced7-462c-b7cd-c0381ec09b90", handle: "wren", displayName: "Wren Aliyev" };
const NADIA = { id: "b1a7ca95-9571-4509-9e42-d1c45c67b233", handle: "nadia", displayName: "Nadia Rask" };
const JUNO = { id: "22dd3e59-8c50-4ce3-b2f5-e12c57abb984", handle: "juno", displayName: "Juno Baptiste" };

/* THE POST THE DRILL-DOWN IS ABOUT, and the viewer it reached. `ADA_POST` is
   the canvas's canonical post and @sol is its canonical reader (`ProfileOwnBody`
   is Sol's own profile), so the whole flow is one honest question: why did
   @ada's post reach @sol at 15.20? */
const SCORE_VIEWER = SOL;

/* THE PATH SET, and it ADDS UP (feed-ranking.md §6.1: the score is the sum of
   the signed, decayed terms of up to `k` internally disjoint paths, strongest
   first, and `k` is governed at order 4–8). Six paths here, disjoint by person:
   6.80 + 4.20 + 2.60 + 1.10 + 0.30 + 0.20 = 15.20, which is `ADA_POST`'s own
   score. Every path is drawn: the trace is a page whose purpose is the list,
   so it is never capped (jakob 2026-11-12), and the arithmetic closes on the
   drawn rows themselves. */
const ADA_FACED = { ...ADA, src: "comment-camera.jpg" };
const MIRA_FACED = { ...MIRA, src: "inviter.jpg" };
const SCORE_PATHS = [
  { through: "@ada", people: [SCORE_VIEWER, ADA_FACED], value: "+6.80" },
  { through: "@tobias", people: [SCORE_VIEWER, TOBIAS], value: "+4.20" },
  { through: "@mira", people: [SCORE_VIEWER, MIRA_FACED], value: "+2.60" },
  { through: "@kel and @wren", people: [SCORE_VIEWER, KEL, WREN], value: "+1.10" },
  { through: "@nadia", people: [SCORE_VIEWER, NADIA], value: "+0.30" },
  { through: "@juno", people: [SCORE_VIEWER, JUNO], value: "+0.20" },
];

/* THE SAME SET UNDER A BORROWED VIEW (jakob 2026-10-12, SR-G3): a guest on
   @mira's invite link, or an applicant she let in, reads the walk from HER
   opinions, so every path leads with her face — and the one that ran through
   her runs through @sol instead, since a path never revisits its start. */
const SCORE_PATHS_BORROWED = [
  { through: "@ada", people: [MIRA_FACED, ADA_FACED], value: "+6.80" },
  { through: "@tobias", people: [MIRA_FACED, TOBIAS], value: "+4.20" },
  { through: "@sol", people: [MIRA_FACED, SOL], value: "+2.60" },
  { through: "@kel and @wren", people: [MIRA_FACED, KEL, WREN], value: "+1.10" },
  { through: "@nadia", people: [MIRA_FACED, NADIA], value: "+0.30" },
  { through: "@juno", people: [MIRA_FACED, JUNO], value: "+0.20" },
];

/* ScoreOrigin — THE THING THE SCORE BELONGS TO, carried on all four levels so
   a reader four taps deep never loses what they are reading about.

   IT IS `QuotedRow`, which is the master for exactly this: the thing a surface
   is about, held above it, contained and inert. Inert is right here for the
   master's own reason — the reader came from that card and the back arrow is
   the way to it, so a second door would be a second answer to one question.

   ONE TOP BLOCK PER KIND, ONE TRACE FOR ALL (jakob 2026-10-01: the score is
   about the paths leading there, not the kind of thing it is). Every ranked
   card opens the same four levels, so only the held thing changes, each in
   the words its own card already uses: a post by its title and author, a
   comment — which has no title — by its author's handle over its first words
   (`QuotedRow`'s rule), a person by their name over their handle, a tag by
   its name beside its `#` tile, whose tile takes the darker tone because the
   quote's own box is the tile's default (`NodeMark`'s `onCard`). Drawn side
   by side on `FeedEntryKinds`.

   THE SCORE AND THE THING ARE ONE ENTITY (jakob 2026-10-01: "make it one
   entity"). The figure hangs on the held thing's top-left as a flag, attached
   the way the tag page hangs its claim on each row (`TaggedRow`): the flag's
   tone over the row's, zero gap, and the row squaring its top-left corner
   under it (`QuotedRow`'s `attach`), so flag and thing read as one folder-tab
   silhouette — the number belongs to this thing, not floating near it.

   IT IS THE GLYPH AND THE SIGNED NUMBER, no label word: `graph` and `+15.20`,
   the drill-down's own register, where every path below it is signed and the
   flag is their sum. Its spoken name stays `Feed score`, in a screen-reader
   span. THE SIGN APPEARS ONLY HERE (jakob: the cards keep plain numbers, "we
   dont need noise"); a negative wears its − everywhere, and a zero none.

   IT IS PLAIN TEXT, NEVER `ExplainableNumber`. That master is the affordance
   and never the explanation; here the reader is standing inside the
   explanation, so a control that opened it again would open nothing. It keeps
   the master's own register — the glyph quiet, the value on-surface at 500 —
   because it is the same figure, read rather than pressed. */
const SCORE_ORIGINS = {
  post: { title: "The long way home — @ada", snippet: "Took the coast road instead of the tunnel. Four hours longer, worth every minute.", name: ADA.displayName, src: "comment-camera.jpg" },
  comment: { title: "@tobias", snippet: TOBIAS_COMMENT, name: TOBIAS.displayName },
  person: { title: MIRA.displayName, snippet: "@" + MIRA.handle, name: MIRA.displayName, src: "inviter.jpg" },
  topic: { title: "#saltmaps", mark: <NodeMark kind="topic" onCard node="disc" /> },
};
/* Only a positive figure takes the `+`: a negative carries its own sign, a
   zero wears none, and the dash — no computed figure — is not a number at all. */
const signedScore = (score) => (/^\d/.test(score) && !/^0(\.0+)?$/.test(score) ? "+" + score : score);

function ScoreOrigin({ kind = "post", score = "15.20" }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 0 }} data-node="origin">
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          alignSelf: "flex-start",
          gap: 6,
          padding: "2px 10px",
          background: "var(--surface-container-high)",
          borderRadius: "var(--radius-small) var(--radius-small) 0 0",
          fontSize: "var(--text-body-small)",
          letterSpacing: "var(--text-body-small--letter-spacing)",
          fontWeight: "var(--text-body-small--font-weight)",
          lineHeight: "var(--text-body-small--line-height)",
          color: "var(--text-secondary)",
        }}
        data-node="flag"
      >
        <Icon name="graph" size={16} />
        <span style={SR_ONLY}>Feed score</span>
        <span style={{ color: "var(--on-surface)", fontWeight: 500 }} data-node="value">
          {signedScore(score)}
        </span>
      </span>
      <QuotedRow attach {...SCORE_ORIGINS[kind]} node="quote" />
    </div>
  );
}

/* PathTrace — A PATH'S SHAPE, drawn as the thing it is: the people it runs
   through, in order, from you to the post. This is the round's one new drawing
   and the reason it exists: a path is a connection between people, and every
   other way of showing one — a bar, a share of a total, a percentage — turns it
   into a statistic about the post instead of a fact about the reader's own
   network.

   IT ENDS ON THE THING IT REACHED, in that thing's own mark (`NodeMark`,
   the closing batch, jakob 2026-10-01): a post's cover tile, a comment's
   glyph tile, a person's circle, a tag's `#` — the mark `ScoreOrigin` holds
   above it, at the trace's size. People are circles everywhere in this
   system, and every other kind is a tile.

   THE AVATARS ARE `aria-hidden` BY THE MASTER, so the trace carries its own
   screen-reader line — the same discipline every stance readout takes — and
   the line is kind-neutral, ending `then what reached you`, the page title's
   own words, because the mark beside it already says the kind.

   ONE HOP NAMES THE PERSON; MORE HOPS TAKE THE GENERIC FORM (jakob
   2026-10-01). A path through one person is spoken `You, then @ada, then what
   reached you`; a path through two or more is spoken `You, then several
   steps, then what reached you`, because a chain of handles read aloud
   buries the reached thing at its end. The row's `Through @kel and @wren`
   still says who. */
const TRACE_ENDS = {
  post: { kind: "post", src: "post-photo.jpg" },
  comment: { kind: "comment" },
  person: { kind: "person", name: MIRA.displayName, src: "inviter.jpg" },
  topic: { kind: "topic" },
};

function PathTrace({ people, size = 24, kind = "post", onCard = false, node }) {
  const between = people.length === 2 ? `@${people[1].handle}` : "several steps";
  // A borrowed view's paths start at the account it borrows, and say so in the
  // third person (jakob 2026-10-12, SR-G3): "You" is the reader's own view only.
  const lead = people[0] === SCORE_VIEWER ? "You" : `@${people[0].handle}`;
  const spoken = `${lead}, then ${between}, then what reached you`;
  return (
    <span style={{ display: "inline-flex", alignItems: "center" }} data-node={node}>
      {people.map((person, index) => (
        <React.Fragment key={person.handle}>
          {index > 0 && (
            <span aria-hidden="true" style={{ width: 14, height: 1, background: "var(--border-hairline)", flex: "none" }} />
          )}
          <MonogramAvatar name={person.displayName} size={size} src={person.src} />
        </React.Fragment>
      ))}
      <span aria-hidden="true" style={{ width: 14, height: 1, background: "var(--border-hairline)", flex: "none" }} />
      <NodeMark {...TRACE_ENDS[kind]} size={size} onCard={onCard} />
      <span style={SR_ONLY}>{spoken}</span>
    </span>
  );
}

/* One path on the list — `ContentRow`'s geometry, with the trace where the disc
   would be. It is not `ContentRow` itself: that master's leading slot holds ONE
   40px disc, and a path is a chain. Everything else about the row is the
   master's — the card ground, the medium corner, the 12px padding, the chevron
   that says this opens another surface. */
function PathRow({ people, through, value, onOpen, kind = "post", node, nodeKey }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="cg-state cg-focus"
      data-node={node}
      data-node-key={node && nodeKey}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--space-3)",
        width: "100%",
        border: 0,
        borderRadius: "var(--radius-medium)",
        background: "var(--surface-card)",
        padding: "var(--space-3)",
        cursor: "pointer",
        fontFamily: "var(--font-sans)",
        color: "var(--on-surface)",
        textAlign: "left",
        boxSizing: "border-box",
      }}
    >
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        <PathTrace people={people} kind={kind} onCard node={node && "trace"} />
        <span
          style={{
            fontSize: "var(--text-label-small)",
            letterSpacing: "var(--text-label-small--letter-spacing)",
            fontWeight: "var(--text-label-small--font-weight)",
            lineHeight: "var(--text-label-small--line-height)",
            color: "var(--text-secondary)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
          data-node={node && "through"}
        >
          Through {through}
        </span>
      </span>
      <span style={{ flex: "none", fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: 500 }} data-node={node && "value"}>
        {value}
      </span>
      <span
        style={{ flex: "none", display: "inline-flex", color: "var(--text-secondary)" }}
        aria-hidden="true"
        data-node={node && "chevron"}
      >
        <Icon name="chevron_right" size={18} />
      </span>
    </button>
  );
}

/* PathSummary — what one path does, in the two facts that are true of it:
   what it adds to the score, and how fresh the last opinion on it is. Both are
   `FactRow`s, the product's one fact block.

   TWO ROWS AND NOT THREE. The sign of a path — whether it carries the post
   toward the reader or away (feed-ranking.md §5.2) — is already the sign on the
   figure, and a row repeating it in words would be the same fact twice.

   THE AGE IS THE LAST STEP'S, because only the last step decays (§5.3): silence
   on a relationship is not a partial revocation, so an old path with a fresh
   opinion at its end competes at full weight. That is the sentence this row
   exists to make checkable. */
function PathSummary({ adds, newest }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <FactRow label="What it adds" value={adds} node="adds" />
      <FactRow label="Newest opinion on it" value={newest} last node="newest" />
    </div>
  );
}

/* StepSummary — one step's facts. The opinion that carries it goes through
   `StanceValue`, so the face leads and the pair rides the mode; the records
   behind it are a count with the way to them on the row's own action, which is
   `FactRow`'s slot for exactly that. */
function StepSummary({ pair, behind, newest, onOpenRecords }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <FactRow
        label="What carries it"
        value={<StanceValue pDirected={pair.pDirected} pInterest={pair.pInterest} node="value" />}
        node="carries"
      />
      <FactRow label="Behind it" value={behind} action="Show them" onAction={onOpenRecords} node="behind" />
      <FactRow label="Newest of them" value={newest} last node="newest" />
    </div>
  );
}

/* ActionLog — the signed records behind one step, which is the floor of this
   whole surface: below it there is nothing but what the network published.

   THE ROWS ARE INERT (`ContentRow`'s rule: a record with no destination is the
   same row with nothing to press). What a reader would want from one of these
   is its identity, and the row states it rather than hiding it behind a tap.

   THE KEY IS DRAWN IN MONO AND NAMED EXACTLY, the copy rule for a format that
   IS the content: a record nobody can look up is not a record. It is the only
   place on these four boards where the system's own vocabulary reaches the
   screen, and it earns it.

   THE PAIR GOES THROUGH `StanceValue`, whole — face and `cg-exact` digits in one
   master, which is also where the accessible name that speaks the whole fact in
   both reading modes is assigned. It rides the row's second line rather than a
   leading disc: at the card's 334px of content a face, a pair, a name, a key and
   an age do not share one line, and the name is what a reader scans. */
function ActionLog({ records }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {records.map((record) => (
        <div
          key={record.key}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 4,
            borderRadius: "var(--radius-medium)",
            background: "var(--surface-card)",
            padding: "var(--space-3)",
            boxSizing: "border-box",
          }}
          data-node="record"
          data-node-key={record.key}
        >
          <span style={{ display: "flex", alignItems: "baseline", gap: "var(--space-2)" }}>
            <span
              style={{ flex: 1, minWidth: 0, fontSize: "var(--text-label-large)", letterSpacing: "var(--text-label-large--letter-spacing)", lineHeight: "var(--text-label-large--line-height)", fontWeight: "var(--text-label-large--font-weight)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              data-node="what"
            >
              {record.what}
            </span>
            <span
              style={{ flex: "none", fontSize: "var(--text-label-small)", letterSpacing: "var(--text-label-small--letter-spacing)", fontWeight: "var(--text-label-small--font-weight)", lineHeight: "var(--text-label-small--line-height)", color: "var(--text-secondary)" }}
              data-node="when"
            >
              {record.when}
            </span>
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
            <span style={{ flex: "none" }}>
              <StanceValue pDirected={record.pair.pDirected} pInterest={record.pair.pInterest} node="pair" />
            </span>
            <span
              style={{ flex: 1, minWidth: 0, textAlign: "right", fontFamily: "var(--font-mono)", fontSize: "var(--text-label-small)", letterSpacing: "var(--text-label-small--letter-spacing)", fontWeight: "var(--text-label-small--font-weight)", lineHeight: "var(--text-label-small--line-height)", color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              data-node="key"
            >
              {record.key}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

/* The drill-down's column — the read surface's own gutter, matching the
   chronicle's and the post detail's. */
function ScoreColumn({ children }) {
  return (
    <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", gap: 12, padding: "8px 16px 0" }}>
      {children}
    </div>
  );
}

/* THE STEP'S OWN SENTENCE (jakob 2026-11-30, question 12: "two lines in
   boxes is fine just not more"). Where a step stands alone — the one step's
   note on `RankHop`, the records' line on `RankRecords` — it keeps the
   giver's handle, wraps at its spaces with the handle one unit
   (`nameInText`), and stops at two lines, cut at its end with "…". The step
   rows on `RankPath` are one line and name no giver. */
function TraceStepLine({ text }) {
  return (
    <span style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
      <NameInText text={text} />
    </span>
  );
}

/* ── WHO HOLDS AN OPINION ON THIS (backlog item 55) ────────────────────────
   The profile's "Opinions received", mirrored onto content and UNGATED (jakob):
   everyone can check every post and every comment, the way everyone can read a
   profile's counts.

   THE SHEET IS `RefsSheet`'s PATTERN, which is what jakob's ruling names: a row
   on the detail opens a bottom sheet holding the full set, and the count on the
   row IS the list's length — the sheet is the only place that number can be
   checked, so a count that quietly dropped a holder would tell a reader the
   sheet holds less than it does.

   THE ROWS ARE `StanceRow`, the master the profile's own opinions page uses.
   The order MIRRORS `ProfileStances`: strongest first, by the opinion's own
   for-or-against value. That order is the precedent's, read off the board
   rather than found written down — it is what a reader of the profile page has
   already learned to expect, and a second surface sorting the same rows a
   different way would teach them it means nothing.

   ONE HOLDER DELETED THEIR ACCOUNT (round 29, seam 254 item 12): their row
   stands where its value puts it, `StanceRow`'s `redacted`, keyed by the
   deleted holder's id — the one `ProfileStances` draws. It is one of the nine
   the count names (`MIRA_GALLERY_POST`'s
   `opinions`). */
const POST_OPINION_HOLDERS = [
  { id: MIRA.id, name: MIRA.displayName, handle: MIRA.handle, src: "inviter.jpg", pDirected: 0.9, pInterest: 0.25 },
  { id: ADA.id, name: ADA.displayName, handle: ADA.handle, src: "comment-camera.jpg", pDirected: 0.7, pInterest: 0.4 },
  { id: TOBIAS.id, name: TOBIAS.displayName, handle: TOBIAS.handle, pDirected: 0.6, pInterest: 0.65 },
  { id: SOL.id, name: SOL.displayName, handle: SOL.handle, pDirected: 0.55, pInterest: 0.2 },
  { id: KEL.id, name: KEL.displayName, handle: KEL.handle, pDirected: 0.25, pInterest: 0.95 },
  { redacted: true, actorId: "9d3f6a1b-4c2e-4b8a-a7d5-2e6f1c0b3a98", pDirected: 0.2, pInterest: 0.2 },
  { id: NADIA.id, name: NADIA.displayName, handle: NADIA.handle, pDirected: 0.15, pInterest: 0.15 },
  { id: WREN.id, name: WREN.displayName, handle: WREN.handle, pDirected: -0.2, pInterest: 0.1 },
  { id: JUNO.id, name: JUNO.displayName, handle: JUNO.handle, pDirected: -0.55, pInterest: 0.25 },
];


/* ── THE TAG PAGE, WHOLE (the topic round, 2026-09-14) ─────────────────────
   Shared for `ProfileOtherBody`'s reason: the held state is a STATE of this
   page, not a second page, and a body drawn twice would drift. One prop, one
   difference — the bundle the row's anchor reads.

   THE ROW IS THE PAGE'S ONE ACTION, so it wears the profile's one-primary-
   action idiom: `StanceControl` `wide`, stretched to the column, under the
   title and above the list. Item 46.5 is what it closes — the tag round drew
   this gesture on the header's trailing edge and jakob's review removed it,
   because beside the entrance post's context it read as that post's stance
   readout. A row of its own, below the title and above anything belonging to
   a post, cannot be read as any post's anything.

   AND IT NAMES WHAT IT STANCES. `targetLabel` is the tag itself, hash and all
   — the mechanism backlog item 46.1 added for exactly this page, where more
   than one stance control stands. The face's accessible name and the skip-link
   beside it both read it, so the three on the page say which is which.

   THE WORDS ARE THE AFFINITY FAMILY'S, NOT THE STANCE'S. Following a topic IS
   the stance gesture (jakob, 2026-09-14) — one gesture, one ceremony, one face
   table — but the two slots it fills are association and attraction
   (`layer1-interface.md` §9.5), and their ends are not "Against / For". Six
   words, ruled 2026-09-15: each axis's question and its two ends, because a
   slider that says where a track stops still has to say what the track asks.
   The pad itself draws the four ends alone. */
/* THE TOPIC'S WAY OUT IS ITS OWN WORD (jakob 2026-09-15): "nah thats all to
   complicated for users.. instead of walk back we could just call it
   'disconnect' or sth like this. and then we can say 'no opinion towards
   #saltmaps' or sth similar.. we want human wording not this nerdy stuff!"

   `Walk it back` is a sentence about a person — you walk back something you
   said to somebody. A reader who has said they like a topic has not made a
   promise to it, and the word for undoing that is the plain one everybody
   already owns: they disconnect. The readouts follow the same rule — what a
   reader is left with is not a state with a name, it is simply no opinion
   towards the thing, said in those words.

   PERSONS KEEP THEIR FAMILY. jakob objected to the topic's wording and only to
   it, and `Walk it back` is right where there IS a relationship: it stands on
   every profile, post and comment pad exactly as before. */
const AFFINITY_SEVERANCE = {
  control: "Disconnect",
  busy: "Disconnecting…",
  title: (name) => `Disconnect from ${name}?`,
  effect: (name) =>
    `You end up with no opinion towards ${name}. It stops reaching your feed, and nothing passes on through you.`,
  sum: (name, total) => `Everything you've said about ${name} adds up to ${total}, and disconnecting clears all of it.`,
  gone: (name) => `No opinion towards ${name}.`,
  zero: "No opinion",
  landing: "This leaves you with no opinion towards it.",
  help: "Disconnect takes everything you've said about the tag to nothing. It has its own confirmation, and each thing you've said is cleared by its own signature.",
  helpAlternates: "Disconnect takes everything to nothing, and each thing you've said is cleared by its own signature.",
};

const AFFINITY_AXES = {
  directed: "How much you like it",
  left: "Dislike",
  right: "Like",
  interest: "How close you want to be",
  bottom: "Far away",
  top: "Close to me",
  severance: AFFINITY_SEVERANCE,
};

/* `stanceOpen`/`stanceDefaultPick` are `PostCard`'s two pass-throughs by
   another name (item 77): whether the topic's pad is bloomed, and where its
   knob is parked, are facts about the BOARD rather than about the page — a
   server-rendered board asks the master for a state a click cannot reach
   instead of copying the pad. No `padInset` rides with them: the inset exists
   to lift the parked card clear of a bottom bar, and this page has none. */
/* THE TOPIC'S OWN STANCE ROW, as one anatomy (the re-review, 2026-09-15). Both
   states of the page carry it now — the populated one and the emptied one — and
   a row drawn twice is a row that can disagree with itself about its padding,
   its width or its axis words. So it is lifted here and the two boards differ
   only in the name they hand it and whether anything is held.

   SHARE CLOSES THE ROW (jakob 2026-10-01: "yes add share to tag page"). The
   page's one wide control is the stance on the topic, the profile's situation
   exactly, and the row takes the profile actions row's geometry: the anchor
   takes what is left, and what the page does besides closes the row. On a
   profile that is the ⋮, because a person has rows to hang off it — mention,
   save, hide. A Type has none of those: no license, never cited, never saved,
   never hidden. A ⋮ here would open a sheet holding one row, so share stands
   as itself, the `ShareButton` glyph every card's row ends with — one tap, the
   platform's own sheet. */
/* `node` names the row where a placer registers it (`TagPageHeldPad`, round
   48, seam 320-16): `actionRow`, the wide anchor `stance` — `StanceControl`'s
   anatomy, its open pad `stance.pad.*` — and `share`, as the profile's head
   names its row (`profile.identity.actionRow.stance`). */
/* A GUEST'S BORROWED VIEW ON THE WIDE ANCHOR (round 62, seam 404.3): the
   `reader` chip a page draws a guest with, `ReplyEntry`'s grammar. Its `guest`
   names the borrowed view in the topic's or the person's wide anchor —
   `@genesis_mod's opinion` (TagPage.md, ProfileOther.md), the handle cut
   first — through `StanceControl`'s `vantageHoles`, so the anchor's paths
   stay one; the faces stay as drawn (the hollow face where no stance is).
   One handle for the genesis moderator's view on every guest board, the
   bare feed's band included (jakob 2026-11-23, B2). */
const GUEST_VANTAGE = "genesis_mod";
const READER_CHIP = { reader: { editor: "enum", options: ["member", "guest"], default: "member" } };
/* THE BORROWED VIEW'S OWN OPINIONS (round 63; jakob 2026-11-23, point 7
   "build it"): on a guest's page every face wears what the borrowed view
   holds, read-only — the member's held fixture where the view holds the same
   opinion, the hollow face where it holds none (`StanceControl`'s
   `vantageHoles`: `held` / `hollow` inside the one face, `label` the spoken
   name, `ANCHOR_NAME`'s for each reader). `readerNames` gives one anchor's
   two spoken names as VALS entries: `[hole, targetLabel, member's bundle,
   the view's bundle]`. */
const readerNames = (rows) =>
  rows
    .map(([hole, targetLabel, member, view]) => `${hole}: this.props.reader === "guest" ? ${JSON.stringify(ANCHOR_NAME({ targetLabel, bundle: view, vantage: GUEST_VANTAGE }))} : ${JSON.stringify(ANCHOR_NAME({ targetLabel, bundle: member }))}`)
    .join(", ");
const READER_VALS = `readerMember: this.props.reader === "guest" ? "none" : "inline", readerGuest: this.props.reader === "guest" ? "flex" : "none", readerGuestInline: this.props.reader === "guest" ? "inline" : "none"`;
const READER_HOLES = { guest: "{{readerGuest}}", member: "{{readerMember}}" };
/* The member holds this card's opinion, the borrowed view none: the held face
   for the member, the hollow face for the guest. */
const readerFlip = (label) => ({ label, held: "{{readerMember}}", hollow: "{{readerGuestInline}}" });
function TopicStanceRow({ name, bundle, stanceOpen, stanceDefaultPick, vantageHoles, node }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", padding: "4px 16px 8px" }} data-node={node}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <StanceControl
          wide
          vantage={vantageHoles ? GUEST_VANTAGE : undefined}
          vantageHoles={vantageHoles}
          targetLabel={name}
          axes={AFFINITY_AXES}
          bundle={bundle}
          defaultOpen={stanceOpen}
          defaultPick={stanceDefaultPick}
          onCommit={() => {}}
          node={node && "stance"}
        />
      </div>
      <ShareButton targetLabel={name} onShare={() => {}} node={node && "share"} />
    </div>
  );
}

/* A REMOVED TAGGED POST (round 57; jakob 2026-11-18, tag page (c)) stands in
   its tagged row as the feed's removed card while the feed's filter has
   `Removed` on (`FeedRemoved`): `removed` names whose — `"tobias"` the first
   row's, `"sol"` the second's — or `"hole"`, the first row drawn both ways
   behind `TagPage`'s `post` chip (`{{postLive}}` / `{{postRemoved}}`). The
   first row is the chip's because nothing else on the page points at it;
   @ada's tagged comment answers @sol's post. The claim above the row stands,
   as on every row. */
/* A TAGGED COMMENT'S ⋮ RAISES THE COMMENT'S WHOLE MENU (round 60; jakob
   2026-11-19, C2 "as rec"; copy-voice, *Menu rows*: a tag page among the
   comment rows' hosts). @ada's comment hands the card the reader's comment
   menu, live or removed (`readerCommentCardMenu`, Hide naming @ada, Report at
   the tail); the card appends the license. `ownComment` puts the reader's
   own comment in that row — @sol's, `SOL_OWN_COMMENT`, the card every
   own-comment board draws — `"live"` with the own comment menu, `"removed"`
   as its mark with the own removed comment's rows. The page lists the
   author's own claims (TagPage.md), so the reader's own comment stands here
   once they tag it, as their own post does (`TagPageMenuOwn`).

   `named` REGISTERS THE PAGE'S OWN NODES (round 60, seam 380 / 381; android's
   names): the header and the topic's row (`header`, `actionRow`, its
   `stance` and `share` — round 48's names), each row's claim `claim`
   (`TaggedRow`: `glyph`, `exact`, `pending`) keyed by the tagged thing's id,
   each post `card` and the comment `commentCard`, keyed by their ids as on
   every host. A row the board draws both ways marks each copy as its chip's
   (`post`, `comment`), the card keeping its own key in both (ruling 39). */
/* A comment's media as the thread draws it (`ReplyMedia`): two pictures, and a
   clip. Spelled once, so the tag page's tagged comment wears the same. */
const REPLY_MEDIA_CLIP = [
  { kind: "video", src: "comment-clip.mp4", poster: "comment-camera.jpg", ratio: "square", fit: "cover", alt: "A film camera panning across the headland at low light." },
];
const REPLY_MEDIA_PICTURES = [
  { src: "gallery-market.jpg", ratio: "4 / 3", fit: "cover", alt: "Crates of strawberries on a market stand." },
  { src: "gallery-honey.jpg", ratio: "1 / 1", fit: "cover", alt: "A jar of honey in low sun." },
];
/* A TAGGED COMMENT'S TAGS LINE (round 63; jakob 2026-11-23, point 9 (a),
   seam 410): the tag page's comment card wears the line every comment card
   wears — the tags it carries, this page's among them, and its count, the
   door to the comment's tags-and-references sheet (`LadderTopics`' feed card
   rule) — named `tagsLine`, `tag`, `counts`, as round 61 named it on the other
   hosts. @ada's comment carries #saltmaps and one reference, the feed's
   comment card's count (`FeedKinds`); @sol's own carries #saltmaps. */
const TAGGED_COMMENT_LINE = { topics: ["saltmaps"], references: 1, onOpenReferences: () => {} };
const SOL_TAGGED_LINE = { topics: ["saltmaps"] };
/* THE TAG'S FULL NAME (round 63; jakob 2026-11-23, point 3 (b) and point 4):
   the header's title stays one line, cut with "…" (`PageHeader`'s one-line
   place), and where the name is too long for it the whole name stands under
   the header as a wrapping heading, above the topic's row — the one place a
   tag wraps. The profile head's display name is its twin: the title role
   (`title-large`, the header's own), wrapping at its hyphens and breaking
   inside the name where a run has none (`overflow-wrap: break-word`). It is
   print only: the header's title already speaks the whole name. A name that
   fits is not printed twice (`heading` absent, or its display hole `none`).
   IT SHRINKS TO FIT (jakob 2026-11-23, "as rec"): the head's two-line rule
   (`nameFitSize`) with a 12px floor — the largest whole pixel from 22 down at
   which the whole name holds two lines, its leading round(size × 28 / 22);
   a name that holds two lines at no size down to 12 stands at 12 on the lines
   it needs there. A client computes the size by the rule; a static board
   passes what the rule gives its sample (`size` / `lineHeight`, unset at the
   role's 22px / 28px). */
function TagFullName({ name, display, size = "var(--text-title-large)", lineHeight = "var(--text-title-large--line-height)", node }) {
  return (
    <p aria-hidden="true" style={{ display, margin: 0, padding: "4px 16px 0", fontSize: size, letterSpacing: "var(--text-title-large--letter-spacing)", lineHeight, fontWeight: "var(--text-title-large--font-weight)", overflowWrap: "break-word", wordBreak: "normal" }} data-node={node}>
      {name}
    </p>
  );
}
function TagPageBody({ bundle, stanceOpen, stanceDefaultPick, named = false, leftOut = false, removed, commentRemoved, ownComment, scrolledBy = 0, vantageHoles, title = "#saltmaps", heading, headingSize, headingLineHeight } = {}) {
  /* A guest's page (`vantageHoles`, the `reader` chip): the topic hollow for
     both readers, @tobias's post held for both (the view holds the member's
     opinion there), @sol's post and @ada's comment held for the member and
     hollow for the guest — the borrowed view holding one opinion on the page. */
  const topicHoles = vantageHoles && { ...vantageHoles, label: "{{readerTopicName}}" };
  const tobiasHoles = vantageHoles && { label: "{{readerTobiasName}}" };
  const solHoles = vantageHoles && readerFlip("{{readerSolName}}");
  const adaHoles = vantageHoles && readerFlip("{{readerAdaName}}");
  /* @ada's tagged comment, live and removed (round 58; jakob 2026-11-18, C4
     "as rec"): removed, `CommentCard`'s own mark in the words' place, as
     `ProfileComments`' `removed` draws this same comment — its author, its
     age, the removal's `2h` and its pointer kept, under its claim. Its
     pointer names @sol's post by its kind and author once that post is
     removed (round 59, `commentTarget`'s rule): `On @sol's removed post`. */
  const solTarget = removed === "sol" ? commentTarget({ author: SOL, removed: true }, "post").label : "“Salt maps of the coast road” — @sol";
  const card = named ? "card" : undefined;
  const commentCard = named ? "commentCard" : undefined;
  const claim = named ? "claim" : undefined;
  const copy = (chip, value) => (named ? { "data-node-chip": chip, "data-node-key": value } : null);
  const adaLive = <CommentCard attach id={ADA_TAGGED_COMMENT_ID} author={ADA} content="Low tide is kinder to the rubbings than noon ever was." timestamp="4d" license={{ attribution: 0, provenance: 0 }} bundle={mkBundle(0.1, 0.1)} stanceVantageHoles={adaHoles} target={solTarget} onOpenTarget={() => {}} {...TAGGED_COMMENT_LINE} menuItems={readerCommentCardMenu("ada")} node={commentCard} />;
  const adaRemoved = <CommentCard attach id={ADA_TAGGED_COMMENT_ID} author={ADA} timestamp="4d" redacted={{ reason: "author", when: "2h" }} bundle={mkBundle(0.1, 0.1)} stanceVantageHoles={adaHoles} target={solTarget} onOpenTarget={() => {}} menuItems={readerCommentCardMenu("ada")} node={commentCard} />;
  /* @ada's tagged comment with pictures and with a clip (round 62, seam
     403.1): the comment card as the thread draws a comment's media
     (`ReplyMedia`'s two pictures and its clip), so the tag page registers
     `commentCard.media` and its parts by the thread's names. */
  const adaMedia = (media) => <CommentCard attach id={ADA_TAGGED_COMMENT_ID} author={ADA} content="Low tide is kinder to the rubbings than noon ever was." timestamp="4d" media={media} license={{ attribution: 0, provenance: 0 }} bundle={mkBundle(0.1, 0.1)} stanceVantageHoles={adaHoles} target={solTarget} onOpenTarget={() => {}} {...TAGGED_COMMENT_LINE} menuItems={readerCommentCardMenu("ada")} node={commentCard} />;
  const adaPictures = adaMedia(REPLY_MEDIA_PICTURES);
  const adaClip = adaMedia(REPLY_MEDIA_CLIP);
  const solOwnTarget = `“${MIRA_GALLERY_POST.title}” — @mira`;
  const solOwnComment =
    ownComment === "removed" ? (
      <CommentCard attach id={SOL_OWN_COMMENT.id} author={SOL} timestamp={SOL_OWN_COMMENT.timestamp} redacted={{ reason: "author", when: "now" }} target={solOwnTarget} onOpenTarget={() => {}} menuItems={OWN_REMOVED_COMMENT_CARD_MENU} node={commentCard} />
    ) : (
      <CommentCard attach id={SOL_OWN_COMMENT.id} author={SOL} content={SOL_OWN_COMMENT.content} timestamp={SOL_OWN_COMMENT.timestamp} license={{ attribution: 0, provenance: 0 }} target={solOwnTarget} onOpenTarget={() => {}} {...SOL_TAGGED_LINE} menuItems={OWN_COMMENT_CARD_MENU} node={commentCard} />
    );
  const tobiasLive = <PostCard attach {...TOBIAS_POST} bundle={mkBundle(0.1, 0.1)} stanceVantageHoles={tobiasHoles} node={card} />;
  const tobiasRemoved = <PostCard attach id={TOBIAS_POST.id} author={TOBIAS} timestamp={TOBIAS_POST.timestamp} redacted={{ reason: "author", when: "now" }} score={TOBIAS_POST.score} comments={TOBIAS_POST.comments} bundle={mkBundle(0.1, 0.1)} menuItems={TOBIAS_POST.menuItems} node={card} />;
  /* Removed under the platform's rules (`moderated`, jakob 2026-12-03,
     question 75 (a)): the platform's mark with its date under the sentence,
     the card otherwise as the author's removal draws it. */
  const tobiasModerated = <PostCard attach id={TOBIAS_POST.id} author={TOBIAS} timestamp={TOBIAS_POST.timestamp} redacted={{ reason: "illegal", when: "2h" }} score={TOBIAS_POST.score} comments={TOBIAS_POST.comments} bundle={mkBundle(0.1, 0.1)} menuItems={TOBIAS_POST.menuItems} node={card} />;
  const adaModerated = <CommentCard attach id={ADA_TAGGED_COMMENT_ID} author={ADA} timestamp="4d" redacted={{ reason: "illegal", when: "2h" }} bundle={mkBundle(0.1, 0.1)} stanceVantageHoles={adaHoles} target={solTarget} onOpenTarget={() => {}} menuItems={readerCommentCardMenu("ada")} node={commentCard} />;
  const commentId = ownComment ? SOL_OWN_COMMENT.id : ADA_TAGGED_COMMENT_ID;
  const stanceRow = (
    <>
      {heading && <TagFullName name={title} display={heading} size={headingSize} lineHeight={headingLineHeight} node={named ? "name" : undefined} />}
      <TopicStanceRow name="#saltmaps" bundle={bundle} stanceOpen={stanceOpen} stanceDefaultPick={stanceDefaultPick} vantageHoles={topicHoles} node={named ? "actionRow" : undefined} />
    </>
  );
  const rows = (
      <>
        <TaggedRow pair={{ pDirected: 0.1, pInterest: 1 }} pending node={claim} nodeKey={TOBIAS_POST.id}>
          {removed === "tobias" ? tobiasRemoved : removed === "hole" ? (
            <>
              <div style={{ display: "{{postLive}}" }} {...copy("post", "live")}>{tobiasLive}</div>
              <div style={{ display: "{{postRemoved}}" }} {...copy("post", "removed")}>{tobiasRemoved}</div>
              <div style={{ display: "{{postModerated}}" }} {...copy("post", "moderated")}>{tobiasModerated}</div>
            </>
          ) : tobiasLive}
        </TaggedRow>

        <TaggedRow pair={{ pDirected: 0.55, pInterest: 1 }} node={claim} nodeKey={SOL_POST.id}>
          {removed === "sol" ? (
            <PostCard attach id={SOL_POST.id} author={SOL} timestamp={SOL_POST.timestamp} redacted={{ reason: "author", when: "now" }} score={SOL_POST.score} comments={SOL_POST.comments} bundle={mkBundle(0.1, 0.1)} menuItems={OWN_REMOVED_CARD_MENU} node={card} />
          ) : (
            <PostCard attach {...SOL_POST} bundle={mkBundle(0.1, 0.1)} stanceVantageHoles={solHoles} node={card} />
          )}
        </TaggedRow>

        <TaggedRow pair={{ pDirected: 0.4, pInterest: 0.9 }} node={claim} nodeKey={commentId}>
          {ownComment ? solOwnComment : commentRemoved === "hole" ? (
            <>
              <div style={{ display: "{{commentLive}}" }} {...copy("comment", "live")}>{adaLive}</div>
              <div style={{ display: "{{commentRemoved}}" }} {...copy("comment", "removed")}>{adaRemoved}</div>
              <div style={{ display: "{{commentModerated}}" }} {...copy("comment", "moderated")}>{adaModerated}</div>
              <div style={{ display: "{{commentPictures}}" }} {...copy("comment", "pictures")}>{adaPictures}</div>
              <div style={{ display: "{{commentClip}}" }} {...copy("comment", "clip")}>{adaClip}</div>
            </>
          ) : commentRemoved === "ada" ? adaRemoved : adaLive}
        </TaggedRow>
      </>
  );
  /* EVERY TAGGED THING REMOVED, `Removed` OFF (round 83 part h; jakob
     2026-12-07, point 4 (b), "removed is right"): the list stands empty, so
     `TagPageEmpty`'s place and inset carry this case's own sentence, `Only
     removed things carry this tag right now.`, and the quiet line with its
     "?" stands under it, the line's own words. `TagPage`'s `leftOut` = `all`
     draws it; `Nothing carries this tag right now.` stays the line for a
     name nothing carries at all. */
  const list = (
      <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", gap: 8, padding: "4px 0 0" }}>
        {leftOut ? <div style={{ display: "{{tagRowsShown}}" }}>{rows}</div> : rows}
        {leftOut && (
          <div style={{ display: "{{tagOnlyRemovedShown}}", flexDirection: "column", padding: "0 24px" }} {...copy("leftOut", "all")}>
            <EmptyState title={TAG_ONLY_REMOVED} node="empty" />
            <div style={{ display: "flex", alignItems: "center", gap: 8 }} data-node="leftOut">
              <QuietNote node="line">{TAG_LEFT_OUT_LINE}</QuietNote>
              <HelpDot ariaLabel={TAG_LEFT_OUT_HELP_TITLE} onOpen={() => {}} node="help" />
            </div>
          </div>
        )}
        {leftOut && (
          <div style={{ display: "{{leftOutShown}}", alignItems: "center", gap: 8, padding: "4px 16px 0" }} data-node="leftOut">
            <QuietNote node="line">{TAG_LEFT_OUT_LINE}</QuietNote>
            <HelpDot ariaLabel={TAG_LEFT_OUT_HELP_TITLE} onOpen={() => {}} node="help" />
          </div>
        )}
      </div>
  );
  /* `scrolledBy` keeps the reader where they stood when they opened the
     tagged comment's ⋮ (round 60), the thread's own device
     (`REMOVED_COMMENT_SCROLL`, `CommentsSheet`'s `scrolledBy`): the page
     scrolled under its header until the comment's row stands whole above
     the sheet, the rows above it cut at the header's edge. */
  return (
    <>
      <PageHeader title={title} backHref="#" backLabel="Back to Explore" node={named ? "header" : undefined} />
      {scrolledBy > 0 ? (
        <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
          <div aria-hidden="true" style={{ flex: "none", height: 0, marginTop: -scrolledBy }} />
          {stanceRow}
          {list}
        </div>
      ) : (
        <>
          {stanceRow}
          {list}
        </>
      )}
      {leftOut && (
        <div style={{ display: "{{leftOutHelpShown}}" }}>
          <DialogSurface onScrimPress={() => {}} title={TAG_LEFT_OUT_HELP_TITLE} body={TAG_LEFT_OUT_HELP} actions={<Button>Close</Button>} />
        </div>
      )}
    </>
  );
}
/* WHY THE TAG'S COUNT AND THIS LIST DIFFER (jakob 2026-12-03, question 16:
   removed things stay in the tag's count, "there were posts there.. in fact
   they still are just their content is redacted"; and "in the '?' sounds
   good ofcourse but i think the quite line below the non removed ones also
   makes a lot of sense"). While the feed's `Removed` is off, the page lists
   what still stands, and a quiet line under the last of it says how many
   removed things it leaves out, a "?" at its end opening the reason. The
   line's words and the dialog's are blessed (jakob 2026-12-04, questions 2
   (a) and 3 (a)); one left out reads `1 removed thing isn't shown.`, the
   house's singular with the numeral kept. `TagPage`'s `leftOut` chip draws
   them (`line`, and `help` with the dialog open), at the count of two. */
const TAG_LEFT_OUT_LINE = "2 removed things aren't shown.";
const TAG_ONLY_REMOVED = "Only removed things carry this tag right now.";
const TAG_LEFT_OUT_HELP_TITLE = "Removed things";
const TAG_LEFT_OUT_HELP = [
  "A removed post or comment still carries its tag. Its content is gone, but the thing is still there, so the tag counts it.",
  "This list follows your feed's filter: while Removed is off there, removed things are left out here.",
];
/* Where the tagged comment's row stands once the reader scrolled to it: its
   flag 8px under the header (the row starts at 1010 on a page whose header
   ends at 56). One number, so the four comment-menu boards agree. */
const TAG_PAGE_COMMENT_SCROLL = 946;

/* ── THE V1.0 FEED KINDS (the three-feed-cards round 2026-09-30; the
   anatomies ruled by jakob 2026-10-01) ─────────────────────────────────────
   jakob's ruling (the fifteen-first round): the four served kinds — Posts,
   Comments, Profiles, Tags — everywhere, feed and search alike. These are the
   three cards a reader meets beside the posts once they turn a kind on. Each
   is a real master, mounted — nothing hand-built (the componentization law).

   THE UNIFIED ROW (jakob 2026-10-01). Every feed card's actions read
   opinion · score · the kind's own act · share. A post's own act is its
   comments; a comment's is its reply, a tag's `Tag a new post with it`; a
   person's slot stands empty until chats land, when the chat glyph takes it.
   The score is the same figure on every kind, spoken `Feed score` — "we will
   have up to 10 rankable objects and it should be the same for all of them" —
   and it opens the same trace (`FeedEntry`), whose top block names the thing
   the card stands for (`ScoreOrigin`).

   THE PROFILE AND THE TAG RIDE `PostCard`, as the post-MVP chat and message
   cards do: its header and ⋮, its row, and the card itself as the door. The
   comment keeps its own master, `CommentCard`, in its thread shape. */
function FeedLeadName({ children, node }) {
  return (
    <span
      style={{ fontSize: "var(--text-label-large)", letterSpacing: "var(--text-label-large--letter-spacing)", lineHeight: "var(--text-label-large--line-height)", fontWeight: "var(--text-label-large--font-weight)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
      data-node={node}
    >
      {children}
    </span>
  );
}
const FEED_LEAD_SMALL = { fontSize: "var(--text-body-small)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", lineHeight: "var(--text-body-small--line-height)", color: "var(--text-secondary)" };
const FEED_LEAD_TITLE = {
  fontSize: "var(--text-title-medium)",
  letterSpacing: "var(--text-title-medium--letter-spacing)",
  lineHeight: "var(--text-title-medium--line-height)",
  fontWeight: "var(--text-title-medium--font-weight)",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

/* THE COMMENT CARD — a slice of its thread (jakob's pick, 2026-10-01). A
   comment is the one feed card whose meaning depends on something else, so it
   says what it answers before a word of it is read: the post as a head row —
   its own mark, its title, its author — and the comment hung under it on a
   connector rule, the way a reply hangs under what it answers. What it
   answers is a post or a comment (the reply pack): a post's head row is its
   title over its author's handle, a comment's — which has no title — its
   author's handle over its first words, `QuotedRow`'s own rule.

   THE DOUBLE DOOR. The head row opens what it names: the post's detail. The
   rest of the card opens the comment's own place — the post's comment
   section, scrolled to this comment. Things with their own meaning keep it:
   the author chip, the chips, the row.

   THE ROW IS THE UNIFIED ONE: the opinion, the score, the comment glyph —
   the reply, which opens that same comment section at this comment with the
   composer already aimed at it — and the share.

   REPLIES NEVER APPEAR IN THE FEED (jakob 2026-10-01). A comment's replies
   live in its thread, and the card carries no `View n replies` line: the feed
   ranks the comment, not its branch, and the door to the branch is the card.

   ITS ⋮ IS THE COMMENT'S MENU (jakob 2026-10-01), the sheet every comment's ⋮
   opens (`CommentMenu`), never the post card's: the card stands for a
   comment, so its menu holds what a comment's does — Save and Cite, `Hide`
   with the comment's author, then `Cited by` and `Opinions on this`, the
   license closing it. Your own comment's takes `Edit` and `Remove` among the
   acts and no Hide (`CommentMenuOwn`), as everywhere.
   The card appends the license row itself, so the rows handed it stop short
   of it, and the report row, marked `tail`, stays after it: the card's ⋮
   ends License terms · Report, as `CommentMenu` reads. */
const FEED_OWN_COMMENT_MENU = OWN_COMMENT_CARD_MENU;
/* WHAT THE HEAD ROW NAMES, PER TARGET (the closing batch, jakob 2026-10-01).
   · AN UNTITLED POST — a text post's title is optional — is named by its
     first words in the title's place, the way the quote names a comment:
     the words are the post.
   · A REMOVED POST keeps its row, as it keeps its place in every thread:
     the title's place reads `Removed by its author`, the removal mark's own
     line, over the author, who stays; its mark keeps its space empty.

   YOUR OWN COMMENT (`own`) is the same card, its ⋮ opening your own menu,
   `Edit` among its rows (jakob 2026-11-11: "this belongs in the three dot
   bottom sheet as always"); its row is any comment card's.

   A LONG COMMENT folds at two lines under `More`, the caption's precedent
   (`FEED_COMMENT_CLAMP_LINES`); the card is still the door to its thread.

   A GUEST meets the card as every card: the face opens `GuestGate` (the
   guest feed's rule, `Main`), and the reply glyph is not drawn, since
   `CommentCard` offers a reply only to a reader signed in. Nothing here is
   drawn for a guest: no guest board shows a comment card. */
const FEED_COMMENT_CLAMP_LINES = 2;
const REMOVED_BY_AUTHOR = "Removed by its author";
/* WHAT A POINTER CALLS A REMOVED OR DELETED THING (round 59, the proposal
   to jakob 2026-11-18, C3: "for sure not the actual title"). A removed thing
   is named by its kind and its author, never by its title or words: the
   author's handle while the author is there, `a deleted account` once the
   account is gone (`DELETED_ACCOUNT_POSSESSIVE`). A deleted account's thing
   still there keeps its title; only the handle goes, `Deleted account` (the
   author chip's word) in its place. The head row keeps its two lines: the
   mark's line where the title or the words were, the author — or `Deleted
   account` — in the other. */
const DELETED_ACCOUNT_POSSESSIVE = "a deleted account's";
/* `removed` is `true` for the author's removal, or the mark's line itself
   where another stands (round 80: a passed proposal's, `Removed under the
   platform's rules`); the spoken pointer names neither, `removed` alone. */
const commentTarget = (parent, kind) => {
  const gone = Boolean(parent.author.redacted);
  const whose = gone ? DELETED_ACCOUNT_POSSESSIVE : `@${parent.author.handle}'s`;
  const author = gone ? REDACTED_ACTOR_NAME : "@" + parent.author.handle;
  const mark = typeof parent.removed === "string" ? parent.removed : REMOVED_BY_AUTHOR;
  if (kind === "comment") {
    return parent.removed
      ? { kind: "comment", label: `${whose} removed comment`, title: author, sub: mark, removed: true, titleQuiet: gone }
      : { kind: "comment", label: `${whose} comment`, title: author, sub: parent.content, titleQuiet: gone };
  }
  if (parent.removed) return { kind: "post", label: `${whose} removed post`, title: mark, sub: author, removed: true };
  return {
    kind: "post",
    label: `“${parent.title ?? parent.content}” — ${author}`,
    title: parent.title ?? parent.content,
    sub: author,
    cover: parent.media?.[0]?.src,
  };
};

/* A COMMENT REMOVED AFTER IT WAS SEEN OR SAVED keeps its place in History and
   Saved and wears its removal mark (History.md, Saved.md): `redacted` hands
   `CommentCard` its own mark, and your own comment's ⋮ takes your removed
   comment's rows (`OWN_REMOVED_COMMENT_CARD_MENU`; round 55). */
function CommentFeedCard({ id, author, content, timestamp, parent, parentKind = "post", media, sensitive, topics = [], references = 0, score, bundle, own = false, redacted, stancePendingPick, stancePendingReview, node }) {
  const target = commentTarget(parent, parentKind);
  return (
    <CommentCard
      id={id}
      author={author}
      content={content}
      timestamp={timestamp}
      redacted={redacted}
      media={media}
      sensitive={sensitive}
      target={target.label}
      targetKind={target.kind}
      targetShape="thread"
      targetDetail={{ title: target.title, sub: target.sub, cover: target.cover, removed: target.removed, titleQuiet: target.titleQuiet }}
      clampLines={FEED_COMMENT_CLAMP_LINES}
      onOpenTarget={() => {}}
      onOpen={() => {}}
      bundle={bundle}
      stancePendingPick={stancePendingPick}
      stancePendingReview={stancePendingReview}
      topics={topics}
      references={references}
      score={score}
      onOpenScore={() => {}}
      onReply={() => {}}
      replyGlyph
      onShare={() => {}}
      license={{ attribution: 0, provenance: 0 }}
      menuItems={own ? (redacted ? OWN_REMOVED_COMMENT_CARD_MENU : FEED_OWN_COMMENT_MENU) : readerCommentCardMenu(author.handle)}
      node={node}
    />
  );
}

/* THE PROFILE CARD — the top of their profile (jakob's pick, 2026-10-01).
   The person leads at a size no author chip takes: the profile header's own
   compact shape at card scale, the picture beside the name in a title's
   weight and the handle under it, the bio in the quiet colour below — so a
   person met in the feed reads as their page arriving, never as a text post
   with only a body. The opinion is the row's standard face, the control every
   other card wears. The row reads opinion · score · share: the kind's own act
   is the chat glyph, and its slot waits for chats. Its ⋮ is the profile's own
   menu, less the share row the row already carries; the card opens the
   profile. Report closes it, at the sheet tail of every other-person menu
   (ruling 75; jakob 2026-11-11, H2), as the deleted account's card already
   had it. Each row keeps the name the profile menu gives it, so the menu
   board that draws it open (`FeedProfileMenu`) names it as `ProfileMenu`
   does. */
const FEED_PROFILE_MENU = (handle) => [
  SAVE_ROW,
  { label: "Mention in a new post", onSelect: () => {}, node: "mention" },
  { label: HIDE_ACTOR_LABEL("@" + handle), onSelect: () => {}, node: "hide" },
  REPORT_ROW,
];
const FEED_BIO = {
  margin: 0,
  fontSize: "var(--text-body-medium)",
  letterSpacing: "var(--text-body-medium--letter-spacing)",
  fontWeight: "var(--text-body-medium--font-weight)",
  lineHeight: "var(--text-body-medium--line-height)",
  color: "var(--text-secondary)",
  overflowWrap: "anywhere",
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
};

/* A DELETED ACCOUNT STILL RANKS (the closing batch, jakob 2026-10-01). The
   husk keeps its records and its standing (erasure.md §3), so it reaches a
   feed like anyone; only its identity payloads went. The card draws it the
   way every surface draws a redacted actor (`ActorChip`'s `redacted`): the
   disc keeps its space and fills with nothing, the name's place reads
   `Deleted account` in the system's voice, `text-secondary`, and no handle
   stands under it — the stored form is a uniqueness device, not a name. No
   bio: it went with the rest. Its ⋮ is `PROFILE_DELETED_MENU` less the share
   the row carries, and every control names it `this account`.

   A GUEST meets the card as every card: the face opens `GuestGate` (the
   guest feed's rule, `Main`). No guest board draws one. */
const FEED_DELETED_PROFILE_MENU = PROFILE_DELETED_MENU.filter((row) => row.label !== "Share this profile");

/* NAMED BY ITS PLACER (design ⇄ impl seam 062/063): `History` registers it as
   `profileCard`, keyed by the person's id (round 33), the card's own parts named as
   `PostCard` names them and the lead's as `avatar`, `name`, `handle`, with the
   bio as `bio`. */
function ProfileFeedCard({ person, src, bio, score, bundle, redacted = false, node }) {
  const handle = redacted ? null : "@" + person.handle;
  return (
    <PostCard
      lead={
        <span style={{ display: "flex", alignItems: "center", gap: "var(--space-4)", minWidth: 0 }}>
          <MonogramAvatar name={person.displayName} src={src} size={56} redacted={redacted} node={node && "avatar"} />
          <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
            {redacted ? (
              <span style={{ ...FEED_LEAD_TITLE, color: "var(--text-secondary)" }} data-node={node && "name"}>
                {REDACTED_ACTOR_NAME}
              </span>
            ) : (
              <>
                <span style={FEED_LEAD_TITLE} data-node={node && "name"}>
                  {person.displayName}
                </span>
                {/* The handle line is a one-line place, as the name above it is
                    (the long-names law, case 2; round 48, seam 320-12): it never
                    wraps and clips at its end with "…". */}
                <span style={{ ...FEED_LEAD_SMALL, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} data-node={node && "handle"}>
                  @{person.handle}
                </span>
              </>
            )}
          </span>
        </span>
      }
      main={
        bio && !redacted ? (
          <p style={FEED_BIO} data-node={node && "bio"}>
            <NameInText text={bio} />
          </p>
        ) : undefined
      }
      node={node}
      nodeKey={person.id}
      targetLabel={handle ?? "this account"}
      bundle={bundle}
      score={score}
      onOpenScore={() => {}}
      menuItems={redacted ? FEED_DELETED_PROFILE_MENU : FEED_PROFILE_MENU(person.handle)}
      menuLabel={redacted ? "More about this account" : "More about " + handle}
      onOpen={() => {}}
    />
  );
}

/* SAVED'S AND HISTORY'S "?" (jakob 2026-12-16, points 6a to 6c and the
   help sentence, wording 1). Each page's header carries one "?" in `PageHeader`'s action slot, the
   page's one help affordance, named by its dialog's subject: Saved's opens
   `Searching` (Explore's subject, so Explore's label), History's opens
   `History`. The search paragraph is the one both dialogs share, the handle
   or tag sentence after the `#` sentence; History's second paragraph says
   when a thing joins it. What search reads stands here, so `SavedNone` and
   `HistoryNone` read their line alone, as `ExploreNone` does. The host boards' `help`
   chip draws the dialog open (`open`), `TagPage`'s and `Settings`' way. */
const HELP_HANDLE_SENTENCE =
  "You can put a word after a handle or a tag. The search then stays with what that person made, or with what carries that tag, and looks for the word in the titles.";
const SEARCH_HELP_PARAGRAPH = `Search reads names, handles and titles, never bodies. Start with @ to find people by their handle. Start with # to find tags and what carries them. ${HELP_HANDLE_SENTENCE}`;
const SAVED_HELP_LABEL = "How searching works";
const SAVED_HELP_TITLE = "Searching";
const SAVED_HELP = [SEARCH_HELP_PARAGRAPH];
const HISTORY_HELP_TITLE = "History";
const HISTORY_HELP = [
  SEARCH_HELP_PARAGRAPH,
  "A post or comment joins your history once you have seen it whole on a list, a post also when you open its page. Comments read inside a post's thread do not.",
];
const SavedHelp = () => <HelpDot ariaLabel={SAVED_HELP_LABEL} onOpen={() => {}} node="help" />;
const HistoryHelp = () => <HelpDot ariaLabel={HISTORY_HELP_TITLE} onOpen={() => {}} node="help" />;
const HELP_OPEN_CHIP = { help: { editor: "enum", options: ["closed", "open"], default: "closed" } };
const HELP_OPEN_VALS = `helpOpenShown: this.props.help === "open" ? "block" : "none"`;
function HelpOpen({ title, body }) {
  return (
    <div style={{ display: "{{helpOpenShown}}" }}>
      <DialogSurface onScrimPress={() => {}} title={title} body={body} actions={<Button>Close</Button>} />
    </div>
  );
}

/* THE HOST TOPS THE CARD MENUS ARE RAISED OVER (round 36, backlog 149):
   History's and Saved's top viewport, drawn at the phone's own 844 as
   `HistoryHidden` and `SavedUndo` draw theirs — the header, the search (and
   History's trigger), then the cards the board hands in. Named as `History`
   and `Saved` name them. */
function HistoryTop({ children }) {
  return (
    <>
      <PageHeader title="History" backHref="#" backLabel="Back to your profile" action={<HistoryHelp />} node="header" />
      <div style={{ flex: "none" }}>
        <SearchBar placeholder="Search your history" ariaLabel="Search your history" node="searchField" />
        <div style={{ display: "flex", alignItems: "center", padding: "0 16px 8px 16px" }}>
          <FilterTrigger reading="Everything" ariaLabel="What your history shows" node="filterTrigger" />
        </div>
      </div>
      <FeedList>
        <HistoryDayDivider node="day" nodeKey="today">
          Today
        </HistoryDayDivider>
        {children}
      </FeedList>
      <BottomNav active="profile" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
function SavedTop({ children }) {
  return (
    <>
      <PageHeader title="Saved" backHref="#" backLabel="Back to your profile" action={<SavedHelp />} node="header" />
      <div style={{ flex: "none" }}>
        <SearchBar placeholder="Search what you saved" ariaLabel="Search what you saved" node="searchField" />
      </div>
      <FeedList>{children}</FeedList>
      <BottomNav active="profile" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
/* @sol's own comment on @mira's gallery post, as `FeedCommentShapes` draws
   the reader's own comment card — its words, age, tags and score — keyed by
   an id where a menu board names it (round 36). */
const SOL_OWN_COMMENT = {
  id: "0b7e3c9a-5d21-4f8e-a6c4-2e9d1f7b3a58",
  author: SOL,
  content: "The honey stand is half the reason I take the coast road at all.",
  timestamp: "3h",
  parent: MIRA_GALLERY_POST,
  topics: ["tidemarket"],
  score: "5.20",
  own: true,
};
/* A PROFILE CARD TAB'S FIRST PAGE, NOT YET IN OR NOT COMING (round 45; jakob
   2026-11-12, the re-ask's fourteenth and fifteenth, as recommended). Drawn
   in the list's place on `ProfilePosts`, `ProfileComments` and their own
   twins, shown by the board's `loadingShown` and `failedShown`:
   · IN FLIGHT, the chronicle's own wait (`Profile`, `ProfileMoreFailed`):
     nothing for the first 200ms — no empty line meanwhile — then
     `LoadingState`'s `Loading…`, no skeleton cards and no spinner.
   · NOT COMING, `ProfileMoreFailed`'s quiet row — body-medium in the
     secondary colour, never `--error`, standing where the list would stand,
     never a full-tab fault — in the first-page family's words (jakob
     2026-11-12, question 19): `Can't reach the server — posts can't load
     right now.` or `… comments can't load right now.`, then `Retry`.
     `Couldn't load more` stays a failed NEXT page's line alone. Named
     `moreFault` and its `retry` (round 45's paths, kept); the wait
     `loading`. */
const PROFILE_TAB_FAULT = {
  margin: 0,
  padding: "8px 4px 16px",
  fontSize: "var(--text-body-medium)",
  fontWeight: "var(--text-body-medium--font-weight)",
  lineHeight: "var(--text-body-medium--line-height)",
  letterSpacing: "var(--text-body-medium--letter-spacing)",
  color: "var(--text-secondary)",
};
/* `top` is the list's own top padding still owed: `ProfileTabTop`'s list
   already carries its 8px, the posts and comments boards' own do not. */
function ProfileTabFirstPage({ top = 8, kind = "posts" }) {
  return (
    <>
      <div style={{ display: "{{loadingShown}}", padding: `${top}px 16px 0` }}>
        <div data-node="loading">
          <LoadingState />
        </div>
      </div>
      <div style={{ display: "{{failedShown}}", padding: "0 12px", marginTop: top - 8 }}>
        <p style={PROFILE_TAB_FAULT} data-node="moreFault">
          Can&apos;t reach the server — {kind} can&apos;t load right now. <InlineAction size="sm" node="retry">Retry</InlineAction>
        </p>
      </div>
    </>
  );
}
/* A PROFILE CARD TAB'S NEXT PAGE, NOT COMING (round 68; impl seam 463.3) —
   the `load` chip's `more`, `Notifications`' twin: the rows on screen stay
   and `ProfileMoreFailed`'s row, `Couldn't load more — Retry`, stands below
   the last card where the next page would have, the quiet row's own rung
   and inset as the first page's above, never `--error`. Named `moreFault`
   and its `retry` under the `load` chip's value `more`, as `Notifications`
   keys it; the first page's copy of the path stays unkeyed. Shown by the
   board's `moreShown`. `Saved`, `History`, `YourTopics` and `ExploreSearch`
   draw the same row (jakob 2026-12-28, answers 142, X7). */
function ProfileTabNextPage() {
  return (
    <div style={{ display: "{{moreShown}}", padding: "0 12px" }} data-node-chip="load" data-node-key="more">
      <p style={PROFILE_TAB_FAULT} data-node="moreFault">
        Couldn&apos;t load more <span aria-hidden="true">—</span> <InlineAction size="sm" node="retry">Retry</InlineAction>
      </p>
    </div>
  );
}
/* A PROFILE CARD TAB'S PULL THAT DID NOT COME (round 83 part h; jakob
   2026-12-07, point 9 (a): "we should not remove the already shown contents
   but rather indicate that the reload did not work") — the `load` chip's
   `refresh-failed`, the Everything tab's line (`ChronicleRows`) on the Posts
   and Comments tabs: `Can't reach the server — this profile can't load right
   now.` with an outlined `Retry`, above the first card, the feed's refresh
   shape (`FeedFirstPage`), the cards on screen staying under it. Named
   `refreshFault` and its `retry` under the tab's list, keyed by the chip's
   value as the next page's row is. Shown by the board's `refreshFailedShown`;
   `pad` is what the list around it does not already give. */
function ProfileTabRefreshFault({ pad = "0 16px" }) {
  return (
    <div style={{ display: "{{refreshFailedShown}}", padding: pad }} data-node-chip="load" data-node-key="refresh-failed">
      <div style={{ display: "flex", alignItems: "center", gap: 12 }} data-node="refreshFault">
        <TransportError message="Can't reach the server — this profile can't load right now." />
        <Button variant="outline" size="sm" node="retry">
          Retry
        </Button>
      </div>
    </div>
  );
}
/* THE REFERENCES SHEET'S ROWS, NOT YET IN OR NOT COMING (jakob 2026-11-30,
   6 and 9: "i have never seen growing bottom sheets … and i for sure don't
   want to see them"). The sheet OPENS AT ITS FINAL HEIGHT: the card already
   knows how many tags and references it holds, so the rows' place is that
   tall from the first frame and never grows when they arrive. The board
   draws it literally — the rows stand in the box, unseen, and the line stands
   at their top:
   · `loading`: nothing for the first 200ms, then `LoadingState`'s `Loading…`
     in the rows' place (the house ladder, no skeleton rows);
   · `failed`: the pickers' shape for a sheet's rows that got no answer
     (`TagPicker`'s `fault`; backlog 309's (a)) — `Can't reach the server —
     references can't load right now.` over an outlined `Retry`, in the
     rows' place, the sheet's title standing over it.
   Drawn on `RefsSheet` and `CommentRefsSheet` by the `load` chip; named
   under the sheet, `loading`, `fault` and its `retry`. `CitedBy` and
   `PostOpinions` draw the same place with their own `noun` (jakob
   2026-12-28, answers 142, X10). */
const REFS_LOAD_CHIP = { load: { editor: "enum", options: ["loaded", "loading", "failed"], default: "loaded" } };
const REFS_LOAD_VALS = `refsRowsVisible: this.props.load === "loaded" ? "visible" : "hidden", refsLoadingShown: this.props.load === "loading" ? "block" : "none", refsFailedShown: this.props.load === "failed" ? "block" : "none"`;
/* A SHEET WHOSE DOOR KNEW NO NUMBER (jakob 2026-12-29, answers 147, point 4,
   "for now"): opened from a card's, a comment's or the stream's menu, the
   Cited by and the opinions sheet cannot know how many rows are coming, so
   they open at their full height at once and keep it, whatever arrives. Full
   is each sheet's drawn class, 88% for a post's and 62% for a comment's over
   the thread. The `height` chip's `full` draws it: this filler takes every
   pixel the content leaves under the sheet's own ceiling, and gives all of it
   back before a row gives any. */
const SHEET_HEIGHT_CHIP = { height: { editor: "enum", options: ["rows", "full"], default: "rows" } };
const SHEET_HEIGHT_VALS = `sheetFillShown: this.props.height === "full" ? "block" : "none"`;
function SheetFill() {
  return <div aria-hidden="true" style={{ display: "{{sheetFillShown}}", flex: "0 1000000 2000px", minHeight: 0 }} />;
}
function RefsSheetRows({ children, noun = "references" }) {
  return (
    <div style={{ position: "relative", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div style={{ visibility: "{{refsRowsVisible}}", display: "flex", flexDirection: "column" }}>{children}</div>
      <div style={{ display: "{{refsLoadingShown}}", position: "absolute", top: 0, left: 0, right: 0, padding: "12px 24px 0" }} data-node-chip="load" data-node-key="loading">
        <div data-node="loading">
          <LoadingState />
        </div>
      </div>
      <div style={{ display: "{{refsFailedShown}}", position: "absolute", top: 0, left: 0, right: 0, padding: "12px 24px 0" }} data-node-chip="load" data-node-key="failed">
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "var(--space-3)" }} data-node="fault">
          <TransportError message={`Can't reach the server — ${noun} can't load right now.`} />
          <Button variant="outline" size="sm" selfStart node="retry">
            Retry
          </Button>
        </div>
      </div>
    </div>
  );
}
/* A PROFILE'S POSTS OR COMMENTS VIEW, ITS TOP VIEWPORT (round 36): the page
   `ProfilePosts` and `ProfileComments` draw — @ada's — or the reader's own,
   whose header is `ProfileOwnBody`'s; the tab row lit on `tab`, the list named
   `posts` or `comments` as those boards name it, holding the cards handed in.
   `posts` is the Posts figure, which counts what the Posts list holds (readme
   §7): a board whose list it empties hands the figure in with it. */
function ProfileTabTop({ own = false, tab, posts, children }) {
  return (
    <>
      {own ? <ProfileBand node="band" /> : <PageHeader title="@ada" backHref="#" backLabel="Back to feed" node="header" />}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "0 16px" }}>
          {own ? (
            <ProfileHeader
              node="identity"
              handle="sol"
              displayName="Sol Ferreira"
              bio="Field notes from the flats. Salt, paper, and whatever the wind allows."
              website="solferreira.art"
              posts={posts ?? 5}
              stancesOn={5}
              stancesTaken={5}
              own
              invitesWaiting
              onEdit={() => {}}
              onInvites={() => {}}
              onAvatarChange={() => {}}
              onCounts={() => {}}
              menu={ownProfileMenu()}
            />
          ) : (
            <ProfileHeader
              node="identity"
              handle="ada"
              displayName="Ada Okonkwo"
              avatarSrc="comment-camera.jpg"
              bio="A dozen tries at the third headland light and counting."
              posts={posts ?? 12}
              stancesOn={6}
              stancesTaken={6}
              onCounts={() => {}}
              onCommit={() => {}}
              onMessage={() => {}}
              menu={otherProfileMenu()}
              showHandle={false}
            />
          )}
        </div>
        <TabBar ariaLabel={CHRONICLE_TABS_LABEL} value={tab} tabs={CHRONICLE_TABS} node="tabRow" />
        <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", gap: 8, padding: "8px 0 0 0" }} data-node={tab}>
          {children}
        </div>
      </div>
      <BottomNav active={own ? "profile" : "feed"} slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
/* A card's menu, open over its host (round 36): the sheet every menu board
   draws — `FeedPostMenu`'s — handed its rows, each row named by its `node`. */
function CardMenuSheet({ items, ariaLabel = "Post actions" }) {
  return (
    <BottomSheet open ariaLabel={ariaLabel} node="menuSheet">
      {items.map((item) => (
        <SheetItem key={item.label} label={item.label} node={item.node} />
      ))}
    </BottomSheet>
  );
}
/* THE TAG CARD — why it reaches you, and a glimpse (jakob's pick,
   2026-10-01). jakob's story for it: "this is a hashtag that ranks high for
   you (based on your graph) and there might be some interesting stuff to
   check out behind it". The score tells the first half on every card; this
   card also says it in words, under the name — whom it reaches the reader
   through, the strongest paths' people, in the drill-down's own vocabulary.
   The body is the second half: a glimpse of the newest things tagged, their
   marks side by side and the newest one named, so the card reads as a door
   to a place rather than a post inside a header.

   ITS MARKS SIT ON THE CARD, so they take the card's tile tone (`NodeMark`'s
   `onCard`, jakob: the `#` takes the darker tone).

   THE ROW IS THE UNIFIED ONE: the topic's Affinity with the tag page's own
   four ends, the score, the kind's own act — `Tag a new post with it`, the
   compose glyph, opening the composer with the tag already staged, the
   person menu's `Mention in a new post` sibling — and the share the tag
   page's own row ends with. A Type has no license, is never cited and is not
   saved, so the card carries no ⋮. The card opens the tag's page.

   THE TAGGED THINGS ARE `TagPage`'s, newest first, the page's order.

   THE WHY-LINE NAMES TWO PEOPLE AT MOST (the closing batch, jakob 2026-10-01).
   One or two are named — `Reaches you through @ada and @tobias`; past two,
   the first and a count — `Reaches you through @ada and 3 others`. Where the
   full line would not fit its one line, it compresses to the drill-down's own
   `Through @ada`, the strongest path's person; a handle so long that even
   that does not fit ellipsizes, the `ActorChip` truncation law ("…"). A
   static render cannot measure, so the compression is chosen on an estimate
   from the line's own tokens: about half an em to the glyph at `body-small`
   across the lead's width beside the `#` tile and the age, 46 characters.

   AN EMPTY TAG still ranks — it reaches the reader through people's opinions
   of it, not through what carries it — so its card keeps the why-line and its
   glimpse gives way to one quiet line, `Nothing carries this tag right now.`,
   `TagPageEmpty`'s own first sentence, with no age, since nothing is newest.

   A TAG WHOSE EVERY THING WAS REMOVED (jakob 2026-12-11, A4 (b) and small
   point 2) keeps its why-line too, and its glimpse gives way to the tag
   page's own quiet line, `2 removed things aren't shown.`, one left out
   reading `1 removed thing isn't shown.`: the number in it is the count, and
   there is no age, since nothing standing is newest. It names no removed
   thing (copy-voice, *Naming a removed or deleted thing*).

   A GUEST meets the card as every card: the face opens `GuestGate`, and so
   does the compose glyph, as the guest feed's `New post` does (`Main`). No
   guest board draws one. */
const TAG_ACT = "Tag a new post with it";
const WHY_LINE_CHARS = 46;
const TAG_NOTHING_RECENT = "Nothing carries this tag right now.";
const reachesThrough = (handles) => {
  const named = handles.map((h) => "@" + h);
  const full = `Reaches you through ${named.length > 2 ? `${named[0]} and ${named.length - 1} others` : named.join(" and ")}`;
  return full.length > WHY_LINE_CHARS ? `Through ${named[0]}` : full;
};
const SALTMAPS_TAGGED = [
  { kind: "post", title: "Low tide at six tomorrow, anyone walking the flats?", by: TOBIAS, age: "1h" },
  { kind: "post", title: SOL_POST.title, by: SOL, age: "3d", cover: SOL_POST.media[0].src },
  { kind: "comment", title: "Low tide is kinder to the rubbings than noon ever was.", by: ADA, age: "4d" },
];
const SALTMAPS_TAG_ID = "fc7d18fe-c334-4c2a-82b3-eed28f2eaa26";

/* NAMED BY ITS PLACER (design ⇄ impl seam 062/063): `History` registers it as
   `tagCard`, keyed by the tag's id (round 33), the card's own parts named as `PostCard`
   names them; the lead's are `mark`, `name` and the why-line `through`, the
   glimpse is `glimpse` with its newest thing's `newest` and `by` (or the
   empty tag's one line as `nothing`, or the all-removed tag's as `leftOut`,
   after the tag page's `tagPage.leftOut`), and the kind's own act is
   `compose`. */
/* `composeOpacity` is the applicant lock on the compose button (copy-voice,
   *The applicant lock, one rule*; jakob 2026-11-13, N1): its only destination
   is an act, so an applicant meets it dimmed, still tappable. */
/* `leftOut` is how many removed things carry the tag when none of them still
   stands (`tagged` empty); it draws the all-removed tag's line. */
const tagLeftOutLine = (n) => (n === 1 ? "1 removed thing isn't shown." : `${n} removed things aren't shown.`);
function TagFeedCard({ id, name, through, tagged, score, bundle, composeOpacity, node, leftOut = 0 }) {
  const [newest, ...rest] = tagged;
  const glimpse = newest ? (
    <span style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", minWidth: 0 }} data-node={node && "glimpse"}>
      <span style={{ display: "flex", gap: "var(--space-1)", flex: "none" }}>
        {tagged.map((thing) => (
          <NodeMark key={thing.title} kind={thing.kind} src={thing.cover} onCard />
        ))}
      </span>
      <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <span
          style={{ fontSize: "var(--text-label-large)", letterSpacing: "var(--text-label-large--letter-spacing)", lineHeight: "var(--text-label-large--line-height)", fontWeight: "var(--text-label-large--font-weight)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
          data-node={node && "newest"}
        >
          {newest.title}
        </span>
        {/* A ONE-LINE PLACE (the long-names law, case 2): the line never
            wraps and ends in "…"; the handle is the part cut and `· and 2
            more` keeps its room (`nameInLine`). */}
        <span style={{ ...FEED_LEAD_SMALL, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} data-node={node && "by"}>
          <NameInLine text={`@${newest.by.handle}${rest.length > 0 ? ` · and ${rest.length} more` : ""}`} />
        </span>
      </span>
    </span>
  ) : leftOut > 0 ? (
    <span style={FEED_LEAD_SMALL} data-node={node && "leftOut"}>
      {tagLeftOutLine(leftOut)}
    </span>
  ) : (
    <span style={FEED_LEAD_SMALL} data-node={node && "nothing"}>
      {TAG_NOTHING_RECENT}
    </span>
  );
  return (
    <PostCard
      lead={
        <span style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <NodeMark kind="topic" onCard node={node && "mark"} />
          <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            <FeedLeadName node={node && "name"}>{name}</FeedLeadName>
            <span style={{ ...FEED_LEAD_SMALL, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} data-node={node && "through"}>
              {reachesThrough(through)}
            </span>
          </span>
        </span>
      }
      main={glimpse}
      timestamp={newest?.age}
      targetLabel={name}
      bundle={bundle}
      score={score}
      onOpenScore={() => {}}
      stanceAxes={AFFINITY_AXES}
      act={<GlyphAction glyph="add" label={TAG_ACT} onPress={() => {}} opacity={composeOpacity} node={node && "compose"} />}
      onOpen={() => {}}
      node={node}
      nodeKey={id}
    />
  );
}

/* ── THE TOPICS THE READER HOLDS (the topic round, 2026-09-14) ─────────────
   The set behind Explore's door and the list it opens, so both read one
   fixture and the door's count cannot drift from the list it counts. Held means the netted Affinity is not (0, 0) — `#wellness` is held
   against, which is exactly as held, and exactly as public.

   THE ORDER IS THE BOARD'S CLAIM: strongest association first, down past
   nothing into the ones held against (`ProfileStances`' order). */
const HELD_TOPICS = [
  { name: "#saltmaps", pair: { pDirected: 0.6, pInterest: 0.35 } },
  { name: "#coastroad", pair: { pDirected: 0.45, pInterest: 0.7 } },
  { name: "#fieldnotes", pair: { pDirected: 0.3, pInterest: 0.15 }, pending: true },
  { name: "#tidetables", pair: { pDirected: 0.15, pInterest: 0.5 } },
  { name: "#wellness", pair: { pDirected: -0.65, pInterest: -0.3 } },
];

/* THE PEOPLE SECTION IN BOTH ITS STATES, for the two boards that host the
   filter sheet (`FeedSheet`, `SettingsReading`). The sign row stands only
   while `Your people` is chosen, and both boards draw the default, so each
   carries a `people` chip that draws the section once per value, one shown
   at a time: `everyone` (the default) and `your-people`, the sign row at its
   default `Either`. Both boards export `PEOPLE_CHIP` as their PROPS and
   `PEOPLE_VALS` as their VALS. */
const PEOPLE_CHIP = { people: { editor: "enum", options: ["everyone", "your-people"], default: "everyone" } };
const PEOPLE_VALS = `everyoneShown: this.props.people === "your-people" ? "none" : "contents", yourPeopleShown: this.props.people === "your-people" ? "contents" : "none"`;
function PeopleCopies({ node }) {
  return (
    <>
      <div style={{ display: "{{everyoneShown}}" }} data-node-chip="people" data-node-key="everyone">
        <FeedPeopleRows people="everyone" node={node} />
      </div>
      <div style={{ display: "{{yourPeopleShown}}" }} data-node-chip="people" data-node-key="your-people">
        <FeedPeopleRows people="yourPeople" node={node} />
      </div>
    </>
  );
}

/* THE INBOUND LIST ITSELF, NEWEST FIRST — a ruled departure from the opinions
   sheet's strongest-first, and deliberate (jakob, 2026-09-14). The opinions
   list is a standing: a set of positions that hold, where the strongest is the
   one worth reading. This is a CHRONICLE of other people's acts — each one
   happened at a moment, and what a reader wants from it is what has just
   arrived. Strength is not the question a chronicle answers.

   THE ROWS ARE `ReferenceRow`, the shape every reference in this system wears:
   the kind's mark, the citing artifact, and the pair its author signed on the
   citation — a citation's pair, both axes signed, read through the twenty
   faces. The count on the post's line IS this list's length. */
const CITING_ARTIFACTS = [
  { kind: "post", name: "Where the salt goes in winter", src: "post-photo.jpg", pair: { pDirected: 0.7, pInterest: 0.5 } },
  { kind: "comment", name: "Answering the tide-market piece", pair: { pDirected: 0.4, pInterest: 0.65 } },
  { kind: "post", name: "Three mornings on the wall", pair: { pDirected: 0.15, pInterest: 0.9 } },
  { kind: "post", name: "A honey stand and a headland", pair: { pDirected: -0.3, pInterest: 0.35 } },
];

/* ── THE INVITES SCREEN (the invites round, 2026-09-15) ────────────────────
   Drawn once here because five boards stand on it: the list itself, the
   create sheet and its expiry chooser, the fresh link, the approval pad and
   the reject dialog. Everything above a sheet or a wash is the board's; the
   page under it is this.

   THE MOCK INVITE LINKS. `auth.md` (*Link URLs*) fixes the shape —
   `https://<web-origin>/join/<link-id>` — and leaves the origin
   per-environment, so the host below is invented the way the mock Liquid
   addresses above are: the SHAPE is the product's, the letters are not. The id
   is the capability and the link is the only shape it takes on screen; the
   door's tolerance for a bare one stays at the door, where a reader never has
   to think about it. */
const SOL_INVITE_ID = "8f3c1d2a-5b47-4e90-9a61-2d7fbc084e15";
/* The id of a person the reader let in who has since deleted their account
   (`Invites`' `letIn` chip at `deleted`): the row's only key left. */
const DELETED_LET_IN_ID = "e5a3c2d8-7b14-4f9e-8c06-1d9b4a72f3e5";
/* The applications' ids, by asker: an application row keys by the
   application's id, the lowercase UUID the wire carries, as a thing with an
   id on the wire keys by that id (round 33's law). */
const APPLICATION_IDS = {
  noor: "b6077abd-d6a6-4639-9956-f9a82f14f7db",
  imke: "ab2c5f9b-37c0-4bca-bbe3-2d02a387a630",
  vora81: "c1713389-4c20-4826-be12-e1e9ad9a6e13",
  vora82: "c9ae8851-9214-4e5a-bcaf-887e758df006",
  vora83: "b7b20d2c-a1b1-4c3a-a6ba-60156276bff5",
  rafa: "39fe9a1a-85c4-41b4-a1e2-c5de97325ef4",
};
/* A section of Invites with nothing in it (`Invites`' `sections` chip): the
   empty list's quiet register, at the rows' inset. */
const INVITES_EMPTY_LINE = {
  margin: 0,
  padding: "0 24px 8px",
  fontSize: "var(--text-body-medium)",
  fontWeight: "var(--text-body-medium--font-weight)",
  lineHeight: "var(--text-body-medium--line-height)",
  letterSpacing: "var(--text-body-medium--letter-spacing)",
  color: "var(--text-secondary)",
};
const SOL_INVITE_LINK = `https://cogra.me/join/${SOL_INVITE_ID}`;
const SOL_INVITE_LINK_OPEN = "https://cogra.me/join/c47b19e0-3a52-4f68-b1d9-6e0a85f37c24";
/* @rafa came through a single-use link sol issued before the fresh one. Using
   it used it up, so it keys his group and never stands under Live links: a
   link that no longer works is not live (Invites.md). */
const SOL_INVITE_USED_ID = "3e9a6b52-71d4-4c08-b5f3-9c2e18a07d64";
/* Two older live links, Invites' cap only (round 46): made 05.09 and 01.09,
   both for 30 days. */
const SOL_INVITE_OLDER_ID = "5d2e8f41-0c6a-4b93-8e17-a4f6c3b9d025";
const SOL_INVITE_OLDEST_ID = "e71a0c36-9f24-4d58-b3e2-1c8d5a7f4b90";

/* THE ASK LINK — the invite link's mirror, and shaped as its mirror: the same
   origin, its own path, one id. What it is NOT is the difference that matters.
   An invite link points at a SLOT its issuer opened, so it expires and it can
   be used up; an ask link points at a PERSON, so it does neither. It stands
   for as long as the person is waiting to be let in, and every member who
   opens it is answering the same standing question. */
const ASK_LINK = "https://cogra.me/vouch/5d9e7a41-b062-4c38-8e5f-1a4703cbd926";

/* THE ROW'S OWN CLOSE: icon-only,
   `ContentRow`'s `action` slot, `text-secondary`, its name only in the
   accessibility tree. A row in this list has exactly two things a reader can
   do to it — approve it, which is the row, and close it, which is this — so a
   ⋮ would be a menu of one. The word it does not say is "reject": nothing is
   deleted and the person keeps the account they made, so the glyph is `close`
   and the name says what happens, not how it feels.

   IT TAKES THE HANDLE because a list of applications is a
   list of PEOPLE and four identical "Close" buttons is four chances for a
   screen reader to close the wrong one. */
const CloseApplication = ({ handle, node }) => (
  <button
    type="button"
    aria-label={`Close ${handle}'s application`}
    data-node={node}
    className="cg-state cg-focus cg-hit"
    style={{
      display: "grid",
      placeItems: "center",
      height: "40px",
      width: "40px",
      border: 0,
      background: "none",
      borderRadius: "var(--radius-full)",
      color: "var(--text-secondary)",
      cursor: "pointer",
      padding: 0,
    }}
  >
    <Icon name="close" size={20} />
  </button>
);

/* APPLICATIONS ARE GROUPED BY THE LINK THEY CAME THROUGH (jakob 2026-09-15:
   "if someone bots us from the start it would be nice to have.. we add
   batching.. batched by invite link?"). A link that leaks is the failure mode
   this queue has, and it arrives as a burst of applications that are all the
   same application — one link, one leak, one answer. Flat and undifferentiated,
   the reader had to close them one at a time and could not even see that they
   were one event.

   THE GROUP CARRIES THE BATCH ACT, AND THE LINK CARD DOES NOT. `PayoutAddress`
   is allowed exactly one inline word and a live link already spends it on
   `Revoke` — a card with a second inline act stops reading as a string with a
   home, which is that component's own rule. The group header is the other
   place the batch belongs and it is the better one anyway: the count is right
   there, so the gesture is next to the number it acts on.

   THE LIST IS STILL ORDERED BY AGE. Grouping does not reorder by what the
   reader can act on — the rule that matters — so groups sit in the order of
   their oldest waiting application and rows sit by age inside them. The oldest
   application in the queue is still the first row on the screen.

   ONE WAITING GETS NO BATCH. `Close all 1` is the row's own close with a
   longer name, so the header carries the label and the count and stops there.

   THE COUNT IS WHAT IS WAITING, not what the link has ever let through: a
   closed application is not closed again, and an approved one is gone. */
const ApplicationGroup = ({ label, count, node, nodeKey }) => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "4px 4px 0" }} data-node={node} data-node-key={node && nodeKey}>
    <span
      style={{
        fontSize: "var(--text-label-medium)",
        lineHeight: "var(--text-label-medium--line-height)",
        fontWeight: "var(--text-label-medium--font-weight)",
        letterSpacing: "var(--text-label-medium--letter-spacing)",
        color: "var(--text-secondary)",
      }}
      data-node={node && "label"}
    >
      {label} · {count} waiting
    </span>
    {count > 1 && (
      <Button variant="text" size="sm" ariaLabel={`Close all ${count} applications from this link`} node={node && "close"}>
        Close all
      </Button>
    )}
  </div>
);

/* THE VOUCH CARD — `VouchBack`'s card, and the same card under the pad's wash
   on `VouchBackPad`, so it is written once.

   IT WEARS THE OLIVE REGISTER (jakob 2026-10-02, the olive split: a feed card
   that asks the reader to act wears the account-notice register; one that only
   informs stays neutral). `tertiary-container` ground, `on-tertiary-container`
   ink for the title and the sentence alike, and the panel's own pair turned
   over for the committing button (`Button`'s `inverse`) — `NoticePanel`'s
   anatomy, held by a card. The way out is a text button in the panel's ink,
   because a `primary` word on the olive is a second colour family arguing with
   the panel's own, the same reason the filled button turns over. `body` and
   `actions` are what the two boards differ in: the closed card says what the
   button opens, and its row holds the buttons rather than the pad's anchor.

   Named by its placer, as a master is: given `node`, it names its `avatar`,
   `title` and `body`, and the buttons `actions` hands it are named where they
   are placed.

   THE TITLE IS WRAPPING TEXT (the long-names law, case 3; round 48, seam
   320-12): the inviter's handle, in the title and the body alike, passes
   through `nameInText`, one unit that never stands on two lines, as
   `VouchAsk`'s title does. `handle` draws it
   (`NamesLong` passes the longest legal one).

   EVERY INK ON THE OLIVE IS THE REGISTER'S, as on `TaskCard`, but scoped
   per line rather than over the whole card: the vouch-back pad blooms
   inside the card's box (`VouchBackPad`) on its own dialog ground and keeps
   the page's inks, so a card-wide scope would turn the pad's words olive.
   So each line the card draws on its ground carries `NOTICE_INKS` itself —
   the title, body and hint the card's ink, the fault line in the row (a
   failed `Got it`, `VouchBack`) and its `Retry` through the scope, and the
   stance control's own row line through its `rowInks` — never the error
   colour or `primary`. */
function VouchBackCard({ body, actions, handle = "mira", node }) {
  return (
    <Card style={{ flex: "none", background: "var(--tertiary-container)", color: "var(--on-tertiary-container)" }} node={node}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <MonogramAvatar name="Mira Voss" src="inviter.jpg" size="lg" node={node && "avatar"} />
        <h2
          style={{
            margin: 0,
            minWidth: 0,
            overflowWrap: "anywhere",
            fontSize: "var(--text-title-medium)",
            letterSpacing: "var(--text-title-medium--letter-spacing)",
            lineHeight: "var(--text-title-medium--line-height)",
            fontWeight: "var(--text-title-medium--font-weight)",
          }}
          data-node={node && "title"}
        >
          <NameInText text={`@${handle} vouched you in`} />
        </h2>
      </div>
      <p style={{ margin: 0, fontSize: "var(--text-body-medium)", letterSpacing: "var(--text-body-medium--letter-spacing)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)", minWidth: 0, overflowWrap: "anywhere" }} data-node={node && "body"}>
        <NameInText text={body} />
      </p>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>{actions}</div>
    </Card>
  );
}

/* THE LINE BESIDE THE VOUCH CARD'S FACE (jakob 2026-10-13, seam 165). The
   card's act is the stance anchor, and a face alone does not say it is the
   act — so one line, in the card's own ink at the band line's size, sits
   right against it and teaches the tap. Written once because both boards of
   the card draw it, `VouchBack` with the face live and `VouchBackPad` under
   the wash, and it never claims first-ness: the band's line owns that. */
function VouchBackHint({ node }) {
  return (
    <p
      style={{
        margin: 0,
        minWidth: 0,
        textAlign: "end",
        fontSize: "var(--text-body-small)",
        fontWeight: "var(--text-body-small--font-weight)",
        lineHeight: "var(--text-body-small--line-height)",
        letterSpacing: "var(--text-body-small--letter-spacing)",
        color: "var(--on-tertiary-container)",
      }}
      data-node={node}
    >
      Tap the face to vouch back.
    </p>
  );
}

/* ONE LINE OF A PAD'S NOTE. `VouchBackPad` drew it first and drew it alone;
   the approval pad on the other side of the same handshake draws the identical
   line, so it is written once here rather than twice on two boards that must
   never disagree about what a pad's own voice looks like. */
function PadLine({ children }) {
  return (
    <p style={{ margin: 0, overflowWrap: "anywhere", fontSize: "var(--text-body-small)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", lineHeight: "var(--text-body-small--line-height)", color: "var(--text-secondary)" }}>
      <NameInText text={children} />
    </p>
  );
}

/* THE PAD'S OWN LINES wherever a vouch is being given. They are not one-time
   coaching the way `VouchBackPad`'s are: vouching somebody in is rare,
   consequential and priced, and the two facts below are true every single time
   it happens.

   IT TAKES THE HANDLE because the same pad now opens from two places — a
   queue of one's own, and an ask link a stranger to that queue sent — and the
   act is identical from both. One note, two boards: the member who answers an
   ask link is doing exactly what the queue's own reader would have done.

   `node` names the note where a registered pad places it (`note`, the pad
   tails); its lines stay unnamed inside it. */
function ApprovePadNote({ handle, node }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }} data-node={node}>
      <PadLine>Vouching is the act. Set signs your opinion on {handle} and brings them in.</PadLine>
      <PadLine>It is one signed act.</PadLine>
    </div>
  );
}

/* `How vouching works`, IN PLACE (jakob 2026-10-05, the collected brief's
   D4): the vouching pads' "?" replaces the pad's body with this, never a
   dialog. Its first paragraph is the Invites empty state's two blessed
   sentences on the mechanic, its second the pads' own `Nothing is signed
   until Set.` (copy-voice, *The "?" dialogs*; blessed as a text, jakob
   2026-10-05). */
const HOW_VOUCHING_WORKS_HELP = [
  "A link lets someone make an account. Your vouch — the opinion you sign when you approve them — is what brings them in.",
  "Nothing is signed until Set.",
];

/* `Your vouch back`, in place: copy-voice's text for the vouch-back pad's "?". */
const YOUR_VOUCH_BACK_HELP = [
  "Vouching back signs your opinion of the person who vouched you in, and your feed grows from it.",
  "The pad is how you shape what reaches you — for or against, and how much. Nothing is signed until Set.",
  /* The pad's own coaching lines, moved in whole (jakob 2026-11-12, 11). */
  {
    text: "Later, tap the small face under a post to open this — press and hold it instead and a gentle ",
    face: "🙂",
    exact: " (+0.10 / +0.10)",
    tail: " is signed on the spot.",
    spoken: "Later, tap the small face under a post to open this — press and hold it instead and a gentle Nice, For or against +0.10, How much reaches you +0.10, is signed on the spot.",
  },
  "Prefer sliders or exact numbers? Swap the input in settings.",
];

/* THE PAGE ITSELF.

   APPLICATIONS LEAD, LIVE LINKS FOLLOW. The queue is the only half that can
   be waiting on the reader, and the half a dot on the profile sent them here
   for; a link sitting quietly is a thing they made, not a thing they owe.

   THE SECTION IS `Applications`, NOT "Waiting on you". Only one of these rows
   is waiting on the reader — the other is waiting on its own applicant — and a
   caption that says otherwise makes the second row a lie. Who is waited on is
   the ROW's to say, on the second line, which is where `ContentRow` puts
   status.

   OLDEST ON TOP, BY AGE ALONE — AND GROUPING DOES NOT DISTURB IT. `@imke`
   applied nine days ago and is not fully registered yet; `@rafa` applied three
   days ago and is ready. The not-ready row standing first is the drawing that
   records the rule: this list is ordered by how long someone has been waiting,
   never by whether the reader can act on them. Since applications are now
   grouped by the link they came through, the rule reaches one level up —
   groups sit in the order of their OLDEST waiting application and rows sit by
   age inside them — so the oldest application in the queue is still the first
   row on the screen, and nothing has been sorted by how actionable it is.

   AN APPLICANT HAS NO PICTURE, EVER. There is no Profile to carry one until
   approval lands (`invitations.md` §4), so the disc is the monogram from the
   handle — the designed placeholder, and here the only honest drawing. For the
   same reason there is no display name: a handle is all the account has.

   THE STATUS LINE IS THE READER'S FACT, NOT THE MECHANISM'S (jakob
   2026-09-15). Which of the two proofs is still missing — a key, a confirmed
   email — is the applicant's errand and no concern of the person deciding
   whether to vouch for them. What the approver needs from this line is whether
   they can act, so both states say the one thing that is true of both:
   `Not fully registered yet`.

   THE NOT-READY ROW IS STILL PRESSABLE, and answers with a snackbar in the
   same words — `ProfileApplicant`'s locked rows, which say why rather than
   refusing silently. An inert row beside a live close control would read as a
   row that had stopped working.

   DEAD LINKS ARE NOT HERE. A revoked or expired link leaves the list the
   moment it stops working, so everything under `Live links` is a link someone
   can still use — which is why the single-use card can say its slot is open
   simply by being on the page.

   `approving` SWAPS THE READY ROW'S CONTROL for the stance anchor the pad
   blooms from. The row's one control is the row's one other act, and on the
   approval board that act is the opinion being given; the close stands down
   while it is open, under the wash, where it could not be pressed anyway.

   A KEPT APPROVAL SURFACES HERE AS ITS OWN CARD (jakob 2026-10-02, the
   fix-fix round's 22). An approval set while the key was elsewhere waits on
   the device as pending (`PadKeyAbsent`); once the key is back it never
   joins the kept picks' batch — the review lists plain picks only. It
   surfaces on this page, where approving lives, with its ceremony kept: it
   signs through the approval pad, and the vouch lands and notifies them as
   any approval does. It is the kept vouch-back's twin, which surfaces as its
   own card on the feed and signs through `VouchBackPad` into `VouchedIn`.
   Neither twin is drawn as a state of its own: the ready row here, and the
   vouch-back card there, are the cards they surface as. */
/* A KEPT APPROVAL ON INVITES (jakob 2026-10-05, the final brief: "rest sounds
   good" — the entry lane's F-eev-4). A vouch the reader set on an ask link
   while the key was elsewhere is a kept approval: never in the kept picks'
   batch, signed through the approval pad here. It stands as ONE row at the
   head of Applications, before every group — it is the reader's own act
   waiting, not a stranger's request in the queue — in the application row's
   anatomy: the monogram, the handle, the second line, the age and the row's
   own close. While the key is elsewhere the second line is the kept pick's
   blessed `Waiting for your key`, and the row's tap meets the key notice, as
   a kept pick's face does; once the key is back it reads `Ready for your
   approval` and the tap opens the approval pad. `shown` is `Invites`'
   `kept` chip. */
function KeptApprovalRow({ shown }) {
  return (
    <div style={{ display: shown, padding: "0 16px 8px" }}>
      <ContentRow
        variant="chronicle"
        chevron={false}
        name="noor"
        title="@noor"
        second="Waiting for your key"
        trailing="2d"
        action={<CloseApplication handle="@noor" node="close" />}
        onOpen={() => {}}
        node="application"
        nodeKey={APPLICATION_IDS.noor}
      />
    </div>
  );
}

/* The element names are the `invites` prefix's (design ⇄ impl seam 078):
   `Invites` and its two closing dialogs register them, and every other board
   this page stands on renders them stripped. An application is keyed by its
   own id — a kept approval's row is an application too, at
   the head — and a group by the id of the link its applications came through. A
   live link's card is `link`, keyed by the same id; the `revoke` chip draws
   the first one twice, and each copy keeps the link's own key (jakob
   2026-10-07, ruling 39: a chip copy of a keyed instance).

   TWO MORE STATES, ONE CHIP EACH (seam 248), both `Invites`' own:
   - `sections` — EITHER HALF CAN BE EMPTY, AND IT STILL STANDS. The page
     reads Applications, then Live links, always (the sidecar's law): a half
     with nothing in it keeps its label and says so in one quiet line,
     `No applications waiting.` or `No live links.`, the empty list's calm
     register at the list's own rung. Only both halves empty is
     `InvitesEmpty`, the teaching state. `shown` holds the display holes.
   - `letIn` — THE PEOPLE YOU LET IN (round 38, jakob's J3). `none` draws
     no section, the state until someone is let in; `people` the section
     with two people, newest first; `deleted` the second one's account
     deleted, read by the removal mark's grammar — the disc keeps its space
     and fills with nothing, `Deleted account` in the system's voice where
     the name stood (`ContentRow`'s `redacted`) — `redactedPerson`, keyed by
     the person's id. A person's row is `person`, keyed by the person's id
     (round 33), under `peopleLabel`.

   A REFUSED COPY IS SILENT (jakob 2026-12-08): no `Link
   copied`, no line and no `Retry`; the link stays whole on the card,
   readable by hand (`Invites.md`). */
/* `closedFailed` draws a closing that failed after Close (jakob 2026-12-03,
   question 25: a closing signs nothing, so its failure is the row's line on
   Invites, never a `DidntSign` row): `row` the single close's, @imke's row
   standing as it was and the line under it reading `That didn't go through.`
   with `Retry`, a removal's line after Close on this host; `group` the
   link's whole closing, the same line once under the group's label, the
   batch failing whole. Both lines are drawn copies and carry no name. */
function InvitesBody({ approving = false, kept = "none", revoke, shown, closedFailed }) {
  return (
    <>
      <PageHeader title="Invites" backHref="/profile" backLabel="Back to your profile" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", padding: "8px 0 0" }}>
        {/* THE STANDING ENTRY POINT IS A NOUN, the empty state's action a verb
            — the product's own split, kept: the bottom bar says `New post` and
            the empty feed says `write the first post`. The sheet this opens is
            titled `New invite` too, so the button and the surface it raises say
            one thing; `Create invite` is the word for the act, and it belongs
            on the button that performs it and on the empty state that has
            nothing else to offer.

            IT IS A FILLED BUTTON AND NOT A FLOATING ONE. This system has no
            FAB — the bottom bar's compose action is the app's one floating
            create, and this surface carries no bar — so the page's one
            committing action stands in the column, at its head, where a long
            queue can never bury it. */}
        <div style={{ padding: "0 16px" }}>
          <Button style={{ width: "100%" }} node="create">New invite</Button>
        </div>

        {/* ONLY PEOPLE LET IN (jakob 2026-11-11, round 40): with no
            application waiting and no link live but someone let in, the page
            is not its empty state — `New invite` and `People you let in`
            stand, and the two empty sections go, labels and all (the
            `sections` chip's `only-let-in`). */}
        <div style={{ display: shown ? shown.applicationsSection : "flex", flexDirection: "column" }}>
        <SectionLabel node="applicationsLabel">Applications</SectionLabel>
        {shown && (
          <div style={{ display: shown.applicationsEmpty }} data-node-chip="sections" data-node-key="no-applications">
            <p style={INVITES_EMPTY_LINE} data-node="applicationsEmpty">
              No applications waiting.
            </p>
          </div>
        )}
        {kept !== "none" && <KeptApprovalRow shown={kept} />}
        <div style={{ display: shown ? shown.applications : "flex", flexDirection: "column", gap: 8, padding: "0 16px" }}>
          <ApplicationGroup label="Many uses" count={4} node="group" nodeKey={SOL_INVITE_LINK_OPEN.split("/").at(-1)} />
          {closedFailed && closedFailed.group !== "none" && (
            <div style={{ display: closedFailed.group, padding: "0 var(--space-4)" }}>
              <SigningPending row message="That didn't go through." onRetry={() => {}} />
            </div>
          )}
          <ContentRow
            variant="chronicle"
            chevron={false}
            name="imke"
            title="@imke"
            second="Not fully registered yet"
            trailing="9d"
            action={<CloseApplication handle="@imke" node="close" />}
            onOpen={() => {}}
            node="application"
            nodeKey={APPLICATION_IDS.imke}
          />
          {closedFailed && closedFailed.row !== "none" && (
            <div style={{ display: closedFailed.row, padding: "0 var(--space-4)" }}>
              <SigningPending row message="That didn't go through." onRetry={() => {}} />
            </div>
          )}
          <ContentRow
            variant="chronicle"
            chevron={false}
            name="vora81"
            title="@vora81"
            second="Not fully registered yet"
            trailing="1d"
            action={<CloseApplication handle="@vora81" node="close" />}
            onOpen={() => {}}
            node="application"
            nodeKey={APPLICATION_IDS.vora81}
          />
          <ContentRow
            variant="chronicle"
            chevron={false}
            name="vora82"
            title="@vora82"
            second="Not fully registered yet"
            trailing="1d"
            action={<CloseApplication handle="@vora82" node="close" />}
            onOpen={() => {}}
            node="application"
            nodeKey={APPLICATION_IDS.vora82}
          />
          {/* THE QUEUE IS CAPPED (jakob 2026-11-11 and 2026-11-12, backlog
              180): the first three rows in the queue's standing grouped
              order, groups as they fall, then `Show all` under the third —
              People you let in's door, opening the rest in place, no "show
              fewer". A kept approval at the head stands above the cap and is
              not one of the three. `Invites`' `applications` chip: `capped`
              draws it shut, `opened` open. */}
          {shown && (
            <div style={{ display: shown.applicationsDoor }} data-node-chip="applications" data-node-key="capped">
              <InlineAction size="sm" selfStart node="applicationsDoor">
                Show all
              </InlineAction>
            </div>
          )}
          <div style={{ display: shown ? shown.applicationsRest : "flex", flexDirection: "column", gap: 8 }}>
          <ContentRow
            variant="chronicle"
            chevron={false}
            name="vora83"
            title="@vora83"
            second="Not fully registered yet"
            trailing="1d"
            action={<CloseApplication handle="@vora83" node="close" />}
            onOpen={() => {}}
            node="application"
            nodeKey={APPLICATION_IDS.vora83}
          />
          <div style={{ display: shown && shown.rafa ? shown.rafa : "flex", flexDirection: "column", gap: 8 }}>
          <ApplicationGroup label="Single use" count={1} node="group" nodeKey={SOL_INVITE_USED_ID} />
          <ContentRow
            variant="chronicle"
            chevron={false}
            name="rafa"
            title="@rafa"
            second="Ready for your approval"
            trailing="3d"
            action={
              approving ? (
                <StanceControl
                  node="stance"
                  targetLabel="@rafa"
                  helpLabel="How vouching works"
                  help={HOW_VOUCHING_WORKS_HELP}
                  vouchesIn
                  defaultOpen
                  defaultPick={{ pDirected: 0.1, pInterest: 0.1 }}
                  padNote={<ApprovePadNote handle="@rafa" node="note" />}
                />
              ) : (
                <CloseApplication handle="@rafa" node="close" />
              )
            }
            onOpen={() => {}}
            node="application"
            nodeKey={APPLICATION_IDS.rafa}
          />
          </div>
          </div>
        </div>
        </div>

        {/* THE PEOPLE YOU LET IN (jakob 2026-11-11, J3): under the waiting
            applications, every person the reader vouched in, newest first —
            the application's row without its control, so the chevron says it
            opens their profile. Absent, label and all, until someone is let in.
            `shown` is `Invites`' `letIn` chip. */}
        {shown && (
          <div style={{ display: shown.people, flexDirection: "column" }}>
            <SectionLabel node="peopleLabel">People you let in</SectionLabel>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "0 16px" }}>
              <ContentRow variant="chronicle" name={NADIA.displayName} title={NADIA.displayName} trailing="2d" onOpen={() => {}} node="person" nodeKey={NADIA.id} />
              <div style={{ display: shown.personNamed, flexDirection: "column" }}>
                <ContentRow variant="chronicle" name={WREN.displayName} title={WREN.displayName} trailing="5d" onOpen={() => {}} node="person" nodeKey={WREN.id} />
              </div>
              <div style={{ display: shown.personDeleted, flexDirection: "column" }} data-node-chip="letIn" data-node-key="deleted">
                <ContentRow variant="chronicle" redacted trailing="5d" onOpen={() => {}} node="redactedPerson" nodeKey={DELETED_LET_IN_ID} />
              </div>
              {/* NO LIST IS UNCAPPED IN ITS DEFAULT STATE (jakob 2026-11-11,
                  round 40): three rows, the newest, then `Show all` under the
                  third — the pickers' door (`PICKER_DOOR`), an inline action
                  under the rows — which opens the rest in place: the list
                  grows, nothing else leaves the page, and no "show fewer"
                  follows. The `letIn` chip's `more` draws it shut, `more-opened`
                  open. */}
              <div style={{ display: shown.personMore, flexDirection: "column" }} data-node-chip="letIn" data-node-key="more">
                <ContentRow variant="chronicle" name={JUNO.displayName} title={JUNO.displayName} trailing="9d" onOpen={() => {}} node="person" nodeKey={JUNO.id} />
              </div>
              <div style={{ display: shown.peopleDoor }} data-node-chip="letIn" data-node-key="more">
                <InlineAction size="sm" selfStart node="peopleDoor">
                  Show all
                </InlineAction>
              </div>
              <div style={{ display: shown.personRest, flexDirection: "column", gap: 8 }} data-node-chip="letIn" data-node-key="more-opened">
                <ContentRow variant="chronicle" name={KEL.displayName} title={KEL.displayName} trailing="12d" onOpen={() => {}} node="person" nodeKey={KEL.id} />
                <ContentRow variant="chronicle" name={TOBIAS.displayName} title={TOBIAS.displayName} trailing="16d" onOpen={() => {}} node="person" nodeKey={TOBIAS.id} />
              </div>
            </div>
          </div>
        )}

        <div style={{ display: shown ? shown.linksSection : "flex", flexDirection: "column" }}>
        <SectionLabel node="linksLabel">Live links</SectionLabel>
        {shown && (
          <div style={{ display: shown.linksEmpty }} data-node-chip="sections" data-node-key="no-links">
            <p style={INVITES_EMPTY_LINE} data-node="linksEmpty">
              No live links.
            </p>
          </div>
        )}
        <div style={{ display: shown ? shown.links : "flex", flexDirection: "column", gap: 8, padding: "0 16px" }}>
          {/* REVOKE WAITS (the check round's Q10, jakob 2026-10-06): a revoke is
              a consequential write, so the card holds while it is in flight and,
              past 200ms, its word reads `Revoking…`, inert and never dimmed. The
              `revoke` chip draws that moment on the first link; a failure
              keeps the card with the standard failure answer. The two
              readings are toggled by the board's chip values. */}
          <div style={{ display: revoke ? revoke.rest : "block" }} {...(revoke ? { "data-node-chip": "revoke", "data-node-key": "rest" } : null)}>
            <PayoutAddress
              label="Single use · not used yet"
              address={SOL_INVITE_LINK}
              onCopy={() => {}}
              copyLabel="Copy the link"
              onChange={() => {}}
              changeLabel="Revoke"
              caption="Expires in 7 days · 22.09.2026"
              node="link"
              nodeKey={SOL_INVITE_ID}
            />
          </div>
          {revoke && (
            <div style={{ display: revoke.busy }} data-node-chip="revoke" data-node-key="waiting">
              <PayoutAddress
                label="Single use · not used yet"
                address={SOL_INVITE_LINK}
                onCopy={() => {}}
                copyLabel="Copy the link"
                onChange={() => {}}
                changeLabel="Revoke"
                changeBusy
                changeBusyLabel="Revoking…"
                caption="Expires in 7 days · 22.09.2026"
                node="link"
                nodeKey={SOL_INVITE_ID}
              />
            </div>
          )}
          {/* A REVOKE THAT DID NOT GO THROUGH (backlog 385, jakob 2026-12-08):
              the card stays and the line stands last on it, `Retry` at its
              end, a row line's words and type (`SigningPending`'s `row`),
              drawn here so its two parts carry names. */}
          {revoke && revoke.failed && (
            <div style={{ display: revoke.failed }} data-node-chip="revoke" data-node-key="failed">
              <PayoutAddress
                label="Single use · not used yet"
                address={SOL_INVITE_LINK}
                onCopy={() => {}}
                copyLabel="Copy the link"
                onChange={() => {}}
                changeLabel="Revoke"
                caption="Expires in 7 days · 22.09.2026"
                node="link"
                nodeKey={SOL_INVITE_ID}
              >
                <p
                  role="alert"
                  style={{ margin: 0, fontSize: "var(--text-label-small)", lineHeight: "var(--text-label-small--line-height)", fontWeight: "var(--text-label-small--font-weight)", letterSpacing: "var(--text-label-small--letter-spacing)", whiteSpace: "nowrap" }}
                  data-node="revokeFault"
                >
                  <span style={{ color: "var(--text-failure)" }}>That didn&apos;t go through.</span>{" "}
                  <InlineAction size="sm" onClick={() => {}} node="retry">
                    Retry
                  </InlineAction>
                </p>
              </PayoutAddress>
            </div>
          )}
          <PayoutAddress
            label="Many uses"
            address={SOL_INVITE_LINK_OPEN}
            onCopy={() => {}}
            copyLabel="Copy the link"
            onChange={() => {}}
            changeLabel="Revoke"
            caption="Expires in 2 days · 17.09.2026"
            node="link"
            nodeKey={SOL_INVITE_LINK_OPEN.split("/").at(-1)}
          />
          {/* LIVE LINKS ARE CAPPED (jakob 2026-11-12, 4): newest made first,
              three, then `Show all` under the third — the queue's door, the
              rest opening in place. Two older sample links, by the drawn
              cards' form, stand on `Invites` alone (its `links` chip). */}
          {shown && (
            <>
              <PayoutAddress
                label="Single use · not used yet"
                address={`https://cogra.me/join/${SOL_INVITE_OLDER_ID}`}
                onCopy={() => {}}
                copyLabel="Copy the link"
                onChange={() => {}}
                changeLabel="Revoke"
                caption="Expires in 20 days · 05.10.2026"
                node="link"
                nodeKey={SOL_INVITE_OLDER_ID}
              />
              <div style={{ display: shown.linksDoor }} data-node-chip="links" data-node-key="capped">
                <InlineAction size="sm" selfStart node="linksDoor">
                  Show all
                </InlineAction>
              </div>
              <div style={{ display: shown.linksRest, flexDirection: "column", gap: 8 }}>
                <PayoutAddress
                  label="Many uses"
                  address={`https://cogra.me/join/${SOL_INVITE_OLDEST_ID}`}
                  onCopy={() => {}}
                  copyLabel="Copy the link"
                  onChange={() => {}}
                  changeLabel="Revoke"
                  caption="Expires in 16 days · 01.10.2026"
                  node="link"
                  nodeKey={SOL_INVITE_OLDEST_ID}
                />
              </div>
            </>
          )}
        </div>
        </div>

        <div style={{ flex: 1 }} />
      </div>
      {/* AN APPLICATION THAT ISN'T WAITING ANYMORE (jakob 2026-12-03,
          question 65; decision D): the approval pad closed onto this page
          because the server refused the approval, and every case without
          words of its own answers in one snackbar, the row gone from the
          queue. `Invites`' `afterPad` chip: `not-waiting` names the applicant
          (@rafa, approved or closed elsewhere or no longer approvable);
          `deleted-asker` has no handle left to name. The page has no bar, so
          the snackbar rests 16px off its foot (`SettingsUnhidden`'s). */}
      {shown && shown.notWaiting && (
        <>
          <div style={{ display: shown.notWaiting }} data-node-chip="afterPad" data-node-key="not-waiting">
            <Snackbar message="@rafa's application isn't waiting anymore." offset={16} node="snackbar" />
          </div>
          <div style={{ display: shown.deletedAsker }} data-node-chip="afterPad" data-node-key="deleted-asker">
            <Snackbar message="That application isn't waiting anymore." offset={16} node="snackbar" />
          </div>
        </>
      )}
    </>
  );
}

/* THE CREATE SHEET, shared the moment the expiry chooser opened over it — the
   same rule the comments thread keeps under its own second sheet: a body drawn
   on two boards is drawn once.

   TWO DECISIONS AND NO MORE. A link carries no stance any more (the prefill is
   gone from the mechanic), so what is left to choose is who may use it and how
   long it lives. Anything else on this sheet would be a third decision invented
   to fill it.

   THE SWITCH IS WORDED AS THE RESTRICTION, so ON is the narrow thing and the
   label alone says what ON does — which is why this row carries no status line
   under it. What OFF does is the group's FOOTNOTE: the consequence is the thing
   a reader needs once and never again, which is exactly what a footnote is for.

   SINGLE USE IS THE DEFAULT. A targeted invite is the ordinary one and the safe
   one — a leaked link stages at most one stranger (`invitations.md` §6) — so the
   default sits where a reader who changes nothing is least exposed. */
/* Named under `invites` (seam 248): the sheet `createSheet`, its two rows
   `singleUse` and `expiry` in the `options` group, and `create`. */
function NewInviteSheet() {
  return (
    <BottomSheet open ariaLabel="New invite" node="createSheet">
      <SheetTitle node="title">New invite</SheetTitle>
      <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "0 24px" }}>
        <SettingsGroup footnote="Either way each person still needs your approval, one at a time." node="options">
          <SettingsRow label="Only one person can use it" checked onOpen={() => {}} node="singleUse" />
          <SettingsRow label="Expires after" value="7 days" onOpen={() => {}} node="expiry" />
        </SettingsGroup>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button node="create">Create invite</Button>
        </div>
      </div>
    </BottomSheet>
  );
}

/* ── THE ONBOARDING INTRO (jakob's rulings, the batch-rulings round) ───────
   Five full-screen cards shown once, on the first authenticated feed entry,
   from applicant on. The frame is written here because five boards draw it and
   differ only in their illustration and their words.

   THE ILLUSTRATIONS ARE NOT GATED BY THE APP'S OWN ELEMENTS (jakob's ruling).
   They are drawn with whatever means teaches fastest — lines, dots, plates —
   and where a real component appears it IS the real component: the pad is
   `StancePad`, every face is `MonogramAvatar`. A post card, a comment and a
   chat bubble appear as LIKENESSES rather than as mounted masters, because a
   mounted `PostCard` would put seven live controls on a card whose only live
   controls are Skip and Next; the likenesses are built from the masters' own
   tokens, radii and anatomy so they cannot drift in look.

   THE FRAME IS SKIP · ILLUSTRATION · WORDS · DOTS · NEXT. Skip stands on every
   card, top-right, and leaves for the feed; the last card's button reads
   `Start reading` instead of `Next`. The dots are an indicator and not a
   control — a pager a reader can drive would make five boards into twenty-five
   edges and teach nothing the buttons do not.

   AT ANY WIDTH AND ANY TEXT SIZE (the K13 round; readme §4, *Type*). The
   stage scales to the column — drawn here at 342 wide, it takes the column's
   width and keeps its proportions, so a 320px phone gets the same drawing
   smaller — and the card scrolls when its words outgrow the screen, Skip and
   the button pinned at their edges while the stage and the words scroll
   between them. The frame's `overflow: hidden` is the board's convenience,
   never the spec.

   THE BUTTONS ARE THE MOVEMENT (jakob 2026-10-05, B5 and V1): the cards do
   not swipe in V1.0 — a post-MVP revisit sits in the backlog — and Android's
   Back walks the cards back, card 1 leaving the way Skip does. The seen flag
   sets on the first show (B6), so an interrupted intro never returns by
   itself; Settings' `Watch the intro again` re-opens it, and from there Skip
   and `Start reading` land back on Settings (V4).

   The frame's names are the `onboarding` prefix's (round 7): `skip`, `title`,
   `body`, `dots`, `next`, and `stage` for the illustration, whose labelled
   pieces its board names; every board this frame stands on that is not
   registered renders them stripped.

   THE INTRO SHIPS AS DRAWN, SO IT DRAWS ONLY jakob's OWN PICTURES AND NO
   PICTURE OF A PERSON (jakob 2026-11-30, question 27). The friend you follow
   is `CoGra Dev` · `@cogra_dev`, the official account, whose face is the
   purple flower (`intro-flower.jpg`); the post on card 1 is the lake, the
   layered post on card 4 the workbench, the earrings and the cup (the
   `intro-*.jpg` fixtures, re-encoded without metadata; `assets/photos/`
   records where they come from). Everyone else on the cards wears their
   monogram, and the reader's own face (`you`) is the reader's own picture,
   their monogram where they have none — the board draws the sample
   reader's. No other board takes these people or pictures. */
const INTRO_STEPS = 5;
const COGRA_DEV = { handle: "cogra_dev", displayName: "CoGra Dev", src: "intro-flower.jpg" };

function IntroDots({ step }) {
  return (
    <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 8, padding: "20px 0 16px" }} data-node="dots">
      <span style={SR_ONLY}>{`Step ${step} of ${INTRO_STEPS}`}</span>
      {Array.from({ length: INTRO_STEPS }, (_, index) => (
        <span
          key={index}
          aria-hidden="true"
          style={{
            width: 6,
            height: 6,
            borderRadius: "var(--radius-full)",
            background: index + 1 === step ? "var(--primary)" : "var(--border-field)",
          }}
        />
      ))}
    </div>
  );
}

function IntroFrame({ step, headline, lines, note = null, cta = "Next", children }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div style={{ flex: "none", display: "flex", justifyContent: "flex-end", padding: "8px 12px 0" }}>
        <Button variant="text" node="skip">
          Skip
        </Button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 24px" }}>
        {children}
      </div>
      <div style={{ flex: "none", padding: "0 24px 32px" }}>
        <h1
          style={{
            margin: 0,
            fontSize: "var(--text-headline-small)",
            letterSpacing: "var(--text-headline-small--letter-spacing)",
            lineHeight: "var(--text-headline-small--line-height)",
            fontWeight: "var(--text-headline-small--font-weight)",
          }}
          data-node="title"
        >
          {headline}
        </h1>
        {lines.map((line) => (
          <p
            key={line}
            style={{
              margin: "8px 0 0",
              overflowWrap: "anywhere",
              fontSize: "var(--text-body-medium)",
              fontWeight: "var(--text-body-medium--font-weight)",
              lineHeight: "var(--text-body-medium--line-height)",
              letterSpacing: "var(--text-body-medium--letter-spacing)",
              color: "var(--text-secondary)",
            }}
            data-node="body"
          >
            <NameInText text={line} />
          </p>
        ))}
        {note}
        <IntroDots step={step} />
        <Button style={{ width: "100%" }} node="next">
          {cta}
        </Button>
      </div>
    </div>
  );
}

/* The illustrations' own stage: a fixed box the pieces are placed in, with one
   SVG under them carrying every line. Absolute placement in ONE coordinate
   space is what keeps a drawing of lines-between-things from drifting apart at
   a different text size. */
function IntroStage({ width = 342, height = 300, children }) {
  return (
    <div style={{ position: "relative", width, height, flex: "none" }} data-node="stage">
      {children}
    </div>
  );
}

function IntroLines({ width = 342, height = 300, children }) {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      style={{ position: "absolute", inset: 0, overflow: "visible" }}
    >
      {children}
    </svg>
  );
}

/* A node's caption — the word under a face, `label-small` and quiet, so the
   drawing says who each dot is without a legend beside it. A handle in it is
   one unit (`NameInText`, the long-names rule): longer than the caption's own
   width, it is cut at its end with "…" inside that width (round 43, backlog
   183). */
function IntroCaption({ children, x, y, width = 88, node }) {
  return (
    <span
      data-node={node}
      style={{
        position: "absolute",
        left: x - width / 2,
        top: y,
        width,
        textAlign: "center",
        fontSize: "var(--text-label-small)",
        fontWeight: "var(--text-label-small--font-weight)",
        lineHeight: "var(--text-label-small--line-height)",
        letterSpacing: "var(--text-label-small--letter-spacing)",
        color: "var(--text-secondary)",
      }}
    >
      {typeof children === "string" ? <NameInText text={children} /> : children}
    </span>
  );
}

/* A face on the stage, centred on (x, y) — the real avatar, placed. */
function IntroFace({ x, y, size = 44, name, src, node }) {
  return (
    <span style={{ position: "absolute", left: x - size / 2, top: y - size / 2, display: "block" }}>
      <MonogramAvatar name={name} size={size} src={src} node={node} />
    </span>
  );
}

/* THE POST CARD AS A LIKENESS. `PostCard`'s own anatomy — the author line, the
   title, the picture on the card's own corner — at the card's radius and fill,
   with nothing pressable on it. */
function IntroPostCard({ title, timestamp = "2h", author = ADA, src = "post-photo.jpg", height = 92, tail = null }) {
  return (
    <div
      style={{
        borderRadius: "var(--radius-medium)",
        background: "var(--surface-card)",
        overflow: "hidden",
        border: "1px solid var(--border-hairline)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", padding: "10px var(--space-3)" }}>
        <MonogramAvatar name={author.displayName} src={author.src} />
        <span style={{ flex: 1, fontSize: "var(--text-label-large)", letterSpacing: "var(--text-label-large--letter-spacing)", lineHeight: "var(--text-label-large--line-height)", fontWeight: "var(--text-label-large--font-weight)" }}>
          @{author.handle}
        </span>
        <span style={{ fontSize: "var(--text-body-small)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", lineHeight: "var(--text-body-small--line-height)", color: "var(--text-secondary)" }}>{timestamp}</span>
      </div>
      <div style={{ padding: "0 var(--space-3) 10px", fontSize: "var(--text-body-medium)", letterSpacing: "var(--text-body-medium--letter-spacing)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)" }}>{title}</div>
      <img src={src} alt="" style={{ display: "block", width: "100%", height, objectFit: "cover" }} />
      {tail}
    </div>
  );
}

/* ── THE PICK STEP'S REGION (round 89; jakob 2026-12-04, 2026-12-21) ─────────
   The web's step, on the phone: one calm region under the tray, its add disc
   and one button, `Choose from your gallery`, which opens the platform's own
   photo picker; what is picked there lands in the tray. The picker never
   opens by itself, so a words post never starts by closing a sheet, and a
   person who leaves the picker with nothing lands back on this region. The
   web's drop line has no twin here: a phone has no drop, so the button stands
   alone. `ComposePickWeb` draws the browser's region with the same box and
   disc.

   ONE REGION IN THREE LOOKS, drawn once so the boards cannot disagree:
   - `live`: `ComposePick`, and `ComposePickedErrors` under its refusals,
     where the step still takes picks;
   - `held`: under a kept draft's card, the region with its button at the
     draft's blessed 0.55 (`ComposeDraftBody` lays the shield over it);
   - `spent`: a clip staged, the region dimmed at 0.45 with nothing to press,
     its button gone as the web's region loses its own (`ComposePickVideo`,
     `ComposePickVideoCover`).
   `foot` is the space under the region: on the pick boards `WizardFooter`
   follows it, and the draft's body ends on it. */
const PICK_REGION = {
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 12,
  border: "1px dashed var(--border-field)",
  borderRadius: "var(--radius-medium)",
  padding: 24,
};
const PICK_REGION_OPACITY = { live: undefined, held: 0.55, spent: 0.45 };

function PickRegionDisc() {
  return (
    <span style={{ display: "inline-flex", width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: "var(--radius-full)", background: "var(--surface-container-high)", color: "var(--text-secondary)" }}>
      <Icon name="add" />
    </span>
  );
}

function PickRegion({ look = "live", foot = 4 }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: `16px 24px ${foot}px` }}>
      <div style={{ ...PICK_REGION, opacity: PICK_REGION_OPACITY[look] }}>
        <PickRegionDisc />
        {look !== "spent" && <Button variant="outline">Choose from your gallery</Button>}
      </div>
    </div>
  );
}

/* THE TAG PICKER'S BODY, written once (round 31): `TagPicker` draws it with its chip's holes, and `TagPickerShowAll` beneath the sheet its door raises, at `seven` — the picker beneath is the picker, as the seal beneath the seals' sheets is the seal (`ComposeSealBody`). */
/* The staged sets the `state` chip draws, oldest first; the list shows the
   three newest, newest on top. `seven` is the seal's well-tagged post
   (`SEAL_TAGS_MANY`), so the sheet it opens is the seals' own; the cap's ten
   add the tree's other sample tags. */
const TAG_PICKER_SEVEN = SEAL_TAGS_MANY;
const TAG_PICKER_TEN = ["saltmarsh", "saltflats", "fieldnotes", "coastroad", "tidal", "estuary", "cartography", "lowtide", "photography", "tidetables"];
const tagPickerNewestThree = (tags) => tags.slice(-3).reverse();
const tagPickerStagedRows = (tags) => tagPickerNewestThree(tags).map((name) => <StagedReference key={name} kind="topic" name={name} onRemove={() => {}} node="tag" nodeKey={name} />);
const PICKER_DOOR = (
  <div style={{ display: "flex", padding: "0 12px" }}>
    <InlineAction size="sm" selfStart node="door">
      Show all
    </InlineAction>
  </div>
);

const TAG_PICKER_HOLES = Object.fromEntries(["capShown", "faultShown", "candidatesShown", "rowsOpacity", "twoShown", "sevenShown", "tenShown", "saltmapsShown"].map((k) => [k, `{{${k}}}`]));
const TAG_PICKER_AT_SEVEN = { capShown: "none", faultShown: "none", candidatesShown: "flex", rowsOpacity: "1", twoShown: "none", sevenShown: "flex", tenShown: "none", saltmapsShown: "none" };
function TagPickerBody({ v = TAG_PICKER_HOLES }) {
  return (
    <>
      <PageHeader backHref="#" backLabel="Back to the post" title="Add a tag" action={<HelpDot ariaLabel="Tagging" node="help" />} node="header" />
      <div style={{ flex: "none" }}>
        <SearchBar query="salt" placeholder="Name a tag" ariaLabel="Name a tag" node="nameField" />
        {/* The naming rule stands under the field at rest too (copy-voice; the
            gate is stated, not discovered — `TagPickerTyping`). */}
        <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: "0 24px 8px" }}>
          <p style={{ margin: 0, fontSize: "var(--text-body-small)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", lineHeight: "var(--text-body-small--line-height)", color: "var(--text-secondary)" }} data-node="rule">
            Letters, digits, dot, dash and underscore. Capitals become lowercase.
          </p>
        </div>
        {/* The cap line stands in the fixed head, under the rule, in sight
            however far the list is scrolled (jakob 2026-11-11). */}
        <div style={{ display: v.capShown }} data-node-chip="state" data-node-key="cap">
          <p style={PICKER_NOTE} data-node="cap">
            Up to 10 tags per post.
          </p>
        </div>
        <PickAnnouncement said="Added — in the staged list." node="announcement" />
      </div>
      {/* ONE SCROLLING LIST: the staged rows are its first rows, the results
          follow (jakob 2026-11-10), drawn at its top as the edits draw a
          scrolled column (`ReplyVideo`). */}
      <div style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "0 16px 8px" }} data-node="staged">
          <div style={{ display: v.twoShown, flexDirection: "column", gap: 8 }}>
            <StagedReference kind="topic" name="saltflats" onRemove={() => {}} node="tag" nodeKey="saltflats" />
            <StagedReference kind="topic" name="saltmarsh" onRemove={() => {}} node="tag" nodeKey="saltmarsh" />
          </div>
          <div style={{ display: v.sevenShown, flexDirection: "column", gap: 8 }} data-node-chip="state" data-node-key="seven">
            {tagPickerStagedRows(TAG_PICKER_SEVEN)}
            {PICKER_DOOR}
          </div>
          <div style={{ display: v.tenShown, flexDirection: "column", gap: 8 }} data-node-chip="state" data-node-key="cap">
            {tagPickerStagedRows(TAG_PICKER_TEN)}
            {PICKER_DOOR}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", opacity: v.rowsOpacity }}>
          <ReferenceRow kind="topic" name="salt" trailing={<Icon name="add" size={20} />} onOpen={() => {}} node="tag" nodeKey="salt" />
          <div style={{ display: v.candidatesShown, flexDirection: "column" }}>
            <div style={{ display: v.saltmapsShown, flexDirection: "column" }}>
              <ReferenceRow kind="topic" name="saltmaps" trailing={<Icon name="add" size={20} />} onOpen={() => {}} node="tag" nodeKey="saltmaps" />
            </div>
            <ReferenceRow kind="topic" name="saltcrust" trailing={<Icon name="add" size={20} />} onOpen={() => {}} node="tag" nodeKey="saltcrust" />
          </div>
        </div>
        <div style={{ display: v.faultShown, padding: "8px 24px" }} data-node-chip="state" data-node-key="fault">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "var(--space-3)" }} data-node="fault">
            <TransportError message="Can't reach the server — tags can't load right now." />
            <Button variant="outline" size="sm" selfStart node="retry">
              Retry
            </Button>
          </div>
        </div>
        <div style={{ flex: 1 }} />
        <p style={{ margin: 0, padding: "8px 24px 16px", fontSize: "var(--text-body-small)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", lineHeight: "var(--text-body-small--line-height)", color: "var(--text-secondary)" }} data-node="footnote">
          Any name works, used or not — nobody owns a tag. It is yours the moment you sign.
        </p>
      </div>
      <div style={{ flex: "none", padding: "0 24px 24px" }}>
        <Button style={{ width: "100%" }} node="done">Done</Button>
      </div>
    </>
  );
}

/* THE CITATION PICKER'S BODY, written once (round 31): `ReferencePicker` draws it with its chip's holes, `ReferencePickerShowAll` beneath the sheet its door raises, at `seven` (`TagPickerBody`'s reason). */
const REF_PICKER_KINDS = FEED_KINDS.filter((kind) => kind.value !== "tags");

/* The staged sets the `state` chip draws, oldest first; the list shows the
   three newest, newest on top, each keyed by its place from the top. The
   seven begin with the seals' three (`SEAL_CITATIONS`) and end with this
   board's own staged post; the cap's ten add three of the tree's sample
   people. */
const REF_PICKER_PAIR = { pDirected: 0.1, pInterest: 0.1 };
const refPickerStaged = (kind, name, sub, src, pair = REF_PICKER_PAIR) => ({ kind, name, sub, src, pair, onRemove: () => {}, onEdit: () => {} });
const REF_PICKER_SEVEN = [
  ...SEAL_CITATIONS,
  refPickerStaged("person", "Juno Baptiste", "Person"),
  refPickerStaged("person", "Kel Moreau", "Person"),
  refPickerStaged("post", "First try at a rubbing", "Post"),
  refPickerStaged("post", "Salt maps of the coast road", "Post", "post-photo.jpg"),
];
const REF_PICKER_TEN = [...REF_PICKER_SEVEN, refPickerStaged("person", "Ines Salas", "Person"), refPickerStaged("person", "Salome Ward", "Person"), refPickerStaged("person", "Nadia Rask", "Person")];
const refPickerStagedRows = (items) =>
  items
    .slice(-3)
    .reverse()
    .map((item, i) => <StagedReference key={item.name} kind={item.kind} name={item.name} sub={item.sub} src={item.src} onRemove={() => {}} node="stagedReference" nodeKey={String(i + 1)} />);
const REF_PICKER_TODAYS = <StagedReference kind="post" name="Salt maps of the coast road" sub="@sol · 3d" src="post-photo.jpg" onRemove={() => {}} node="stagedReference" nodeKey="1" />;

const REF_PICKER_HOLES = Object.fromEntries(["capShown", "faultRowShown", "faultShown", "filterRowShown", "filterShown", "pickingShown", "rowsOpacity", "rowsShown", "sevenShown", "tenShown"].map((k) => [k, `{{${k}}}`]));
const REF_PICKER_AT_SEVEN = { capShown: "none", faultRowShown: "none", faultShown: "none", filterRowShown: "none", filterShown: "none", pickingShown: "none", rowsOpacity: "1", rowsShown: "flex", sevenShown: "flex", tenShown: "none" };
function ReferencePickerBody({ v = REF_PICKER_HOLES }) {
  return (
    <>
      <PageHeader backHref="#" backLabel="Back to the post" title="Cite something" action={<HelpDot ariaLabel="Citing" node="help" />} node="header" />
      <div style={{ flex: "none" }}>
        <SearchBar query="salt" ariaLabel="Cite something" node="searchField" />
        <div style={{ display: "flex", alignItems: "center", padding: "0 16px 8px 16px" }}>
          <FilterTrigger reading="Everything" ariaLabel="What the search shows" node="filterTrigger" />
        </div>
        {/* The cap line stands in the fixed head, under the filter (jakob
            2026-11-11). */}
        <div style={{ display: v.capShown }} data-node-chip="state" data-node-key="cap">
          <p style={PICKER_NOTE} data-node="cap">
            Up to 10 citations per post.
          </p>
        </div>
        <PickAnnouncement said="Added — in the staged list." node="announcement" />
      </div>
      {/* ONE SCROLLING LIST, the staged rows first (`TagPicker`). */}
      <div style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "0 16px 8px" }} data-node="staged">
          <div style={{ display: v.pickingShown, flexDirection: "column" }} data-node-chip="state" data-node-key="picking">
            {REF_PICKER_TODAYS}
          </div>
          <div style={{ display: v.filterRowShown, flexDirection: "column" }} data-node-chip="state" data-node-key="filter">
            {REF_PICKER_TODAYS}
          </div>
          <div style={{ display: v.faultRowShown, flexDirection: "column" }} data-node-chip="state" data-node-key="fault">
            {REF_PICKER_TODAYS}
          </div>
          <div style={{ display: v.sevenShown, flexDirection: "column", gap: 8 }} data-node-chip="state" data-node-key="seven">
            {refPickerStagedRows(REF_PICKER_SEVEN)}
            {PICKER_DOOR}
          </div>
          <div style={{ display: v.tenShown, flexDirection: "column", gap: 8 }} data-node-chip="state" data-node-key="cap">
            {refPickerStagedRows(REF_PICKER_TEN)}
            {PICKER_DOOR}
          </div>
        </div>
        <div style={{ display: v.faultShown, padding: "8px 24px" }} data-node-chip="state" data-node-key="fault">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "var(--space-3)" }} data-node="fault">
            <TransportError message="Can't reach the server — results can't load right now." />
            <Button variant="outline" size="sm" selfStart node="retry">
              Retry
            </Button>
          </div>
        </div>
        <div style={{ display: v.rowsShown, flexDirection: "column", opacity: v.rowsOpacity }}>
          <ReferenceRow kind="person" name="Sal Torres" sub="@saltorres" trailing={<Icon name="add" size={20} />} onOpen={() => {}} node="result" nodeKey="1" />
        </div>
      </div>
      <div style={{ flex: "none", padding: "8px 24px 24px" }}>
        <Button style={{ width: "100%" }} node="done">Done</Button>
      </div>

      <div style={{ display: v.filterShown }} data-node-chip="state" data-node-key="filter">
        <BottomSheet open ariaLabel="What the search shows" foot={<FilterFoot node="foot" />} node="filterSheet">
          <SheetTitle node="title">What the search shows</SheetTitle>
          <FilterSection label="Kinds" node="kinds">
            {REF_PICKER_KINDS.map((kind) => (
              <Chip key={kind.value} label={kind.label} selected={false} node={`${kind.value}Chip`} />
            ))}
          </FilterSection>
        </BottomSheet>
      </div>
    </>
  );
}

/* THE POST'S CROP, whole — `ComposeCrop` at a 390 column, `ComposeCropShort`
   in a short, wide window (round 52). The law is `ComposeCrop`'s docblock.

   THE STAGE FITS THE WINDOW (round 52, jakob 2026-11-17, decision 3: "the
   stage is also capped by the window's height, so header, shape row, stage,
   slider, note, thumbnails and Next always fit without scrolling"). The stage
   stands as large as the column allows — its 390 × 488 at a 390 column — and
   never taller than the window leaves once every other block and gap has its
   place: the 48 header, the body's 8 top, the 32 shape row, the 48 zoom, the
   16 line, the 48 strip, the 40 Next, the body's 16 foot and the seven 12
   gaps, 328 in all. Capped, its width follows its height at 390 : 488, the
   frames and the picture scaling with it, and it stands centred in the
   column; the blocks around it keep their sizes. `stage` passes the drawn
   size; every frame is its figure at a 390 column times the stage's scale. */
const COMPOSE_CROP_SHAPE_SEL = (s) =>
  `${s}Checked: this.props.shape === "${s}" ? "true" : "false", ${s}Border: this.props.shape === "${s}" ? "1px solid transparent" : "1px solid var(--border-field)", ${s}Background: this.props.shape === "${s}" ? "var(--secondary-container)" : "transparent", ${s}Color: this.props.shape === "${s}" ? "var(--on-secondary-container)" : "var(--text-body)"`;
const composeCropShapeHoles = (s) => ({ checked: `{{${s}Checked}}`, border: `{{${s}Border}}`, background: `{{${s}Background}}`, color: `{{${s}Color}}` });
/* Each shape chip's selection, as `Chip`'s `selected` would draw it, and the
   frame each shape shows. */
const COMPOSE_CROP_VALS = `${COMPOSE_CROP_SHAPE_SEL("tall")}, ${COMPOSE_CROP_SHAPE_SEL("square")}, ${COMPOSE_CROP_SHAPE_SEL("wide")}, tallFrame: this.props.shape === "tall" ? "block" : "none", squareFrame: this.props.shape === "square" ? "block" : "none", wideFrame: this.props.shape === "wide" ? "block" : "none"`;

/* The frame per shape inside the stage at a 390 column: full width, centred. */
const COMPOSE_CROP_FRAMES = [
  { shape: "tall", height: 488 },
  { shape: "square", height: 390 },
  { shape: "wide", height: 204 },
];

const COMPOSE_CROP_THIRDS = "rgba(255,255,255,0.55)";

function ComposeCropFrame({ shape, height, stage }) {
  const k = stage.width / 390;
  return (
    <div
      aria-hidden="true"
      style={{
        display: `{{${shape}Frame}}`,
        position: "absolute",
        left: 0,
        top: (stage.height - height * k) / 2,
        width: stage.width,
        height: height * k,
        boxShadow: "0 0 0 400px rgba(0,0,0,0.45)",
      }}
    >
      {/* The rule of thirds, drawn on the frame rather than around it. */}
      <span style={{ position: "absolute", left: "33.33%", top: 0, bottom: 0, width: 1, background: COMPOSE_CROP_THIRDS }} />
      <span style={{ position: "absolute", left: "66.66%", top: 0, bottom: 0, width: 1, background: COMPOSE_CROP_THIRDS }} />
      <span style={{ position: "absolute", top: "33.33%", left: 0, right: 0, height: 1, background: COMPOSE_CROP_THIRDS }} />
      <span style={{ position: "absolute", top: "66.66%", left: 0, right: 0, height: 1, background: COMPOSE_CROP_THIRDS }} />
    </div>
  );
}

const COMPOSE_CROP_PICTURES = ["post-photo.jpg", "inviter.jpg"];

/* THE `opener` HOLES (round 53, jakob 2026-11-17, option C: on a post's edit
   the crop is the new post's crop). `ComposeCrop` passes `openerHoles`: its
   `opener` chip names the arrow and the X by who opened the crop, and sets
   the strip. The shape row, the stage, the zoom, the line and `Next` are the
   same at both values. At `edit` the strip holds every picture of the post,
   in the edit's order — the two it already carries, then the one just added
   from `+ Add pictures` — and the new one is selected, on the stage. The
   third thumb is HIDDEN at `post`, never left out, so its path stands in
   every state (round 49's rule). */
const COMPOSE_CROP_EDIT_PICTURES = ["post-photo.jpg", "inviter.jpg", "gallery-market.jpg"];
const COMPOSE_CROP_OPENER_VALS = `backLabel: this.props.opener === "edit" ? "Back to the edit" : "Back a step", leaveLabel: this.props.opener === "edit" ? "Leave — the edit is discarded" : "Leave — your draft is kept", stagePostShown: this.props.opener === "edit" ? "none" : "block", stageEditShown: this.props.opener === "edit" ? "block" : "none", thumb1Outline: this.props.opener === "edit" && this.props.held === "loaded" ? "none" : "2px solid var(--primary)", thumb1Opacity: this.props.opener === "edit" && this.props.held === "loaded" ? "0.65" : "1", thumb3Shown: this.props.opener === "edit" ? "inline-flex" : "none", thumb3Outline: (this.props.opener === "edit" && this.props.held !== "loaded") ? "none" : "2px solid var(--primary)", thumb3Opacity: (this.props.opener === "edit" && this.props.held !== "loaded") ? "0.65" : "1", stageShown: (this.props.opener === "edit" && this.props.held !== "loaded") ? "none" : "block", zoomShown: (this.props.opener === "edit" && this.props.held !== "loaded") ? "none" : "contents", zoomHeldShown: (this.props.opener === "edit" && this.props.held !== "loaded") ? "block" : "none", heldLoadingShown: (this.props.opener === "edit" && this.props.held !== "loaded") && this.props.held === "loading" ? "flex" : "none", heldFailedShown: (this.props.opener === "edit" && this.props.held !== "loaded") && this.props.held === "failed" ? "flex" : "none"`;

/* A PICTURE THE EDIT HOLDS, NOT HERE YET (jakob 2026-12-28, P), drawn once for
   `ComposeCrop` and `ReplyCrop` at a 390 column. The stage keeps its 390 × 488
   on the page's own ground, so nothing moves when the picture arrives. */
function cropHeldStage() {
  const stage = { width: 390, height: 488, margin: "0 -24px", padding: "0 24px", boxSizing: "border-box", flex: "none", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", gap: "var(--space-3)" };
  return (
    <>
      <div style={{ ...stage, display: "{{heldLoadingShown}}" }} data-node="loading">
        <LoadingState />
      </div>
      <div style={{ ...stage, display: "{{heldFailedShown}}" }} data-node="fault">
        <TransportError message="Can't reach the server — this picture can't load right now." />
        <Button variant="outline" size="sm" node="retry">
          Retry
        </Button>
      </div>
    </>
  );
}

/* The zoom beside it: the crop's own, and the one that takes nothing while the
   held picture is not here, resting at the published framing. */
function cropHeldZoom(scale) {
  return (
    <>
      <div style={{ display: "{{zoomShown}}" }}>
        <CropZoom scale={scale} node="zoom" />
      </div>
      <div style={{ display: "{{zoomHeldShown}}", flex: "none", opacity: "var(--state-disabled)", pointerEvents: "none" }}>
        <CropZoom />
      </div>
    </>
  );
}

/* The strip at the `opener` chip: the first thumb selected at `post`, the
   third (the picture just added) at `edit`, the second never. */
function ComposeCropOpenerStrip() {
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }} data-node="pictures">
      <span style={{ display: "inline-flex", flex: "none", borderRadius: "var(--radius-small)", outline: "{{thumb1Outline}}", outlineOffset: 1, opacity: "{{thumb1Opacity}}" }}>
        <MediaThumb src={COMPOSE_CROP_EDIT_PICTURES[0]} node="thumb" nodeKey="1" />
      </span>
      <span style={{ display: "inline-flex", flex: "none", opacity: 0.65 }}>
        <MediaThumb src={COMPOSE_CROP_EDIT_PICTURES[1]} node="thumb" nodeKey="2" />
      </span>
      <span style={{ display: "{{thumb3Shown}}", flex: "none", borderRadius: "var(--radius-small)", outline: "{{thumb3Outline}}", outlineOffset: 1, opacity: "{{thumb3Opacity}}" }}>
        <MediaThumb src={COMPOSE_CROP_EDIT_PICTURES[2]} node="thumb" nodeKey="3" />
      </span>
    </div>
  );
}

function ComposeCropBody({ stage = { width: 390, height: 488 }, pictures = COMPOSE_CROP_PICTURES, openerHoles = false }) {
  const capped = stage.width < 390;
  return (
    <>
      {openerHoles ? (
        <WizardHeader title="Crop" backLabel="{{backLabel}}" leaveLabel="{{leaveLabel}}" node="header" />
      ) : (
        <WizardHeader title="Crop" node="header" />
      )}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 12, padding: "8px 24px 16px", overflow: "hidden" }}>
        {/* THE SHAPE ROW IS DRAWN ONCE (round 49, seam 338): the `shape`
            setting re-selects its chips through `Chip`'s `selectedHoles`, so
            the row and its chips carry no key — one row, as the clients
            draw it. */}
        <div style={{ display: "flex", gap: 8 }}>
          <div style={{ display: "flex", gap: 8 }} data-node="shapes">
            <Chip label="Tall 4:5" selectedHoles={composeCropShapeHoles("tall")} onToggle={() => {}} node="tallChip" />
            <Chip label="Square 1:1" selectedHoles={composeCropShapeHoles("square")} onToggle={() => {}} node="squareChip" />
            <Chip label="Wide 1.91:1" selectedHoles={composeCropShapeHoles("wide")} onToggle={() => {}} node="wideChip" />
          </div>
        </div>

        {/* THE STAGE: one size under every shape. The picture covers it at the
            crop's zoom and stays put across a shape switch (its centre and its
            zoom kept); only the frame over it changes. Capped by the window,
            it stands centred in the column. */}
        <div
          tabIndex={0}
          role="group"
          aria-label={CROP_PAN_NAME}
          className="cg-focus"
          style={capped
            ? { position: "relative", width: stage.width, height: stage.height, alignSelf: "center", overflow: "hidden", flex: "none" }
            : { position: "relative", width: 390, height: 488, margin: "0 -24px", overflow: "hidden", flex: "none", ...(openerHoles && { display: "{{stageShown}}" }) }}
          data-node="viewport"
        >
          <img
            src="post-photo.jpg"
            alt=""
            style={{ width: "100%", height: "100%", objectFit: "cover", display: openerHoles ? "{{stagePostShown}}" : "block", transform: "scale(1.15)", transformOrigin: "40% 60%" }}
          />
          {/* At `edit` the stage holds the picture just added, at the same
              zoom, the selected thumb's picture as at `post`. */}
          {openerHoles && (
            <img
              src={COMPOSE_CROP_EDIT_PICTURES[2]}
              alt=""
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "{{stageEditShown}}", transform: "scale(1.15)", transformOrigin: "40% 60%" }}
            />
          )}
          {COMPOSE_CROP_FRAMES.map((frame) => (
            <ComposeCropFrame key={frame.shape} {...frame} stage={stage} />
          ))}
        </div>

        {openerHoles && cropHeldStage()}
        {openerHoles ? cropHeldZoom(1.15) : <CropZoom scale={1.15} node="zoom" />}

        <QuietNote node="howTo">One shape for the whole post.</QuietNote>

        {openerHoles ? <ComposeCropOpenerStrip /> : <div style={{ display: "flex", gap: 8, alignItems: "center" }} data-node="pictures">
          {pictures.map((src, index) =>
            index === 0 ? (
              <span key={src} style={{ display: "inline-flex", flex: "none", borderRadius: "var(--radius-small)", outline: "2px solid var(--primary)", outlineOffset: 1 }}>
                <MediaThumb src={src} node="thumb" nodeKey={String(index + 1)} />
              </span>
            ) : (
              <span key={src} style={{ display: "inline-flex", flex: "none", opacity: 0.65 }}>
                <MediaThumb src={src} node="thumb" nodeKey={String(index + 1)} />
              </span>
            )
          )}
        </div>}

        <div style={{ flex: 1 }} />

        <Button style={{ width: "100%" }} node="next">Next</Button>
      </div>
    </>
  );
}

/* THE LANDING (round 89, direction B "Your own steps", jakob 2026-12-21): the
   web's root for a signed-out visitor, drawn by `Landing` (a phone, 390) and
   `LandingWide` (a browser window, 1440), one surface under one prefix. The
   drawing is the walk (`WalkDrawing`), the words are carried over (copy-voice,
   *The landing*), and the install block is the one new thing: nobody misses
   the app's download nor the way to put the web app on a phone (B1).

   THE DEVICE ONLY REORDERS AND HIDES (N2, N3, L10). `device` is the phone
   board's chip: `iphone` stands the iPhone's steps first and the download as
   one quiet line under them; `android` stands the download first, a pill on
   the ground colour (N4), then the Chrome line, and no iPhone steps; `any`
   draws every way, the download first, the iPhone steps after it (they fall
   just below the first screen on a phone, accepted, L7). Every element is
   drawn in every value, so no path moves; the wide window is the same in
   every case and shows both ways side by side under `Open cogra.me on your
   phone.`, with the QR code's place beside that line (L3: the board marks the
   place and the size; the web build draws the real code).

   The landing's one filled control is `Sign in` (N4), on the loud surface as
   the draft drew it beside the walk's pick: two oranges on one screen,
   accepted (L17). Every number below is the draft's, its viewport units read
   at 390 × 844 and 1440 × 900. */
const LANDING_STEP_ROW = {
  position: "relative",
  padding: "0 0 8px 26px",
  fontSize: "var(--text-body-medium)",
  lineHeight: "var(--text-body-medium--line-height)",
  letterSpacing: "var(--text-body-medium--letter-spacing)",
  fontWeight: "var(--text-body-medium--font-weight)",
  color: "var(--on-surface)",
};
const LANDING_KEY = { fontWeight: 600, color: "var(--on-surface)" };
const LANDING_SMALL = {
  margin: 0,
  fontSize: "var(--text-body-medium)",
  lineHeight: "var(--text-body-medium--line-height)",
  letterSpacing: "var(--text-body-medium--letter-spacing)",
  fontWeight: "var(--text-body-medium--font-weight)",
  color: "var(--text-secondary)",
};
const LANDING_OS_NAME = {
  margin: 0,
  fontSize: "var(--text-label-medium)",
  lineHeight: "var(--text-label-medium--line-height)",
  letterSpacing: "var(--text-label-medium--letter-spacing)",
  fontWeight: 500,
  color: "var(--text-secondary)",
};

/* The ⋯ and ⋮ a step names are drawn icons, never typed glyphs (copy-voice,
   *Emoji*): `more_vert` as it stands, or turned level for Safari's button,
   spoken `More` inside the sentence. */
function LandingMenuIcon({ level }) {
  return (
    <span role="img" aria-label="More" style={{ display: "inline-flex", verticalAlign: "-0.22em", color: "var(--on-surface)", transform: level ? "rotate(90deg)" : undefined }}>
      <Icon name="more_vert" size={16} />
    </span>
  );
}

/* One stop of the steps' trail: the orange dot and, under all but the last,
   the dotted `primary` walk to the next — the drawing's motif, so the block
   reads as part of the page. */
function LandingStep({ last, children }) {
  return (
    <li style={{ ...LANDING_STEP_ROW, paddingBottom: last ? 0 : 8 }}>
      <span aria-hidden="true" style={{ position: "absolute", left: 3, top: 5, width: 10, height: 10, borderRadius: "var(--radius-full)", background: "var(--primary-container)" }} />
      {!last && (
        <svg aria-hidden="true" width="8" style={{ position: "absolute", left: 4, top: 20, height: "calc(100% - 20px)", overflow: "visible" }}>
          <line x1="4" y1="0" x2="4" y2="100%" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="0 6" />
        </svg>
      )}
      {children}
    </li>
  );
}

/* The four intro cards after the first, along a trail: card 2, card 3 with
   its body as jakob ruled it (J1, 2026-12-04), card 4, and card 5's title
   over About's sentence (the draft's pairing, L8). */
const LANDING_INTRO = [
  ["Your opinions have a shape", "Give one with the pad: how much you are for it, and how much of it you want reaching you."],
  ["Everything here is public", "Your profile, posts, comments, opinions\u00a0— and chats. Anything on CoGra can be read, and cited, by anyone, with or without an account."],
  ["Nothing is lost", "Posts and comments keep every layer they were built from. Pictures added, words changed\u00a0— the whole history stays readable."],
  ["Someone brings you in", "Somebody already here vouches for you, and until they have, you are an applicant: you can read everything, and you can post and give opinions once you're in."],
];

/* The phone's view onto the walk: the strip is the draft's 24svh (203 at
   844), and the window onto the field is opened until every lit dot stands
   inside it, the olive third step included (L9). The wide window's column
   is the draft's own view. */
const LANDING_WALK_PHONE = { view: { x: -172, y: 130, w: 1364, h: 710 }, width: "100%", height: 203, dotScale: 2.04 };
const LANDING_WALK_WIDE = { view: { x: 20, y: -145, w: 960, h: 1350 }, width: 640, height: 900, dotScale: 1 };

function LandingPage({ wide = false }) {
  const gutter = wide ? 94 : 24;
  /* The phone's `device` chip, as holes; the wide window is one case. */
  const hole = (name, wideValue) => (wide ? wideValue : `{{${name}}}`);
  const title = (
    <h1
      style={{
        margin: 0,
        maxWidth: wide ? "10.5em" : "11em",
        fontSize: wide ? "var(--text-display-large)" : "var(--text-headline-large)",
        lineHeight: wide ? "var(--text-display-large--line-height)" : "var(--text-headline-large--line-height)",
        letterSpacing: wide ? "var(--text-display-large--letter-spacing)" : "var(--text-headline-large--letter-spacing)",
        fontWeight: wide ? "var(--text-display-large--font-weight)" : "var(--text-headline-large--font-weight)",
        color: "var(--on-surface)",
        textWrap: "balance",
      }}
      data-node="title"
    >
      Your feed follows your own steps
    </h1>
  );
  const ios = (
    <div style={{ display: hole("iosShown", "flex"), flexDirection: "column", gap: 8, order: hole("iosOrder", "0"), gridColumn: wide ? 1 : undefined, gridRow: wide ? 2 : undefined }} data-node="ios">
      <p style={{ ...LANDING_OS_NAME, display: hole("labelShown", "block") }} data-node="label">iPhone</p>
      <ol style={{ listStyle: "none", margin: 0, padding: 0 }} data-node="steps">
        <LandingStep>
          In Safari, tap <LandingMenuIcon level />, then <span style={LANDING_KEY}>Share</span>.
        </LandingStep>
        <LandingStep>
          Scroll down and tap <span style={LANDING_KEY}>Add to Home Screen</span>.
        </LandingStep>
        <LandingStep last>
          Turn on <span style={LANDING_KEY}>Open as Web App</span>, then tap <span style={LANDING_KEY}>Add</span>.
        </LandingStep>
      </ol>
    </div>
  );
  const android = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, order: hole("androidOrder", "0"), gridColumn: wide ? 2 : undefined, gridRow: wide ? 2 : undefined, minWidth: 0 }} data-node="android">
      <p style={{ ...LANDING_OS_NAME, display: hole("labelShown", "block") }} data-node="label">Android</p>
      <Button
        variant="text"
        style={{ alignSelf: "flex-start", justifyContent: "flex-start", textAlign: "left", maxWidth: "100%", minHeight: hole("apkHeight", "48px"), background: hole("apkGround", "var(--surface)"), padding: hole("apkPadding", "10px 16px"), gap: 8 }}
        node="apk"
      >
        On Android? Download the app (APK)
        <Icon name="arrow_outward" size={18} />
      </Button>
      <p style={{ ...LANDING_SMALL, display: hole("chromeShown", "block") }} data-node="chrome">
        Or in Chrome: tap <LandingMenuIcon />, then <span style={LANDING_KEY}>Install and create shortcut</span>, then <span style={LANDING_KEY}>Install</span>.
      </p>
    </div>
  );
  const install = (
    <section
      style={
        wide
          ? { marginTop: 32, maxWidth: 672, boxSizing: "border-box", padding: 24, borderRadius: "var(--radius-large)", background: "var(--landing-ground)", display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.15fr)", columnGap: 32, rowGap: 16, alignItems: "start" }
          : { marginTop: 24, padding: 16, borderRadius: "var(--radius-large)", background: "var(--landing-ground)", display: "flex", flexDirection: "column", gap: 12 }
      }
      data-node="install"
    >
      {wide ? (
        <div style={{ gridColumn: "1 / -1", gridRow: 1, display: "flex", alignItems: "flex-start", gap: 24 }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
            <h2 style={{ margin: 0, fontSize: "var(--text-title-medium)", lineHeight: "var(--text-title-medium--line-height)", letterSpacing: "var(--text-title-medium--letter-spacing)", fontWeight: 500, color: "var(--on-surface)" }} data-node="title">
              Add CoGra to your home screen
            </h2>
            <p style={{ ...LANDING_SMALL, fontSize: "var(--text-body-large)", lineHeight: "var(--text-body-large--line-height)", letterSpacing: "var(--text-body-large--letter-spacing)" }} data-node="open">
              Open cogra.me on your phone.
            </p>
          </div>
          {/* The QR code's place and size (L3), in the tree's placeholder idiom
              for a picture still to come — `CoverRow`'s dashed square with the
              picture glyph — never a pattern that looks scannable. The web
              build draws the real code of https://cogra.me here. */}
          <div aria-hidden="true" style={{ width: 120, height: 120, flex: "none", boxSizing: "border-box", borderRadius: "var(--radius-small)", border: "1px dashed var(--border-field)", background: "var(--surface)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-secondary)" }} data-node="qr">
            <Icon name="image" size={24} />
          </div>
        </div>
      ) : (
        <h2 style={{ margin: 0, order: 0, fontSize: "var(--text-title-medium)", lineHeight: "var(--text-title-medium--line-height)", letterSpacing: "var(--text-title-medium--letter-spacing)", fontWeight: 500, color: "var(--on-surface)" }} data-node="title">
          Add CoGra to your home screen
        </h2>
      )}
      {ios}
      {android}
    </section>
  );
  const lead = (
    <div style={wide ? { gridColumn: 1, gridRow: 2, alignSelf: "center", padding: `48px 32px 126px ${gutter}px` } : { padding: "8px 24px 40px" }}>
      {title}
      <p
        style={{
          margin: `${wide ? 24 : 8}px 0 0`,
          maxWidth: 480,
          fontSize: "var(--text-body-large)",
          lineHeight: "var(--text-body-large--line-height)",
          letterSpacing: "var(--text-body-large--letter-spacing)",
          fontWeight: "var(--text-body-large--font-weight)",
          color: "var(--text-secondary)",
          textWrap: "pretty",
        }}
        data-node="lead"
      >
        CoGra is a place to read and write in public, where what reaches you is decided by the people and the things you have pointed at&nbsp;— never by a system guessing what will keep you here.
      </p>
      <div style={{ marginTop: wide ? 40 : 24, display: "flex", flexWrap: "wrap", gap: 12 }}>
        <Button style={{ background: "var(--surface-loud)", color: "var(--on-surface-loud)" }} node="signInDoor">
          Sign in
        </Button>
        <Button variant="outline" node="invite">
          Enter your invite
        </Button>
      </div>
      <div style={{ marginTop: 8 }}>
        <Button variant="text" style={{ padding: "9px 12px", marginLeft: -12 }} node="browse">
          Just looking? Browse the feed →
        </Button>
      </div>
      {install}
    </div>
  );
  return (
    <div className="cg-landing" style={{ display: "flex", flexDirection: "column", flex: "none" }}>
      <style
        dangerouslySetInnerHTML={{
          __html: `.cg-landing { --landing-ground: var(--surface-container); } [data-theme="dark"] .cg-landing { --landing-ground: var(--surface-container-high); }`,
        }}
      />
      <header style={wide ? { display: "grid", gridTemplateColumns: "800px 640px", gridTemplateRows: "auto 1fr", minHeight: 900 } : { display: "flex", flexDirection: "column" }}>
        <div style={wide ? { gridColumn: 1, gridRow: 1, padding: `32px 0 0 ${gutter}px` } : { padding: "24px 24px 0" }}>
          <Wordmark size={32} label="cogra" node="wordmark" />
        </div>
        <WalkDrawing steps={WALK_LANDING} {...(wide ? LANDING_WALK_WIDE : LANDING_WALK_PHONE)} style={wide ? { gridColumn: 2, gridRow: "1 / span 2", alignSelf: "start" } : undefined} node="walk" />
        {lead}
      </header>
      <main style={{ padding: wide ? `48px ${gutter}px 96px` : "48px 24px" }} data-node="intro">
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gridTemplateColumns: wide ? "repeat(4, minmax(0, 1fr))" : undefined, columnGap: wide ? 48 : undefined }}>
          {LANDING_INTRO.map(([heading, body], i) => {
            const last = i === LANDING_INTRO.length - 1;
            return (
              <li key={heading} style={{ position: "relative", padding: wide ? "40px 0 0" : `0 0 ${last ? 0 : 40}px 40px` }}>
                {wide ? (
                  <svg aria-hidden="true" height="24" style={{ position: "absolute", left: 0, top: 0, width: last ? 24 : "calc(100% + 48px)", overflow: "visible" }}>
                    <circle cx="12" cy="12" r="7" fill="var(--primary-container)" />
                    {!last && <line x1="36" y1="12" x2="100%" y2="12" stroke="var(--primary)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray="0 10" />}
                  </svg>
                ) : (
                  <svg aria-hidden="true" width="24" style={{ position: "absolute", left: 0, top: 0, height: "100%", overflow: "visible" }}>
                    <circle cx="12" cy="14" r="7" fill="var(--primary-container)" />
                    {!last && <line x1="12" y1="38" x2="12" y2="100%" stroke="var(--primary)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray="0 10" />}
                  </svg>
                )}
                <h2 style={{ margin: 0, fontSize: "var(--text-title-large)", lineHeight: "var(--text-title-large--line-height)", letterSpacing: "var(--text-title-large--letter-spacing)", fontWeight: "var(--text-title-large--font-weight)", color: "var(--on-surface)" }}>{heading}</h2>
                <p style={{ margin: "8px 0 0", maxWidth: 544, fontSize: "var(--text-body-large)", lineHeight: "var(--text-body-large--line-height)", letterSpacing: "var(--text-body-large--letter-spacing)", fontWeight: "var(--text-body-large--font-weight)", color: "var(--text-secondary)", textWrap: "pretty" }}>{body}</p>
              </li>
            );
          })}
        </ol>
      </main>
      <footer
        style={{
          margin: `0 ${gutter}px`,
          borderTop: "1px solid var(--border-hairline)",
          padding: "24px 0 40px",
          display: "flex",
          flexDirection: wide ? "row" : "column",
          alignItems: wide ? "center" : "flex-start",
          gap: wide ? 32 : 8,
        }}
        data-node="foot"
      >
        <p style={{ ...LANDING_SMALL, padding: "12px 0", marginRight: wide ? "auto" : undefined }} data-node="inviteOnly">
          CoGra is invite-only.
        </p>
        <Button variant="text" style={{ padding: "9px 12px", marginLeft: wide ? 0 : -12 }} node="about">
          About CoGra
        </Button>
        <LegalDoors place="landing" />
      </footer>
    </div>
  );
}
