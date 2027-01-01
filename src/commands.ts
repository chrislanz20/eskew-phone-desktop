// Everything a person can press in the one-window app, in one table.
//
// THE GATE: every one of them goes through OneShell.may(name), which looks here.
// While all is covered ("Closing...", "Signing out...") what says "drop" does
// nothing, then or later: they press it again. No menu, tray, button, shortcut or
// link acts without asking; scripts/check-one-window.js reads the source for that,
// and scripts/check-cover.js presses all of them under every cover.

export const COMMANDS = {
  // The app menu, its shortcuts, and the mouse's own Back and Forward.
  back: "drop",
  forward: "drop",
  reload: "drop",
  "force-reload": "drop",
  zoom: "drop",
  // The tray, and "Try again" on the "can't connect" pages.
  "tray-reload": "drop",
  retry: "drop",
  // The bar at the top, and the phone's part of it.
  "bar-back": "drop",
  "bar-forward": "drop",
  "bar-reload": "drop",
  chrome: "drop",
  item: "drop", // Calls, Texts, Voicemail, Chat, More on the phone bar: the page goes to another screen
  "text-reply": "drop",
  "calls-to-file": "drop-page", // it clicks on the case page: not while that alone is covered either
  // Links and buttons on the two sites, and Call links from any program.
  "open-case": "drop",
  "case-page": "drop", // a link to another case page
  "case-link": "drop", // any other link on a case page
  "phone-link": "drop", // a link on the phone page to another site
  "new-window": "drop",
  "leave-page": "drop", // the page's own "leave?", for a trip that was already on its way
  "close-second": "drop", // its window is one of those being asked about
  dial: "drop",
  "sign-out": "drop-quit", // pressed again while signing out, the new press is the one that counts
  // The right-click menu. Cut, Copy and Paste go where the keyboard is: the cover.
  spelling: "drop",
  "open-link": "drop",

  // ---- Still work while all is covered ----
  // The question's own buttons, and the cover's.
  yes: "works",
  no: "works",
  "go-back": "works",
  // They only move the phone panel, and somebody in a call may need it to hang up.
  phone: "works",
  "call-button": "works", // Mute, Hold, Transfer, Notes, End: the phone page's own
  "text-later": "works",
  "bar-keys": "works", // the keyboard goes to the phone bar
  close: "works",
  wide: "works",
  narrow: "works",
  "phone-item": "works",
  "case-phone-item": "works", // "Phone" in Cases' own menu
  "open-phone": "works",
  // They put something on the screen, and nothing on a page moves for them.
  menu: "works", // the right-click menu: asked before it comes up, and again by every item pressed in it
  "case-menu": "works", // the same on a case page, and all that is pressed in it
  "case-tell": "works", // a notice from Cases in the bar
  "case-box": "works", // a page's own alert, question or print window
  "case-stuck": "works", // a case page stopped answering, and the app asks about it
  "case-download": "works",
  "case-permission": "works", // the microphone, full screen
} as const;

export type Command = keyof typeof COMMANDS;

/** What starts from a case page, or is only about one. While Cases isn't shown (somebody
    signed out, and the pages wait for them unseen) all of it is dropped, covered or not:
    nothing a case page does reaches the person. A page moving from one case to another is
    not here: nobody sees that. */
export const FROM_CASES: ReadonlySet<Command> = new Set<Command>([
  "new-window", "case-link", "leave-page", "close-second", "case-phone-item", "case-menu", "case-tell", "case-box", "case-stuck",
  "case-download", "case-permission", "bar-back", "bar-forward", "bar-reload", "chrome", "calls-to-file",
]);

/** What doesn't ask the gate, and why that is right. Nothing else may. */
export const NO_GATE: Record<string, string> = {
  // The window and the app itself. The newest one wins: okToEnd (one-shell.ts) asks again.
  "tray onShow": "asks in askForPhone (main.ts), as open-phone",
  "tray onHide": "the window only; so do its X, minimize and full screen",
  "tray onQuit": "asks through okToEnd",
  "tray onReset": "asks through okToEnd",
  "tray onInstallUpdate": "asks through okToEnd",
  "tray getWindow": "not pressed",
  "eskew:quit": "asks through okToEnd",
  "eskew:reset-reload": "asks through okToEnd",
  // Answering and hanging up happen on the phone page; this is how it tells the app.
  "eskew:incoming-call": "a call",
  "eskew:call-ended": "a call",
  "eskew:call-active": "a call",
  // What the pages report. Nothing on a page moves for these.
  "eskew:set-badge": "a number on the icon",
  "eskew:person": "who is signed in",
  "eskew:sign-out-stands": "a question about the yes it already got",
  "eskew:stay-signed-in": "the answer to Sign out, given on the phone page",
  "bar:say": "what the phone bar shows",
  "bar:hear": "the phone page listens now: it is told whether it is on the screen",
  "bar:new-text": "a card, and nothing on a page moves for it",
  "shell:ready": "the bar has loaded",
  "cases:going-to": "remembered for the page's own question",
  "cases:box-over": "its own print window is closed",
  "cases:mic-over": "it let go of the microphone",
  "cases:try": "the app's own message asks whether a try is on its way; a new one goes through \"retry\"",
};
