import { ipcRenderer } from "electron";

// "Is there something on this page that isn't saved?" In the phone page and every
// case page of the one-window app, from before the page's own code runs. The page can
// not see it, and it changes nothing. It notes each box the person types in, with what
// the page last put in it. Unsaved is any such box still on the page that holds something
// else now (an empty one counts if the person emptied it; one the page emptied was sent),
// OR a page that itself asks before leaving, as it would in a browser: only the page
// knows about a switch. Search boxes and passwords are not work and are skipped. The
// words stay here: the app only hears how many times something was typed (and, where the
// page itself asks, pressed), so anything done after a question makes a new answer.

/** before: what the page last put in it. left: what the person's last input left in it. */
const boxes = new Map<HTMLElement, { before: string; left: string }>();
let times = 0;
let presses = 0;
/** "" also for what only looks empty: an emptied editor keeps a line break. */
const read = (el: HTMLElement): string => {
  const words = (el.isContentEditable ? el.innerText : (el as HTMLInputElement).value) ?? "";
  return words.trim() && words;
};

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
  if (!el) return;
  const was = boxes.get(el);
  const now = read(el);
  if (e.type === "input") {
    if (was) was.left = now;
  } else if (!was || now !== was.left) {
    boxes.set(el, { before: now, left: now }); // new, or the page changed it since they typed
  }
};
/** The page has answered that input. One that only tidies what was typed ("317x" to "317") put
    nothing new in the box: it is still the person's. */
const tidied = (e: Event): void => {
  const el = e.isTrusted && box(e.composedPath()[0]);
  const was = el && boxes.get(el);
  if (was) was.left = read(el) || was.left;
};
window.addEventListener("beforeinput", note, true);
window.addEventListener("input", note, true); // lists, ticks and dates have only this one
window.addEventListener("input", tidied);
for (const what of ["click", "pointerup", "drop"]) window.addEventListener(what, (e) => e.isTrusted && presses++, true);

ipcRenderer.on("typing:look", (_e, answerTo: string) => {
  let typed = false;
  for (const [el, { before, left }] of boxes) {
    const now = read(el);
    if (!el.isConnected) boxes.delete(el);
    else if (now !== before && (now || !left)) typed = true;
  }
  // The browser's own kind of event: a page may answer by words alone (a live call does).
  const leaving = document.createEvent("BeforeUnloadEvent");
  leaving.initEvent("beforeunload", false, true);
  window.dispatchEvent(leaving);
  const asks = leaving.defaultPrevented || leaving.returnValue !== "";
  ipcRenderer.send(answerTo, typed || asks ? `${performance.timeOrigin} ${times}${asks ? ` ${presses}` : ""}` : "");
});
