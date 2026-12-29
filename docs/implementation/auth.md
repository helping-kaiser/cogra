# Authentication · `spec:implementation:auth`

Server-side credential management for CoGra. **Auth gates the
service, never the graph.** Reading needs nothing — the shared
graph is public, and a frontend can serve any actor's view of it
to any reader. A session lets a person *use CoGra*: stage an
application, prepare and relay their signed records, manage their
account. Whether a record can **land** is decided by L1's write
rule, not by any session fact — registration ≠ write standing, and
a logged-in member below the wall or out of capacity is a normal,
visible account state
([architecture.md "Write eligibility"](architecture.md#write-eligibility-and-account-states)).

This doc specifies what auth does. Concrete library choices and
endpoint shapes belong with the implementation.

---

## Scope

In scope:

- Account lifecycle (registration via invite links, the account
  states, the device key ceremony, approval, landing, deletion
  handoff).
- Credentials (password storage, reset, and change; email change).
- Session tokens (JWT access + Postgres-backed refresh).
- Session listing and revocation.
- Rate limiting on auth endpoints.
- Key-recovery backup — storing client-encrypted signing-key
  blobs the server cannot decrypt (see "Key recovery").
- Device locks — the server-held secret a "don't remember me"
  device's signed-out custody is locked under (see "Device lock").
- The custody stores for the documented exceptions: the backend's
  co-signing halves for Collective members
  ([collectives.md §2](../instances/collectives.md#2-custody)) and
  the system actors' keys, which are backend-custodied by design
  ([substrate.md §8](../primitive/substrate.md#8-system-actors)).

Out of scope:

- **Federated identity.** Reconciling identities across instances
  is [open-questions.md Q15](../open-questions.md).
- **OIDC provider role.** CoGra is not an identity provider for
  third-party apps. The token model below is the OAuth2
  resource-server shape, which leaves room to add OIDC client
  support (e.g. "log in with Google") later but does not commit
  to issuing identity tokens for other apps.
- **Miner delegation.** Delegating feed ranking to a miner
  involves no server-side credential: the viewer pushes inputs
  per request and revokes by ceasing to call
  ([miner-api.md](miner-api.md)). Nothing for auth to manage.
- **End-to-end content encryption.** Chat E2EE keys are managed
  client-side per [chats.md](../instances/chats.md); the server
  never holds them.
- **MFA.** Not in v1. See "MFA" below.

---

## Server-stored credentials vs. user-owned keys

The server stores **password hashes** — credentials it can
verify but not reverse — for accounts that opt into key
backup, **client-encrypted key blobs** it cannot decrypt (see
"Key recovery"), and for "don't remember me" accounts, the
**device-lock secrets** each device locks its signed-out custody
under, which open nothing without that device's ciphertext (see
"Device lock"). None puts a user-owned secret in CoGra's hands:
the signing key itself is client-held
([substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission))
and never enters custody.

---

## Key recovery

What recovery recovers splits in two, and the split is the
posture:

- **Email recovery restores the login** — the server-side
  account and its sessions. It never restores the actor: the
  signing key, and with it the actor's L1 standing and funded
  address, is client-held and CoGra cannot reissue it.
- **The recovery code restores the actor.** At key creation the
  app generates a high-entropy recovery code alongside the
  signing key, encrypts the key with the code on the device,
  and uploads only the ciphertext. Recovery on a new device is
  login plus code: fetch the blob, decrypt locally. The same
  flow is how an actor reaches a second device — key mobility
  and loss recovery are one mechanism.

Rules the posture hangs on:

- **Generated codes only, never a user-chosen passphrase.** A
  memorable passphrase over a stored blob is offline-crackable
  the day the ciphertext leaks; a generated ~128-bit code is
  not. Systems that accept passphrases can do so only because
  guess-limiting secure hardware fronts the store —
  infrastructure this posture deliberately avoids depending on.
- **The backup is opt-in, and declining has a stated price.**
  Device loss is then actor loss — the login survives, the
  actor is a husk. The choice and its consequence are surfaced
  when the key is created. Declining is not final: backup can
  be enabled, or the code replaced, from settings at any time —
  a new code re-encrypts and re-uploads, and recovery serves
  the newest blob. Where custody wipes the raw seed after
  upload (web — [web.md "Key custody"](web.md#key-custody--webcrypto)),
  replacing re-proves the current code first.
- **There is no change of key.** An account has one signing key,
  and the recovery code restores that same key. A stolen key, or a
  lost one without a code, means a new account: the burned amount,
  standing and history stay with the old address, and a copied key
  keeps signing for it. A person's identity outliving their key is a
  requirement for the swap
  ([l1-swap.md §3.1](l1-swap.md#31-identity-and-who-may-sign-for-an-actor)).
  A freeze is decided for soon after the launch and not built yet:
  the key signs "stop accepting me", and from then on CoGra's host
  refuses every act under it, also signed acts that have not landed;
  nothing is reassigned.
- **Theft needs both factors.** The code alone is useless
  without the blob behind the user's login; the blob is useless
  without the code. Users can therefore keep redundant copies
  of the code — redundancy against loss is safe in a way copies
  of a raw key never are.
- **A displayed code is dismissed by the code itself.** Every
  display — the ceremony, enabling late, replacing — is the one
  time the code exists on screen, so "I've written it down"
  unlocks only on the code typed or pasted back, read under the
  same normalization every code input uses ("Blob format"
  below). A copy button sits alongside it; the copy fills the
  clipboard, the paste is the answer. Android flags that clip
  `EXTRA_IS_SENSITIVE`, so the system's copy confirmation masks
  the code instead of rendering it. The browser has no such
  reach ([web.md "Key custody"](web.md#key-custody--webcrypto)).
  What this proves is that the code
  left the screen intact, not that it is stored anywhere durable
  — a clipboard is not a backup. It is checked client-side and
  no code is ever persisted, so the confirmation is a UX gate,
  not a security boundary.
- **Uploading is authorized by the actor key, not by the
  session.** A live session alone could otherwise overwrite the
  stored blob — learning nothing, but destroying the account's
  only recovery path, silently and unrecoverably. So the upload
  carries a proof: `createKeyBackupChallenge` issues a 32-byte
  challenge, live five minutes, one per account, spent on use;
  the client signs `sha256Tagged("cogra:key-backup-upload:v1",
  [challenge, blob])` with the actor key and the server verifies
  against the attached public key. Binding the blob stops a
  captured signature authorizing other ciphertext; binding the
  server's challenge stops the pair being replayed. Every client
  can satisfy it — the phone holds the seed, and the browser
  keeps a usable non-extractable pair even after the wipe. An
  attacker on a fresh device has neither. The challenge is not
  an L1 act, so it carries the `cogra:key-backup:*` prefix, not
  a `cogra-l1:` act tag.
- **Replacement mails a notice.** Overwriting an existing blob
  mails the account address; enabling backup for the first time
  does not, since nothing is destroyed. The notice protects the
  account, not the actor: once someone holds an unlocked device
  the key is theirs regardless, but the owner still learns of it
  in time to revoke sessions and change the password.
- **Revealing or replacing key material re-authenticates on the
  device — never with the account password.** The password
  authenticates the account; it never authorizes the actor, and it
  is the factor that leaks. Android asks `BiometricPrompt` with
  `DEVICE_CREDENTIAL` as the fallback, the platform's documented
  gate for revealing a stored secret; a phone with neither a
  biometric nor a screen lock is warned and may continue, since
  locking the holder out of their own key is the worse failure.
  Web needs no equivalent where a blob exists: custody wiped the
  seed, so the current recovery code is already the gate. While
  web still retains the seed, nothing gates it — the seed sits in
  that browser's own store, where a prompt would prove nothing.
- **The blob is a container.** Further client-held secrets — a
  Collective creator's key, a member's co-signing half
  ([collectives.md §2](../instances/collectives.md#2-custody)) —
  ride the same code. A passkey-wrapped second unlock (WebAuthn
  PRF) is a foreseen extension, not a posture change.

### Blob format (v1)

One format across every client — a blob sealed on the phone must
open in the browser. The primitives are the ones every client
platform ships natively (WebCrypto, Android Keystore/Tink):

- **Recovery code.** 16 CSPRNG bytes, shown as 26 Crockford
  base32 characters in dash-separated groups of 5-5-5-5-6.
  Input is normalized before decoding: uppercase, `I`/`L` → `1`,
  `O` → `0`, separators stripped. No check digit — AES-GCM's
  tag is what detects a mistyped code, at unlock. The last
  character carries the two pad bits of the 130th bit, so most
  typos there are refused at parse time instead; both reach the
  reader as the same message, that the code does not open the
  backup. Only a wrong *length* is reported as a shape problem,
  since that is the only one they can act on.
- **Key derivation.** HKDF-SHA-256 over the 16 code bytes with
  the blob's random 16-byte salt and info `cogra:key-backup:v1`
  yields the 32-byte content key. The code is full-entropy, so
  a memory-hard KDF would add cost without strength.
- **Sealing.** AES-256-GCM under a random 12-byte nonce. The
  blob is `version 0x01 ‖ salt ‖ nonce ‖ ciphertext`; the 29
  header bytes ride as the associated data, so no part of the
  blob is malleable.
- **Contents.** The plaintext is the deterministic-CBOR array
  `[seed bytes, container version 1]` — today the actor key's
  32-byte Ed25519 seed. Further client-held secrets extend the
  array — "the blob is a container", concretely: the rail key's
  seed joins at the wallet's set-up moment
  ([ledger.md "Keys"](ledger.md#keys)), the Collective splits
  when Collectives ship.
- **Wire form.** The blob crosses the API base64-encoded — into
  `uploadKeyBackup`, out of `User.keyBackup`.
- **Size bound.** Uploads over 4 KiB refuse as `BAD_INPUT`. The
  v1 container is tens of bytes; 4 KiB leaves room for the
  container to grow while denying a hostile client unbounded
  storage. The server keeps one blob per account — replacement
  overwrites, since recovery serves only the newest blob.

Golden vectors for every step live in
`client-crypto-vectors.json` at the repo root, exported from the
reference implementation in `common` (`make vectors`); each
client's crypto tests consume them.

### Key export

Your crypto, your keys: the holder must be able to act as their
address on L1 even if CoGra disappears. So settings reveals
what the device holds, on demand, behind the gate above.

- **Every secret in the container, each in its own portable
  form.** Today the actor key alone, shown two ways: PEM (RFC
  8410 PKCS#8 — what `openssl pkey` reads) and raw hex labelled
  with its algorithm. A second secret in the container grows a
  second labelled block; the CBOR container itself is never
  dumped, since nothing outside our own clients reads it. Both
  clients pin their encoding to RFC 8410 §10.3's vector.
- **The 32-byte Ed25519 seed *is* the private key** (RFC 8032):
  the two forms are two encodings of the same bytes, not two
  secrets.
- **Purely client-side.** No API call, no schema surface — the
  seed never crosses the wire. Android's export window is
  `FLAG_SECURE`, keeping the key out of screenshots and the
  recents thumbnail; web re-opens the blob and re-persists
  nothing.
- **The holder who lost their code is who export is for.** Any
  gate that locks them out is the wrong gate — which is why the
  device credential, not the recovery code, guards it wherever
  the device can still produce the key itself.

---

## Account lifecycle

Every member arrives through the staged-applicant flow of
[invitations.md §4](../primitive/invitations.md#4-invite-links-staged-applicants-explicit-approval):
a link stages, the inviter's approval is the priced act, the
joiner's own signature grounds the actor. The genesis member is
the exception: it is seeded around the L1 genesis sequence by the
bootstrap binary
([network.md §2](../primitive/network.md#2-creation)) and never
passes through the flows below — the bootstrap creates its login
credentials and seals its actor seed into a standard key-backup
blob, printing the recovery code once, so the operator reaches
the account through the ordinary login + restore path
([architecture.md](architecture.md#genesis-bootstrap)).

### Account states

Every user-kind account carries one **account state** — `guest |
applicant | member`, a column on the credentials row
([data-model.md](data-model.md)):

- **`guest`** — an account with no application. Reserved in the
  enum; no flow creates one yet.
- **`applicant`** — registered through an invite link, not yet
  landed. Reads everything; the only signing it does is its own
  admission handshake ("Application" below).
- **`member`** — the ceremony landed: the account's own
  Registration and a vouch-Opinion both confirmed; the account
  fronts a full actor on the graph.

The state gates *acting through CoGra* and is enforced
server-side — an acting call from a non-member account is
`FORBIDDEN`, or `EMAIL_NOT_VERIFIED` while that is the proof
standing in the way ([api-spec.md](api-spec.md)) — save the
once-each acts a verified applicant carries with their application
("Application" below). It is service state,
distinct from two neighbors: the mutual-pair **membership** of
[invitations.md §2](../primitive/invitations.md#2-the-mutual-pair-relation)
— a `member` account that has not yet reciprocated is a member in
the account sense while its pair is still incomplete — and write
**standing**, which is L1's write rule over a member's records,
never an account fact (see the doc intro).

### Invite-link generation (inviter side)

When an authenticated actor generates an invite link, the server
writes one `auth_invite_links` row
([data-model.md](data-model.md)) carrying the inviter's identity
and the link's expiry. The link URL carries only the row id.
Nothing binds at this point, and the row carries no stance
values: the inviter chooses them at approval, which is the priced
act. Links are single-use (one applicant slot) unless the inviter
opens them to multi-use (many applicants until expiry). A
single-use link is used up by the account registered through it,
and a rejection does not give it back: the inviter issues a new
link for the next person.

**Revocation stops new staging only.** Revoking a link sets
`revoked_at`: no further applicant can register through it, and
applications already staged stay approvable — the inviter's queue
is not a consequence of the link still being live. Closing those
applications is its own gesture — one at a time
(`rejectApplication`) or the link's whole waiting queue at once
(`rejectLinkApplications`, [api-spec.md](api-spec.md)) — never a
side effect of revoking the link they arrived through.

### The ask link (applicant side)

The mirror of invite-link generation, and the applicant's own way
to reach someone who might vouch: one `auth_ask_links` row per
account
([data-model.md](data-model.md)), written at registration and
carrying nothing but the account it points at. The link URL
carries only the row id, and the applicant can copy it from their
client at any time — it is not a consolation handed out after a
refusal, it is simply there.

**It stands.** An invite link is a slot the inviter holds open for
a while; an ask link points at a *person*, and a person does not
expire — so there is no timer, no use count, and nothing to spend.

**Opening is a look; staging is an act.** A member who follows the
URL first sees who is asking, through the anonymous `askLinkCheck`
query — the applicant's handle, plus whether the link can stage
right now — the same shape `inviteLinkCheck` gives the other
direction. Putting the application in their queue is then a
separate call, `stageApplicant` ([api-spec.md](api-spec.md)).
Staging is deliberately not a side effect of opening: every other
staging in this flow is an explicit call (`register`), reading a
link has never written anything, and a member who follows a shared
link out of curiosity must not acquire a queue entry for doing it.
From there the staged entry is an ordinary application: the same
approval, the same rejection.

**Several members can be asked at once.** A live application in
another member's queue does not stop the ask link: any member who
does not already have the applicant open in their own queue —
waiting, or approved with their vouch still in flight — can stage
them, and `askLinkCheck` reports only the cases that refuse. The
first vouch to land completes the entry; a later one is an
ordinary Opinion ("Approval and landing" below). The graph is
untouched by any of it: several members vouching is the
primitive's own case
([invitations.md §2](../primitive/invitations.md#2-the-mutual-pair-relation)).

**Landing retires it.** A member has no application to stage; the
row stays — nothing here is deleted — and the check reports it
unusable.

### Link URLs

Every emailed or shared link is a web URL on the per-environment
web origin — the web app serves everyone the native apps don't
reach. Every URL below opens the app where one is installed
(Android App Links on the same paths, `http` and `https`), the
installed web app where that is, and the browser otherwise
(jakob 2026-12-17). The app claims these paths and no others of
the host:

- Invite: `https://<web-origin>/join/<link-id>`
- Ask: `https://<web-origin>/vouch/<link-id>`
- Email verification: `https://<web-origin>/verify?token=<token>`
- Password reset: `https://<web-origin>/reset?token=<token>`
- Email change: `https://<web-origin>/email-change?token=<token>` —
  the unverified carve-out mails the verification URL instead
- Account deletion: `https://<web-origin>/delete-account?token=<token>`
- Post: `https://<web-origin>/posts/<post-id>`
- Comment: `https://<web-origin>/posts/<post-id>?comment=<comment-id>`
- Profile: `https://<web-origin>/u/<handle>`
- Tag: `https://<web-origin>/topics/<name>`

The app's verification landing is `VerifiedApp`, or `VerifyExpired`
for a dead link: the link is the proof, and the app shows the
verified state at once. Every link opens as a layer over the state
the app was in
([design/readme.md §4](../../design/readme.md), *Navigation*).

A mail carries the link alone: every link completes its flow on
the web without the app.

### Application (the applicant state)

1. **Link open.** The applicant opens the URL in the app. The
   app validates the capability through the anonymous
   `inviteLinkCheck` query — usability (unexpired, not revoked,
   slot available) plus the inviter's handle, so an unusable link
   refuses before the form, and the form can show who is
   vouching. Sign-in state does not matter: a link opened while
   signed in leads to the same form, since one person may hold
   several accounts, and completing it signs this device into the
   new account while the other account's sessions stay valid
   ("Multi-account device custody" below).
2. **Registration.** The applicant chooses handle, email, and
   password and gives their date of birth. Under 18 the server
   refuses and makes nothing ("The age check" below). Otherwise it
   creates a real account — the actor row
   (no key yet) and its login credentials, in the **applicant**
   account state — records the application against the link,
   sends the verification email, and returns an ordinary
   session. Creating the account accepts the Terms version in
   force ("Accepting the Terms" below), recorded with it.
   Handle and email conflicts surface here, at the
   form, before anything else has happened. From this point the
   person is simply a logged-in account: sessions, sign-out,
   password change and reset all work as for any other account,
   and every later step of the flow is session-authorized —
   there is no applicant-side token, no parallel auth surface.
   The account is pure L2 state; **nothing touches L1 before
   approval.**
3. **The key ceremony, as a logged-in step.** The app offers the
   key-backup choice first: a recovery code with the blob sealed
   on the device — or decline, with the consequence stated ("Key
   recovery" above). The applicant's signing key and address are
   generated locally; the key is kept, and the public key and
   address attached to the account, only when the recovery code is
   typed back or the risk accepted. The sealed blob uploads in the
   same step, immediately after the attach — the account it hangs
   off already exists. This runs before approval because approval
   funds a burn **to the applicant's own address** — the address
   must exist before anyone can fund it.
   The attached key is replaceable until the address is funded —
   a device lost before approval costs nothing but a re-run of
   the ceremony — and immutable once it is, because the funding
   burn binds the address. An address binds at
   most one account: attaching a key already bound to a
   different account is refused, because the address's
   Registration can exist on the graph only once — a duplicate
   would wedge the second admission behind an unlandable record.
4. **Email verification.** The applicant clicks the link,
   proving the login channel.

An application is **approvable** once the email is verified and
a key is attached — the server enforces both at approval. The
two proofs are independent; the app can run steps 3 and 4 in
either order. That transition is what notifies the inviter
([notifications.md](notifications.md)): before it there is
nothing for them to act on.

**Expiry.** A never-verified account expires 7 days after
registration: the reaper deletes it — credentials, application,
any uploaded backup — and frees the handle. The window runs from
registration; an email change does not restart it. Once verified,
the account persists: a verified-but-never-approved applicant
keeps their login indefinitely, and its application waits on a
vouch with no timer. An invite link's expiry bounds registration
through it, never the application it started. The two clocks are
independent: `createInviteLink`'s expiry presets carry no floor —
a link may expire within the hour — and an account registered
through it keeps its full 7-day verification window. A closed
application opens again without touching the account when a member
takes up the account's ask link ("The ask link" above).

**Rejection.** The approver may close a staged application instead
of approving it (`rejectApplication`, [api-spec.md](api-spec.md)),
for applications in their own queue only. It sets `rejected_at`
and ends the application — the row stays, the account persists
with its login, its reads and its attached key. Nothing is
deleted.

What it closes is **this approver's queue entry, not the person.**
One member declining to vouch is not the network's answer: the
account goes on reading, and its ask link stays open.
Deleting the account is never the way out of a rejection, and no
surface offers it as one — which is also what makes rejection
cheap enough to use on a queue full of applicants nobody invited.

**The applicant is told.** Rejection writes them an
`APPLICATION_REJECTED` notification
([notifications.md](notifications.md)) pointing at their own
application state, where the ask link is offered. The
alternative — a refusal discovered only by watching a status field
go quiet — would leave someone waiting on a queue they have
already left. Because it is a decision about a person and it
reaches them, clients ask for an explicit confirmation before
sending it.

**A flood is closed by the link.** A link that escapes into the
wrong hands stages applicants by the hundred, and a queue that
size is not one anyone closes a row at a time. The answer takes
the invite link and closes every application still waiting
through it (`rejectLinkApplications`,
[api-spec.md](api-spec.md)). The grouping is the link rather than
an arbitrary selection, because the link is what the flood came
through — the one thing a queue of strangers can be judged by.
Each entry closes as an ordinary rejection and each applicant is
told separately: the act reaches each of them, so each gets their
own notification. Clients name the count in the confirmation,
the sweep's size being the fact worth confirming. Someone real
swept up with the rest loses the wait, not the way in — their ask
link puts them back ("The ask link" above), and that second look
is what the link is for.

An applicant can already **read** — the shared graph is public —
and does not act: an application's only writes are its own
admission Registration and the vouch flow that lands it. Approval
latency is a UX cost, not a correctness problem. Clients take that
literally: an applicant lands in the same shell as a member and
browses the read surfaces immediately, with the application riding
along as cards and dismissible hints — the actionable
email-verification step, the approval wait, the landing. A
control on a card, bar or header whose only destination is an act
wears the locked look — dimmed, still tappable — and answers in
place: `You can post once you're in.` at every door into the
composer, `You can give your opinion once you're in.` at every
stance face. A door to reading is never locked. A menu row looks
normal and answers in place the same way. The composer opened by
its address lands where app-open lands. Account management —
settings, sign-out, password change — is never gated; the
applicant is an ordinary logged-in account.
The waiting state is never a wall, and the poll/sign loop that
advances the application runs app-scoped, above any one screen.

The API carries a **carried tier** that no client opens:
`preparePost` and `prepareStance` take, from a verified applicant
with an attached key, one post, one Opinion and one Affinity. Each
is **carried**: the server holds it — whether or not any path is
open, never garbage-collected, surviving the loss of the device —
visible only to its author; nothing is public before it is signed.
It **signs at the landing, automatically**: the landing releases
the carried acts as one batch, each depending on the admission
Registration and the winning vouch, and the device's poll signs
them without a prompt. Never earlier: an act signed at
registration could leave permanent graph content from someone no
member's edge ever reached. The signing rate limit is spent at
staging, and solvency is left to ordering — the applicant may hold
no funds yet, and the batch cannot be orderable before the funded
landing.

### Approval and landing

The inviter approves per applicant or in batches, choosing the
stance values their Opinion carries as part of the act. Approval
is the deliberate, priced act that commits the inviter's vouch; the
backend then runs the admission sequence:

1. **Funding** — the community-funded admission burn to the applicant's
   address ([economics.md](../primitive/economics.md)), requested
   across the seam and settled by the realization asynchronously.
   Funding and the staging below run inside the approval; a crash
   between the steps heals on the applicant's next status poll. The
   sequence is serialized **per account** — every approval of any of
   the account's applications and the poll's repair queue rather
   than race — and the guard is the address's **funding row**, never
   the `B_i` read: a burn still pending on the realization reads as
   nothing burned, so a balance guard would burn again on every
   retry. Only the approval that claims the row requests the burn;
   a lost or refused request is re-requested under the row's own
   idempotency key, so the realization burns once per address — an
   address keeps its row even when its account is deleted. Every
   ingestion pass reads the pending burns' settlement. An approval
   that funds a fresh address also spends the inviter's admission
   funding rate limit ("Rate limiting" below).
2. **Registration** — the backend prepares the staged
   Registration; the applicant's device **runs the full signing
   handshake on next app open** — pre-commitment, then approval
   over the host-sealed verified act: one ceremony, two
   signatures (the backend cannot sign for anyone —
   [substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission));
   the backend relays each step and the record lands. The
   approval step waits for the funding: while the burn is
   unsettled the backend holds the signed approval — the write
   reads `RELAYING` — and relays it on the ingestion pass that
   sees the burn settle, so the Registration is never orderable
   before its author can pay for it. The handshake rides the ordinary session-authorized staged-write
   surface ([api-spec.md](api-spec.md)) — a session exists from
   registration, so admission needs no dedicated signing
   mutations.
3. **The vouch** — the inviter's Opinion toward the new Profile,
   depending on the Registration: prepared for the inviter, signed
   on their device, relayed. The decision records the Opinion's act
   id on a vouch row; only an Opinion a vouch decision prepared
   counts toward landing, never an ordinary stance on the applicant.
   The path reads approved (`approved_at`) while that vouch is live.
4. **Landing** — when the account's own Registration **and** the
   first vouch-Opinion on any of its paths have both confirmed in
   the mirror, the account state flips to `member` and the path that
   vouch was decided on is marked landed. The first to land, by the
   mirror's key of record (epoch, position), wins; the account's other paths leave their
   members' queues, and a later vouch-Opinion is an ordinary Opinion.
   Nothing moves and nothing is claimed: the credentials have been
   the account's since registration, the identity association since
   the attach ([data-model.md](data-model.md)), and the sessions
   never stopped being ordinary sessions.

Every decision on any of the account's paths runs under the one
account lock, so they share one funding and one admission
Registration; their edges race only on L1.

**A fallen ritual.** A vouch whose Opinion is garbage-collected
unlanded lapses, and its path waits again: the node (a landed
Registration) and the funding stay, and any member may vouch anew,
through any path — no second burn, no second Registration, only a
new edge. A vouch whose approval left for the host is collected
only when a dependency it declares is dead, so otherwise it never
lapses before it lands or the host refuses it. The poll's repair
re-stages the
Registration alone, when its staged row was collected unlanded — its
approval never having left — while
some vouch is live — under a new act id, so a vouch bound to the old
one can never land and lapses in turn; the repair never prepares
anyone's Opinion.

The flow tolerates latency at every step — an approval the
applicant's device hasn't signed yet simply waits; staged records
that never land are garbage-collected per the write path
([architecture.md](architecture.md#the-write-path)).

**Reciprocation is the joiner's own act.** Membership completes
when the joiner points back — their own client-signed Opinion
toward the Profile of the member who vouched them in, prompted at
first login
([invitations.md §2](../primitive/invitations.md#2-the-mutual-pair-relation)).
The prompt's target comes from the viewer-only `User.invitedBy`
field: the member whose vouch-Opinion landed the account first —
read from the mirror, so a rebuild names the same member, and null
before landing — which on the ask-link side is the member who took
the applicant up rather than whoever issued a link they once
registered through. The borrowed view has its own source, that
link's issuer. Clients name
that person on the vouch-back surface. It is a graph act, not an
auth step; auth's involvement ends at landing.

The prompt derives from the graph, not from client state: the
viewer-only `User.hasReciprocated` field is true iff the joiner's
reciprocal Opinion exists — confirmed in the record mirror, or in
flight as one of the viewer's staged writes, from its approval on; a
prepare nobody has signed and one only pre-signed do not count, and one
carried with the application does. The confirmed check
latches: once the mirror shows the Opinion, `reciprocated_at` is
set on the landed application row and the mirror is not queried
again. The latch is a derived cache that cannot diverge — the
accepted back-edge is permanent
([invitations.md §2](../primitive/invitations.md#2-the-mutual-pair-relation)) —
and is rebuildable by re-scanning the mirror; an in-flight staged
write answers true without latching. Clients show the prompt only
when `invitedBy` is set, `hasReciprocated` is false, and
`vouchBackDismissed` is false. Dismissing the prompt
(`dismissVouchBack`) is account state, never a device-local
preference: the dismissal is for good, so the prompt stays away on
every device the account signs in on, and vouching back stays
reachable from the inviter's profile.

The prompt and the borrowed view are separate questions. The
borrowed view (`Query.borrowedView`) ends on the member's first
live Opinion toward any target, the vouch-back or another — an
Opinion edge whose netted bundle is not routing-inert (neither
parameter zero); a member whose Opinions are all inert keeps the
view, since a feed rooted in them ranks nothing. It latches
`first_opinion_at` on the landed application row once the mirror
shows that live Opinion, and an in-flight one ends the borrowing
from its approval, without latching.

**Reads may repair, never decide.** The poll's re-staging and the
reciprocation and first-opinion latches are writes inside query
resolvers — a deliberate deviation from GraphQL's rule that
non-mutation fields stay side-effect-free. All three writes are
idempotent, serialized (the re-staging on the account, each latch
by its own guard), and convergent:
they push stored state toward what the approval or a permanent
accepted Opinion already committed — a read never creates new
intent. A failed repair only logs; the
next poll retries, and failing the read would turn a transient
repair problem into a fetch error.

**Reaper.** A periodic background job deletes never-verified
accounts past their 7-day bound — actor row, credentials,
application, any key backup — freeing the handle and email.
Deletion is legitimate exactly because nothing has touched L1: a
pre-member account is pure L2 service state. Verified accounts
are never reaped. The reaper is the normal
cleanup path; it does not run as part of any user-facing request. An
account under a freeze is not reaped ("A frozen account").

**Registration collision.** `actors.handle` and
`user_credentials.email` are UNIQUE; a duplicate registration
refuses at the form (`HANDLE_TAKEN` / `EMAIL_IN_USE`). One
carve-out keeps the experience independent of the sweep
schedule: a never-verified account past its 7-day bound is
dead even before the reaper sweeps it, so a registration
claiming its handle or email replaces it in place, unless the account
is frozen. The
constraints and replacement handling live with the schema in
[data-model.md](data-model.md).

**Why nothing touches L1 before approval:** the primitive
forbids a partial member — there is no "pending" actor state on
the graph, and the no-User-before-verification invariant
survives as CoGra's L2 rule
([user.md §2](../primitive/user.md#2-creation)). A pre-member
account is pure L2 service state — rows in CoGra's store,
nothing on the graph; the graph first learns of the person when
their approved Registration lands.

### Accepting the Terms

The Terms, the Privacy Policy and the Imprint are published in numbered
versions, their text served by the API (`legalDocument`,
[api-spec.md "Legal texts"](api-spec.md#legal-texts)). Each version
has the moment CoGra announced it and the day it applies from. The
Terms are accepted; the Privacy Policy and the Imprint never are.

- **At registration.** Creating the account accepts the Terms version
  in force at that moment, written in the registration's transaction.
- **A later version** waits for every account, member and applicant
  alike, from its announcement on: `User.termsToAccept` names it and
  `acceptTerms` accepts it. Accepting before the day it applies counts
  as accepting on it.
- **What can be accepted** is the version announced last, by the
  signed-in account for itself. The call names the version, so a page
  left open never accepts a text it does not show. Repeating an
  acceptance changes nothing and keeps its first time.
- **Accounts from before versions existed** count as having accepted
  the first version when they registered; the migration that introduced
  versions wrote those rows. Such a row's time lies before the
  version's announcement.
- **The genesis member** never registers: on a new instance the version
  in force waits for it like a later one.

Which version an account accepted, and when, is CoGra's own account
state: authoritative in Postgres, never a record on Layer 1, where it
would be public and permanent. Only the account itself reads what waits
for it. The rows are kept until the account is deleted, and both
deletions remove them.

### The age check

Nobody under 18 can register. `register` takes the applicant's date of
birth and decides before anything else it does, after its rate limits:

- **Under 18** answers `UNDERAGE` at `["dateOfBirth"]`. The refusal
  names no age and no date that would pass.
- **No date, or one that does not exist** answers `BAD_INPUT` at
  `["dateOfBirth"]`. A date is `YYYY-MM-DD` and a real calendar date.
- **A refusal makes nothing**: no account, no application, no mail, and
  the invite link stays as it was. No hold follows; the form can be sent
  again at once.

**Which day counts.** Today is the server's UTC date, and the check
passes from the day after the eighteenth birthday. On the birthday
itself the day is in doubt, because in the time zones west of Greenwich
it is still the day before, so that day is refused. A 29 February
birthday is counted on 1 March, since the eighteenth year after a leap
year never is one.

**The date is kept nowhere.** It is held in memory for the check alone,
then dropped: no table, staged write, log line, error text or rate-limit
key carries it. What is kept is that the account passed, and when, in
`auth_age_checks`, written in the registration's transaction. The row is
CoGra's own account state, never a record on Layer 1, and both deletions
remove it with the account.

**An account without a row** was not made by `register` (the genesis
accounts) or registered before the check existed. Its holder's age is
unknown, not refused: the check gates registration only, and nothing
reads the row to gate anything else.

### A frozen account

CoGra can freeze an account, in one of two kinds:

- an **ordinary freeze** stops the account from writing;
- a **legal hold** does the same, and nothing of the account is deleted
  or unlocked while it stands. CoGra can still remove a single post or
  comment of it, since the original stays in the archive
  ([erasure.md §5](../instances/erasure.md#5-the-self-service-triggers)).

A freeze is CoGra's own account state, set by the operator's `account`
command ([development.md](development.md#the-account-cli)): never a
record on Layer 1, and not the freeze of a key described under "Key
recovery". The account state (`guest`, `applicant`, `member`) stays as it
is. No other viewer is told.

**The session lives on.** Neither kind revokes a session or refuses a
refresh. The holder signs in, refreshes and reads as before, and the
kind is on `User.accountFreeze`, which the sign-in's and the refresh's
own answers carry too.

**Every write is refused** with the transport code `ACCOUNT_FROZEN`,
which names the kind beside it. One gate in front of all mutations
decides (`crates/api/src/write_gate.rs`): a mutation is refused unless
its table exempts it, and the table names every one
([api-spec.md "What a frozen account may call"](api-spec.md#what-a-frozen-account-may-call)).
Both ways media bytes come in ask the same gate. Open stay signing in,
the password reset, refreshing, ending a session, and the device locks.
A freeze that cannot be read refuses too, as `INTERNAL`.

**Mailed links act on the account behind them**, whoever opens them: a
live verification or deletion link of a frozen account answers
`ACCOUNT_FROZEN` and changes nothing, and works again after the freeze
if it is still live. `resendVerificationEmail` sends nothing and, as
always, does not say so.

**Device locks under a legal hold.** A lock made before the hold began
stays shut: behind the right password `releaseDeviceLock` answers
`ACCOUNT_FROZEN`, never `NOT_FOUND`, because a device takes `NOT_FOUND`
as the loss of its locked key and deletes it. `discardDeviceLock`
refuses such a lock for the same reason. A lock issued under the hold
works, so a new sign-in is not stuck. Once the hold ends, or becomes an
ordinary freeze, the earlier locks open again. An ordinary freeze
touches no lock.

The Android app takes that `ACCOUNT_FROZEN` as "not now": it keeps the
locked key and its lock id as they are, asks for no new lock, and finishes
the sign-in with the key still locked. The first sign-in after the hold
opens it. A sign-out before that ends the session and leaves the locked key.

**What is not deleted.** While a legal hold stands, a deletion confirmed
before it is not carried out, however long its deadline has passed; it
is due again once the hold ends. An ordinary freeze does not stop a
confirmed deletion. Under either kind an unverified account past its
7-day bound is neither reaped nor replaced by a new registration, since
its holder could not verify it.

**The operator's four acts**: put an ordinary freeze on, put a legal
hold on (from either other state), turn a hold into an ordinary freeze,
and end whichever stands. Freezing an account already under a hold is
refused, so a hold is loosened only by the act that names it. Repeating
an act changes nothing. Every freeze keeps its row in
`auth_account_freezes` with when it began and ended; the rows go with
the account. Every change and everything that must not race it (issuing a
device lock, carrying out a deletion) runs under the account lock.

Two more acts are about a deletion: `account delete`, below, and
`account cancel-deletion`, which ends the deletion the holder asked for. The
holder is not told, and like the holder's own cancel it is refused under
either freeze.

### Deletion by CoGra

CoGra can delete an account itself, for a breach of its rules or for a
legal reason. It is the operator's fifth act, `account delete`
([development.md](development.md#the-account-cli)), and not reachable
through the API or either app.

**The same erasure, claimed at once.** The act does what the deadline of
the holder's own deletion does
([erasure.md §6](../instances/erasure.md#6-write-ordering-across-stores)),
with no mailed link and no grace, and always with the content. One
transaction under the account lock ends the holder's unconfirmed request
if one stands, writes the `auth_account_deletions` row claimed, and
forgets the identity association: from there nobody signs in, refreshes
or acts as the account. The server's deletion executor finds the row and
finishes it as it finishes an interrupted execution. The holder's key is
not needed, and the graph keeps every record.

**What refuses it**, asked before the operator confirms and again under
the lock; each leaves the account as it was:

- the account is not frozen, so nothing is written or cancelled while
  the operator decides;
- a legal hold stands;
- the holder's own deletion is confirmed and in its grace: it is carried
  out on its own day;
- the account was deleted already;
- the account's Registration was sent and has not landed: it can be
  deleted once it has;
- an applicant with nothing on Layer 1: there is no public account to
  mark, and it stays frozen;
- a system account or the Genesis Moderator, whose key CoGra holds.

**What is recorded**: the deletion's moment and its cause, `rules` or
`legal`, on the row, and the cause as the reason `platform-rules` or
`platform-legal` on every tombstone and archive unit. The archive names
`cogra` as the one who removed; who ran the act is recorded nowhere. The
freezes go with the account, as they do in every deletion.

**What is served**: `PLATFORM` as the agent of the account's mark and of
every swept post and comment ([api-spec.md](api-spec.md)). The cause is
not served, and nothing in an answer tells the two apart.

**Both clients draw `PLATFORM` in the platform's own words.** A build
that does not know it reads an unknown agent as `Removed by its author`,
which would be false, so the act is not used while such a build is
released.

### Self-service deletion (handoff out)

User-initiated deletion is governed by
[erasure.md](../instances/erasure.md). Auth's
contribution:

- The deletion confirmation email goes to the verified address on
  file. A second request supersedes the first: the earlier link
  dies, and the new request carries its own content-sweep choice —
  the mail screen's resend is exactly this re-call. At most one
  request stands.
- The link is the capability: opening it needs no session. An
  unopened link expires 7 days after the request, in the same
  family as the email-change window; an expired, superseded,
  cancelled or spent link answers `DELETION_TOKEN_INVALID`. Once
  opened, the same link keeps working through the grace — re-opening
  it never moves the deadline, and can add the content sweep.
- The user can cancel from any authenticated session until the
  deadline executes it — a requested or a confirmed deletion alike,
  and its link dies with it. With nothing standing, a cancel is a
  no-op. A request while a confirmed deletion is in its grace changes
  nothing: it never supersedes it, mails nothing, and never moves the
  deadline.
- An applicant's deletion is immediate and in-app — no mailed link,
  no grace window — through its own verb, and every session is
  revoked at once, as long as its signed approval of the Registration
  has not been sent to Layer 1, whether or not an approval funded the
  address. The deletion takes the approval's staged, unsent
  Registration with it and expires the voucher's Opinion that depends
  on it; the funding row and the burn beneath L1 stay with the
  address, which is never funded again, and nothing is refunded. From
  the send until the Registration lands, neither verb answers: the
  server refuses `FORBIDDEN`. "Sent" is the relay's own mark, set in a
  committed write before every call to the host: a send is open, or
  the host's acceptance is recorded. A held approval (`RELAYING` while
  the burn settles) has sent nothing. Once the applicant's
  Registration lands — vouched or not — the member path applies.
  Which verb answers is one server-computed read, `User.deletionPath`,
  which both verbs re-derive under the account lock, with the
  account's staged rows held so no send is marked between the read
  and the deletion.
- When the deadline executes the deletion, the credentials are
  redacted and all of the account's refresh tokens revoked in the
  same transaction. An outstanding access token resolves to no
  viewer from then on: a request carrying it is refused ("Access
  token").
- An executed deletion takes the account off every vouch surface: its
  waiting applications leave the approval queues and its unlanded
  rows leave its inviter's link listing (both filtered on read,
  nothing written; a landed row stays), its ask link reads as unknown,
  and approving it is refused `BAD_INPUT` `no longer approvable`
  before anything is charged, funded or staged — re-checked under the
  account lock the execution takes, so an approval and an execution
  serialize. A deletion still in its grace can be cancelled and
  changes none of this.

---

## Credentials

### Password storage

Passwords are hashed with **Argon2id** using current
OWASP-recommended parameters (re-evaluated periodically as
recommendations evolve). Plaintext is never persisted, never
logged, and never returned by the API.

### Password requirements

- Minimum 12 characters, maximum 128 — Argon2id's cost is paid
  per byte hashed, so an unbounded password is unbounded hashing
  work an attacker can spend the server's own CPU on for free.
  128 clears the floor NIST SP 800-63B and OWASP both require
  (permitting at least 64 characters) with room to spare.
- No composition rules (forced uppercase / digit / symbol).
  Composition rules reduce entropy by predictable means without
  improving real strength.
- Both bounds apply only where a new password is chosen —
  registration, change, and reset. Login never enforces the
  maximum: an account whose password predates the cap still
  verifies against its own stored hash, so a length choice made
  under a since-tightened rule never locks its owner out.
- Checked against a known-breach corpus at registration and
  password change (the reset applies the same requirements): the
  HIBP Pwned Passwords range API, a k-anonymity hash-prefix
  lookup — only the first five hex characters of the SHA-1 leave
  the instance, with response padding on. Any corpus occurrence
  rejects, with a message indicating why. A corpus outage fails
  open, logged: the floor still applies, and the corpus bounds
  online guessing that rate limiting already throttles
  (`BREACH_CHECK=off` disables the lookup for offline dev —
  [development.md](development.md)).

### Handle and email format

Both are validated and normalized at registration before any
store write; a failure surfaces as a `BAD_INPUT` userError
pinned to the offending field (`handle` / `email`).

- **Handle.** 3–30 characters, `[a-z0-9_]` (lowercase letters,
  digits, underscore). The handle is **case-folded to lowercase**
  on registration: `actors.handle` is UNIQUE case-sensitively in
  Postgres — one namespace across users, Collectives, and system
  actors, so a mention resolves to exactly one actor — but
  mentions and search resolve handles case-insensitively, so
  folding is what keeps `@alice` a single
  account rather than admitting a distinct `Alice`. The charset
  excludes `-`, which leaves the `redacted-user-{uuid}` redaction
  sentinel ([api-spec.md](api-spec.md)) unreachable by any real
  registration. `changeHandle` applies the same rules — an
  ordinary authenticated mutation, no rate limit beyond the
  session it rides. A freed handle is immediately claimable
  (plain UNIQUE semantics), and links to the old handle resolve
  to nothing — or to whoever claims it — honestly.
- **Reserved names.** A fixed list of CoGra's own handles and
  display names nobody can pick; the lists and their refusal lines
  live in
  [copy-voice.md "Reserved names"](../../design/guidelines/copy-voice.md),
  and `api::reserved` mirrors them under a drift test. A handle is
  compared in its folded form: `register` and `changeHandle` refuse
  a reserved one exactly as a held one — `HANDLE_TAKEN`, same
  message, same field, at the same point in the flow — so nothing
  tells the two apart. A display name is compared whole, trimmed,
  whitespace runs folded to one space and lowercased:
  `prepareProfileUpdate` refuses a reserved one as
  `DISPLAY_NAME_RESERVED` on `displayName` before anything is
  staged; a reserved word inside a longer name stays free. An
  account already holding a reserved name keeps it and may save it
  again; once it moves away, the name is kept from it too. The
  genesis bootstrap seeds the system accounts under their reserved
  names through its own store writes, which no request reaches.
- **Email.** Trimmed and **lowercased** to a canonical form used
  for both the stored `user_credentials.email` and the login
  lookup, so the
  case-sensitive UNIQUE constraint behaves case-insensitively. The
  shape check is lenient (one `@`, a non-empty local part, a
  dotted domain, ≤254 chars) — not full RFC 5322; the
  verification email is the authoritative proof the address is
  deliverable.

### Password reset

1. User submits their email at the reset endpoint. The server
   responds success **regardless of whether the email exists** —
   no account enumeration via this endpoint.
2. If an account exists for that email, the server generates a
   single-use, short-lived (default 15 min) reset token and
   emails it as a link.
3. The user clicks the link; the app checks it first, read-only
   (`passwordResetLink`), and a link already used or past its
   time opens the expired-link screen instead of the form. A live
   link's check names the account's login email — only a live one;
   every dead link answers alike — and the form carries it in a
   hidden username field, so a password manager files the new
   password under the right account. The email is never in the link.
   On a live link the user submits a new password (subject to
   the requirements above). The server validates the token,
   rotates the password hash, and revokes all existing refresh
   tokens for the account — password change is a security event.

**Email is the sole *login*-recovery channel in v1.** Reset and
email change both route through the verified address, so an
account whose owner has lost email access has no self-service
path back to the login until single-use recovery codes land with
MFA (below). This is the accepted floor — the same trade-off that
keeps MFA out of v1 — not an oversight. The **actor** is a
separate matter with its own channel: the recovery code ("Key
recovery" above), independent of email entirely.

### Password change

A logged-in user changes their password by submitting the current
password alongside the new one. An authenticated session is not enough
on its own — the gesture re-proves the credential: the server
re-verifies the current hash, applies the breach check, rotates the
hash, and revokes the account's *other* refresh tokens. The same
security-event handling as a reset, minus the email round-trip. What
the server verified first it asks again under the account lock as it
writes. If the account was deleted meanwhile, or a reset or another
session's change ended this session, the change answers as a signed-out
session; under a freeze that has landed it answers `ACCOUNT_FROZEN`; if
the same session has already replaced the password it answers
`INVALID_CREDENTIALS`. None of these writes anything.

### Email change

The email is set at registration and verified once; changing it is a
two-sided proof, since the address is the account's sole
login-recovery channel.

1. The user submits the new address and re-enters the current
   password. The server sends a 6-digit single-use, short-lived code
   to the **current (original)** address — proving control of the account as
   it stands — and a verification link to the **new** address —
   proving it is reachable.
2. The change applies only once **both** are satisfied: the
   original-address code is submitted and the new address has been
   verified via its link. Until then the account email is unchanged.
3. On success the new address becomes the verified email; reset and
   notifications follow it from that point.

The change lives 24 hours, and its code with it — long enough for
mail that lags and for two inboxes on two devices, the same
mail-outage reasoning behind the 7-day unverified window ("Expiry"
above). One change is pending per account: a new request supersedes
the pending one, whose secrets die. The code allows 5 wrong tries;
the fifth disables it and already answers
`EMAIL_CHANGE_CODE_DISABLED`, and the change stays live until Resend
mints a fresh code with a fresh count. Resend mails only the side
still owed — both while both wait, the code alone once the link
landed, the link alone once the code did — and never resets a
confirmed side. Cancel kills both secrets and keeps the address.

A change ends once — applied, canceled, or run out — and its row
outlives the end, so a link opened later answers by what ended its
change (`EMAIL_CHANGE_ALREADY_APPLIED`, `EMAIL_CHANGE_CANCELED`,
`EMAIL_CHANGE_EXPIRED`) rather than as an unknown token. A link
belonging to another account answers `EMAIL_CHANGE_OTHER_ACCOUNT`
before anything about its change. Ended rows go with the spent-secret
sweep after its retention; past it, a stale link reads as unknown.

Request and Resend mail addresses of the caller's choosing, so both
spend a per-account mail rate limit ("Rate limiting" below), which
answers visibly with `RATE_LIMITED` and sends nothing.

If the new address gets registered by someone else before both sides
land, the confirm that would apply the change surfaces `EMAIL_IN_USE`
instead — and keeps doing so on retries until the change expires, so
the owner always learns the real reason. The change row stays live for
its TTL: should the address free up in that window, a retry applies
the change. No enumeration channel opens here — the error is only
visible after proving control of the account, and a request to a
taken address reads exactly like any other.

The two-sided proof is deliberate: the original-address code blocks a
hijacker holding only a live session from redirecting recovery, and
the new-address verification blocks a typo from silently stranding the
account on an address no one can reach.

**The unverified carve-out.** An account whose email is not yet
verified — an applicant who mistyped their address at registration —
changes it without the original-address code. That address has proved
nothing, so the code protects nothing, and a mistyped address would
never receive it; and the registration has already taken a
single-use link's one slot, so without the carve-out the only way
out is the 7-day reap and a new invite link ("Expiry" above). The
password is still
re-entered. The new address's verification link is the whole proof:
opening it applies the change and verifies the email in the one step
(step 4 of "Application"), and links sent to the replaced address stop
working. While the change is pending the account's verification link
lives at the new address: a verification resend rotates it and mails
the new address, never the replaced one. The 7-day window keeps
running from registration.

---

## Tokens

Two token types per session: a signed, self-contained access token
and a stateful refresh token. The split is the standard 2024-era
pattern; rationale for this project below.

### Access token

- **Format.** JWT, signed by the server's own session-signing key
  (Ed25519 recommended for size and verification cost). This key
  is CoGra service infrastructure — it signs sessions, nothing
  else, and has no relationship to any actor's L1 signing key.
- **Claims.** `sub` (account UUID), `iat`, `exp`, `jti` binding to
  the issuing refresh token. No role claims — authorization that
  depends on `network_role` (per
  [network.md](../primitive/network.md)) reads the live value
  from the role-mark cache at the action site.
- **Lifetime.** 15 minutes (default).
- **Transport.** `Authorization: Bearer <token>` HTTP header on
  every authenticated GraphQL request, validated in Axum
  middleware before reaching resolvers.
- **Revocation.** A revoked session is refused at its next
  request. The token itself cannot be recalled, so the request's
  viewer resolution checks the session it names: `jti` names the
  refresh row the token was minted with, the chain of successors
  is followed to the session's live row, and a session revoked for
  any reason, run out, or gone with its account — or an account
  whose deletion executed — resolves to no viewer. The live row is
  the viewer's session from then on, so an access token minted
  before a refresh still speaks for the session as it stands. One
  statement per request that carries a bearer; a guest's request
  reads nothing.
- **A token that does not hold.** A request that presents a bearer
  whose signature or shape does not verify, that has expired, or
  whose session is not live is refused `UNAUTHENTICATED`, also on the
  reads that serve visitors, and is never answered as a visitor's
  ([RFC 6750 §3.1](https://www.rfc-editor.org/rfc/rfc6750#section-3.1)):
  a client refreshes on that code. The answer is one for every
  reason. Only a request with no bearer is a visitor's. Refreshing,
  signing in, joining, the steps a mailed or shared link opens to a
  visitor, and the public documents stay open to such a request, and
  it reads there as one with no viewer. They are listed in one table
  in code (`crates/api/src/bearer_gate.rs`), and an operation the
  table does not name is refused.

### Refresh token

- **Format.** Opaque, cryptographically-random 256-bit value.
  *Not* a JWT.
- **Storage.** Postgres `auth_refresh_tokens` table. The raw
  token is never persisted — only its SHA-256 hash, so a
  database read does not yield usable tokens.
- **Row shape.** `id`, `user_id`, `token_hash`, `created_at`,
  `last_used_at`, `expires_at`, `device_label` (short
  user-readable string for the session list, e.g. derived from
  User-Agent; at most 100 characters, trimmed, with blank folding
  to absent — refused field-level at `["deviceLabel"]` on register
  and login alike), `revoked_at` (nullable), `revoked_reason`
  (`rotated | owner | security`, set with `revoked_at`), and — on
  rotated rows — the successor link: `successor_id` plus
  `successor_enc`, the successor's token sealed under the
  consumed token ("Rotation" below).
- **Lifetime.** 30 days (default), sliding — each successful use
  extends `expires_at` by 30 days from the use time. Inactive
  sessions age out.
- **Rotation.** Every successful refresh consumes the current
  token (sets `revoked_at`, reason `rotated`) and issues a new
  one. The client must replace its stored refresh token on every
  refresh. This bounds the exposure of a stolen refresh token to
  a single use. The consumed row links its successor and stores
  the successor's token encrypted under the consumed token
  itself — only a caller presenting that raw token can open it,
  so a database read still yields nothing usable.
- **Rotation grace.** For 10 seconds after a rotation, replaying
  the consumed token returns the same successor while the
  successor is still active — the idempotent answer to the
  benign refresh races (a client retrying a refresh whose
  response was lost, or double-firing it), which would otherwise
  read as theft. One chain per session is preserved: the replayer
  joins the winner's successor rather than forking a token line
  of its own, so a thief who slips into the window still collides
  with the owner's chain and trips detection at the next reuse.
  Past the window, or once the successor is consumed, a replay is
  reuse (below).
- **Reuse detection.** Replaying a revoked token dispatches on
  its `revoked_reason`. Only a `rotated` token outside the grace
  window signals likely theft — the legitimate client replaced
  that token, so whoever presents it now is holding a dead
  original: the server revokes **all** of that user's refresh
  tokens and stamps the account
  (`user_credentials.reuse_detected_at`; a later detection
  overwrites an undelivered stamp). An `owner`- or
  `security`-revoked token replays benignly — after "sign out
  everywhere else" or a password change, every signed-out device
  still holds its dead token and presents it on next launch; that
  is the owner's own action echoing back, not theft, so it earns
  a plain refusal with no revocation and no stamp. Every refusal
  stays indistinguishable from a plain invalid token — one
  collapsed `REFRESH_TOKEN_INVALID` code — because the presenter
  may be the thief, and is never told detection fired.
- **The security notice.** The first successful login after a
  detection carries the stamp as `LogInPayload.reuseDetectedAt`,
  read-and-cleared atomically behind the verified password —
  delivered exactly once, and never on a refusal, so the field
  leaks nothing to an unauthenticated caller. Clients surface it
  as a dismissible alert on the signed-in shell. Both clients
  keep the stamp they received on the device, for the account it
  belongs to, until the reader dismisses it — across reloads and
  restarts; a forgetting account's sign-out purges it with its
  other device-local flags. If more security-event kinds ever arise, the
  narrow field is removed in favor of a general security-event
  surface, not extended field-by-field.

### Why split formats

JWT access tokens carry the viewer in a signature checked without
the database; the one read a request pays is the session's
liveness ("Revocation" above), a primary-key walk with no
credential work. Opaque refresh tokens are stateful so they can be
explicitly revoked and rotated. Refresh requests are infrequent
(every ~15 minutes per active session), so their heavier round
trip is acceptable.

---

## Sessions

A "session" is a chain of rows in `auth_refresh_tokens`: each
refresh consumes the live row and links its successor, so the
session's live row is its newest. A revocation that names any row
of the chain — an access token older than the last refresh, a
session list read before another device refreshed — reaches the
live row. Rotation and every revocation of one account run
serialized, so a refresh racing a revocation never leaves a live
successor behind. The authenticated user can:

- **List active sessions** — each live row's `device_label`,
  `created_at`, `last_used_at`, plus a flag identifying the
  current session.
- **Revoke one session** — sets `revoked_at` on its live row. Its
  access token is refused from its next request on ("Access
  token"), and its refresh token renews nothing.
- **Revoke all other sessions** — convenience after suspected
  compromise; every other session is refused from its next
  request on.

Server-initiated revocations:

- Password change → revoke all others (the changing session
  survives; see "Password change").
- Password reset → revoke all.
- Account-deletion execution → revoke all.
- Refresh-token reuse detected → revoke all.

Every revocation records its reason: `owner` for the user's own
acts (sign-out, the session list, "revoke all others", and the
deletion they requested, revoked when it executes), `security` for
the rest of the server-initiated set above, `rotated` for rotation. The reason decides how a later replay of
the dead token is read ("Reuse detection").

A revoked session says nothing about the actor: the signing key
lives on the device, and no session state can author, block, or
revoke a record.

### Sign-out

Sign-out is self-revocation: the client revokes its own session
(best-effort — an unreachable server doesn't block it) and
discards its stored tokens. The actor key and staged handshake
material stay on the device; signing out is an auth act, not an
identity act. It works identically in every account state — an
applicant signs out exactly as a member does, and the client
keeps the sign-out surface reachable in the applicant shell.
There is no separate "abandon application" act: a signed-out
application keeps following its lifecycle ("Application").

The one exception is the **"don't remember me" opt-in**, offered
at login, at restore and in Settings, for a shared or public
device; default off. An account flagged with it keeps nothing
usable on the device once its session ends. Its device material
is the key, pending backup blob, handshake material, draft, kept
picks, `Didn't sign` rows, did-not-land cards, seen record (ids and
sync watermark; the server's view log is untouched) and
device-local flags. Explicit sign-out never clears it before an
answer:

- **No key on the device:** the session ends and the material is
  purged, with no dialog.
- **A backed key:** the dialog *Sign out and clear this browser?*
  (*this app?* on Android) asks first, at every such sign-out. Its
  `Sign out` ends the session and purges the material whatever the
  server answers; `Cancel` keeps the reader signed in with nothing
  cleared.
- **The device holds the only copy of the key:** the material is
  never destroyed silently. The dialog asks first: make a recovery
  code, lock it, or erase it.

A session ended from anywhere else — `Sign out everywhere else`,
a session revoked from another device, a password changed or
reset, a reused refresh token, an expired session — never erases
key material, backed or not. The device locks what it can
("Device lock" below), the key, draft, kept picks, `Didn't sign`
rows and did-not-land cards included; a key it holds in no form it
can lock — on the web, a backed key, kept only as a non-extractable
key ([web.md "Key custody — WebCrypto"](web.md#key-custody--webcrypto))
— stays in place, refused by the app until the account signs in on
that device again. An invalidation ends sessions; it is never a remote wipe.
A remembered account's sign-out clears nothing, its draft
included.

**An applicant's immediate account deletion** follows the same
opt-in on the device it was pressed on. The account is gone and its
device lock with it. A flagged account's copy of the key, backed or
not, its draft, kept picks, `Didn't sign` rows and did-not-land
cards are removed from that device, found by the deleted account's id
and never in another account's slot; a remembered account's all stay.
The web does this in `lib/deletion/device-removal.ts`, the phone app
in `DeleteApplicantAccount`.

### Multi-account device custody

Several accounts on one device is a supported pattern
(roadmap.md slice 1.1). The client identity stores bind every
piece of key material — actor seed (Android) / non-extractable
key pair (web), pending backup blob, per-write handshake
material, the unpublished draft, kept picks, `Didn't sign` rows, the device lock, and
device-local UX flags — to the account it belongs to, never to a
device-global slot; sign-out keeps each account's material in its
own slot, and locking, purging or unlocking one account's slot
never touches another's. The repair-attach verifies before
offering: it re-attaches only a key held in the signed-in
account's own slot, and treats a mismatch between the slot key
and the account's attached key (`User.actorPubkey`, viewer-only)
as key-not-on-device — the restore path, never a blind attach.
Material stored by earlier single-account builds is adopted by
the first account that signs in after the update.

### Device lock

The lock answers the next person at a shared device: someone with
the browser profile or the app's storage, but not the account's
password. It is not a remote wipe — a device learns of a session
ended elsewhere only at its next request to the server, and until
then its custody is as live as any signed-in device's.

A flagged account's custody on a device is locked under a
**device lock**: a 32-byte CSPRNG secret the server mints per
account and device slot (`issueDeviceLock`), stores in
`auth_device_locks`, and names by a random id the device holds.
The id is unguessable, so it doubles as the capability to delete
the lock (`discardDeviceLock`). The secret is stored as given — it
must be released, so it cannot be hashed — and a row opens nothing
without the device's ciphertext: theft needs both, the recovery
blob's posture.

- **Held while signed in.** A flagged account's slot holds its
  lock whenever the account is signed in: a session ended
  elsewhere leaves no session to fetch a secret with, and the
  explicit lock answer works offline. The client obtains it at
  sign-in and at restore with the box checked, when the Settings
  switch turns on, and on any signed-in start that finds none;
  turning the switch off, or signing in with the box unchecked,
  discards it. Web holds it as a non-extractable HKDF base key,
  Android inside its Keystore-wrapped store, each in the account's
  own slot.
- **Released only online, behind the current password**
  (`releaseDeviceLock`). The password is re-verified against the
  stored hash, never against anything cached on the device, so
  after a reset or a change elsewhere the old password cannot
  unlock. The re-proof spends the account's re-authentication
  rate limit ("Rate limiting"). Sign-in releases before it commits the
  new session's tokens, so no signed-in screen ever reads a locked
  slot.
- **Never spent, never rotated, never revoked.** A release hands
  back the same secret every time — a lost response must not
  destroy the only way back into the device's custody — and no
  session revocation touches a lock: a revoked session says
  nothing about the actor ("Sessions").
- **Deleted by a discard or with the account.** A lock goes only
  by `discardDeviceLock` or with its account — the member
  deletion's claim, an applicant's immediate deletion, the reaper,
  a dead account replaced at registration — which leaves any
  ciphertext still on a device under it permanently unopenable.
- **Format (v1).** HKDF-SHA-256 over the 32-byte secret with a
  fresh random 16-byte salt per lock event and info
  `cogra:device-lock:v1` yields the lock key. Each locked record is
  one AES-256-GCM message under a random 12-byte nonce, stored as
  `version 0x01 ‖ salt ‖ nonce ‖ ciphertext`. The associated data
  is that header, the account id's 16 bytes, and the record's kind
  and key, each framed by its big-endian 64-bit length — so a
  record opens only in its own account's slot, as itself. Golden
  vectors sit beside the blob's in `client-crypto-vectors.json`.
- **A ticked sign-in or restore completes only with a lock held.**
  A sign-in with "don't remember" ticked obtains its lock before it
  commits the session; one whose lock gets no answer stays on the
  sign-in form with the no-answer line, the session held for the
  retry. A ticked restore obtains its lock before it opens the
  backup; without one it restores nothing and stays on its form
  with the refused lock's line. A slot that still holds no lock when
  its session is ended elsewhere — the switch flipped offline, an
  issue that never landed — keeps its material, refused by the app
  until the account signs in there again, and never destroyed.
- **A lock kept shut by a legal hold completes the sign-in too.**
  The release answers `ACCOUNT_FROZEN`, and the device leaves the
  slot exactly as it stands: the ciphertext and its lock id stay, and
  no new lock is requested, because a slot has room for one lock id
  and replacing it would strand the ciphertext. The key stays sealed
  until the first sign-in after the hold. A slot that is not locked
  obtains its lock as on any sign-in. Until then the don't-remember
  sign-out leaves that slot's custody sealed too.
- **The seen record is never locked.** It is a cache of the
  server's view log, so a flagged account's session ending —
  locked or not — drops that account's record and watermark, as
  the sign-out does; the next sign-in re-seeds it.
- **A locked set that can no longer open completes the sign-in.**
  The set is dead when the release answers that the lock is gone,
  when the device holds the set but no lock id, or when the
  released secret does not open it. The sign-in then completes,
  the dead ciphertext is deleted, and any dead set that held the
  key, a draft or kept picks is told so once, in the same notice
  vehicle as the reuse notice.

A locked, unbacked key depends on the login and on CoGra's server
to open again; unlike a recovery code or an export ("Key
export"), it survives the loss of neither. Making a recovery code
before signing out is the way off that dependence.

---

## Rate limiting

Two layers of rate limits bound what one caller can make the server
do. The **attempt rate limit** is charged first, by every operation;
the **per-endpoint rate limits** below are charged inside the
operations they name. Neither is the budget, which names only what an
act costs to land on Layer 1.

### The attempt rate limit

Every GraphQL root field, and every part of a resumable upload, spends
one attempt before it does any work of its own — before a validation
read, a password hash, a mail or a call to Layer 1. Every alias of a
root field is its own attempt. Every operation belongs to exactly one
class, listed in one table in code (`crates/api/src/attempts.rs`,
checked against `schema.graphql` by a test):

- **Read** — the queries that read state.
- **Check** — the operations that test something the caller holds: a
  password (`logIn`, `changePassword`, `requestEmailChange`,
  `releaseDeviceLock`), a token or code (`verifyEmail`,
  `refreshSession`, `confirmPasswordReset`, `confirmEmailChange`,
  `confirmAccountDeletion`) or a link (`inviteLinkCheck`,
  `askLinkCheck`, `emailChangeLinkCheck`, `passwordResetLink`,
  `passwordResetLinkCheck`).
- **Write** — every other mutation, and the upload part route. A
  multipart `uploadMedia` is charged at the `/graphql` door, before
  its body is read, and not again.

The handshake legs (`submitProposals`, `approveActs`) and
`approveApplicants` spend one attempt per entry, because each entry is
its own call to Layer 1 or its own admission; a list longer than a
window spends that whole window. A signed batch therefore spends twice
its length, once to submit and once to approve: at the write limit of
300 a minute, a batch of up to 150 acts — a severance's
counter-records, say — goes through both legs at once, and a longer
one has its approve leg refused with `RATE_LIMITED` until the window
refills, up to a minute; both clients keep the act's material on a
`RATE_LIMITED`, so it can be sent again. Every other list an operation takes
is served by one batched read and priced by the query complexity
budget, so it is one attempt per call.

Each class has a limit per minute and per hour (GCRA quotas: a burst
of the limit, refilled evenly over the window), keyed by the signed-in
account. A refused attempt answers the transport-tier `RATE_LIMITED`
on its root field; it costs one unit of this limit and nothing else.
The per-endpoint rate limits and the signing rate limit are still
charged last, inside the operation, so a gesture refused by this limit
or by its own validation spends none of them.

The read and check defaults are about ten times the heaviest honest
use counted from the two clients, the write default about three
times:

| Class | Heaviest honest minute | Heaviest honest hour | Limit per minute | Limit per hour |
|---|---|---|---|---|
| Read | 240: Explore typing at its 250 ms debounce, a search every 250 ms | about 3 000: an hour of feed windows, opened posts, searches and upload polls | 2 400 | 30 000 |
| Check | about 6: a mistyped password or code retried | about 20 | 60 | 200 |
| Write | about 100: a video's 8 MiB parts at about 90 a minute on a fast link, or a stance every 2 s at three writes each (prepare, submit, approve) | about 1 500: 300 stance gestures, the seen-list's flushes, ten uploads' parts | 300 | 5 000 |

A request without a live session is not charged:
`RATE_LIMIT_ATTEMPT_ANONYMOUS` stays `off`. The deployment work
switches it to `address` — anonymous callers keyed by the client
address below — once the production proxy passes on each caller's
real address ([open-questions.md](../open-questions.md) Q75). An
anonymous refusal then takes the same in-band `RATE_LIMITED` form as
every other.

The state is in memory, one GCRA cell per key and class and window, so
a refusal touches no store and a caller past the limit adds no load to
the database it is kept from. It is per process and starts empty at a
restart; the deployment runs one api process, and a restart hands an
account at most one fresh allowance of a limit sized far above honest
use.

### Per-endpoint rate limits

Per-IP and per-account limits on auth endpoints to bound
credential stuffing, application spam, and reset abuse. The
spec commits to *which* endpoints are limited; specific
thresholds are an implementation choice — the defaults are the
`RATE_LIMIT_*` knobs in [development.md](development.md). Limiter
state lives in Postgres (one atomic upsert per attempt), so
limits survive restarts and hold across instances. A row holds no
address: a limit counted by a mail or network address is keyed by the
address's HMAC-SHA-256 under a key derived from the session-signing
seed. A new seed starts these limits afresh, and a dev build without one
draws a new seed at every start. A limit counted by account or by invite
link holds that id in clear. A row idle for a day is deleted, which ends
a run of consecutive failures; no counted window is longer than that.

- Login attempts — limited per IP, successes included, and per
  submitted address by an exponential backoff on consecutive
  failures, which arms identically for an address no account has; a
  successful login ends the run. Successful logins are not counted
  per account.
- Re-authentication inside a session (`changePassword`,
  `requestEmailChange`, `releaseDeviceLock`) — one per-account run
  of consecutive wrong current passwords, shared by every verb that
  re-proves the password, with the same exponential backoff; a
  right password ends the run. Without it a live session could guess the password
  it was opened with. The caller is authenticated, so the backoff
  answers visibly. The backoff bounds only wrong passwords; how often a
  session may have a password checked at all — right ones included —
  is its check class of the attempt rate limit.
- Application submits (`register`) — limited
  per IP and per invite link.
- Password-reset requests — limited per IP and per submitted
  address.
- Verification-email resend — limited per submitted address, which
  bounds the mails any one address receives; a string that is not an
  address sends and spends nothing. It has no per-IP limit, so fresh
  addresses each start their own window.
- Account-deletion requests (`requestAccountDeletion`) — limited per
  account. The caller is authenticated, so the rate limit answers
  visibly.
- Email-change requests and resends (`requestEmailChange`,
  `resendEmailChange`) — one mail rate limit each, per account; visible
  for the same reason.
- Key-backup replacements (`uploadKeyBackup` over a stored blob) — a
  mail rate limit per account: every replacement mails the account's
  address a security notice, so the notice is never dropped and the
  upload is refused instead, storing and mailing nothing. The first
  upload replaces nothing and spends none. Visible for the same reason.
- Device-lock issues (`issueDeviceLock`) — limited per account,
  with a cap on the locks one account holds at once: issuing
  writes a row, so a stolen session could otherwise grow storage
  without bound. Visible for the same reason. Discarding has no
  limit of its own — it only deletes the caller's own rows — and
  spends only its attempt.
- Token confirmations (`verifyEmail`, `confirmPasswordReset`,
  `confirmEmailChange`, `confirmAccountDeletion`) and the reset link's
  read-only checks (`passwordResetLink`, `passwordResetLinkCheck`) —
  one per-IP rate limit. The
  tokens are high-entropy; the rate limit bounds guessing anyway, and a
  check that answered for free would be a guessing oracle beside it.

A tripped limit is a transport-tier `RATE_LIMITED` fault
(api-spec.md "Errors are tiered") — with one deliberate
exception: **the email-keyed per-account rate limits never answer
visibly.** They are keyed by the submitted email whether or not
an account exists, and on the silent verbs a tripped rate limit returns the
same `ok: true` and just stops sending — a visible refusal would
reopen the enumeration channel those verbs exist to close. The
login backoff refuses visibly, but arms identically for unknown
emails, and serves no retry-after figure.

Signing acts are not auth endpoints: their per-account rate limit is
spent at prepare and refuses as a `WRITE_RULE_FAILED` userError,
never `RATE_LIMITED` (api-spec.md "Conventions" — the signing
rate limit). The admission funding rate limit is priced the same way: per
voucher, spent only by approvals that fund a fresh address — the
community fund's outflow — and refused with the approval batch,
whole, before anything is burned. It is per voucher rather than
instance-wide, since a global cap is one an attacker could exhaust to
stall every admission.

`acceptTerms` has no limit of its own either: an account holds at most
one row per version, so its attempts alone bound it.

Queue writes are not auth endpoints either. `stageApplicant`,
`rejectApplication` and `rejectLinkApplications` are member-gated
writes to the caller's own queue, limited by their attempts alone: a
stage is bounded to one open application per applicant in each
member's queue, and the anonymous `askLinkCheck` matches
`inviteLinkCheck`, whose ids are too random to guess.

The client IP is the socket peer address by default. Behind a
reverse proxy that is the sole ingress, `CLIENT_IP_SOURCE`
switches derivation to the proxy-set header (rightmost
`X-Forwarded-For` hop — [development.md](development.md));
forwarded headers are never trusted otherwise. Under a header source,
a request without a usable header is refused as `BAD_INPUT`: the
socket peer is then the proxy or a sibling service, and keying rate limits
by it would pool every such caller into one rate limit.

Abuse mitigation lives at the API edge, not in the graph primitives — same
framing as [moderation.md](../instances/moderation.md).

---

## MFA

Not in v1. The single-channel email-recovery model is the
standard floor for a community network and avoids the support
burden of TOTP / WebAuthn / recovery-code mechanics during early
operations.

No schema reservation: `user_credentials` carries no MFA column today.
When MFA lands, a normal column-add migration covers existing rows with
`NULL` (the "not enrolled" state).

When MFA is added, the natural shape is **TOTP as the second factor with a
WebAuthn upgrade path**, plus single-use recovery codes (stored hashed)
issued at enrollment. MFA becomes a User-level setting; sessions issued
post-MFA-success carry an `mfa: true` claim that high-stakes mutations
(e.g. the [erasure.md](../instances/erasure.md)
confirmation, role changes per [network.md](../primitive/network.md)) can
require.

---

## Cross-references

- [substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission) —
  the client-signed, backend-relayed authoring path this doc's key
  story serves.
- [architecture.md](architecture.md) — the write path, staged
  writes, and the write-eligibility account states.
- [invitations.md](../primitive/invitations.md) — the
  staged-applicant admission flow and the mutual-pair relation.
- [collectives.md §2](../instances/collectives.md#2-custody) —
  Collective custody: creator-held key, per-member 2-of-2
  co-signing halves.
- [erasure.md](../instances/erasure.md) —
  consumes session listing and email verification.
- [network.md](../primitive/network.md) — the genesis sequence
  that seeds the operator account; `network_role` read at action
  time.
- [api-spec.md](api-spec.md) — the GraphQL auth & account
  mutations that consume the flows specified here.
- [notifications.md](notifications.md) — the invite-flow kinds
  the application lifecycle fires.
- [open-questions.md Q15](../open-questions.md) — federation
  reconciliation.
