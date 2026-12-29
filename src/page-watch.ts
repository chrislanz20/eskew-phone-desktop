// "Is there something typed on this page that isn't saved?"
//
// Runs in a page's own isolated world (it can read the page, the page cannot see
// it) and changes nothing. It notes each box the person really types in, with
// what the box held before. The answer is yes while any such box is still on the
// page with different words in it, or while the page itself would ask before
// leaving. Search boxes and passwords are not work and are skipped.

import type { WebContents } from "electron";

const WORLD = 1077;

const INSTALL = `(() => {
  if (window.__typed) return;
  const boxes = new Map();
  window.__typed = boxes;
  const read = (el) => el.isContentEditable ? el.innerText : String(el.value ?? "");
  const box = (t) => {
    const el = t && t.nodeType === 1 ? t : t && t.parentElement;
    if (!el) return null;
    if (el.isContentEditable) {
      let top = el;
      while (top.parentElement && top.parentElement.isContentEditable) top = top.parentElement;
      return top;
    }
    if (el.tagName === "TEXTAREA") return el;
    if (el.tagName === "INPUT" && /^(text|email|tel|url|number|)$/.test(el.type) && el.getAttribute("role") !== "combobox") return el;
    return null;
  };
  document.addEventListener("beforeinput", (e) => {
    if (!e.isTrusted) return;
    const el = box(e.composedPath()[0]);
    if (el && !boxes.has(el)) boxes.set(el, read(el));
  }, true);
})()`;

const ASK = (askPage: boolean): string => `(() => {
  const boxes = window.__typed;
  const marks = [];
  // The words themselves stay on the page: only a number made from them leaves it.
  const mark = (words) => { let h = 2166136261; for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words.charCodeAt(i), 16777619); marks.push(words.length + "." + (h >>> 0)); };
  // Nobody was keeping track on this page: any words in a writing box count.
  if (!boxes) for (const el of document.querySelectorAll("textarea, [contenteditable=true]")) {
    const now = el.isContentEditable ? el.innerText : el.value;
    if (now.trim() !== "") mark(now);
  }
  if (boxes) for (const [el, before] of boxes) {
    if (!el.isConnected) { boxes.delete(el); continue; }
    const now = el.isContentEditable ? el.innerText : String(el.value ?? "");
    if (now.trim() !== "" && now !== before) mark(now);
  }
  if (${askPage}) {
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    if (e.defaultPrevented) marks.push("asks");
  }
  return marks;
})()`;

/** Pages where somebody typed before everything on them had arrived. */
const typedEarly = new WeakSet<WebContents>();

/** Electron holds executeJavaScriptInIsolatedWorld back until the last picture is
    in. The case page's own preload does not wait, so it is asked to start keeping
    track first; a page without it (the phone) starts when Electron lets it. */
export function watchTyping(wc: WebContents): void {
  wc.on("did-navigate", () => typedEarly.delete(wc));
  wc.on("dom-ready", () => {
    wc.send("cases:keep-track", WORLD, INSTALL);
    wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: INSTALL }]).catch(() => undefined);
  });
}

/** The preload saw somebody type. */
export function sawTyping(wc: WebContents): void {
  if (!wc.isDestroyed() && wc.isLoadingMainFrame()) typedEarly.add(wc);
}

/** Nothing on the page yet to read or type in. A page that does not answer is
    not empty: it is busy with something. */
export async function isEmptyPage(wc: WebContents): Promise<boolean> {
  if (wc.isDestroyed() || wc.isCrashed()) return true;
  const late = new Promise<boolean>((r) => setTimeout(() => r(false), 1500));
  const js = `!document.body || (document.body.innerText.trim() === "" && !document.body.querySelector("input, textarea, [contenteditable], img, svg, canvas"))`;
  const answer = wc.mainFrame.executeJavaScript(js).then((v: unknown) => v === true, () => false);
  return Promise.race([answer, late]);
}

/** The phone page while nobody can see it: is there nothing on it at all? Any words,
    picture, box or button that has a size counts as something. A page that does not
    answer is busy, not empty: it is left alone, as today's app leaves it in the tray. */
export async function showsNothing(wc: WebContents): Promise<boolean> {
  if (wc.isDestroyed()) return false;
  const js = `(() => {
    const b = document.body;
    if (!b) return true;
    if (b.innerText.trim() !== "") return false;
    for (const el of b.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const s = getComputedStyle(el);
      if (s.visibility !== "visible") continue;
      if (/^(img|svg|canvas|video|iframe|input|textarea|select|button)$/i.test(el.tagName) || s.backgroundImage !== "none" || parseFloat(s.borderTopWidth) > 0) return false;
    }
    return true;
  })()`;
  let timer: NodeJS.Timeout | undefined;
  const busy = new Promise<boolean>((r) => (timer = setTimeout(() => r(false), 10000)));
  const answer = wc.mainFrame.executeJavaScript(js).then((v: unknown) => v === true, () => false);
  return Promise.race([answer, busy]).finally(() => clearTimeout(timer));
}

/** A mark for each thing typed and not saved; none = nothing to lose. `askPage`: also
    ask the page's own "leave without saving?" guard. A page that does not answer in
    time counts as unsaved: better one question too many. */
export async function unsavedTyping(wc: WebContents, askPage: boolean): Promise<string[]> {
  if (wc.isDestroyed() || wc.isCrashed() || !wc.getURL().startsWith("https:")) return [];
  const id = wc.id;
  const late = new Promise<string[]>((r) => setTimeout(() => r(["busy"]), 1500));
  // Still loading: the notes kept on the page can't be read yet (see watchTyping).
  if (wc.isLoadingMainFrame() && typedEarly.has(wc)) return [`${id} early`];
  const asked = wc.isLoadingMainFrame()
    ? wc.mainFrame.executeJavaScript(ASK(askPage))
    : wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: ASK(askPage) }]);
  const answer = asked
    .then((v: unknown) => (Array.isArray(v) ? v.map(String) : []))
    .catch(() => []);
  return (await Promise.race([answer, late])).map((m) => `${id} ${m}`);
}
