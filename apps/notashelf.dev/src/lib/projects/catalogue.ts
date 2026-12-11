export const categories = [
  { id: "nix", label: "Nix & infrastructure" },
  { id: "tools", label: "Developer tools" },
  { id: "desktop", label: "Desktop & Linux" },
  { id: "libraries", label: "Libraries" },
  { id: "web", label: "Web & services" },
  { id: "experiments", label: "Experiments" },
] as const;

export type ProjectCategory = (typeof categories)[number]["id"];

export const statuses = [
  { id: "all", label: "All projects" },
  { id: "active", label: "Active" },
  { id: "inactive", label: "Inactive" },
] as const;

export const sorts = [
  { id: "newest", label: "Newest started" },
  { id: "oldest", label: "Oldest started" },
  { id: "name", label: "Alphabetical" },
  { id: "relevance", label: "Relevance" },
] as const;

export interface ProjectRecord {
  id: string;
  title: string;
  description: string;
  sourceUrl: string;
  startDate: string | null;
  active: boolean;
  tags: string[];
  category: ProjectCategory;
}

export interface CatalogueState {
  query: string;
  status: (typeof statuses)[number]["id"];
  category: ProjectCategory | "all";
  tags: string[];
  sort: (typeof sorts)[number]["id"];
}

export function projectYear(date: ProjectRecord["startDate"]): string {
  return date?.slice(0, 4) ?? "Undated";
}

export function catalogueSort({ sort, query }: CatalogueState) {
  return sort === "relevance" && !query.trim() ? "newest" : sort;
}

function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const value of tags) {
    const tag = value.trim();
    const key = tag.toLowerCase();
    if (tag && !seen.has(key)) {
      seen.add(key);
      normalized.push(tag);
    }
  }
  return normalized;
}

export function selectProjects(
  projects: readonly ProjectRecord[],
  state: CatalogueState,
): ProjectRecord[] {
  const query = state.query.trim().toLowerCase();
  const terms = query ? query.split(/\s+/) : [];
  const requiredTags = normalizeTags(state.tags).map((tag) =>
    tag.toLowerCase(),
  );
  const sort = catalogueSort(state);
  const matches: {
    project: ProjectRecord;
    title: string;
    score: number;
    date: number | null;
  }[] = [];

  for (const project of projects) {
    if (
      state.status !== "all" &&
      project.active !== (state.status === "active")
    ) {
      continue;
    }
    if (state.category !== "all" && project.category !== state.category)
      continue;

    const tags = project.tags.map((tag) => tag.toLowerCase());
    if (!requiredTags.every((tag) => tags.includes(tag))) continue;

    const title = project.title.toLowerCase();
    const description = project.description.toLowerCase();
    let score = 0;
    const matchesQuery = terms.every((term) => {
      if (title.includes(term)) {
        score += 1;
        return true;
      }
      return (
        description.includes(term) || tags.some((tag) => tag.includes(term))
      );
    });
    if (!matchesQuery) continue;

    const date =
      sort === "name" || project.startDate === null
        ? NaN
        : Date.parse(project.startDate);
    matches.push({
      project,
      title,
      score,
      date: Number.isNaN(date) ? null : date,
    });
  }

  matches.sort((a, b) => {
    if (sort === "relevance" && a.score !== b.score) return b.score - a.score;
    if (sort !== "name") {
      if (a.date === null && b.date !== null) return 1;
      if (a.date !== null && b.date === null) return -1;
      if (a.date !== null && b.date !== null && a.date !== b.date) {
        return sort === "oldest" ? a.date - b.date : b.date - a.date;
      }
    }
    const titleOrder = a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
    if (titleOrder) return titleOrder;
    return a.project.id < b.project.id
      ? -1
      : a.project.id > b.project.id
        ? 1
        : 0;
  });
  return matches.map(({ project }) => project);
}

export function readCatalogueState(params: URLSearchParams): CatalogueState {
  const query = (params.get("q") ?? "").trim();
  const status = params.get("status");
  const category = params.get("category");
  const sort = params.get("sort");

  return {
    query,
    status: statuses.find(({ id }) => id === status)?.id ?? "all",
    category: categories.find(({ id }) => id === category)?.id ?? "all",
    tags: normalizeTags(params.getAll("tag")),
    sort: sorts.find(({ id }) => id === sort)?.id ?? "newest",
  };
}

export function writeCatalogueState(
  state: CatalogueState,
  params: URLSearchParams = new URLSearchParams(),
): URLSearchParams {
  const result = new URLSearchParams(params);
  for (const key of ["q", "status", "category", "tag", "sort"])
    result.delete(key);

  const query = state.query.trim();
  if (query) result.set("q", query);
  if (state.status !== "all") result.set("status", state.status);
  if (state.category !== "all") result.set("category", state.category);
  for (const tag of normalizeTags(state.tags)) result.append("tag", tag);
  if (state.sort !== "newest") {
    result.set("sort", state.sort);
  }
  return result;
}
