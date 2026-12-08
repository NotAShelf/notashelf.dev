/**
 * Client-side project shuffling utility for static deployments
 * Handles random project selection and DOM manipulation
 */

export class ProjectShuffle {
  private isInitialized = false;

  /**
   * Fisher-Yates shuffle algorithm
   */
  private shuffleArray<T>(array: T[]): T[] {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  /**
   * Get random sample from array without replacement
   */
  private randomSample<T>(array: T[], count: number): T[] {
    if (array.length <= count) return array;
    const shuffled = this.shuffleArray(array);
    return shuffled.slice(0, count);
  }

  private shuffleProjects(): void {
    const root = document.querySelector<HTMLElement>("[data-shuffle-count]");
    if (!root) return;

    const grid = root.querySelector(".projects-grid");
    const count = Number(root.dataset.shuffleCount);
    if (!grid || !count) return;

    const selected = this.randomSample(Array.from(grid.children), count);
    for (const card of selected) {
      card.classList.remove("pre-shuffle-hide");
    }
    grid.replaceChildren(...selected);
    grid.classList.remove("pre-shuffle-hide-grid");
  }

  /**
   * Initialize and perform shuffling
   */
  private initializeShuffle(): void {
    if (this.isInitialized) {
      return;
    }

    this.shuffleProjects();
    this.isInitialized = true;
  }

  /**
   * Setup client-side shuffling with proper timing
   */
  public setupClientSideShuffling(): void {
    const shuffle = () => {
      // Use setTimeout to ensure DOM is fully rendered
      setTimeout(() => this.initializeShuffle(), 100);
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", shuffle);
    } else {
      shuffle();
    }
  }
}

// Export singleton instance
export const projectShuffle = new ProjectShuffle();

// Export class for testing
export default ProjectShuffle;
