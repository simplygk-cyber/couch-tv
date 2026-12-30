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
    if (url.pathname === "/mock.js") return route.fulfill({
      contentType: "application/javascript",
      body: fs.readFileSync(f, "utf8") + "\nwindow.COUCH_CONFIG.tvs[0].bridge_inputs = true;"
    });
    return route.fulfill({ path: f });
  });
  const shade = () => p.locator("#scenes").evaluate(el => getComputedStyle(el, "::after").opacity);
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
  assert.equal(await shade(), "0.5");
  await home("bedroom", "22:00");
  assert.equal(await dim(), true);
  await home("kitchen", "23:30");
  assert.equal(await dim(), false);
  assert.equal(await shade(), "1");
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
  for (let i = 0; i < 10 && !(await row.innerText()).includes("Wallpaper brightness"); i++) await key("ArrowDown");
  assert.match(await row.innerText(), /50%/);
  await key("Enter");
  assert.match(await row.innerText(), /35%/);
  await key("ArrowDown");
  assert.match(await row.innerText(), /Bedroom mode/);
  assert.match(await row.innerText(), /Auto/);
  await key("Enter");
  assert.match(await row.innerText(), /On/);
  await key("Enter");
  assert.equal(await dim(), false);
  await home("bedroom", "23:00");
  assert.equal(await dim(), false);
  assert.equal(await shade(), "0.65");
  await p.goto("http://home.test/index.html?mock=1&tv=bedroom&quick=input&look=night&reset=1&people=0");
  await p.waitForSelector("#q-input");
  await p.waitForTimeout(900);
  await p.evaluate(() => {
    const normal = window.MOCK_API;
    window.sent = [];
    window.MOCK_API = (method, path, body) => {
      if (path === "/api/inputs?tv=bedroom") return new Promise(resolve => {
        window.reply = () => resolve({ inputs: [
          { id: "sample/HW5", name: "HDMI 1" },
          { id: "sample/HW6", name: "HDMI 2", hidden: true },
          { id: "sample/HW7", name: "HDMI 3" }
        ] });
      });
      if (path === "/api/input" || path === "/api/key") {
        window.sent.push([path, body]);
        return Promise.resolve({ ok: true });
      }
      return normal(method, path, body);
    };
  });
  for (let i = 0; i < 5 && !(await p.locator("#q-input.focus").count()); i++) await key("ArrowUp");
  await p.waitForSelector("#q-input.focus", { timeout: 3000 });
  await key("Enter");
  await key("Escape");
  await p.evaluate(() => window.reply());
  assert.equal(await p.locator("#inputs-pop.on").count(), 0);
  await key("Enter");
  await p.evaluate(() => window.reply());
  assert.deepEqual(await p.locator("#inputs-pop.on .grow b").allTextContents(), ["HDMI 1", "HDMI 3"]);
  assert.deepEqual(await p.evaluate(() => window.sent), []);
  await key("ArrowDown");
  await key("Enter");
  assert.deepEqual(await p.evaluate(() => window.sent), [["/api/input", { tv: "bedroom", id: "sample/HW7", name: "HDMI 3" }]]);
  assert.deepEqual(errors, []);
  console.log("Bedroom hours, TV isolation, wake, timer, wallpaper and input menu passed");
} finally { await browser.close(); }
