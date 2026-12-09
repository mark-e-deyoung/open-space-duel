import { installDialogFocusBoundary } from './dialogFocus';
export interface GameOverPlayerResult {
  name: string;
  score: number;
}

export interface GameOverResult {
  title?: string;
  actionLabel?: 'RETURN TO BASE' | 'NEXT ROUND';
  winnerName?: string;
  players: readonly GameOverPlayerResult[];
  canRematch?: boolean;
}

export interface GameOverViewModel {
  title: string;
  actionLabel: 'RETURN TO BASE' | 'NEXT ROUND';
  winnerLabel: string;
  players: Array<{ name: string; scoreLabel: string }>;
  canRematch: boolean;
}

export interface GameOverViewCallbacks {
  onRematch?: () => void;
  onFeedback?: (rating: number) => void;
  onReturnToMenu: () => void;
}

const MAX_SCORE = 1_000_000_000_000;
const MAX_TEXT_CODE_POINTS = 80;

function displayText(value: string): string {
  let text = '';
  let length = 0;
  // Stop at the display bound without splitting UTF-16 surrogate pairs or
  // allocating an array for an arbitrarily long stored/network name.
  for (const character of value) {
    if (length === MAX_TEXT_CODE_POINTS) break;
    text += character;
    length++;
  }
  return text;
}

function displayScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-MAX_SCORE, Math.min(MAX_SCORE, Math.trunc(value)));
}

export function buildGameOverViewModel(
  result: GameOverResult,
): GameOverViewModel {
  return {
    title: displayText(result.title || 'MATCH OVER'),
    actionLabel: result.actionLabel === 'NEXT ROUND' ? 'NEXT ROUND' : 'RETURN TO BASE',
    winnerLabel:
      result.winnerName && result.winnerName.length > 0
        ? `${displayText(result.winnerName)} WINS`
        : 'DRAW',
    players: result.players.slice(0, 100).map((player) => ({
      name: displayText(player.name.length > 0 ? player.name : 'PILOT'),
      scoreLabel: String(displayScore(player.score)),
    })),
    canRematch: result.canRematch === true,
  };
}

/** Text-only result presentation. Native dialog supplies keyboard containment and inert background. */
export class GameOverView {
  private readonly root: HTMLDialogElement;
  private readonly title: HTMLHeadingElement;
  private readonly winner: HTMLHeadingElement;
  private readonly scoreList: HTMLDivElement;
  private readonly feedback: HTMLDivElement;
  private readonly feedbackLabel: HTMLParagraphElement;
  private readonly ratingButtons: HTMLButtonElement[] = [];
  private readonly rematchButton: HTMLButtonElement;
  private readonly menuButton: HTMLButtonElement;
  private restoreFocusTo: HTMLElement | null = null;
  private feedbackSubmitted = false;
  public readonly shareContainer: HTMLDivElement;

  constructor(parent: HTMLElement, private readonly callbacks: GameOverViewCallbacks) {
    this.root = document.createElement('dialog');
    installDialogFocusBoundary(this.root);
    this.root.className = 'osd-game-over';
    this.root.dataset.testid = 'game-over-overlay';
    this.root.setAttribute('aria-label', 'Match results');
    this.root.style.cssText = 'box-sizing:border-box;width:min(94vw,640px);max-width:94vw;max-height:92dvh;padding:24px;background:#101c25;color:#fff;border:2px solid #00ffcc;border-radius:12px;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;';
    this.root.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.callbacks.onReturnToMenu();
    });

    const content = document.createElement('div');
    content.dataset.testid = 'game-over-screen';
    content.style.cssText = 'min-width:0;text-align:center;';
    this.title = document.createElement('h2');
    this.title.className = 'osd-game-over__title';
    this.title.dataset.testid = 'game-over-title';
    this.title.style.cssText = 'margin:0 0 16px;font-size:clamp(24px,6vw,36px);color:#00ffcc;';
    this.winner = document.createElement('h3');
    this.winner.className = 'osd-game-over__winner';
    this.winner.dataset.testid = 'game-over-winner';
    this.winner.style.cssText = 'font-size:22px;color:#ffcc66;';
    this.scoreList = document.createElement('div');
    this.scoreList.className = 'osd-game-over__scores';
    this.scoreList.dataset.testid = 'final-scores';

    this.feedback = document.createElement('div');
    this.feedback.dataset.testid = 'post-game-feedback';
    this.feedback.style.cssText = 'margin:20px 0;';
    const feedbackPrompt = document.createElement('p');
    feedbackPrompt.textContent = 'How was this match?';
    const ratingGroup = document.createElement('div');
    ratingGroup.setAttribute('role', 'group');
    ratingGroup.setAttribute('aria-label', 'Rate this match');
    ratingGroup.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:center;gap:6px;';
    this.feedbackLabel = document.createElement('p');
    this.feedbackLabel.setAttribute('role', 'status');
    for (let rating = 1; rating <= 5; rating++) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'feedback-star';
      button.dataset.rating = String(rating);
      button.textContent = `${rating} ★`;
      button.setAttribute('aria-label', `Rate match ${rating} of 5`);
      button.style.cssText = 'min-width:44px;min-height:44px;padding:6px;border:1px solid #879ba5;border-radius:6px;background:#15212a;color:#ffdc77;font:inherit;cursor:pointer;';
      button.addEventListener('click', () => {
        if (this.feedbackSubmitted) return;
        this.feedbackSubmitted = true;
        this.callbacks.onFeedback?.(rating);
        this.feedbackLabel.textContent = 'Thanks for the feedback!';
        this.ratingButtons.forEach((item) => {
          item.setAttribute('aria-disabled', 'true');
          item.setAttribute('aria-pressed', String(item === button));
        });
      });
      this.ratingButtons.push(button);
      ratingGroup.appendChild(button);
    }
    this.feedback.append(feedbackPrompt, ratingGroup, this.feedbackLabel);

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;justify-content:center;';
    this.rematchButton = document.createElement('button');
    this.rematchButton.type = 'button';
    this.rematchButton.dataset.testid = 'game-over-rematch';
    this.rematchButton.textContent = 'REMATCH';
    this.rematchButton.addEventListener('click', () => {
      if (!this.rematchButton.hidden && !this.rematchButton.disabled) this.callbacks.onRematch?.();
    });
    this.menuButton = document.createElement('button');
    this.menuButton.type = 'button';
    this.menuButton.id = 'btn-game-over-ok';
    this.menuButton.dataset.testid = 'restart-btn';
    this.menuButton.textContent = 'RETURN TO BASE';
    this.menuButton.addEventListener('click', () => this.callbacks.onReturnToMenu());
    for (const button of [this.rematchButton, this.menuButton]) {
      button.style.cssText = 'min-width:44px;min-height:44px;padding:12px 20px;border:1px solid #00ffcc;border-radius:6px;background:#00ffcc;color:#001710;font:inherit;font-weight:bold;cursor:pointer;';
    }
    this.shareContainer = document.createElement('div');
    this.shareContainer.id = 'share-buttons';
    this.shareContainer.style.cssText = 'margin-top:20px;display:flex;gap:8px;flex-wrap:wrap;justify-content:center;';
    actions.append(this.rematchButton, this.menuButton);
    content.append(this.title, this.winner, this.scoreList, this.feedback, actions, this.shareContainer);
    this.root.appendChild(content);
    parent.appendChild(this.root);
  }

  public show(result: GameOverResult): void {
    const model = buildGameOverViewModel(result);
    if (!this.root.open) {
      this.restoreFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    this.title.textContent = model.title;
    this.menuButton.textContent = model.actionLabel;
    this.winner.textContent = model.winnerLabel;
    this.scoreList.replaceChildren(...model.players.map((player) => {
      const row = document.createElement('p');
      row.style.cssText = 'font-size:20px;margin:12px 0;';
      const name = document.createElement('span');
      name.textContent = player.name;
      const score = document.createElement('span');
      score.textContent = player.scoreLabel;
      row.append(name, document.createTextNode(': '), score);
      return row;
    }));
    this.feedbackSubmitted = false;
    this.feedback.hidden = !this.callbacks.onFeedback;
    this.feedbackLabel.textContent = '';
    this.ratingButtons.forEach((button) => {
      button.removeAttribute('aria-disabled');
      button.removeAttribute('aria-pressed');
    });
    this.rematchButton.hidden = !model.canRematch || !this.callbacks.onRematch;
    this.rematchButton.disabled = this.rematchButton.hidden;
    if (!this.root.open) this.root.showModal();
    queueMicrotask(() => {
      if (this.root.open && this.root.isConnected) {
        (this.rematchButton.hidden ? this.menuButton : this.rematchButton).focus();
      }
    });
  }

  public hide(): void {
    if (this.root.open) this.root.close();
    const restore = this.restoreFocusTo;
    this.restoreFocusTo = null;
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  }

  public destroy(): void {
    this.hide();
    this.root.remove();
  }
}
