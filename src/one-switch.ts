// The person's "cases and phone in one window" switch, remembered on this
// computer so the app opens the right way before the phone site has loaded.
// Missing, unreadable or odd = OFF: today's app.

import { app } from "electron";
import * as fs from "fs";
import * as path from "path";

const file = (): string => path.join(app.getPath("userData"), "one-window.json");

export function readSavedSwitch(): boolean {
  try {
    return (JSON.parse(fs.readFileSync(file(), "utf8")) as { on?: unknown }).on === true;
  } catch {
    return false;
  }
}

export function saveSwitch(on: boolean): void {
  if (on === readSavedSwitch()) return;
  try {
    if (on) fs.writeFileSync(file(), JSON.stringify({ on: true }));
    else fs.rmSync(file(), { force: true });
  } catch {
    /* it is asked again on the next profile read */
  }
}
