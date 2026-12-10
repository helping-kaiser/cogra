Use `ProfileHeader` at the top of any profile — your own or someone else's. It is the only surface whose subject is a person.

```jsx
<ProfileHeader
  handle="ada" displayName="Ada Okonkwo" avatarSrc={ada.photo}
  bio="Coast roads, long exposures, and the occasional argument about routing."
  posts="12" stancesOn="128" stancesTaken="341" onCounts={openStances}
  bundle={bundles["u:ada"]} signedIn={!guest} taught={taught}
  onCommit={(pick, bundle) => keep("u:ada", bundle)}
  menu={<OverflowMenu placement="row" ariaLabel="More about @ada" items={profileMenu} />}
/>

<ProfileHeader handle="you" displayName="Juno Baptiste" own
              posts="5" stancesOn="12" stancesTaken="96" onCounts={openStances}
              onEdit={openEditor} onInvites={openInvites} onAvatarChange={openAvatarFlow}
              menu={<OverflowMenu placement="row" ariaLabel="More on your profile" items={ownMenu} />} />
```

- **The compact shape** (jakob 2026-09-01): avatar left; name, handle, and the figures in the column beside it; bio below; then the one actions row. The header is a summary, not a hero.
- **The opinion on the person leads the actions row** — the wide anchor, taking whatever the row has left. `Message` stands beside it at the width of its own word, and the page's `menu` closes the row: since the band law no band carries a ⋮, so a profile's rarer acts (mention, share, save, hide) hang off the row that holds its other acts.
- **The row is mode-invariant.** Message is sized by content and the anchor takes the remainder, so the exact pair a geek reader turns on paints inside the anchor's own space and nothing in the row moves (`ProfileOtherHeld` is the board that records it).
- **The figures, each labelled, never merged.** Posts leads, counting every post the person published, a removed one included (jakob 2026-11-18) and a still-settling one included (jakob 2026-11-19), never an edit, so the figure and the Posts tab's list agree; then "Opinions received" and "Opinions given" — **those three labels, on these figures, the same on every profile** (backlog item 88, ruled the batch-rulings round; the words jakob 2026-12-08). The two directions are different facts, so a label has to say which one it counts, and one merged "followers" figure would describe a different product: a one-way link that carries no opinion, which is not what a CoGra edge is. **The two opinion figures count bundles, never records** (jakob 2026-11-10): "Opinions received" is the people who hold an opinion on the person, "Opinions given" the people they hold an opinion on — one person's opinions toward one target are one bundle, counted once however often revised, and a revision count belongs only inside that person's bundle view. The steer is about accuracy on these labels, not about the words themselves — *connection* and *network* are ordinary English and readme §3 welcomes them used plainly. Each opinion figure is its own door (`onCounts`, called with `"on"` or `"by"`): `Opinions received` opens the opinions page on its Received state, `Opinions given` on Given, both directions separated there too; the Posts figure is inert (jakob 2026-11-11).
- **`own` changes the row, not the layout.** Your own profile has no opinion to give, so the row is `Edit profile` and `Invites` sharing what the ⋮ leaves; settings stays the band's gear; applicant versus member is expressed in cards below, never as a different header.
- **`invitesWaiting` puts the bell's dot on `Invites`** (the invites round). An application that has become approvable waits on this person and nobody else, so the row that opens the queue is the one place it can be learned. A DOT, never a count — the bell's own ruling reused rather than a second badge vocabulary invented beside it: the button says *something is waiting*, and the list it opens is where a number means anything. The accessible name changes with it (`Invites — someone is waiting`), because a marker a listener cannot hear is not a marker.
- **An applicant's `Invites` is locked, not gone** (auth.md's locked look, the comment foot's pattern): pass `invitesOpacity="var(--state-disabled)"` and the button stands visibly inactive yet still tappable, its tap answering `You can invite once you're in.`
- **The avatar changes without the edit screen.** One's own avatar wears the change badge (`onAvatarChange`) — the same signed crop-and-seal flow the edit screen also reaches.
- **`redacted` is a deleted account, and it changes nothing structural.** The counts, the tabs, the chronicle and the actions row are all still there and still true — only the identity is placeholdered: the reserved disc, `Deleted account` in `text-secondary`, no handle, and the redaction mark in the bio's place. Give the actions row its opinion control and nothing else: an opinion targets the actor, which is still there, and a message targets a person, who is not.
- **No cover image or banner.** The largest thing on a person's screen should not be decoration.
- A photo is optional at every size; the monogram is the designed fallback, not a placeholder to be filled.
