/** Manual duel simulation slots are not persistent account identities. */
export const MANUAL_GUEST_SLOT = 'player2';

export function simulationLocalPlayerId(
  persistentId: string,
  role: 'local' | 'host' | 'guest',
  manualSession: boolean,
): string {
  return manualSession && role === 'guest' ? MANUAL_GUEST_SLOT : persistentId;
}
