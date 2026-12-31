// The Mac's own microphone switch for this app. A page that is told yes while the Mac says no gets a
// microphone that hears nothing, and the call goes out silent. So the Mac is asked first, and its answer is the
// page's answer. Windows has nothing to ask: there the page hears the no itself.

import { systemPreferences } from "electron";

export async function micFromTheComputer(): Promise<boolean> {
  if (process.platform !== "darwin") return true;
  try {
    // Never asked: the Mac's own box comes up. Asked before: the answer comes at once, without a box.
    return await systemPreferences.askForMediaAccess("microphone");
  } catch {
    return true; // could not ask: as before
  }
}
