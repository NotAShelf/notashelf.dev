export function initializePageAnimations(page: Document): void {
  const fadeElements = page.querySelectorAll(".fade-in");
  if (fadeElements.length > 0) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("visible");
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.1 },
    );
    for (const element of fadeElements) observer.observe(element);
  }
  page.querySelector(".scroll-arrow")?.classList.add("animate");
}
