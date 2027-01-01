// What the app asks a page about itself. None of it changes anything on the page.

import type { WebContents } from "electron";
import { SILENT } from "./case-rules";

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

/** Did nothing ever arrive in this window? A window without an address still waits for its page,
    unless the page that opened it wrote into it. No answer is not a yes. */
export function neverFilled(wc: WebContents, later?: () => void): Promise<boolean> {
  if (wc.isDestroyed() || wc.isCrashed()) return Promise.resolve(true);
  if (wc.mainFrame.url !== "") return Promise.resolve(false);
  let tooLate = false;
  const late = new Promise<boolean>((r) =>
    setTimeout(() => {
      tooLate = true;
      r(false);
    }, 1500)
  );
  const answer = wc.mainFrame.executeJavaScript("!document.body?.hasChildNodes()").then((v: unknown) => v === true, () => true); // refused: there is no page yet
  void answer.then((nothing) => tooLate && nothing && later?.()); // held up, and empty after all
  return Promise.race([answer, late]);
}

let looks = 0;
/** Is there something on the page that isn't saved, typed or by the page's own "leave
    without saving?" (typing-preload.ts)? "" = no. Anything done later is another answer. */
export function unsaved(wc: WebContents, later?: (text: string) => void, wordsOnly = false): Promise<string> {
  if (wc.isDestroyed() || wc.isCrashed()) return Promise.resolve("");
  const answerTo = `typing:is-${++looks}`;
  const look = new Promise<string>((done) => {
    let tooLate = false;
    const late = setTimeout(() => {
      tooLate = true;
      if (!later && !wc.isDestroyed()) wc.ipc.removeAllListeners(answerTo);
      done(SILENT);
    }, 1500);
    wc.ipc.once(answerTo, (_e, said: unknown, typed: unknown) => {
      const text = wordsOnly && typed === false ? "" : said;
      clearTimeout(late);
      if (tooLate && typeof text === "string") later?.(text); // it was only slow: what is on the bar about it can be put right
      done(typeof text === "string" ? text : SILENT);
    });
    // A key pressed just before the cover came down gets there first.
    setTimeout(() => !wc.isDestroyed() && wc.send("typing:look", answerTo), 50);
  });
  // Whatever its address is, every page is asked. Only a page still on its way holds nothing. A window another page wrote
  // into can't answer (Electron 45 never starts typing-preload.ts there, measured six ways), so its X always asks. The
  // case site opens no such window today.
  return neverFilled(wc, () => later?.("")).then((nothing) => (nothing ? "" : look));
}
