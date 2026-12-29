// "Open in Chrome": Claude in Chrome only works in Chrome, so this opens Chrome
// itself, not whatever the default browser is. No Chrome: the default browser.

import { shell } from "electron";
import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";

function chromeCommand(url: string): { cmd: string; args: string[] } | null {
  if (process.platform === "darwin") return { cmd: "/usr/bin/open", args: ["-b", "com.google.Chrome", url] };
  if (process.platform !== "win32") return null;
  for (const root of [process.env["ProgramFiles"], process.env["ProgramFiles(x86)"], process.env["LocalAppData"]]) {
    if (!root) continue;
    const exe = path.join(root, "Google", "Chrome", "Application", "chrome.exe");
    if (fs.existsSync(exe)) return { cmd: exe, args: [url] };
  }
  return null;
}

/** `url` must already be a checked https address of the case site. */
export function openInChrome(url: string): void {
  const fallback = (): void => void shell.openExternal(url).catch(() => undefined);
  const c = chromeCommand(url);
  if (!c) return fallback();
  let done = false;
  const once = (): void => {
    if (!done) fallback();
    done = true;
  };
  const child = spawn(c.cmd, c.args, { detached: true, stdio: "ignore", shell: false });
  child.on("error", once);
  // macOS `open` ends at once, with an error code when there is no Chrome.
  if (process.platform === "darwin") child.on("exit", (code) => (code ? once() : undefined));
  child.unref();
}
