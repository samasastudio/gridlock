import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const WIDGETS_ROOT = join(REPO_ROOT, "packages/widgets");
const DIST_BUNDLE_PATH = join(WIDGETS_ROOT, "dist/index.js");
const DIST_TYPES_DIR = join(WIDGETS_ROOT, "dist/types");

const RETIRED_SYMBOLS = [
  "GridlockConsoleWidget",
  "WorkspaceLayoutRenderer",
  "WorkspaceCardErrorBoundary",
  "ProjectDossierCard",
  "ObservationTimeline",
  "MetricComparisonTable",
  "FrameTimelineScrubber",
  "ConnectorHealthCard",
  "submitInvestigationPlan",
  "buildInvestigatePlanUrl",
  "submitScenarioBranch",
  "buildScenarioBranchUrl",
] as const;

const RETIRED_TYPE_SYMBOLS = [
  "GridlockConsoleWidgetProps",
  "WorkspaceLayoutRendererProps",
  "SubmitInvestigationPlanOptions",
  "SubmitInvestigationPlanResult",
  "SubmitScenarioBranchOptions",
  "SubmitScenarioBranchResult",
] as const;

function collectDtsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) return collectDtsFiles(fullPath);
    return entry.name.endsWith(".d.ts") ? [fullPath] : [];
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

describe("@samasastudio/gridlock-widgets compiled package exports", () => {
  test("package.json declares GitHub Packages metadata, dist entrypoints, and browser-safe deps", () => {
    const raw: unknown = JSON.parse(
      readFileSync(join(WIDGETS_ROOT, "package.json"), "utf-8")
    );
    assert.equal(isRecord(raw), true);
    if (!isRecord(raw)) return;

    assert.equal(raw.main, "./dist/index.js");
    assert.equal(raw.types, "./dist/types/index.d.ts");

    const publishConfig = raw.publishConfig;
    assert.equal(isRecord(publishConfig), true);
    if (isRecord(publishConfig)) {
      assert.equal(publishConfig.registry, "https://npm.pkg.github.com");
    }

    const repository = raw.repository;
    assert.equal(isRecord(repository), true);
    if (isRecord(repository)) {
      assert.equal(repository.url, "https://github.com/samasastudio/gridlock.git");
      assert.equal(repository.directory, "packages/widgets");
    }

    const exportsMap = raw.exports;
    assert.equal(isRecord(exportsMap), true);
    if (isRecord(exportsMap) && isRecord(exportsMap["."])) {
      assert.equal(exportsMap["."].types, "./dist/types/index.d.ts");
      assert.equal(exportsMap["."].import, "./dist/index.js");
      assert.equal(exportsMap["."].default, "./dist/index.js");
    } else {
      assert.fail("Expected package.json exports['.'] object");
    }

    const files = raw.files;
    assert.equal(Array.isArray(files), true);
    if (Array.isArray(files)) {
      assert.equal(files.includes("dist/index.js"), true);
      assert.equal(files.includes("dist/index.js.map"), true);
      assert.equal(files.includes("dist/types"), true);
    }

    const deps = raw.dependencies;
    assert.equal(isRecord(deps), true);
    if (isRecord(deps)) {
      assert.equal("@samasastudio/gridlock-core" in deps, false);
      assert.equal("zod" in deps, true);
      assert.equal("motion" in deps, true);
      assert.equal("motion-plus" in deps, true);
    }

    const peers = raw.peerDependencies;
    assert.equal(isRecord(peers), true);
    if (isRecord(peers)) {
      assert.equal("react" in peers, true);
      assert.equal("react-dom" in peers, true);
    }
  });

  test("compiled dist/index.js exports runtime widgets, enforces bundled Zod schemas, and excludes backend deps", async () => {
    const bundleSource = readFileSync(DIST_BUNDLE_PATH, "utf-8");
    for (const forbidden of [
      "@samasastudio/gridlock-core",
      "node:fs",
      "node:http",
      "@google-cloud/firestore",
      "sharp",
      "tailwindcss",
      "@base-ui",
    ]) {
      assert.equal(
        bundleSource.includes(forbidden),
        false,
        `Expected compiled dist/index.js to exclude "${forbidden}"`
      );
    }

    const imported: unknown = await import(pathToFileURL(DIST_BUNDLE_PATH).href);
    assert.equal(isRecord(imported), true);
    if (!isRecord(imported)) return;

    for (const symbol of [
      "GridlockTimelineWidget",
      "GridlockRepairChangelogWidget",
      "TimelineFrameStage",
      "GRIDLOCK_WIDGET_MANIFEST",
      "formatProjectCitationBadge",
      "fetchFrameTimelineSnapshot",
      "fetchRepairChangelogSnapshot",
      "buildFrameTimelineUrl",
      "buildIllustrationAssetUrl",
      "buildRepairChangelogUrl",
      "DossierStatusBadge",
      "ConnectorStatusBadge",
      "CopyCitationButton",
      "DossierNumber",
      "EDITORIAL_EASE",
      "useIsReducedMotion",
    ]) {
      assert.equal(
        symbol in imported,
        true,
        `Expected compiled dist/index.js to export "${symbol}"`
      );
      assert.notEqual(
        imported[symbol],
        undefined,
        `Expected compiled dist/index.js export "${symbol}" to be defined`
      );
    }

    for (const symbol of RETIRED_SYMBOLS) {
      assert.equal(
        symbol in imported,
        false,
        `Expected compiled dist/index.js to omit retired symbol "${symbol}"`
      );
    }

    const formatBadge = imported.formatProjectCitationBadge;
    assert.equal(typeof formatBadge, "function");
    if (typeof formatBadge !== "function") return;

    const sha256 = "b".repeat(64);
    const badge = formatBadge({
      projectNumber: "TABS2027003697",
      projectName: "Red Oak Data Center Hall A",
      facilityName: "Red Oak Campus",
      ownerName: "Compass Datacenters LLC",
      locationAddress: "1400 Ovilla Rd, Red Oak, TX 75154",
      county: "Ellis",
      estimatedCostUsd: 100_000_000,
      squareFootage: 250_000,
      typeOfWork: "New Construction",
      scopeOfWork: "Data center structural shell.",
      currentStatus: "Project Registered",
      startDate: "2025-01-15",
      completionDate: "2027-06-30",
      latestRawCaptureHash: sha256,
      updatedAt: "2026-10-25T14:00:00.000Z",
    });
    assert.equal(badge, "TABS2027003697 · Ellis County · sha256:bbbbbbbbbbbb");

    assert.throws(
      () => {
        formatBadge({ projectNumber: "BAD" });
      },
      (error: unknown) =>
        error instanceof Error && error.name === "ZodError"
    );
  });

  test("standalone dist/types/*.d.ts declarations have zero core/ts leaks, omit retired symbols, and typecheck an external consumer", () => {
    const dtsFiles = collectDtsFiles(DIST_TYPES_DIR);
    assert.equal(dtsFiles.length > 0, true, "Expected .d.ts files under dist/types");

    for (const dtsPath of dtsFiles) {
      const text = readFileSync(dtsPath, "utf-8");
      for (const forbidden of [
        "@samasastudio/gridlock-core",
        "tailwindcss",
        "@base-ui",
      ]) {
        assert.equal(
          text.includes(forbidden),
          false,
          `Expected ${dtsPath} to exclude "${forbidden}"`
        );
      }
      assert.equal(
        /^\s*(?:import|export)\s+(?!type\b).*["']node:/m.test(text),
        false,
        `Expected ${dtsPath} to exclude runtime node: module specifiers`
      );
      assert.equal(
        /from\s+["']\.[^"']+\.tsx?["']/.test(text),
        false,
        `Expected ${dtsPath} to rewrite relative .ts/.tsx extensions to .js`
      );
    }

    const indexDts = readFileSync(join(DIST_TYPES_DIR, "index.d.ts"), "utf-8");
    for (const retiredSymbol of [...RETIRED_SYMBOLS, ...RETIRED_TYPE_SYMBOLS]) {
      assert.equal(
        new RegExp(`\\b${retiredSymbol}\\b`).test(indexDts),
        false,
        `Expected dist/types/index.d.ts to omit retired symbol "${retiredSymbol}"`
      );
    }

    const tempDir = mkdtempSync(join(tmpdir(), "gridlock-widgets-consumer-"));
    try {
      writeFileSync(
        join(tempDir, "consumer.tsx"),
        [
          'import {',
          '  DossierStatusBadge,',
          '  GridlockTimelineWidget,',
          '  GridlockRepairChangelogWidget,',
          '  type GridlockTimelineWidgetProps,',
          '  type GridlockRepairChangelogWidgetProps,',
          '  type GridlockWidgetDensity,',
          '  type GridlockWidgetTheme,',
          '  type DossierStatusTone,',
          '} from "@samasastudio/gridlock-widgets";',
          "",
          'const theme: GridlockWidgetTheme = "nocturnal";',
          'const density: GridlockWidgetDensity = "compact";',
          'const tone: DossierStatusTone = "milestone";',
          'const timelineProps: GridlockTimelineWidgetProps = { apiBaseUrl: "", theme, density };',
          'const repairProps: GridlockRepairChangelogWidgetProps = { apiBaseUrl: "", theme, density };',
          "",
          "export function Consumer() {",
          "  return (",
          "    <div>",
          '      <DossierStatusBadge tone={tone} label="Verified" />',
          "      <GridlockTimelineWidget {...timelineProps} />",
          "      <GridlockRepairChangelogWidget {...repairProps} />",
          "    </div>",
          "  );",
          "}",
          "",
        ].join("\n")
      );

      writeFileSync(
        join(tempDir, "tsconfig.json"),
        JSON.stringify(
          {
            compilerOptions: {
              target: "ES2020",
              lib: ["ES2020", "DOM", "DOM.Iterable"],
              module: "ESNext",
              moduleResolution: "bundler",
              jsx: "react-jsx",
              strict: true,
              noEmit: true,
              skipLibCheck: true,
              baseUrl: ".",
              paths: {
                "@samasastudio/gridlock-widgets": [
                  join(DIST_TYPES_DIR, "index.d.ts"),
                ],
                react: [join(REPO_ROOT, "node_modules/@types/react/index.d.ts")],
                "react/jsx-runtime": [
                  join(REPO_ROOT, "node_modules/@types/react/jsx-runtime.d.ts"),
                ],
                zod: [join(REPO_ROOT, "node_modules/zod/index.d.ts")],
              },
            },
            include: ["./consumer.tsx"],
          },
          null,
          2
        )
      );

      const tscResult = spawnSync(
        process.execPath,
        [
          join(REPO_ROOT, "node_modules/typescript/bin/tsc"),
          "-p",
          join(tempDir, "tsconfig.json"),
          "--noEmit",
          "--pretty",
          "false",
        ],
        { cwd: REPO_ROOT, encoding: "utf-8" }
      );
      assert.equal(
        tscResult.status,
        0,
        `External consumer typecheck failed:\n${tscResult.stdout}\n${tscResult.stderr}`
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
