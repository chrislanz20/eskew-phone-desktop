// The rules of the one-window app (cases and phone together), kept free of
// Electron so `npm run check:one-window` can test them in plain node.
//
// The window: Cases fills it. The phone is the REAL phone site, always loaded,
// in a panel on the right that slides in and out. The switch is per person and
// OFF unless the phone site says a literal `true` (see parseSwitch).

import { DIAL_SCHEME, parseDialLink, parseOpenLink, type DialRequest } from "./dial-link";

export const PHONE_ORIGIN = "https://eskewphone.info";
export const CASES_ORIGIN = "https://eskew-os.vercel.app";

export const BAR_H = 40;
export const PANEL_W = 400;
/** Under this many pixels the panel lies over the case instead of squeezing it. */
export const COVER_BELOW = 1000;

export type Panel = "closed" | "open" | "wide";
export type Rect = { x: number; y: number; width: number; height: number };

/** Where the two sites sit. A closed panel is parked just past the right edge at
    full size: never hidden, never resized to nothing, so the phone page keeps
    running exactly as if it were on screen. */
export function layout(width: number, height: number, panel: Panel): { cases: Rect; phone: Rect } {
  const h = Math.max(0, height - BAR_H);
  const pw = Math.min(PANEL_W, width);
  const squeeze = panel === "open" && width >= COVER_BELOW;
  // Wide: the phone covers everything; the case keeps the size it had with the
  // panel open, so going back moves nothing.
  const casesW = squeeze || (panel === "wide" && width >= COVER_BELOW) ? width - pw : width;
  const phone: Rect =
    panel === "wide"
      ? { x: 0, y: BAR_H, width, height: h }
      : { x: panel === "open" ? width - pw : width, y: BAR_H, width: pw, height: h };
  return { cases: { x: 0, y: BAR_H, width: casesW, height: h }, phone };
}

/** What the phone site told us. Only a literal boolean counts: anything else
    (an older web page, a bad value) leaves the saved answer alone. */
export function parseSwitch(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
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

/** The signed-in screens of the phone site. Opening one of these anywhere but
    the panel would be a second phone on the same computer, and it would ring. */
const PHONE_SCREENS = new Set([
  "", "analytics", "calls", "contacts", "dialer", "login", "messages",
  "phones-today", "settings", "team", "voicemails", "workflows",
]);

export function isPhoneScreen(raw: string): boolean {
  if (!isPhoneUrl(raw)) return false;
  return PHONE_SCREENS.has(new URL(raw).pathname.split("/")[1] ?? "");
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
    return isPhoneScreen(raw) ? { to: "panel" } : { to: "browser", url: raw };
  }
  if (scheme === "https:" || scheme === "http:" || scheme === "mailto:") return { to: "browser", url: raw };
  return { to: "nowhere" };
}

/** Where a link pressed on the PHONE side goes ("Open case" lands in Cases). */
export function routeFromPhone(raw: string): Route {
  if (isCasesUrl(raw)) return { to: "cases" };
  if (isPhoneScreen(raw)) return { to: "nowhere" };
  return /^(https?|mailto):/i.test(raw) ? { to: "browser", url: raw } : { to: "nowhere" };
}

/** A case page that sends the person to another site. A stored file goes to the
    browser as it is (the address is already signed). Anything else starts again
    from the case page's own address, so a sign-in that begins in the browser
    also ends there. */
export function redirectTarget(startedAt: string, to: string): string {
  try {
    const u = new URL(to);
    if (u.hostname.endsWith(".supabase.co") && u.pathname.startsWith("/storage/")) return to;
  } catch {
    return to;
  }
  return isCasesUrl(startedAt) ? startedAt : to;
}

/** May the phone page be reloaded right now? Never with a call ringing or live,
    never over words somebody has typed. */
export function mayReloadPhone(f: { callActive: boolean; typed: boolean }): boolean {
  return !f.callActive && !f.typed;
}

/** May the window be rebuilt because the person's switch changed? The phone page
    loads again when it is, so: no call, nothing typed, and nobody looking. */
export function maySwap(f: { callActive: boolean; typed: boolean; focused: boolean; idleSeconds: number }): boolean {
  return mayReloadPhone(f) && (!f.focused || f.idleSeconds >= 60);
}

/** The words of the question asked before the app closes. null = nothing to ask. */
export function leaveQuestion(f: { callActive: boolean; typed: boolean }): string | null {
  if (f.callActive && f.typed) return "You're on a call, and something you typed isn't saved.";
  if (f.callActive) return "You're on a call. Closing the app hangs up.";
  if (f.typed) return "Something you typed isn't saved yet.";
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
