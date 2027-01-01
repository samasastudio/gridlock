#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

function parseArgs(argv) {
  const parsed = {
    url: "http://127.0.0.1:6006",
    story: "",
    mode: "",
    allowMotion: false,
    outDir: join(homedir(), ".cache", "gridlock-screenshots"),
  };

  for (const arg of argv) {
    if (arg.startsWith("--url=")) {
      parsed.url = arg.slice("--url=".length);
    } else if (arg.startsWith("--story=")) {
      parsed.story = arg.slice("--story=".length);
    } else if (arg.startsWith("--mode=")) {
      const value = arg.slice("--mode=".length);
      if (value === "operate" || value === "editorial") {
        parsed.mode = value;
      }
    } else if (arg === "--allow-motion") {
      parsed.allowMotion = true;
    } else if (arg.startsWith("--out=")) {
      parsed.outDir = resolve(arg.slice("--out=".length));
    }
  }

  return parsed;
}

function findPlaywrightCoreEntry() {
  const home = homedir();
  const candidates = [];

  if (process.env.PLAYWRIGHT_CORE_PATH) {
    candidates.push(process.env.PLAYWRIGHT_CORE_PATH);
  }

  const projectsCache = join(home, ".cache", "projects");
  if (existsSync(projectsCache)) {
    for (const entry of readdirSync(projectsCache)) {
      if (!entry.startsWith("ui-climb-")) continue;
      candidates.push(
        join(projectsCache, entry, "deps", "node_modules", "playwright-core", "index.mjs")
      );
      candidates.push(
        join(projectsCache, entry, "deps", "node_modules", "playwright-core", "index.js")
      );
    }
  }

  candidates.push(join(home, "samasastudio", "saj-agy-toolkit", "tools", "ui-climb", "node_modules", "playwright-core", "index.mjs"));
  candidates.push(join(home, "samasastudio", "saj-agy-toolkit", "tools", "ui-climb", "node_modules", "playwright-core", "index.js"));
  candidates.push(resolve(process.cwd(), "../saj-agy-toolkit/tools/ui-climb/node_modules/playwright-core/index.mjs"));
  candidates.push(resolve(process.cwd(), "../saj-agy-toolkit/tools/ui-climb/node_modules/playwright-core/index.js"));
  candidates.push(join(process.cwd(), "node_modules", "playwright-core", "index.mjs"));
  candidates.push(join(process.cwd(), "node_modules", "playwright-core", "index.js"));

  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function findChromeExecutable() {
  const home = homedir();
  const candidates = [];

  if (process.env.CHROME_EXECUTABLE_PATH) {
    candidates.push(process.env.CHROME_EXECUTABLE_PATH);
  }

  const puppeteerChromeDir = join(home, ".cache", "puppeteer", "chrome");
  if (existsSync(puppeteerChromeDir)) {
    const versions = readdirSync(puppeteerChromeDir).sort().reverse();
    for (const version of versions) {
      candidates.push(join(puppeteerChromeDir, version, "chrome-linux64", "chrome"));
    }
  }

  candidates.push("/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome");
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

async function main() {
  const { url, story, mode, allowMotion, outDir } = parseArgs(process.argv.slice(2));
  const playwrightEntry = findPlaywrightCoreEntry();
  if (!playwrightEntry) {
    console.error(
      "Could not locate playwright-core. Set PLAYWRIGHT_CORE_PATH or install ui-climb deps in ~/.cache/projects/ui-climb-*/deps/."
    );
    process.exit(1);
  }

  const chromePath = findChromeExecutable();
  if (!chromePath) {
    console.error(
      "Could not locate a Chrome/Chromium binary. Set CHROME_EXECUTABLE_PATH or install Puppeteer Chrome in ~/.cache/puppeteer/chrome/."
    );
    process.exit(1);
  }

  const playwrightModule = await import(pathToFileURL(playwrightEntry).href);
  const chromium = playwrightModule.chromium ?? playwrightModule.default?.chromium;
  if (!chromium) {
    console.error(`Loaded ${playwrightEntry}, but chromium launcher was missing.`);
    process.exit(1);
  }

  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  const shots = [
    { name: "desktop-diurnal-1280.png", width: 1280, height: 900, theme: "diurnal" },
    { name: "desktop-nocturnal-1280.png", width: 1280, height: 900, theme: "nocturnal" },
    { name: "narrow-diurnal-680.png", width: 680, height: 900, theme: "diurnal" },
    { name: "mobile-diurnal-320.png", width: 320, height: 900, theme: "diurnal" },
  ];

  try {
    const page = await browser.newPage();
    if (!allowMotion) {
      await page.emulateMedia({ reducedMotion: "reduce" });
    }
    for (const shot of shots) {
      await page.setViewportSize({ width: shot.width, height: shot.height });
      const targetUrl = new URL(url);
      targetUrl.searchParams.set("theme", shot.theme);
      if (story) {
        targetUrl.searchParams.set("story", story);
      }
      if (mode) {
        targetUrl.searchParams.set("mode", mode);
      }
      await page.goto(targetUrl.toString(), { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        await document.fonts?.ready;
      });
      const outPath = join(outDir, shot.name);
      await page.screenshot({ path: outPath, fullPage: true });
      console.log(outPath);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
