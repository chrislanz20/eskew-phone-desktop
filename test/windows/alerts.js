// A new text makes a Windows alert; it is pressed on the screen, and the app comes to the front on that conversation.
"use strict";
const { cp, sleep, until, ok, info, OUT, path, screen, shot, sites, signInPhone, shortcut, killApps, open, finish } = require("./lib.js");
(async () => {
  const server = await sites(); await killApps(); info(`shortcut ${JSON.stringify(screen("aumid", shortcut))}`);
  const [a] = await signInPhone(await open(), process.env.CASES !== "off"); await sleep(4000);
  // A server starts with "Do not disturb" on, where alerts only go to the list. Off, as on a desk.
  const list = async () => { screen("keys", "win+n"); await sleep(2500); };
  info(`do not disturb off: ${JSON.stringify(screen("quiet", "off"))}`); await sleep(1500); await list(); await shot("alert-list"); screen("tree", path.join(OUT, "alert-list.txt")); screen("keys", "{ESC}"); await sleep(1000);

  const before = { "another program in front": async () => {}, "the window minimized": () => a.main("E.BrowserWindow.getAllWindows()[0].minimize(); 1"), "closed with the X, still beside the clock": () => a.main("E.BrowserWindow.getAllWindows()[0].close(); 1"), "a second text from the same person, the first still there": async () => {}, "the same, and the window minimized": () => a.main("E.BrowserWindow.getAllWindows()[0].minimize(); 1") };
  const people = [["Robin", "Sam"], ["Jamie", "Alex"], ["Pat", "Kim"], ["Lee", "Lee"], ["Max", "Max"]]; let i = 0; // whose text it is, and whose came before it
  for (const [where, go] of Object.entries(before)) {
    const [who, other] = people[i++]; await a.in("eskewphone.info", `document.getElementById("thread").textContent = "No conversation is open"; 1`);
    await go(); await sleep(600); const pad = cp.spawn("notepad.exe", [], { detached: true }); await sleep(2500); screen("front", "notepad"); await sleep(500);
    ok(`${where}: the app is not in front`, !screen("windows").some((w) => w.front), JSON.stringify(screen("windows")));
    const first = await a.in("eskewphone.info", `alertFor(${JSON.stringify(other)}, "An older text, made up")`); await sleep(1000); const shown = await a.in("eskewphone.info", `alertFor(${JSON.stringify(who)}, "Running ten minutes late")`);
    ok(`${where}: Windows takes the alert`, shown === "shown", `${first}, ${shown}`); await sleep(900); await shot(`alert-${i}`); screen("tree", path.join(OUT, `alert-${i}.txt`));
    // Windows shows one at a time, five seconds each. The second time it is pressed later, in the list.
    let hit = i === 2 ? null : screen("press", `New message from ${who}`, 12), how = "the alert itself";
    if (!hit) { await list(); await shot(`alert-${i}-in-the-list`); screen("tree", path.join(OUT, `alert-${i}-list.txt`)); hit = screen("press", `New message from ${who}`, 5); how = "in the list of alerts"; }
    ok(`${where}: it is there to press`, hit, `${how}: ${JSON.stringify(hit)}`);
    const front = await until(() => screen("windows").some((w) => w.front && !w.min), 6000);
    ok(`${where}: one press, and the app is in front`, front, JSON.stringify(screen("windows")));
    ok(`${where}: on that conversation, not the other one`, (await until(() => a.in("eskewphone.info", `document.getElementById("thread").textContent === "Conversation with ${who}"`), 4000)), await a.in("eskewphone.info", `document.getElementById("thread").textContent`));
    const phone = await a.main(`(() => { const w = E.BrowserWindow.getAllWindows()[0], v = w.contentView.children.find((v) => v.webContents && v.webContents.getURL().includes("eskewphone.info")); if (!v) return { one: w.webContents.getURL().includes("eskewphone.info") }; const b = v.getBounds(), c = w.getContentBounds(); return { x: b.x, w: b.width, of: c.width }; })()`);
    ok(`${where}: and the phone is what they see`, phone.one || (phone.x < phone.of && phone.w > 300), JSON.stringify(phone)); await shot(`alert-${i}-pressed`);
    cp.spawnSync("taskkill", ["/F", "/IM", "notepad.exe"]); pad.unref(); await sleep(800);
  }
  // Whose alert does Windows say it is? The list groups them by app.
  await a.in("eskewphone.info", `alertFor("Robin", "One more")`); await sleep(7000); await list(); await shot("whose"); screen("tree", path.join(OUT, "whose.txt"));
  const wrong = screen("find", "electron.app", 1), right = screen("find", "Eskew Phone", 3); ok("Windows calls it Eskew Phone, not electron.app", !!right && !wrong, JSON.stringify([right, wrong]));
  await killApps(); finish("alerts", server);
})().catch(async (e) => { ok("the test ran to its end", false, e.stack.split("\n").slice(0, 3).join(" ")); shot("stopped"); finish("alerts"); });
