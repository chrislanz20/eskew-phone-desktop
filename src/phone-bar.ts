// What the phone page tells the app for the bar along the bottom, and what the bar asks of that page
// (the phone site's lib/phone-bar.ts is the other half). Free of Electron: scripts/check-one-window.js tests it.
//
// The page is the only source: the app keeps the last word it heard, draws it, and works nothing out itself.
// Anything that isn't exactly as agreed is no word at all, and the bar then has its one Phone button.

export const TABS = ["calls", "texts", "voicemail", "chat", "more"] as const;
export type Tab = (typeof TABS)[number];
export const isTab = (x: unknown): x is Tab => TABS.includes(x as Tab);

const CALL_BUTTONS = ["mute", "hold", "transfer", "notes", "end", "call"] as const;
export type CallButton = (typeof CALL_BUTTONS)[number];
export const isCallButton = (x: unknown): x is CallButton => CALL_BUTTONS.includes(x as CallButton);

export interface BarCall { id: string; name: string; seconds: number; muted: boolean; held: boolean; canTransfer: boolean; canNotes: boolean }
export interface Bar {
  status: { text: string; more: string; tone: "ok" | "away" | "wait" };
  counts: { calls: number; texts: number; voicemail: number; chat: number };
  /** The screen it is on. "call": the call screen lies over the others. */
  at: Tab | "call" | null;
  title: string;
  call: BarCall | null;
  /** Something on the page waits for an answer: it must be seen. */
  asks: boolean;
  /** So high is the card of a call that is all there is in the panel. null: there is none. undefined: an older page, that
      has no such card. */
  card?: number | null;
}
/** A text has a number, a message from somebody here a chat. `about`: the case of whoever wrote. */
export interface NewText { name: string; words: string; number: string; about?: string; chat?: string }

export type Ask =
  /** `panel`: what somebody sees of it. `unasked`: it came up by itself or for a call, so what lies on the page then is
      not read. `size`: how it lies there, also in a window that is hidden now, so the page is not drawn another way for it. */
  | { do: "panel"; panel: "closed" | "open" | "wide"; unasked: boolean; size: "closed" | "open" | "wide" }
  | { do: "go"; to: Tab }
  | { do: "thread"; number: string }
  | { do: "chat"; chat: string }
  /** Say again what is so. `call` is no call's: a page that doesn't know this one takes it for a press on a call that is over. */
  | { do: "say"; call: "" }
  | { do: CallButton; call: string };

const words = (x: unknown, max: number): string | null => (typeof x === "string" ? x.replace(/[\s\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g, " ").trim().slice(0, max) : null);
const number = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.floor(x)) : 0);

export function readBar(x: unknown): Bar | null {
  const b = x as Bar | null;
  if (!b || typeof b !== "object" || !b.status || !b.counts) return null;
  const text = words(b.status.text, 40);
  if (!text || (b.at !== null && b.at !== "call" && !isTab(b.at))) return null;
  const c = b.call;
  if (c && (typeof c.id !== "string" || !c.id || c.id.length > 100)) return null;
  return {
    status: { text, more: words(b.status.more, 200) ?? "", tone: b.status.tone === "ok" || b.status.tone === "away" ? b.status.tone : "wait" },
    counts: { calls: number(b.counts.calls), texts: number(b.counts.texts), voicemail: number(b.counts.voicemail), chat: number(b.counts.chat) },
    at: b.at,
    title: words(b.title, 40) || "Phone",
    call: c ? { id: c.id, name: words(c.name, 80) || "Caller", seconds: number(c.seconds), muted: c.muted === true, held: c.held === true, canTransfer: c.canTransfer === true, canNotes: c.canNotes === true } : null,
    asks: b.asks === true,
    ...(b.card === undefined ? {} : { card: typeof b.card === "number" && b.card > 0 && b.card < 5000 ? Math.ceil(b.card) : null }),
  };
}

export function readText(x: unknown): NewText | null {
  const t = x as NewText | null;
  const name = words(t?.name, 80), said = words(t?.words, 200), to = words(t?.number, 40), about = words(t?.about, 120) || undefined;
  if (!name || !said) return null;
  if (typeof t?.chat === "string" && /^[\w-]{1,80}$/.test(t.chat)) return { name, words: said, number: "", chat: t.chat };
  return to && /\d/.test(to) ? { name, words: said, number: to, ...(about ? { about } : {}) } : null;
}
