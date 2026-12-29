// Who the case side belongs to, how a Call press waits for the phone, and when a
// case page may be replaced. Free of Electron, so scripts/check-orders.js can run
// thousands of made-up days through the very rules the app uses.

// ---- 1. The case side belongs to one person --------------------------------

/** Kept on this computer between starts (one-switch.ts). */
export interface Owner {
  /** Whose cases, and whose case login, this computer holds. null = nobody's. */
  readonly who: string | null;
  /** They pressed Sign out: their pages stay in memory, out of sight. */
  readonly out: boolean;
  /** The case login here must be cleared before cases are shown to anyone. */
  readonly wipe: boolean;
  /** Which window the last clear answer asked for: one window, or today's app. */
  readonly win: boolean;
}

export const NOBODY: Owner = { who: null, out: false, wipe: false, win: false };

/** What the file held. Anything odd = nobody, today's app, and a cleared login. */
export function parseOwner(raw: unknown): Owner {
  const o = raw as Partial<Owner> | null;
  if (typeof o !== "object" || o === null) return NOBODY;
  if ((o.who !== null && !isPerson(o.who)) || [o.out, o.wipe, o.win].some((v) => typeof v !== "boolean")) return { ...NOBODY, wipe: true };
  return { who: o.who as string | null, out: !!o.out, wipe: !!o.wipe, win: !!o.win };
}

export function isPerson(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 200;
}

/** The app starts. Somebody who signed out before it closed is gone for good. */
export function ownerAtStart(s: Owner): Owner {
  return s.out || s.wipe ? { who: null, out: false, wipe: true, win: s.win } : s;
}

/** The phone site says who is signed in (null: they pressed Sign out), and their
    switch: on, off, or null for "not known yet". */
export function ownerHears(s: Owner, person: string | null, cases: boolean | null): Owner {
  if (person === null) return s.who === null || s.out ? s : { ...s, out: true };
  const win = cases ?? s.win;
  if (person === s.who) return s.out || win !== s.win ? { ...s, out: false, win } : s;
  const who = cases === true ? person : null;
  const wipe = s.wipe || s.who !== null || who !== null;
  return who === s.who && wipe === s.wipe && win === s.win ? s : { who, out: false, wipe, win };
}

/** The case login on this computer is cleared. */
export function ownerWiped(s: Owner): Owner {
  return s.wipe ? { ...s, wipe: false } : s;
}

/** "show": on screen. "hide": kept, out of sight. "none": no case page may exist. */
export function caseView(s: Owner): "show" | "hide" | "none" {
  if (s.who === null || s.wipe) return "none";
  return s.out ? "hide" : "show";
}

/** Is this somebody other than the person who was here? (their waiting Call goes) */
export function personLeft(s: Owner, person: string | null): boolean {
  return person === null || (s.who !== null && s.who !== person);
}

// ---- 2. A Call press waits for the phone -----------------------------------

export const CALL_WAIT_MS = 120_000;
const HAND_AGAIN_MS = 5_000;

/** One place for one number. The phone page is never loaded for it: the number is
    handed over when the page says it is ready, and the page asks "Call ...?". */
export class CallWaiting<T> {
  private w: { req: T; id: number; at: number } | null = null;
  private trying = { id: 0, at: 0 };
  private last = 0;

  constructor(
    /** Offer it to the phone page. true = the page has it and is asking. */
    private readonly hand: (req: T, id: number) => Promise<boolean>,
    private readonly gaveUp: () => void,
    private readonly now: () => number = Date.now
  ) {}

  get waiting(): boolean {
    return this.w !== null;
  }

  press(req: T): Promise<void> {
    this.w = { req, id: ++this.last, at: this.now() };
    return this.tick();
  }

  /** The person who pressed it is not here any more. */
  drop(): void {
    if (!this.w) return;
    this.w = null;
    this.gaveUp();
  }

  async tick(): Promise<void> {
    const w = this.w;
    if (!w) return;
    if (this.now() - w.at >= CALL_WAIT_MS) return this.drop();
    if (this.trying.id === w.id && this.now() - this.trying.at < HAND_AGAIN_MS) return;
    this.trying = { id: w.id, at: this.now() };
    const has = await this.hand(w.req, w.id).catch(() => false);
    if (this.trying.id === w.id) this.trying = { id: 0, at: 0 };
    if (has && this.w === w) this.w = null;
  }
}

// ---- 3. A page somebody can type in is never replaced -----------------------

export interface CasePage {
  /** A case page is on the screen. */
  readonly up: boolean;
  /** The app is opening an address and it has not arrived yet. */
  readonly opening: boolean;
}

export const NO_PAGE: CasePage = { up: false, opening: false };
export const opened = (s: CasePage): CasePage => ({ ...s, opening: true });
export const arrived = (): CasePage => ({ up: true, opening: false });
export const settled = (s: CasePage): CasePage => ({ ...s, opening: false });

/** 25 seconds went by. `empty`: the page that arrived has nothing on it yet.
    "message": say Cases isn't loading. "stop": give up on the new address and
    leave the page that is there. */
export function whenSlow(s: CasePage, empty: boolean): "message" | "stop" | "nothing" {
  if (!s.up) return "message";
  if (s.opening) return "stop";
  return empty ? "message" : "nothing";
}

/** Somebody types on the page that is about to be replaced: keep it. */
export function whenTyping(s: CasePage): "stop" | "nothing" {
  return s.up && s.opening ? "stop" : "nothing";
}
