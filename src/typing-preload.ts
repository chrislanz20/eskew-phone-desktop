import { ipcRenderer } from "electron";

// "Is there something typed on this page that isn't saved?" In the phone page and
// every case page of the one-window app, from before the page's own code runs. The
// page can not see it, and it changes nothing. It notes each box the person types in,
// with what the box held before. Unsaved is any such box still on the page with other
// words in it, or a page that itself asks before leaving. Search boxes and passwords
// are not work and are skipped. The words stay here: the app only hears how many times
// something was typed on this page, so typing after a question makes a new answer.

const boxes = new Map<HTMLElement, string>();
let times = 0;
const read = (el: HTMLElement): string => (el.isContentEditable ? el.innerText : (el as HTMLInputElement).value ?? "");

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
  const el = e.type === "beforeinput" ? box(e.composedPath()[0]) : null;
  if (el && !boxes.has(el)) boxes.set(el, read(el));
};
window.addEventListener("beforeinput", note, true);
window.addEventListener("input", note, true); // lists, ticks and dates have only this one

ipcRenderer.on("typing:look", (_e, answerTo: string, askPage: boolean) => {
  let typed = false;
  for (const [el, before] of boxes) {
    if (!el.isConnected) boxes.delete(el);
    else if (read(el).trim() !== "" && read(el) !== before) typed = true;
  }
  const leaving = new Event("beforeunload", { cancelable: true });
  if (askPage) window.dispatchEvent(leaving);
  ipcRenderer.send(answerTo, typed || leaving.defaultPrevented ? `${performance.timeOrigin} ${times}` : "");
});
