import { describe, expect, it } from "vitest";

import type { SearchHit, SearchNode } from "@/lib/api/search-api";
import { captionsStand, layoutResults, type ResultItem } from "./results";

// The search's sections as Explore draws them (ExploreSearch.md:11, :13, :27, :29;
// ExplorePerson.md:3, :11, :13, :21): people under Profiles, then the topics
// under Tags, then the content under Posts and comments, each caption once,
// in the order served.

const text = (value: string) => ({ __typename: "ModeratedText", value, status: "NORMAL" });

const person = (id: string): SearchHit => ({
  node: { __typename: "User", id, handle: id, displayName: text(id), avatar: null } as unknown as SearchNode,
  score: null,
});
const tag = (name: string): SearchHit => ({
  node: { __typename: "Hashtag", id: `t-${name}`, name: text(name) } as unknown as SearchNode,
  score: null,
});
const post = (id: string): SearchHit => ({
  node: {
    __typename: "Post",
    id,
    title: text(id),
    createdAt: "2026-12-01T00:00:00Z",
    landing: null,
    author: { id: "a", handle: "a" },
    attachments: [],
    attachmentsStatus: "NORMAL",
  } as unknown as SearchNode,
  score: null,
});
const comment = (id: string): SearchHit => ({
  node: {
    __typename: "Comment",
    id,
    content: text(id),
    createdAt: "2026-12-01T00:00:00Z",
    landing: null,
    post: { id: "p", title: { value: "root" } },
  } as unknown as SearchNode,
  score: null,
});

/** The layout's shape: a caption by its type, a row by its id. */
const shape = (items: readonly ResultItem[]) =>
  items.map((item) => (item.type === "row" ? item.id : item.type === "seam" ? `seam:${item.section}` : item.type));

const lay = (hits: readonly SearchHit[], kinds: Parameters<typeof layoutResults>[0]["kinds"] = [], hasMorePeople = false) =>
  shape(layoutResults({ query: "sal", hits, kinds, order: "newest", hasMorePeople, now: 0 }));

describe("the search's sections", () => {
  it("explore_search_md_11_13_each_section_stands_under_its_caption_in_the_served_order", () => {
    expect(lay([person("u1"), tag("saltmaps"), post("p1"), comment("c1")], [], true)).toEqual([
      "profilesLabel",
      "u1",
      "profilesDoor",
      "tagsLabel",
      "t-saltmaps",
      "contentLabel",
      "p1",
      "c1",
    ]);
  });

  it("explore_person_md_11_posts_and_comments_share_one_section_and_one_caption", () => {
    expect(lay([post("p1"), comment("c1"), post("p2")])).toEqual(["contentLabel", "p1", "c1", "p2"]);
  });

  it("explore_search_md_13_a_section_with_no_result_takes_no_caption", () => {
    expect(lay([person("u1"), post("p1")])).toEqual(["profilesLabel", "u1", "contentLabel", "p1"]);
    expect(lay([tag("saltmaps")])).toEqual(["tagsLabel", "t-saltmaps"]);
  });

  it("explore_person_md_21_profiles_alone_drops_only_the_peoples_caption_and_door", () => {
    expect(lay([person("u1"), person("u2")], ["profiles"], true)).toEqual(["u1", "u2"]);
  });

  // ExploreSearch.md:13 (round 88, jakob 2026-12-16): a caption stands only
  // while the filter's kinds reach more than one section.
  it("explore_search_md_27_tags_alone_stand_with_no_caption", () => {
    expect(lay([tag("a"), tag("b"), tag("c"), tag("d")], ["topics"])).toEqual(["t-a", "t-b", "t-c", "t-d"]);
  });

  it("explore_search_md_29_posts_comments_or_the_two_together_stand_with_no_caption", () => {
    for (const kinds of [["posts"], ["comments"], ["posts", "comments"]] as const) {
      expect(lay([post("p1"), comment("c1")], kinds), kinds.join()).toEqual(["p1", "c1"]);
    }
  });

  it("explore_search_md_13_two_sections_reached_stand_under_their_captions", () => {
    expect(lay([person("u1"), tag("a")], ["profiles", "topics"])).toEqual(["profilesLabel", "u1", "tagsLabel", "t-a"]);
    expect(lay([tag("a"), post("p1")], ["topics", "posts"])).toEqual(["tagsLabel", "t-a", "contentLabel", "p1"]);
    // Reached by the filter, not by what came back: one section served under
    // a filter that reaches two keeps its caption.
    expect(lay([post("p1")], ["profiles", "posts"])).toEqual(["contentLabel", "p1"]);
  });

  it("explore_search_md_13_captions_stand_reads_the_filter_not_the_rows", () => {
    expect(captionsStand([])).toBe(true);
    expect(captionsStand(["posts", "comments"])).toBe(false);
    expect(captionsStand(["topics"])).toBe(false);
    expect(captionsStand(["profiles"])).toBe(false);
    expect(captionsStand(["comments", "topics"])).toBe(true);
  });

  // The search pages on one cursor across its sections (api-spec "Search"):
  // a page that ends inside a section continues it, so the next page's rows
  // join that section under the caption already standing, never a second.
  it("a_next_page_continuing_a_section_stands_under_the_caption_already_there", () => {
    const first = [tag("a"), tag("b")];
    const next = [tag("c"), post("p1"), post("p2")];
    expect(lay([...first, ...next])).toEqual(["tagsLabel", "t-a", "t-b", "t-c", "contentLabel", "p1", "p2"]);
    expect(lay([...first, ...next]).filter((entry) => entry === "tagsLabel")).toHaveLength(1);
  });

  it("explore_search_md_15_under_ranked_the_seam_closes_the_head_inside_its_section_under_the_caption", () => {
    const hits: SearchHit[] = [{ ...tag("a"), score: 3.4 }, tag("b"), { ...post("p1"), score: 9.1 }, post("p2")];
    expect(shape(layoutResults({ query: "sal", hits, kinds: [], order: "ranked", hasMorePeople: false, now: 0 }))).toEqual([
      "tagsLabel",
      "t-a",
      "seam:tags",
      "t-b",
      "contentLabel",
      "p1",
      "seam:content",
      "p2",
    ]);
  });
});

// THE TAGS' DOOR, the profiles door's twin (ExploreSearch.md:17-27, round 88,
// jakob 2026-12-16). The cap of three and "more match" are the server's
// (`SearchConnection.hasMoreTags`); the layout closes the section with the door.
describe("the tags section's door (See all tags)", () => {
  const tags = (hasMoreTags: boolean, kinds: Parameters<typeof layoutResults>[0]["kinds"] = [], order: "newest" | "ranked" = "newest", hits: SearchHit[] = [tag("a"), tag("b"), tag("c"), post("p1")]) =>
    shape(layoutResults({ query: "s", hits, kinds, order, hasMorePeople: false, hasMoreTags, now: 0 }));

  it("explore_search_md_19_see_all_tags_closes_the_tags_section_when_more_match", () => {
    expect(tags(true)).toEqual(["tagsLabel", "t-a", "t-b", "t-c", "tagsDoor", "contentLabel", "p1"]);
  });

  it("explore_search_md_21_no_see_all_tags_when_three_or_fewer_match", () => {
    expect(tags(false)).toEqual(["tagsLabel", "t-a", "t-b", "t-c", "contentLabel", "p1"]);
  });

  it("explore_search_md_19_the_door_closes_the_section_also_when_it_is_the_last", () => {
    expect(tags(true, [], "newest", [tag("a"), tag("b"), tag("c")])).toEqual(["tagsLabel", "t-a", "t-b", "t-c", "tagsDoor"]);
  });

  it("explore_search_md_23_under_ranked_the_tags_seam_stands_before_the_door_and_a_tag_past_it_still_counts", () => {
    const hits: SearchHit[] = [{ ...tag("a"), score: 3.4 }, tag("b"), tag("c"), { ...post("p1"), score: 9.1 }];
    expect(tags(true, [], "ranked", hits)).toEqual([
      "tagsLabel",
      "t-a",
      "seam:tags",
      "t-b",
      "t-c",
      "tagsDoor",
      "contentLabel",
      "p1",
    ]);
  });

  it("explore_search_md_27_tags_alone_stand_with_no_caption_and_no_door", () => {
    expect(tags(true, ["topics"], "newest", [tag("a"), tag("b"), tag("c"), tag("d")])).toEqual(["t-a", "t-b", "t-c", "t-d"]);
  });

  it("the_two_doors_are_twins_each_closing_its_own_section", () => {
    const hits = [person("u1"), tag("a"), post("p1")];
    expect(shape(layoutResults({ query: "s", hits, kinds: [], order: "newest", hasMorePeople: true, hasMoreTags: true, now: 0 }))).toEqual([
      "profilesLabel",
      "u1",
      "profilesDoor",
      "tagsLabel",
      "t-a",
      "tagsDoor",
      "contentLabel",
      "p1",
    ]);
  });
});
