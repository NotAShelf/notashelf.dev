import { POSTS_PATH } from "../../lib/postConstants";

const POST_PAGE_PREFIX = `${POSTS_PATH}/`;
const PAGE_NUMBER_PATTERN = /^[1-9][0-9]*$/;

export function watchPostPage(setPage: (page: number) => void): () => void {
  function restorePage() {
    const path = location.pathname.replace(/\/$/, "");
    if (path === POSTS_PATH) {
      setPage(1);
      return;
    }
    if (!path.startsWith(POST_PAGE_PREFIX)) return;

    const page = path.slice(POST_PAGE_PREFIX.length);
    if (PAGE_NUMBER_PATTERN.test(page)) setPage(Number(page));
  }

  window.addEventListener("popstate", restorePage);
  return () => window.removeEventListener("popstate", restorePage);
}

export function pushPostPage(page: number): void {
  const path = page === 1 ? POSTS_PATH : `${POSTS_PATH}/${page}`;
  if (path !== location.pathname) history.pushState(null, "", path);
}

export interface PostSearchState {
  searchTerm: string;
  activeTag: string;
  viewAll: boolean;
  recentlyUpdated: boolean;
}

export const POST_SEARCH_STORAGE_KEY = "post-search-state";

export const DEFAULT_POST_SEARCH_STATE: PostSearchState = {
  searchTerm: "",
  activeTag: "",
  viewAll: false,
  recentlyUpdated: false,
};

function isPostSearchState(value: unknown): value is PostSearchState {
  if (value === null || typeof value !== "object") return false;

  const state = value as Record<string, unknown>;
  return (
    typeof state.searchTerm === "string" &&
    typeof state.activeTag === "string" &&
    typeof state.viewAll === "boolean" &&
    typeof state.recentlyUpdated === "boolean"
  );
}

export function loadPostSearchState(): PostSearchState {
  try {
    const saved = sessionStorage.getItem(POST_SEARCH_STORAGE_KEY);
    if (!saved) return DEFAULT_POST_SEARCH_STATE;

    const parsed = JSON.parse(saved);
    return isPostSearchState(parsed) ? parsed : DEFAULT_POST_SEARCH_STATE;
  } catch {
    return DEFAULT_POST_SEARCH_STATE;
  }
}

// Browser storage restrictions must not prevent search from working.
export function savePostSearchState(state: PostSearchState): void {
  const serialized = JSON.stringify(state);
  try {
    sessionStorage.setItem(POST_SEARCH_STORAGE_KEY, serialized);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}

export function clearPostSearchState(): void {
  try {
    sessionStorage.removeItem(POST_SEARCH_STORAGE_KEY);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}
