import { contextBridge, ipcRenderer } from "electron";

// For the app's own top bar (assets/shell.html) and nothing else.
contextBridge.exposeInMainWorld("shell", {
  press: (id: string) => ipcRenderer.send("shell:press", id),
  onState: (cb: (state: unknown) => void) => {
    ipcRenderer.on("shell:state", (_e, state) => cb(state));
    ipcRenderer.send("shell:ready");
  },
});
