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

// ---- 4. Cover, then check, then act -----------------------------------------

/** What a page that doesn't answer "anything unsaved?" counts as. */
export const SILENT = "?";

/** What `coverCheckAct` needs from the app. P is a page somebody can type on. */
export interface Ending<P> {
  /** Every page that would end. */
  pages(): P[];
  /** The phone page while a call is ringing or live, else null. */
  calling(): P | null;
  /** From here no key and no click reaches the page. */
  cover(p: P): void;
  /** They can all be used again. */
  uncover(): void;
  /** "" = nothing there is unsaved. Doing more on it makes it another answer. */
  unsaved(p: P): Promise<string>;
  /** Somebody used the page since the last uncover(): for one that doesn't answer. */
  used(p: P): boolean;
  ask(f: { callActive: boolean; typed: boolean; silent: boolean }): Promise<boolean | null>;
  /** Somebody went back, a call came in, or something newer was asked for. */
  over(): boolean;
  /** What has to be done before the end. */
  last?(): Promise<void>;
}

/** Everything that ends a page goes through here: quit, restart for an update, reset,
    sign out, reload, another page, closing a window. The pages are covered first and
    only then asked. Nothing unsaved, or exactly what the person agreed to lose: true,
    and the covers stay on until the pages are gone. Anything else: the covers come off
    and the person is asked. While they are on, nothing new opens or loads (one-shell.ts later). A page in a call is left alone until all the rest is done. */
export async function coverCheckAct<P>(e: Ending<P>): Promise<boolean | null> {
  const agreed = new Map<P, string>();
  let toldOfCall = false;
  let last = e.last;
  const look = async (pages: P[]): Promise<[P, string][]> => {
    const all = await Promise.all(pages.map(async (p): Promise<[P, string]> => [p, await e.unsaved(p)]));
    return all.filter(([p, text]) => text !== "" && (text !== agreed.get(p) || (text === SILENT && e.used(p))));
  };
  for (;;) {
    const phone = e.calling();
    const rest = e.pages().filter((p) => p !== phone);
    rest.forEach((p) => e.cover(p));
    const found = await look(rest);
    if (e.over()) return null;
    const clear = !found.length && (!phone || toldOfCall);
    if (clear && last) {
      await last.call(e);
      last = undefined;
      if (e.over()) return null;
    }
    if (phone) {
      if (clear) e.cover(phone);
      found.push(...(await look([phone])));
      if (e.over()) return null;
    }
    if (clear && !found.length) return true;
    e.uncover();
    const inCall = !!phone && (!toldOfCall || found.some(([p]) => p === phone));
    const yes = await e.ask({ callActive: inCall, typed: found.some(([p]) => p !== phone), silent: found.some(([, text]) => text === SILENT) });
    if (e.over()) return null;
    if (!yes) return yes;
    if (phone) toldOfCall = true;
    for (const [p, text] of found) agreed.set(p, text);
  }
}

// ---- 5. Which page a shortcut or menu item is for ----------------------------

/** The page in the window that has the keyboard; nobody's when none has. */
export function shortcutFor(f: { window: "main" | "second" | "none"; casesShown: boolean; panelClosed: boolean; last: "cases" | "phone" }): "cases" | "phone" | "second" | "none" {
  if (f.window !== "main") return f.window;
  return !f.casesShown || (f.last === "phone" && !f.panelClosed) ? "phone" : "cases";
}

// ---- 6. Is the phone page blank? ---------------------------------------------

/** How to look, on today's timing whatever the panel does. On the screen: at its
    picture, as today. Off the screen a picture proves nothing, so the page itself is
    read, once per load; its picture is then looked at when it is next on the screen. */
export function phoneLook(f: { onScreen: boolean; read: boolean }): "picture" | "page" | "later" {
  if (f.onScreen) return "picture";
  return f.read ? "later" : "page";
}
