import { describe, expect, it } from "vitest";
import {
  readCatalogueState,
  selectProjects,
  writeCatalogueState,
  type CatalogueState,
  type ProjectRecord,
} from "../lib/projects/catalogue";

const project: ProjectRecord = {
  id: "example",
  title: "Example",
  description: "",
  sourceUrl: "https://example.com/project",
  startDate: "2025-01-01",
  active: true,
  tags: [],
  category: "tools",
};

const state: CatalogueState = {
  query: "",
  status: "all",
  category: "all",
  tags: [],
  sort: "newest",
};

const datedProjects: ProjectRecord[] = [
  { ...project, id: "unknown", title: "Aardvark", startDate: null },
  { ...project, id: "recent", title: "Zebra", startDate: "2026-01-01" },
  {
    ...project,
    id: "old-b",
    title: "alpha",
    startDate: "2024-01-01T00:00:00Z",
  },
  {
    ...project,
    id: "old-a",
    title: "Alpha",
    startDate: "2023-12-31T19:00:00-05:00",
  },
  { ...project, id: "old-c", title: "Beta", startDate: "2024-01-01" },
];

describe("selectProjects", () => {
  it("requires every search term across fields and ranks title matches above newer metadata matches", () => {
    const projects: ProjectRecord[] = [
      {
        ...project,
        id: "metadata",
        title: "Alpha",
        description: "NIX package infrastructure",
        tags: ["CACHE"],
        startDate: "2026-01-01",
      },
      {
        ...project,
        id: "partial-title",
        title: "Nix helper",
        description: "Inspect a binary cache",
        startDate: "2025-01-01",
      },
      {
        ...project,
        id: "title",
        title: "Nix Cache",
        startDate: "2024-01-01",
      },
      {
        ...project,
        id: "missing-term",
        title: "Nix helper",
        tags: ["store"],
      },
    ];

    expect(
      selectProjects(projects, {
        ...state,
        query: "  nIX\t cAcHe  ",
        sort: "relevance",
      }).map(({ id }) => id),
    ).toEqual(["title", "partial-title", "metadata"]);
  });

  it.each(["active", "inactive"] as const)(
    "combines %s status, category, exact tags, and search with AND semantics",
    (status) => {
      const projects: ProjectRecord[] = [
        { ...project, id: "active", title: "Cache", tags: ["Rust", "CLI"] },
        {
          ...project,
          id: "inactive",
          title: "Cache",
          tags: ["rust", "cli"],
          active: false,
        },
        {
          ...project,
          id: "wrong-category",
          title: "Cache",
          tags: ["Rust", "CLI"],
          category: "libraries",
        },
        { ...project, id: "one-tag", title: "Cache", tags: ["Rust"] },
        {
          ...project,
          id: "partial-tag",
          title: "Cache",
          tags: ["Rust", "CLI-extension"],
        },
        {
          ...project,
          id: "wrong-query",
          title: "Editor",
          tags: ["Rust", "CLI"],
        },
      ];

      expect(
        selectProjects(projects, {
          ...state,
          query: "cache",
          status,
          category: "tools",
          tags: ["RUST", "cli"],
        }).map(({ id }) => id),
      ).toEqual([status]);
    },
  );

  it.each([
    ["newest", ["recent", "old-a", "old-b", "old-c", "unknown"]],
    ["oldest", ["old-a", "old-b", "old-c", "recent", "unknown"]],
    ["relevance", ["recent", "old-a", "old-b", "old-c", "unknown"]],
  ] satisfies [CatalogueState["sort"], string[]][])(
    "sorts %s chronologically with unknown dates last and stable title/id ties",
    (sort, expected) => {
      expect(
        selectProjects(datedProjects, { ...state, sort }).map(({ id }) => id),
      ).toEqual(expected);
    },
  );

  it("sorts names independently of dates without reordering the input", () => {
    const originalOrder = datedProjects.map(({ id }) => id);
    expect(
      selectProjects(datedProjects, { ...state, sort: "name" }).map(
        ({ id }) => id,
      ),
    ).toEqual(["unknown", "old-a", "old-b", "old-c", "recent"]);
    expect(datedProjects.map(({ id }) => id)).toEqual(originalOrder);
  });
});

describe("catalogue URL state", () => {
  it("sanitizes unknown enums and trims and case-insensitively deduplicates repeated tags", () => {
    const params = new URLSearchParams();
    params.set("q", "  nix cache  ");
    params.set("status", "archived");
    params.set("category", "toString");
    params.set("sort", "random");
    for (const tag of [" Rust ", "rust", "", "  ", "Nix", " NIX "]) {
      params.append("tag", tag);
    }

    expect(readCatalogueState(params)).toEqual({
      query: "nix cache",
      status: "all",
      category: "all",
      tags: ["Rust", "Nix"],
      sort: "newest",
    });

    params.set("q", " \t ");
    expect(readCatalogueState(params).sort).toBe("newest");
  });

  it("roundtrips explicit filters and reserved characters while preserving unrelated repeated params", () => {
    const initial = new URLSearchParams(
      "campaign=first&campaign=second&q=stale&tag=old&tag=older&sort=oldest&status=inactive&category=web",
    );
    const next: CatalogueState = {
      query: "C++ & Nix",
      status: "active",
      category: "libraries",
      tags: ["C++", "Nix"],
      sort: "name",
    };
    const written = writeCatalogueState(next, initial);

    expect(readCatalogueState(new URLSearchParams(written.toString()))).toEqual(
      next,
    );
    expect(written.getAll("campaign")).toEqual(["first", "second"]);
    expect(written.getAll("tag")).toEqual(["C++", "Nix"]);
    expect(initial.getAll("tag")).toEqual(["old", "older"]);
    expect(initial.get("q")).toBe("stale");
  });

  it("omits controlled defaults and empty values when moving between searched and unsearched URLs", () => {
    const searched = writeCatalogueState({
      ...state,
      query: "  nix  ",
      tags: [" Rust ", "RUST", " "],
      sort: "relevance",
    });
    expect([...searched.entries()]).toEqual([
      ["q", "nix"],
      ["tag", "Rust"],
      ["sort", "relevance"],
    ]);

    const cleared = writeCatalogueState(state, searched);
    expect([...cleared.entries()]).toEqual([]);
    expect(readCatalogueState(cleared)).toEqual(state);

    const explicitNewest = writeCatalogueState({
      ...state,
      query: "nix",
      sort: "newest",
    });
    expect(readCatalogueState(explicitNewest).sort).toBe("newest");
    expect(explicitNewest.has("sort")).toBe(false);
    expect(
      readCatalogueState(writeCatalogueState({ ...state, sort: "relevance" }))
        .sort,
    ).toBe("relevance");
  });
});
