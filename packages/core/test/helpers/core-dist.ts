import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

export const REPO_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  ".."
);

export function ensureCoreDistBuilt(): void {
  const distEntry = join(REPO_ROOT, "packages", "core", "dist", "index.js");
  if (existsSync(distEntry)) return;
  const build = spawnSync(
    process.execPath,
    [
      join(REPO_ROOT, "node_modules", "typescript", "bin", "tsc"),
      "-p",
      join(REPO_ROOT, "packages", "core", "tsconfig.json"),
    ],
    { cwd: REPO_ROOT, encoding: "utf-8" }
  );
  assert.equal(
    build.status,
    0,
    `Failed to build packages/core/dist: ${build.stderr}`
  );
}
