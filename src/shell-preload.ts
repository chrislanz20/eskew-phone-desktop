import { contextBridge, ipcRenderer } from "electron";

// For what the app draws itself: its bars (assets/shell.html), the top of the phone panel (panel.html), the card of
// a new text (note.html), and a cover's button. Nothing else.
contextBridge.exposeInMainWorld("shell", {
  press: (id: string, n?: number | string) => ipcRenderer.send("shell:press", id, n),
  onState: (cb: (state: unknown) => void) => {
    ipcRenderer.on("shell:state", (_e, state) => cb(state));
    ipcRenderer.send("shell:ready");
  },
  onKeys: (cb: () => void) => void ipcRenderer.on("shell:keys", () => cb()),
});
