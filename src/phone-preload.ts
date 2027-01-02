import { contextBridge, ipcRenderer } from "electron";

// The phone bar along the bottom of the window (src/phone-bar.ts). This function IS how the page knows that the app
// has one: in a browser, in the phone apps and in the app without the one window it isn't there.
contextBridge.exposeInMainWorld("eskewPhoneBar", {
  // With each word goes where the page is as it says it: what it says with nobody signed in counts for nothing, also when it
  // is heard only after the next person is in.
  say: (bar: unknown) => ipcRenderer.send("bar:say", bar, location.href),
  newText: (text: unknown): Promise<boolean> => ipcRenderer.invoke("bar:new-text", text, location.href),
  onAsk: (hear: (ask: unknown) => void) => {
    ipcRenderer.on("bar:ask", (_e, ask) => hear(ask));
    ipcRenderer.send("bar:hear");
  },
});
