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
  // Nobody was keeping track on this page: any words in a writing box count.
  if (!boxes) for (const el of document.querySelectorAll("textarea, [contenteditable=true]")) {
    if ((el.isContentEditable ? el.innerText : el.value).trim() !== "") return true;
  }
  if (boxes) for (const [el, before] of boxes) {
    if (!el.isConnected) { boxes.delete(el); continue; }
    const now = el.isContentEditable ? el.innerText : String(el.value ?? "");
    if (now.trim() !== "" && now !== before) return true;
  }
  if (${askPage}) {
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    if (e.defaultPrevented) return true;
  }
  return false;
})()`;

export function watchTyping(wc: WebContents): void {
  wc.on("dom-ready", () => {
    wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: INSTALL }]).catch(() => undefined);
  });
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

/** `askPage`: also ask the page's own "leave without saving?" guard. A page that
    does not answer in time counts as unsaved: better one question too many. */
export async function hasUnsavedTyping(wc: WebContents, askPage: boolean): Promise<boolean> {
  if (wc.isDestroyed() || wc.isCrashed() || !wc.getURL().startsWith("https:")) return false;
  const late = new Promise<boolean>((r) => setTimeout(() => r(true), 1500));
  const answer = wc
    .executeJavaScriptInIsolatedWorld(WORLD, [{ code: ASK(askPage) }])
    .then((v: unknown) => v === true)
    .catch(() => false);
  return Promise.race([answer, late]);
}
