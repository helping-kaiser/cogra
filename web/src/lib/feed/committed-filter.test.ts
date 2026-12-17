// The feed's committed filter on this device (FeedSheet.md:55-57): kept per
// account, read back only where it is one this build holds.

import { beforeEach, describe, expect, it } from "vitest";

import { FEED_FILTER_DEFAULT } from "./feed-filter";
import {
  forgetCommittedFeedFilter,
  parseCommittedFilter,
  readCommittedFeedFilter,
  writeCommittedFeedFilter,
} from "./committed-filter";

const NARROWED = { ...FEED_FILTER_DEFAULT, kinds: ["posts", "comments"] as const };

describe("the committed feed filter", () => {
  beforeEach(() => window.localStorage.clear());

  it("keeps what Done committed per account, and a guest's apart", () => {
    writeCommittedFeedFilter("acct-1", NARROWED);
    expect(readCommittedFeedFilter("acct-1")).toEqual(NARROWED);
    expect(readCommittedFeedFilter("acct-2")).toBeNull();
    expect(readCommittedFeedFilter(null)).toBeNull();
    writeCommittedFeedFilter(null, FEED_FILTER_DEFAULT);
    expect(readCommittedFeedFilter(null)).toEqual(FEED_FILTER_DEFAULT);
  });

  it("never writes the saved default", () => {
    writeCommittedFeedFilter("acct-1", NARROWED);
    expect(window.localStorage.getItem("cogra.feed.default.acct-1")).toBeNull();
  });

  it("lets the filter go", () => {
    writeCommittedFeedFilter("acct-1", NARROWED);
    forgetCommittedFeedFilter("acct-1");
    expect(readCommittedFeedFilter("acct-1")).toBeNull();
  });

  it("reads nothing back from a value this build cannot hold", () => {
    expect(parseCommittedFilter("not json")).toBeNull();
    expect(parseCommittedFilter(JSON.stringify({ ...FEED_FILTER_DEFAULT, order: "sideways" }))).toBeNull();
  });

  // Round 88: the filter has no topic. A value an earlier build kept with one
  // reads back as its other axes, the topic dropped, so the feed never asks
  // the ranker with it.
  it("round_88_reads_a_kept_topic_back_without_it", () => {
    const kept = JSON.stringify({ ...NARROWED, topic: { id: "t-salt", name: "saltmaps" } });
    expect(parseCommittedFilter(kept)).toEqual(NARROWED);
    expect(parseCommittedFilter(kept)).not.toHaveProperty("topic");
  });
});
