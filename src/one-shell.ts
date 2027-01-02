// The one-window app: the case site filling the window, a thin bar above it, the
// slim phone bar along the bottom, and the phone site in a small panel over the case. Built only for a person whose
// switch is on; without it none of this runs and the app is what it always was.
// While nobody's cases may be shown (somebody else signed in, or nobody), the
// phone has the window to itself.
//
// The BrowserWindow's own page is the two bars (assets/shell.html), full size behind
// everything. The two sites are separate views on top of it, each with its own
// login storage, and the panel's edge and top (panel.html) lies between them. All the rules live in one-window.ts; this file carries them out.

import {
  app,
  BrowserWindow,
  dialog,
  Notification,
  screen,
  session,
  shell,
  systemPreferences,
  WebContentsView,
  webContents,
  type Menu,
  type Session,
  type WebContents,
} from "electron";
import * as fs from "fs";
import * as path from "path";
import { openInChrome } from "./chrome";
import { COMMANDS, FROM_CASES, type Command } from "./commands";
import { arrived, coverCheckAct, NO_PAGE, opened, settled, shortcutFor, SILENT, whenSlow, type CasePage } from "./case-rules";
import { type DialRequest } from "./dial-link";
import { attachContextMenu } from "./edit-menu";
import { log } from "./logger";
import {
  BAR_H,
  browserLink,
  CASES_ORIGIN,
  freeName,
  isCasesUrl,
  isPhoneScreen,
  isSignedInPhone,
  isPhoneUrl,
  layout,
  leaveQuestion,
  PHONE_ORIGIN,
  redirectTarget,
  ROUND,
  routeFromCases,
  routeFromPhone,
  SHADE,
  type Panel,
} from "./one-window";
import { micFromTheComputer } from "./mic";
import { CASES_PARTITION, keepPhonePanel, phoneLeftOpen } from "./one-switch";
import { isEmptyPage, neverFilled, unsaved } from "./page-watch";
import { isCallButton, isTab, readBar, readText, type Ask, type Bar, type NewText } from "./phone-bar";
import type { Call } from "./phone-call";

const ASSETS = path.join(__dirname, "..", "assets");
const CASES_MESSAGE = path.join(ASSETS, "cases-message.html");
const COVER = path.join(ASSETS, "cover.html");
export const TYPING_PRELOAD = path.join(__dirname, "typing-preload.js");
export const NOTICE_PRELOAD = path.join(__dirname, "notice-preload.js");
export const PHONE_PRELOAD = path.join(__dirname, "phone-preload.js");
const PAPER = "#f6f6f6"; // the case site's own page colour
const LOAD_TIMEOUT_MS = 25000;
/** How long the card of a new text stays. The count on the bar stays. */
export const NOTE_MS = 8000;
/** And how long it fades (assets/note.html). Under the mouse or the keyboard it waits, and then so long again, or the rest of its
    NOTE_MS when that is more. */
export const FADE_MS = 300, HELD_MS = 3000;
/** While a call has the room, it waits. After so long it isn't "Just now" any more: then only the count on the bar tells of it. */
const FRESH_MS = 60000;
/** A card that isn't drawn by then is no card. */
const DRAWN_MS = 3000;
/** How long a window that is back waits for the link or notice that brought it. */
const BACK_MS = 1000;

const BAR_BUTTONS = new Set(["phone", "item", "call-button", "text-reply", "text-later", "close", "wide", "narrow", "calls-to-file", "bar-back", "bar-forward", "bar-reload", "chrome", "yes", "no"]);

/** Windows' own minimize, maximize and close buttons, inside our bar. */
export const WINDOW_BUTTONS = { color: PAPER, symbolColor: "#241f1b", height: BAR_H - 1 };

/** A call's card that nobody has measured yet, and how long one that is just gone is waited for: the ringing card goes a
    moment before the call's own comes, and the panel doesn't jump in between. */
const FIRST_CARD = 276;
const CARD_MS = 1200;

/** A panel that opened by itself closes after the phone has been left alone for so long. */
export const LEFT_ALONE_MS = 5000;

export type PhoneStatus = "ok" | "ringing" | "call" | "signin" | "offline";

export interface ShellDeps {
  isCallActive(): boolean;
  /** What the phone page does now (phone-call.ts). */
  phoneCall(): Call;
  /** The app was told to close, and stays open after all. */
  stay(): void;
  /** The app is closing for good, and the person has already been asked. */
  closing(): boolean;
  /** Offer a number through the phone site's own confirm. */
  dial(req: DialRequest): void;
  /** "Try again" on the phone's "can't connect" page. */
  retryPhone(): void;
  showWindow(): void;
  /** showWindow, and on the Mac take the focus from another program. */
  bringToFront(): void;
  installUpdate(): void;
  /** A question in a box of its own, for when the bar can't be seen. */
  askInBox(text: string, yes: string, no: string): Promise<boolean>;
}

type Held = Map<Page, { born: number; silent: boolean }>;
/** `n` is its own number: a press counts only for the one it was made on. `text`: words about a call or a page
    that can change while they are on the bar are worked out each time they are drawn, and other words are
    another question: it gets a new number, so a press on its way to the old words counts for nothing. */
type Notice = { said?: string; n: number; text: string | (() => string); yes?: string; no?: string; tone: "ask" | "info"; done: (yes: boolean | null) => void };

/** A page that loads leaves the keyboard where the person has it. Without this Electron gives it to every page that
    loads, even one nobody can see. An update that breaks this turns the tests with real keys red ("typing in ...
    while ...", test/one-window/run.js). */
export const LEAVES_THE_KEYBOARD: Electron.WebPreferences = { focusOnNavigation: false };

/** A page somebody can type on: the phone, Cases, or a second Cases window. */
interface Page {
  readonly wc: WebContents;
  /** Its own view in `host`; null for a window that is the page itself. */
  readonly view: WebContentsView | null;
  host: Electron.View;
  readonly area: () => Electron.Rectangle;
  /** Made when it is first needed. */
  cover: WebContentsView | null;
  /** Why it is covered now: an Ending, or "load" while another page is on its way. */
  readonly why: Set<unknown>;
  /** Somebody used it since the last question. */
  used: boolean;
  /** Goes up when what was on it is gone: it crashed, or another page came. */
  born: number;
  /** The address on its way to it. */
  next: string;
  /** The person said yes: it may go without asking again. */
  mayGo: boolean;
  /** Where the person just sent it, to finish the trip after a yes. */
  trip: { go: () => void; at: number };
  /** It crashed and is not open again yet: this opens it. */
  mend: (() => void) | null;
  /** It stopped answering and hasn't started again. */
  stuck: boolean;
  /** The app itself is ending it now (endCases): that is not a crash. */
  ended: boolean;
  /** Its print window was allowed, and it hasn't said that it is over. */
  box: boolean;
  /** It was given the microphone and hasn't said that it let go of it. "frame": a frame inside it was, and
      that one can't say so (cases-preload.ts is only on the page itself). Nor can the browser's error page after
      a load that failed: it stays marked until the next page. Once too often, never once too few. */
  mic: "" | "page" | "frame";
  /** Its own question that is on the screen now (pageAsks). `over`: something else had
      locked the window already, and the window is unlocked again when that one closes. */
  question: { over: boolean; close(): void } | null;
}

/** One at a time: quit, restart or reset ("end"), sign out ("out"), one case page ("leave"). */
interface Going {
  readonly kind: "end" | "out" | "leave";
  readonly page?: Page;
  readonly pages: () => Page[];
  readonly words: string;
  readonly ask: (typed: boolean, silent: boolean, callActive: boolean) => Promise<boolean | null>;
  /** The pages that had something unsaved, or didn't answer, at the last look, and which page each was then. */
  readonly held?: Held;
  readonly last?: () => Promise<void>;
  /** Yes to everything: the pages stay covered until they are gone. */
  done?: boolean;
}

export class OneShell {
  readonly phone: WebContentsView;
  /** null = no case page exists. It may exist and be hidden: see casesShown. */
  private cases: WebContentsView | null = null;
  private casesShown = false;
  private page: CasePage = NO_PAGE;
  private panel: Panel = "closed";
  /** What the phone was before it was made full size: "Back to Cases" goes back to that. */
  private before: "closed" | "open" = "closed";
  /** The panel's edge and top, under the phone page. */
  private readonly frame: WebContentsView;
  /** The card of a new text. Made when the first one comes. */
  private noteView: WebContentsView | null = null;
  private note: (NewText & { n: number; more: number }) | null = null;
  /** When it came, and is it on the screen? It may wait for a call (seatNote). */
  private noteBorn = 0;
  private noteUp = false;
  private noteFades = false;
  /** It never fades before this: the full NOTE_MS of the text that it shows. */
  private noteUntil = 0;
  /** Which one (`n`) the card's page has said it drew. Another number than the note's: nobody knows what is on it. */
  private noteDrew = 0;
  private drawTimer: NodeJS.Timeout | null = null;
  /** New texts whose card isn't drawn yet: the page waits to hear whether it is. */
  private undrawn: { n: number; tell: (drawn: boolean) => void }[] = [];
  private noteTimer: NodeJS.Timeout | null = null;
  /** The phone page's last word for the phone bar. null = none: that page is loading, gone, signed out, or an older one. */
  private bar: Bar | null = null;
  private toldPanel: string | null = null;
  /** The height the panel keeps while a call's card is on its way (see CARD_MS). */
  private cardOnItsWay: number | null = null;
  private cardTimer: NodeJS.Timeout | null = null;
  /** Who had the keyboard when a call opened the panel by itself. It goes back there once the call is answered or gone. */
  private keysBeforeRing: "cases" | "phone" | null = null;
  /** Since when they talk (null: no call). A press on the phone page after it, and the call's card stays for the call. */
  private talksSince: number | null = null;
  /** Is the phone site's own page there? null = none has come yet. false = the last one failed, crashed, or
      is the app's own "can't connect" page. */
  private phoneUp: boolean | null = null;
  /** It has been the sign-in page for longer than a moment. */
  private signinSeen = false;
  private lastFocused: "cases" | "phone" = "cases";
  /** The window the person was in when the question on the bar was asked. null: they went on in the main one themselves. */
  private askedIn: BrowserWindow | null = null;
  private casesUrl = CASES_ORIGIN;
  private loadTimer: NodeJS.Timeout | null = null;
  private signinTimer: NodeJS.Timeout | null = null;
  private ask: Notice | null = null;
  private info: Notice | null = null;
  private infoTimer: NodeJS.Timeout | null = null;
  /** Counts every time the cases come on the screen or leave it. A download belongs to the turn it
      was started in; what comes of it later is nobody else's to hear. */
  turn = 0;
  /** Every "Saved to Downloads" notice of this turn. One that Windows calls closed may only have moved
      to its notification list, file name and all, so each is kept until Sign out takes them all away. */
  private savedNotes: Notification[] = [];
  private updateReady: Notice | null = null;
  private notices = 0;
  private buttonsColor = PAPER;
  private going: Going | null = null;
  /** Everything is covered and asked, or already goes. What a person presses now is dropped. */
  private locked = false;
  private casesWait = false;
  /** Calls to file was pressed and Cases has not heard it yet. A cover ends that. */
  private filing = false;
  private boxOpen = false;
  /** The right-click menu that came up last on a case page. */
  private caseMenu: Menu | null = null;
  /** And the phone page's: its Copy holds the words it was opened on. */
  private phoneMenu: Menu | null = null;
  /** One more each time nobody is signed in to the phone any more: what was begun before that is nobody's. */
  private left = 0;
  /** The phone page's last word about who is signed in to it. null: nobody, or it has not said so yet (personIs). */
  private person: string | null = null;
  private readonly phonePage: Page;
  private casesPage: Page | null = null;
  /** Somebody has used the phone page while it had the window to itself. */
  private phoneUsed = false;
  /** Nobody asked for the open panel: a call rang, or the cases came while somebody used the phone. It closes
      again by itself (closeWhenLeftAlone). Any press that is about the panel makes it theirs. */
  private openForNow = false;
  /** A Call link or a notice opened it: for that, not for the screen that lies there. */
  private openForCall = false;
  /** They opened it from the phone bar for the card of the call: it goes with the call. */
  private openForCard = false;
  /** The app brought the window up (comingUp), and nobody has asked for the phone page since. */
  private upByItself = false;
  /** It was hidden or minimized, and nobody has told yet why it is back (or it isn't back): see tellPanel. */
  private wasAway = false;
  private backTimer: NodeJS.Timeout | null = null;
  private phonePressedAt = 0;
  private aloneTimer: NodeJS.Timeout | null = null;
  private lastOpened = { url: "", at: 0 };
  private readonly caseWindows = new Map<BrowserWindow, Page>();
  /** The phone page's own window, while a system box locks ours in a call. */
  private lifted: BrowserWindow | null = null;
  private callTimer: NodeJS.Timeout | null = null;

  constructor(readonly win: BrowserWindow, private readonly deps: ShellDeps) {
    this.phone = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        partition: "persist:eskewphone",
        backgroundThrottling: false,
        preload: path.join(__dirname, "preload.js"),
        ...LEAVES_THE_KEYBOARD,
      },
    });
    this.phone.setBackgroundColor(PAPER); // until the page is drawn
    this.frame = this.drawn("panel.html");
    win.contentView.addChildView(this.frame);
    win.contentView.addChildView(this.phone);
    this.phonePage = this.pageIn(this.phone, win);
    this.setUpPhone();

    const bar = win.webContents;
    const loadBar = (): void => {
      if (!win.isDestroyed()) win.loadFile(path.join(ASSETS, "shell.html")).catch(() => log.error("[one] the top bar did not load"));
    };
    this.mend(bar, "bar", loadBar, () => setTimeout(loadBar, 5000));
    bar.on("unresponsive", () => bar.forcefullyCrashRenderer()); // nothing on it to lose
    loadBar();
    win.on("resize", () => this.place());
    win.on("restore", () => this.place());
    for (const e of ["show", "restore", "focus"]) win.on(e as "show", () => this.tellPanel());
    for (const e of ["hide", "minimize"]) win.on(e as "hide", () => {
      this.upByItself = false;
      this.known();
      this.wasAway = true;
      this.tellPanel();
    });
    win.on("focus", () => this.focusLast());
    win.on("focus", () => setImmediate(() => this.keysOnScreen())); // and after the event: in it, Windows may ignore the first
    this.mouseButtons(win);
    this.place();
  }

  /** What may be on the case side now (case-rules.ts caseView). Takes effect at
      once: nothing here waits. */
  showCases(view: "show" | "hide" | "none"): void {
    this.casesWait = view === "show" && !this.casesShown && this.locked; // unlock() turns them on
    if (this.casesWait) return;
    const shown = view === "show", was = this.casesShown;
    this.casesShown = shown;
    if (was && !shown) this.clearScreen();
    if (view === "none") this.dropCases();
    if (view === "show" && !this.cases) this.addCases();
    if (shown === was) return;
    this.turn++;
    this.cases?.setVisible(shown);
    for (const w of this.caseWindows.keys()) if (!w.isDestroyed()) shown ? w.showInactive() : w.hide();
    for (const p of this.allPages().slice(1)) p.wc.setAudioMuted(!shown);
    if (shown) {
      // Somebody is in the middle of something on the phone: it stays on screen.
      const closed = this.panel === "closed";
      if (closed && (this.phoneUsed || phoneLeftOpen())) this.panel = "open";
      if (closed && !this.phoneUsed) this.lastFocused = "cases";
      this.openForNow = (closed ? this.phoneUsed : this.openForNow) && !phoneLeftOpen(); // open already: a ring did that, or they did
      this.phoneUsed = false;
      this.closeWhenLeftAlone();
    } else {
      this.lastFocused = "phone";
      // A question, a file name from a case or somebody's text is not for the next person. (Minimized, place() looks at no card.)
      this.stop();
      this.info = null;
      this.dropNote();
      for (const n of this.savedNotes.splice(0)) n.close();
    }
    this.place();
    this.focusLast();
  }

  /** Cases leaves the screen: what a case page left open on it goes too. Its right-click menu and its own
      question are closed (the question with Cancel), and the page stays as it was.
      Its print window or a file picker can't be closed from here, and what is pressed in it goes to the
      page: so the page goes instead, and with it every Cases window of its process (one that a page's
      script opened; a link's has its own). They open again by themselves, unseen, as after a crash. (Sign out asked about anything typed first.)
      A page that is recording a voice note goes the same way: nobody is there to stop it. */
  private clearScreen(): void {
    this.caseMenu?.closePopup();
    this.caseMenu = null;
    this.filing = false; // Calls to file, pressed and not heard yet
    const pages = this.allPages().slice(1);
    const boxed = pages.filter((p) => p.mic || p.box || (!this.windowOf(p).isEnabled() && (!p.question || p.question.over)));
    for (const p of pages) p.question?.close();
    if (!boxed.length) return;
    log.warn("[one] Cases leaves the screen with a box of its own open, or recording: that page starts again");
    for (const p of boxed) if (!p.ended) this.endCases(p);
  }

  private windowOf(p: Page): BrowserWindow {
    return [...this.caseWindows].find(([, its]) => its === p)?.[0] ?? this.win;
  }

  private addCases(): void {
    this.cases = new WebContentsView({ webPreferences: this.casesPrefs() });
    this.cases.setBackgroundColor(PAPER);
    this.win.contentView.addChildView(this.cases, 0); // under the phone panel
    configureCasesSession(session.fromPartition(CASES_PARTITION), this);
    this.casesUrl = CASES_ORIGIN;
    this.setUpCases((this.casesPage = this.pageIn(this.cases, this.win)));
    this.loadCases(this.casesUrl);
  }

  /** The case pages go, with everything on them. */
  private dropCases(): void {
    const v = this.cases;
    if (!v) return;
    this.stopLoadTimer();
    this.bare(this.casesPage!);
    this.cases = this.casesPage = null;
    this.page = NO_PAGE;
    this.lastOpened = { url: "", at: 0 };
    v.setVisible(false);
    if (!this.win.isDestroyed()) this.win.contentView.removeChildView(v);
    for (const w of this.caseWindows.keys()) if (!w.isDestroyed()) w.destroy();
    if (!v.webContents.isDestroyed()) v.webContents.close();
  }

  private casesPrefs(): Electron.WebPreferences {
    return {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: CASES_PARTITION,
      preload: path.join(__dirname, "cases-preload.js"),
      plugins: true, // the PDF viewer inside document previews
      spellcheck: true,
      // Listening for speech never asks for the microphone (configureCasesSession), and speaking aloud isn't the page's
      // own sound, which is what Sign out mutes. The case site uses neither.
      disableBlinkFeatures: "ScriptedSpeechRecognition,ScriptedSpeechSynthesis,DocumentPictureInPictureAPI",
      ...LEAVES_THE_KEYBOARD,
      disableDialogs: true, // a page's alert and question are the app's own: pageAsks
    };
  }

  // ---- Placing ------------------------------------------------------------

  /** The size that the panel was placed for. The text's card goes by it too: asked again a moment later Windows can name another one,
      and then the card came to lie on Answer. */
  private placedFor: number[] = [0, 0];

  /** The height of the call's card that the panel was placed for (cardNow). push() places it again when that is another one. */
  private placedCard: number | null = null;

  private place(): void {
    if (this.win.isDestroyed()) return;
    // Minimized, Windows says the window is a few dots big. "restore" places it.
    if (this.win.isMinimized()) return this.push();
    const [w, h] = this.placedFor = this.win.getContentSize();
    this.placedCard = this.cardNow();
    const at = this.seats(w, h);
    this.cases?.setBounds(at.cases);
    const open = this.panelNow() === "open" && !this.lifted;
    this.round();
    this.phone.setBounds(this.lifted ? this.fill(this.lifted) : at.phone);
    this.frame.setBounds(at.frame);
    this.frame.setVisible(open);
    this.seatNote();
    this.tellPanel();
    this.keysOnScreen();
    this.push();
  }

  private seats(w: number, h: number): ReturnType<typeof layout> {
    return layout(w, h, this.panelNow(), { card: this.cardNow(), about: !!this.note?.about });
  }

  /** The panel holds only a call's card, that high. null: it is the panel it always is. */
  private cardNow(): number | null {
    return this.panelNow() !== "open" || this.lifted || this.bar?.card === undefined ? null : this.bar.card ?? this.cardOnItsWay;
  }

  /** Sets or clears it, and no more: push() sees that the height is another one. */
  private waitForCard(high: number | null): void {
    if (this.cardTimer) clearTimeout(this.cardTimer);
    this.cardOnItsWay = high;
    this.cardTimer = high === null ? null : setTimeout(() => {
      this.cardOnItsWay = this.cardTimer = null;
      this.push();
    }, CARD_MS);
  }

  /** Round corners in the small panel, square on the full page. Its cover has the same. */
  private round(): void {
    for (const v of [this.phone, this.phonePage.cover]) v?.setBorderRadius(this.panelNow() === "wide" || this.lifted ? 0 : ROUND);
  }

  private fill(w: BrowserWindow): Electron.Rectangle {
    const [width, height] = w.getContentSize();
    return { x: 0, y: 0, width, height };
  }

  /** A file picker, the print box or a page's own question locks the whole window until it
      is closed, Answer and End with it. In a call the phone page then moves, as it is, to a
      small window on top, right where its panel was, and comes back when the box is closed. */
  private keepCallInReach(): void {
    const inCall = !this.win.isDestroyed() && this.deps.phoneCall() !== null;
    if (inCall) this.callTimer ??= setInterval(() => this.keepCallInReach(), 300);
    else if (this.callTimer) {
      clearInterval(this.callTimer);
      this.callTimer = null;
      this.push(); // over, maybe only because the page said nothing for too long
    }
    const stuck = inCall && !this.win.isEnabled() && this.win.isVisible() && !this.win.isMinimized();
    if (stuck === !!this.lifted) return;
    log.info(`[one] the window is ${stuck ? "locked in a call: the phone moves to its own" : "free: the phone is back"}`);
    if (stuck) this.lift();
    else this.putBack();
  }

  private lift(): void {
    const at = this.win.getContentBounds();
    const { phone } = layout(at.width, at.height, "open");
    const w = new BrowserWindow({
      ...phone,
      x: at.x + at.width - phone.width,
      y: at.y + phone.y,
      title: "Eskew Phone",
      backgroundColor: PAPER,
      alwaysOnTop: true,
      skipTaskbar: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      show: false,
      webPreferences: { sandbox: true },
    });
    w.removeMenu();
    this.lifted = w;
    w.on("resize", () => this.place());
    w.on("focus", () => (this.phonePage.why.size ? this.phonePage.cover! : this.phone).webContents.focus());
    w.on("close", () => this.putBack()); // the page must never go down with it
    this.movePhone(w);
    w.showInactive(); // the keyboard stays in the box
  }

  private putBack(): void {
    const w = this.lifted;
    this.lifted = null;
    if (!w) return;
    if (!this.win.isDestroyed()) this.movePhone(this.win);
    w.destroy();
  }

  private movePhone(to: BrowserWindow): void {
    const p = this.phonePage;
    for (const v of [this.phone, p.cover]) {
      if (!v) continue;
      p.host.removeChildView(v);
      to.contentView.addChildView(v);
    }
    p.host = to.contentView;
    this.place();
  }

  /** With no cases to show, the phone has the whole window. */
  private panelNow(): Panel {
    return this.casesShown ? this.panel : "wide";
  }

  /** `why`: nobody asked for the page that lies there. Said with it, never a moment later: the page marks what is seen as read. */
  setPanel(next: Panel, opts: { focus?: boolean; why?: "by itself" | "for a call" } = {}): void {
    const was = this.panel;
    if (next === "wide" && was !== "wide") this.before = this.openForNow ? "closed" : was;
    this.panel = next;
    this.openForNow = opts.why === "by itself";
    this.openForCall = opts.why === "for a call";
    this.openForCard = false;
    if (opts.why !== "by itself") this.waitForCard(null); // another card, or none
    this.upByItself = false;
    if (!this.away()) this.known();
    if (next !== "closed" && opts.focus) {
      this.lastFocused = "phone";
      this.phone.webContents.focus();
    }
    this.keysOnScreen();
    if (was !== next) return this.place();
    this.tellPanel();
    this.push(); // open as it was, but perhaps no longer just as high as a card
  }

  isWide(): boolean {
    return this.panel === "wide";
  }

  isPhoneOnScreen(): boolean {
    return this.panelNow() !== "closed";
  }

  /** Put the keyboard back where the person had it. */
  private focusLast(): void {
    if (this.lastFocused === this.unseen()) this.lastFocused = this.lastFocused === "cases" ? "phone" : "cases";
    if (this.win.isDestroyed() || !this.win.isFocused()) return;
    const p = this.shortcutPage()?.page;
    const wc = p?.why.size ? p.cover!.webContents : p?.wc;
    if (wc && !wc.isDestroyed() && !wc.isFocused()) wc.focus();
  }

  /** THE rule for a page that isn't on the screen: it never has the keyboard. Full size the phone hides Cases, closed
      it is hidden itself, and the keyboard is then in the other one. focusLast never puts it there, and this takes it
      away: whenever the layout changes, when a question ends, when the window comes to the front, and when such a page
      gets it by itself. */
  private keysOnScreen(): void {
    const p = { cases: this.casesPage, phone: this.phonePage, none: null }[this.unseen()];
    if (this.lastFocused === this.unseen() || [p?.wc, p?.cover?.webContents].some((wc) => wc && !wc.isDestroyed() && wc.isFocused())) this.focusLast();
  }

  private unseen(): "cases" | "phone" | "none" {
    const panel = this.panelNow();
    if (this.lifted || panel === "open") return "none"; // lifted: the phone is in its own window, and comes back through place()
    return panel === "wide" ? "cases" : "phone";
  }

  /** A question is over. It brought `here` to the front: the keyboard goes back to the window the person was in (null: they stay). */
  giveBack(to: BrowserWindow | null, here = this.win): void {
    this.keysOnScreen();
    if (!to || to === here || here.isDestroyed() || !here.isFocused()) return; // they are in another program by now
    if ((to !== this.win && to !== this.lifted && !this.caseWindows.has(to)) || to.isDestroyed() || !to.isVisible() || to.isMinimized()) return;
    to.focus();
  }

  /** The page every shortcut and menu item is for: the one with the keyboard, in
      whichever window has it. null = no window of ours has it: nothing happens. */
  private shortcutPage(): { is: "cases" | "phone" | "second"; page: Page } | null {
    const w = this.win.isDestroyed() ? null : BrowserWindow.getFocusedWindow();
    const second = w ? this.caseWindows.get(w) : undefined;
    const is = shortcutFor({
      window: w === this.win ? "main" : second ? "second" : "none",
      casesShown: this.casesShown && !!this.cases,
      panelClosed: this.panel === "closed",
      last: this.lastFocused,
    });
    if (is === "second") return { is, page: second! };
    if (is === "cases") return { is, page: this.casesPage! };
    return is === "phone" ? { is, page: this.phonePage } : null;
  }

  /** A page that crashed takes the keyboard while it is opened again, whatever its type: it goes straight back to
      where the person has it. (Any other load leaves it alone: LEAVES_THE_KEYBOARD.) */
  openLeavingKeys(wc: WebContents, open: () => void): void {
    const has = webContents.getFocusedWebContents();
    open();
    if (has && has !== wc && !has.isDestroyed() && !has.isFocused()) has.focus();
  }

  /** The one repair for a page that dies: it is opened again, and one that dies
      again within 30 seconds gets `again` instead. (The phone page has today's, in
      main.ts.) No other page is touched for it. An end the app itself made is not a
      crash: it is always opened again, and the 30 seconds know nothing of it. */
  private mend(wc: WebContents, name: string, open: () => void, again: () => void, p?: Page): void {
    let last = -Infinity;
    wc.on("render-process-gone", (_e, d) => {
      const ours = !!p?.ended;
      if (p) p.ended = false;
      log.error(`[one] ${name} page gone: ${ours ? "ended by the app" : d.reason}`);
      if (d.reason === "clean-exit" || this.win.isDestroyed()) return;
      let act: (() => void) | null = !ours && Date.now() - last < 30000 ? again : open;
      if (!ours) last = Date.now();
      if (!p) return this.openLeavingKeys(wc, act);
      this.uncover(p, "load"); // what was on its way is gone too
      p.mend = () => {
        if (act) this.openLeavingKeys(wc, act);
        act = null; // once
      };
      if (!this.locked) this.unlock();
    });
  }

  /** The ONE place where the app itself ends a case page, and with it every page of that process.
      (One that is dead already has no process, and won't end again: it gets no mark.) */
  private endCases(p: Page): void {
    const pid = p.wc.getOSProcessId();
    if (!pid) return;
    for (const x of this.allPages()) if (x.wc.getOSProcessId() === pid) x.ended = true;
    p.wc.forcefullyCrashRenderer();
  }

  /** A case page that stops answering is ended only if the person says so. */
  private whenStuck(p: Page, end: () => void): void {
    let mine: Going | null = null;
    p.wc.on("unresponsive", () => {
      // Waiting for an answer to a question is not a page that hangs. (One process: it holds them all up.)
      if (this.allPages().some((x) => x.question)) return;
      log.warn("[one] a case page is not answering");
      p.stuck = true;
      this.push();
      if (this.going || !this.may("case-stuck")) return;
      end();
      mine = this.going;
    });
    p.wc.on("responsive", () => {
      p.stuck = false;
      // Its own question goes. Once they pressed Reload on it, it is theirs: see endCasesProcess.
      if (mine && this.going === mine && (this.ask || p !== this.casesPage)) this.stop();
      this.push();
    });
  }

  /** THE way the Cases process is ended: Reload Cases on a page that isn't answering. Every Cases
      window lives in that process and goes with it, so all of them are asked about, in one question,
      before anything is killed. Keep waiting = nothing is killed. It is killed only if the page still
      isn't answering at that moment: one that came back gets the normal Reload, for that one window.
      (Quit, restart, update and reset ask the same list in okToEnd, Sign out in okToSignOut, before
      the pages go.) `pressed`: a person asked for it, not the app. */
  private async endCasesProcess(pressed: boolean): Promise<void> {
    const p = this.casesPage;
    if (!p) return;
    let warned = false;
    const ok = await this.go({
      kind: "leave",
      page: p,
      pages: () => this.casePages(),
      words: "Loading...",
      ask: async () => {
        if (!p.stuck) return false; // it came back: nothing will be killed
        const yes = await this.askInBar(() => {
          warned = p.stuck; // the words they read are the ones they say yes to
          return warned ? "Cases is not responding. Reloading restarts every Cases window, and anything typed there and not saved will be lost." : "Cases is answering again. Reload it anyway?";
        }, "Reload", "Keep waiting");
        pressed = yes === true;
        return yes;
      },
    });
    if (ok === null) return;
    if (p.stuck && warned) return ok ? this.replace(p, "Loading...", () => this.endCases(p)) : undefined;
    if (ok) this.stop();
    if (pressed) this.command("bar-reload"); // pressed again, now that it answers
  }

  // ---- Covers ---------------------------------------------------------------

  private pageIn(on: WebContentsView | BrowserWindow, win: BrowserWindow): Page {
    const own = on instanceof WebContentsView;
    const p: Page = {
      wc: on.webContents,
      view: own ? on : null,
      host: win.contentView,
      area: own ? () => on.getBounds() : () => ({ x: 0, y: 0, width: on.getContentSize()[0], height: on.getContentSize()[1] }),
      cover: null,
      why: new Set(),
      used: false,
      born: 0,
      next: "",
      mayGo: false,
      trip: { go: () => undefined, at: 0 },
      mend: null,
      stuck: false,
      ended: false,
      box: false,
      mic: "",
      question: null,
    };
    const fit = (): void => p.cover?.setBounds(p.area());
    if (own) on.on("bounds-changed", fit);
    else on.on("resize", fit);
    p.wc.on("input-event", (_e, input) => {
      if (!["mouseDown", "rawKeyDown", "keyDown", "char", "touchStart"].includes(input.type)) return;
      if (own && input.type === "mouseDown") this.askedIn = null;
      p.used = true;
      if (p !== this.phonePage) return;
      this.phonePressedAt = Date.now();
      if (!this.casesShown) this.phoneUsed = true;
    });
    if (own) p.wc.on("focus", () => setImmediate(() => this.keysOnScreen())); // after the event, as above
    // Neither the keyboard nor a page that takes it for itself gets past a cover.
    p.wc.on("focus", () => p.why.size && p.cover!.webContents.focus());
    p.wc.on("before-input-event", (e) => p.why.size && e.preventDefault());

    // While another page is on its way nobody can type on the one it replaces.
    p.wc.on("did-start-navigation", (e) => {
      if (!e.isMainFrame || e.isSameDocument) return;
      p.next = e.url;
      if (isCasesUrl(p.wc.mainFrame.url)) this.cover(p, "load", "Loading...");
    });
    const settle = (): void => {
      p.mayGo = false;
      this.uncover(p, "load");
    };
    const fresh = (): void => {
      p.stuck = p.box = false;
      p.mic = "";
      p.born++;
      p.question?.close();
      this.push(); // a question may be about what was there
    };
    p.wc.on("render-process-gone", () => {
      fresh();
      if (this.going?.page === p) this.stop(); // the page that was asked about is gone
    });
    p.wc.on("did-navigate", () => {
      fresh();
      p.mend = null;
      settle();
      if (this.going?.page === p) this.stop(); // the page that was asked about is gone
    });
    p.wc.on("did-stop-loading", () => p.wc.isLoadingMainFrame() || settle());
    p.wc.on("did-navigate-in-page", () => p.wc.isLoadingMainFrame() || settle());
    p.wc.on("did-fail-load", (_e, _code, _desc, url, main) => main && url === p.next && settle());
    p.wc.on("did-fail-load", (_e, code, _desc, _url, main) => {
      if (!main || code === -3) return;
      p.stuck = false; // the browser engine's error page took its place
      p.born++;
      if (this.going?.page === p) this.stop();
      this.push();
    });
    return p;
  }

  /** An item of a right-click menu acts on the page with the keyboard: Paste is typing too. */
  private usedByMenu(): void {
    for (const p of this.allPages()) if (p.wc.isFocused()) p.used = true;
  }

  /** From this moment no key and no click reaches the page. After 5 seconds the cover
      has a "Go back" button (assets/cover.html). */
  private cover(p: Page, why: unknown, words: string): void {
    if (p.wc.isDestroyed()) return;
    p.why.add(why);
    if (p === this.casesPage) this.filing = false;
    if (p.why.size > 1) return;
    if (!p.cover) {
      p.cover = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "shell-preload.js"), ...LEAVES_THE_KEYBOARD } });
      p.cover.setBackgroundColor("#00000000");
      const its = p.cover.webContents;
      its.on("render-process-gone", () => this.goBackFrom(its));
      // Right above its own page, whatever else is there: Cases' own lies under the phone panel. Always a real
      // number: Electron takes "undefined" for 0, and then the cover lies under everything, unseen and unpressed.
      p.host.addChildView(p.cover, p.host.children.findIndex((v) => v === p.view) + 1);
    }
    const wc = p.cover.webContents;
    if (p === this.phonePage) this.round();
    p.cover.setBounds(p.area());
    p.cover.setVisible(true);
    if (p.wc.isFocused()) wc.focus();
    wc.loadFile(COVER, { search: words }).catch(() => undefined);
  }

  private uncover(p: Page, why: unknown): void {
    if (!p.why.delete(why) || p.why.size || !p.cover || p.wc.isDestroyed()) return;
    const hadKeys = p.cover.webContents.isFocused();
    p.cover.setVisible(false);
    if (hadKeys) p.wc.focus();
  }

  private bare(p: Page): void {
    p.why.clear();
    if (!p.cover) return;
    if (!this.win.isDestroyed()) p.host.removeChildView(p.cover);
    p.cover.webContents.close();
    p.cover = null;
  }

  private allPages(): Page[] {
    return [this.phonePage, ...(this.casesPage ? [this.casesPage] : []), ...this.caseWindows.values()].filter((p) => !p.wc.isDestroyed());
  }

  /** Those kept out of sight for somebody who signed out are not this person's to answer for. */
  private casePages(): Page[] {
    return this.casesShown ? this.allPages().slice(1) : [];
  }

  isCover(wc: WebContents): boolean {
    return this.allPages().some((p) => p.cover?.webContents === wc);
  }

  /** "Go back" on a cover: whatever covered it is off, and the page stays. */
  private goBackFrom(cover: WebContents): void {
    const p = this.allPages().find((x) => x.cover?.webContents === cover);
    if (!p) return;
    this.stop();
    if (!p.why.has("load") || (p.mend && p !== this.casesPage)) return; // a window that crashed has nothing to go back to
    if (p === this.casesPage) this.stayOnPage();
    else p.wc.stop();
    this.uncover(p, "load");
  }

  /** The way every page ends: case-rules.ts coverCheckAct. true = end them now, in the
      same breath. The newest one wins: the one before it is off. */
  private async go(g: Going): Promise<boolean | null> {
    this.stop();
    this.going = g;
    const ok = await coverCheckAct<Page>({
      // Asked for at the start of every look: from here nothing new opens.
      pages: () => {
        this.locked = g.kind !== "leave";
        return g.pages();
      },
      calling: () => (g.kind === "end" && this.deps.isCallActive() ? this.phonePage : null),
      cover: (p) => this.cover(p, g, g.words),
      uncover: () => {
        for (const p of this.allPages()) {
          this.uncover(p, g);
          p.used = false;
        }
        this.unlock();
      },
      unsaved: async (p) => {
        const born = p.born;
        const hold = (text: string): void => {
          if (text === "" || (g.kind === "end" && p === this.phonePage && this.deps.isCallActive())) g.held?.delete(p); // a call has words of its own
          else g.held?.set(p, { born, silent: text === SILENT });
        };
        const text = await unsaved(p.wc, (late) => {
          if (this.going !== g || p.born !== born) return;
          p.stuck = false;
          hold(late);
          this.push();
        });
        if (text !== SILENT) p.stuck = false; // it answers
        hold(text);
        return text;
      },
      used: (p) => p.used,
      ask: (f) => g.ask(f.typed, f.silent, f.callActive),
      over: () => this.going !== g,
      last: g.last,
    });
    if (this.going !== g) return null;
    if (ok) g.done = true;
    else this.stop();
    return ok;
  }

  /** Whatever was about to end stays: its question goes and its covers come off. */
  stop(): void {
    const g = this.going;
    if (!g) return;
    this.going = null;
    this.answer(null);
    for (const p of this.allPages()) this.uncover(p, g);
    if (g.kind === "end" && g.done) this.deps.stay();
    this.unlock();
  }

  /** The covers are off. The two things that waited: Cases turned on, and pages that crashed. */
  private unlock(): void {
    this.locked = false;
    if (this.win.isDestroyed()) return;
    if (this.casesWait) this.showCases("show");
    for (const p of this.allPages()) p.mend?.();
  }

  // ---- The gate --------------------------------------------------------------

  /** The one place that says whether what a person pressed, or a case page does, may happen
      now (commands.ts).
      false = dropped: nothing keeps it for later. */
  may(name: Command): boolean {
    if (!this.casesShown && FROM_CASES.has(name)) {
      log.info(`[one] ${name} while Cases isn't shown: dropped`);
      return false;
    }
    const how = COMMANDS[name];
    if (how === "drop-quit" && this.going?.kind === "out") return true;
    const covered = this.locked || (how === "drop-page" && !!this.casesPage?.why.size);
    if (!covered || how === "works") return true;
    log.info(`[one] ${name} pressed under a cover: dropped`);
    return false;
  }

  /** Something was pressed. Every way to press it, wherever it is, ends here. */
  command(name: Command, about?: unknown): void {
    if (this.may(name)) this.does[name]?.(about);
  }

  /** What each press does. Nothing else calls these. */
  private readonly does: Partial<Record<Command, (about: any) => void>> = {
    back: () => this.travel(-1),
    forward: () => this.travel(1),
    reload: () => this.reloadActive(false),
    "force-reload": () => this.reloadActive(true),
    zoom: (step: number | null) => this.zoom(step),
    "tray-reload": () => this.reloadPhone(false),
    retry: () => this.deps.retryPhone(),
    "bar-back": () => this.casesPage && this.step(this.casesPage, -1),
    "bar-forward": () => this.casesPage && this.step(this.casesPage, 1),
    "bar-reload": () => this.reloadCases(),
    chrome: () => openInChrome(this.casesUrl),
    "calls-to-file": () => this.callsToFile(),
    "open-case": (url: string) => void this.openCase(url),
    "case-link": (url: string) => this.followFromCases(url),
    "phone-link": (url: string) => openOutside(url),
    dial: (req: DialRequest) => this.deps.dial(req),
    yes: (n) => this.pressNotice(true, n),
    no: (n) => this.pressNotice(false, n),
    "go-back": (cover: WebContents) => this.goBackFrom(cover),
    // Closes it only when they can see it: in a window that is minimized or hidden, this asks for it.
    phone: () => {
      const closes = this.panel !== "closed" && this.win.isVisible();
      if (closes) this.setPanel("closed");
      else this.showPhone();
      keepPhonePanel(!closes);
    },
    close: () => {
      this.setPanel("closed");
      keepPhonePanel(false);
    },
    wide: () => this.setPanel("wide", { focus: true }),
    narrow: () => {
      this.setPanel(this.before);
      this.lastFocused = "cases";
    },
    // Pressed again it closes the panel, unless a call rings in it.
    item: (to) => {
      if (!this.bar || !isTab(to)) return;
      const there = this.bar.at === to;
      if (there && this.panel === "open" && this.win.isVisible() && this.deps.phoneCall() !== "ringing") return this.does.close!(null);
      this.showPhone(undefined, there ? undefined : { do: "go", to });
      keepPhonePanel(true);
    },
    "call-button": ([what, call]: [unknown, unknown]) => {
      if (!isCallButton(what) || !this.bar?.call || this.bar.call.id !== call) return; // pressed for a call that is over
      const ask: Ask = { do: what, call: this.bar.call.id };
      // The card of the call lies open: Notes, or the name, pressed again closes it. What is typed there stays.
      if ((what === "notes" || what === "call") && this.cardNow() !== null && this.bar.at === "call" && this.win.isVisible()) return this.setPanel("closed");
      if (what === "transfer" || what === "notes" || what === "call") {
        const forCard = this.bar.card !== undefined && (this.panel === "closed" || this.openForNow || this.openForCard);
        this.showPhone(undefined, ask);
        this.openForCard = forCard;
      }
      else this.askPhone(ask);
    },
    "text-reply": (n) => {
      const text = this.note;
      if (!text || text.n !== n) return;
      this.dropNote();
      this.showPhone(undefined, text.chat ? { do: "chat", chat: text.chat } : { do: "thread", number: text.number });
      keepPhonePanel(true);
    },
    "text-later": (n) => void (this.note?.n === n && this.dropNote()),
    "bar-keys": () => {
      if (this.win.isDestroyed() || !this.win.isFocused()) return;
      const bars = this.win.webContents, to = bars.isFocused() && this.panelNow() === "open" && !this.lifted ? this.frame.webContents : bars;
      if (to === this.frame.webContents && this.cardNow() !== null) return this.phone.webContents.focus(); // a call's card has no top: its first button is on the page
      to.focus();
      to.send("shell:keys");
    },
    "phone-item": () => this.phoneItem(),
    "case-phone-item": () => this.showPhone("wide"), // "Phone" in the case site's own menu is the full phone page
    "case-tell": ([text, yes, forMs]: [string, string?, number?]) => this.tell(text, yes, undefined, forMs),
    "open-phone": (forCall) => this.showPhone(undefined, undefined, forCall === true),
  };

  /** The person said yes to leaving the phone page: its own warning needn't ask again. */
  get phoneMayGo(): boolean {
    return this.phonePage.mayGo;
  }

  /** One page is closed or replaced: `act` does it. false = it stays: they said no, or the question went by itself. */
  private async leave(p: Page, yes: string, act: () => void): Promise<boolean> {
    if (p.wc.isDestroyed()) return false;
    const where = p === this.casesPage ? "Cases" : p === this.phonePage ? "Phone" : "The second Cases window";
    const held: Held = new Map();
    const g: Going = {
      kind: "leave",
      held,
      page: p,
      pages: () => [p],
      words: "Loading...",
      ask: () =>
        this.askInBar(() => {
          const now = this.stillHeld(held);
          if (now.silent) return `${where} isn't answering. Something typed there may not be saved.`;
          return now.typed ? `${where} has something that isn't saved.` : `Nothing in ${where} is unsaved any more.`;
        }, yes, "Keep it"),
    };
    if ((await this.go(g)) !== true) return false;
    this.replace(p, g.words, act);
    return true;
  }

  private stillHeld(held: Held): { typed: boolean; silent: boolean } {
    const there = [...held].filter(([p, was]) => !p.wc.isDestroyed() && p.born === was.born);
    return { typed: there.length > 0, silent: there.some(([, was]) => was.silent) };
  }

  /** The words of a question about the end of everything, for as long as it is on the bar: the call may end
      or die meanwhile, a page that crashes takes its unsaved words with it, and one that was only slow
      answers after all. A yes looks again anyway. */
  private endWords(onCall: boolean, held: Held): string {
    return leaveQuestion({ callActive: onCall && this.deps.isCallActive(), ...this.stillHeld(held) }) ?? (onCall ? "The call has ended. Anything not saved will be lost." : "Nothing is unsaved any more.");
  }

  private replace(p: Page, words: string, act: () => void): void {
    p.mayGo = true;
    p.next = "";
    this.cover(p, "load", words); // until the next page is there
    this.stop();
    act();
  }

  // ---- Calls --------------------------------------------------------------

  /** A call is ringing: the panel opens by itself. The keyboard stays put. */
  onRing(): void {
    if (this.panel === "closed") this.beforeRing();
    if (this.panel === "closed") this.showForNow();
    else this.push();
    this.seatNote(); // it may lie where Answer comes
    this.comingUp();
    this.keepCallInReach();
    this.talksSince = null; // the page says "busy" a moment before it says that it rings
  }

  /** A ring is about to open the panel. */
  private beforeRing(): void {
    this.keysBeforeRing = this.lastFocused;
    if (this.bar?.card === null) this.waitForCard(FIRST_CARD);
  }

  /** Nobody asked for it: a ring, or the phone was signed out. So it is never remembered, and closes again by itself. */
  private showForNow(): void {
    this.setPanel("open", { why: "by itself" });
    this.closeWhenLeftAlone();
  }

  /** The panel that opened by itself closes again once the call is over and nobody has touched the phone for a
      moment. It waits for as long as something typed there isn't saved, or the phone has something to say. */
  private closeWhenLeftAlone(): void {
    if (this.aloneTimer) clearTimeout(this.aloneTimer);
    this.aloneTimer = null;
    // An answered call has its buttons on the phone bar: the panel needn't stay for it. In a call the page always
    // asks before it is left (the call would end). Closing the panel leaves nothing, so then only typed words count.
    // Unless they work on the card: whoever stops to listen must not lose the notes from sight.
    const worksOnIt = (): boolean => !!this.bar?.card && this.talksSince !== null && this.phonePressedAt > this.talksSince + 300; // the press on Answer itself is none
    const quiet = (): boolean => this.deps.phoneCall() === null || (this.deps.phoneCall() === "call" && !!this.bar?.call && this.openForNow && !worksOnIt());
    // Only a call's card lay there, and it is gone with its call: nothing is left to look at.
    const gone = (): boolean => this.deps.phoneCall() === null && this.bar?.card === null && this.cardOnItsWay !== null;
    const may = (): boolean => (this.openForNow || (this.openForCard && gone())) && !this.win.isDestroyed() && quiet();
    const rest = (): boolean => gone() || Date.now() - this.phonePressedAt >= LEFT_ALONE_MS;
    if (!may()) return;
    this.aloneTimer = setTimeout(async () => {
      const p = this.phonePage, busy = (): boolean => !rest() || !this.phoneUp || this.onSignIn() || p.why.size > 0 || !!p.question || !!this.ask || !!this.lifted || !!this.bar?.asks;
      if (may() && !busy() && (await unsaved(p.wc, undefined, this.deps.phoneCall() === "call")) === "" && may() && !busy()) this.setPanel("closed");
      else {
        if (gone()) { // something there isn't saved yet: the panel it always is, to see what
          this.waitForCard(null);
          this.push();
        }
        this.closeWhenLeftAlone();
      }
    }, gone() ? 200 : LEFT_ALONE_MS);
  }

  /** Something about the call is another way now, whatever it is: draw what is so. */
  callChanged(): void {
    if (this.deps.phoneCall() !== "call") this.talksSince = null;
    else this.talksSince ??= Date.now();
    // Answer or Decline took the keyboard for that one press: what they were typing in the case goes on. (A card of a
    // ringing call has nothing to type in. An older page lies there whole, and may have.)
    if (this.keysBeforeRing && this.deps.phoneCall() !== "ringing") {
      const back = this.keysBeforeRing === "cases" && this.openForNow && this.casesShown && this.lastFocused === "phone" && this.cardNow() !== null;
      this.keysBeforeRing = null;
      if (back) {
        this.lastFocused = "cases";
        this.focusLast();
      }
    }
    this.seatNote();
    this.push();
    this.keepCallInReach();
    this.closeWhenLeftAlone();
  }

  /** What the Phone button says. Worked out from what is so each time it is drawn, and kept nowhere. */
  private phoneStatus(): PhoneStatus {
    if (this.phoneUp === false) return "offline";
    return this.deps.phoneCall() ?? (this.signinSeen && this.onSignIn() ? "signin" : "ok");
  }

  private onSignIn(): boolean {
    try {
      const u = new URL(this.phone.webContents.getURL());
      return u.origin === PHONE_ORIGIN && u.pathname.split("/")[1] === "login";
    } catch {
      return false;
    }
  }

  // ---- The phone bar ------------------------------------------------------

  /** One of the app's own small pages, on top of Cases. */
  private drawn(file: string): WebContentsView {
    const v = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "shell-preload.js"), ...LEAVES_THE_KEYBOARD } });
    v.setBackgroundColor("#00000000");
    v.setVisible(false);
    const load = (): void => {
      if (!v.webContents.isDestroyed()) v.webContents.loadFile(path.join(ASSETS, file)).catch(() => log.error(`[one] ${file} did not load`));
    };
    this.mend(v.webContents, file, load, () => setTimeout(load, 5000));
    load();
    return v;
  }

  private draw(v: WebContentsView, state: unknown): void {
    if (!v.webContents.isDestroyed() && !v.webContents.isCrashed()) v.webContents.send("shell:state", state);
  }

  /** A page that the app itself drew: only there are its buttons. */
  isDrawn(wc: WebContents): boolean {
    return wc === this.win.webContents || wc === this.frame.webContents || wc === this.noteView?.webContents;
  }

  /** Is the phone bar on the screen? */
  private hasLine(): boolean {
    return this.panelNow() !== "wide";
  }

  /** The phone page says what is so: counts, its screen, its call. */
  heardBar(said: unknown, at: unknown): void {
    const was = this.bar;
    this.bar = said === null || !this.counts(at) ? null : readBar(said); // with nobody in it is the last person's: dropped for good
    if (!this.bar || this.bar.card) this.waitForCard(null);
    else if (was?.card && (this.openForNow || this.openForCard)) this.waitForCard(was.card);
    this.push();
    if (this.bar?.asks && !was?.asks && this.panel === "closed") this.showForNow();
    else if (!!this.bar?.call !== !!was?.call || was?.asks !== this.bar?.asks || !!was?.card !== !!this.bar?.card) this.closeWhenLeftAlone();
  }

  private askPhone(ask: Ask): void {
    const wc = this.phone.webContents;
    if (!wc.isDestroyed() && !wc.isCrashed()) wc.send("bar:ask", ask);
  }

  /** Hidden or minimized: nobody sees what is in the window. */
  private away(): boolean {
    return !this.win.isVisible() || this.win.isMinimized();
  }

  /** THE rule for every place where the app itself is about to show or restore the window, said BEFORE it does: what lay
      there is not read for that. A person who asked for the phone page takes it off again (showPhone, setPanel). */
  comingUp(): void {
    if (!this.wasAway && !this.away()) return;
    this.known();
    this.upByItself = true;
    this.tellPanel();
  }

  /** Why the window is back is known now. */
  private known(): void {
    this.wasAway = false;
    if (this.backTimer) clearTimeout(this.backTimer);
    this.backTimer = null;
  }

  /** Does anybody see the phone page? It marks nothing as read behind a closed panel, or in a window that is hidden or
      minimized. The page is only told: the call, its sound and the panel stay as they are. `again`: it has just loaded.
      A Mac brings a hidden app back by itself for a link or a notice, and only then says which. So a window that is back
      counts as seen once the reason is known (comingUp, setPanel), or after BACK_MS: then the person brought it back. */
  tellPanel(again = false): void {
    if (this.win.isDestroyed()) return;
    if (this.wasAway && !this.away()) this.backTimer ??= setTimeout(() => {
      this.known();
      this.tellPanel();
    }, BACK_MS);
    const size = this.lifted ? "open" : this.panelNow(), panel = !this.lifted && (this.away() || this.wasAway) ? "closed" : size;
    const unasked = (panel === "open" && this.openForNow) || (panel !== "closed" && (this.upByItself || this.openForCall)), now = `${panel} ${size} ${unasked}`;
    if (!again && this.toldPanel === now) return;
    this.toldPanel = now;
    this.askPhone({ do: "panel", panel, unasked, size });
  }

  /** A new text: a small card above the phone bar. true = the card is drawn and the person has it in front of them, or it
      waits for the call they have in front of them: the page needs no other notice for it. One card: with more than one
      it shows the newest, and how many more. */
  async newText(said: unknown, at: unknown): Promise<boolean> {
    const text = readText(said);
    if (!text || !this.counts(at) || !this.hasLine() || this.lifted || this.locked || this.away()) return false;
    if (this.noteFades) this.dropNote(); // its time is over: it is out of the way before the next one is drawn, however long that takes
    const n = ++this.notices;
    this.note = { ...text, n, more: this.note ? this.note.more + 1 : 0 };
    this.noteBorn = Date.now();
    this.noteView ??= this.textCard();
    this.noteUntil = Date.now() + NOTE_MS;
    if (this.noteUp) this.fadeNote();
    const drawn = await new Promise<boolean>((tell) => {
      this.undrawn.push({ n, tell });
      this.mustDraw(true);
      this.place();
    });
    return drawn && !this.win.isDestroyed() && this.win.isFocused();
  }

  private textCard(): WebContentsView {
    const v = this.drawn("note.html");
    // It fades: the mouse that comes there wants what lies under it. The card is gone before the click.
    v.webContents.on("before-mouse-event", (e, mouse) => {
      if (!this.noteFades || mouse.type === "mouseLeave") return;
      e.preventDefault();
      this.dropNote();
    });
    // What held it open is gone with the page: it was never told that the mouse left.
    v.webContents.on("render-process-gone", () => {
      if (!this.noteUp) return this.undraw();
      if (this.noteFades) return this.dropNote();
      this.hideNote(); // nothing is to be seen there: it comes back once it is drawn again
      this.mustDraw();
    });
    return v;
  }

  /** THE rule for the card of a text or a chat, asked each time anything moves: while a call rings, or has its card up, it
      never lies over the panel. No room beside it or above it: it waits, and comes after the call if it is still new.
      This is the ONE place where it goes up, and only once its page has said that it drew THIS text: what the page shows before
      that can be another person's (mustDraw). */
  private seatNote(): void {
    if (!this.note || this.win.isDestroyed() || this.win.isMinimized()) return;
    if (!this.hasLine() || this.lifted) return this.dropNote();
    const v = this.noteView!, [w, h] = this.placedFor, at = this.seats(w, h);
    if (!at.free && (this.cardNow() !== null || this.deps.phoneCall() !== null)) {
      if (this.noteFades) return this.dropNote();
      for (const u of this.undrawn.splice(0)) u.tell(true);
      return this.hideNote();
    }
    v.setBounds(at.note);
    if (this.noteUp || this.locked || this.away()) return;
    if (Date.now() - this.noteBorn > FRESH_MS) return this.dropNote();
    if (this.noteDrew !== this.note.n) return this.mustDraw();
    this.noteUp = true;
    this.win.contentView.addChildView(v); // on top, also of a phone page that was out of the window meanwhile
    this.noteUntil = Date.now() + NOTE_MS;
    this.fadeNote();
    v.setVisible(true);
  }

  /** The card's page has three seconds to say that it drew this text, up already or not. No word: no card, only the count on the bar. */
  private mustDraw(anew = false): void {
    if (this.drawTimer && !anew) return;
    this.stopDraw();
    this.drawTimer = setTimeout(() => this.dropNote(), DRAWN_MS);
    this.showNote();
  }

  private stopDraw(): void {
    if (this.drawTimer) clearTimeout(this.drawTimer);
    this.drawTimer = null;
  }

  /** Its page is empty again. The same text gets a new number, so a word still on its way about the old one counts for nothing. */
  private undraw(): void {
    if (this.note) this.note.n = ++this.notices;
  }

  /** Only for a card that is bright, or goes this very moment (hideNote). What has begun to fade is on its way out, and nothing
      stops that: a card that nobody can see must never take a click (textCard lets none through as long as noteFades is so). */
  private stopNote(): void {
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.noteTimer = null;
    this.noteFades = false;
  }

  /** Its time over it fades, and is gone. Not under the mouse, and the mouse may lie there without ever having moved. */
  private fadeNote(): void {
    this.stopNote();
    this.noteTimer = setTimeout(() => {
      if (!this.note) return;
      if (this.mouseOnNote()) return this.fadeNote();
      if (systemPreferences.getAnimationSettings().prefersReducedMotion) return this.dropNote(); // nothing fades then
      this.noteFades = true;
      this.showNote();
      this.noteTimer = setTimeout(() => this.dropNote(), FADE_MS);
    }, Math.max(HELD_MS, this.noteUntil - Date.now()));
  }

  /** The ONE place that draws the card: what it says, since when, and whether it fades just now. A draw in the middle of a
      fade that left that out would light it up again. */
  private showNote(): void {
    if (this.noteView) this.draw(this.noteView, this.note && { ...this.note, born: this.noteBorn, fades: this.noteFades });
  }

  private mouseOnNote(): boolean {
    if (this.win.isDestroyed() || !this.win.isFocused()) return false; // another program may lie over it: then only what the card itself says counts
    const at = screen.getCursorScreenPoint(), w = this.win.getContentBounds(), v = this.noteView!.getBounds(), x = at.x - w.x - v.x, y = at.y - w.y - v.y;
    return x >= SHADE && y >= SHADE && x < v.width - SHADE && y < v.height - SHADE;
  }

  /** The mouse or the keyboard is on the card: it waits for them. */
  private holdNote(n: unknown, holds: boolean): void {
    if (!this.note || this.note.n !== n || !this.noteUp || this.noteFades) return;
    if (!holds) return this.fadeNote();
    this.stopNote();
    this.showNote();
  }

  /** The card says which text it shows now. Those before it are the "and 1 more". */
  private noteDrawn(n: unknown): void {
    if (typeof n !== "number" || this.note?.n !== n) return;
    // Up already, with the one before: this one's full time starts now, not when it came. (Held or fading, it stays so.)
    if (this.noteUp && this.noteDrew !== n) {
      this.noteUntil = Date.now() + NOTE_MS;
      if (this.noteTimer && !this.noteFades) this.fadeNote();
    }
    this.noteDrew = n;
    this.stopDraw();
    this.seatNote();
    for (const w of this.undrawn.splice(0)) w.tell(w.n <= n && this.noteUp);
  }

  private dropNote(): void {
    if (!this.note) return;
    this.note = null;
    for (const w of this.undrawn.splice(0)) w.tell(false);
    this.hideNote();
  }

  private hideNote(): void {
    this.stopNote();
    this.stopDraw();
    if (!this.noteUp) return;
    this.noteUp = false;
    this.undraw();
    const v = this.noteView!, hadKeys = v.webContents.isFocused();
    v.setVisible(false);
    this.draw(v, null); // gone from under the mouse: when it is back, that is asked anew
    if (hadKeys) this.focusLast();
  }

  // ---- The phone site -----------------------------------------------------

  private setUpPhone(): void {
    const wc = this.phone.webContents;
    attachContextMenu(this.win, wc, { may: (name) => this.may(name), inBrowser: (url) => browserLink("phone", url), used: () => this.usedByMenu(), up: (menu) => (this.phoneMenu = menu), whose: () => this.left });
    wc.on("focus", () => (this.lastFocused = "phone"));
    wc.setWindowOpenHandler(({ url }) => {
      this.followFromPhone(url);
      return { action: "deny" };
    });
    wc.on("will-navigate", (e) => {
      if (isPhoneUrl(e.url)) return;
      e.preventDefault();
      this.followFromPhone(e.url);
    });
    // A failed load still "finishes", under the phone site's own address. Only a
    // page that really arrived may clear "Phone is offline".
    const there = (up: boolean): void => {
      this.phoneUp = up;
      this.push();
    };
    const gone = (): void => {
      this.person = null;
      this.forget();
      there(false);
      this.phoneMoved();
    };
    wc.on("did-fail-load", (_e, code, _desc, _url, main) => main && code !== -3 && gone());
    wc.on("render-process-gone", gone);
    wc.on("did-navigate", (_e, url) => {
      this.person = null; // another page, and it says itself who is in
      this.forget();
      there(isPhoneUrl(url));
      this.phoneMoved();
      this.signOutOver(); // the page that asked is gone
    });
    // The bar is the handle that moves the window. A page's own drag areas would
    // swallow clicks, and its top bar no longer needs room for the Mac's buttons.
    wc.on("did-finish-load", () => {
      wc.insertCSS(
        "*,*::before,*::after{-webkit-app-region:no-drag!important}.side-app-bar{padding-left:16px!important}"
      ).catch(() => undefined);
      this.checkSignIn();
    });
    wc.on("did-navigate-in-page", (_e, _url, main) => {
      if (!main) return;
      this.phoneMoved();
      this.checkSignIn();
    });
  }

  /** What the phone page said for the bar goes, and so does the height of its card: the panel is whole again, with its Close in sight. */
  private forget(): void {
    this.bar = this.toldPanel = null;
    this.waitForCard(null);
  }

  // In what order the phone page speaks (its watchCases and PhoneBarLink). First load and reload: its facts, then the person.
  // Sign-in: the person while still at /login, the address, its facts, the person again. Sign out: nobody, perhaps more facts, /login.
  // A sign-in that runs out: only the address, no word about the person; so a signed-out address ends the person too, and so does a
  // new page. Facts that come too early are dropped, and asked for once somebody is in.
  /** THE rule for "somebody is signed in to the phone": the page's last word about it is a person, AND it is at an address that has one. */
  private someoneIn(): boolean {
    return this.person !== null && !this.phone.webContents.isDestroyed() && isSignedInPhone(this.phone.webContents.getURL());
  }

  /** The phone page says who is signed in to it, or that nobody is (main.ts). */
  personIs(person: string | null): void {
    if (this.win.isDestroyed()) return;
    if (person === null || (this.person !== null && this.person !== person)) this.nobodyIn();
    this.person = person;
    this.askAgain();
  }

  /** Somebody is in and there is no bar: what their page said before that was dropped, so it says it again. */
  private askAgain(): void {
    if (this.someoneIn() && !this.bar) this.askPhone({ do: "say", call: "" });
  }

  /** Does what the page says count? Somebody is signed in, and it was said at an address that has one (`at`). */
  private counts(at: unknown): boolean {
    return isSignedInPhone(String(at)) && this.someoneIn();
  }

  /** The phone page is at another address: a full load, a redirect, or a change without a load (that is how a sign-in that ran
      out gets to the sign-in page, and the page says nothing of it). */
  private phoneMoved(): void {
    if (this.win.isDestroyed()) return;
    if (!this.someoneIn()) this.nobodyIn();
    else this.askAgain();
  }

  /** THE function for "nobody is signed in to the phone", however that came: the page said so, or it is at an address
      without a person. Nothing of theirs stays on the screen, and nothing lies over the panel's own buttons. Not touched: a call
      (it goes on for as long as its page does), and Cases, which has a sign-in of its own and goes only when they press Sign out. */
  private nobodyIn(): void {
    if (this.win.isDestroyed()) return;
    this.person = null;
    this.left++;
    this.signOutOver(); // a yes to Sign out now would sign out whoever is next
    this.openForCard = false;
    this.forget();
    this.dropNote();
    this.phoneMenu?.closePopup();
    this.phoneMenu = null;
    this.push(); // the panel's height, and the words of a card that waits unseen
  }

  /** Signed out of the phone means no calls ring here, so it must be seen. */
  private checkSignIn(): void {
    if (!this.phoneUp) return;
    if (this.signinTimer) clearTimeout(this.signinTimer);
    if (!this.onSignIn()) {
      this.signinSeen = false;
      return this.push();
    }
    this.signinTimer = setTimeout(() => {
      if (this.win.isDestroyed() || !this.onSignIn()) return;
      this.signinSeen = true;
      this.push();
      if (this.panel === "closed") this.showForNow();
    }, 1500);
  }

  private followFromPhone(url: string): void {
    const r = routeFromPhone(url);
    if (r.to === "cases") this.command("open-case", url);
    else if (r.to === "browser") this.command("phone-link", r.url);
  }

  /** "Open case" in the phone: the case shows on the left. */
  private async openCase(url: string): Promise<void> {
    if (!isCasesUrl(url)) return;
    const wc = this.cases?.webContents;
    if (!wc || !this.casesShown) return openOutside(url); // as in today's app
    // The phone site asks twice when its first try gives it no window back, and
    // people double click. One press, one page.
    const now = Date.now();
    if (this.lastOpened.url === url && now - this.lastOpened.at < 1500) return;
    this.lastOpened = { url, at: now };
    const wide = this.panel === "wide";
    if (wide) this.setPanel(this.before); // the question is about what is typed there: they see it
    if (wc.getURL() !== url && !(await this.leave(this.casesPage!, "Open the other case", () => this.loadCases(url)))) {
      if (wide && this.panel === this.before) this.setPanel("wide");
      return; // all is as it was when they pressed, the keyboard too
    }
    this.lastFocused = "cases";
    this.focusLast();
  }

  // ---- The case site ------------------------------------------------------

  private setUpCases(p: Page): void {
    const wc = p.wc;
    wc.on("focus", () => (this.lastFocused = "cases"));
    this.applyCaseRules(p, this.win);

    wc.on("did-start-loading", () => this.push());
    wc.on("render-process-gone", () => this.push());
    wc.on("did-stop-loading", () => {
      if (wc !== this.cases?.webContents) return;
      this.stopLoadTimer();
      this.page = settled(this.page);
      this.neverWhite();
      this.push();
    });
    wc.on("did-navigate", (_e, url) => {
      if (wc !== this.cases?.webContents) return;
      if (isCasesUrl(url)) this.page = arrived();
      this.sawCaseUrl(url);
    });
    wc.on("did-navigate-in-page", (_e, url, main) => main && this.sawCaseUrl(url));
    wc.on("did-fail-load", (_e, code, desc, url, main) => {
      if (wc !== this.cases?.webContents) return;
      if (code === -3 || !main || !isCasesUrl(url)) return;
      log.error(`[one] cases did-fail-load ${code} ${desc}`);
      this.casesUrl = url;
      this.page = NO_PAGE; // the browser engine has already taken the page away
      this.showCasesMessage("offline");
    });
    const open = (): void => {
      if (wc !== this.cases?.webContents) return;
      this.page = NO_PAGE;
      this.loadCases(this.casesUrl);
    };
    this.mend(wc, "cases", open, () => {
      if (wc !== this.cases?.webContents) return;
      this.page = NO_PAGE;
      this.showCasesMessage("stopped");
    }, p);
    this.whenStuck(p, () => void this.endCasesProcess(false));
  }

  /** The rules every case page gets, in the main window or a second one. */
  private applyCaseRules(p: Page, owner: BrowserWindow): void {
    const wc = p.wc;
    attachContextMenu(owner, wc, {
      may: (name) => this.may("case-menu") && this.may(name),
      inBrowser: (url) => browserLink("cases", url),
      used: () => this.usedByMenu(),
      up: (menu) => (this.caseMenu = menu),
    });
    wc.setUserAgent(`${wc.getUserAgent()} EskewPhoneDesktop/${app.getVersion()}`);

    wc.setWindowOpenHandler(({ url }) => {
      if (url === "" || url.startsWith("about:")) {
        // The case site opens an empty tab and fills it in later (Word, card
        // pages). Refused, it falls back to a plain link, which lands below.
        return { action: "deny" };
      }
      if (isCasesUrl(url)) {
        if (!this.may("new-window")) return { action: "deny" };
        return {
          action: "allow",
          outlivesOpener: true, // closing one Cases window never closes another
          overrideBrowserWindowOptions: {
            width: 1100,
            height: 800,
            title: "Cases",
            autoHideMenuBar: true,
            backgroundColor: PAPER,
            show: false, // it is made a moment later: did-create-window shows it
            // Alone in its window: a page that loads there gets the keyboard, or a new window could open without it.
            webPreferences: { ...this.casesPrefs(), focusOnNavigation: true },
          },
        };
      }
      this.command("case-link", url);
      return { action: "deny" };
    });

    let startedAt = "";
    wc.on("will-navigate", (e) => {
      if (isCasesUrl(e.url)) {
        startedAt = e.url;
        return this.may("case-page") ? undefined : e.preventDefault();
      }
      e.preventDefault();
      if (!e.url.startsWith("file:")) this.command("case-link", e.url); // file: = something dropped on the page
    });
    wc.on("will-redirect", (e) => {
      if (!e.isMainFrame || isCasesUrl(e.url)) return;
      e.preventDefault();
      if (this.may("case-link")) this.followFromCases(redirectTarget(startedAt, e.url), true);
    });

    // The page itself asks before it goes. Electron refuses the move without a word;
    // ask instead, without a box that could sit on top of a ringing call.
    wc.on("will-prevent-unload", (e) => {
      if (p.mayGo || this.deps.closing()) return e.preventDefault();
      if (!this.may("leave-page")) return;
      const own = (): void => (p === this.casesPage ? this.loadCases(this.casesUrl) : owner.destroy());
      void this.leave(p, "Leave", Date.now() - p.trip.at < 2000 ? p.trip.go : own);
    });

    wc.on("did-create-window", (child) => {
      if (!this.allPages().includes(p)) return child.destroy(); // the pages went meanwhile, and it with them
      const its = this.pageIn(child, child);
      this.caseWindows.set(child, its);
      const g = this.going;
      // It came while they are covered, and would end with them: nobody types on it now. (Reload of a page that hangs ends every one of them.)
      if (g && (g.kind !== "leave" || g.pages().includes(its)) && this.casesPage?.why.has(g)) this.cover(its, g, g.words);
      this.mouseButtons(child);
      child.on("focus", () => this.focusLast());
      const close = (): void => {
        if (!child.isDestroyed()) child.destroy();
      };
      child.on("close", (e) => {
        if (this.deps.closing()) return;
        e.preventDefault();
        if (this.may("close-second")) void this.leave(its, "Close it", close);
      });
      child.on("closed", () => {
        this.caseWindows.delete(child);
        its.question?.close();
        its.cover?.webContents.close();
        if (this.going?.page === its) this.stop();
      });
      this.mend(its.wc, "second case", () => its.wc.reload(), () => {
        close();
        this.command("case-tell", ["The second Cases window stopped working, so it was closed. Open it again.", "OK", 60000]);
      }, its);
      this.whenStuck(its, () => void this.leave(its, "Close it", close));
      this.applyCaseRules(its, child);
      // Allowed while Cases was shown. If it isn't any more, it waits with the others (showCases).
      if (this.casesShown) child.show();
      else its.wc.setAudioMuted(true);
    });
  }

  private followFromCases(url: string, redirected = false): void {
    const r = routeFromCases(url);
    switch (r.to) {
      case "dial":
        this.command("dial", r.req);
        return;
      case "panel":
        this.command("open-phone");
        return;
      case "cannot-dial":
        this.command("open-phone", true);
        this.tell("That number can't be called from a link. Type it in Phone.");
        return;
      case "browser":
        openOutside(r.url);
        return;
      case "cases":
        if (redirected) openOutside(url);
        return;
      default:
        log.info("[one] refused a link from a case page");
    }
  }

  private sawCaseUrl(url: string): void {
    if (isCasesUrl(url)) {
      this.casesUrl = url;
    } else if (url.startsWith("file:")) {
      this.page = NO_PAGE;
    }
    this.forgetMessages();
    this.push();
  }

  /** The address of what is on the screen in Cases, asked of the page itself. While another one loads, and after
      stop(), that is still the page that is there. After a load that failed it is the address that failed. "" =
      nothing came yet; null = it crashed, there is no frame to ask. (All measured, Electron 33 on Windows.) */
  private casesFrame(): string | null {
    try {
      return this.cases?.webContents.mainFrame.url ?? null;
    } catch {
      return null;
    }
  }

  /** "Cases didn't load" is what is on the screen. Nothing remembers that. */
  private messageUp(): boolean {
    return !!this.casesFrame()?.startsWith("file:");
  }

  /** The message asks, every second, whether a try is on its way, and says so. `start`: somebody pressed Try again,
      or its time is up. A try that is on its way is left alone: it has an end of its own (loadTimer). */
  casesTry(from: WebContents, start: boolean): boolean {
    if (from !== this.cases?.webContents || !this.messageUp()) return false;
    if (start && !this.loadTimer && this.may("retry")) this.loadCases(this.casesUrl);
    return !!this.loadTimer;
  }

  /** Back and Forward go from case page to case page: "Cases didn't load" was never one of them. The address that
      failed is in the list too, and again for every try: once is enough. */
  private forgetMessages(): void {
    const h = this.cases?.webContents.navigationHistory;
    if (!h) return;
    for (let i = h.length() - 1; i >= 0; i--) {
      if (i === h.getActiveIndex() || !h.getEntryAtIndex(i)?.url.startsWith("file:")) continue;
      h.removeEntryAtIndex(i);
      if (i > 0 && h.getEntryAtIndex(i - 1)?.url === h.getEntryAtIndex(i)?.url) h.removeEntryAtIndex(i - 1);
    }
  }

  private loadCases(url: string): void {
    const wc = this.cases?.webContents;
    if (!wc) return;
    this.page = opened(this.page);
    this.casesPage!.mayGo = true;
    this.stopLoadTimer();
    this.loadTimer = setTimeout(() => {
      this.loadTimer = null;
      void this.tooSlow(wc, url);
    }, LOAD_TIMEOUT_MS);
    wc.loadURL(url).catch(() => undefined); // did-fail-load handles it
  }

  /** A page that is on the screen stays, whatever is still loading. */
  private async tooSlow(wc: WebContents, url: string): Promise<void> {
    const asked = this.page;
    const empty = asked.up && !asked.opening && (await isEmptyPage(wc));
    if (this.win.isDestroyed() || wc !== this.cases?.webContents || this.page !== asked) return;
    const what = whenSlow(asked, empty);
    if (what === "message") {
      if (asked.opening) this.casesUrl = url; // the case somebody asked for is the one to try again
      this.page = NO_PAGE;
      this.showCasesMessage("slow");
    }
    if (what === "stop") {
      this.stayOnPage();
      this.command("case-tell", ["That page is taking too long, so this one stays open. Try it again."]);
    }
  }

  /** A load is over and nothing came of it (stopped, or it was a file to save) while the app had just started or the
      page had crashed: there is no page to stay on. Say it, and try again. `stopped`: nothing else is on its way. */
  private neverWhite(stopped = false): void {
    const wc = this.cases?.webContents;
    if (!wc || this.page.up || this.page.opening || wc.isLoadingMainFrame()) return;
    const there = this.casesFrame();
    if (there === "" || (stopped && !this.messageUp())) this.showCasesMessage("slow");
  }

  private stayOnPage(): void {
    this.stopLoadTimer();
    this.page = settled(this.page);
    this.cases?.webContents.stop();
    this.neverWhite(true);
  }

  private stopLoadTimer(): void {
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
  }

  private showCasesMessage(why: "offline" | "slow" | "stopped"): void {
    if (!this.cases || this.page.up) return;
    this.stopLoadTimer();
    this.casesPage!.mayGo = true;
    this.cases.webContents.loadFile(CASES_MESSAGE, { search: why }).catch(() => log.error("[one] cases message did not load"));
    this.push();
  }

  /** Back and Forward from the keyboard, the menu or the mouse. The phone has
      neither, as in today's app: its page would load again in the middle of a call. */
  private travel(by: 1 | -1): void {
    const p = this.shortcutPage();
    if (p && p.is !== "phone") this.step(p.page, by);
  }

  private step(p: Page, by: 1 | -1): void {
    if (p === this.casesPage && this.messageUp()) return; // as the bar shows it
    const h = p.wc.navigationHistory;
    if (!(by < 0 ? h.canGoBack() : h.canGoForward())) return;
    const go = (): void => (by < 0 ? h.goBack() : h.goForward());
    p.trip = { go, at: Date.now() };
    go();
  }

  /** Mouse back/forward buttons (Windows) move the case, like a browser. */
  private mouseButtons(w: BrowserWindow): void {
    w.on("app-command", (_e, cmd) => {
      if (cmd === "browser-backward") this.command("back");
      if (cmd === "browser-forward") this.command("forward");
    });
  }

  /** Reload from the keyboard or the menu. */
  private reloadActive(fresh: boolean): void {
    const p = this.shortcutPage();
    if (p?.is === "cases") this.reloadCases();
    if (p?.is === "phone") this.reloadPhone(fresh);
    if (p?.is === "second") void this.leave(p.page, "Reload", () => (fresh ? p.page.wc.reloadIgnoringCache() : p.page.wc.reload()));
  }

  /** In a call it is today's own: the phone page itself asks first, and nothing covers it. */
  private reloadPhone(fresh: boolean): void {
    const wc = this.phone.webContents;
    const go = (): void => (fresh ? wc.reloadIgnoringCache() : wc.reload());
    if (this.deps.isCallActive()) go();
    else void this.leave(this.phonePage, "Reload", go);
  }

  /** THE way a person who asks for the phone gets to see it, from anywhere: the window is
      restored, shown and brought to the front, as in today's app, with the panel open.
      Nothing else opens the panel for a person. What nobody asked for (a ring, a load, a
      sign-in that ended) never comes here. The keyboard goes to the phone too: they pressed for it. */
  private showPhone(how: Panel = this.isWide() ? "wide" : "open", first?: Ask, forCall = false): void {
    this.deps.bringToFront();
    if (first) this.askPhone(first); // where to, BEFORE it hears that it is seen: what lies there now is not read
    const theirs = this.panelNow() !== "closed" && !this.openForNow && !this.openForCall && !this.upByItself; // they had it open in front of them
    this.setPanel(how, { focus: true, why: forCall && !theirs ? "for a call" : undefined });
  }

  private reloadCases(): void {
    if (this.casesPage?.stuck) return void this.endCasesProcess(true);
    if (this.casesPage) void this.leave(this.casesPage, "Reload", () => this.loadCases(this.casesUrl));
  }

  // ---- Closing, updating, switching off -------------------------------------

  /** Before Sign out. true = go ahead. Asks only about typing in Cases. null = the
      question left the bar with no answer: the phone page is still asking it. */
  async okToSignOut(): Promise<boolean | null> {
    if (!this.casePages().length) return true; // nothing to ask about, cover or hold
    const held: Held = new Map();
    return this.go({
      kind: "out",
      held,
      pages: () => this.casePages(),
      words: "Signing out...",
      ask: () => this.askInBar(() => this.endWords(false, held), "Sign out anyway", "Keep it open"),
    });
  }

  /** The phone page has heard the yes and signs out now. Does it still count? Only while the case pages
      are covered: once a cover is off ("Go back", or Quit and then "Keep it open"), somebody may have typed
      there, and nobody asked about that. */
  signOutStands(): boolean {
    return !this.casePages().length || (this.going?.kind === "out" && this.going.done === true);
  }

  /** The phone page has its answer, or is gone, or somebody else signed in: nobody
      waits for one from the bar, and a yes pressed there now is nobody's. */
  signOutOver(): void {
    if (this.going?.kind === "out") this.stop();
  }

  /** Before the app closes, restarts, updates or resets. true = end it now. Asked for
      again before that is settled, the question comes in a box of its own: the window
      may be black, and then nobody can press anything in it. */
  async okToEnd(yes: string, last?: () => Promise<void>): Promise<boolean> {
    if (this.boxOpen) return false;
    const inBox = this.going?.kind === "end" && !this.going.done;
    const held: Held = new Map();
    const ok = await this.go({
      kind: "end",
      held,
      pages: () => [this.phonePage, ...this.casePages()],
      words: "Closing...",
      ask: (typed, silent, callActive) => {
        if (!inBox) return this.askInBar(() => this.endWords(callActive, held), yes, "Keep it open");
        this.boxOpen = true;
        return this.deps.askInBox(leaveQuestion({ callActive, typed, silent })!, yes, "Keep it open").finally(() => (this.boxOpen = false));
      },
      last,
    });
    return ok === true;
  }

  /** A call rings or is answered: the phone is free at once, and the app stays. */
  callCameIn(): void {
    this.askedIn = null; // what rings is in the main window: no other one comes to lie over it
    if (this.going?.page === this.phonePage) this.stop();
    if (this.phonePage.why.has("load")) this.phone.webContents.stop(); // the page that rings is the one that stays
    this.phonePage.mayGo = false;
    this.uncover(this.phonePage, "load");
    if (this.going?.kind !== "end") return;
    log.info("[one] a call came in: the app stays open");
    this.stop();
    this.tell("A call started, so the app stayed open. Try again after the call.", "OK", undefined, 60000);
  }

  // ---- The bar --------------------------------------------------------------

  /** A question in the bar. Nothing is covered or locked while it waits. null = it
      was taken away unanswered (another question, or the cases went). */
  askInBar(text: Notice["text"], yes: string, no: string): Promise<boolean | null> {
    this.ask?.done(null);
    this.askedIn = BrowserWindow.getFocusedWindow();
    this.deps.showWindow();
    return new Promise((resolve) => {
      this.ask = { n: ++this.notices, text, yes, no, tone: "ask", done: resolve };
      this.push();
    });
  }

  private answer(yes: boolean | null): void {
    const a = this.ask;
    this.ask = null;
    this.push();
    a?.done(yes);
    if (a) this.giveBack(yes ? null : this.askedIn);
  }

  tell(text: string, yes?: string, onYes?: () => void, forMs = 9000): void {
    if (this.infoTimer) clearTimeout(this.infoTimer);
    this.info = { n: ++this.notices, text, yes, tone: "info", done: (y) => void (y && onYes?.()) };
    this.infoTimer = setTimeout(() => {
      this.info = null;
      this.push();
    }, forMs);
    this.push();
  }

  offerUpdate(): void {
    this.updateReady ??= {
      n: ++this.notices,
      text: "An update is ready. It takes a few seconds.",
      yes: "Restart now",
      no: "Later", // it still installs on the next quit, and stays in the tray menu
      tone: "info",
      done: (yes) => void (yes && this.deps.installUpdate()),
    };
    this.push();
  }

  downloaded(file: string | null, turn: number): void {
    if (turn !== this.turn || this.win.isDestroyed()) return; // it began while Cases was shown
    if (!file) return this.tell("That file didn't finish saving. Try it again.");
    this.tell(`Saved ${path.basename(file)} to Downloads.`, "Show it", () => shell.showItemInFolder(file));
    if (this.win.isFocused() || !Notification.isSupported()) return;
    const n = new Notification({ title: "Saved to Downloads", body: path.basename(file), silent: true });
    n.on("click", () => { if (turn === this.turn) shell.showItemInFolder(file); });
    this.savedNotes.push(n);
    n.show();
  }

  /** `n`: for the buttons of a notice, which one they were drawn for. */
  press(id: string, n?: unknown): void {
    if (id === "text-drawn") return this.noteDrawn(n); // nobody's press: the card of a text is on the screen
    if (id === "text-hold" || id === "text-go") return this.holdNote(n, id === "text-hold"); // the mouse came or went
    if (id === "blank") return this.focusLast(); // a click beside the buttons, or Escape: the keyboard goes back
    const [name, about] = id.startsWith("call-") && id !== "calls-to-file" ? ["call-button", [id.slice(5), n]] : [({ back: "bar-back", forward: "bar-forward", reload: "bar-reload" } as Record<string, string>)[id] ?? id, n];
    if (!BAR_BUTTONS.has(name)) return;
    if (name !== "no") this.askedIn = null;
    this.command(name as Command, about);
    if (id !== "wide") this.focusLast();
  }

  private callsToFile(): void {
    if (this.panel === "wide") this.setPanel(this.before);
    this.filing = true;
    this.cases?.webContents.send("cases:calls-to-file");
    this.lastFocused = "cases";
  }

  /** Cases has heard "Calls to file", maybe long after the press: is it still wanted? */
  mayFile(): boolean {
    const wanted = this.filing && this.may("calls-to-file");
    this.filing = false;
    return wanted;
  }

  private zoom(step: number | null): void {
    const wc = this.shortcutPage()?.page.wc;
    if (wc) wc.zoomLevel = step === null ? 0 : Math.max(-3, Math.min(4, wc.zoomLevel + step));
  }

  /** The one on the bar now. */
  private notice(): Notice | null {
    return this.ask ?? this.info ?? this.updateReady;
  }

  private pressNotice(yes: boolean, n: unknown): void {
    if (n !== this.notice()?.n) return; // it was pressed on another one
    if (this.ask) return this.answer(yes);
    const was = this.notice();
    if (this.info) this.info = null;
    else this.updateReady = null;
    this.push();
    was?.done(yes);
  }

  isCasePage(wc: WebContents): boolean {
    return wc === this.cases?.webContents || [...this.caseWindows.keys()].some((w) => !w.isDestroyed() && w.webContents === wc);
  }

  /** "Show or Hide Phone" in the app's menu opens the panel, and pressed again closes it. Pressed in any other
      window, it brings the phone. */
  private phoneItem(): void {
    const w = BrowserWindow.getFocusedWindow();
    if (w && w !== this.win) return this.command("open-phone");
    this.press("phone");
  }

  /** A case page's own alert or question. The app draws it, just as Electron would, and answers the page:
      so the app can also take it away. (Electron can only do that by ending the page, and it then never
      answers: no page in that process takes a click or a key again.) OK counts only while Cases is shown;
      whatever else ends the question is Cancel. */
  pageAsks(from: WebContents, asks: boolean, text: string, answer: (yes: boolean) => void): void {
    const p = this.allPages().find((x) => x.wc === from);
    if (!p || p.question || !this.may("case-box")) return answer(false);
    const win = this.windowOf(p), off = new AbortController(), had = BrowserWindow.getFocusedWindow();
    const end = (yes: boolean): void => {
      if (p.question !== mine) return; // answered already
      p.question = null;
      answer(yes);
    };
    const mine = {
      over: !win.isEnabled(),
      close: () => {
        end(false);
        off.abort();
      },
    };
    p.question = mine;
    dialog
      .showMessageBox(win, { message: text, signal: off.signal, ...(asks ? { buttons: ["OK", "Cancel"], defaultId: 0, cancelId: 1 } : { buttons: ["OK"], defaultId: -1, cancelId: 0 }) })
      .then((r) => end(r.response === 0 && this.may("case-box")), () => end(false))
      .then(() => this.giveBack(had, win)); // it came by itself while they typed in another window
  }

  /** A case page is about to open its print window: may it? It says when that is over. */
  mayBox(from: WebContents): boolean {
    const p = this.allPages().find((x) => x.wc === from);
    if (!p || !this.may("case-box")) return false;
    return (p.box = true);
  }

  boxOver(from: WebContents): void {
    const p = this.allPages().find((x) => x.wc === from);
    if (p) p.box = false;
  }

  /** A case page gets the microphone now. */
  micGiven(to: WebContents | null, itself: boolean): void {
    const p = this.allPages().find((x) => x.wc === to);
    if (p) p.mic = itself && p.mic !== "frame" ? "page" : "frame";
  }

  micOver(from: WebContents): void {
    const p = this.allPages().find((x) => x.wc === from);
    if (p?.mic === "page") p.mic = "";
  }

  callLink(url: string): void {
    if (/^(eskewphone|tel):/i.test(url)) this.command("case-link", url);
  }

  goingTo(from: WebContents, url: string): void {
    const p = this.casePages().find((x) => x.wc === from);
    const go = (): void => (p === this.casesPage ? this.loadCases(url) : void from.loadURL(url).catch(() => undefined));
    if (p && isCasesUrl(url)) p.trip = { go, at: Date.now() };
  }

  noPhoneItem(): void {
    this.command("case-tell", [this.messageUp() ? "Cases isn't loading. Press Calls to file again when it's back." : "Sign in to Cases first, then press Calls to file."]);
  }

  /** Draws what is so. And THE place where the panel gets the height of a call's card, or its own again: whatever set or cleared
      that height (the page's word, its crash, a reload, signed out, the call over, a card that never came) ends here. Left at the
      old height, the phone page lies over the panel's own Close. (Minimized, "restore" places it.) */
  private push(): void {
    if (this.win.isDestroyed()) return;
    if (this.cardNow() !== this.placedCard && !this.win.isMinimized()) return this.place(); // and that draws
    if (this.win.webContents.isCrashed()) return; // it asks when it is back
    const h = this.casesShown && !this.messageUp() ? this.cases?.webContents.navigationHistory : null;
    const panel = this.panelNow();
    const n = this.notice();
    if (n) {
      const text = typeof n.text === "string" ? n.text : n.text();
      if (n.said !== undefined && n.said !== text) n.n = ++this.notices;
      n.said = text;
    }
    if (process.platform === "win32") {
      const color = n ? (n.tone === "ask" ? "#771605" : "#241f1b") : PAPER;
      if (color !== this.buttonsColor) {
        this.buttonsColor = color;
        this.win.setTitleBarOverlay({ ...WINDOW_BUTTONS, color, symbolColor: color === PAPER ? "#241f1b" : "#ffffff" });
      }
    }
    this.draw(this.frame, { title: this.bar?.title ?? "Phone", filing: !this.bar || this.bar.at === "calls", card: this.cardNow() !== null });
    this.showNote();
    this.win.webContents.send("shell:state", {
      mac: process.platform === "darwin" && !this.win.isFullScreen(),
      panel,
      cases: this.casesShown,
      line: this.hasLine(),
      bar: this.bar,
      card: this.cardNow() !== null,
      phone: this.phoneStatus(),
      loading: this.casesShown && !!this.cases?.webContents.isLoading(),
      canBack: !!h?.canGoBack(),
      canForward: !!h?.canGoForward(),
      notice: n ? { n: n.n, text: n.said, yes: n.yes, no: n.no, tone: n.tone } : null,
    });
  }

  /** The bar has loaded, for the first time or again: it draws what is true now. A
      question still open is asked again, with a new number. */
  ready(which: WebContents = this.win.webContents): void {
    if (which !== this.win.webContents) return this.push();
    for (const n of [this.ask, this.info, this.updateReady]) if (n) n.n = ++this.notices;
    this.push();
    this.focusLast();
  }

  /** Take everything down with the window. */
  dispose(): void {
    for (const t of [this.loadTimer, this.signinTimer, this.infoTimer, this.aloneTimer, this.noteTimer, this.drawTimer, this.cardTimer]) if (t) clearTimeout(t);
    if (this.callTimer) clearInterval(this.callTimer);
    this.lifted?.destroy();
    this.dropCases();
    this.bare(this.phonePage);
    this.note = null;
    for (const w of this.undrawn.splice(0)) w.tell(false);
    for (const v of [this.phone, this.frame, this.noteView]) if (v && !v.webContents.isDestroyed()) v.webContents.close();
  }

  /** Everything is covered: nothing new is put on a page. */
  get covered(): boolean {
    return this.locked;
  }

  get isLifted(): boolean {
    return !!this.lifted;
  }

  /** Ringing or on the line. */
  get phoneBusy(): boolean {
    return this.deps.phoneCall() !== null;
  }
}

function openOutside(url: string): void {
  if (/^(https?|mailto):/i.test(url) && !isPhoneScreen(url)) shell.openExternal(url).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// The case site's own login storage, permissions and downloads
// ---------------------------------------------------------------------------

let current: OneShell | null = null;
let configured = false;

function configureCasesSession(ses: Session, shellNow: OneShell): void {
  current = shellNow;
  if (configured) return;
  configured = true;
  ses.setPreloads([TYPING_PRELOAD]);

  // The microphone is for voice notes only, and never while a call is ringing
  // or live. Electron grants everything when no handler is set, so this is what
  // keeps the rest off.
  const allowed = (permission: string, media: readonly string[] | undefined): boolean => {
    if (!current?.may("case-permission")) return false;
    if (permission === "media") return !!media && media.length > 0 && media.every((m) => m === "audio") && !current?.phoneBusy;
    // No notifications: the case site has none, and one would stay in Windows' list, client's name and
    // all, for whoever signs in next.
    return ["clipboard-sanitized-write", "fullscreen"].includes(permission);
  };
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const media = "mediaTypes" in details ? details.mediaTypes : undefined;
    const yes = isCasesUrl(details.requestingUrl) && allowed(permission, media);
    if (!yes || permission !== "media") return callback(yes);
    void micFromTheComputer().then((given) => {
      // The Mac's own box may have been up for a while: a call that rang meanwhile keeps the microphone.
      const still = given && !wc.isDestroyed() && allowed(permission, media);
      if (still) current?.micGiven(wc, details.isMainFrame);
      callback(still);
    });
  });
  ses.setPermissionCheckHandler((_wc, permission, origin, details) =>
    isCasesUrl(origin) && allowed(permission, details.mediaType ? [details.mediaType] : undefined)
  );
  ses.setDevicePermissionHandler(() => false);
  // A video in a small window of its own would stay on the screen after Sign out: no case page, and no frame in it, may open one.
  ses.webRequest.onHeadersReceived({ urls: [`${CASES_ORIGIN}/*`], types: ["mainFrame"] }, ({ responseHeaders: all = {} }, cb) => {
    const name = Object.keys(all).find((k) => k.toLowerCase() === "permissions-policy") ?? "Permissions-Policy";
    cb({ responseHeaders: { ...all, [name]: [...(all[name] ?? []), "picture-in-picture=()"] } });
  });

  // One ringer: the phone site can never load inside a case page.
  ses.webRequest.onBeforeRequest({ urls: [`${PHONE_ORIGIN}/*`] }, (d, cb) =>
    cb({ cancel: d.resourceType === "mainFrame" || d.resourceType === "subFrame" })
  );

  // Straight to Downloads, like Chrome: a "save as" box would lock the window,
  // and a call could be ringing behind it.
  ses.on("will-download", (e, item, wc) => {
    if (!current?.may("case-download")) return e.preventDefault();
    const dir = app.getPath("downloads");
    const file = path.join(dir, freeName(item.getFilename(), (n) => fs.existsSync(path.join(dir, n))));
    item.setSavePath(file);
    // A download opened in its own window leaves that window empty: close it.
    const owner = wc ? BrowserWindow.fromWebContents(wc) : null;
    if (owner && owner !== current?.win) void neverFilled(wc).then((nothing) => nothing && !owner.isDestroyed() && owner.close());
    const shellThen = current, turn = shellThen?.turn ?? 0;
    item.once("done", (_ev, state) => {
      if (state === "cancelled") return;
      log.info(`[one] download ${state}`);
      shellThen?.downloaded(state === "completed" ? file : null, turn);
    });
  });
}
