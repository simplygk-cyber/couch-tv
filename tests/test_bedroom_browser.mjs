// Run in tests after npm ci and installing Playwright Chromium, or set COUCHTV_PLAYWRIGHT.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import fs from "node:fs";
const { chromium } = createRequire(resolve(process.env.COUCHTV_PLAYWRIGHT || "tests", "package.json"))("playwright");
const web = fileURLToPath(new URL("../tv-home/web/", import.meta.url));
const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 1920, height: 1080 }, timezoneId: "Australia/Sydney" });
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  await p.route("**/*", route => {
    const url = new URL(route.request().url());
    const f = web + url.pathname.slice(1);
    if (url.host !== "home.test" || !fs.existsSync(f)) return route.abort();
    return route.fulfill({ path: f });
  });
  const dim = () => p.locator("html").evaluate(el => el.classList.contains("bedtime-dim"));
  const key = async k => { await p.keyboard.press(k); await p.waitForTimeout(110); };
  async function home(id, hour, extra = "") {
    await p.clock.setFixedTime(new Date("2026-06-02T" + hour + ":00+10:00"));
    await p.goto("http://home.test/index.html?mock=1&tv=" + id + "&quick=sleep&look=night" + extra);
    await p.waitForFunction(() => window.tv && document.getElementById("date").textContent, null, { timeout: 6000 });
    await p.waitForTimeout(650);
  }
  await home("bedroom", "21:59");
  assert.equal(await dim(), false);
  await home("bedroom", "22:00");
  assert.equal(await dim(), true);
  await home("kitchen", "23:30");
  assert.equal(await dim(), false);
  await home("bedroom", "06:59");
  assert.equal(await dim(), true);
  await p.clock.setFixedTime(new Date("2026-06-02T07:00:00+10:00"));
  await p.evaluate(() => window.tv.resume());
  assert.equal(await dim(), false);
  await home("bedroom", "12:00", "&sleep");
  assert.equal(await dim(), false);
  await p.clock.setFixedTime(new Date("2026-06-02T12:27:00+10:00"));
  await p.evaluate(() => window.tv.resume());
  assert.equal(await dim(), true);
  await home("bedroom", "23:00");
  await p.evaluate(() => window.tv.settingsKey());
  await key("Enter");
  await p.waitForSelector("#set-secs .ssec.focus");
  for (let i = 0; i < 6 && (await p.locator("#set-secs .ssec.focus").innerText()).trim() !== "Picture and sound"; i++) await key("ArrowDown");
  await key("ArrowRight");
  const row = p.locator("#set-rows .srow.focus");
  for (let i = 0; i < 10 && !(await row.innerText()).includes("Bedroom mode"); i++) await key("ArrowDown");
  assert.match(await row.innerText(), /Auto/);
  await key("Enter");
  assert.match(await row.innerText(), /On/);
  await key("Enter");
  assert.equal(await dim(), false);
  await home("bedroom", "23:00");
  assert.equal(await dim(), false);
  assert.deepEqual(errors, []);
  console.log("Bedroom hours, TV isolation, wake, timer and saved remote choice passed");
} finally { await browser.close(); }
