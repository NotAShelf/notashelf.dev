/**
 * @vitest-environment happy-dom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProjectShuffle from "../scripts/utils/project-shuffle";

function addCards(container: Element, count: number) {
  for (let i = 0; i < count; i++) {
    const card = document.createElement("div");
    card.className = "project-card pre-shuffle-hide";
    card.dataset.index = String(i);
    container.appendChild(card);
  }
}

describe("ProjectShuffle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => vi.useRealTimers());

  it("shows three shuffled cards on the homepage featured grid", () => {
    const section = document.createElement("section");
    section.dataset.shuffleCount = "3";

    const grid = document.createElement("div");
    grid.className = "projects-grid pre-shuffle-hide-grid";
    addCards(grid, 8);
    section.appendChild(grid);
    document.body.appendChild(section);

    new ProjectShuffle().setupClientSideShuffling();
    vi.runAllTimers();

    expect(grid.children).toHaveLength(3);
    const selected = Array.from(
      grid.children,
      (card) => (card as HTMLElement).dataset.index,
    );
    expect(new Set(selected).size).toBe(3);
    expect(
      selected.every((index) => Number(index) >= 0 && Number(index) < 8),
    ).toBe(true);
    expect(grid.classList.contains("pre-shuffle-hide-grid")).toBe(false);
    expect(
      Array.from(grid.children).every(
        (child) => !child.classList.contains("pre-shuffle-hide"),
      ),
    ).toBe(true);
  });

  it("shows five shuffled cards on the about page recent layout", () => {
    window.history.replaceState({}, "", "/about");

    const section = document.createElement("section");
    section.id = "projects-display";
    section.dataset.shuffleCount = "5";
    const container = document.createElement("div");
    container.className = "projects-grid pre-shuffle-hide-grid";
    addCards(container, 8);
    section.appendChild(container);
    document.body.appendChild(section);

    new ProjectShuffle().setupClientSideShuffling();
    vi.runAllTimers();

    const selected = Array.from(container.children);
    expect(selected).toHaveLength(5);
    expect(
      new Set(selected.map((card) => (card as HTMLElement).dataset.index)).size,
    ).toBe(5);
    expect(
      selected.every((card) => !card.classList.contains("pre-shuffle-hide")),
    ).toBe(true);
    expect(container.classList.contains("pre-shuffle-hide-grid")).toBe(false);
  });

  it("reveals every card when the pool is smaller than the requested count", () => {
    const section = document.createElement("section");
    section.dataset.shuffleCount = "5";
    const grid = document.createElement("div");
    grid.className = "projects-grid pre-shuffle-hide-grid";
    addCards(grid, 2);
    section.appendChild(grid);
    document.body.appendChild(section);

    new ProjectShuffle().setupClientSideShuffling();
    vi.runAllTimers();

    expect(grid.children).toHaveLength(2);
    expect(grid.querySelector(".pre-shuffle-hide")).toBeNull();
    expect(grid.classList.contains("pre-shuffle-hide-grid")).toBe(false);
  });
});
