import {
  categories,
  readCatalogueState,
  selectProjects,
  writeCatalogueState,
  type CatalogueState,
  type ProjectCategory,
  type ProjectRecord,
} from "../lib/projectCatalogue";

const root = document.querySelector<HTMLElement>(".projects-index");

if (root) {
  const projects: ProjectRecord[] = JSON.parse(
    root.querySelector("#project-catalogue-data")!.textContent!,
  );
  const search = root.querySelector<HTMLInputElement>("#project-query")!;
  const sort = root.querySelector<HTMLSelectElement>("#project-sort")!;
  const results = root.querySelector<HTMLOListElement>("#project-results")!;
  const count = root.querySelector<HTMLElement>("#project-result-count")!;
  const empty = root.querySelector<HTMLElement>("[data-empty-results]")!;
  const activeFilters = root.querySelector<HTMLElement>(
    "[data-active-filters]",
  )!;
  const moreTags = root.querySelector<HTMLButtonElement>("[data-more-tags]")!;
  const tagButtons = [
    ...root.querySelectorAll<HTMLButtonElement>("[data-tag]"),
  ];
  const entries = new Map(
    [...results.querySelectorAll<HTMLLIElement>("[data-project-id]")].map(
      (entry) => [entry.dataset.projectId!, entry],
    ),
  );
  let state = readCatalogueState(new URLSearchParams(location.search));
  let tagsExpanded = false;
  let typingTimer: number | undefined;

  function updateUrl(method: "pushState" | "replaceState") {
    const url = new URL(location.href);
    url.search = writeCatalogueState(state, url.searchParams).toString();
    if (url.href !== location.href) history[method](null, "", url);
  }

  function focusSearch() {
    search.focus({ preventScroll: true });
    search.scrollIntoView({ block: "nearest", behavior: "instant" });
  }

  function addFilter(label: string, remove: () => void) {
    const button = document.createElement("button");
    button.type = "button";
    button.append(document.createTextNode(label));
    const close = document.createElement("span");
    close.textContent = "×";
    close.setAttribute("aria-hidden", "true");
    button.append(close);
    button.setAttribute("aria-label", `Remove filter: ${label}`);
    button.addEventListener("click", () => {
      remove();
      change();
      focusSearch();
    });
    activeFilters.append(button);
  }

  function render() {
    const matches = selectProjects(projects, state);
    const filtering =
      !!state.query.trim() ||
      state.status !== "all" ||
      state.category !== "all" ||
      state.tags.length > 0;
    search.value = state.query;
    sort.value = state.sort;
    root!
      .querySelectorAll<HTMLButtonElement>("[data-status]")
      .forEach((button) => {
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.status === state.status),
        );
      });
    root!
      .querySelectorAll<HTMLButtonElement>("[data-category]")
      .forEach((button) => {
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.category === state.category),
        );
      });
    tagButtons.forEach((button) => {
      const active = state.tags.some(
        (tag) => tag.toLowerCase() === button.dataset.tag,
      );
      button.setAttribute("aria-pressed", String(active));
      button.hidden =
        button.dataset.extraTag === "true" && !tagsExpanded && !active;
    });
    moreTags.setAttribute("aria-expanded", String(tagsExpanded));
    moreTags.textContent = tagsExpanded ? "Show less −" : "Show more +";
    root!.querySelector<HTMLElement>("[data-tag-hint]")!.hidden =
      state.tags.length < 2;
    root!
      .querySelectorAll<HTMLButtonElement>(
        ".results-summary [data-clear-filters]",
      )
      .forEach((button) => {
        button.hidden = !filtering;
      });
    activeFilters.replaceChildren();
    if (state.query.trim())
      addFilter(`Search: ${state.query}`, () => {
        state.query = "";
      });
    if (state.status !== "all")
      addFilter(state.status === "active" ? "Active" : "Inactive", () => {
        state.status = "all";
      });
    if (state.category !== "all")
      addFilter(
        categories.find((category) => category.id === state.category)!.label,
        () => {
          state.category = "all";
        },
      );
    for (const tag of state.tags)
      addFilter(tag, () => {
        state.tags = state.tags.filter((value) => value !== tag);
      });
    activeFilters.hidden = !filtering;
    const resultCount = `${matches.length} ${matches.length === 1 ? "project" : "projects"}`;
    count.textContent = filtering ? `${resultCount} found` : resultCount;
    empty.hidden = matches.length > 0;
    results.hidden = matches.length === 0;

    const fragment = document.createDocumentFragment();
    let previousYear = "";
    const chronological =
      state.sort === "newest" ||
      state.sort === "oldest" ||
      (state.sort === "relevance" && !state.query.trim());
    const matchedIds = new Set(matches.map((project) => project.id));
    for (const project of matches) {
      const entry = entries.get(project.id)!;
      entry.hidden = false;
      const year = project.startDate?.slice(0, 4) ?? "Undated";
      entry.querySelector<HTMLElement>("[data-year-heading]")!.hidden =
        !chronological || previousYear === year;
      previousYear = year;
      fragment.append(entry);
    }
    for (const [id, entry] of entries) {
      if (!matchedIds.has(id)) {
        entry.hidden = true;
        fragment.append(entry);
      }
    }
    results.replaceChildren(fragment);
  }

  function change(method: "pushState" | "replaceState" = "pushState") {
    clearTimeout(typingTimer);
    render();
    updateUrl(method);
  }

  root.querySelector("form")!.addEventListener("submit", (event) => {
    event.preventDefault();
    change();
  });
  search.addEventListener("input", () => {
    state.query = search.value;
    render();
    clearTimeout(typingTimer);
    typingTimer = window.setTimeout(() => updateUrl("replaceState"), 200);
  });
  sort.addEventListener("change", () => {
    state.sort = sort.value as CatalogueState["sort"];
    change();
  });
  root
    .querySelectorAll<HTMLButtonElement>("[data-status]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        state.status = button.dataset.status as CatalogueState["status"];
        change();
      });
    });
  root
    .querySelectorAll<HTMLButtonElement>("[data-category]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        state.category = button.dataset.category as ProjectCategory | "all";
        change();
      });
    });
  tagButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const tag = button.dataset.tag!;
      state.tags = state.tags.some((value) => value.toLowerCase() === tag)
        ? state.tags.filter((value) => value.toLowerCase() !== tag)
        : [...state.tags, tag];
      change();
    });
  });
  moreTags.addEventListener("click", () => {
    tagsExpanded = !tagsExpanded;
    render();
  });
  root
    .querySelectorAll<HTMLButtonElement>("[data-clear-filters]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        state = {
          ...readCatalogueState(new URLSearchParams()),
          sort: state.sort,
        };
        change();
        focusSearch();
      });
    });
  window.addEventListener("popstate", () => {
    clearTimeout(typingTimer);
    state = readCatalogueState(new URLSearchParams(location.search));
    render();
  });

  root.querySelector<HTMLElement>("[data-catalogue-controls]")!.hidden = false;
  root.querySelector<HTMLElement>("[data-category-index]")!.hidden = false;
  render();
}
