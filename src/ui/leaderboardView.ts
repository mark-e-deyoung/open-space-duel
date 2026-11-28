import { installDialogFocusBoundary } from './dialogFocus';
import type { LeaderboardEntry } from '../network/scoresClient';

export type LeaderboardDisplayEntry = Pick<LeaderboardEntry, 'playerName' | 'score' | 'matches' | 'wins'>;

export interface LeaderboardRowModel {
  rank: number;
  playerName: string;
  score: number;
  matches: number;
  wins: number;
  winRate: string;
}

export interface LeaderboardViewCallbacks {
  onClose?: () => void;
}

const MAX_ROWS = 100;
const MAX_NAME_LENGTH = 80;
const MAX_SCORE = 1_000_000_000_000;
const MAX_COUNT = 1_000_000_000;

function boundedText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  const normalized = Array.from(value, (character) => {
    const code = character.codePointAt(0)!;
    return code < 32 || code === 127 ? ' ' : character;
  }).join('').trim().replace(/ {2,}/g, ' ');
  return Array.from(normalized).slice(0, maxLength).join('');
}

function boundedInteger(
  value: unknown,
  min: number,
  max: number,
  fallback = min,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export function buildLeaderboardRows(
  entries: readonly LeaderboardDisplayEntry[],
): LeaderboardRowModel[] {
  return entries.slice(0, MAX_ROWS).map((entry, index) => {
    const matches = boundedInteger(entry.matches, 0, MAX_COUNT);
    const wins = Math.min(matches, boundedInteger(entry.wins, 0, MAX_COUNT));
    return {
      rank: index + 1,
      playerName: boundedText(entry.playerName, MAX_NAME_LENGTH) || 'PILOT',
      score: boundedInteger(entry.score, -MAX_SCORE, MAX_SCORE, 0),
      matches,
      wins,
      winRate: matches > 0 ? `${Math.round((wins / matches) * 100)}%` : '—',
    };
  });
}

/** Text-only, bounded leaderboard with semantic table and native modal navigation. */
export class LeaderboardView {
  private readonly root: HTMLDialogElement;
  private readonly rows: HTMLTableSectionElement;
  private readonly table: HTMLTableElement;
  private readonly empty: HTMLParagraphElement;
  private readonly closeButton: HTMLButtonElement;
  private callbacks: LeaderboardViewCallbacks;
  private previousFocus: HTMLElement | null = null;

  constructor(parent: HTMLElement, callbacks: LeaderboardViewCallbacks = {}) {
    this.callbacks = callbacks;
    this.root = document.createElement('dialog');
    installDialogFocusBoundary(this.root);
    this.root.dataset.testid = 'leaderboard-view';
    this.root.setAttribute('aria-label', 'Leaderboard');
    this.root.style.cssText = 'box-sizing:border-box;width:min(94vw,760px);max-width:94vw;max-height:92dvh;padding:16px;background:#101c25;color:#fff;border:2px solid #ffcc66;border-radius:12px;overflow:auto;overscroll-behavior:contain;';
    this.root.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.close();
    });
    const heading = document.createElement('h2');
    heading.textContent = 'LEADERBOARD';
    heading.style.cssText = 'margin:0 0 12px;color:#ffdc77;text-align:center;overflow-wrap:anywhere;';
    this.table = document.createElement('table');
    this.table.setAttribute('aria-label', 'Pilot rankings');
    this.table.style.cssText = 'width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px;';
    const header = document.createElement('thead');
    const headerRow = document.createElement('tr');
    const columns = ['#', 'PILOT', 'SCORE', 'W-L', 'WIN%'];
    const widths = ['8%', '32%', '24%', '20%', '16%'];
    columns.forEach((label, index) => {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = label;
      cell.style.cssText = `width:${widths[index]};padding:8px 3px;color:#c8d6dd;font-size:12px;border-bottom:1px solid #879ba5;overflow-wrap:anywhere;`;
      if (label === '#') cell.setAttribute('aria-label', 'Rank');
      if (label === 'W-L') cell.setAttribute('aria-label', 'Wins and losses');
      if (label === 'WIN%') cell.setAttribute('aria-label', 'Win rate');
      headerRow.appendChild(cell);
    });
    header.appendChild(headerRow);
    this.rows = document.createElement('tbody');
    this.rows.dataset.testid = 'leaderboard-rows';
    this.table.append(header, this.rows);
    this.empty = document.createElement('p');
    this.empty.textContent = 'No leaderboard scores yet.';
    this.empty.style.cssText = 'padding:18px;text-align:center;color:#c8d6dd;';
    this.empty.hidden = true;
    this.closeButton = document.createElement('button');
    this.closeButton.type = 'button';
    this.closeButton.id = 'btn-leaderboard-close';
    this.closeButton.textContent = 'BACK';
    this.closeButton.style.cssText = 'display:block;min-width:44px;min-height:44px;margin:16px auto 0;padding:10px 24px;cursor:pointer;background:#00ffcc;color:#001710;border:1px solid #00ffcc;border-radius:6px;font:inherit;font-weight:bold;';
    this.closeButton.addEventListener('click', () => this.close());
    this.root.append(heading, this.table, this.empty, this.closeButton);
    parent.appendChild(this.root);
  }

  private close(): void {
    if (this.callbacks.onClose) this.callbacks.onClose();
    else this.hide();
  }

  public setCallbacks(callbacks: LeaderboardViewCallbacks): void {
    this.callbacks = callbacks;
  }

  public render(entries: readonly LeaderboardDisplayEntry[]): void {
    const models = buildLeaderboardRows(entries);
    this.empty.hidden = models.length > 0;
    this.table.hidden = models.length === 0;
    this.rows.replaceChildren(...models.map((row) => this.createRow(row)));
  }

  public show(entries?: readonly LeaderboardDisplayEntry[]): void {
    if (!this.root.open) {
      const active = document.activeElement;
      this.previousFocus = active instanceof HTMLElement ? active : null;
    }
    if (entries) this.render(entries);
    if (!this.root.open) this.root.showModal();
    queueMicrotask(() => {
      if (this.root.open && this.root.isConnected) this.closeButton.focus();
    });
  }

  public hide(): void {
    if (this.root.open) this.root.close();
    if (this.previousFocus?.isConnected) this.previousFocus.focus({ preventScroll: true });
    this.previousFocus = null;
  }

  public destroy(): void {
    this.hide();
    this.root.remove();
  }

  private createRow(row: LeaderboardRowModel): HTMLTableRowElement {
    const element = document.createElement('tr');
    const values = [String(row.rank), row.playerName, row.score.toLocaleString(), `${row.wins}-${Math.max(0, row.matches - row.wins)}`, row.winRate];
    values.forEach((value, index) => {
      const cell = document.createElement(index === 1 ? 'th' : 'td');
      if (cell instanceof HTMLTableCellElement && index === 1) cell.scope = 'row';
      cell.textContent = value;
      cell.style.cssText = 'padding:8px 3px;border-bottom:1px solid #46545b;color:#fff;text-align:left;vertical-align:top;overflow-wrap:anywhere;font-weight:normal;';
      element.appendChild(cell);
    });
    return element;
  }
}
