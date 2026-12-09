/** Classic browser duel slots are not persistent account identities. */
export const MANUAL_GUEST_SLOT = 'player2';

export function simulationLocalPlayerId(
  persistentId: string,
  role: 'local' | 'host' | 'guest',
  usesClassicGuestSlot: boolean,
): string {
  return usesClassicGuestSlot && role === 'guest' ? MANUAL_GUEST_SLOT : persistentId;
}
