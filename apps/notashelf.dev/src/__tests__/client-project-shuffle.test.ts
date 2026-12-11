import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleProjectCards } from "../components/sample-project-cards";

function projectGrid(poolSize: number, count: number) {
  const grid = document.createElement("div");
  grid.dataset.shuffleCount = String(count);
  grid.className = "projects-grid pre-shuffle-hide-grid";
  const cards = Array.from({ length: poolSize }, () =>
    document.createElement("article"),
  );
  grid.append(...cards);
  return { grid, cards };
}

afterEach(() => vi.restoreAllMocks());

describe("sampled project grid", () => {
  it("keeps a random subset of the original cards and reveals the grid", () => {
    const { grid, cards } = projectGrid(4, 3);
    vi.spyOn(Math, "random").mockReturnValue(0);

    sampleProjectCards(grid);

    const selected = new Set(grid.children);
    expect(selected.size).toBe(3);
    expect(cards.filter((card) => selected.has(card))).toHaveLength(3);
    expect(selected.has(cards[3])).toBe(true);
    expect(grid.classList.contains("pre-shuffle-hide-grid")).toBe(false);
  });

  it("reveals a short pool without dropping or rearranging its cards", () => {
    const { grid, cards } = projectGrid(2, 5);

    sampleProjectCards(grid);

    expect([...grid.children]).toEqual(cards);
    expect(grid.classList.contains("pre-shuffle-hide-grid")).toBe(false);
  });
});
