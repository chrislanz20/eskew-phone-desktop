// Who the case side belongs to, how a Call press waits for the phone, and when a
// case page may be replaced. Free of Electron, so scripts/check-orders.js can run
// thousands of made-up days through the very rules the app uses.

// ---- 1. The case side belongs to one person --------------------------------

/** The first four are kept on this computer between starts (one-switch.ts). */
export interface Owner {
  /** Whose case login this computer holds. null = nobody's. */
  readonly who: string | null;
  /** They pressed Sign out: their pages stay in memory, out of sight. */
  readonly out: boolean;
  /** The case login here must be cleared before cases are shown to anyone. */
  readonly wipe: boolean;
  /** The last clear answer. It decides which window the NEXT start opens. */
  readonly win: boolean;
  /** Never kept: since THIS start, the phone site has said `who` is signed in and
      has it on. Without that there are no cases, whatever the file says. */
  readonly live: boolean;
  /** Never kept: whose switch went off since this start. On again = next start. */
  readonly off: readonly string[];
}

export const NOBODY: Owner = { who: null, out: false, wipe: false, win: false, live: false, off: [] };

/** What the file held. Anything odd = nobody, today's app, and a cleared login. */
export function parseOwner(raw: unknown): Owner {
  const o = raw as Partial<Owner> | null;
  if (typeof o !== "object" || o === null) return NOBODY;
  if ((o.who !== null && !isPerson(o.who)) || [o.out, o.wipe, o.win].some((v) => typeof v !== "boolean")) return { ...NOBODY, wipe: true };
  return { ...NOBODY, who: o.who as string | null, out: !!o.out, wipe: !!o.wipe, win: !!o.win };
}

export function isPerson(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 200;
}

/** Nobody's cases here any more, and the login goes. */
export function ownerGone(s: Owner): Owner {
  return { ...s, who: null, out: false, wipe: true, live: false };
}

/** The app starts. Somebody who signed out before it closed is gone for good. */
export function ownerAtStart(s: Owner): Owner {
  return s.out || s.wipe ? ownerGone(s) : s;
}

/** The phone site says who is signed in (null: they pressed Sign out), and their
    switch: on, off, or null for "not known yet". Only a real "on" brings cases up;
    "not known yet" changes nothing for the same person and ends the last one's. */
export function ownerHears(s: Owner, person: string | null, cases: boolean | null): Owner {
  if (person === null) return s.who === null || s.out ? s : { ...s, out: true, live: false };
  const win = cases ?? s.win;
  const off = cases === false && !s.off.includes(person) ? [...s.off, person] : s.off;
  const live = cases === true && !off.includes(person);
  if (person === s.who) {
    if (cases === null || (!s.out && live === s.live && win === s.win && off === s.off)) return s;
    return { ...s, out: false, win, live, off };
  }
  const who = cases === true ? person : null;
  const wipe = s.wipe || s.who !== null || who !== null;
  return who === s.who && wipe === s.wipe && win === s.win && off === s.off ? s : { who, out: false, wipe, win, live, off };
}

/** The case login on this computer is cleared. */
export function ownerWiped(s: Owner): Owner {
  return s.wipe ? { ...s, wipe: false } : s;
}

/** "show": on screen. "hide": kept, out of sight. "none": no case page may exist. */
export function caseView(s: Owner): "show" | "hide" | "none" {
  if (s.who === null || s.wipe) return "none";
  if (s.out) return "hide";
  return s.live ? "show" : "none";
}

/** Is this somebody other than the person who was here? (their waiting Call goes) */
export function personLeft(s: Owner, person: string | null): boolean {
  return person === null || (s.live && s.who !== person);
}

// ---- 2. A Call press waits for the phone -----------------------------------

/** As long as the phone site itself keeps a pressed number through its sign-in. */
export const CALL_WAIT_MS = 600_000;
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

// ---- 4. Leaving a page with typing on it -----------------------------------

/** One for EACH case window. A yes given for one window is never a yes for another. */
export class Leaving {
  private yes = false;
  private next: (() => void) | null = null;

  /** The app or the person decided: this window's page may go. */
  allow(): void {
    this.yes = true;
  }
  /** Another page is up, or this one stays: the next leaving is asked again. */
  reset(): void {
    this.yes = false;
    this.next = null;
  }
  /** Where this window's page is going, to finish the trip after a yes. */
  going(trip: () => void): void {
    this.next = trip;
  }
  /** The window itself is being closed: there is no trip to finish. */
  closing(): void {
    this.next = null;
  }
  get mayGo(): boolean {
    return this.yes;
  }
  take(): (() => void) | null {
    const n = this.next;
    this.next = null;
    return n;
  }
}

// ---- 5. A yes is only for what the person was shown -------------------------

/** Each call that starts or is answered is a new one. */
export class Calls {
  private count = 0;
  constructor(private readonly onCall: () => boolean) {}

  /** A call starts to ring or to dial, or is answered. */
  moved(): void {
    this.count++;
  }
  now(): number | null {
    return this.onCall() ? this.count : null;
  }
}

/** What would be gone if it went ahead this moment. A mark for each thing typed and
    not saved: other words in the same box are another mark. */
export interface Loss {
  readonly call: number | null;
  readonly words: readonly string[];
}

/** Quit, restart for an update, reset, sign out, or leaving a case page: they all come
    through here. A yes starts it over: everything is looked at again, and only what
    the person was shown and said yes to is skipped. Something new is a new question.
    true = go ahead now, with nothing to wait for in between. Otherwise the answer
    that ended it: false = no, null = the question went away.
    `look`: null = nobody needs an answer any more. `ask`: `first` = nothing was asked
    or begun yet. `last`: what has to be done before the end; then all is looked at again. */
export async function agree(
  look: () => Promise<Loss | null>,
  ask: (fresh: { call: boolean; typed: boolean }, first: boolean) => Promise<boolean | null>,
  last?: () => Promise<void>
): Promise<boolean | null> {
  let call: number | null = null;
  const words = new Set<string>();
  for (let first = true; ; first = false) {
    const now = await look();
    if (!now) return null;
    const fresh = { call: now.call !== null && now.call !== call, typed: now.words.some((w) => !words.has(w)) };
    if (fresh.call || fresh.typed) {
      const yes = await ask(fresh, first);
      if (!yes) return yes;
      call = now.call ?? call;
      for (const w of now.words) words.add(w);
    } else if (last) {
      const todo = last;
      last = undefined;
      await todo();
    } else return true;
  }
}

// ---- 6. Which page a shortcut or menu item is for ----------------------------

/** The page in the window that has the keyboard; nobody's when none has. */
export function shortcutFor(f: { window: "main" | "second" | "none"; casesShown: boolean; panelClosed: boolean; last: "cases" | "phone" }): "cases" | "phone" | "second" | "none" {
  if (f.window !== "main") return f.window;
  return !f.casesShown || (f.last === "phone" && !f.panelClosed) ? "phone" : "cases";
}

// ---- 7. Is the phone page blank? ---------------------------------------------

/** How to look, on today's timing whatever the panel does. On the screen: at its
    picture, as today. Off the screen a picture proves nothing, so the page itself is
    read, once per load; its picture is then looked at when it is next on the screen. */
export function phoneLook(f: { onScreen: boolean; read: boolean }): "picture" | "page" | "later" {
  if (f.onScreen) return "picture";
  return f.read ? "later" : "page";
}
