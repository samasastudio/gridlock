import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import {
  RunRecordSchema,
  RunSpanSchema,
  RunStageSchema,
} from "../src/index.ts";
import {
  BANNED_GLOSSARY_TERMS,
  MAX_CORE_TS_LINES,
  MAX_PR_CHANGED_LINES,
  MAX_TSX_LINES,
  NON_LINTABLE_GLOSSARY_WORDS,
  PR_WARN_CHANGED_LINES,
  checkPullRequestDiffSize,
  evaluatePullRequestLineBudget,
  evaluatePullRequestLineBudgetWarning,
  evaluateSourceFileLintRules,
  evaluateUnusedModuleExports,
  parseGlossaryAvoidTerms,
} from "../../../scripts/lint-checks.mjs";
import { evaluateProgramTypeHygiene } from "../../../scripts/type-hygiene.mjs";

describe("Repository Guardrails: RunStageSchema & Unused Slice Exports (Issue #27 & #35 Retros)", () => {
  test("RunStageSchema, RunRecordSchema, and RunSpanSchema reject non-canonical stage strings", () => {
    for (const stage of [
      "tdlr_ingest",
      "tdlr_discovery_sweep",
      "repair_agent",
      "painter_bootstrap",
      "painter_milestone_gate",
      "painter_milestone_delta",
      "painter_branch_timeline",
    ]) {
      assert.equal(RunStageSchema.safeParse(stage).success, true);
    }
    assert.equal(RunStageSchema.safeParse("out_of_band_repair_agent").success, false);
    assert.equal(RunStageSchema.safeParse("tdlr_filing_ingest").success, false);

    assert.equal(
      RunRecordSchema.safeParse({
        runId: "run_bad_stage",
        stage: "out_of_band_repair_agent",
        execution_mode: "agentic",
        status: "agentic_completed",
        durationMs: 100,
        rawByteLength: 0,
        tokensUsed: 390,
        naiveTokensAvoided: 0,
        estimatedCostSavedUsd: 0,
        recordedAt: "2026-10-27T14:00:00.000Z",
        expiresAt: null,
      }).success,
      false
    );

    assert.equal(
      RunSpanSchema.safeParse({
        traceId: "a".repeat(32),
        spanId: "b".repeat(16),
        stage: "tdlr_filing_ingest",
        execution_mode: "deterministic",
        status: "ingested",
        durationMs: 12,
        tokensUsed: 0,
        naiveTokensAvoided: 250,
        startedAt: "2026-10-27T14:00:00.000Z",
        endedAt: "2026-10-27T14:00:00.012Z",
      }).success,
      false
    );
  });

  test("evaluateUnusedModuleExports flags orphan exports, type-only masks, and non-barrel re-exports while permitting barrel & directory-index callers", () => {
    const violations = evaluateUnusedModuleExports([
      {
        relPath: "packages/widgets/src/DossierPrimitives.tsx",
        content: [
          "export const EDITORIAL_EASE = [0.22, 1, 0.36, 1] as const;",
          "export const EDITORIAL_TRANSITION = { duration: 0.72, ease: EDITORIAL_EASE };",
          "export const CALM_FADE_TRANSITION = { duration: 0.36, ease: EDITORIAL_EASE };",
          "export const TypeMasked = 1; export type TypeMasked = number;",
          "export const ReExportedOrphan = 2;",
          "export function DossierNumber() { return CALM_FADE_TRANSITION.duration; }",
        ].join("\n"),
      },
      {
        relPath: "packages/widgets/src/sub/index.ts",
        content: "export const SubIndexHelper = 42;",
      },
      {
        relPath: "packages/widgets/src/RepairChangelogTimeline.tsx",
        content: [
          'import { EDITORIAL_EASE, type TypeMasked } from "./DossierPrimitives.tsx";',
          'import { SubIndexHelper } from "./sub";',
          'export { ReExportedOrphan } from "./DossierPrimitives.tsx";',
          "export function Timeline(x: TypeMasked) { return EDITORIAL_EASE.length + SubIndexHelper + x; }",
        ].join("\n"),
      },
      {
        relPath: "packages/widgets/src/index.ts",
        content:
          'export { DossierNumber } from "./DossierPrimitives.tsx";\nexport { Timeline } from "./RepairChangelogTimeline.tsx";',
      },
    ]);

    assert.equal(violations.length, 4);
    assert.ok(violations.some((v) => v.includes('"EDITORIAL_TRANSITION"')));
    assert.ok(violations.some((v) => v.includes('"CALM_FADE_TRANSITION"')));
    assert.ok(violations.some((v) => v.includes('"TypeMasked"')));
    assert.ok(violations.some((v) => v.includes('RepairChangelogTimeline.tsx: Unused module export "ReExportedOrphan"')));
  });

  test("evaluateSourceFileLintRules enforces non-mutative control flow (let, for, while, .forEach) in widgets and core while permitting const, .map, and recursion", () => {
    const widgetViolations = evaluateSourceFileLintRules(
      "packages/widgets/src/Example.tsx",
      [
        "export function Example(items: readonly string[]) {",
        "  let current = items[0];",
        "  for (const item of items) { void item; }",
        "  while (current) { break; }",
        "  items.forEach((item) => { void item; });",
        "  return null;",
        "}",
      ].join("\n")
    );

    assert.equal(widgetViolations.length, 4);
    assert.ok(widgetViolations.some((v) => v.includes("Avoid mutable `let`")));
    assert.ok(widgetViolations.some((v) => v.includes("Avoid imperative `for (...)`")));
    assert.ok(widgetViolations.some((v) => v.includes("Avoid imperative `while (...)`")));
    assert.ok(widgetViolations.some((v) => v.includes("Avoid side-effecting `.forEach(...)`")));

    const coreWhileViolations = evaluateSourceFileLintRules(
      "packages/core/src/use-cases/example.ts",
      [
        "export function walk(depth: number): number {",
        "  while (depth > 0) { return depth - 1; }",
        "  return 0;",
        "}",
      ].join("\n")
    );

    assert.equal(coreWhileViolations.length, 1);
    assert.ok(coreWhileViolations[0]?.includes("Avoid imperative `while (...)`"));

    const cleanWidgetSource = [
      "// let / for (x) / while (y) / items.forEach() in comments or strings are ignored",
      'const label = "while (active) { let count = 0; items.forEach(fn); }";',
      "export function walkSteps(steps: readonly string[], index = 0): string[] {",
      "  if (index >= steps.length) return [];",
      "  const head = steps.slice(index, index + 1).map((step) => `${label}:${step}`);",
      "  return [...head, ...walkSteps(steps, index + 1)];",
      "}",
    ].join("\n");

    assert.deepEqual(
      evaluateSourceFileLintRules("packages/widgets/src/Example.tsx", cleanWidgetSource),
      []
    );
    assert.deepEqual(
      evaluateSourceFileLintRules("packages/core/src/use-cases/example.ts", cleanWidgetSource),
      []
    );
  });

  test("evaluateSourceFileLintRules enforces Gemini v1, Motion/Motion+, withWidgetDom SSR, and @ts-ignore guardrails", () => {
    const coreViolations = evaluateSourceFileLintRules(
      "packages/core/src/adapters/bad-gemini.ts",
      [
        'import { GoogleGenerativeAI } from "@google/generative-ai";',
        "// @ts-ignore legacy shim",
        'export const model = "gemini-2.5-flash";',
        "export function call(client: { models: { generateContent: () => void } }) {",
        "  void GoogleGenerativeAI;",
        "  return client.models.generateContent();",
        "}",
      ].join("\n")
    );
    assert.ok(coreViolations.some((v) => v.includes('"@google/generative-ai"')));
    assert.ok(coreViolations.some((v) => v.includes("@ts-ignore")));
    assert.ok(coreViolations.some((v) => v.includes("Deprecated Gemini model ID")));
    assert.ok(coreViolations.some((v) => v.includes("models.generateContent")));

    const widgetViolations = evaluateSourceFileLintRules(
      "packages/widgets/src/BadMotion.tsx",
      [
        'import { motion, useReducedMotion } from "framer-motion";',
        "export function BadMotion() {",
        "  const reduced = useReducedMotion();",
        "  return reduced ? null : motion;",
        "}",
      ].join("\n")
    );
    assert.ok(widgetViolations.some((v) => v.includes('"framer-motion"')));
    assert.ok(widgetViolations.some((v) => v.includes("MotionConfig")));

    const ssrConflict = evaluateSourceFileLintRules(
      "packages/widgets/test/bad-dom-ssr.test.tsx",
      [
        'import { renderToReadableStream } from "react-dom/server";',
        'import { withWidgetDom } from "./helpers/dom-harness.ts";',
        "export const run = () => [withWidgetDom, renderToReadableStream];",
      ].join("\n")
    );
    assert.ok(ssrConflict.some((v) => v.includes("renderToStaticMarkup")));

    const pureSsrTest = evaluateSourceFileLintRules(
      "packages/widgets/test/pure-ssr.test.tsx",
      [
        'import { renderToReadableStream } from "react-dom/server";',
        "export const run = () => renderToReadableStream;",
      ].join("\n")
    );
    assert.deepEqual(pureSsrTest, []);
  });

  test("evaluatePullRequestLineBudget enforces the 800-line PR cap", () => {
    assert.equal(MAX_PR_CHANGED_LINES, 800);
    assert.deepEqual(
      evaluatePullRequestLineBudget({ insertions: 700, deletions: 100, baseRef: "origin/main" }),
      []
    );
    const over = evaluatePullRequestLineBudget({
      insertions: 701,
      deletions: 100,
      baseRef: "origin/main",
      headRef: "WORKTREE",
    });
    assert.equal(over.length, 1);
    assert.ok(over[0]?.includes("801 changed lines"));
    assert.ok(over[0]?.includes("<= 800-line budget"));
  });

  test("checkPullRequestDiffSize uses rename detection (-M20%) so renamed files count only edited lines", () => {
    const tempRepo = mkdtempSync(join(tmpdir(), "gridlock-pr-size-"));
    try {
      const runGit = (args: string[]) =>
        execFileSync("git", args, { cwd: tempRepo, encoding: "utf-8" });
      runGit(["init", "-q"]);
      runGit(["config", "user.email", "test@gridlock.local"]);
      runGit(["config", "user.name", "Gridlock Test"]);

      const originalLines = Array.from(
        { length: 40 },
        (_, i) => `export const value_${i} = ${i < 24 ? `"old_name_${i}"` : i};`
      );
      writeFileSync(join(tempRepo, "old-module.ts"), `${originalLines.join("\n")}\n`, "utf-8");
      runGit(["add", "old-module.ts"]);
      runGit(["commit", "-q", "-m", "base"]);
      const baseSha = runGit(["rev-parse", "HEAD"]).trim();

      const renamedLines = originalLines.map((line) => line.replace("old_name_", "new_name_"));
      runGit(["mv", "old-module.ts", "new-module.ts"]);
      writeFileSync(join(tempRepo, "new-module.ts"), `${renamedLines.join("\n")}\n`, "utf-8");
      runGit(["add", "new-module.ts"]);
      runGit(["commit", "-q", "-m", "rename with edits"]);

      const result = checkPullRequestDiffSize(tempRepo, {
        baseRef: baseSha,
        headRef: "HEAD",
      });
      assert.deepEqual(result.violations, []);
      assert.equal(result.insertions, 24);
      assert.equal(result.deletions, 24);
    } finally {
      rmSync(tempRepo, { recursive: true, force: true });
    }
  });

  test("checkPullRequestDiffSize excludes pure whole-file deletions (>800 lines) in committed and --working-tree diffs while reporting deleted counts", () => {
    const tempRepo = mkdtempSync(join(tmpdir(), "gridlock-pr-size-delete-"));
    try {
      const runGit = (args: string[]) =>
        execFileSync("git", args, { cwd: tempRepo, encoding: "utf-8" });
      runGit(["init", "-b", "main"]);
      runGit(["config", "user.email", "test@gridlock.local"]);
      runGit(["config", "user.name", "Gridlock Test"]);

      const deadFileLines = Array.from(
        { length: 900 },
        (_, i) => `export const dead_${i} = ${i};`
      );
      writeFileSync(
        join(tempRepo, "dead-module.ts"),
        `${deadFileLines.join("\n")}\n`,
        "utf-8"
      );
      runGit(["add", "dead-module.ts"]);
      runGit(["commit", "-q", "-m", "base"]);
      runGit(["checkout", "-q", "-b", "chore/delete-dead"]);

      runGit(["rm", "-q", "dead-module.ts"]);
      const worktreeResult = checkPullRequestDiffSize(tempRepo, {
        baseRef: "main",
        workingTree: true,
      });
      assert.deepEqual(worktreeResult.violations, []);
      assert.equal(worktreeResult.insertions, 0);
      assert.equal(worktreeResult.deletions, 0);
      assert.equal(worktreeResult.deletedFilesCount, 1);
      assert.equal(worktreeResult.deletedFileLines, 900);

      runGit(["commit", "-q", "-m", "remove dead module"]);
      const committedResult = checkPullRequestDiffSize(tempRepo, {
        baseRef: "main",
        headRef: "HEAD",
      });
      assert.deepEqual(committedResult.violations, []);
      assert.equal(committedResult.insertions, 0);
      assert.equal(committedResult.deletions, 0);
      assert.equal(committedResult.deletedFilesCount, 1);
      assert.equal(committedResult.deletedFileLines, 900);
    } finally {
      rmSync(tempRepo, { recursive: true, force: true });
    }
  });

  test("checkPullRequestDiffSize still rejects >800 partial-file deletions, insertions, untracked files, and renamed edits", () => {
    const tempRepo = mkdtempSync(join(tmpdir(), "gridlock-pr-size-limits-"));
    try {
      const runGit = (args: string[]) =>
        execFileSync("git", args, { cwd: tempRepo, encoding: "utf-8" });
      runGit(["init", "-b", "main"]);
      runGit(["config", "user.email", "test@gridlock.local"]);
      runGit(["config", "user.name", "Gridlock Test"]);

      const baseLines = Array.from(
        { length: 900 },
        (_, i) => `export const row_${i} = ${i};`
      );
      writeFileSync(
        join(tempRepo, "shared.ts"),
        `${baseLines.join("\n")}\n`,
        "utf-8"
      );
      runGit(["add", "shared.ts"]);
      runGit(["commit", "-q", "-m", "base"]);

      // 1. >800 partial-file deletions in a modified file still fail.
      runGit(["checkout", "-q", "-b", "chore/partial-delete", "main"]);
      writeFileSync(
        join(tempRepo, "shared.ts"),
        `${baseLines.slice(0, 50).join("\n")}\n`,
        "utf-8"
      );
      runGit(["add", "shared.ts"]);
      runGit(["commit", "-q", "-m", "partial delete"]);
      const partialRes = checkPullRequestDiffSize(tempRepo, {
        baseRef: "main",
        headRef: "HEAD",
      });
      assert.equal(partialRes.insertions, 0);
      assert.equal(partialRes.deletions, 850);
      assert.equal(partialRes.deletedFilesCount, 0);
      assert.equal(partialRes.deletedFileLines, 0);
      assert.equal(partialRes.violations.length, 1);

      // 2. >800 insertions (committed and untracked --working-tree) still fail.
      runGit(["checkout", "-q", "-b", "chore/large-insert", "main"]);
      const addedLines = Array.from(
        { length: 801 },
        (_, i) => `export const added_${i} = ${i};`
      );
      writeFileSync(
        join(tempRepo, "untracked.ts"),
        `${addedLines.join("\n")}\n`,
        "utf-8"
      );
      const untrackedRes = checkPullRequestDiffSize(tempRepo, {
        baseRef: "main",
        workingTree: true,
      });
      assert.equal(untrackedRes.insertions, 801);
      assert.equal(untrackedRes.deletions, 0);
      assert.equal(untrackedRes.violations.length, 1);
      runGit(["add", "untracked.ts"]);
      runGit(["commit", "-q", "-m", "large insert"]);
      const insertRes = checkPullRequestDiffSize(tempRepo, {
        baseRef: "main",
        headRef: "HEAD",
      });
      assert.equal(insertRes.insertions, 801);
      assert.equal(insertRes.violations.length, 1);

      // 3. >800 changed lines in a rename (-M20%) still fail.
      runGit(["checkout", "-q", "-b", "chore/large-rename", "main"]);
      const renamedLines = baseLines.map((line, i) =>
        i < 450 ? line.replace("row_", "renamed_row_") : line
      );
      runGit(["mv", "shared.ts", "shared-renamed.ts"]);
      writeFileSync(
        join(tempRepo, "shared-renamed.ts"),
        `${renamedLines.join("\n")}\n`,
        "utf-8"
      );
      runGit(["add", "shared-renamed.ts"]);
      runGit(["commit", "-q", "-m", "large rename"]);
      const renameRes = checkPullRequestDiffSize(tempRepo, {
        baseRef: "main",
        headRef: "HEAD",
      });
      assert.equal(renameRes.insertions, 450);
      assert.equal(renameRes.deletions, 450);
      assert.equal(renameRes.deletedFilesCount, 0);
      assert.equal(renameRes.deletedFileLines, 0);
      assert.equal(renameRes.violations.length, 1);
    } finally {
      rmSync(tempRepo, { recursive: true, force: true });
    }
  });

  test("checkPullRequestDiffSize handles binary whole-file deletions, preserves >700 warning headroom, and logs deleted totals via CLI", () => {
    const tempRepo = mkdtempSync(join(tmpdir(), "gridlock-pr-size-cli-"));
    const lintCliPath = join(process.cwd(), "scripts/lint-checks.mjs");
    try {
      const runGit = (args: string[]) =>
        execFileSync("git", args, { cwd: tempRepo, encoding: "utf-8" });
      runGit(["init", "-b", "main"]);
      runGit(["config", "user.email", "test@gridlock.local"]);
      runGit(["config", "user.name", "Gridlock Test"]);

      const deadLines = Array.from(
        { length: 900 },
        (_, i) => `export const obsolete_${i} = ${i};`
      );
      writeFileSync(
        join(tempRepo, "obsolete.ts"),
        `${deadLines.join("\n")}\n`,
        "utf-8"
      );
      writeFileSync(
        join(tempRepo, "obsolete.bin"),
        new Uint8Array([0, 1, 2, 3, 255, 0, 42])
      );
      runGit(["add", "obsolete.ts", "obsolete.bin"]);
      runGit(["commit", "-q", "-m", "base"]);
      runGit(["checkout", "-q", "-b", "chore/delete-and-warn"]);

      runGit(["rm", "-q", "obsolete.ts", "obsolete.bin"]);
      const warnLines = Array.from(
        { length: 710 },
        (_, i) => `export const kept_${i} = ${i};`
      );
      writeFileSync(
        join(tempRepo, "kept.ts"),
        `${warnLines.join("\n")}\n`,
        "utf-8"
      );
      runGit(["add", "kept.ts"]);
      runGit(["commit", "-q", "-m", "delete files with 710 authored lines"]);

      const okRes = checkPullRequestDiffSize(tempRepo, {
        baseRef: "main",
        headRef: "HEAD",
      });
      assert.deepEqual(okRes.violations, []);
      assert.equal(okRes.insertions, 710);
      assert.equal(okRes.deletions, 0);
      assert.equal(okRes.deletedFilesCount, 2);
      assert.equal(okRes.deletedFileLines, 900);
      const warning = evaluatePullRequestLineBudgetWarning(okRes);
      assert.ok(warning);
      assert.match(warning, /710\/800/);

      const okCli = execFileSync(
        process.execPath,
        [lintCliPath, "--check-pr-size"],
        {
          cwd: tempRepo,
          env: { ...process.env, PR_BASE_REF: "main", PR_HEAD_REF: "HEAD" },
          encoding: "utf-8",
        }
      );
      assert.match(okCli, /710\/800 changed lines/);
      assert.match(okCli, /excluded 2 deleted whole files \(-900 lines\)/);

      const extraLines = Array.from(
        { length: 100 },
        (_, i) => `export const extra_${i} = ${i};`
      );
      writeFileSync(
        join(tempRepo, "extra.ts"),
        `${extraLines.join("\n")}\n`,
        "utf-8"
      );
      runGit(["add", "extra.ts"]);
      runGit(["commit", "-q", "-m", "push authored lines over 800"]);

      assert.throws(
        () =>
          execFileSync(process.execPath, [lintCliPath, "--check-pr-size"], {
            cwd: tempRepo,
            env: { ...process.env, PR_BASE_REF: "main", PR_HEAD_REF: "HEAD" },
            encoding: "utf-8",
            stdio: ["ignore", "pipe", "pipe"],
          }),
        (err: unknown) => {
          const stderr =
            typeof err === "object" && err !== null && "stderr" in err
              ? String(err.stderr)
              : "";
          assert.match(stderr, /810 changed lines/);
          assert.match(stderr, /excluded 2 deleted whole files \(-900 lines\)/);
          return true;
        }
      );
    } finally {
      rmSync(tempRepo, { recursive: true, force: true });
    }
  });

  test("evaluateSourceFileLintRules enforces 400-line core and 280-line widget component budgets while keeping inward layer checks", () => {
    assert.equal(MAX_CORE_TS_LINES, 400);
    assert.equal(MAX_TSX_LINES, 280);

    const coreAtCap = Array.from({ length: 400 }, () => "export const x = 1;").join("\n");
    const coreOverCap = Array.from({ length: 401 }, () => "export const x = 1;").join("\n");
    assert.deepEqual(
      evaluateSourceFileLintRules("packages/core/src/use-cases/at-cap.ts", coreAtCap),
      []
    );
    const coreOverViolations = evaluateSourceFileLintRules(
      "packages/core/src/use-cases/over-cap.ts",
      coreOverCap
    );
    assert.equal(coreOverViolations.length, 1);
    assert.ok(coreOverViolations[0]?.includes("exceeds 400-line core module budget"));

    const tsxAtCap = Array.from({ length: 280 }, () => "export const y = 1;").join("\n");
    const tsxOverCap = Array.from({ length: 281 }, () => "export const y = 1;").join("\n");
    assert.deepEqual(
      evaluateSourceFileLintRules("packages/widgets/src/AtCap.tsx", tsxAtCap),
      []
    );
    const tsxOverViolations = evaluateSourceFileLintRules(
      "packages/widgets/src/OverCap.tsx",
      tsxOverCap
    );
    assert.equal(tsxOverViolations.length, 1);
    assert.ok(tsxOverViolations[0]?.includes("exceeds 280-line component budget"));

    const upwardViolations = evaluateSourceFileLintRules(
      "packages/core/src/use-cases/bad-layer.ts",
      'import { defaultPageLoader } from "../adapters/http-loaders.ts";\nexport const x = defaultPageLoader;'
    );
    assert.ok(upwardViolations.some((v) => v.includes("use-cases/ must not import from outer adapters/")));
  });

  test("evaluateProgramTypeHygiene flags explicit and inherent any leaks", () => {
    const virtualFile = "/repo/packages/core/src/use-cases/leaky.ts";
    const leakySource = [
      "export function parseThing(raw: unknown, p: Promise<void>): unknown {",
      "  const explicit: any = raw;",
      "  const parsed = JSON.parse('{}');",
      "  void p.catch((err) => err);",
      "  const mapped = Array.isArray(raw) ? raw.map((item) => item) : [];",
      "  return parsed ?? explicit ?? mapped;",
      "}",
    ].join("\n");
    const compilerOptions: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      noEmit: true,
    };
    const defaultHost = ts.createCompilerHost(compilerOptions);
    const host: ts.CompilerHost = {
      ...defaultHost,
      fileExists: (f) => f === virtualFile || defaultHost.fileExists(f),
      readFile: (f) => (f === virtualFile ? leakySource : defaultHost.readFile(f)),
      getSourceFile: (f, langVersion) =>
        f === virtualFile
          ? ts.createSourceFile(f, leakySource, langVersion)
          : defaultHost.getSourceFile(f, langVersion),
    };
    const program = ts.createProgram([virtualFile], compilerOptions, host);
    const violations = evaluateProgramTypeHygiene(program, "/repo");

    assert.ok(violations.some((v) => v.includes("explicit any")));
    assert.ok(violations.some((v) => v.includes('variable "parsed"')));
    assert.ok(violations.some((v) => v.includes('parameter "err"')));
    assert.ok(violations.some((v) => v.includes('parameter "item"')));
  });

  test("BANNED_GLOSSARY_TERMS stays synced with GLOSSARY.md and rejects retired terms and schema key stems", () => {
    const repoRoot = process.cwd();
    const glossaryMarkdown = readFileSync(join(repoRoot, "GLOSSARY.md"), "utf-8");
    const parsedEntries = parseGlossaryAvoidTerms(glossaryMarkdown);
    assert.ok(parsedEntries.length >= 30);

    for (const entry of parsedEntries) {
      const normalized = entry.term.toLowerCase();
      const isExcluded = NON_LINTABLE_GLOSSARY_WORDS.has(normalized);
      const isActive = BANNED_GLOSSARY_TERMS.some(
        (banned) =>
          banned.pattern.test(entry.term) && banned.useInstead === entry.useInstead
      );
      assert.equal(
        isActive,
        !isExcluded,
        `GLOSSARY.md _Avoid_ term "${entry.term}" -> "${entry.useInstead}" out of sync with BANNED_GLOSSARY_TERMS`
      );
    }

    const retiredSamples = [
      ["Source", "Artifact"].join(" "),
      ["Efficiency", "Ledger"].join(" "),
      ["tele", "metry"].join(""),
      ["Visual", "Plate"].join(" "),
      ["lin", "eage"].join(""),
    ];
    for (const sample of retiredSamples) {
      const violations = evaluateSourceFileLintRules(
        "packages/core/src/use-cases/sample.ts",
        `// ${sample}\nexport const ok = 1;`
      );
      assert.ok(
        violations.some((v) => v.includes("Banned GLOSSARY.md term")),
        `Expected lint to reject retired glossary term "${sample}"`
      );
    }

    const retiredStemViolations = evaluateSourceFileLintRules(
      "packages/core/src/interfaces/sample-models.ts",
      [
        'import { z } from "zod";',
        "export const SampleSchema = z.object({",
        `  ${["ledger", "Id"].join("")}: z.string().min(1),`,
        `  ${["ast", "Node"].join("")}: z.string().min(1),`,
        "});",
      ].join("\n")
    );
    assert.equal(retiredStemViolations.length, 2);
    assert.ok(retiredStemViolations.every((v) => v.includes("Retired glossary stem")));
  });

  test("package.json script test paths exist on disk and lint-checks.mjs keeps type-hygiene lazy for zero-dep CLI flags", () => {
    const repoRoot = process.cwd();
    const pkgRaw: unknown = JSON.parse(
      readFileSync(join(repoRoot, "package.json"), "utf-8")
    );
    const scripts =
      typeof pkgRaw === "object" &&
      pkgRaw !== null &&
      "scripts" in pkgRaw &&
      typeof pkgRaw.scripts === "object" &&
      pkgRaw.scripts !== null
        ? (pkgRaw.scripts as Record<string, unknown>)
        : {};

    const checkedPaths: string[] = [];
    for (const [scriptName, cmd] of Object.entries(scripts)) {
      if (typeof cmd !== "string") continue;
      for (const match of cmd.matchAll(/packages\/[A-Za-z0-9_./-]+\.test\.tsx?/g)) {
        const testRelPath = match[0];
        checkedPaths.push(testRelPath);
        assert.ok(
          existsSync(join(repoRoot, testRelPath)),
          `package.json script "${scriptName}" references missing test file "${testRelPath}"`
        );
      }
    }
    assert.ok(checkedPaths.length >= 2);

    const lintScript = readFileSync(join(repoRoot, "scripts/lint-checks.mjs"), "utf-8");
    assert.equal(
      /^import\s+.*["']\.\/type-hygiene\.mjs["']/m.test(lintScript),
      false,
      "scripts/lint-checks.mjs must lazy-import ./type-hygiene.mjs so --check-branch and --check-pr-size work without node_modules"
    );
  });

  test(".githooks/pre-commit is executable so local commits enforce branch and lint checks", () => {
    const hookStats = statSync(join(process.cwd(), ".githooks/pre-commit"));
    assert.ok(
      (hookStats.mode & 0o111) !== 0,
      ".githooks/pre-commit must have executable permissions (+x)"
    );
  });

  test("evaluateSourceFileLintRules rejects single-line multi-statement arrow blocks while allowing single-statement callbacks", () => {
    const golfed = evaluateSourceFileLintRules(
      "packages/core/test/sample.test.ts",
      [
        "let calls = 0;",
        "const fn = async () => { calls += 1; return calls; };",
      ].join("\n")
    );
    assert.equal(golfed.length, 1);
    assert.ok(golfed[0]?.includes("Avoid line-golfing multiple statements"));

    const singleStatement = evaluateSourceFileLintRules(
      "packages/widgets/src/Sample.tsx",
      "const attach = (node: unknown) => { refs.push(node); };\n"
    );
    assert.equal(singleStatement.length, 0);
  });

  test("checkPullRequestDiffSize --working-tree counts untracked non-ignored files without git add -N", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "gridlock-pr-size-"));
    try {
      execFileSync("git", ["init", "-b", "main"], { cwd: tempDir, stdio: "ignore" });
      execFileSync("git", ["config", "user.name", "Gridlock Test"], {
        cwd: tempDir,
        stdio: "ignore",
      });
      execFileSync("git", ["config", "user.email", "test@gridlock.local"], {
        cwd: tempDir,
        stdio: "ignore",
      });
      writeFileSync(join(tempDir, "README.md"), "hello\n");
      execFileSync("git", ["add", "README.md"], { cwd: tempDir, stdio: "ignore" });
      execFileSync("git", ["commit", "-m", "init"], { cwd: tempDir, stdio: "ignore" });

      writeFileSync(join(tempDir, "new-test.ts"), "line1\nline2\nline3\n");
      const result = checkPullRequestDiffSize(tempDir, {
        baseRef: "main",
        workingTree: true,
      });
      assert.equal(result.insertions, 3);
      assert.equal(result.deletions, 0);
      assert.equal(result.violations.length, 0);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test("retro #84/#85 guardrails catch camelCase glossary terms, unscoped widget CSS fallbacks, use-case HTTP statuses, and low PR headroom", () => {
    const camelViolations = evaluateSourceFileLintRules(
      "packages/core/src/use-cases/new-painter.ts",
      "export const rawLineagePlates: string[] = [];\nexport const validTimelineIllustrations: string[] = [];\n"
    );
    assert.equal(camelViolations.length, 1);
    assert.ok(camelViolations[0]?.includes("Banned GLOSSARY.md term"));

    const cssViolations = evaluateSourceFileLintRules(
      "packages/widgets/src/new-console-styles.ts",
      'export const CSS = "--gridlock-card: var(--card, #fff); --gridlock-muted: var(--muted-foreground, #666); --gridlock-border: var(--border, #ccc);";\n'
    );
    assert.equal(cssViolations.length, 1);
    assert.ok(cssViolations[0]?.includes("Unscoped host CSS variable fallback"));

    const cleanCss = evaluateSourceFileLintRules(
      "packages/widgets/src/new-console-styles.ts",
      'export const CSS = "--gridlock-card: color-mix(in oklab, var(--gridlock-paper) 92%, var(--gridlock-ink));";\n'
    );
    assert.deepEqual(cleanCss, []);

    const httpViolations = evaluateSourceFileLintRules(
      "packages/core/src/use-cases/new-branch.ts",
      'export type BadResult = { ok: false; status: 429; error: "quota" };\n'
    );
    assert.equal(httpViolations.length, 1);
    assert.ok(httpViolations[0]?.includes("map HTTP status codes in controllers/"));

    const cleanUseCase = evaluateSourceFileLintRules(
      "packages/core/src/use-cases/new-branch.ts",
      'export type GoodResult = { ok: false; error: "branch_quota_exceeded" };\n'
    );
    assert.deepEqual(cleanUseCase, []);

    assert.equal(PR_WARN_CHANGED_LINES, 700);
    assert.equal(
      evaluatePullRequestLineBudgetWarning({ insertions: 400, deletions: 300, baseRef: "main" }),
      null
    );
    const warn = evaluatePullRequestLineBudgetWarning({
      insertions: 401,
      deletions: 300,
      baseRef: "main",
      headRef: "WORKTREE",
    });
    assert.ok(warn);
    assert.match(warn, /701\/800/);
    assert.match(warn, /review headroom/);
    assert.equal(
      evaluatePullRequestLineBudgetWarning({ insertions: 500, deletions: 301, baseRef: "main" }),
      null
    );
  });

  test("rejects exported runtime functions in packages/core/src/interfaces/ while allowing Zod schemas and private helpers (Issue #11 Slice 2 Retro)", () => {
    const fnViolations = evaluateSourceFileLintRules(
      "packages/core/src/interfaces/retention-models.ts",
      'export function resolveBucket(uri?: string): string { return uri ?? "gs://a"; }\n'
    );
    assert.equal(fnViolations.length, 1);
    assert.ok(fnViolations[0]?.includes("interfaces/ must only export Zod schemas"));

    const arrowViolations = evaluateSourceFileLintRules(
      "packages/core/src/interfaces/retention-models.ts",
      'export const resolveBucket = (uri?: string): string => uri ?? "gs://a";\n'
    );
    assert.equal(arrowViolations.length, 1);
    assert.ok(arrowViolations[0]?.includes("interfaces/ must only export Zod schemas"));

    const validInterfaces = evaluateSourceFileLintRules(
      "packages/core/src/interfaces/retention-models.ts",
      'import { z } from "zod";\nfunction buildSchema() { return z.string(); }\nexport const BucketSchema = buildSchema();\n'
    );
    assert.deepEqual(validInterfaces, []);
  });

  test("rejects standalone void <ident>; unused-local silencers while allowing void promiseCall() (Issue #11 Slice 3 Retro)", () => {
    const silenced = evaluateSourceFileLintRules(
      "packages/core/src/adapters/sample-adapter.ts",
      "export function make(bucket: unknown) {\n  void bucket;\n  return {};\n}\n"
    );
    assert.equal(silenced.length, 1);
    assert.ok(silenced[0]?.includes("Unused-local silencer"));

    const fireAndForget = evaluateSourceFileLintRules(
      "packages/core/src/controllers/sample-server.ts",
      "export function handle(run: () => Promise<void>) {\n  void run().catch(() => {});\n}\n"
    );
    assert.deepEqual(fireAndForget, []);
  });

  test("rejects single-line multi-declaration CSS in new widget style modules and merged && assertions in new tests (Wave 5.5 Retro)", () => {
    const singleLineCss = evaluateSourceFileLintRules(
      "packages/widgets/src/new-card-styles.ts",
      "export const CSS = `\n.card { display: flex; gap: 1rem; }\n`;\n"
    );
    assert.equal(singleLineCss.length, 1);
    assert.match(singleLineCss[0] ?? "", /single-line multi-declaration CSS/);

    const multiLineCss = evaluateSourceFileLintRules(
      "packages/widgets/src/new-card-styles.ts",
      "export const CSS = `\n.card {\n  display: flex;\n  gap: 1rem;\n}\n`;\n"
    );
    assert.deepEqual(multiLineCss, []);

    const mergedAssert = evaluateSourceFileLintRules(
      "packages/widgets/test/new-card.test.tsx",
      "assert.ok(card && card.textContent?.includes('ok'));\n"
    );
    assert.equal(mergedAssert.length, 1);
    assert.match(mergedAssert[0] ?? "", /Avoid merging multiple test assertions/);

    const splitAssert = evaluateSourceFileLintRules(
      "packages/widgets/test/new-card.test.tsx",
      "assert.ok(card);\nassert.match(card.textContent ?? '', /ok/);\n"
    );
    assert.deepEqual(splitAssert, []);
  });

  test("rejects bare .dark and nested :where() descendant combinators and hashes relative paths in ensure-ext4-deps.sh (Package A Retro)", () => {
    const bareDark = evaluateSourceFileLintRules(
      "packages/widgets/src/sample-styles.ts",
      "export const CSS = `\n.dark .foo {\n  color: red;\n}\n`;\n"
    );
    assert.equal(bareDark.some((v) => v.includes("Bare `.dark`")), true);

    const nestedDarkWhere = evaluateSourceFileLintRules(
      "packages/widgets/src/sample-styles.ts",
      "export const CSS = `\n:where(.dark .foo) {\n  color: red;\n}\n`;\n"
    );
    assert.equal(nestedDarkWhere.some((v) => v.includes("Descendant combinator inside `:where(...)`")), true);

    const nestedModeWhere = evaluateSourceFileLintRules(
      "packages/widgets/src/sample-styles.ts",
      'export const CSS = `\n:where([data-surface-mode="operate"] .foo) {\n  color: red;\n}\n`;\n'
    );
    assert.equal(nestedModeWhere.some((v) => v.includes("Descendant combinator inside `:where(...)`")), true);

    const safeWhere = evaluateSourceFileLintRules(
      "packages/widgets/src/sample-styles.ts",
      'export const CSS = `\n:where(.dark) :where([data-surface-mode="operate"]) :where(.foo) {\n  color: red;\n}\n`;\n'
    );
    assert.deepEqual(safeWhere, []);

    const ensureScript = readFileSync(
      join(process.cwd(), "scripts", "ensure-ext4-deps.sh"),
      "utf-8"
    );
    assert.match(ensureScript, /path\.relative\(repoRoot,\s*file\)/);
  });
});
