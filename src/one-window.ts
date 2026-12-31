// The rules of the one-window app (cases and phone together), kept free of
// Electron so `npm run check:one-window` can test them in plain node.
//
// The window: Cases fills it. The phone is the REAL phone site, always loaded,
// in a panel on the right that slides in and out. The switch is per person and
// OFF unless the phone site says a literal `true` (see case-rules.ts).

import { DIAL_SCHEME, parseDialLink, parseOpenLink, type DialRequest } from "./dial-link";

export const PHONE_ORIGIN = "https://eskewphone.info";
export const CASES_ORIGIN = "https://eskew-os.vercel.app";

export const BAR_H = 40;
export const PANEL_W = 400;
/** Under this many pixels the panel lies over the case instead of squeezing it. */
export const COVER_BELOW = 1000;

/** From this width on, the phone is open beside the cases when they come on the screen. */
export const BESIDE_FROM = 1400;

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
