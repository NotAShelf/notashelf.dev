import { describe, expect, it, vi } from "vitest";
import {
  clearPostSearchState,
  DEFAULT_POST_SEARCH_STATE,
  loadPostSearchState,
  POST_SEARCH_STORAGE_KEY,
  pushPostPage,
  savePostSearchState,
  watchPostPage,
} from "../scripts/utils/post-search";

it("restores canonical post pages on Back and Forward without duplicate entries", async () => {
  history.replaceState(null, "", "/posts/2");
  const restorePage = vi.fn();
  const unwatchPage = watchPostPage(restorePage);
  try {
    pushPostPage(1);
    expect(location.pathname).toBe("/posts");

    pushPostPage(1);
    history.back();
    await vi.waitFor(() => expect(restorePage).toHaveBeenLastCalledWith(2));
    expect(location.pathname).toBe("/posts/2");

    history.forward();
    await vi.waitFor(() => expect(restorePage).toHaveBeenLastCalledWith(1));
    expect(location.pathname).toBe("/posts");
  } finally {
    unwatchPage();
    history.replaceState(null, "", "/");
  }
});

it("accepts trailing slashes but ignores paths that are not post listings", () => {
  const restorePage = vi.fn();
  const unwatchPage = watchPostPage(restorePage);
  try {
    for (const path of [
      "/posts/",
      "/posts/3/",
      "/posts//",
      "/posts/03",
      "/posts/0",
      "/posts/hello-world",
      "/posts-extra/2",
    ]) {
      history.replaceState(null, "", path);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
    expect(restorePage.mock.calls).toEqual([[1], [3]]);
  } finally {
    unwatchPage();
    history.replaceState(null, "", "/");
  }
});

describe("PostSearch storage", () => {
  it("persists the active search filters and clears them", () => {
    const state = {
      searchTerm: "nix",
      activeTag: "nixos",
      viewAll: true,
      recentlyUpdated: false,
    };

    savePostSearchState(state);
    expect(loadPostSearchState()).toEqual(state);
    clearPostSearchState();
    expect(loadPostSearchState()).toEqual(DEFAULT_POST_SEARCH_STATE);
  });

  it("keeps search usable when storage is denied and surfaces other errors", () => {
    const denied = vi.fn(() => {
      throw new DOMException("Storage is disabled", "SecurityError");
    });
    vi.stubGlobal("sessionStorage", {
      getItem: denied,
      setItem: denied,
      removeItem: denied,
    });
    try {
      expect(loadPostSearchState()).toEqual(DEFAULT_POST_SEARCH_STATE);
      expect(() =>
        savePostSearchState(DEFAULT_POST_SEARCH_STATE),
      ).not.toThrow();
      expect(clearPostSearchState).not.toThrow();

      const unexpected = new TypeError("Unexpected storage failure");
      denied.mockImplementation(() => {
        throw unexpected;
      });
      expect(() => savePostSearchState(DEFAULT_POST_SEARCH_STATE)).toThrow(
        unexpected,
      );
      expect(clearPostSearchState).toThrow(unexpected);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["stale state", '{"searchTerm":"nix","activeTag":"nixos","viewAll":true}'],
    ["invalid JSON", "not json"],
  ])("ignores %s in session storage", (_reason, raw) => {
    sessionStorage.setItem(POST_SEARCH_STORAGE_KEY, raw);
    expect(loadPostSearchState()).toEqual(DEFAULT_POST_SEARCH_STATE);
  });
});
