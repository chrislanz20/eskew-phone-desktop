import { ipcRenderer } from "electron";

// "Is there something on this page that isn't saved?" In the phone page and every
// case page of the one-window app, from before the page's own code runs. The page can
// not see it, and it changes nothing. One rule: a box is unsaved from the first thing the
// person does in it until the page empties it (it was sent or saved), fills it after the
// person left it empty, or takes it away. OR a page that itself asks before leaving, as it
// would in a browser: only the page knows about a switch. Search boxes and passwords are
// not work and are skipped.
// Old words are never compared, on purpose: that may ask once too often, and never loses a note.
// The words stay here: the app only hears how many times something was typed (and, where the
// page itself asks, pressed), so anything done after a question makes a new answer.

// A script that writes the whole page anew (document.write) takes every listener off its window, ours
// too, and this file is not started again. So the ones the app's own page scripts add (this is the first
// of them, and the page has another `window`) are kept, and put back before anybody can press a key.
const ours: Parameters<typeof window.addEventListener>[] = [];
const add = window.addEventListener.bind(window);
window.addEventListener = (...one: (typeof ours)[number]): void => {
  ours.push(one);
  add(...one);
};
new MutationObserver(() => ours.forEach((one) => add(...one))).observe(document, { childList: true }); // one that is still there isn't added twice

/** The boxes the person worked in, and whether they last left words there. */
const boxes = new Map<HTMLElement, boolean>();
let times = 0;
let presses = 0;
const hasWords = (el: HTMLElement): boolean => ((el.isContentEditable ? el.innerText : (el as HTMLInputElement).value) ?? "").trim() !== "";

function box(t: EventTarget | undefined): HTMLElement | null {
  const n = t as Node | null;
  let el = (n?.nodeType === 1 ? n : n?.parentElement) as HTMLElement | null;
  if (!el) return null;
  if (el.isContentEditable) {
    while (el.parentElement?.isContentEditable) el = el.parentElement;
    return el;
  }
  if (el.tagName === "TEXTAREA") return el;
  const plain = el.tagName === "INPUT" && /^(text|email|tel|url|number|)$/.test((el as HTMLInputElement).type) && el.getAttribute("role") !== "combobox";
  return plain ? el : null;
}

const note = (e: Event): void => {
  if (!e.isTrusted) return;
  times++;
  const el = box(e.composedPath()[0]);
  // beforeinput is only a sign that one is coming, unless the page stops it and does the work itself.
  if (el && (e.type === "input" || e.defaultPrevented || !boxes.has(el))) boxes.set(el, hasWords(el));
};
// Lists, ticks and dates have only "input". First of all listeners, and again when the page has
// answered: what it made of the typing right then ("x" over "5" to "") is still the person's doing.
for (const what of ["beforeinput", "input"]) for (const first of [true, false]) window.addEventListener(what, note, first);
for (const what of ["click", "pointerup", "drop"]) window.addEventListener(what, (e) => e.isTrusted && presses++, true);

ipcRenderer.on("typing:look", (_e, answerTo: string) => {
  let typed = false;
  for (const [el, left] of boxes) {
    if (!el.isConnected) boxes.delete(el);
    else if (hasWords(el) === left) typed = true; // else the page emptied it, or filled it, since
  }
  // The browser's own kind of event: a page may answer by words alone (a live call does).
  const leaving = document.createEvent("BeforeUnloadEvent");
  leaving.initEvent("beforeunload", false, true);
  window.dispatchEvent(leaving);
  const asks = leaving.defaultPrevented || leaving.returnValue !== "";
  ipcRenderer.send(answerTo, typed || asks ? `${performance.timeOrigin} ${times}${asks ? ` ${presses}` : ""}` : "", typed);
});
