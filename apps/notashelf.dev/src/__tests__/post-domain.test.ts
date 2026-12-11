import { getCollection } from "astro:content";
import { beforeEach, expect, it, vi } from "vitest";
import { ARCHIVE_PATH, POSTS_PATH } from "../lib/postConstants";
import {
  getArchivedPosts,
  getPostPath,
  getPostSearchIndex,
  getPostStaticPaths,
  getPublishedPosts,
  type PostEntry,
} from "../lib/postUtils";

vi.mock("astro:content", () => ({ getCollection: vi.fn() }));

function post(
  id: string,
  published: string,
  data: Partial<PostEntry["data"]> = {},
): PostEntry {
  return {
    id,
    collection: "posts",
    data: {
      title: id,
      date: new Date(published),
      category: "uncategorized",
      keywords: [],
      draft: false,
      archived: false,
      ...data,
    },
  };
}

const entries = [
  post("revised", "2025-01-01", {
    updated: new Date("2025-03-10"),
    keywords: ["rust"],
  }),
  post("minor-edit", "2025-02-26", {
    updated: new Date("2025-03-05"),
    keywords: ["nix"],
  }),
  post("new", "2025-03-03", { keywords: ["rust", "nix"] }),
  post("old/notes", "2025-03-01", { archived: true, keywords: ["archived"] }),
  post("draft", "2025-03-14", { draft: true, keywords: ["hidden"] }),
  post("archived-draft", "2025-03-15", { archived: true, draft: true }),
];

beforeEach(() => {
  vi.mocked(getCollection).mockImplementation(async (_, filter) =>
    filter ? entries.filter(filter) : [...entries],
  );
});

it("gives published posts exactly one detail route and drafts none", async () => {
  expect(
    (await getPostStaticPaths(POSTS_PATH)).map(({ params }) => params.slug),
  ).toEqual(["revised", "minor-edit", "new"]);
  expect(
    (await getPostStaticPaths(ARCHIVE_PATH)).map(({ params }) => params.slug),
  ).toEqual(["old/notes"]);
  expect((await getArchivedPosts()).map(getPostPath)).toEqual([
    "/archive/old/notes",
  ]);
});

it("orders the feed and spotlight by publication, while search promotes only significant edits", async () => {
  expect((await getPublishedPosts()).map(getPostPath)).toEqual([
    "/posts/new",
    "/archive/old/notes",
    "/posts/minor-edit",
    "/posts/revised",
  ]);

  const { allPosts, allTags } = await getPostSearchIndex();
  expect(allPosts.map(({ href }) => href)).toEqual([
    "/posts/revised",
    "/posts/new",
    "/posts/minor-edit",
  ]);
  expect(allPosts[0]).toMatchObject({
    date: "2025-01-01T00:00:00.000Z",
    updated: "2025-03-10T00:00:00.000Z",
    hasSignificantUpdate: true,
  });
  expect(allPosts[2]).toMatchObject({
    updated: "2025-03-05T00:00:00.000Z",
    hasSignificantUpdate: false,
  });
  expect(allTags).toEqual(["nix", "rust"]);
});
