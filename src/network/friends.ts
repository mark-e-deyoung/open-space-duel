/**
 * Friends system — discover friends online and invite them to duels.
 *
 * Uses Nostr presence on room "osd-friends-v1" for online detection.
 * Friend list is stored in localStorage for persistence across sessions.
 *
 * Flow:
 *   1. Players exchange friend identifiers once (out-of-band — QR or link).
 *   2. Add friend → SPA stores the identifier and watches for their presence.
 *   3. Friend comes online → their application player ID is associated with the
 *      Trystero transport peer that emitted the accepted presence.
 *   4. INVITE → sends an addressed payload only to that transport peer; the
 *      receiver also verifies targetPlayerId and existing friendship.
 */

import { joinRoom as joinNostr } from 'trystero/nostr';
import type { TrysteroRoom } from '../game/net/lobby';

const STORAGE_KEY = 'osd-friends';
const FRIENDS_ROOM = 'osd-friends-v1';
const APP_ID = 'open-space-duel-friends';

export interface FriendEntry {
  playerId: string;
  callSign: string;
  addedAt: number;
  lastSeenAt: number | null;
  online: boolean;
}

export interface DuelInvitePresence {
  playerId: string;
  callSign: string;
  type: 'duel-invite';
  targetPlayerId: string;
  duelId: string;
  inviteCode: string;
}

export interface ParsedDuelInvite {
  duelId: string;
  friendId: string;
  friendName: string;
  inviteCode: string;
}

export type FriendListCallback = (friends: FriendEntry[]) => void;
export type DuelInviteCallback = (
  duelId: string,
  friendName: string,
  friendId: string,
  inviteCode: string,
) => void;

/** Build the addressed presence payload used for a friend duel invite. */
export function buildDuelInvitePresence(
  senderPlayerId: string,
  senderCallSign: string,
  targetPlayerId: string,
  duelId: string,
  inviteCode?: string,
): DuelInvitePresence | null {
  if (!senderPlayerId || !targetPlayerId || !duelId) return null;
  return {
    playerId: senderPlayerId,
    callSign: senderCallSign,
    type: 'duel-invite',
    targetPlayerId,
    duelId,
    inviteCode: inviteCode || '',
  };
}

/**
 * Parse an incoming invite only when it is explicitly addressed to this player.
 * Legacy unaddressed broadcasts are intentionally rejected.
 */
export function parseDuelInvitePresence(
  data: Record<string, unknown>,
  myPlayerId: string,
): ParsedDuelInvite | null {
  if (data.type !== 'duel-invite') return null;

  const friendId = typeof data.playerId === 'string' ? data.playerId : '';
  const friendName = typeof data.callSign === 'string' ? data.callSign : '';
  const targetPlayerId =
    typeof data.targetPlayerId === 'string' ? data.targetPlayerId : '';
  const duelId = typeof data.duelId === 'string' ? data.duelId : '';
  const inviteCode =
    typeof data.inviteCode === 'string' ? data.inviteCode : '';

  if (!friendId || !targetPlayerId || !duelId) return null;
  if (targetPlayerId !== myPlayerId) return null;
  if (friendId === myPlayerId) return null;

  return { duelId, friendId, friendName, inviteCode };
}

export class FriendsManager {
  private friends: Map<string, FriendEntry> = new Map();
  private room: TrysteroRoom | null = null;
  private onUpdate: FriendListCallback | null = null;
  private onInvite: DuelInviteCallback | null = null;
  private myPlayerId: string;
  private myCallSign: string;
  private presenceInterval: ReturnType<typeof setInterval> | null = null;
  /** Application player ID → currently observed Trystero transport peer ID. */
  private friendPeerIds: Map<string, string> = new Map();
  /** Reverse index used to mark the correct friend offline on transport leave. */
  private peerFriendIds: Map<string, string> = new Map();

  constructor(playerId: string, callSign: string) {
    this.myPlayerId = playerId;
    this.myCallSign = callSign;
    this.load();
  }

  /** Start listening for friends' presence. */
  start(): void {
    if (this.room) return;
    try {
      this.room = joinNostr(
        { appId: APP_ID },
        FRIENDS_ROOM,
      ) as unknown as TrysteroRoom;

      const [, getPresence] = this.room.makeAction('presence');
      getPresence((data: unknown, peerId: string) => {
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;
        this.handlePresence(data as Record<string, unknown>, peerId);
      });

      this.room.onPeerLeave((peerId: string) => {
        this.handlePeerLeave(peerId);
      });

      // Broadcast own presence
      this.broadcastPresence();
      this.presenceInterval = setInterval(
        () => this.broadcastPresence(),
        15000,
      );
    } catch {
      console.warn('[Friends] Failed to join friends room');
    }
  }

  /** Stop listening. */
  stop(): void {
    if (this.presenceInterval) {
      clearInterval(this.presenceInterval);
      this.presenceInterval = null;
    }
    if (this.room) {
      try {
        this.room.leave();
      } catch {
        /* ignore */
      }
      this.room = null;
    }
    this.friendPeerIds.clear();
    this.peerFriendIds.clear();

    // Mark all friends offline
    let changed = false;
    for (const [, friend] of this.friends) {
      if (friend.online) {
        friend.online = false;
        changed = true;
      }
    }
    if (changed) this.notify();
  }

  // ── Friend list management ───────────────────────────────────────────

  /** Generate a short 6-digit hash. Not currently resolvable as an identity. */
  static generateFriendCode(playerId: string): string {
    let hash = 0;
    for (let i = 0; i < playerId.length; i++) {
      hash = ((hash << 5) - hash + playerId.charCodeAt(i)) | 0;
    }
    return (Math.abs(hash) % 1000000).toString().padStart(6, '0');
  }

  /** Add a friend by player ID and call sign. */
  addFriend(playerId: string, callSign: string): FriendEntry {
    if (this.friends.has(playerId)) return this.friends.get(playerId)!;
    const entry: FriendEntry = {
      playerId,
      callSign: callSign || 'Unknown Pilot',
      addedAt: Date.now(),
      lastSeenAt: null,
      online: false,
    };
    this.friends.set(playerId, entry);
    this.save();
    this.notify();
    return entry;
  }

  /** Remove a friend. */
  removeFriend(playerId: string): void {
    this.friends.delete(playerId);
    const peerId = this.friendPeerIds.get(playerId);
    if (peerId) this.peerFriendIds.delete(peerId);
    this.friendPeerIds.delete(playerId);
    this.save();
    this.notify();
  }

  /** Get all friends sorted by online status then name. */
  getFriends(): FriendEntry[] {
    return [...this.friends.values()].sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.callSign.localeCompare(b.callSign);
    });
  }

  /** Get my friend code (currently the shareable player ID). */
  getMyFriendCode(): string {
    return this.myPlayerId;
  }

  /** Get my call sign. */
  getMyCallSign(): string {
    return this.myCallSign;
  }

  /** Set callback for friend list changes. */
  set onFriendListUpdate(cb: FriendListCallback) {
    this.onUpdate = cb;
  }

  /** Set callback for incoming duel invites. */
  set onDuelInvite(cb: DuelInviteCallback) {
    this.onInvite = cb;
  }

  // ── Internal ──────────────────────────────────────────────────────────

  private rememberFriendPeer(playerId: string, peerId: string): void {
    if (!peerId) return;
    const previousPeerId = this.friendPeerIds.get(playerId);
    if (previousPeerId && previousPeerId !== peerId) {
      this.peerFriendIds.delete(previousPeerId);
    }
    const previousPlayerId = this.peerFriendIds.get(peerId);
    if (previousPlayerId && previousPlayerId !== playerId) {
      this.friendPeerIds.delete(previousPlayerId);
    }
    this.friendPeerIds.set(playerId, peerId);
    this.peerFriendIds.set(peerId, playerId);
  }

  private handlePeerLeave(peerId: string): void {
    const playerId = this.peerFriendIds.get(peerId);
    if (!playerId) return;
    this.peerFriendIds.delete(peerId);
    if (this.friendPeerIds.get(playerId) === peerId) {
      this.friendPeerIds.delete(playerId);
    }

    const friend = this.friends.get(playerId);
    if (!friend || !friend.online) return;
    friend.online = false;
    friend.lastSeenAt = Date.now();
    this.save();
    this.notify();
  }

  private handlePresence(
    data: Record<string, unknown>,
    transportPeerId: string,
  ): void {
    const type = typeof data.type === 'string' ? data.type : '';

    if (type === 'duel-invite') {
      const invite = parseDuelInvitePresence(data, this.myPlayerId);
      if (!invite || !this.onInvite) return;

      // The shared room is a discovery transport, not an authorization boundary.
      // Only already-accepted friends may trigger invite UI.
      const friend = this.friends.get(invite.friendId);
      if (!friend) return;

      this.rememberFriendPeer(invite.friendId, transportPeerId);
      friend.online = true;
      friend.lastSeenAt = Date.now();
      if (invite.friendName) friend.callSign = invite.friendName;
      this.save();
      this.notify();

      this.onInvite(
        invite.duelId, friend.callSign, invite.friendId, invite.inviteCode,
      );
      return;
    }

    const playerId = typeof data.playerId === 'string' ? data.playerId : '';
    const callSign = typeof data.callSign === 'string' ? data.callSign : '';
    if (!playerId) return;

    // Online presence. Learn a transport destination only for accepted friends.
    const friend = this.friends.get(playerId);
    if (friend) {
      this.rememberFriendPeer(playerId, transportPeerId);
      friend.online = true;
      friend.lastSeenAt = Date.now();
      if (callSign) friend.callSign = callSign;
      this.save();
      this.notify();
    }
  }

  private broadcastPresence(): void {
    if (!this.room) return;
    try {
      const [sendPresence] = this.room.makeAction('presence');
      // Presence is best effort. The transport sender is asynchronous, so
      // consume its rejection as well as any synchronous setup failure.
      void Promise.resolve(sendPresence({
        playerId: this.myPlayerId,
        callSign: this.myCallSign,
        type: 'presence',
      })).catch(() => { /* ignore */ });
    } catch {
      /* ignore */
    }
  }

  /** Send a duel invite only to the currently observed transport peer. */
  async sendDuelInvite(
    friendId: string, duelId: string, inviteCode?: string,
  ): Promise<void> {
    if (!this.room) {
      throw new Error('Friend presence is not currently connected');
    }
    const payload = buildDuelInvitePresence(
      this.myPlayerId,
      this.myCallSign,
      friendId,
      duelId,
      inviteCode,
    );
    if (!payload) throw new Error('Invalid friend invite identifiers');

    const targetPeerId = this.friendPeerIds.get(friendId);
    if (!targetPeerId) {
      // Do not fall back to a room-wide broadcast: it would leak duel/invite
      // metadata to unrelated participants. An online friend should have an
      // observed peer mapping from presence before the invite UI is enabled.
      throw new Error('Friend transport peer is not currently available');
    }

    const room = this.room;
    try {
      const [sendPresence] = room.makeAction('presence');
      // Await transport errors and reject a known disconnect during the send.
      // Completion is not an acknowledgement from the receiving application.
      await sendPresence(payload, targetPeerId);
      if (this.room !== room || this.friendPeerIds.get(friendId) !== targetPeerId) {
        throw new Error('Friend transport changed while sending the invite');
      }
    } catch (error) {
      throw new Error('Failed to send targeted friend invite', { cause: error });
    }
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const list: FriendEntry[] = JSON.parse(raw);
      for (const friend of list) {
        friend.online = false; // reset on load
        this.friends.set(friend.playerId, friend);
      }
    } catch {
      /* corrupted storage */
    }
  }

  private save(): void {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify([...this.friends.values()]),
      );
    } catch {
      /* quota exceeded */
    }
  }

  private notify(): void {
    if (this.onUpdate) this.onUpdate(this.getFriends());
  }
}
