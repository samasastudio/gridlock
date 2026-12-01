import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CORE_INTERFACES_SRC = join(REPO_ROOT, "packages/core/src/interfaces");
const CORE_INTERFACES_DIST = join(REPO_ROOT, "packages/core/dist/interfaces");
const WIDGETS_ROOT = join(REPO_ROOT, "packages/widgets");
const WIDGETS_SRC = join(WIDGETS_ROOT, "src");
const WIDGETS_DIST = join(WIDGETS_ROOT, "dist");
const WIDGETS_TSC_OUT = join(WIDGETS_DIST, "tsc");
const WIDGETS_TYPES_OUT = join(WIDGETS_DIST, "types");
const WIDGETS_SCHEMAS_TYPES_OUT = join(WIDGETS_TYPES_OUT, "schemas");

function rewriteDtsImports(source, options) {
  const withoutSourceMap = source.replace(/\n?\/\/# sourceMappingURL=.*$/gm, "");
  const withSchemasRewritten = options.rewriteCoreSchemas
    ? withoutSourceMap.replace(
        /(["'])@samasastudio\/gridlock-core\/schemas\1/g,
        '"./schemas/index.js"'
      )
    : withoutSourceMap;
  const withJsExtensions = withSchemasRewritten.replace(
    /((?:from|import)\s*\(?\s*["'])(\.[^"']+?)\.tsx?(["'])/g,
    "$1$2.js$3"
  );
  return `${withJsExtensions.trimEnd()}\n`;
}

function collectActiveSourceBasenames(srcDir) {
  return new Set(
    readdirSync(srcDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
      .map((entry) => entry.name.replace(/\.tsx?$/, ""))
  );
}

function copyRewrittenDtsDirectory(sourceDir, srcDir, targetDir, options) {
  mkdirSync(targetDir, { recursive: true });
  const activeBasenames = collectActiveSourceBasenames(srcDir);
  const entries = readdirSync(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".d.ts")) continue;
    const baseName = entry.name.slice(0, -".d.ts".length);
    if (!activeBasenames.has(baseName)) continue;
    const raw = readFileSync(join(sourceDir, entry.name), "utf-8");
    writeFileSync(
      join(targetDir, entry.name),
      rewriteDtsImports(raw, options),
      "utf-8"
    );
  }
}

export async function buildWidgetsPackage() {
  rmSync(WIDGETS_DIST, { recursive: true, force: true });
  rmSync(join(WIDGETS_ROOT, "tsconfig.tsbuildinfo"), { force: true });

  const tscResult = spawnSync(
    process.execPath,
    [join(REPO_ROOT, "node_modules/typescript/bin/tsc"), "-b", "--pretty", "false"],
    { cwd: REPO_ROOT, stdio: "inherit" }
  );
  if (tscResult.status !== 0) {
    throw new Error(`tsc -b failed with exit code ${tscResult.status ?? 1}`);
  }

  await esbuild.build({
    entryPoints: [join(WIDGETS_ROOT, "src/index.ts")],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    sourcemap: true,
    outfile: join(WIDGETS_DIST, "index.js"),
    alias: {
      "@samasastudio/gridlock-core/schemas": join(
        REPO_ROOT,
        "packages/core/src/interfaces/index.ts"
      ),
    },
    external: [
      "react",
      "react-dom",
      "react/*",
      "react-dom/*",
      "motion",
      "motion/*",
      "motion-plus",
      "motion-plus/*",
      "zod",
    ],
  });

  copyRewrittenDtsDirectory(
    CORE_INTERFACES_DIST,
    CORE_INTERFACES_SRC,
    WIDGETS_SCHEMAS_TYPES_OUT,
    { rewriteCoreSchemas: false }
  );
  copyRewrittenDtsDirectory(
    WIDGETS_TSC_OUT,
    WIDGETS_SRC,
    WIDGETS_TYPES_OUT,
    { rewriteCoreSchemas: true }
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await buildWidgetsPackage();
}
