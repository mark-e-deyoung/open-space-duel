import { EntityType, type GameState } from '../game/engine/state';

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void>;
  mozRequestFullScreen?: () => Promise<void>;
  msRequestFullscreen?: () => Promise<void>;
}

interface FullscreenDocument extends Document {
  webkitExitFullscreen?: () => Promise<void>;
  mozCancelFullScreen?: () => Promise<void>;
  msExitFullscreen?: () => Promise<void>;
}

interface NavigatorStandalone extends Navigator {
  standalone?: boolean;
}

interface HudShip {
  stats?: { primaryColor?: string };
  isShieldActive?: boolean;
  isThrusting?: boolean;
  steeringDirection?: -1 | 0 | 1;
  invulnerabilityTimer?: number;
  energy?: number;
  maxEnergy?: number;
}

interface PlayerPanelHandles {
  root: HTMLDivElement;
  name: HTMLDivElement;
  score: HTMLDivElement;
  lives: HTMLDivElement;
}

interface EnergyBarHandles {
  root: HTMLDivElement;
  fill: HTMLDivElement;
  propulsion: HTMLDivElement;
  shield: HTMLDivElement;
  respawn: HTMLDivElement;
}

export interface HudPlayerPresentation {
  name: string;
  score: number;
  lives: number;
  hearts: string;
  color: string;
}

export interface HudEnergyPresentation {
  percent: number;
  barColor: string;
  shieldActive: boolean;
  respawning: boolean;
}

const MAX_CALLSIGN_LENGTH = 40;
const MAX_DISPLAY_LIVES = 20;
const MAX_DISPLAY_SCORE = 1_000_000_000_000;
const MAX_DISPLAY_WAVE = 1_000_000;
const MAX_COLOR_LENGTH = 64;

function isControlCharCode(code: number): boolean {
  return code <= 0x1f || code === 0x7f;
}

function stripControlChars(value: string): string {
  let out = '';
  let inControlRun = false;
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (isControlCharCode(code)) {
      if (!inControlRun) {
        out += ' ';
        inControlRun = true;
      }
    } else {
      out += ch;
      inControlRun = false;
    }
  }
  return out;
}

function boundedText(value: unknown, maxLength: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const normalized = stripControlChars(value).trim();
  if (!normalized) return fallback;
  return Array.from(normalized).slice(0, maxLength).join('');
}

function boundedInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function hasUnsafeColorChar(value: string): boolean {
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (isControlCharCode(code) || ch === ';' || ch === '{' || ch === '}') {
      return true;
    }
  }
  return false;
}

function boundedColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  if (
    value.length === 0 ||
    value.length > MAX_COLOR_LENGTH ||
    hasUnsafeColorChar(value)
  ) {
    return fallback;
  }
  return value;
}

export function buildHudPlayerPresentation(
  name: unknown,
  score: unknown,
  lives: unknown,
  color: unknown,
  fallbackColor: string,
): HudPlayerPresentation {
  const safeLives = boundedInteger(lives, 0, MAX_DISPLAY_LIVES, 0);
  return {
    name: boundedText(name, MAX_CALLSIGN_LENGTH, 'PILOT'),
    score: boundedInteger(
      score,
      -MAX_DISPLAY_SCORE,
      MAX_DISPLAY_SCORE,
      0,
    ),
    lives: safeLives,
    hearts: '❤️'.repeat(safeLives),
    color: boundedColor(color, fallbackColor),
  };
}

export function buildHudEnergyPresentation(
  ship: HudShip | null,
  color: string,
): HudEnergyPresentation {
  const energy =
    typeof ship?.energy === 'number' && Number.isFinite(ship.energy)
      ? ship.energy
      : 0;
  const maxEnergy =
    typeof ship?.maxEnergy === 'number' &&
    Number.isFinite(ship.maxEnergy) &&
    ship.maxEnergy > 0
      ? ship.maxEnergy
      : 100;
  const percent = Math.min(100, Math.max(0, (energy / maxEnergy) * 100));
  return {
    percent,
    barColor: percent > 40 ? color : percent > 15 ? '#ffaa00' : '#ff3333',
    shieldActive: ship?.isShieldActive === true,
    respawning:
      typeof ship?.invulnerabilityTimer === 'number' &&
      Number.isFinite(ship.invulnerabilityTimer) &&
      ship.invulnerabilityTimer > 0,
  };
}

export function buildHudPropulsionLabel(ship: HudShip | null): string {
  return [
    ship?.isThrusting ? 'FORWARD THRUST' : '',
    ship?.steeringDirection === -1 ? 'TURN LEFT' :
      ship?.steeringDirection === 1 ? 'TURN RIGHT' : '',
  ].filter(Boolean).join(' + ');
}

export function normalizeHudWave(value: unknown): number {
  return boundedInteger(value, 0, MAX_DISPLAY_WAVE, 0);
}

export class HUD {
  private readonly element: HTMLDivElement;
  private readonly localPanel: PlayerPanelHandles;
  private readonly remotePanel: PlayerPanelHandles;
  private readonly waveText: HTMLDivElement;
  private readonly pauseText: HTMLDivElement;
  private readonly pauseOverlay: HTMLDivElement;
  private readonly localEnergy: EnergyBarHandles;
  private readonly remoteEnergy: EnergyBarHandles;
  private readonly tauntBar: HTMLDivElement;
  private readonly soundButton: HTMLButtonElement;
  private readonly fullscreenWrap: HTMLDivElement;
  private readonly fullscreenButton: HTMLButtonElement;
  private currentSoundToggle?: () => void;
  private currentTaunt?: (emoji: string) => void;

  constructor(parent: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'ui-element';
    this.element.setAttribute('data-testid', 'hud');
    this.element.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      display: none;
      flex-direction: column;
      justify-content: space-between;
      box-sizing: border-box;
      padding: 20px;
      font-size: 20px;
      font-weight: bold;
      color: #fff;
    `;

    const topBar = document.createElement('div');
    topBar.className = 'hud-topbar';
    topBar.style.cssText =
      'display: flex; justify-content: space-between; width: 100%; padding-right: 52px; box-sizing: border-box; pointer-events: none;';

    this.localPanel = this.createPlayerPanel('p1-stats');
    this.remotePanel = this.createPlayerPanel('p2-stats');
    this.remotePanel.root.style.visibility = 'hidden';

    const wavePanel = document.createElement('div');
    wavePanel.setAttribute('data-testid', 'wave-display');
    wavePanel.style.cssText =
      'text-align: center; color: #ff00ff; font-size: 14px;';
    this.waveText = document.createElement('div');
    this.waveText.textContent = 'WAVE 0';
    this.pauseText = document.createElement('div');
    this.pauseText.style.cssText = 'font-size: 10px; color: #888; min-height: 12px;';
    wavePanel.append(this.waveText, this.pauseText);

    topBar.append(this.localPanel.root, wavePanel, this.remotePanel.root);
    this.element.appendChild(topBar);

    this.localEnergy = this.createEnergyBar();
    this.remoteEnergy = this.createEnergyBar();
    this.element.append(this.localEnergy.root, this.remoteEnergy.root);

    this.pauseOverlay = document.createElement('div');
    this.pauseOverlay.style.cssText =
      'position: absolute; inset: 0; display: none; align-items: center; justify-content: center; pointer-events: none;';
    const pausedBanner = document.createElement('h1');
    pausedBanner.setAttribute('data-testid', 'paused-banner');
    pausedBanner.textContent = 'PAUSED';
    pausedBanner.style.cssText =
      'color: #00ffcc; font-size: 48px; text-shadow: 0 0 20px #00ffcc;';
    this.pauseOverlay.appendChild(pausedBanner);
    this.element.appendChild(this.pauseOverlay);

    this.tauntBar = document.createElement('div');
    this.tauntBar.style.cssText =
      'position: absolute; bottom: calc(60px + env(safe-area-inset-bottom, 0px)); left: 50%; transform: translateX(-50%); pointer-events: auto; display: none; gap: 6px; z-index: 1100;';
    for (const taunt of [
      { id: '💀', title: 'Threat' },
      { id: '😎', title: 'Mock' },
      { id: '👏', title: 'Respect' },
      { id: '😱', title: 'Surprise' },
    ]) {
      const button = document.createElement('button');
      button.className = 'hud-taunt-btn';
      button.type = 'button';
      button.dataset.taunt = taunt.id;
      button.setAttribute('data-testid', `taunt-btn-${taunt.id}`);
      button.title = taunt.title;
      button.setAttribute('aria-label', `Send ${taunt.title.toLowerCase()} taunt`);
      button.textContent = taunt.id;
      button.style.cssText =
        'background: rgba(0,0,0,0.5); color: #fff; border: 1px solid rgba(255,255,255,0.2); min-width: 44px; min-height: 44px; padding: 4px 8px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; cursor: pointer; border-radius: 4px; font-size: 18px; transition: border-color 0.2s;';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.currentTaunt?.(taunt.id);
        button.style.borderColor = '#00ffcc';
        window.setTimeout(() => {
          button.style.borderColor = 'rgba(255,255,255,0.2)';
        }, 150);
      });
      this.tauntBar.appendChild(button);
    }
    this.element.appendChild(this.tauntBar);

    const soundWrap = document.createElement('div');
    soundWrap.style.cssText =
      'position: absolute; top: calc(10px + env(safe-area-inset-top, 0px)); right: calc(10px + env(safe-area-inset-right, 0px)); pointer-events: auto; z-index: 1100;';
    this.soundButton = document.createElement('button');
    this.soundButton.id = 'hud-sound-btn';
    this.soundButton.type = 'button';
    this.soundButton.setAttribute('data-testid', 'hud-sound-btn');
    this.soundButton.style.cssText =
      'background: rgba(0,0,0,0.5); color: #fff; border: 1px solid #fff; min-width: 44px; min-height: 44px; padding: 5px 8px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; cursor: pointer; border-radius: 4px; font-size: 14px;';
    this.soundButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.currentSoundToggle?.();
    });
    soundWrap.appendChild(this.soundButton);
    this.element.appendChild(soundWrap);

    this.fullscreenWrap = document.createElement('div');
    this.fullscreenWrap.style.cssText =
      'position: absolute; bottom: calc(8px + env(safe-area-inset-bottom, 0px)); left: 50%; transform: translateX(-50%); pointer-events: auto; display: none; z-index: 1100;';
    this.fullscreenButton = document.createElement('button');
    this.fullscreenButton.id = 'fullscreen-btn';
    this.fullscreenButton.type = 'button';
    this.fullscreenButton.setAttribute('data-testid', 'fullscreen-btn');
    this.fullscreenButton.textContent = 'FULLSCREEN';
    this.fullscreenButton.setAttribute('aria-label', 'Toggle fullscreen');
    this.fullscreenButton.style.cssText =
      'background: rgba(0,0,0,0.5); color: #fff; border: 1px solid #fff; min-width: 44px; min-height: 44px; padding: 8px 14px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; border-radius: 4px; cursor: pointer; font-size: 12px;';
    this.fullscreenButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.toggleFullscreen();
    });
    this.fullscreenWrap.appendChild(this.fullscreenButton);
    this.element.appendChild(this.fullscreenWrap);

    parent.appendChild(this.element);
  }

  public show(): void {
    this.element.style.display = 'flex';
  }

  public hide(): void {
    this.element.style.display = 'none';
  }

  public update(
    state: GameState,
    localPlayerId: string,
    remotePlayerId: string | null,
    soundEnabled = true,
    onSoundToggle?: () => void,
    onTaunt?: (emoji: string) => void,
    /** True for local multiplayer — shows P2 energy bar, hides taunts. */
    isLocalMultiplayer = false,
  ): void {
    this.currentSoundToggle = onSoundToggle;
    this.currentTaunt = onTaunt;

    const localShip = state.entities.find(
      (entity) =>
        entity.type === EntityType.Ship &&
        entity.ownerId === localPlayerId &&
        entity.isActive,
    );
    const remoteShip = remotePlayerId
      ? state.entities.find(
          (entity) =>
            entity.type === EntityType.Ship &&
            entity.ownerId === remotePlayerId &&
            entity.isActive,
        )
      : null;

    this.updatePlayerPanel(
      this.localPanel,
      buildHudPlayerPresentation(
        state.playerCallSigns[localPlayerId],
        state.score[localPlayerId],
        state.lives[localPlayerId] ?? 3,
        localShip?.stats?.primaryColor,
        '#00ffcc',
      ),
    );

    if (remotePlayerId) {
      this.remotePanel.root.style.visibility = 'visible';
      this.updatePlayerPanel(
        this.remotePanel,
        buildHudPlayerPresentation(
          state.playerCallSigns[remotePlayerId],
          state.score[remotePlayerId],
          state.lives[remotePlayerId] ?? 3,
          remoteShip?.stats?.primaryColor,
          '#ffaa00',
        ),
      );
    } else {
      this.remotePanel.root.style.visibility = 'hidden';
    }

    this.waveText.textContent = `WAVE ${normalizeHudWave(state.wave)}`;
    this.pauseText.textContent = state.isPaused ? '⏸ PAUSED' : '';
    this.pauseOverlay.style.display = state.isPaused ? 'flex' : 'none';

    const tauntsVisible = Boolean(remotePlayerId && onTaunt && !isLocalMultiplayer);
    this.tauntBar.style.display = tauntsVisible ? 'flex' : 'none';
    const energyBottom = tauntsVisible
      ? 'calc(114px + env(safe-area-inset-bottom, 0px))'
      : 'calc(64px + env(safe-area-inset-bottom, 0px))';

    if (isLocalMultiplayer) {
      this.updateEnergyBar(
        this.localEnergy,
        localShip ?? null,
        '#00ffcc',
        'p1-propulsion-state',
      );
      this.positionEnergyBar(this.localEnergy, 'left', energyBottom);
      this.updateEnergyBar(
        this.remoteEnergy,
        remoteShip ?? null,
        '#ffaa00',
        'p2-propulsion-state',
      );
      this.positionEnergyBar(this.remoteEnergy, 'right', energyBottom);
    } else {
      this.updateEnergyBar(
        this.localEnergy,
        localShip ?? null,
        '#00ffcc',
        'propulsion-state',
      );
      this.positionEnergyBar(this.localEnergy, 'center', energyBottom);
      this.remoteEnergy.root.style.display = 'none';
      delete this.remoteEnergy.propulsion.dataset.testid;
    }

    const soundIcon = soundEnabled ? '🔊' : '🔇';
    if (this.soundButton.textContent !== soundIcon) this.soundButton.textContent = soundIcon;
    this.soundButton.setAttribute(
      'aria-label',
      soundEnabled ? 'Mute game audio' : 'Enable game audio',
    );
    this.soundButton.title = soundEnabled ? 'Mute game audio' : 'Enable game audio';

    this.fullscreenWrap.style.display = this.supportsFullscreen()
      ? 'block'
      : 'none';
  }

  private createPlayerPanel(testId: string): PlayerPanelHandles {
    const root = document.createElement('div');
    root.setAttribute('data-testid', testId);
    root.className = 'hud-player-panel';
    root.style.minWidth = '0';

    const name = document.createElement('div');
    name.style.cssText = 'font-size: 13px; font-weight: bold;';

    const score = document.createElement('div');
    score.style.fontSize = '14px';

    const lives = document.createElement('div');
    lives.style.fontSize = '11px';

    root.append(name, score, lives);
    return { root, name, score, lives };
  }

  private updatePlayerPanel(
    panel: PlayerPanelHandles,
    model: HudPlayerPresentation,
  ): void {
    panel.name.textContent = model.name;
    panel.name.style.color = model.color;
    panel.score.textContent = model.score.toLocaleString();
    panel.lives.textContent = model.hearts;
  }

  private createEnergyBar(): EnergyBarHandles {
    const root = document.createElement('div');
    root.style.cssText =
      'position: absolute; bottom: calc(64px + env(safe-area-inset-bottom, 0px)); pointer-events: none; width: min(180px, calc(50vw - 28px)); display: none;';

    const label = document.createElement('div');
    label.textContent = 'ENERGY';
    label.style.cssText =
      'font-size: 10px; color: #888; text-align: center; margin-bottom: 2px;';

    const track = document.createElement('div');
    track.style.cssText =
      'height: 6px; background: rgba(255,255,255,0.1); border-radius: 3px; overflow: hidden;';
    const fill = document.createElement('div');
    fill.style.cssText =
      'height: 100%; width: 0%; background: #ff3333; border-radius: 3px; transition: width 0.1s, background 0.3s;';
    track.appendChild(fill);

    const propulsion = document.createElement('div');
    propulsion.style.cssText =
      'display: none; font-size: 10px; color: #65d9ff; text-align: center; margin-top: 2px;';

    const shield = document.createElement('div');
    shield.textContent = '🛡 SHIELD';
    shield.style.cssText =
      'display: none; font-size: 10px; text-align: center; margin-top: 2px;';

    const respawn = document.createElement('div');
    respawn.textContent = '✨ RESPAWN';
    respawn.style.cssText =
      'display: none; font-size: 10px; color: #ffcc00; text-align: center; margin-top: 2px;';

    root.append(label, track, propulsion, shield, respawn);
    return { root, fill, propulsion, shield, respawn };
  }

  private updateEnergyBar(
    handles: EnergyBarHandles,
    ship: HudShip | null,
    fallbackColor: string,
    propulsionTestId: string,
  ): void {
    if (!ship?.stats) {
      handles.root.style.display = 'none';
      delete handles.propulsion.dataset.testid;
      return;
    }

    // Preserve current-main fixed player energy colors; only name color is ship-specific.
    const baseColor = fallbackColor;
    const model = buildHudEnergyPresentation(ship, baseColor);
    handles.root.style.display = 'block';
    handles.fill.style.width = `${model.percent}%`;
    handles.fill.style.backgroundColor = model.barColor;
    const propulsionLabel = buildHudPropulsionLabel(ship);
    if (handles.propulsion.textContent !== propulsionLabel) {
      handles.propulsion.textContent = propulsionLabel;
    }
    handles.propulsion.style.display = propulsionLabel ? 'block' : 'none';
    if (propulsionLabel) handles.propulsion.dataset.testid = propulsionTestId;
    else delete handles.propulsion.dataset.testid;
    handles.shield.style.display = model.shieldActive ? 'block' : 'none';
    handles.shield.style.color = baseColor;
    handles.respawn.style.display = model.respawning ? 'block' : 'none';
  }

  private positionEnergyBar(
    handles: EnergyBarHandles,
    position: 'left' | 'center' | 'right',
    bottom: string,
  ): void {
    handles.root.style.left = '';
    handles.root.style.right = '';
    handles.root.style.transform = '';
    handles.root.style.bottom = bottom;
    if (position === 'left') {
      handles.root.style.left = 'calc(20px + env(safe-area-inset-left, 0px))';
    } else if (position === 'right') {
      handles.root.style.right = 'calc(20px + env(safe-area-inset-right, 0px))';
    } else {
      handles.root.style.left = '50%';
      handles.root.style.transform = 'translateX(-50%)';
    }
  }

  // ─── Fullscreen helpers ───────────────────────────────────────

  private supportsFullscreen(): boolean {
    if (
      (window.navigator as NavigatorStandalone).standalone ||
      window.matchMedia('(display-mode: standalone)').matches
    ) {
      return false;
    }
    const container = document.getElementById(
      'game-container',
    ) as FullscreenElement | null;
    return Boolean(
      container?.requestFullscreen ||
        container?.webkitRequestFullscreen ||
        container?.mozRequestFullScreen ||
        container?.msRequestFullscreen,
    );
  }

  private toggleFullscreen(): void {
    const container = document.getElementById(
      'game-container',
    ) as FullscreenElement | null;
    if (!container) return;

    const doc = document as FullscreenDocument;
    if (!doc.fullscreenElement) {
      if (container.requestFullscreen) {
        void container
          .requestFullscreen()
          .catch(() => this.togglePseudoFullscreen());
      } else if (container.webkitRequestFullscreen) {
        void container.webkitRequestFullscreen();
      } else if (container.mozRequestFullScreen) {
        void container.mozRequestFullScreen();
      } else if (container.msRequestFullscreen) {
        void container.msRequestFullscreen();
      }
      return;
    }

    if (doc.exitFullscreen) {
      void doc.exitFullscreen();
    } else if (doc.webkitExitFullscreen) {
      void doc.webkitExitFullscreen();
    } else if (doc.mozCancelFullScreen) {
      void doc.mozCancelFullScreen();
    } else if (doc.msExitFullscreen) {
      void doc.msExitFullscreen();
    }
    this.togglePseudoFullscreen(false);
  }

  private togglePseudoFullscreen(force?: boolean): void {
    const isPseudo = document.body.classList.toggle('pseudo-fullscreen', force);
    if (isPseudo) {
      document.body.style.position = 'fixed';
      document.body.style.top = '0';
      document.body.style.left = '0';
      document.body.style.width = '100%';
      document.body.style.height = '100%';
      document.body.style.zIndex = '9999';
      window.scrollTo(0, 1);
    } else {
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.left = '';
      document.body.style.width = '';
      document.body.style.height = '';
      document.body.style.zIndex = '';
    }
  }
}
