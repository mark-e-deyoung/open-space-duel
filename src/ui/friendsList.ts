import { reconcileKeyedCards } from './keyedDom';

export interface FriendsListItem {
  playerId: string;
  callSign: string;
  isOnline: boolean;
  /** Already-formatted, non-sensitive recency text supplied by the adapter. */
  lastSeenLabel?: string;
}

export interface FriendCardModel {
  playerId: string;
  callSign: string;
  statusLabel: 'ONLINE' | 'OFFLINE';
  detailLabel: string;
  canInvite: boolean;
}

export interface FriendsListCallbacks {
  onInvite: (playerId: string) => void;
  onRemove: (playerId: string) => void;
}

interface FriendEntry {
  item: FriendsListItem;
  card: HTMLElement;
  name: HTMLElement;
  id: HTMLElement;
  status: HTMLElement;
  detail: HTMLElement;
  feedback: HTMLElement;
  inviteButton: HTMLButtonElement;
  removeButton: HTMLButtonElement;
}

export function buildFriendCardModel(item: FriendsListItem): FriendCardModel {
  const callSign = typeof item.callSign === 'string' && item.callSign.length > 0 ? Array.from(item.callSign).slice(0, 80).join('') : 'PILOT';
  const statusLabel = item.isOnline === true ? 'ONLINE' : 'OFFLINE';
  const detailLabel = item.isOnline === true
    ? 'Available now'
    : item.lastSeenLabel
      ? `Last seen ${item.lastSeenLabel}`
      : 'Last seen unknown';

  return {
    playerId: item.playerId,
    callSign,
    statusLabel,
    detailLabel,
    canInvite: item.isOnline === true,
  };
}

/**
 * Keyed DOM-safe friends list.
 *
 * Friend/call-sign/player-ID strings are always treated as text/attribute data.
 * Existing cards are reused by playerId so presence heartbeats do not destroy
 * focused controls or duplicate event handlers.
 */
export class FriendsListView {
  private readonly entries = new Map<string, FriendEntry>();
  private readonly emptyState: HTMLElement;

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: FriendsListCallbacks,
  ) {
    this.emptyState = document.createElement('p');
    this.emptyState.className = 'osd-friends-list__empty';
    this.emptyState.dataset.testid = 'friends-empty';
    this.emptyState.textContent = 'No friends added yet.';
  }

  public render(incoming: readonly FriendsListItem[]): void {
    const byId = new Map<string, FriendsListItem>();
    for (const item of incoming) {
      if (byId.size >= 100) break;
      if (item && typeof item.playerId === 'string' && item.playerId && !byId.has(item.playerId)) byId.set(item.playerId, item);
    }
    const items = [...byId.values()];
    const cards: HTMLElement[] = [];
    const wanted = new Set(items.map((item) => item.playerId));

    for (const [playerId, entry] of this.entries) {
      if (!wanted.has(playerId)) {
        entry.card.remove();
        this.entries.delete(playerId);
      }
    }

    if (items.length === 0) {
      if (!this.emptyState.isConnected) this.container.appendChild(this.emptyState);
      return;
    }
    this.emptyState.remove();

    for (const item of items) {
      let entry = this.entries.get(item.playerId);
      if (!entry) {
        entry = this.createCard(item);
        this.entries.set(item.playerId, entry);
      }
      entry.item = item;
      this.updateCard(entry, item);
      cards.push(entry.card);
    }
    reconcileKeyedCards(this.container, cards);
  }

  public clear(): void {
    for (const entry of this.entries.values()) entry.card.remove();
    this.entries.clear();
    this.emptyState.remove();
  }

  private createCard(item: FriendsListItem): FriendEntry {
    const card = document.createElement('article');
    card.className = 'osd-friend-card';
    card.style.cssText = 'padding:12px;background:#111b21;border:1px solid #46545b;border-radius:8px;min-width:0;overflow-wrap:anywhere;margin-bottom:8px;';
    card.dataset.testid = 'friend-card';

    const name = document.createElement('h3');
    name.className = 'osd-friend-card__name';
    name.style.cssText = 'font-size:16px;margin:0 0 4px;color:#fff;';

    const id = document.createElement('p');
    id.className = 'osd-friend-card__id';
    id.style.cssText = 'font-size:12px;margin:4px 0;color:#b7c7cf;';

    const status = document.createElement('span');
    status.className = 'osd-friend-card__status';
    status.dataset.testid = 'friend-status';

    const detail = document.createElement('p');
    detail.className = 'osd-friend-card__detail';
    detail.style.cssText = 'font-size:12px;margin:4px 0 8px;color:#b7c7cf;';

    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    feedback.style.cssText = 'font-size:12px;margin:4px 0;color:#00ffcc;';

    const actions = document.createElement('div');
    actions.className = 'osd-friend-card__actions';
    actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';

    const inviteButton = document.createElement('button');
    inviteButton.type = 'button';
    inviteButton.className = 'osd-friend-card__invite btn-invite-friend';
    inviteButton.style.cssText = 'min-width:44px;min-height:44px;padding:8px 14px;border:1px solid #00ffcc;border-radius:6px;background:#00ffcc;color:#001710;font:inherit;cursor:pointer;';
    inviteButton.dataset.testid = 'friend-invite';
    inviteButton.textContent = 'INVITE';

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'osd-friend-card__remove btn-remove-friend';
    removeButton.style.cssText = 'min-width:44px;min-height:44px;padding:8px 14px;border:1px solid #879ba5;border-radius:6px;background:#15212a;color:#fff;font:inherit;cursor:pointer;';
    removeButton.dataset.testid = 'friend-remove';
    removeButton.textContent = 'REMOVE';

    const entry: FriendEntry = {
      item,
      card,
      name,
      id,
      status,
      detail,
      feedback,
      inviteButton,
      removeButton,
    };

    inviteButton.addEventListener('click', () => {
      if (!inviteButton.disabled) {
        this.callbacks.onInvite(entry.item.playerId);
        entry.feedback.textContent = 'Invitation requested.';
      }
    });
    removeButton.addEventListener('click', () => {
      this.callbacks.onRemove(entry.item.playerId);
    });

    actions.append(inviteButton, removeButton);
    card.append(name, id, status, detail, actions, feedback);
    return entry;
  }

  private updateCard(entry: FriendEntry, item: FriendsListItem): void {
    const model = buildFriendCardModel(item);
    entry.card.dataset.playerId = model.playerId;
    entry.card.dataset.online = String(item.isOnline);
    entry.card.setAttribute(
      'aria-label',
      `${model.callSign}, ${model.statusLabel}`,
    );

    entry.name.textContent = model.callSign;
    entry.id.textContent = `ID: ${model.playerId.slice(0, 160)}`;
    entry.inviteButton.dataset.friendId = model.playerId;
    entry.removeButton.dataset.friendId = model.playerId;
    entry.status.textContent = model.statusLabel;
    entry.detail.textContent = model.detailLabel;

    entry.inviteButton.disabled = !model.canInvite;
    if (!model.canInvite) entry.feedback.textContent = '';
    entry.inviteButton.setAttribute('aria-label', `Invite ${model.callSign}`);
    entry.removeButton.setAttribute('aria-label', `Remove ${model.callSign}`);
  }
}
