import { ShipClass } from '../game/engine/state';
import { isFlightMode } from '../game/flightMode';

function number(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value)) : fallback;
}
function option<T extends string>(value: unknown, values: readonly T[], fallback: T): T {
  return typeof value === 'string' && values.includes(value as T) ? value as T : fallback;
}
function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Reconstruct preferences at the persistent-data boundary; never spread saved objects. */
export function parseMenuSettings(value: unknown) {
  const saved = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const ships = [ShipClass.Interceptor, ShipClass.Standard, ShipClass.Dreadnought];
  const waves = ['classic', 'anomaly', 'blockade', 'swarm'];
  const selectedWaves = Array.isArray(saved.waveCompositions)
    ? waves.filter(wave => saved.waveCompositions instanceof Array && saved.waveCompositions.includes(wave))
    : waves;
  return {
    gameSpeed: Math.round(number(saved.gameSpeed, 1, 0.8, 1.5) * 100) / 100,
    unlimitedEnergy: flag(saved.unlimitedEnergy, false),
    boostersEnabled: flag(saved.boostersEnabled, true),
    boosterRate: option(saved.boosterRate, ['rare', 'normal', 'chaos'] as const, 'normal'),
    asteroidDensity: Math.round(number(saved.asteroidDensity, 5, 0, 10)),
    hazardsEnabled: flag(saved.hazardsEnabled, true),
    screenShake: number(saved.screenShake, 1, 0, 2),
    selectedFlightMode: isFlightMode(saved.selectedFlightMode) ? saved.selectedFlightMode : 'arcade' as const,
    selectedPreset: option(saved.selectedPreset, ['zen', 'standard', 'tactical', 'duel', 'chaos', 'custom'], 'standard'),
    musicIntensityProfile: option(saved.musicIntensityProfile, ['calm', 'balanced', 'tense'] as const, 'balanced'),
    waveCompositions: selectedWaves.length ? selectedWaves : waves,
    statFocus: Math.round(number(saved.statFocus, 0, -5, 5)),
    selectedShipClass: option(saved.selectedShipClass, ships, ShipClass.Standard),
    requiredWins: typeof saved.requiredWins === 'number' && [1, 3, 5, 10].includes(saved.requiredWins)
      ? saved.requiredWins : 1,
    p2StatFocus: Math.round(number(saved.p2StatFocus, 0, -5, 5)),
    p2SelectedShipClass: option(saved.p2SelectedShipClass, ships, ShipClass.Standard),
  };
}
