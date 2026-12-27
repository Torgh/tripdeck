/** Brings a card into the middle of the view: gliding there, or at once when the system asks for less motion. */
export function scrollToCard(elementId: string, inline?: ScrollLogicalPosition) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(elementId)?.scrollIntoView({ behavior: still ? "instant" : "smooth", block: "center", inline });
}
