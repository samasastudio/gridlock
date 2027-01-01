import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export const NON_LINTABLE_GLOSSARY_WORDS = new Set([
  "site",
  "record",
  "item",
]);

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseGlossaryAvoidTerms(glossaryMarkdown) {
  const entries = [];
  let currentTerm = null;
  for (const line of glossaryMarkdown.split("\n")) {
    const headingMatch = line.match(/^\*\*(.+?)\*\*:/);
    if (headingMatch?.[1]) {
      currentTerm = headingMatch[1].trim();
      continue;
    }
    const avoidMatch = line.match(/^_Avoid_:\s*(.+)$/);
    if (avoidMatch?.[1] && currentTerm) {
      for (const raw of avoidMatch[1].split(",")) {
        const term = raw.trim();
        if (!term) continue;
        entries.push({
          term,
          pattern: new RegExp(`\\b${escapeRegExp(term)}\\b`, "i"),
          useInstead: currentTerm,
        });
      }
    }
  }
  return entries;
}

export function loadBannedGlossaryTerms(repoRoot = REPO_ROOT) {
  const glossaryPath = join(repoRoot, "GLOSSARY.md");
  const glossaryMarkdown = readFileSync(glossaryPath, "utf-8");
  return parseGlossaryAvoidTerms(glossaryMarkdown)
    .filter(({ term }) => !NON_LINTABLE_GLOSSARY_WORDS.has(term.toLowerCase()))
    .map(({ pattern, useInstead }) => ({ pattern, useInstead }));
}

export const BANNED_GLOSSARY_TERMS = loadBannedGlossaryTerms();

export const MAX_TSX_LINES = 280;
export const MAX_CORE_TS_LINES = 400;
export const PR_WARN_CHANGED_LINES = 700;
export const MAX_PR_CHANGED_LINES = 800;
export const ALLOWED_CORE_TOP_DIRS = new Set([
  "interfaces",
  "use-cases",
  "adapters",
  "controllers",
]);

const PUBLIC_PACKAGE_ENTRYPOINTS = new Set([
  "packages/core/src/index.ts",
  "packages/core/src/interfaces/index.ts",
  "packages/widgets/src/index.ts",
]);

const LEGACY_CAMELCASE_GLOSSARY_FILES = new Set([]);

const LEGACY_UNSCOPED_WIDGET_STYLE_FILES = new Set([
  "packages/widgets/src/dossier-styles.ts",
  "packages/widgets/src/timeline-widget-styles.ts",
]);

const LEGACY_SINGLE_LINE_CSS_FILES = new Set([
  "packages/widgets/src/dossier-styles.ts",
  "packages/widgets/src/repair-changelog-styles.ts",
  "packages/widgets/src/timeline-widget-styles.ts",
]);

const LEGACY_MERGED_ASSERTION_FILES = new Set([
  "packages/core/test/artifact-bucket-uri.test.ts",
  "packages/core/test/tdlr-connector.test.ts",
  "packages/widgets/test/repair-changelog-timeline.test.tsx",
  "packages/widgets/test/repair-changelog-widget.test.tsx",
  "packages/widgets/test/timeline-comparison-stage.test.tsx",
  "packages/widgets/test/timeline-frame-stage.test.tsx",
  "packages/widgets/test/timeline-widget-http.test.tsx",
]);

const LEGACY_USE_CASE_HTTP_STATUS_FILES = new Set([
  "packages/core/src/use-cases/preflight-site-access.ts",
]);

const LEGACY_BARREL_HELPER_EXPORTS = new Set([
  "sanitizeLocationAddressPii",
  "sanitizeTextPii",
  "evaluateSandboxReplayGate",
  "isPathAllowedByRobotsTxt",
  "verifySiteAccess",
  "isComputeInfrastructureFiling",
  "parseTdlrCliArgs",
  "parseTdlrFilingHtml",
  "applyConnectorPromotion",
  "applyHealAmortization",
  "calculateEstimatedCostSavedUsd",
  "calculateNaiveTokensAvoided",
  "createCorridorBaseCanvasWebp",
  "isWebpBuffer",
]);

function stripCommentsAndStrings(line) {
  return line
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""')
    .replace(/\/\/.*$/, "");
}

function maskCommentsAndStrings(content) {
  const literals = [];
  const masked = content.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\$]|\$(?!\{))*`/g,
    (token) => {
      if (token.startsWith("/*") || token.startsWith("//")) {
        return token.replace(/[^\n]/g, " ");
      }
      const idx = literals.length;
      literals.push(token.slice(1, -1));
      return `"__LIT_${idx}__"`;
    }
  );
  return { masked, literals };
}

const STATIC_IMPORT_MASKED_RE =
  /(?<![.\w$])import\s+(?:[\w$,*{}\s]*\bfrom\s+)?"__LIT_(\d+)__"/g;
const EXPORT_FROM_MASKED_RE =
  /(?<![.\w$])export\s+(?:type\s+)?(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s+from\s+"__LIT_(\d+)__"/g;
const DYNAMIC_IMPORT_MASKED_RE =
  /(?<![.\w$])import\s*\(\s*"__LIT_(\d+)__"\s*(?:,\s*\{[\s\S]*?\}\s*)?\)/g;

const STATIC_IMPORT_CLAUSE_MASKED_RE =
  /(?<![.\w$])import\s+((?:type\s+)?(?:[A-Za-z_$][\w$]*(?:\s*,\s*(?:\*\s+as\s+[A-Za-z_$][\w$]*|\{[^}]*\}))?|\*\s+as\s+[A-Za-z_$][\w$]*|\{[^}]*\}))\s*from\s+"__LIT_(\d+)__"|(?<![.\w$])import\s+"__LIT_(\d+)__"/g;
const EXPORT_CLAUSE_FROM_MASKED_RE =
  /(?<![.\w$])export\s+((?:type\s+)?(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^}]*\}))\s*from\s+"__LIT_(\d+)__"/g;

function areBracedSpecifiersAllTypeOnly(bracedContent) {
  const items = bracedContent
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return (
    items.length > 0 &&
    items.every((item) => /^type\s+[A-Za-z_$]/.test(item))
  );
}

function isStaticImportClauseTypeOnly(rawClause) {
  const clause = rawClause.trim();
  if (!clause) return false;
  if (/^type(?:\s*\{|\s*\*|\s+[A-Za-z_$][\w$]*)/.test(clause)) {
    return true;
  }
  if (clause.startsWith("{") && clause.endsWith("}")) {
    return areBracedSpecifiersAllTypeOnly(clause.slice(1, -1));
  }
  return false;
}

function isExportFromClauseTypeOnly(rawClause) {
  const clause = rawClause.trim();
  if (/^type\s*(?:\{|\*)/.test(clause)) {
    return true;
  }
  if (clause.startsWith("{") && clause.endsWith("}")) {
    return areBracedSpecifiersAllTypeOnly(clause.slice(1, -1));
  }
  return false;
}

function collectRuntimeModuleEdges(content) {
  const { masked, literals } = maskCommentsAndStrings(content);
  const edges = [];
  for (const match of masked.matchAll(STATIC_IMPORT_CLAUSE_MASKED_RE)) {
    if (match[3] !== undefined) {
      const spec = literals[Number(match[3])];
      if (spec !== undefined) edges.push({ spec, clause: "" });
      continue;
    }
    const clause = match[1] ?? "";
    const spec = literals[Number(match[2])];
    if (spec !== undefined && !isStaticImportClauseTypeOnly(clause)) {
      edges.push({ spec, clause });
    }
  }
  for (const match of masked.matchAll(EXPORT_CLAUSE_FROM_MASKED_RE)) {
    const clause = match[1] ?? "";
    const spec = literals[Number(match[2])];
    if (spec !== undefined && !isExportFromClauseTypeOnly(clause)) {
      edges.push({ spec, clause });
    }
  }
  for (const match of masked.matchAll(DYNAMIC_IMPORT_MASKED_RE)) {
    const spec = literals[Number(match[1])];
    if (spec !== undefined) edges.push({ spec, clause: "*" });
  }
  return edges;
}

function extractRuntimeImportSpecifiers(content) {
  return collectRuntimeModuleEdges(content).map((edge) => edge.spec);
}

function evaluateCsfStoryMetaExports(relPath, content) {
  const { masked } = maskCommentsAndStrings(content);
  if (/\bexcludeStories\s*:/.test(masked)) {
    return [];
  }
  const defaultMatch = masked.match(
    /(?<![.\w$])export\s+default\s+([A-Za-z_$][\w$]*)\b/
  );
  const metaIdent = defaultMatch?.[1];
  if (!metaIdent) return [];

  const escapedIdent = metaIdent.replace(/\$/g, "\\$");
  const namedDeclRe = new RegExp(
    `(?<![.\\w$])export\\s+(?:const|let|var)\\s+${escapedIdent}\\b`
  );
  const namedListRe = new RegExp(
    `(?<![.\\w$])export\\s*\\{[^}]*\\b${escapedIdent}\\b(?!\\s+as\\s+default)[^}]*\\}`
  );
  if (namedDeclRe.test(masked) || namedListRe.test(masked)) {
    return [
      `${relPath}: CSF3 story violation — do not export default Meta "${metaIdent}" as a named export without \`excludeStories\`; Storybook treats every named export as a story (CODING_STANDARDS.md §5)`,
    ];
  }
  return [];
}

function extractImportSpecifiers(content) {
  const { masked, literals } = maskCommentsAndStrings(content);
  const specifiers = [];
  for (const regex of [
    STATIC_IMPORT_MASKED_RE,
    EXPORT_FROM_MASKED_RE,
    DYNAMIC_IMPORT_MASKED_RE,
  ]) {
    for (const match of masked.matchAll(regex)) {
      const spec = literals[Number(match[1])];
      if (spec !== undefined) {
        specifiers.push(spec);
      }
    }
  }
  return specifiers;
}

function targetsCoreHelpers(spec) {
  if (spec.startsWith(".")) {
    return posix
      .normalize(posix.join("packages/core/src", spec))
      .startsWith("packages/core/src/use-cases/helpers/");
  }
  return /(?:^|\/)use-cases\/helpers\//.test(spec);
}

function evaluateBarrelHelperReExports(relPath, content) {
  const violations = [];
  const { masked, literals } = maskCommentsAndStrings(content);

  const checkCanonicalSpecifier = (spec) => {
    if (!spec.startsWith("./use-cases/helpers/")) {
      violations.push(
        `${relPath}: Clean Architecture violation — non-canonical helper specifier "${spec}" is prohibited in root barrel (CODING_STANDARDS.md)`
      );
    }
  };

  const wildcardExportMaskedRe =
    /(?<![.\w$])export\s+(?:type\s+)?\*(?:\s+as\s+[\w$]+)?\s+from\s+"__LIT_(\d+)__"/g;
  for (const regex of [
    STATIC_IMPORT_MASKED_RE,
    DYNAMIC_IMPORT_MASKED_RE,
    wildcardExportMaskedRe,
  ]) {
    for (const match of masked.matchAll(regex)) {
      const spec = literals[Number(match[1])];
      if (spec === undefined || !targetsCoreHelpers(spec)) continue;
      checkCanonicalSpecifier(spec);
      violations.push(
        `${relPath}: Clean Architecture violation — importing or wildcard re-exporting internal use-cases/helpers/ ("${spec}") is prohibited in root barrel (CODING_STANDARDS.md)`
      );
    }
  }

  const namedExportMaskedRe =
    /(?<![.\w$])export\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"__LIT_(\d+)__"/g;
  for (const match of masked.matchAll(namedExportMaskedRe)) {
    const spec = literals[Number(match[2])];
    if (spec === undefined || !targetsCoreHelpers(spec)) continue;
    checkCanonicalSpecifier(spec);
    const rawList = match[1] ?? "";
    for (const rawItem of rawList.split(",")) {
      const cleaned = rawItem.replace(/^\s*type\s+/, "").trim();
      if (!cleaned) continue;
      if (/\s+as\s+/.test(cleaned) || !LEGACY_BARREL_HELPER_EXPORTS.has(cleaned)) {
        violations.push(
          `${relPath}: Clean Architecture violation — do not export internal use-cases/helpers/ symbol "${cleaned}" at the root barrel seam; expose a caller-facing use-cases/ entrypoint instead (CODING_STANDARDS.md)`
        );
      }
    }
  }
  return violations;
}

function classifyCoreLayer(normalizedSubPath) {
  if (normalizedSubPath === "index.ts" || normalizedSubPath === "index.js") {
    return "root-barrel";
  }
  if (normalizedSubPath.startsWith("use-cases/helpers/")) {
    return "use-cases/helpers";
  }
  const topSegment = normalizedSubPath.split("/")[0] ?? "";
  if (ALLOWED_CORE_TOP_DIRS.has(topSegment)) {
    return topSegment;
  }
  return "outside";
}

export function evaluateSourceFileLintRules(relPathRaw, content) {
  const relPath = relPathRaw.replace(/\\/g, "/");
  const lines = content.split("\n");
  const violations = [];

  if (relPath.endsWith(".tsx") && lines.length > MAX_TSX_LINES) {
    violations.push(
      `${relPath}: ${lines.length} lines exceeds ${MAX_TSX_LINES}-line component budget (CODING_STANDARDS.md)`
    );
  }

  if (/^packages\/widgets\/(?:src|stories)\/.+\.(?:ts|tsx)$/.test(relPath)) {
    for (const spec of extractRuntimeImportSpecifiers(content)) {
      if (spec.startsWith("node:")) {
        violations.push(
          `${relPath}: Browser boundary violation — runtime import of "${spec}" is prohibited in packages/widgets (CODING_STANDARDS.md §5)`
        );
        continue;
      }
      const resolvedRel = spec.startsWith(".")
        ? posix.normalize(posix.join(posix.dirname(relPath), spec))
        : "";
      if (
        spec === "@samasastudio/gridlock-core" ||
        resolvedRel.startsWith("packages/core/")
      ) {
        violations.push(
          `${relPath}: Browser boundary violation — import browser-safe schemas from "@samasastudio/gridlock-core/schemas" (or use \`import type\`), not Node server barrel "${spec}" (CODING_STANDARDS.md §5)`
        );
      }
    }
    if (/^packages\/widgets\/stories\/.+\.stories\.tsx$/.test(relPath)) {
      violations.push(...evaluateCsfStoryMetaExports(relPath, content));
    }
  }

  if (/^packages\/[^/]+\/test\/.+\.(?:ts|tsx)$/.test(relPath)) {
    for (const spec of extractImportSpecifiers(content)) {
      if (/^@samasastudio\/gridlock-[^/]+\/.+/.test(spec)) {
        violations.push(
          `${relPath}: Seam testing violation — tests must import through the public package barrel, not subpath "${spec}" (CODING_STANDARDS.md)`
        );
        continue;
      }
      if (!spec.startsWith(".")) continue;
      const resolved = posix.normalize(posix.join(posix.dirname(relPath), spec));
      if (
        /^packages\/[^/]+\/src\//.test(resolved) &&
        !/^packages\/[^/]+\/src\/index\.(?:ts|js)$/.test(resolved)
      ) {
        violations.push(
          `${relPath}: Seam testing violation — tests must import through the public package barrel ("src/index.ts"), not internal module "${spec}" (CODING_STANDARDS.md)`
        );
      }
    }
  }

  if (relPath.startsWith("packages/core/src/") && relPath.endsWith(".ts")) {
    if (lines.length > MAX_CORE_TS_LINES) {
      violations.push(
        `${relPath}: ${lines.length} lines exceeds ${MAX_CORE_TS_LINES}-line core module budget (CODING_STANDARDS.md)`
      );
    }

    if (relPath === "packages/core/src/index.ts") {
      violations.push(...evaluateBarrelHelperReExports(relPath, content));
    } else {
      const subPath = relPath.slice("packages/core/src/".length);
      const segments = subPath.split("/");
      const topDir = segments[0] ?? "";
      if (segments.length < 2 || !ALLOWED_CORE_TOP_DIRS.has(topDir)) {
        violations.push(
          `${relPath}: Must reside inside interfaces/, use-cases/, adapters/, or controllers/ (ADR-0004)`
        );
      }

      const sourceLayer = classifyCoreLayer(subPath);
      const specifiers = extractImportSpecifiers(content);
      for (const spec of specifiers) {
        if (!spec.startsWith(".")) continue;
        const resolvedSubPath = posix.normalize(
          posix.join(posix.dirname(subPath), spec)
        );
        const targetLayer = classifyCoreLayer(resolvedSubPath);

        if (targetLayer === "root-barrel" || resolvedSubPath.startsWith("..")) {
          violations.push(
            `${relPath}: Clean Architecture violation — internal modules must not import the root barrel or outside packages/core/src ("${spec}") (ADR-0004)`
          );
        } else if (sourceLayer === "interfaces" && targetLayer !== "interfaces") {
          violations.push(
            `${relPath}: Clean Architecture violation — interfaces/ must not import from "${spec}" (ADR-0004)`
          );
        } else if (
          sourceLayer === "use-cases/helpers" &&
          targetLayer !== "use-cases/helpers" &&
          targetLayer !== "interfaces"
        ) {
          violations.push(
            `${relPath}: Clean Architecture violation — use-cases/helpers/ must remain pure and not import from "${spec}" (ADR-0004)`
          );
        } else if (
          sourceLayer === "use-cases" &&
          targetLayer !== "use-cases" &&
          targetLayer !== "use-cases/helpers" &&
          targetLayer !== "interfaces"
        ) {
          violations.push(
            `${relPath}: Clean Architecture violation — use-cases/ must not import from outer ${targetLayer}/ ("${spec}") (ADR-0004)`
          );
        } else if (
          sourceLayer === "adapters" &&
          targetLayer !== "adapters" &&
          targetLayer !== "interfaces"
        ) {
          violations.push(
            `${relPath}: Clean Architecture violation — adapters/ must only import from interfaces/, not "${spec}" (ADR-0004)`
          );
        } else if (
          sourceLayer === "controllers" &&
          targetLayer !== "controllers" &&
          targetLayer !== "use-cases" &&
          targetLayer !== "interfaces"
        ) {
          violations.push(
            `${relPath}: Clean Architecture violation — controllers/ must delegate to use-cases/ orchestrators and not import from ${targetLayer}/ ("${spec}") (ADR-0004)`
          );
        }
      }
    }

    if (relPath.startsWith("packages/core/src/interfaces/")) {
      for (const spec of extractRuntimeImportSpecifiers(content)) {
        if (spec.startsWith("node:")) {
          violations.push(
            `${relPath}: Browser schema boundary violation — runtime import of "${spec}" is prohibited in packages/core/src/interfaces/ ("@samasastudio/gridlock-core/schemas")`
          );
        }
      }
      for (const [index, line] of lines.entries()) {
        const stripped = stripCommentsAndStrings(line);
        if (/\bprocess\.env\b/.test(stripped) || /\bBuffer\s*(?:\.|\()/.test(stripped)) {
          violations.push(
            `${relPath}:${index + 1}: Browser schema boundary violation — avoid runtime Node globals (\`Buffer\`, \`process.env\`) in packages/core/src/interfaces/ ("@samasastudio/gridlock-core/schemas")`
          );
        }
        const retiredKeyMatch = stripped.match(
          /^\s*(ledger[A-Z]\w*|telemetry[A-Z]\w*|ast[A-Z]\w*|[a-z]\w*(?:Ledger|Telemetry))\s*:/
        );
        if (retiredKeyMatch?.[1]) {
          violations.push(
            `${relPath}:${index + 1}: Retired glossary stem in schema property "${retiredKeyMatch[1]}" — align field name with GLOSSARY.md`
          );
        }
        if (
          /^\s*export\s+(?:async\s+)?function\b/.test(stripped) ||
          /^\s*export\s+const\s+[A-Za-z_$][\w$]*\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\([^)]*\)\s*(?::[^=]+)?|[A-Za-z_$][\w$]*)\s*=>/.test(
            stripped
          )
        ) {
          violations.push(
            `${relPath}:${index + 1}: Clean Architecture violation — interfaces/ must only export Zod schemas, types, contracts, and constants, not runtime functions (move pure helpers to use-cases/helpers/) (ADR-0004)`
          );
        }
      }
    }
  }

  const isNonMutativeSourceTarget =
    (relPath.startsWith("packages/core/src/") && relPath.endsWith(".ts")) ||
    /^packages\/widgets\/src\/.+\.(?:ts|tsx)$/.test(relPath);

  if (isNonMutativeSourceTarget) {
    for (const [index, line] of lines.entries()) {
      const stripped = stripCommentsAndStrings(line);
      if (/^\s*let\s+/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Avoid mutable \`let\` bindings in favor of \`const\` and pure helpers/reduce (CODING_STANDARDS.md)`
        );
      }
      if (/^\s*for\s*\(/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Avoid imperative \`for (...)\` loops in favor of declarative array methods (.map, .filter, .reduce, .find) (CODING_STANDARDS.md)`
        );
      }
      if (/^\s*while\s*\(/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Avoid imperative \`while (...)\` loops in favor of pure recursion or declarative array methods (CODING_STANDARDS.md)`
        );
      }
      if (/\.forEach\s*\(/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Avoid side-effecting \`.forEach(...)\` in favor of declarative array methods (.map, .filter, .reduce, Array.from) (CODING_STANDARDS.md)`
        );
      }
    }
  }

  if (/^packages\/widgets\/(?:src|stories|test)\/.+\.(?:ts|tsx)$/.test(relPath)) {
    for (const spec of extractImportSpecifiers(content)) {
      if (spec === "framer-motion" || spec.startsWith("framer-motion/")) {
        violations.push(
          `${relPath}: Animation SDK violation — import from "motion/react" or "motion-plus/react", not legacy "${spec}" (CODING_STANDARDS.md §5)`
        );
      }
    }
  }

  if (/^packages\/widgets\/src\/.+\.(?:ts|tsx)$/.test(relPath)) {
    for (const [index, line] of lines.entries()) {
      const stripped = stripCommentsAndStrings(line);
      if (/\buseReducedMotion\b/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Wrap animated widget roots in <MotionConfig reducedMotion="user"> rather than scattering useReducedMotion() ternaries (CODING_STANDARDS.md §5)`
        );
      }
    }
  }

  if (/^packages\/widgets\/test\/.+\.(?:ts|tsx)$/.test(relPath) && /\bwithWidgetDom\b/.test(content)) {
    for (const [index, line] of lines.entries()) {
      const stripped = stripCommentsAndStrings(line);
      if (/\brenderToReadableStream\b/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Pair same-file withWidgetDom SSR tests with renderToStaticMarkup instead of renderToReadableStream (CODING_STANDARDS.md §5)`
        );
      }
    }
  }

  if (/^packages\/[^/]+\/(?:src|test)\/.+\.(?:ts|tsx)$/.test(relPath)) {
    for (const [index, line] of lines.entries()) {
      const withoutStrings = line.replace(
        /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g,
        '""'
      );
      if (/\/\/\s*@ts-(?:ignore|nocheck)\b|\/\*\s*@ts-(?:ignore|nocheck)\b/.test(withoutStrings)) {
        violations.push(
          `${relPath}:${index + 1}: TypeScript suppression directive (@ts-ignore / @ts-nocheck) is prohibited (CODING_STANDARDS.md §2)`
        );
      }
      const stripped = stripCommentsAndStrings(line);
      if (/=>\s*\{[^}\n]*;\s*[^}\s][^}\n]*\}/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Avoid line-golfing multiple statements into a single-line arrow block — format across lines (CODING_STANDARDS.md §1)`
        );
      }
    }
  }

  if (/^packages\/[^/]+\/src\/.+\.(?:ts|tsx)$/.test(relPath)) {
    for (const spec of extractImportSpecifiers(content)) {
      if (spec === "@google/generative-ai" || spec.startsWith("@google/generative-ai/")) {
        violations.push(
          `${relPath}: Gemini SDK violation — use "@google/genai" v1 Interactions API, not legacy "${spec}" (CODING_STANDARDS.md §4)`
        );
      }
    }
    for (const [index, line] of lines.entries()) {
      const stripped = stripCommentsAndStrings(line);
      if (/\bmodels\.generateContent\b/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Gemini API violation — use client.interactions.create instead of legacy models.generateContent (CODING_STANDARDS.md §4)`
        );
      }
      if (/\bgemini-(?:1\.5|2\.0|2\.5)-[a-z0-9.-]+/i.test(line)) {
        violations.push(
          `${relPath}:${index + 1}: Deprecated Gemini model ID — use gemini-3.8-flash or gemini-3-pro-image (CODING_STANDARDS.md §4)`
        );
      }
      if (/^\s*void\s+[A-Za-z_$][\w$]*\s*;/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Unused-local silencer (\`void <ident>;\`) is prohibited in packages/*/src/ — remove forward-scaffolding until wired (CODING_STANDARDS.md §1)`
        );
      }
    }
  }

  if (
    /^packages\/[^/]+\/test\/.+\.(?:ts|tsx)$/.test(relPath) &&
    !LEGACY_MERGED_ASSERTION_FILES.has(relPath)
  ) {
    for (const [index, line] of lines.entries()) {
      const stripped = stripCommentsAndStrings(line);
      if (/\bassert\.ok\s*\([^)]*&&/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Avoid merging multiple test assertions with \`&&\` inside \`assert.ok(...)\` — split into single-purpose assertions (CODING_STANDARDS.md §1)`
        );
      }
    }
  }

  if (/^packages\/widgets\/src\/.*-styles\.ts$/.test(relPath)) {
    const checkUnscopedVars = !LEGACY_UNSCOPED_WIDGET_STYLE_FILES.has(relPath);
    const checkSingleLineCss = !LEGACY_SINGLE_LINE_CSS_FILES.has(relPath);
    for (const [index, line] of lines.entries()) {
      if (checkUnscopedVars && /var\(--(?:card|muted-foreground|border)\b/.test(line)) {
        violations.push(
          `${relPath}:${index + 1}: Unscoped host CSS variable fallback (--card/--muted-foreground/--border) — derive widget surface tokens from --gridlock-paper and --gridlock-ink (CODING_STANDARDS.md §5)`
        );
      }
      if (checkSingleLineCss) {
        const blockMatch = line.match(/\{([^}\n]*)\}/);
        const blockBody = blockMatch?.[1] ?? "";
        const semicolonCount = (blockBody.match(/;/g) ?? []).length;
        if (blockBody.includes(":") && semicolonCount >= 2) {
          violations.push(
            `${relPath}:${index + 1}: Avoid single-line multi-declaration CSS blocks — format one declaration per line (CODING_STANDARDS.md §5)`
          );
        }
      }
      if (/(?<!:where\()\.dark\s+/.test(line)) {
        violations.push(
          `${relPath}:${index + 1}: Bare \`.dark\` descendant combinator — wrap as \`:where(.dark) :where(...)\` for selector safety (CODING_STANDARDS.md §5)`
        );
      }
      if (/:where\([^)]*(?:\.dark|\[data-surface-mode="[^"]+"\])\s+[^)]+\)/.test(line)) {
        violations.push(
          `${relPath}:${index + 1}: Descendant combinator inside \`:where(...)\` after \`.dark\` or \`[data-surface-mode]\` — split into \`:where(...) :where(...)\` for happy-dom & selector safety (CODING_STANDARDS.md §5)`
        );
      }
    }
  }

  if (
    /^packages\/core\/src\/use-cases\/.+\.ts$/.test(relPath) &&
    !LEGACY_USE_CASE_HTTP_STATUS_FILES.has(relPath)
  ) {
    for (const [index, line] of lines.entries()) {
      const stripped = stripCommentsAndStrings(line);
      if (/\bstatus:\s*(?:200|201|400|401|403|404|405|409|422|429|500|502|503)\b/.test(stripped)) {
        violations.push(
          `${relPath}:${index + 1}: Clean Architecture violation — map HTTP status codes in controllers/, not inside use-cases/ (ADR-0004)`
        );
      }
    }
  }

  const checkCamelCaseGlossary =
    /^packages\/[^/]+\/src\/.+\.(?:ts|tsx)$/.test(relPath) &&
    !LEGACY_CAMELCASE_GLOSSARY_FILES.has(relPath);
  for (const [index, line] of lines.entries()) {
    const normalized = checkCamelCaseGlossary
      ? line.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ")
      : line;
    for (const { pattern, useInstead } of BANNED_GLOSSARY_TERMS) {
      if (pattern.test(line) || (checkCamelCaseGlossary && pattern.test(normalized))) {
        violations.push(
          `${relPath}:${index + 1}: Banned GLOSSARY.md term matching ${pattern} (use "${useInstead}" instead)`
        );
      }
    }
  }

  return violations;
}

export function evaluatePullRequestLineBudget({
  insertions,
  deletions,
  baseRef,
  headRef = "HEAD",
}) {
  const totalChangedLines = insertions + deletions;
  if (totalChangedLines <= MAX_PR_CHANGED_LINES) {
    return [];
  }
  return [
    `Pull Request diff (${baseRef}...${headRef}) has ${totalChangedLines} changed lines (+${insertions} / -${deletions}), exceeding the <= ${MAX_PR_CHANGED_LINES}-line budget (CODING_STANDARDS.md §1). Slice into stacked vertical PRs.`,
  ];
}

export function evaluatePullRequestLineBudgetWarning({
  insertions,
  deletions,
  baseRef,
  headRef = "HEAD",
}) {
  const totalChangedLines = insertions + deletions;
  if (totalChangedLines <= PR_WARN_CHANGED_LINES || totalChangedLines > MAX_PR_CHANGED_LINES) {
    return null;
  }
  return `Pull Request diff (${baseRef}...${headRef}) has ${totalChangedLines}/${MAX_PR_CHANGED_LINES} changed lines (+${insertions} / -${deletions}), leaving < ${MAX_PR_CHANGED_LINES - PR_WARN_CHANGED_LINES} lines of review headroom — consider splitting into stacked vertical PRs (CODING_STANDARDS.md §1).`;
}

function countUntrackedWorkingTreeLines(repoRoot) {
  const untrackedResult = spawnSync(
    "git",
    ["ls-files", "--others", "--exclude-standard"],
    { cwd: repoRoot, encoding: "utf-8" }
  );
  if (untrackedResult.status !== 0) {
    return 0;
  }
  return untrackedResult.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .reduce((total, relPath) => {
      const fullPath = join(repoRoot, relPath);
      const stats = statSync(fullPath, { throwIfNoEntry: false });
      if (!stats?.isFile()) {
        return total;
      }
      const buf = readFileSync(fullPath);
      if (buf.includes(0)) {
        return total;
      }
      const text = buf.toString("utf-8");
      if (text.length === 0) {
        return total;
      }
      const lineCount = text.endsWith("\n")
        ? text.split("\n").length - 1
        : text.split("\n").length;
      return total + lineCount;
    }, 0);
}

function parseNumstatValue(raw) {
  if (!raw || raw === "-") {
    return 0;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function parseDeletedWholeFilePaths(nameStatusOutput) {
  const deletedWholeFiles = new Set();
  const tokens = nameStatusOutput.split("\0");
  let index = 0;
  while (index < tokens.length) {
    const status = tokens[index];
    if (!status) {
      index += 1;
      continue;
    }
    if (status.startsWith("R") || status.startsWith("C")) {
      index += 3;
      continue;
    }
    const filePath = tokens[index + 1];
    if (status === "D" && filePath) {
      deletedWholeFiles.add(filePath);
    }
    index += 2;
  }
  return deletedWholeFiles;
}

function parseNumstatCounts(numstatOutput, deletedWholeFiles) {
  const tokens = numstatOutput.split("\0");
  let insertions = 0;
  let deletions = 0;
  let deletedFilesCount = 0;
  let deletedFileLines = 0;
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    if (!token) {
      index += 1;
      continue;
    }
    const firstTab = token.indexOf("\t");
    const secondTab = firstTab === -1 ? -1 : token.indexOf("\t", firstTab + 1);
    if (firstTab === -1 || secondTab === -1) {
      index += 1;
      continue;
    }
    const added = parseNumstatValue(token.slice(0, firstTab));
    const deleted = parseNumstatValue(token.slice(firstTab + 1, secondTab));
    const rawPath = token.slice(secondTab + 1);
    if (rawPath === "") {
      insertions += added;
      deletions += deleted;
      index += 3;
      continue;
    }
    if (deletedWholeFiles.has(rawPath) && added === 0) {
      deletedFilesCount += 1;
      deletedFileLines += deleted;
    } else {
      insertions += added;
      deletions += deleted;
    }
    index += 1;
  }
  return { insertions, deletions, deletedFilesCount, deletedFileLines };
}

export function checkPullRequestDiffSize(repoRoot, options = {}) {
  const baseRef =
    options.baseRef ||
    process.env.PR_BASE_REF ||
    (process.env.GITHUB_BASE_REF
      ? `origin/${process.env.GITHUB_BASE_REF}`
      : "origin/main");
  const workingTree = Boolean(options.workingTree);
  const headRef = workingTree
    ? "WORKTREE"
    : options.headRef || process.env.PR_HEAD_REF || "HEAD";
  const diffRange = workingTree ? baseRef : `${baseRef}...${headRef}`;
  const nameStatusResult = spawnSync(
    "git",
    ["diff", "-M20%", "--name-status", "-z", diffRange],
    { cwd: repoRoot, encoding: "utf-8" }
  );
  if (nameStatusResult.status !== 0) {
    return {
      insertions: 0,
      deletions: 0,
      deletedFilesCount: 0,
      deletedFileLines: 0,
      baseRef,
      headRef,
      violations: [
        `Failed to compute git diff against "${diffRange}": ${(nameStatusResult.stderr || "").trim()}`,
      ],
    };
  }
  const diffResult = spawnSync(
    "git",
    ["diff", "-M20%", "--numstat", "-z", diffRange],
    { cwd: repoRoot, encoding: "utf-8" }
  );
  if (diffResult.status !== 0) {
    return {
      insertions: 0,
      deletions: 0,
      deletedFilesCount: 0,
      deletedFileLines: 0,
      baseRef,
      headRef,
      violations: [
        `Failed to compute git diff against "${diffRange}": ${(diffResult.stderr || "").trim()}`,
      ],
    };
  }
  const deletedWholeFiles = parseDeletedWholeFilePaths(nameStatusResult.stdout);
  const trackedCounts = parseNumstatCounts(diffResult.stdout, deletedWholeFiles);
  const untrackedInsertions = workingTree
    ? countUntrackedWorkingTreeLines(repoRoot)
    : 0;
  const insertions = trackedCounts.insertions + untrackedInsertions;
  const deletions = trackedCounts.deletions;
  return {
    insertions,
    deletions,
    deletedFilesCount: trackedCounts.deletedFilesCount,
    deletedFileLines: trackedCounts.deletedFileLines,
    baseRef,
    headRef,
    violations: evaluatePullRequestLineBudget({
      insertions,
      deletions,
      baseRef,
      headRef,
    }),
  };
}

function collectSourceFiles(dir, extRe = /\.(ts|tsx)$/) {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === "dist" || entry.name === "node_modules") continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath, extRe));
    } else if (entry.isFile() && extRe.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function resolveRelativeSourcePath(fromRelPath, spec, knownPaths) {
  if (!spec.startsWith(".")) return null;
  const raw = posix.normalize(posix.join(posix.dirname(fromRelPath), spec));
  if (knownPaths.has(raw)) return raw;
  const swapped = raw.replace(/\.(?:js|jsx|mjs|mts)$/, (ext) =>
    ext === ".jsx" ? ".tsx" : ".ts"
  );
  if (knownPaths.has(swapped)) return swapped;
  for (const suffix of [".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    if (knownPaths.has(`${raw}${suffix}`)) return `${raw}${suffix}`;
  }
  return raw;
}

function recordClauseImports(rawClause, targetPath, usedByFile) {
  const clause = rawClause.trim();
  if (!clause) return;
  const set = usedByFile.get(targetPath) ?? new Set();
  usedByFile.set(targetPath, set);
  if (/(?:^|,)\s*\*/.test(clause)) {
    set.add("*");
  }
  const braced = clause.match(/\{([\s\S]*?)\}/)?.[1];
  if (braced) {
    for (const rawItem of braced.split(",")) {
      const trimmed = rawItem.trim();
      if (!trimmed || /^type\s+[A-Za-z_$]/.test(trimmed)) continue;
      const exportedSym = trimmed.split(/\s+as\s+/)[0]?.trim();
      if (exportedSym) set.add(exportedSym);
    }
  }
}

function extractDeclaredValueExports(content) {
  const { masked } = maskCommentsAndStrings(content);
  const declared = new Set();
  for (const re of [
    /(?<![.\w$])export\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\b/g,
    /(?<![.\w$])export\s+(?:const|let|var|enum|(?:abstract\s+)?class)\s+([A-Za-z_$][\w$]*)\b/g,
  ]) {
    for (const match of masked.matchAll(re)) {
      if (match[1]) declared.add(match[1]);
    }
  }
  for (const match of masked.matchAll(/(?<![.\w$])export\s*\{([^}]*)\}/g)) {
    for (const rawItem of (match[1] ?? "").split(",")) {
      const trimmed = rawItem.trim();
      if (!trimmed || /^type\s+[A-Za-z_$]/.test(trimmed)) continue;
      const parts = trimmed.split(/\s+as\s+/);
      const exportedName = (parts[1] ?? parts[0] ?? "").trim();
      if (exportedName && exportedName !== "default") {
        declared.add(exportedName);
      }
    }
  }
  return {
    declared: [...declared],
    hasWildcardReExport: /(?<![.\w$])export\s+\*\s+from\s+"__LIT_\d+__"/.test(masked),
  };
}

export function evaluateUnusedModuleExports(fileEntries) {
  const normalized = fileEntries.map(({ relPath, content }) => ({
    relPath: relPath.replace(/\\/g, "/"),
    content,
  }));
  const knownPaths = new Set(normalized.map((e) => e.relPath));
  const usedByFile = new Map();

  for (const { relPath, content } of normalized) {
    for (const { spec, clause } of collectRuntimeModuleEdges(content)) {
      if (!clause) continue;
      const target = resolveRelativeSourcePath(relPath, spec, knownPaths);
      if (target) recordClauseImports(clause, target, usedByFile);
    }
  }

  const violations = [];
  for (const { relPath, content } of normalized) {
    if (
      !/^packages\/[^/]+\/src\/.+\.(?:ts|tsx)$/.test(relPath) ||
      PUBLIC_PACKAGE_ENTRYPOINTS.has(relPath)
    ) {
      continue;
    }
    const used = usedByFile.get(relPath);
    if (used?.has("*")) continue;
    const { declared, hasWildcardReExport } = extractDeclaredValueExports(content);
    if (hasWildcardReExport && (!used || used.size === 0)) {
      violations.push(
        `${relPath}: Unused wildcard re-export \`export *\` — wire a caller or re-export solely from a public barrel (CODING_STANDARDS.md §1)`
      );
    }
    for (const sym of declared) {
      if (!used?.has(sym)) {
        violations.push(
          `${relPath}: Unused module export "${sym}" — wire it to a caller or public barrel within this slice, or omit \`export\` (CODING_STANDARDS.md §1)`
        );
      }
    }
  }
  return violations;
}

export function runRepoLintChecks(repoRoot = process.cwd()) {
  const packagesDir = join(repoRoot, "packages");
  const sourceFiles = statSync(packagesDir, { throwIfNoEntry: false })
    ? collectSourceFiles(packagesDir)
    : [];

  const fileEntries = [];
  const violations = [];
  for (const filePath of sourceFiles) {
    const relPath = relative(repoRoot, filePath).replace(/\\/g, "/");
    const content = readFileSync(filePath, "utf-8");
    fileEntries.push({ relPath, content });
    violations.push(...evaluateSourceFileLintRules(relPath, content));
  }

  const scriptsDir = join(repoRoot, "scripts");
  if (statSync(scriptsDir, { throwIfNoEntry: false })) {
    for (const filePath of collectSourceFiles(
      scriptsDir,
      /\.(?:mjs|mts|js|ts|tsx)$/
    )) {
      const relPath = relative(repoRoot, filePath).replace(/\\/g, "/");
      fileEntries.push({
        relPath,
        content: readFileSync(filePath, "utf-8"),
      });
    }
  }

  violations.push(...evaluateUnusedModuleExports(fileEntries));
  return violations;
}

const VALID_BRANCH_RE =
  /^(?:(?:feat|fix)\/[0-9]+-[a-z0-9][a-z0-9-]*|chore\/[a-z0-9][a-z0-9-]*)$/;

export function evaluateBranchName(branchName) {
  const branch = (branchName ?? "").trim();
  if (!branch) {
    return [];
  }
  if (branch === "main") {
    return [
      "Direct commits to 'main' are prohibited. Create a dedicated branch ('feat/<issue>-<slug>', 'fix/<issue>-<slug>', or 'chore/<slug>').",
    ];
  }
  if (!VALID_BRANCH_RE.test(branch)) {
    return [
      `Branch "${branch}" must match 'feat/<issue>-<slug>', 'fix/<issue>-<slug>' (numeric GitHub issue ID), or 'chore/<slug>' (CODING_STANDARDS.md §1).`,
    ];
  }
  return [];
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const repoRoot = process.cwd();
  const checkBranchIdx = process.argv.indexOf("--check-branch");
  if (checkBranchIdx !== -1) {
    const branchArg = process.argv[checkBranchIdx + 1] ?? "";
    const branchViolations = evaluateBranchName(branchArg);
    if (branchViolations.length > 0) {
      for (const v of branchViolations) {
        console.error(`ERROR: ${v}`);
      }
      process.exit(1);
    }
    process.exit(0);
  }
  if (process.argv.includes("--check-pr-size")) {
    const workingTree = process.argv.includes("--working-tree");
    const prCheck = checkPullRequestDiffSize(repoRoot, { workingTree });
    const fileLabel = prCheck.deletedFilesCount === 1 ? "file" : "files";
    const deletedSummary =
      prCheck.deletedFilesCount > 0
        ? `excluded ${prCheck.deletedFilesCount} deleted whole ${fileLabel} (-${prCheck.deletedFileLines} lines)`
        : "";
    if (prCheck.violations.length > 0) {
      console.error("Pull Request size check failed:");
      for (const v of prCheck.violations) {
        console.error(`  - ${v}`);
      }
      if (deletedSummary) {
        console.error(`  (${deletedSummary})`);
      }
      process.exit(1);
    }
    const total = prCheck.insertions + prCheck.deletions;
    const deletedSuffix = deletedSummary ? `; ${deletedSummary}` : "";
    console.log(
      `PR diff size OK: ${total}/${MAX_PR_CHANGED_LINES} changed lines (+${prCheck.insertions} / -${prCheck.deletions} for ${prCheck.baseRef}...${prCheck.headRef}${deletedSuffix})`
    );
    const warning = evaluatePullRequestLineBudgetWarning(prCheck);
    if (warning) {
      console.warn(`WARN: ${warning}`);
    }
    process.exit(0);
  }

  const tscResult = spawnSync(
    process.execPath,
    ["./node_modules/typescript/bin/tsc", "-b", "--pretty", "false"],
    { cwd: repoRoot, stdio: "inherit" }
  );

  if (tscResult.status !== 0) {
    process.exit(tscResult.status ?? 1);
  }

  const { runTypeHygieneChecks } = await import("./type-hygiene.mjs");
  const violations = [
    ...runRepoLintChecks(repoRoot),
    ...runTypeHygieneChecks(repoRoot),
  ];
  if (violations.length > 0) {
    console.error("Lint check violations found:");
    for (const v of violations) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  }
}
