export function sampleProjectCards(grid: HTMLElement): void {
  const count = Number(grid.dataset.shuffleCount);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("Featured projects must declare a positive card count");
  }

  const cards = Array.from(grid.children);
  if (cards.length > count) {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    grid.replaceChildren(...cards.slice(0, count));
  }
  grid.classList.remove("pre-shuffle-hide-grid");
}
