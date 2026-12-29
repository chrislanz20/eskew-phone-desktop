import { contextBridge, ipcRenderer } from "electron";

// Surface a minimal, typed API to the renderer (eskewphone.info).
// Web code calls `window.eskewDesktop?.setBadge(n)` — guarded by optional chaining
// so the same web bundle still works in the regular browser.
// retryConnect / quit are used by the bundled connection-error.html page.
contextBridge.exposeInMainWorld("eskewDesktop", {
  setBadge: (count: number) => ipcRenderer.send("eskew:set-badge", count),
  // Fired on Twilio Device 'incoming' so the main process can surface the
  // window (unless the person turned "bring to front" off: bringToFront:false),
  // flash the taskbar, and pop a notification even when minimized/hidden.
  incomingCall: (info: { from?: string; callerName?: string; bringToFront?: boolean }) =>
    ipcRenderer.send("eskew:incoming-call", info),
  // Fired when the call is answered, rejected, or cancelled — stops the flash.
  callEnded: () => ipcRenderer.send("eskew:call-ended"),
  // True while a Twilio call is ringing or connected, false when it's over.
  // The web app re-sends true every ~30s as a heartbeat. Lets the main
  // process hold its softer recovery actions (wake reloads, black-screen
  // reloads) instead of killing a live call — the recovery ladder was built
  // call-unaware. NOT the same as callEnded above, which only means "ringing
  // stopped" and fires even when the call was just answered.
  setCallActive: (active: boolean) => ipcRenderer.send("eskew:call-active", active),
  // Who is signed in to the phone, and their "cases and phone in one window"
  // switch: true, false, or null for "not known yet". Sent the moment somebody is
  // signed in, before their switch is read, so one person's cases never stay up
  // for the next. Cases show only after a true sent since the app started. person null = Sign out was pressed. See case-rules.ts.
  phonePerson: (person: string | null, cases: boolean | null) => ipcRenderer.send("eskew:person", person, cases),
  // Asked before Sign out does anything. true = go ahead, false = "Keep it open",
  // null = the question left the bar unanswered (the page still has its own).
  // `heard` is called at once, before the case pages are looked at: from then on
  // the page waits for the person, never for a clock.
  beforeSignOut: (heard: () => void): Promise<boolean | null> => {
    const onHeard = (): void => heard();
    ipcRenderer.once("eskew:sign-out-heard", onHeard);
    return ipcRenderer.invoke("eskew:before-sign-out").finally(() => ipcRenderer.off("eskew:sign-out-heard", onHeard));
  },
  // They answered "Stay signed in" on the page itself: the bar stops asking.
  staySignedIn: () => ipcRenderer.send("eskew:stay-signed-in"),
  retryConnect: () => ipcRenderer.send("eskew:retry-connect"),
  resetReload: () => ipcRenderer.send("eskew:reset-reload"),
  quit: () => ipcRenderer.send("eskew:quit"),
});
