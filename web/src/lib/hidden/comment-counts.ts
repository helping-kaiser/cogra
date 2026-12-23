// THE COMMENT COUNT AS THIS READER'S HIDES LEAVE IT (ReplyEntry.md:63). A card
// draws the number its list was read with, and the server counts that number
// per reader: once the reader hides or unhides someone, the numbers read
// before are out of date, on every list that is on screen or held.
//
// So a change of the confirmed hidden set marks the posts read so far, and a
// marked card reads its own number again when it is looked at: one small read
// a card, rather than each list reading itself whole.
//
// AN ANSWER STANDS OVER THE NUMBER IT CORRECTS, and over no other: it is kept
// under the post and the number its list served, so a list read again with
// another number has the last word. The thread's own total lands here too
// (`report`), since the two are one number.
//
// Plain TypeScript with no React in it, as `hidden-set.ts` is.

type Entry = {
  /** Null where the read did not answer: the list's own number stays. */
  readonly total: number | null;
  /** The marking this answered; an entry older than its post's marking is out of date. */
  readonly round: number;
};

const keyOf = (post: string, served: number) => `${post} ${served}`;

export class CommentCounts {
  private readonly entries = new Map<string, Entry>();
  /** The latest round each post was marked in. */
  private readonly marked = new Map<string, number>();
  private round = 0;
  /** The round each read in flight is for. */
  private readonly asking = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(private readonly read: (post: string) => Promise<number | null>) {}

  /** The count to draw for `post`, or null while its list's own number stands. */
  total(post: string, served: number): number | null {
    return this.entries.get(keyOf(post, served))?.total ?? null;
  }

  /** The round this count is out of date by, or null while it is current. */
  dueRound(post: string, served: number): number | null {
    const round = this.marked.get(post);
    if (round === undefined) return null;
    const entry = this.entries.get(keyOf(post, served));
    return entry !== undefined && entry.round >= round ? null : round;
  }

  snapshot = (): number => this.version;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The thread read its own total. It answers no marking: the card still asks. */
  report(post: string, served: number, total: number): void {
    const key = keyOf(post, served);
    this.entries.set(key, { total, round: this.entries.get(key)?.round ?? 0 });
    this.bump();
  }

  /** The hidden set changed: what was read for these posts is out of date. */
  expire(posts: Iterable<string>): void {
    this.round += 1;
    for (const post of posts) this.marked.set(post, this.round);
    this.bump();
  }

  /**
   * Reads a marked count again. An answer to a round that has passed is
   * dropped, and a read that fails keeps the number that stands and asks no
   * more: a count is not worth a fault on the card.
   */
  async refresh(post: string, served: number): Promise<void> {
    const round = this.dueRound(post, served);
    const key = keyOf(post, served);
    if (round === null || this.asking.get(key) === round) return;
    this.asking.set(key, round);
    const total = await this.read(post);
    if (this.asking.get(key) !== round) return;
    this.asking.delete(key);
    if (this.marked.get(post) !== round) return;
    this.entries.set(key, { total: total ?? this.total(post, served), round });
    this.bump();
  }

  /** Another reader: nothing of the last one's survives. */
  reset(): void {
    this.entries.clear();
    this.marked.clear();
    this.asking.clear();
    this.bump();
  }

  private bump(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}
