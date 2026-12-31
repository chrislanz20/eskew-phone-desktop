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

// The phone opens beside the cases until somebody closes it; then it stays the way they left it.
const phoneSide = (): string => path.join(app.getPath("userData"), "phone-side.json");

export function phoneOpensBeside(): boolean {
  try {
    return (JSON.parse(fs.readFileSync(phoneSide(), "utf8")) as { open?: unknown } | null)?.open !== false;
  } catch {
    return true;
  }
}

export function keepPhoneSide(open: boolean): void {
  try {
    fs.writeFileSync(phoneSide(), JSON.stringify({ open }));
  } catch {
    // it opens beside the cases next time, as for anybody new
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
