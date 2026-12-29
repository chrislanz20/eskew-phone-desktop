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

let looks = 0;
/** Is something typed on the page and not saved, as typing-preload.ts sees it? "" = no.
    Anything typed later makes it another answer.
    `askPage`: the page's own "leave without saving?" counts too. */
export function unsaved(wc: WebContents, askPage: boolean): Promise<string> {
  // The address of what is on the screen now: a page still on its way holds nothing.
  if (wc.isDestroyed() || wc.isCrashed() || !wc.mainFrame.url.startsWith("https:")) return Promise.resolve("");
  const answerTo = `typing:is-${++looks}`;
  return new Promise((done) => {
    const late = setTimeout(() => {
      if (!wc.isDestroyed()) wc.ipc.removeAllListeners(answerTo);
      done(SILENT);
    }, 1500);
    wc.ipc.once(answerTo, (_e, text: unknown) => {
      clearTimeout(late);
      done(typeof text === "string" ? text : SILENT);
    });
    // A key pressed just before the cover came down gets there first.
    setTimeout(() => !wc.isDestroyed() && wc.send("typing:look", answerTo, askPage), 50);
  });
}
