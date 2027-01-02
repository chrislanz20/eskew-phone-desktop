import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  Notification,
  powerMonitor,
  screen,
  session,
  shell,
} from "electron";
import * as path from "path";
import { createTray, updateTrayMenu, setTrayUnread } from "./tray";
import { initAutoUpdater, installDownloadedUpdate } from "./updater";
import {
  disableGpuAndRelaunch,
  isGpuDisabled,
  markCleanShutdown,
  reconcileStartup,
  relaunchWithCacheWipe,
} from "./recovery";
import { log } from "./logger";
import { handleIncomingCall } from "./incoming-call";
import { LEAVES_THE_KEYBOARD, NOTICE_PRELOAD, OneShell, PHONE_PRELOAD, TYPING_PRELOAD, WINDOW_BUTTONS } from "./one-shell";
import { micFromTheComputer } from "./mic";
import { CallWaiting, caseView, isPerson, NOBODY, ownerAtStart, ownerGone, ownerHears, ownerWiped, personLeft, phoneLook, type Owner } from "./case-rules";
import { clearCaseLogin, readOwner, sameOnDisk, saveOwner } from "./one-switch";
import { attachContextMenu, installApplicationMenu } from "./edit-menu";
import { showsNothing } from "./page-watch";
import { PhoneCall } from "./phone-call";
import {
  DIAL_SCHEME,
  dialLinkFromArgv,
  dialPageUrl,
  parseDialLink,
  parseOpenLink,
  type DialRequest,
} from "./dial-link";

// Render via software compositing on Windows (and on any machine a prior
// session pinned after repeated black screens). Office Windows PCs — older
// Intel iGPUs, RDP / virtualized sessions, stale drivers — routinely fail to
// composite Chromium's GPU output, leaving a pure-black window that survives
// restarts and cache wipes and that the reactive watchdog can't reliably even
// detect (capturePage is itself GPU-dependent). A phone dashboard gains nothing
// from the GPU, so trading it for a bulletproof paint is the right call. Must
// run before app.ready — this is the only point Electron honors it.
if (process.platform === "win32" || isGpuDisabled()) {
  app.disableHardwareAcceleration();
}

// Prevent the OS from throttling background renderers when the window is hidden.
// Twilio Voice WebSocket / Notification timers must keep running in the tray.
app.commandLine.appendSwitch(
  "disable-features",
  "CalculateNativeWinOcclusion,IntensiveWakeUpThrottling"
);
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");

// Allow the renderer to use the microphone without an extra OS prompt loop.
app.commandLine.appendSwitch("enable-features", "WebRTC");

const APP_URL = "https://eskewphone.info";

// URLs are only ever logged host+path — query strings can carry tokens or
// call/caller identifiers and must never land in a log file on disk.
function stripQuery(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${u.origin}${u.pathname}`;
  } catch {
    return "<unparseable-url>";
  }
}
const ERROR_PAGE = path.join(__dirname, "..", "assets", "connection-error.html");
const SINGLE_INSTANCE = app.requestSingleInstanceLock();

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;

// Cases and phone in one window (Dec 2026), for a person whose switch is on.
// Which window this start opens is settled once, before it opens; the switch never
// rebuilds it, so the phone page is never lost to it. null = today's app, and every
// line below behaves as it always has: the window's own page IS the phone site.
// Otherwise the phone site is a view inside the window, and phonePage() is how the
// rest of this file finds it.
let one: OneShell | null = null;
let closeApproved = false;
let oneWindow = false;
let owner: Owner = NOBODY; // whose cases this computer may show (case-rules.ts)

function phonePage(win: BrowserWindow): Electron.WebContents {
  return one && one.win === win ? one.phone.webContents : win.webContents;
}
// Set when the renderer crashes or did-fail-load fires, so we know the next
// successful did-finish-load is a recovery and don't treat a benign in-app
// navigation as one.
let isShowingErrorPage = false;

// ---------------------------------------------------------------------------
// Call-active signal (renderer -> main)
//
// The recovery ladder below was built call-unaware: a wake reload, a
// black-screen reload or an unresponsive-triggered recover() tears down the
// renderer — and with it any live Twilio call. The web app now tells us when
// a call is ringing/connected (eskew:call-active true, re-sent every ~30s as
// a heartbeat) and when it's over (false), so the SOFT triggers can defer
// instead of killing a call a staffer is on.
//
// The TTL is the safety net for every way the "false" can get lost: renderer
// reloads mid-call, an unresponsive renderer stops heartbeating, an old web
// deploy that never sends the signal at all. If the flag hasn't been
// refreshed within the TTL we treat the call as over and recover normally —
// so the worst case is a bounded delay, never a permanently wedged watchdog.
// A shell running against a web build without the signal never sets the flag
// and behaves exactly as before.
// ---------------------------------------------------------------------------
const CALL_ACTIVE_TTL_MS = 90000; // 3 missed heartbeats == call presumed dead
const phoneCall = new PhoneCall(CALL_ACTIVE_TTL_MS);
// Set whenever a recovery action was suppressed/deferred because of a live
// call — the call-ended transition uses it to re-run the health check so a
// genuinely broken window still gets fixed right after the call.
let suppressedDuringCall = false;

function isCallActive(): boolean {
  return phoneCall.active;
}

function loadConnectionError(
  win: BrowserWindow,
  reason: { code?: number; desc?: string; url?: string } = {}
): void {
  const params = new URLSearchParams();
  if (reason.code !== undefined) params.set("code", String(reason.code));
  if (reason.desc) params.set("desc", reason.desc);
  if (reason.url) params.set("url", reason.url);
  const qs = params.toString();
  const fileUrl = `file://${ERROR_PAGE}${qs ? `?${qs}` : ""}`;
  isShowingErrorPage = true;
  phonePage(win).loadURL(fileUrl).catch(() => {
    // If we can't even load the local error file, the install is broken;
    // there's nothing useful left to do from this process.
    log.error("[main] failed to load connection-error.html");
  });
}

// If a load hangs — neither did-finish-load nor did-fail-load ever fires
// (e.g. a stalled backend response) — the black-screen watchdog never arms,
// since it only schedules from did-finish-load. This is a hard backstop: if
// the app URL hasn't finished loading within this window, treat it the same
// as a confirmed black screen and run the same graduated recovery.
const LOAD_HANG_TIMEOUT_MS = 20000;
let loadHangTimer: NodeJS.Timeout | null = null;

function clearLoadHangTimer(): void {
  if (loadHangTimer) {
    clearTimeout(loadHangTimer);
    loadHangTimer = null;
  }
}

function armLoadHangTimer(win: BrowserWindow): void {
  clearLoadHangTimer();
  loadHangTimer = setTimeout(() => {
    loadHangTimer = null;
    if (isShowingErrorPage || win.isDestroyed()) return;
    log.warn("[main] load hang: neither did-finish-load nor did-fail-load fired in time");
    recover(win, "Load timed out");
  }, LOAD_HANG_TIMEOUT_MS);
}

// `url` is APP_URL or a page built FROM it (dialPageUrl) — never an address
// taken from outside the app.
function loadAppUrl(win: BrowserWindow, url: string = APP_URL): void {
  isShowingErrorPage = false;
  armLoadHangTimer(win);
  phonePage(win).loadURL(url).catch(() => {
    // The did-fail-load handler is the canonical recovery path. swallow here.
  });
}

// ---------------------------------------------------------------------------
// Black-screen watchdog + escalating recovery
//
// A GPU-compositing failure or a corrupted service-worker/shader cache loads
// "successfully" but paints pure black — so did-fail-load, render-process-gone
// and unresponsive never fire and the window just sits there blank. We detect
// it by capturing the rendered surface and checking whether ~every sampled
// pixel is the dark background color, then run a graduated recovery.
// ---------------------------------------------------------------------------

// How long after a load to judge the paint — long enough for login + hydration.
const HEALTH_CHECK_DELAY_MS = 9000;
// A black first capture is re-checked after this to avoid a transient frame.
const BLACK_CONFIRM_DELAY_MS = 2500;

let recoveryAttempt = 0;
let healthCheckTimer: NodeJS.Timeout | null = null;
let recovering = false;

// True if essentially every sampled pixel matches the dark background (#0b1220)
// or pure black. A real login/dashboard render has a logo, text, form fields
// and a brand-colored header, so it clears the threshold easily.
async function looksBlack(win: BrowserWindow): Promise<boolean> {
  try {
    // A picture that could not be made counts as black, like an empty one: Electron 33 gave an
    // empty one for it, 45 an error. No surface to copy was an error in both, and is none.
    const img = await phonePage(win).capturePage().catch((e: Error) => {
      if (/surface not available/.test(e.message)) throw e;
      return null;
    });
    if (!img) return true;
    const { width, height } = img.getSize();
    if (width === 0 || height === 0) return true;
    const bmp = img.toBitmap(); // BGRA, length = width*height*4
    const cols = 16;
    const rows = 16;
    let total = 0;
    let dark = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = Math.min(width - 1, Math.floor((c + 0.5) * (width / cols)));
        const y = Math.min(height - 1, Math.floor((r + 0.5) * (height / rows)));
        const idx = (y * width + x) * 4;
        const b = bmp[idx];
        const g = bmp[idx + 1];
        const red = bmp[idx + 2];
        total++;
        // near #0b1220 (rgb 11,18,32) or near pure black
        if (red <= 24 && g <= 28 && b <= 40) dark++;
      }
    }
    return total > 0 && dark / total >= 0.99;
  } catch {
    // capturePage can fail mid-navigation; never let that trigger a recovery.
    return false;
  }
}

function clearHealthCheck(): void {
  if (healthCheckTimer) {
    clearTimeout(healthCheckTimer);
    healthCheckTimer = null;
  }
}

// While a call is live a confirmed-black screen is only deferred, not acted
// on — re-check on this cadence so recovery starts promptly once the call
// ends (or the TTL expires).
const HEALTH_RECHECK_DURING_CALL_MS = 30000;

// (Re)arm the post-load health check. Called from did-finish-load, so it covers
// the cold start and every reload/recovery — and re-armed with a shorter delay
// when a black screen is confirmed but deferred behind a live call.
// One window: the same check at the same moments, panel open or closed; only the way
// of looking differs (phoneLook). `read`: this load's page was read and is fine.
function scheduleHealthCheck(win: BrowserWindow, delayMs = HEALTH_CHECK_DELAY_MS, read = false): void {
  clearHealthCheck();
  healthCheckTimer = setTimeout(async () => {
    healthCheckTimer = null;
    if (recovering || isShowingErrorPage || win.isDestroyed()) return;
    // Only judge the real app — never the local error page.
    if (!phonePage(win).getURL().startsWith(APP_URL)) return;
    const how = (): "picture" | "page" | "later" =>
      one ? phoneLook({ onScreen: one.isPhoneOnScreen() && win.isVisible() && !win.isMinimized(), read }) : "picture";
    if (how() === "later") return scheduleHealthCheck(win, BLACK_CONFIRM_DELAY_MS, true);
    let last = "picture";
    const looksDead = (): Promise<boolean> => {
      last = how() === "picture" ? "picture" : "page";
      return last === "picture" ? looksBlack(win) : showsNothing(phonePage(win));
    };
    const healthy = (): void => {
      recoveryAttempt = 0; // confirmed healthy — reset the ladder
      if (last === "page" && !healthCheckTimer) scheduleHealthCheck(win, BLACK_CONFIRM_DELAY_MS, true);
    };

    if (!(await looksDead())) {
      log.info("[main] health check: render OK");
      healthy();
      return;
    }
    // Re-confirm to rule out a transient black frame mid-render.
    await new Promise((res) => setTimeout(res, BLACK_CONFIRM_DELAY_MS));
    if (recovering || isShowingErrorPage || win.isDestroyed()) return;
    if (one && healthCheckTimer) return; // the page loaded again meanwhile: that load has its own check
    if (await looksDead()) {
      // Empty because another page is on its way in: look at that one.
      if (last === "page" && phonePage(win).isLoadingMainFrame()) return scheduleHealthCheck(win, BLACK_CONFIRM_DELAY_MS);
      // The screen looks dead — but the audio path may well be alive, and a
      // reload is guaranteed to kill any call in progress. capturePage is a
      // heuristic (and GPU-dependent itself), so while a call is live we only
      // defer and keep re-checking; the call-ended transition and the TTL
      // both bound how long recovery can be held off.
      if (isCallActive()) {
        log.warn(
          "[main] health check: black/blank render confirmed but a call is active — deferring recovery"
        );
        suppressedDuringCall = true;
        scheduleHealthCheck(win, HEALTH_RECHECK_DURING_CALL_MS);
        return;
      }
      log.warn("[main] health check: black/blank render confirmed");
      recover(win, "Black screen detected");
    } else {
      log.info("[main] health check: render OK (recovered from transient)");
      healthy();
    }
  }, delayMs);
}

// Graduated recovery: cheapest fix first, hardest last. The attempt counter
// resets to 0 on any confirmed-healthy paint.
function recover(win: BrowserWindow, reason: string): void {
  if (recovering || win.isDestroyed()) return;
  recovering = true;
  clearHealthCheck();
  const attempt = recoveryAttempt++;
  log.warn(`[main] recover attempt ${attempt}: ${reason} (callActive=${isCallActive()})`);

  if (attempt === 0) {
    // Transient: force a fresh fetch + re-render. Re-arm the hang backstop in
    // case this reload itself never finishes (isShowingErrorPage is already
    // false here, since we only reach recover() while the real app is loaded).
    armLoadHangTimer(win);
    openPhone(win, () => phonePage(win).reloadIgnoringCache());
    recovering = false;
    return;
  }
  if (attempt === 1) {
    // A blank PWA shell: drop the service worker + cache storage, then reload.
    // Login (cookies/localStorage) is intentionally preserved.
    const ses = phonePage(win).session;
    ses
      .clearStorageData({ storages: ["serviceworkers", "cachestorage", "shadercache"] })
      .catch(() => undefined)
      .then(() => ses.clearCache().catch(() => undefined))
      .then(() => {
        if (!win.isDestroyed()) openPhone(win, () => loadAppUrl(win));
        recovering = false;
      });
    return;
  }
  if (attempt === 2) {
    // Corrupted GPU/shader cache on disk: relaunch and wipe it on the way up.
    relaunchWithCacheWipe();
    return; // process is restarting
  }
  if (attempt === 3 && !isGpuDisabled()) {
    // Cache wipes didn't fix it — the GPU itself can't composite. Pin to
    // software rendering and relaunch; the black screen can't survive that.
    disableGpuAndRelaunch();
    return; // process is restarting
  }
  // Out of automatic options — hand the user the manual recovery page.
  openPhone(win, () => loadConnectionError(win, { desc: reason }));
  recovering = false;
}

/** With Cases in the window, somebody may be typing there: a phone page that is mended leaves the keyboard alone. */
function openPhone(win: BrowserWindow, open: () => void): void {
  if (one) one.openLeavingKeys(phonePage(win), open);
  else open();
}

// ---------------------------------------------------------------------------
// eskewphone://dial links (Call buttons in the Eskew OS case app, Nov 2026)
//
// The OS hands the link to us: macOS via "open-url" (also on a cold launch,
// BEFORE the app is ready — so it is queued), Windows on the command line
// (first launch: process.argv; app already running: the second instance's
// argv arrives in "second-instance"). A valid link brings the window to the
// front on <APP_URL>/calls?dial=…&name=…, where the web app shows its usual
// "Call …?" confirm. Nothing is ever dialled without that confirm. Anything
// that is not a valid dial or open link is ignored (see dial-link.ts).
// ---------------------------------------------------------------------------
//
// eskewphone://open (the case app's sidebar "Phone" item, v1.0.20) carries no
// number: it only brings the window to the front, from the tray or hidden,
// exactly like clicking the tray's Show. With Cases in the window it opens the
// phone panel too. Before ready (a cold launch) either kind is held in pendingLink.
let appReady = false;
let pendingLink: { req: DialRequest | null } | null = null;

function handleDialLink(raw: string, source: string): void {
  const req = parseDialLink(raw);
  // Never log the number or the name — only that a link came in.
  if (!req && !parseOpenLink(raw)) {
    log.warn(`[main] ignored an ${DIAL_SCHEME}: link that is not a valid dial or open link (${source})`);
    return;
  }
  log.info(`[main] ${req ? "dial" : "open"} link received (${source})`);
  if (!appReady) {
    // The window is created with it once the app is ready. A number is never lost to a link without one.
    pendingLink = { req: req ?? pendingLink?.req ?? null };
    return;
  }
  if (req) return openDial(req);
  askForPhone(bringToFront);
}

function openDial(req: DialRequest): void {
  if (oneWindow && (!mainWindow || mainWindow.isDestroyed())) mainWindow = createMainWindow();
  if (one && mainWindow && !mainWindow.isDestroyed()) {
    one.command("dial", req);
    return;
  }
  const url = dialPageUrl(APP_URL, req);
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow(url);
    return;
  }
  const win = mainWindow;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (process.platform === "darwin") app.focus({ steal: true });

  // Warm window already on a signed-in phone page: hand the number to the page
  // IN PLACE — the same eskew:dial event every Call button in the web app
  // fires, so it opens the same "Call …?" confirm (autoCall:true is the
  // confirm path; the web app never dials without the Call press). No reload,
  // so no Twilio re-registration and nothing to interrupt.
  if (isDashboardPageLoaded(win)) {
    // Delivered in place ONLY if the dashboard says its eskew:dial listener is
    // mounted (window.__eskewDialReady, eskew-phone-system app/(dashboard)/
    // layout.tsx). No flag — an older web deploy, a route change in flight —
    // and the script dispatches nothing and returns false: load the page.
    const js =
      "(function(){if(window.__eskewDialReady!==true)return false;" +
      "window.dispatchEvent(new CustomEvent('eskew:dial',{detail:{number:" +
      JSON.stringify(req.number) +
      (req.name ? ",name:" + JSON.stringify(req.name) : "") +
      ",autoCall:true}}));return true})()";
    phonePage(win)
      .executeJavaScript(js)
      .then((delivered: unknown) => {
        if (delivered === true) {
          log.info("[main] dial link offered in-page");
          return;
        }
        log.info("[main] page not ready for an in-page dial — loading the dial page");
        if (!win.isDestroyed()) loadAppUrl(win, url);
      })
      .catch(() => {
        log.warn("[main] in-page dial failed — loading the dial page instead");
        if (!win.isDestroyed()) loadAppUrl(win, url);
      });
    return;
  }
  // Cold, loading, error page, login, or any page outside the dashboard: load
  // /calls?dial=. Signed out, the web app parks the number through /login and
  // offers it after sign-in. During a live call the web app's beforeunload
  // guard fires and will-prevent-unload asks first (default = Stay).
  loadAppUrl(win, url);
}

// One window: the number waits for the phone page, however long the page needs to
// open, reconnect or sign in, and is offered in place. The page is never loaded
// for it. The rules (newest wins, ten minutes) are in case-rules.ts.
const waitingCall = new CallWaiting<DialRequest>(offerInPlace, () => {
  log.info("[main] a waiting Call was dropped");
  one?.tell("The phone wasn't ready, so that call didn't start. Press Call again.", "OK", undefined, 60000);
});
let callTimer: NodeJS.Timeout | null = null;
/** Another phone page is on its way in: a number given to this one would go with it. */
let phoneLeaving = false;

/** A phone link, with or without a number: Phone is opened now, once, and stays open while Cases
    comes up beside it or fails to. Nothing opens it later, so if they close it, it stays closed. */
function offerInPanel(req: DialRequest | null): void {
  one?.command("open-phone", !!req);
  if (!req) return;
  void waitingCall.press(req);
  if (callTimer) return;
  callTimer = setInterval(() => {
    void waitingCall.tick();
    if (waitingCall.waiting || !callTimer) return;
    clearInterval(callTimer);
    callTimer = null;
  }, 500);
}

/** true = the phone page has the number and is showing its own "Call ...?". */
async function offerInPlace(req: DialRequest, id: number): Promise<boolean> {
  const page = one && !one.win.isDestroyed() ? one.phone.webContents : null;
  if (!page || one?.covered || phoneLeaving || isShowingErrorPage || page.isDestroyed() || page.isCrashed()) return false;
  if (page.mainFrame.origin !== APP_URL) return false;
  // `id`: asked twice about the same press (a slow answer), the page shows it once.
  const detail = { number: req.number, ...(req.name ? { name: req.name } : {}), autoCall: true };
  const js =
    "(function(){if(window.__eskewDialReady!==true)return false;" +
    `if(window.__eskewDialId===${id})return true;window.__eskewDialId=${id};` +
    `window.dispatchEvent(new CustomEvent('eskew:dial',{detail:${JSON.stringify(detail)}}));return true})()`;
  const has = (await page.mainFrame.executeJavaScript(js)) === true;
  if (has) log.info("[main] dial link offered in-page");
  return has;
}

// The dashboard routes of the phone web app (eskew-phone-system app/(dashboard)):
// its layout is what listens for eskew:dial. /login, /auth, /install and the
// public pages do not, so they get the /calls?dial= load instead.
const DASHBOARD_SECTIONS = new Set([
  "analytics", "calls", "contacts", "dialer", "messages",
  "phones-today", "settings", "team", "voicemails", "workflows",
]);

function isDashboardPageLoaded(win: BrowserWindow): boolean {
  if (isShowingErrorPage || phonePage(win).isLoading()) return false;
  try {
    const u = new URL(phonePage(win).getURL());
    if (u.origin !== new URL(APP_URL).origin) return false;
    return DASHBOARD_SECTIONS.has(u.pathname.split("/")[1] ?? "");
  } catch {
    return false;
  }
}

// macOS: must be registered before "ready" to catch the link that launched us.
app.on("open-url", (event, url) => {
  event.preventDefault();
  handleDialLink(url, "open-url");
});

if (!SINGLE_INSTANCE) {
  app.quit();
} else {
  // Windows/Linux first launch from a link: the link is on our own command line.
  const launchLink = dialLinkFromArgv(process.argv.slice(1));
  if (launchLink) handleDialLink(launchLink, "launch argv");

  app.on("second-instance", (_event, argv) => {
    const link = dialLinkFromArgv(argv.slice(1));
    if (link) {
      handleDialLink(link, "second-instance");
      return;
    }
    askForPhone();
  });
}

function createMainWindow(initialUrl: string = APP_URL): BrowserWindow {
  const casesOn = oneWindow;
  // Two things side by side need the room: as wide as the screen gives, up to 1600. Windows makes a new
  // window fit its screen, but never below the smallest size set here: on a small screen, or everything drawn at 200
  // percent, a fixed 600 put the phone bar, and the End of a call on it, under the taskbar.
  const room = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: casesOn ? Math.max(1280, Math.min(1600, room.width)) : 1280,
    height: casesOn ? Math.max(800, Math.min(1000, room.height)) : 800,
    minWidth: casesOn ? Math.min(900, room.width) : 900,
    minHeight: casesOn ? Math.min(600, room.height) : 600,
    title: "Eskew Phone",
    backgroundColor: casesOn ? "#f6f6f6" : "#0b1220",
    show: false,
    autoHideMenuBar: true,
    // Embed the macOS traffic lights INSIDE the app's top bar so we get back
    // the ~28px strip that the default title bar otherwise takes. The web
    // app's purple header has plenty of padding for the lights to sit cleanly
    // in the top-left.
    titleBarStyle: casesOn && process.platform === "win32" ? "hidden" : "hiddenInset",
    // One header on Windows too: the minimize, maximize and close buttons sit in
    // our own bar (one-shell.ts keeps their colours in step with it).
    ...(casesOn && process.platform === "win32" ? { titleBarOverlay: WINDOW_BUTTONS } : {}),
    trafficLightPosition: casesOn ? { x: 16, y: 13 } : { x: 16, y: 18 },
    webPreferences: casesOn ? {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "shell-preload.js"),
      ...LEAVES_THE_KEYBOARD,
    } : {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Persist Twilio Voice + login session across launches.
      partition: "persist:eskewphone",
      backgroundThrottling: false,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  one = casesOn
    ? new OneShell(win, {
        isCallActive,
        phoneCall: () => phoneCall.now,
        stay: () => {
          isQuitting = closeApproved = false;
        },
        closing: () => closeApproved,
        dial: offerInPanel,
        retryPhone: () => loadAppUrl(win),
        showWindow,
        bringToFront,
        installUpdate: () => void applyUpdate(),
        askInBox,
      })
    : null;
  one?.showCases(caseView(owner));
  if (one) installApplicationMenu(app.getName(), (name, about) => one?.command(name, about));
  const page = phonePage(win);

  // Auto-grant mic / notifications / media for eskewphone.info — Twilio Voice
  // browser SDK needs these on every load and we don't want a prompt to break
  // a ringing call.
  const ses = page.session;
  ses.setPreloads(one ? [TYPING_PRELOAD, NOTICE_PRELOAD, PHONE_PRELOAD] : [NOTICE_PRELOAD]);
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const url = details?.requestingUrl ?? "";
    const allowedHosts = ["eskewphone.info"];
    const allowed = allowedHosts.some((h) => url.includes(h));
    const granted =
      allowed &&
      [
        "media",
        "audioCapture",
        "videoCapture",
        "notifications",
        "background-sync",
        "clipboard-read",
        "clipboard-sanitized-write",
        "display-capture",
      ].includes(permission);
    if (granted && permission === "media") void micFromTheComputer().then(callback);
    else callback(granted);
  });

  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    if (!requestingOrigin) return false;
    if (!requestingOrigin.includes("eskewphone.info")) return false;
    return [
      "media",
      "audioCapture",
      "videoCapture",
      "notifications",
      "background-sync",
      "clipboard-read",
      "clipboard-sanitized-write",
    ].includes(permission);
  });

  // Set a desktop user-agent suffix so the Next.js app can detect the
  // wrapper if it ever needs to (e.g. to hide the iOS-app banner).
  const ua = page.getUserAgent() + ` EskewPhoneDesktop/${app.getVersion()}`;
  page.setUserAgent(ua);

  loadAppUrl(win, initialUrl);

  if (!one) {
    win.once("ready-to-show", () => {
      win.show();
    });
  } else {
    // Windows skips that event now and then when other pages lie over the window's
    // own (16 of 40 starts, measured), and the app would run without a window. So
    // the bar having loaded is enough, or two seconds, whichever comes first.
    let opened = false;
    const open = (): void => {
      if (opened || win.isDestroyed()) return;
      opened = true;
      if (!win.isVisible()) win.show();
    };
    win.once("show", open); // a Call link got there first
    win.once("ready-to-show", open);
    win.webContents.once("did-finish-load", open);
    setTimeout(open, 2000);
  }

  // Inject a CSS rule that makes the app's top bar draggable. The web app
  // has a sticky brand-colored header at the top of every dashboard page —
  // without `-webkit-app-region: drag` macOS doesn't know that strip is meant
  // to act as a window titlebar, so the entire window is stuck where it
  // opened. Buttons and inputs inside that strip stay clickable via
  // `no-drag`. Injected on every page load (login + dashboard).
  const DRAG_CSS = `
    /* Top sticky brand header in the dashboard layout */
    .dashboard-shell > header,
    header.bg-brand,
    nav.bg-brand,
    [data-electron-drag] {
      -webkit-app-region: drag;
    }
    /* Keep every interactive element inside the drag region clickable */
    button, a, input, select, textarea,
    [role="button"], [role="link"], [role="menuitem"],
    [contenteditable="true"], .no-drag, [data-electron-no-drag] {
      -webkit-app-region: no-drag;
    }
    /* A 28px transparent strip across the very top is ALWAYS draggable so
       the user can grab the window from above the traffic lights even if
       the app's header layout changes. Sits behind everything else so it
       doesn't block clicks on real content. */
    body::before {
      content: "";
      position: fixed;
      top: 0; left: 0; right: 0;
      height: 28px;
      -webkit-app-region: drag;
      pointer-events: none;
      z-index: 9999;
    }
  `;
  phoneLeaving = false;
  page.on("did-start-navigation", (d) => {
    if (d.isMainFrame && !d.isSameDocument) phoneLeaving = true;
  });
  const stays = (): void => {
    phoneLeaving = false;
  };
  page.on("did-navigate", stays);
  if (one) page.on("did-navigate", () => {
    phoneCall.gone(); // the page that rang or talked is not there any more
    one?.callChanged();
  });
  page.on("did-stop-loading", stays);
  page.on("did-finish-load", () => {
    log.info(`[main] did-finish-load: ${stripQuery(page.getURL())}`);
    clearLoadHangTimer();
    if (!one) page.insertCSS(DRAG_CSS).catch(() => undefined);
    // Confirm the page actually painted real content (catches the black-screen
    // case that loads "successfully" but renders blank).
    scheduleHealthCheck(win);
  });
  page.on("did-navigate-in-page", () => {
    if (!one) page.insertCSS(DRAG_CSS).catch(() => undefined);
  });

  // Open external links in the default browser instead of new Electron windows.
  if (!one) page.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      const u = new URL(url);
      if (u.hostname !== "eskewphone.info") {
        shell.openExternal(url);
        return { action: "deny" };
      }
    }
    return { action: "allow" };
  });

  // Hide instead of quit when the user closes the window — keep WebSocket
  // alive in the tray so calls still ring.
  win.on("close", (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
      // The Dock icon STAYS (Chris, 1 Oct 2026: "keep the icon in the dock with
      // its number when you close the window, like Slack"). It used to be
      // hidden here, which took the red unread number away with it; clicking
      // the icon brings the window back (app "activate" below).
      updateTrayMenu(getMainWindow());
    }
  });

  win.on("show", () => {
    if (process.platform === "darwin") {
      app.dock?.show();
    }
    updateTrayMenu(getMainWindow());
  });

  win.on("hide", () => {
    updateTrayMenu(getMainWindow());
  });
  // One window: a minimized window is not visible either, so the tray menu offers Show, not Hide.
  if (one) {
    win.on("minimize", () => updateTrayMenu(getMainWindow()));
    win.on("restore", () => updateTrayMenu(getMainWindow()));
  }

  // Stop any incoming-call taskbar flash the moment the user looks at the app.
  win.on("focus", () => {
    win.flashFrame(false);
  });

  // Replace the black screen with a branded retry page on any non-aborted
  // load failure (network down, Vercel hiccup, eskewphone.info DNS issue).
  // The error page auto-retries every 8s and exposes a manual Retry button.
  page.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      // ERR_ABORTED (-3) fires on every normal in-app navigation. Don't swap.
      if (errorCode === -3) return;
      // Sub-frame failures (iframes etc.) shouldn't replace the whole window.
      if (!isMainFrame) return;
      clearLoadHangTimer();
      // If we're already showing the error page and it failed to load, bail —
      // otherwise we'd loop. The page is a local file, so this is rare.
      if (isShowingErrorPage) return;
      // Don't re-route to error.html for failures NOT on the app URL — e.g.,
      // mid-flight navigation to an unrelated host.
      try {
        const u = new URL(validatedURL);
        if (u.hostname !== "eskewphone.info") return;
      } catch { /* malformed URL -> still safe to recover via error page */ }

      log.error(
        `[main] did-fail-load ${errorCode} ${errorDescription} ${stripQuery(validatedURL)}`
      );
      loadConnectionError(win, {
        code: errorCode,
        desc: errorDescription,
        url: validatedURL,
      });
      try {
        const n = new Notification({
          title: "Eskew Phone — can't reach the server",
          body: "We're retrying automatically. Click the window to try now.",
        });
        if (one) n.on("click", () => askForPhone(showWindow, true));
        n.show();
      } catch {
        /* ignore — notifications may not be granted yet */
      }
    }
  );

  // Renderer process died (out-of-memory, segfault, GPU crash). Run the
  // graduated recovery (reload first) instead of jumping straight to the
  // error page. NEVER deferred for a live call: the renderer owns the Twilio
  // connection, so if it's gone the call is already gone — waiting would just
  // leave the staffer staring at a dead window.
  page.on("render-process-gone", (_event, details) => {
    log.error(
      `[main] render-process-gone: reason=${details.reason} callActive=${isCallActive()}`
    );
    // The flag was set by a renderer that no longer exists — clear it so a
    // stale "call active" can't suppress the recovery reload (or anything
    // else) for up to a TTL after the crash.
    phoneCall.gone();
    one?.callChanged();
    clearUnresponsiveDeferral();
    if (details.reason === "clean-exit") return;
    recover(win, `App crashed (${details.reason})`);
  });

  // Renderer stopped responding for >30s — usually a JS deadlock. Electron
  // fires `responsive` if it works itself out, so this trigger is SPECULATIVE:
  // a renderer that's merely busy may come back on its own. Recovering here
  // reloads the page — fatal to a live call — so while a call is active we
  // defer for a grace window instead of firing immediately. If the renderer
  // is still stuck after the deferral it can't be servicing the call anyway,
  // so we recover regardless (and note the renderer being hung also stops the
  // call-active heartbeats, so the TTL opens the gate on its own too).
  const UNRESPONSIVE_DEFER_MS = 60000;
  let unresponsiveDeferral: NodeJS.Timeout | null = null;
  function clearUnresponsiveDeferral(): void {
    if (unresponsiveDeferral) {
      clearTimeout(unresponsiveDeferral);
      unresponsiveDeferral = null;
    }
  }
  page.on("unresponsive", () => {
    if (isCallActive()) {
      log.warn(
        "[main] webContents went unresponsive during an active call — deferring recovery 60s"
      );
      suppressedDuringCall = true;
      clearUnresponsiveDeferral();
      unresponsiveDeferral = setTimeout(() => {
        unresponsiveDeferral = null;
        if (win.isDestroyed()) return;
        log.warn("[main] still unresponsive after deferral — recovering anyway");
        recover(win, "App stopped responding");
      }, UNRESPONSIVE_DEFER_MS);
      return;
    }
    log.warn("[main] webContents went unresponsive");
    recover(win, "App stopped responding");
  });

  // The renderer came back on its own — stand down any deferred recovery so a
  // transient stall (big transcript render, GC pause) doesn't get "fixed" with
  // a reload a minute after it resolved itself.
  page.on("responsive", () => {
    if (unresponsiveDeferral) {
      clearUnresponsiveDeferral();
      log.info("[main] webContents responsive again — cancelled deferred recovery");
    }
  });

  // The web app asks before it unloads while a call is ringing or live
  // (beforeunload). Electron's default is to cancel the unload SILENTLY, so a
  // Call link, the tray Reload or a quit would just do nothing. Ask the person
  // instead; the default button keeps them on the call.
  page.on("will-prevent-unload", (event) => {
    if (win.isDestroyed()) return;
    if (one?.phoneMayGo) return event.preventDefault(); // they were just asked in the bar
    const had = BrowserWindow.getFocusedWindow();
    // A sheet on a hidden or minimized window is never seen.
    one?.comingUp();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    // Neutral words: the web app also guards unsaved Workflows edits.
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      title: "Eskew Phone",
      message: "Leave this page?",
      detail: "A live call will hang up and unsaved changes will be lost.",
      buttons: ["Stay", "Leave"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (choice === 1) {
      log.info("[main] unload guarded by the page: user chose to leave");
      event.preventDefault(); // ignore beforeunload; the navigation goes ahead
      return;
    }
    log.info("[main] unload guarded by the page: user chose to stay");
    // A tray Quit / Restart Now set quitting mode before this close was
    // refused. Undo it, or the next click on the window's X really quits
    // instead of hiding to the tray, and the phone stops ringing.
    isQuitting = false;
    closeApproved = false;
    reopening = false;
    one?.stop();
    // The page stays put, so the load we may have started will never finish —
    // don't let the hang backstop read that as a stuck load and reload.
    clearLoadHangTimer();
    one?.giveBack(had);
  });

  // Right-click Cut/Copy/Paste. Electron ships no default context menu, so
  // without this a right-click in any text field does nothing at all — which
  // is how staff ended up unable to paste a password into the login form.
  if (!one) attachContextMenu(win); // the one-window app gives each site its own

  return win;
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

/** showWindow, and on macOS take focus from the browser the link came from
    (the same steal openDial does). */
function bringToFront(): void {
  showWindow();
  if (process.platform === "darwin") app.focus({ steal: true });
}

/** A person asks for the phone from outside the window. One window: OneShell.showPhone,
    the only way there. Else `today`: the phone is all there is in the window. `notice`: they pressed a notice, so what
    lies on the page is not read for that. */
function askForPhone(today: () => void = showWindow, notice = false): void {
  if (oneWindow && (!mainWindow || mainWindow.isDestroyed())) mainWindow = createMainWindow();
  if (one) one.command("open-phone", notice);
  else today();
}

/** `theirs`: they pressed the app's own icon, to come back to what they had open. */
export function showWindow(theirs = false): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
    return;
  }
  if (!theirs) one?.comingUp();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

export function hideWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
  }
}

export function quitApp(): void {
  isQuitting = true;
  app.quit();
}

// Apply a downloaded update NOW. Must enter quitting mode first — otherwise the
// window 'close' handler (which hides to the tray) would swallow the quit and
// the installer would never run. quitAndInstall then exits + installs + relaunch.
async function applyUpdate(): Promise<void> {
  if (one) {
    if (!(await one.okToEnd("Restart now"))) return one.offerUpdate();
    closeApproved = true;
  }
  log.info("[main] applying downloaded update");
  isQuitting = true;
  installDownloadedUpdate();
}

// Fired when an update finishes downloading: refresh the tray (surfaces the
// "Restart to update" item) and pop a clickable notification so staff can apply
// it in one click between calls — instead of waiting for a full quit a tray app
// rarely gets. (The update still also installs on the next real quit.)
export function onUpdateReady(version: string): void {
  log.info(`[main] update downloaded: v${version}`);
  // Surface the persistent "Restart to update" tray item first…
  updateTrayMenu(getMainWindow());
  // One window: the offer waits in the top bar, so no box takes the keyboard.
  if (one) {
    one.offerUpdate();
    return;
  }
  // …then pop an UNMISSABLE one-click dialog. Staff should never need to hunt
  // for the system tray to apply a fix. Standalone (no parent window) so it shows
  // even when the app is hidden in the tray. Non-blocking; "Later" defers and the
  // update still installs on the next quit/restart. Only fires once per download.
  dialog
    .showMessageBox({
      type: "info",
      title: "Eskew Phone — Update Ready",
      message: "A quick update is ready to install.",
      detail:
        "Restart now to apply it (fixes the black-screen issue). It only takes a few seconds and you stay logged in.",
      buttons: ["Restart Now", "Later"],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    })
    .then(({ response }) => {
      if (response === 0) void applyUpdate();
    })
    .catch(() => {
      /* dialog failed — the tray "Restart to update" item still offers it */
    });
}

// ---------------------------------------------------------------------------
// Cases and phone in one window
// ---------------------------------------------------------------------------

/** A call rings, starts or is answered. A yes to closing from before it doesn't
    count any more, even if the update has already been told to go (Mac). */
function callMoved(): void {
  if (!one) return;
  clearLoadHangTimer(); // the page that rings is alive, and it is the one that stays
  one.callCameIn();
}

async function askInBox(message: string, yes: string, no: string): Promise<boolean> {
  const box = { type: "warning" as const, title: "Eskew Phone", message, buttons: [no, yes], defaultId: 0, cancelId: 0, noLink: true };
  return (await dialog.showMessageBox(box)).response === 1;
}

/** Every change of person or switch goes through here. The screen follows first. */
function setOwner(next: Owner): void {
  if (next !== owner) {
    const kept = sameOnDisk(owner, next);
    owner = next;
    one?.showCases(caseView(owner));
    if (!kept && !saveOwner(owner) && owner.who !== null) {
      // The next start would not know whose login this is: end it now instead.
      log.error("[main] whose cases these are could not be saved — clearing the case login now");
      owner = ownerGone(owner);
      one?.showCases("none");
    }
  }
  if (owner.wipe) void wipeCaseLogin();
}

let reopening = false;
/** Who has been told since this start. The next person is told too. */
const casesOffered = new Set<string>();
/** Their cases were switched on, or they signed in, while the phone-only window was open. Which window there is
    is decided as the app starts: so it says the cases are ready, and one press opens it again by itself. */
async function offerCases(): Promise<void> {
  // `win` is only ever true here because the phone site said so since this start, for the person who is in.
  const who = owner.who;
  const theirs = (): boolean => !oneWindow && owner.win && who !== null && owner.who === who && !owner.out;
  if (casesOffered.has(who!) || !theirs() || phoneCall.now !== null) return; // ringing or in a call: asked when it is over
  casesOffered.add(who!);
  const { response } = await dialog.showMessageBox({
    type: "info",
    title: "Eskew Phone",
    message: "Your cases are ready",
    detail: "Cases and the phone now sit side by side in this app. It closes and opens again by itself, and you stay signed in to the phone.",
    buttons: ["Open my cases", "Later"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (response !== 0) return;
  casesOffered.delete(who!); // whatever stops it now, it is offered again
  if (!theirs() || phoneCall.now !== null) return;
  log.info("[main] opening again to show the cases");
  reopening = true;
  quitApp();
}

app.on("will-quit", () => {
  if (reopening) app.relaunch();
});

let wiping: Promise<void> | null = null;
function wipeCaseLogin(): Promise<void> {
  wiping ??= clearCaseLogin()
    .then(() => {
      log.info("[main] case login cleared on this computer");
      wiping = null;
      setOwner(ownerWiped(owner));
    })
    .catch(() => {
      // Cases stay away until it works: asked again with the next profile read.
      log.error("[main] the case login could not be cleared");
      wiping = null;
    });
  return wiping;
}

app.whenReady().then(() => {
  // Windows: the name the installer puts on the Start menu shortcut (build.appId). Without it an alert says
  // "electron.app.Eskew Phone", and Windows doesn't promise to show it at all. Nothing on a Mac. Before any window or alert.
  app.setAppUserModelId("com.saveyatech.eskewphone.desktop");
  // First line of every session — pins version/platform/render-path so the
  // log file reads standalone when pulled off a staffer's machine.
  log.info(
    `[main] app start: v${app.getVersion()} platform=${process.platform} gpuDisabled=${isGpuDisabled()}`
  );

  // Pin the standard edit roles (and therefore the Ctrl/Cmd+V accelerators)
  // rather than trusting Electron's default menu to be there. The menu bar
  // stays hidden via `autoHideMenuBar`, so nothing changes visually.
  installApplicationMenu(app.getName());

  // If the previous session ended uncleanly (a crash or a black-screen
  // recovery relaunch), wipe the GPU/shader caches now — before any window
  // touches them — to clear the on-disk corruption that survives restarts.
  reconcileStartup();

  // A GPU process crash leaves the renderer alive but un-composited (black).
  // Chromium respawns the GPU process; a reload re-paints. A second crash in
  // one session means the GPU path is genuinely broken on this machine, so we
  // skip the reload ladder and pin to software rendering immediately.
  //
  // Both responses are VISUAL fixes for a failure the audio path usually
  // survives (WebRTC audio doesn't need the compositor), so during a live
  // call we defer them — reload and relaunch alike would drop the call to fix
  // pixels the staffer may not even be looking at. The crash counter still
  // increments while deferred, and the call-ended health check (plus the TTL)
  // picks recovery back up once it can't take a call down with it.
  let gpuCrashes = 0;
  app.on("child-process-gone", (_event, details) => {
    if (details.type !== "GPU") return;
    gpuCrashes++;
    log.error(
      `[main] GPU process gone (#${gpuCrashes}): reason=${details.reason} callActive=${isCallActive()}`
    );
    if (isCallActive()) {
      log.warn("[main] GPU crash during an active call — deferring recovery until it ends");
      suppressedDuringCall = true;
      // Self-poll like the black-screen deferral: even if the explicit
      // call-ended signal is lost, the health check re-evaluates the paint
      // once the TTL opens the gate, so a deferred GPU recovery can't sit
      // forever waiting on a message that never arrives.
      if (mainWindow && !mainWindow.isDestroyed()) {
        scheduleHealthCheck(mainWindow, HEALTH_RECHECK_DURING_CALL_MS);
      }
      return;
    }
    if (gpuCrashes >= 2 && !isGpuDisabled()) {
      disableGpuAndRelaunch();
      return; // process is restarting
    }
    if (mainWindow && !mainWindow.isDestroyed() && !isShowingErrorPage) {
      recover(mainWindow, "Graphics process crashed");
    }
  });

  // Ensure permissions on the persistent partition before the window loads.
  const persistent = session.fromPartition("persist:eskewphone");
  persistent.setPermissionRequestHandler((_wc, permission, callback) => {
    const granted = [
      "media",
      "audioCapture",
      "videoCapture",
      "notifications",
      "background-sync",
      "clipboard-read",
      "clipboard-sanitized-write",
      "display-capture",
    ].includes(permission);
    callback(granted);
  });

  // Claim eskewphone:// (Mac: declared in Info.plist by electron-builder
  // "protocols"; Windows: written to HKCU\Software\Classes on every launch,
  // so an auto-updated install picks it up without a reinstall). Skipped
  // when running from source, where it would register the bare Electron binary.
  if (app.isPackaged) {
    const ok = app.setAsDefaultProtocolClient(DIAL_SCHEME);
    log.info(`[main] ${DIAL_SCHEME}: handler registered=${ok} default=${app.isDefaultProtocolClient(DIAL_SCHEME)}`);
  }

  appReady = true;
  // With one page, a cold launch from eskewphone://open needs nothing more: the
  // window created here shows itself on ready-to-show, as on every launch.
  const first = pendingLink;
  pendingLink = null;
  setOwner(ownerAtStart(readOwner()));
  oneWindow = owner.win;
  mainWindow = createMainWindow(first?.req && !oneWindow ? dialPageUrl(APP_URL, first.req) : APP_URL);
  if (first && one) offerInPanel(first.req);
  createTray({
    onShow: () => askForPhone(),
    onHide: hideWindow,
    onQuit: quitApp,
    onReload: () => {
      if (one) return one.command("tray-reload");
      if (mainWindow && !mainWindow.isDestroyed()) {
        phonePage(mainWindow).reload();
      }
    },
    onReset: () => {
      // Same path as the error page's Reset & Reload button.
      ipcMain.emit("eskew:reset-reload");
    },
    onInstallUpdate: () => void applyUpdate(),
    getWindow: getMainWindow,
  });

  // Wire silent autoupdater (GitHub Releases). First check fires 10s after
  // launch so it doesn't compete with login + Twilio Voice on cold start.
  // On download, surface a one-click apply (Restart-now dialog + tray item) so
  // the fix actually lands without needing a full quit or finding the tray.
  initAutoUpdater({ onUpdateDownloaded: onUpdateReady });

  // Retry button on connection-error.html fires this. Re-attempts the remote
  // load; if it fails again, did-fail-load swaps back to the error page.
  ipcMain.on("eskew:retry-connect", () => {
    if (one) return one.command("retry");
    if (mainWindow && !mainWindow.isDestroyed()) loadAppUrl(mainWindow);
  });

  // Quit button on connection-error.html. Same code path as the tray Quit.
  ipcMain.on("eskew:quit", () => {
    quitApp();
  });

  // "Reset & Reload" — tray menu + error page. Clears the service-worker /
  // cache / shader storage (login preserved) then relaunches with a full
  // GPU/shader cache wipe. The one-click fix for a stuck black screen.
  ipcMain.on("eskew:reset-reload", async () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      relaunchWithCacheWipe();
      return;
    }
    const ses = phonePage(mainWindow).session;
    const clear = async (): Promise<void> => {
      try {
        await ses.clearStorageData({
          storages: ["serviceworkers", "cachestorage", "shadercache"],
        });
        await ses.clearCache();
      } catch {
        /* fall through to relaunch regardless */
      }
    };
    if (one) {
      if (!(await one.okToEnd("Reset now", clear))) return;
    } else {
      await clear();
    }
    relaunchWithCacheWipe();
  });

  // Unread badge — dock badge on Mac (with count), taskbar dot on Windows.
  // Web app pushes the total unread count whenever it changes; 0 clears.
  ipcMain.on("eskew:set-badge", (_event, count: number) => {
    const n = Math.max(0, Math.floor(Number(count) || 0));
    // The tray icon carries it too: on Windows a closed window has no taskbar
    // button (so no overlay below) and the tray is the only place left.
    setTrayUnread(n);
    if (process.platform === "darwin") {
      app.dock?.setBadge(n > 0 ? String(n) : "");
    } else if (process.platform === "win32" && mainWindow && !mainWindow.isDestroyed()) {
      // Windows taskbar overlay: 16x16 red dot if any unread, else clear.
      // Using a tiny in-memory PNG so we don't need a bundled asset.
      if (n > 0) {
        const red = nativeImage.createFromBuffer(Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAQAAAC1+jfqAAAAaklEQVR42mNgGAWj" +
          "YBSMglEwCkbBKBgFowAEGGEC/4HoPwj/B7H/MzAwsDIwMDIwMDAyMDAxMDAxAEUYG" +
          "BgYGRgYGBnYgIwGBgYWBgZGBgYGRgYGBgYGRgYGFgYGRgYGBgYGFgYGBgYGAJwsB" +
          "5pBKv6sAAAAASUVORK5CYII=",
          "base64"
        ));
        mainWindow.setOverlayIcon(red, `${n} unread`);
      } else {
        mainWindow.setOverlayIcon(null, "");
      }
    }
  });

  // Incoming call — surface the window so the ringing overlay is visible even
  // when the app is minimized or hidden in the tray, flash the taskbar for
  // attention, and pop a clickable desktop notification. The web renderer
  // (use-twilio-device.ts) fires this on the Twilio Device 'incoming' event.
  // The notification is silent because the web app plays its own ringtone
  // (renderer audio keeps running in the tray) — we don't want two sounds.
  ipcMain.on(
    "eskew:incoming-call",
    (_event, said: unknown) => {
      const win = mainWindow;
      if (!win || win.isDestroyed()) return;
      phoneCall.ring();
      callMoved();
      one?.onRing();
      // Already on top in its own small window: the keyboard stays in the box that is open.
      const info = one?.isLifted ? { ...(said as object), bringToFront: false } : said;
      // Whether the window jumps to the front is the person's own setting
      // ("Bring the phone app to the front when it rings"); see incoming-call.ts.
      handleIncomingCall(win, info, {
        notificationSupported: Notification.isSupported(),
        createNotification: (options) => new Notification(options),
        showWindow: () => askForPhone(showWindow, true),
      });
    }
  );

  // Call answered / rejected / cancelled — stop the taskbar flash. (Windows
  // also stops flashing on its own once the window gains focus.)
  ipcMain.on("eskew:call-ended", () => {
    if (isCallActive()) callMoved(); // answered
    phoneCall.ringOver();
    one?.callChanged();
    void offerCases();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.flashFrame(false);
    }
  });

  // Call-active signal from the renderer (see the state block up top). The
  // payload crosses the contextBridge untyped, so validate it: only a literal
  // true engages the gate — anything else reads as "no call", which fails
  // toward today's recover-freely behavior rather than toward a wedged
  // watchdog. Heartbeats (true while already true) just refresh the TTL
  // timestamp; only real transitions are logged (booleans only — never any
  // call/caller detail).
  ipcMain.on("eskew:call-active", (_event, active: unknown) => {
    const next = active === true;
    const wasActive = phoneCall.heard(next);
    if (next && !wasActive) callMoved();
    one?.callChanged();
    if (wasActive === next) return;
    log.info(`[main] call-active: ${next}`);
    if (!next) void offerCases();
    // Call just ended: if any soft recovery was held back while it was live,
    // re-run the health check now so a genuinely broken window gets fixed
    // seconds after hangup instead of waiting for the next scheduled pass.
    if (!next && suppressedDuringCall) {
      suppressedDuringCall = false;
      log.info("[main] call ended with deferred recovery pending — re-checking health");
      if (mainWindow && !mainWindow.isDestroyed()) {
        scheduleHealthCheck(mainWindow);
      }
    }
  });

  // Who is signed in to the phone and their switch, and the top bar and case
  // pages of the one-window app. Each message is believed only from the page it
  // belongs to, and only as a person's id with a real true, false or null.
  const fromPhone = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean =>
    !!mainWindow && !mainWindow.isDestroyed() && e.sender === phonePage(mainWindow) && e.senderFrame?.origin === APP_URL;
  ipcMain.on("eskew:person", (event, person: unknown, cases: unknown) => {
    if (!fromPhone(event)) return;
    if (person !== null && !isPerson(person)) return;
    if (cases !== null && typeof cases !== "boolean") return;
    const left = personLeft(owner, person);
    if (left) one?.signOutOver(); // whoever pressed Sign out is not the one here now
    if (person === null) one?.nobodyIn();
    setOwner(ownerHears(owner, person, cases));
    if (left) waitingCall.drop();
    void offerCases();
  });
  ipcMain.handle("eskew:before-sign-out", (event) => (one && fromPhone(event) ? one.may("sign-out") && one.okToSignOut() : true));
  ipcMain.on("eskew:sign-out-stands", (event) => {
    event.returnValue = !one || !fromPhone(event) || one.signOutStands();
  });
  ipcMain.on("eskew:stay-signed-in", (event) => {
    if (fromPhone(event)) one?.signOutOver();
  });
  // A text or an alert the phone page put up was clicked. The page opens it; this shows the page.
  // In that same click the page has said where it goes, and nothing it passes is read (its headToLink).
  ipcMain.on("eskew:notification-click", (event) => {
    if (!fromPhone(event)) return;
    if (one) one.command("open-phone");
    else askForPhone(); // the phone is all there is in the window
  });
  ipcMain.on("shell:ready", (e) => {
    if (one?.isDrawn(e.sender)) one.ready(e.sender);
  });
  // The phone bar: what it shows comes from the phone page, and only from there.
  ipcMain.on("bar:say", (e, bar: unknown, at: unknown) => {
    if (one && fromPhone(e)) one.heardBar(bar, at);
  });
  ipcMain.on("bar:hear", (e) => {
    if (one && fromPhone(e)) one.tellPanel(true);
  });
  ipcMain.handle("bar:new-text", (e, text: unknown, at: unknown) => !!one && fromPhone(e) && one.newText(text, at));
  ipcMain.on("shell:press", (e, id: unknown, n: unknown) => {
    if (one?.isDrawn(e.sender) && typeof id === "string") one.press(id, n);
    else if (one?.isCover(e.sender) && id === "go-back") one.command("go-back", e.sender);
  });
  ipcMain.on("cases:phone-item", (e) => {
    if (one?.isCasePage(e.sender)) one.command("case-phone-item", e.sender);
  });
  ipcMain.on("cases:call-link", (e, url: unknown) => {
    if (one?.isCasePage(e.sender) && typeof url === "string") one.callLink(url);
  });
  ipcMain.on("cases:going-to", (e, url: unknown) => {
    if (one && typeof url === "string") one.goingTo(e.sender, url);
  });
  // The page waits for this answer, as it does for the browser's own question.
  ipcMain.on("cases:asks", (e, asks: unknown, text: unknown) => {
    if (one) one.pageAsks(e.sender, asks === true, String(text), (yes) => (e.returnValue = yes));
    else e.returnValue = false;
  });
  ipcMain.on("cases:may-box", (e) => {
    e.returnValue = !!one?.mayBox(e.sender);
  });
  ipcMain.on("cases:box-over", (e) => one?.boxOver(e.sender));
  // The page waits for this one, so that it can't overtake the next time it asks for the microphone.
  ipcMain.on("cases:mic-over", (e) => {
    one?.micOver(e.sender);
    e.returnValue = true;
  });
  // "Cases didn't load": is a try on its way? The page waits for the answer, and says it.
  ipcMain.on("cases:try", (e, start: unknown) => {
    e.returnValue = !!one?.casesTry(e.sender, start === true);
  });
  // The page may have been too busy to hear the press until now: it asks whether it still counts.
  ipcMain.handle("cases:may-file", (e) => !!one?.isCasePage(e.sender) && one.mayFile());
  ipcMain.on("cases:no-phone-item", (e) => {
    if (one?.isCasePage(e.sender)) one.noPhoneItem();
  });

  // Reload the web app on wake — Twilio Voice WebSocket usually drops during
  // sleep and the Next.js app's auto-reconnect is unreliable. But the reload
  // is UNCONDITIONAL and wake events also fire on lid jiggles / display sleep
  // where nothing actually dropped — if a call survived the event, reloading
  // here is what kills it. Skip while a call is live; the post-call health
  // check re-evaluates the window once it's safe.
  powerMonitor.on("resume", () => {
    if (isCallActive()) {
      log.warn("[main] system resumed during an active call — skipping wake reload");
      suppressedDuringCall = true;
      // Same self-poll as the GPU deferral: re-check the paint after the
      // in-call recheck window so a lost call-ended signal can't leave a
      // wedged (e.g. black) window behind with nothing re-evaluating it.
      if (mainWindow && !mainWindow.isDestroyed()) {
        scheduleHealthCheck(mainWindow, HEALTH_RECHECK_DURING_CALL_MS);
      }
      return;
    }
    log.info("[main] system resumed — reloading window");
    if (mainWindow && !mainWindow.isDestroyed()) {
      phonePage(mainWindow).reloadIgnoringCache();
    }
  });

  powerMonitor.on("unlock-screen", () => {
    log.info("[main] screen unlocked");
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      // Don't auto-show, but make sure the page is fresh for the next call.
      mainWindow.webContents
        .executeJavaScript(
          "(typeof document !== 'undefined' && document.hasFocus && document.hasFocus()) || false"
        )
        .catch(() => undefined);
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    } else if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      showWindow(true); // the Dock icon, to come back to whatever they had open
    } else {
      askForPhone();
    }
  });
});

app.on("before-quit", (event) => {
  // One window: closing for good asks first when a call is live or something
  // typed would be lost. Closing the window only hides it, as always.
  if (one && !closeApproved) {
    event.preventDefault();
    isQuitting = false;
    const last = async (): Promise<void> => {
      if (!owner.out) return;
      // Signed out: their pages and their case login do not outlive the app.
      setOwner(ownerGone(owner));
      await Promise.race([wiping, new Promise((r) => setTimeout(r, 3000))]);
    };
    void one.okToEnd("Close anyway", last).then((ok) => {
      if (!ok) return;
      closeApproved = true;
      app.quit();
    });
    return;
  }
  isQuitting = true;
  // A clean quit (tray Quit / Cmd+Q / OS shutdown) normally clears the
  // running-flag so the next launch skips the cache wipe. But if recovery was
  // ever triggered this session and never confirmed healthy again
  // (recoveryAttempt > 0), the on-disk GPU/shader cache may still be the
  // culprit — leave the flag in place so the next launch wipes it regardless
  // of how clean this particular exit was.
  if (recoveryAttempt > 0) {
    log.warn("[main] quitting with recovery unresolved — next launch will wipe caches");
    return;
  }
  log.info("[main] clean shutdown");
  markCleanShutdown();
});

// Don't quit on macOS when all windows are closed — the tray keeps us alive.
// We never call app.quit() here, which keeps the Electron event loop running
// (Electron only exits when the last window closes AND no quit was requested).
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
  // On darwin: do nothing — tray menu's Quit handler is the only way out.
});
