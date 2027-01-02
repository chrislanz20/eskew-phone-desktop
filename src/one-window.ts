// The rules of the one-window app (cases and phone together), kept free of
// Electron so `npm run check:one-window` can test them in plain node.
//
// The window: Cases fills it. The phone is the REAL phone site, always loaded,
// in a small panel over it, opened from a slim bar along the bottom. The switch is per person and
// OFF unless the phone site says a literal `true` (see case-rules.ts).

import { DIAL_SCHEME, parseDialLink, parseOpenLink, type DialRequest } from "./dial-link";

export const PHONE_ORIGIN = "https://eskewphone.info";
export const CASES_ORIGIN = "https://eskew-os.vercel.app";

export const BAR_H = 40;
/** The phone bar along the bottom, while Cases is on the screen. */
export const LINE_H = 50;
export const PANEL_W = 400;
/** The panel's own top: its name, "Open full page" and the X (assets/panel.html). */
export const HEAD_H = 42;
/** Round its corners, and room around it for its shadow. */
export const ROUND = 10;
export const SHADE = 10;
const GAP = 12;
const TALL = 720;
const NOTE = { width: 360, height: 156, about: 22 };

export type Panel = "closed" | "open" | "wide";
export type Rect = { x: number; y: number; width: number; height: number };

/** Where everything sits. Cases never moves or changes size for the phone: the panel lies over it, just above
    the phone bar. A closed panel is parked just past the right edge at full size: never hidden, never resized,
    so the phone page keeps running exactly as if it were on screen. `frame` is the panel's own edge and top,
    `note` the small card of a new text: each with its shadow.
    `card`: the open panel holds only the card of a call, that high, and has no top of its own.
    `about`: the text's card has a line for the case.
    `free`: the text's card lies on nothing of the open panel. */
export function layout(width: number, height: number, panel: Panel, { card: only = null, about = false }: { card?: number | null; about?: boolean } = {}): { cases: Rect; phone: Rect; frame: Rect; note: Rect; free: boolean } {
  const under = Math.max(0, height - BAR_H), h = Math.max(0, under - LINE_H), floor = BAR_H + h - GAP;
  const top = panel === "open" && only !== null ? 1 : HEAD_H;
  const pw = Math.max(0, Math.min(PANEL_W, width - 2 * GAP - 2)), ph = Math.max(0, Math.min(top === 1 ? only! : TALL - top - 1, h - 2 * GAP - top - 1));
  const card = { x: width - GAP - pw - 2, y: floor - ph - top - 1, width: pw + 2, height: ph + top + 1 };
  const phone: Rect =
    panel === "wide"
      ? { x: 0, y: BAR_H, width, height: under }
      : { x: panel === "open" ? card.x + 1 : width, y: card.y + top, width: pw, height: ph };
  const beside = panel === "open" && card.x - GAP >= NOTE.width, tall = NOTE.height + (about ? NOTE.about : 0), nw = Math.min(NOTE.width, pw + 2);
  // Beside the panel, never under it. No room there: above a call's card, whose Answer and Decline stay free.
  const over = !beside && top === 1 && card.y - GAP - tall >= BAR_H;
  const grown = (r: Rect): Rect => ({ x: r.x - SHADE, y: r.y - SHADE, width: r.width + 2 * SHADE, height: r.height + 2 * SHADE });
  return {
    cases: { x: 0, y: BAR_H, width, height: h },
    phone,
    frame: grown(card),
    note: grown({ x: (beside ? card.x : width) - GAP - nw, y: (over ? card.y - GAP : floor) - tall, width: nw, height: tall }),
    free: panel !== "open" || beside || over,
  };
}

export function isPhoneUrl(raw: string): boolean {
  return originOf(raw) === PHONE_ORIGIN;
}

export function isCasesUrl(raw: string): boolean {
  return originOf(raw) === CASES_ORIGIN;
}

function originOf(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** The phone site's pages for people without a sign-in. No call can ring on them. */
const PHONE_PUBLIC = new Set(["api", "api-docs", "app-privacy", "privacy-policy", "share", "sms-consent", "terms"]);

/** Any other page of the phone site, however its address is written. Opened anywhere
    but the panel it would be a second phone on the same computer, and it would ring. */
export function isPhoneScreen(raw: string): boolean {
  try {
    const u = new URL(raw), host = u.hostname.replace(/\.$/, ""), own = new URL(PHONE_ORIGIN).hostname;
    if (!/^https?:$/.test(u.protocol) || (host !== own && !host.endsWith(`.${own}`))) return false;
    return !PHONE_PUBLIC.has(u.pathname.split("/")[1] ?? "");
  } catch {
    return false;
  }
}

/** The rest of the phone site that has nobody signed in: on these, and on any page that isn't the phone site's, whoever was
    there before is signed out, however the page got there. */
const NOBODY_IN = new Set([...PHONE_PUBLIC, "login", "auth", "install"]);
export function isSignedInPhone(raw: string): boolean {
  return isPhoneUrl(raw) && !NOBODY_IN.has(new URL(raw).pathname.split("/").find(Boolean)?.toLowerCase() ?? "");
}

export type Route =
  | { to: "cases" }                    // stays in the case site
  | { to: "dial"; req: DialRequest }   // the phone site's own "Call ...?" confirm
  | { to: "panel" }                    // open the phone panel
  | { to: "cannot-dial" }              // a number the phone site would refuse
  | { to: "browser"; url: string }     // the person's own browser
  | { to: "nowhere" };                 // refused

/** Where a link pressed on the CASE side goes. Every way to dial ends in the
    phone site; nothing here places a call or hands a number to the computer. */
export function routeFromCases(raw: string): Route {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { to: "nowhere" };
  }
  const scheme = u.protocol.toLowerCase();
  if (scheme === `${DIAL_SCHEME}:`) {
    const req = parseDialLink(raw);
    if (req) return { to: "dial", req };
    return parseOpenLink(raw) ? { to: "panel" } : { to: "cannot-dial" };
  }
  if (scheme === "tel:") {
    const digits = decodeSafe(u.pathname).replace(/[\s().-]/g, "");
    const req = parseDialLink(`${DIAL_SCHEME}://dial?number=${encodeURIComponent(digits)}`);
    return req ? { to: "dial", req } : { to: "cannot-dial" };
  }
  if (isCasesUrl(raw)) return { to: "cases" };
  if (isPhoneUrl(raw)) {
    const number = u.searchParams.get("dial");
    if (u.pathname === "/calls" && number !== null) {
      const q = new URLSearchParams({ number });
      const name = u.searchParams.get("name");
      if (name) q.set("name", name);
      const req = parseDialLink(`${DIAL_SCHEME}://dial?${q.toString()}`);
      return req ? { to: "dial", req } : { to: "cannot-dial" };
    }
  }
  if (isPhoneScreen(raw)) return { to: "panel" };
  if (scheme === "https:" || scheme === "http:" || scheme === "mailto:") return { to: "browser", url: raw };
  return { to: "nowhere" };
}

/** Where a link pressed on the PHONE side goes ("Open case" lands in Cases). */
export function routeFromPhone(raw: string): Route {
  if (isCasesUrl(raw)) return { to: "cases" };
  if (isPhoneScreen(raw)) return { to: "nowhere" };
  return /^(https?|mailto):/i.test(raw) ? { to: "browser", url: raw } : { to: "nowhere" };
}

/** "Open Link in Browser": the address to open, by the same rule as a click. null = not
    offered. A case is: people open one in Chrome for Claude. */
export function browserLink(from: "cases" | "phone", raw: string): string | null {
  const r = from === "cases" ? routeFromCases(raw) : routeFromPhone(raw);
  return r.to === "cases" ? raw : r.to === "browser" && !r.url.startsWith("mailto:") ? r.url : null;
}

/** A case page that sends the person to another site. A stored file goes to the
    browser as it is (the address is already signed). Anything else starts again
    from the case page's own address, so a sign-in that begins in the browser
    also ends there. */
export function redirectTarget(startedAt: string, to: string): string {
  if (isPhoneScreen(to)) return to; // it opens the panel
  try {
    const u = new URL(to);
    if (u.hostname.endsWith(".supabase.co") && u.pathname.startsWith("/storage/")) return to;
  } catch {
    return to;
  }
  return isCasesUrl(startedAt) ? startedAt : to;
}

/** The words of the question asked before the app closes. null = nothing to ask. */
export function leaveQuestion(f: { callActive: boolean; typed: boolean; silent?: boolean }): string | null {
  if (f.callActive) return `You're on a call${f.silent ? ", and a page isn't answering" : ""}. Closing the app hangs up and loses anything not saved.`;
  if (f.silent) return "A page isn't answering. Something typed there may not be saved.";
  if (f.typed) return "Something isn't saved yet.";
  return null;
}

/** A name for a saved download that never replaces a file already there. */
export function freeName(name: string, exists: (n: string) => boolean): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "").trim() || "download";
  if (!exists(clean)) return clean;
  const dot = clean.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""];
  for (let i = 1; ; i++) {
    const next = `${stem} (${i})${ext}`;
    if (!exists(next)) return next;
  }
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
