import { reconcileKeyedCards } from './keyedDom';
import type { RemoteDuel } from '../network/remoteDuelHost';

export interface RemoteDuelCardModel {
  duelId: string;
  title: string;
  hostName: string;
  sourceLabel: 'SERVER' | 'P2P';
  stateLabel: string;
  detailLabel: string;
  slotLabel: string | null;
  requiresInviteCode: boolean;
  canJoin: boolean;
  canSpectate: boolean;
}

export interface RemoteDuelListCallbacks {
  onJoin: (duel: RemoteDuel) => void;
  onSpectate?: (duel: RemoteDuel) => void;
  isTrusted?: (duel: RemoteDuel) => boolean;
}

interface CardEntry {
  duel: RemoteDuel;
  card: HTMLElement;
  title: HTMLElement;
  host: HTMLElement;
  meta: HTMLElement;
  slots: HTMLElement;
  inviteBadge: HTMLElement;
  joinButton: HTMLButtonElement;
  spectateButton: HTMLButtonElement;
}

function hasOpenHumanSlot(duel: RemoteDuel): boolean {
  if (!duel.slots) return true;
  return duel.slots.some(
    (slot) => slot.status === 'open' && slot.playerKind === 'human',
  );
}

export function buildRemoteDuelCardModel(
  duel: RemoteDuel,
): RemoteDuelCardModel {
  const occupiedSlots = duel.slots?.filter(
    (slot) => slot.status === 'occupied' || slot.status === 'reserved',
  ).length;
  const totalSlots = duel.slots?.length;
  const slotLabel =
    totalSlots === undefined
      ? null
      : `${occupiedSlots ?? 0}/${totalSlots} slots occupied`;

  const canJoin = duel.state === 'waiting' && hasOpenHumanSlot(duel);
  const canSpectate =
    duel.source === 'server-peer' &&
    duel.state === 'running' &&
    duel.capabilities?.includes('spectate') === true;

  return {
    duelId: duel.duelId,
    title: duel.title,
    hostName: duel.hostName,
    sourceLabel: duel.source === 'server-peer' ? 'SERVER' : 'P2P',
    stateLabel: duel.state.toUpperCase(),
    detailLabel: `${duel.strategy.toUpperCase()} · ${duel.shipClass}`,
    slotLabel,
    requiresInviteCode: duel.requiresInviteCode === true,
    canJoin,
    canSpectate,
  };
}

/**
 * Keyed, DOM-safe view for public-lobby duels.
 *
 * Existing card/button nodes are reused by duelId so a presence heartbeat does
 * not destroy focus or duplicate listeners. All remote/user-controlled strings
 * are written through textContent/attributes; no HTML strings are accepted.
 */
export class RemoteDuelListView {
  private readonly entries = new Map<string, CardEntry>();
  private readonly emptyState = document.createElement('p');

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: RemoteDuelListCallbacks,
  ) {
    this.emptyState.dataset.testid = 'remote-duels-empty';
    this.emptyState.style.cssText = 'font-size:14px;color:#b7c7cf;text-align:center;padding:12px;';
  }

  public render(incoming: readonly RemoteDuel[], emptyMessage = 'No active duels in range.'): void {
    const byId = new Map<string, RemoteDuel>();
    for (const duel of incoming) {
      if (byId.size >= 100) break;
      if (duel && typeof duel.duelId === 'string' && duel.duelId && !byId.has(duel.duelId)) byId.set(duel.duelId, duel);
    }
    const duels = [...byId.values()];
    const cards: HTMLElement[] = [];
    const wanted = new Set(duels.map((duel) => duel.duelId));

    for (const [duelId, entry] of this.entries) {
      if (!wanted.has(duelId)) {
        entry.card.remove();
        this.entries.delete(duelId);
      }
    }

    if (duels.length === 0) {
      this.emptyState.textContent = emptyMessage;
      this.container.appendChild(this.emptyState);
      return;
    }
    this.emptyState.remove();

    for (const duel of duels) {
      let entry = this.entries.get(duel.duelId);
      if (!entry) {
        entry = this.createCard(duel);
        this.entries.set(duel.duelId, entry);
      }
      entry.duel = duel;
      this.updateCard(entry, duel);
      cards.push(entry.card);
    }
    reconcileKeyedCards(this.container, cards);
  }

  public clear(): void {
    for (const entry of this.entries.values()) {
      entry.card.remove();
    }
    this.entries.clear();
    this.emptyState.remove();
  }

  private createCard(duel: RemoteDuel): CardEntry {
    const card = document.createElement('article');
    card.className = 'osd-duel-card';
    card.style.cssText = 'padding:12px;background:#111b21;border:1px solid #46545b;border-radius:8px;min-width:0;overflow-wrap:anywhere;margin-bottom:8px;';
    card.dataset.testid = 'remote-duel-card';
    card.dataset.duelId = duel.duelId;

    const header = document.createElement('div');
    header.className = 'osd-duel-card__header';
    header.style.cssText = 'display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;';

    const title = document.createElement('h3');
    title.className = 'osd-duel-card__title';
    title.style.cssText = 'font-size:16px;margin:0;color:#fff;';

    const sourceBadge = document.createElement('span');
    sourceBadge.className = 'osd-duel-card__source';
    sourceBadge.style.cssText = 'font-size:12px;color:#00ffcc;';
    sourceBadge.dataset.testid = 'remote-duel-source';
    header.append(title, sourceBadge);

    const host = document.createElement('p');
    host.className = 'osd-duel-card__host';
    host.style.cssText = 'font-size:12px;margin:6px 0;color:#b7c7cf;';

    const meta = document.createElement('p');
    meta.className = 'osd-duel-card__meta';
    meta.style.cssText = 'font-size:12px;margin:6px 0;color:#b7c7cf;';

    const slots = document.createElement('p');
    slots.className = 'osd-duel-card__slots';
    slots.style.cssText = 'font-size:12px;margin:6px 0;color:#b7c7cf;';

    const inviteBadge = document.createElement('span');
    inviteBadge.className = 'osd-duel-card__invite';
    inviteBadge.textContent = 'INVITE CODE';
    inviteBadge.hidden = true;

    const actions = document.createElement('div');
    actions.className = 'osd-duel-card__actions';
    actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;';

    const joinButton = document.createElement('button');
    joinButton.type = 'button';
    joinButton.className = 'osd-duel-card__join btn-join-public';
    joinButton.style.cssText = 'min-width:44px;min-height:44px;padding:8px 14px;border:1px solid #00ffcc;border-radius:6px;background:#00ffcc;color:#001710;font:inherit;cursor:pointer;';
    joinButton.dataset.testid = `join-game-${duel.duelId}`;
    joinButton.textContent = 'JOIN';

    const spectateButton = document.createElement('button');
    spectateButton.type = 'button';
    spectateButton.className = 'osd-duel-card__spectate btn-watch-duel';
    spectateButton.style.cssText = 'min-width:44px;min-height:44px;padding:8px 14px;border:1px solid #879ba5;border-radius:6px;background:#15212a;color:#fff;font:inherit;cursor:pointer;';
    spectateButton.dataset.testid = `watch-game-${duel.duelId}`;
    spectateButton.textContent = 'SPECTATE';

    const entry: CardEntry = {
      duel,
      card,
      title,
      host,
      meta,
      slots,
      inviteBadge,
      joinButton,
      spectateButton,
    };

    joinButton.addEventListener('click', () => {
      if (!joinButton.disabled) this.callbacks.onJoin(entry.duel);
    });
    spectateButton.addEventListener('click', () => {
      if (!spectateButton.disabled) this.callbacks.onSpectate?.(entry.duel);
    });

    actions.append(joinButton, spectateButton);
    card.append(header, host, meta, slots, inviteBadge, actions);
    return entry;
  }

  private updateCard(entry: CardEntry, duel: RemoteDuel): void {
    const model = buildRemoteDuelCardModel(duel);
    const sourceBadge = entry.card.querySelector<HTMLElement>(
      '[data-testid="remote-duel-source"]',
    );

    entry.card.dataset.duelId = model.duelId;
    entry.card.dataset.source = duel.source;
    entry.card.dataset.state = duel.state;
    entry.card.setAttribute(
      'aria-label',
      `${model.title}, ${model.sourceLabel}, ${model.stateLabel}`,
    );

    entry.title.textContent = model.title;
    entry.host.textContent = `Host: ${model.hostName}`;
    entry.meta.textContent = `${model.sourceLabel} · ${model.stateLabel} · ${model.detailLabel}`;
    const botNames = duel.slots?.filter((slot) => slot.playerKind === 'bot' && slot.status === 'occupied')
      .slice(0, 16).map((slot) => slot.displayName || 'BOT').join(', ');
    entry.slots.textContent = (model.slotLabel ?? '') + (botNames ? ` · Bots: ${botNames}` : '');
    entry.slots.hidden = model.slotLabel === null;
    entry.inviteBadge.hidden = !model.requiresInviteCode;

    if (sourceBadge) sourceBadge.textContent = this.callbacks.isTrusted?.(duel) === true ? 'KNOWN FINGERPRINT' : model.sourceLabel;

    entry.joinButton.disabled = !model.canJoin;
    entry.joinButton.setAttribute(
      'aria-label',
      `${model.requiresInviteCode ? 'Join with invite code' : 'Join'} ${model.title}`,
    );

    const showSpectate =
      this.callbacks.onSpectate !== undefined && model.canSpectate;
    entry.spectateButton.hidden = !showSpectate;
    entry.spectateButton.disabled = !showSpectate;
    entry.spectateButton.setAttribute(
      'aria-label',
      `Spectate ${model.title}`,
    );
  }
}
