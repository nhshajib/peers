// Screenshot every design mockup: phone pages at 390px, instructor/desktop at 1440px.
// Usage: node scripts/shoot-designs.mjs <outDir> [scale]
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_PATH ?? "playwright");
import { readdirSync, statSync, mkdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve("design");
const out = path.resolve(process.argv[2] ?? "design-shots");
const scale = Number(process.argv[3] ?? 1);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors = [];
for (const dir of readdirSync(root)) {
  const full = path.join(root, dir);
  if (!statSync(full).isDirectory()) continue;
  for (const file of readdirSync(full).filter((f) => f.endsWith(".html"))) {
    const desktop = /instructor|desktop/.test(file);
    const page = await browser.newPage({
      viewport: desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
      deviceScaleFactor: scale,
    });
    page.on("console", (m) => m.type() === "error" && errors.push(`${dir}/${file}: ${m.text()}`));
    await page.goto("file://" + path.join(full, file), { waitUntil: "networkidle" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 0) errors.push(`${dir}/${file}: horizontal overflow ${overflow}px`);
    await page.screenshot({ path: path.join(out, `${dir}__${file.replace(".html", "")}.png`), fullPage: true });
    await page.close();
  }
}
await browser.close();
console.log(errors.length ? errors.join("\n") : "no console errors or overflow");
