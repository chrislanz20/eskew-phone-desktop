// electron-builder afterPack hook: the update notice for Macs (latest-mac.yml) says which macOS this version needs,
// so a Mac that is too old keeps the version it has. Without it the updater installs the new one there, and the app
// never opens again. The number comes from the app that was just built, so a newer Electron brings its own.
// electron-builder has no setting for this; the updater compares it with the system's own number (macOS 13 is 22).
const { execFileSync } = require("child_process");
const path = require("path");

/** "13.0" is "22.0.0". Up to macOS 15 the system's number is 9 higher, from macOS 26 on it is 1 lower. */
function systemNumber(macos) {
  const major = /^\d+(\.\d+)*$/.test(macos) ? parseInt(macos, 10) : 0;
  if (!((major >= 11 && major <= 15) || major >= 26)) throw new Error(`Which macOS does this app need? Read: "${macos}"`);
  return `${major <= 15 ? major + 9 : major - 1}.0.0`;
}

exports.systemNumber = systemNumber;
exports.default = async function macMinimum({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== "darwin") return;
  const plist = path.join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents", "Info.plist");
  const macos = execFileSync("plutil", ["-extract", "LSMinimumSystemVersion", "raw", plist], { encoding: "utf8" }).trim();
  const options = packager.platformSpecificBuildOptions;
  options.releaseInfo = { ...options.releaseInfo, minimumSystemVersion: systemNumber(macos) };
  console.log(`[mac-minimum] needs macOS ${macos}: older Macs keep the version they have`);
};
