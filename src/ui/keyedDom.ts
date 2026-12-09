/** Reorder only changed cards, preserving the active control across real moves. */
export function reconcileKeyedCards(container: HTMLElement, cards: readonly HTMLElement[]): void {
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && container.contains(active) ? active : null;
  for (let index = 0; index < cards.length; index++) {
    const card = cards[index]!;
    const current = container.children.item(index);
    if (current !== card) container.insertBefore(card, current);
  }
  // DOM insertion can blur an existing focused descendant even when its node survives.
  if (focused?.isConnected && document.activeElement !== focused && !focused.matches(':disabled')) {
    focused.focus({ preventScroll: true });
  }
}
