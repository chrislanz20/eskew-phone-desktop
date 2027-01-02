import { BrowserWindow, Menu, MenuItemConstructorOptions, clipboard, shell, webContents, type WebContents } from "electron";
import type { Command } from "./commands";
import { log } from "./logger";

/** Since Electron 45 the clipboard answers later, and can refuse. */
const copyText = (text: string): void => void clipboard.writeText(text).catch((e) => log.error(`[menu] copying failed: ${String(e)}`));

// ---------------------------------------------------------------------------
// Cut / Copy / Paste
//
// Electron gives a wrapper app NEITHER of the two things a Windows user
// reaches for when they want to paste:
//
//   1. There is no default right-click context menu. Right-clicking a text
//      field in a stock Electron window shows nothing at all — no Paste, no
//      Copy, no Select All. A browser tab has one; an Electron window does
//      not, and the difference is invisible to the person using it.
//   2. The default application menu (which is what carries the Ctrl+V /
//      Cmd+V accelerators) is easy to lose the moment anything else touches
//      the menu, and this app also runs with `autoHideMenuBar: true`, so
//      even when it exists there is no visible Edit menu to fall back on.
//
// Staff reported "it won't let me copy and paste" — including pasting a
// password into the login field, which is the one place a person is most
// likely to be pasting rather than typing. Nothing in the web app blocks it;
// the wrapper simply never offered the affordance.
//
// So we do both explicitly: a real context menu on every right-click, and an
// application menu that pins the standard edit roles (and therefore their
// accelerators) rather than relying on Electron's default surviving.
// ---------------------------------------------------------------------------

/** The one-window app: these items act on the page that has the keyboard, in
    whichever window that is, and on nothing when no window has it. The standard
    ones would act on the window's own page, which is only the top bar. */
export type OneWindowMenu = (name: Command, about?: unknown) => void;

function oneWindowView(press: OneWindowMenu): MenuItemConstructorOptions[] {
  const isMac = process.platform === "darwin";
  return [
    { label: "Back", accelerator: isMac ? "Cmd+[" : "Alt+Left", click: () => press("back") },
    { label: "Forward", accelerator: isMac ? "Cmd+]" : "Alt+Right", click: () => press("forward") },
    { label: "Reload", accelerator: "CmdOrCtrl+R", click: () => press("reload") },
    { label: "Reload", accelerator: "F5", visible: false, click: () => press("reload") },
    { label: "Force Reload", accelerator: "CmdOrCtrl+Shift+R", click: () => press("force-reload") },
    { type: "separator" },
    { label: "Show or Hide Phone", accelerator: "CmdOrCtrl+Shift+P", click: () => press("phone-item", null) },
    { label: "Go to the Phone Bar", accelerator: "F6", click: () => press("bar-keys") },
    { type: "separator" },
    { label: "Actual Size", accelerator: "CmdOrCtrl+0", click: () => press("zoom", null) },
    { label: "Zoom In", accelerator: "CmdOrCtrl+Plus", click: () => press("zoom", 0.5) },
    { label: "Zoom In", accelerator: "CmdOrCtrl+=", visible: false, click: () => press("zoom", 0.5) },
    { label: "Zoom Out", accelerator: "CmdOrCtrl+-", click: () => press("zoom", -0.5) },
    { type: "separator" },
    { role: "togglefullscreen" },
  ];
}

/**
 * Install the application menu.
 *
 * The window keeps `autoHideMenuBar: true`, so on Windows/Linux this changes
 * nothing visually (Alt still reveals it) — its job is to guarantee the
 * Ctrl+V / Ctrl+C / Ctrl+X / Ctrl+A accelerators are bound. On macOS it also
 * restores the standard app menu, which is where Cmd+Q and Cmd+V live.
 */
export function installApplicationMenu(appName: string, one?: OneWindowMenu): void {
  const isMac = process.platform === "darwin";

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? ([
          {
            label: appName,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ] as MenuItemConstructorOptions[])
      : []),
    {
      label: "&File",
      submenu: [isMac ? { role: "close" } : { role: "quit" }],
    },
    {
      label: "&Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        // Pasting into a plain <input> should not carry styling from wherever
        // the text was copied (Outlook, Word). The web app's fields are plain
        // text, so this is belt-and-braces, but it costs nothing and it is
        // what a user expects from "Paste".
        { role: "pasteAndMatchStyle" },
        { role: "delete" },
        { type: "separator" },
        { role: "selectAll" },
      ],
    },
    {
      label: "&View",
      submenu: one ? oneWindowView(one) : [
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "&Window",
      submenu: isMac
        ? [{ role: "minimize" }, { role: "zoom" }, { type: "separator" }, { role: "front" }]
        : [{ role: "minimize" }],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}


/**
 * Read the text of the block under the cursor, for "Copy Text".
 *
 * Runs in the page because the main process has no DOM. Walks up at most four
 * ancestors from the clicked point and takes the first one carrying real text,
 * so a click anywhere on a message bubble copies that message and a click on
 * empty space copies nothing. The 2000-character ceiling is the backstop: if
 * the walk ever escapes into a scroll container, we return nothing rather than
 * silently putting an entire conversation on the clipboard.
 *
 * Any failure resolves to null and the item is simply not offered.
 */
async function readTextUnderCursor(wc: WebContents, x: number, y: number): Promise<string | null> {
  const js = `(() => {
    try {
      var el = document.elementFromPoint(${Number(x)}, ${Number(y)});
      for (var i = 0; el && i < 4; i++, el = el.parentElement) {
        var t = (el.innerText || "").trim();
        if (t.length > 0 && t.length <= 2000) return t;
        if (t.length > 2000) return null;
      }
      return null;
    } catch (e) { return null; }
  })()`;
  // HARD TIMEOUT. The menu is popped AFTER this resolves, so a renderer that
  // is wedged (the exact state the black-screen watchdog exists for) must not
  // be able to stop the right-click menu from appearing at all — that would be
  // strictly worse than the bug being fixed. Lose the Copy Text item, keep the
  // menu.
  const timeout = new Promise<null>(resolve => setTimeout(() => resolve(null), 150));
  try {
    const result = await Promise.race([wc.executeJavaScript(js, true), timeout]);
    return typeof result === "string" && result.trim().length > 0 ? result : null;
  } catch {
    return null;
  }
}

/** What the one-window app tells the right-click menu of a page, and hears from it. */
export interface PageMenu {
  may: (name: Command) => boolean;
  /** Where a link may go in the browser: null = nowhere. */
  inBrowser: (url: string) => string | null;
  /** Something in it was pressed: that is using the page, like a key. */
  used: () => void;
  /** Whose page it is. Another answer by the time the page is read: the words in it are the last person's. */
  whose?: () => number;
  /** This one comes up now. */
  up?: (menu: Menu) => void;
}

const EDIT_KEYS = { cut: "X", copy: "C", paste: "V", selectAll: "A" } as const;

/** The one-window app: EVERY item asks again at the moment it is pressed, whatever it does. The menu may
    have been up for a while, and what it holds is the page's of whoever right-clicked. (Cut, Copy, Paste
    and Select All as plain presses: on a Mac the standard ones never come by here. They go where the
    keyboard is, as those do.) */
function askingFirst(one: PageMenu) {
  return ({ role, ...item }: MenuItemConstructorOptions): MenuItemConstructorOptions => {
    if (item.type === "separator") return item;
    const edit = role as keyof typeof EDIT_KEYS | undefined;
    const act = edit ? () => webContents.getFocusedWebContents()?.[edit]() : (item.click as () => void);
    return {
      ...item,
      ...(edit && { accelerator: `CmdOrCtrl+${EDIT_KEYS[edit]}`, registerAccelerator: false }),
      click: () => {
        if (!one.may("menu")) return;
        one.used();
        act();
      },
    };
  };
}

/**
 * Attach a right-click context menu to a window's web contents.
 *
 * Items are enabled off Chromium's own `editFlags` for the element that was
 * clicked, so Paste is greyed out in a non-editable spot instead of silently
 * doing nothing — the failure mode we are fixing is precisely a control that
 * looks available and isn't.
 *
 * Re-attaching on navigation is unnecessary: `context-menu` is a webContents
 * event and survives every in-app navigation and reload.
 */
export function attachContextMenu(
  win: BrowserWindow,
  wc: WebContents = win.webContents,
  one?: PageMenu // the one-window app only
): void {
  const may = one?.may ?? (() => true);
  wc.on("context-menu", async (_event, params) => {
    const flags = params.editFlags, whose = one?.whose?.();
    const hasSelection = params.selectionText.trim().length > 0;
    const items: MenuItemConstructorOptions[] = [];

    // Spelling suggestions first, the way every native text field orders them.
    if (params.isEditable && params.misspelledWord && params.dictionarySuggestions.length > 0) {
      for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
        items.push({
          label: suggestion,
          // One window: like Paste, only while the page has the keyboard. Under a cover the cover has it.
          click: () => may("spelling") && (!one || wc.isFocused()) && wc.replaceMisspelling(suggestion),
        });
      }
      items.push({ type: "separator" });
    }

    if (params.isEditable) {
      // Inside a text box the four standard roles all mean what they say, and
      // "Select All" is scoped to that box.
      items.push(
        { label: "Cut", role: "cut", enabled: flags.canCut },
        { label: "Copy", role: "copy", enabled: flags.canCopy },
        { label: "Paste", role: "paste", enabled: flags.canPaste },
        { label: "Select All", role: "selectAll", enabled: flags.canSelectAll },
      );
    } else {
      // NOT A TEXT BOX. This is the case that used to produce NO MENU AT ALL
      // whenever nothing happened to be selected, so the app looked like it
      // had no copy function; staff reported exactly that.
      //
      // 🔴 IT IS A PLATFORM SPLIT, WHICH IS WHY IT LOOKED FINE ON A MAC.
      // Chromium on macOS selects the word under the cursor on right-click,
      // so `hasSelection` was true and a Copy item appeared. Windows does not
      // auto-select, so the same right-click fell through and drew nothing.
      // Measured on macOS: a synthetic right-click on a message reported
      // selectionText "protection" without anyone selecting it.
      //
      // Both platforms now get the same two items, so the menu no longer
      // depends on a selection appearing by accident.
      if (hasSelection) {
        items.push({ label: "Copy", role: "copy", enabled: flags.canCopy });
      }

      // Copy the whole block under the cursor — one message, not one word.
      // Resolved in the renderer (the main process has no DOM) by walking UP
      // from the clicked point, capped at four levels and 2000 characters so a
      // click on a gap can never hand over the entire conversation.
      // Deliberately generic: no app class names, so it survives markup
      // changes. Only pushed when there IS text — a greyed-out Copy teaches
      // the same wrong lesson as no menu at all.
      const blockText = await readTextUnderCursor(wc, params.x, params.y);
      if (blockText && blockText !== params.selectionText.trim()) {
        items.push({
          label: hasSelection ? "Copy Whole Message" : "Copy Text",
          click: () => copyText(blockText),
        });
      }
    }

    // Right-clicking a link should offer to copy it — staff share recording
    // and share links out of this app constantly.
    if (params.linkURL) {
      if (items.length > 0) items.push({ type: "separator" });
      const target = one ? one.inBrowser(params.linkURL) : params.linkURL;
      items.push(
        {
          label: "Copy Link",
          click: () => copyText(params.linkURL),
        },
        ...(target
          ? [{ label: "Open Link in Browser", click: () => void (may("open-link") && /^https?:\/\//.test(target) && shell.openExternal(target)) }]
          : []),
      );
    }

    // Looked at last: reading the page took a moment, and they may have signed out meanwhile.
    if (items.length === 0 || !may("menu") || one?.whose?.() !== whose) return;

    const menu = Menu.buildFromTemplate(one ? items.map(askingFirst(one)) : items);
    one?.up?.(menu);
    menu.popup({ window: win });
  });
}
