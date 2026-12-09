export type ProjectCategory =
  | "nix"
  | "tools"
  | "desktop"
  | "libraries"
  | "web"
  | "experiments";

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
  status: "all" | "active" | "inactive";
  category: ProjectCategory | "all";
  tags: string[];
  sort: "newest" | "oldest" | "name" | "relevance";
}

export const categories: readonly { id: ProjectCategory; label: string }[] = [
  { id: "nix", label: "Nix & infrastructure" },
  { id: "tools", label: "Developer tools" },
  { id: "desktop", label: "Desktop & Linux" },
  { id: "libraries", label: "Libraries" },
  { id: "web", label: "Web & services" },
  { id: "experiments", label: "Experiments" },
];

const projectCategories: Partial<Record<string, ProjectCategory>> = {
  adifox: "nix",
  bagel: "web",
  basix: "nix",
  batmon: "desktop",
  bsix: "libraries",
  catapi: "web",
  circus: "nix",
  direnvnvim: "tools",
  dix: "nix",
  drvq: "nix",
  "duo-flake": "nix",
  eh: "nix",
  everysha256hash: "experiments",
  evix: "libraries",
  flint: "nix",
  flipoff: "experiments",
  gcolor: "desktop",
  "gh-notify": "tools",
  goblin: "web",
  hallmark: "libraries",
  hjem: "nix",
  hyprascii: "experiments",
  hyprkeys: "desktop",
  inquisitor: "tools",
  ioshelfka: "nix",
  iris: "web",
  knell: "libraries",
  laden: "desktop",
  licenseit: "tools",
  lithic: "desktop",
  lychee: "desktop",
  manban: "web",
  mdlinkt: "tools",
  microfetch: "desktop",
  micros: "nix",
  misstep: "libraries",
  mpvrc: "libraries",
  narnia: "nix",
  ncro: "nix",
  ndg: "nix",
  nff: "desktop",
  nh: "nix",
  "nix-bindings": "libraries",
  "nix-evaluator-stats": "nix",
  "nix-hash": "libraries",
  "nix-installable": "libraries",
  "nix-oci": "nix",
  "nixdg-ninja": "nix",
  nixdoc: "libraries",
  nixhtml: "web",
  nixon: "libraries",
  "nixos-core": "nix",
  nixpkgs: "nix",
  nodus: "tools",
  "notashelf-dev": "web",
  np: "desktop",
  nuff: "tools",
  nvf: "nix",
  nyx: "nix",
  nyxexprs: "nix",
  oracle: "nix",
  rags: "desktop",
  rns: "libraries",
  rom: "nix",
  schizofox: "nix",
  searcli: "tools",
  slight: "desktop",
  smfh: "nix",
  spam: "nix",
  sprintnvim: "tools",
  ssa: "desktop",
  stash: "desktop",
  statixnvim: "tools",
  "syntax-gaslightingnvim": "experiments",
  tack: "nix",
  tailray: "desktop",
  tct: "tools",
  tempus: "tools",
  "tree-sitter-direnv": "libraries",
  "tree-sitter-rhai": "libraries",
  tuigreet: "desktop",
  unphish: "web",
  wallpkgs: "nix",
  watchdog: "web",
  watt: "desktop",
  "xdg-utilsnu": "desktop",
  zenver: "experiments",
};

export function classifyProject(id: string): ProjectCategory {
  const key = id.toLowerCase();
  return Object.hasOwn(projectCategories, key)
    ? (projectCategories[key] ?? "experiments")
    : "experiments";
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
  const sort = state.sort === "relevance" && !query ? "newest" : state.sort;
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
    status: status === "active" || status === "inactive" ? status : "all",
    category: categories.find(({ id }) => id === category)?.id ?? "all",
    tags: normalizeTags(params.getAll("tag")),
    sort:
      sort === "newest" ||
      sort === "oldest" ||
      sort === "name" ||
      sort === "relevance"
        ? sort
        : "newest",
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
