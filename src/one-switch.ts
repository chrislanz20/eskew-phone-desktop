// Who the case side of this computer belongs to, remembered so the app opens the
// right way before the phone site has loaded. No file = nobody: today's app.
// The rules are in case-rules.ts.

import { app, session } from "electron";
import * as fs from "fs";
import * as path from "path";
import { NOBODY, parseOwner, type Owner } from "./case-rules";

export const CASES_PARTITION = "persist:eskewos";

const file = (): string => path.join(app.getPath("userData"), "one-window.json");

export function readOwner(): Owner {
  let text: string;
  try {
    text = fs.readFileSync(file(), "utf8");
  } catch {
    return NOBODY;
  }
  try {
    return parseOwner(JSON.parse(text));
  } catch {
    return { ...NOBODY, wipe: true };
  }
}

/** false = it could not be written. */
export function saveOwner(o: Owner): boolean {
  try {
    if (o.who === null && !o.wipe && !o.win) fs.rmSync(file(), { force: true });
    else {
      fs.writeFileSync(file() + ".new", JSON.stringify({ who: o.who, out: o.out, wipe: o.wipe, win: o.win }));
      fs.renameSync(file() + ".new", file());
    }
    return true;
  } catch {
    return false;
  }
}

// The phone starts closed until somebody opens it with its button; from then on it starts the way they left it.
// (Chris Eskew, 31 Dec 2026: "Keep the panel closed by default, and remember how I left it." A new file: what the
// trial of that day wrote in phone-side.json came from a panel that opened by itself.)
const phonePanel = (): string => path.join(app.getPath("userData"), "phone-panel.json");

export function phoneLeftOpen(): boolean {
  try {
    return (JSON.parse(fs.readFileSync(phonePanel(), "utf8")) as { open?: unknown } | null)?.open === true;
  } catch {
    return false;
  }
}

export function keepPhonePanel(open: boolean): void {
  try {
    fs.writeFileSync(phonePanel(), JSON.stringify({ open }));
  } catch {
    // it starts closed next time, as for anybody new
  }
}

/** Sign the case site out on this computer: cookies, saved data, saved pages. */
export async function clearCaseLogin(): Promise<void> {
  const ses = session.fromPartition(CASES_PARTITION);
  // The pages were closed a moment ago; nothing of theirs may still be arriving.
  await new Promise((r) => setTimeout(r, 200));
  await ses.closeAllConnections();
  await ses.clearStorageData();
  await ses.clearCache();
  await ses.clearAuthCache();
}

/** What is only known since this start (live, off) is not worth a write. */
export function sameOnDisk(a: Owner, b: Owner): boolean {
  return a.who === b.who && a.out === b.out && a.wipe === b.wipe && a.win === b.win;
}
