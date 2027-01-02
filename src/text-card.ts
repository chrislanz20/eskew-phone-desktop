// The card of a new text, above the phone bar. What it says is one of two texts: the one that its page shows (`page`), and
// the newest (`newest`), which the page may still have to draw. What it is on the screen is ONE state, with one timer:
//
//   nothing -> bright   its page has said that it drew the text, and there is room for it (settle)
//   bright  -> fading   its time is over, and no mouse or keyboard is on it
//   fading  -> nothing  nothing stops a fade
//
// Two rules hold always (scripts/check-text-card.js looks for them in a long row of made-up days):
//   - What nobody can see takes no click: a card is bright, or it fades and lets no click through, or it isn't there.
//   - What is seen goes in time. One drawing at a time, and each has DRAWN_MS. A newer text waits for it and doesn't move that
//     moment. Drawn: it is shown, and then the newest is drawn. Not drawn by then: no card, and only the count on the bar tells of it.

import type { WebContentsView } from "electron";
import type { NewText } from "./phone-bar";

/** How long the card of a text stays, from when it can be read. The count on the bar stays. */
export const NOTE_MS = 8000;
/** And how long it fades (assets/note.html). Under the mouse or the keyboard it waits, and then so long again, or the rest of its
    NOTE_MS when that is more. */
export const FADE_MS = 300, HELD_MS = 3000;
/** While a call has the room, it waits. After so long it isn't "Just now" any more: then only the count on the bar tells of it. */
const FRESH_MS = 60000;
/** A card that isn't drawn by then is no card. */
const DRAWN_MS = 3000;

/** `n`: which drawing of it. A press or a word about another one counts for nothing. */
type Text = NewText & { n: number; more: number; born: number };

/** What the card asks of its window. */
export interface CardHost {
  /** Its page, made when the first text comes. */
  make(): WebContentsView;
  send(view: WebContentsView, state: unknown): void;
  /** Places everything in the window anew. That calls settle(). */
  place(): void;
  /** Gives it its place. "waits": a call has the room. "never": there is nothing to lie above. "later": nobody would see it now. */
  seat(view: WebContentsView): "here" | "waits" | "never" | "later";
  /** On top of everything, seen. */
  show(view: WebContentsView): void;
  mouseOn(view: WebContentsView): boolean;
  nothingMoves(): boolean;
  focusLast(): void;
}

export class TextCard {
  view: WebContentsView | null = null;
  private is: "nothing" | "bright" | "fading" = "nothing";
  /** Bright: until it fades; none while it is held. Fading: until it is gone. */
  private timer: NodeJS.Timeout | null = null;
  /** It never fades before this. */
  private until = 0;
  private newest: Text | null = null;
  /** What its page shows, by its own word. null: nothing, or nobody knows what. */
  private page: Text | null = null;
  /** What its page was asked to draw and has not said yet, and until when it may. */
  private drawing: Text | null = null;
  private owed: NodeJS.Timeout | null = null;
  private drawings = 0;
  /** Texts whose page waits to hear whether they have a card, the oldest first. */
  private asks: { text: Text; tell: (shown: boolean) => void }[] = [];

  constructor(private readonly host: CardHost) {}

  /** A line more on it, for the case: it is higher then. */
  get about(): boolean {
    return !!(this.page ?? this.newest)?.about;
  }

  /** A new text. true = its card is up, or it waits for a call. One card: it shows the newest, and how many more. */
  add(text: NewText): Promise<boolean> {
    if (this.is === "fading") this.drop(); // its time is over
    this.view ??= this.host.make();
    const t = (this.newest = { ...text, n: 0, more: this.newest ? this.newest.more + 1 : 0, born: Date.now() });
    return new Promise((tell) => {
      this.asks.push({ text: t, tell });
      this.host.place();
      if (this.asks.length) this.drawNewest();
    });
  }

  /** THE rule for where it may be, asked each time anything moves: while a call rings, or has its card up, it never lies over
      the panel. No room beside it or above it: it waits, and comes after the call if it is still new. This is the ONE place
      where it goes up, and only with what its page has said it drew. */
  settle(): void {
    if (!this.view || !this.newest) return;
    const seat = this.host.seat(this.view);
    if (seat === "later") return;
    if (seat === "never" || (seat === "waits" && this.is === "fading")) return this.drop();
    if (seat === "waits") {
      this.answer(this.asks.length, true);
      return this.clear();
    }
    if (this.is === "nothing") {
      if (Date.now() - this.newest.born > FRESH_MS) return this.drop();
      if (this.page) {
        this.is = "bright";
        this.fullTime();
        this.host.show(this.view);
      }
    }
    this.drawNewest();
  }

  private drawNewest(): void {
    if (this.drawing || this.page === this.newest) return;
    this.drawing = this.newest;
    this.owed = setTimeout(() => this.drop(), DRAWN_MS);
    this.draw();
  }

  private draw(): void {
    if (!this.view || !this.drawing) return;
    this.drawing.n = ++this.drawings; // a word still on its way about an older drawing counts for nothing
    this.host.send(this.view, { ...this.drawing, fades: false });
  }

  /** Its page has drawn what it was asked to. */
  drawn(n: unknown): void {
    const t = this.drawing;
    if (!t || t.n !== n) return;
    this.stopDrawing();
    this.page = t;
    if (this.is === "bright") this.fullTime(); // (Under the mouse it waits: its page says that again after this.)
    this.host.place(); // one with a case on it is higher
    this.answer(this.asks.findIndex((a) => a.text === t) + 1, this.is === "bright");
    if (this.asks.length) this.drawNewest(); // also where nobody sees it now: their pages wait to hear
  }

  /** Its page is there, for the first time or again. */
  ready(): void {
    this.draw();
  }

  /** Its page is gone: there is nothing to see. It comes back once it is drawn again. */
  gone(): void {
    if (this.is === "fading") return this.drop();
    this.page = null;
    this.takeAway();
    if (this.drawing) this.drawing.n = ++this.drawings; // it still has to be drawn by the same moment (ready)
    else this.settle();
  }

  private fullTime(): void {
    this.until = Date.now() + NOTE_MS;
    this.wait();
  }

  /** Its time over it fades. Not under the mouse, and the mouse may lie there without ever having moved. */
  private wait(): void {
    this.stop();
    this.timer = setTimeout(() => {
      if (this.drawing || !this.view) return; // the next one takes its place, or both go
      if (this.host.mouseOn(this.view)) return this.wait();
      if (this.host.nothingMoves()) return this.drop();
      this.is = "fading";
      this.host.send(this.view, { ...this.page, fades: true });
      this.timer = setTimeout(() => this.drop(), FADE_MS);
    }, Math.max(HELD_MS, this.until - Date.now()));
  }

  /** The mouse or the keyboard is on the card: it waits for them. */
  hold(n: unknown, holds: boolean): void {
    if (this.is !== "bright" || this.page?.n !== n) return;
    if (holds) this.stop();
    else this.wait();
  }

  /** The mouse comes to one that fades: it wants what lies under it. true = it is gone, and this was no press on it. */
  passes(): boolean {
    if (this.is !== "fading") return false;
    this.drop();
    return true;
  }

  /** A button of the card was pressed. The text it was made on, or null; and the card is closed. */
  pressed(n: unknown): NewText | null {
    const t = this.page;
    if (this.is !== "bright" || t?.n !== n) return null;
    this.drop();
    return t;
  }

  /** No card, and nothing that waits to be one. */
  drop(): void {
    this.newest = null;
    this.answer(this.asks.length, false);
    this.clear();
  }

  /** Not on the screen, and no word of it on its page. */
  private clear(): void {
    if (this.is === "nothing" && !this.page && !this.drawing) return;
    this.stopDrawing();
    this.page = null;
    this.takeAway();
    if (this.view) this.host.send(this.view, null);
  }

  private takeAway(): void {
    this.stop();
    if (this.is === "nothing" || !this.view) return;
    this.is = "nothing";
    const hadKeys = this.view.webContents.isFocused();
    this.view.setVisible(false);
    if (hadKeys) this.host.focusLast();
  }

  private answer(upTo: number, shown: boolean): void {
    for (const a of this.asks.splice(0, upTo)) a.tell(shown);
  }

  private stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private stopDrawing(): void {
    if (this.owed) clearTimeout(this.owed);
    this.owed = null;
    this.drawing = null;
  }

  /** Its window is closed for good. */
  dispose(): void {
    this.stop();
    this.stopDrawing();
    this.newest = this.page = null;
    this.is = "nothing";
    this.answer(this.asks.length, false);
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close();
  }
}
