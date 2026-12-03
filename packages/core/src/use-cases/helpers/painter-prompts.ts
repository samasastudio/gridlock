import type { GeneratedIllustration, Observation } from "../../interfaces/index.ts";

const RAISED_RELIEF_STYLE_DIRECTIVE =
  "Editorial architectural raised-relief topographical illustration on warm off-white paper, rendered from an elevated oblique isometric aerial viewpoint across rolling terrain with subtle contour elevation lines, a river valley, and an arterial highway and power corridor, using crisp dark ink linework, muted slate-blue terrain shading, warm parchment highlights, and subtle terracotta-coral construction accents.";

const TEXT_FREE_DIRECTIVE =
  "Render a purely visual illustration with strictly zero text, zero letters, zero words, zero numbers, zero labels, zero legends, zero title banners, zero callout boxes, zero timelines, zero tables, and zero watermarks.";

interface VisualCueRule {
  readonly pattern: RegExp;
  readonly cue: string;
}

const INFRASTRUCTURE_VISUAL_RULES: readonly VisualCueRule[] = [
  {
    pattern: /data\s*center|datacenter|data\s*hall|colo|hyperscale|server|shell/i,
    cue: "windowless multi-story precast data center halls and modular server-hall bays",
  },
  {
    pattern: /fit[\s-]*out|up[\s-]*fit|upfit|tenant|interior|convert|conversion|remodel|mezzanine/i,
    cue: "commissioned data hall buildings with dense rooftop cooling arrays and exterior mechanical equipment",
  },
  {
    pattern: /substation|switchyard|switchgear|interconnect|condenser|transformer|transmission|\b\d+\s*kv\b/i,
    cue: "high-voltage electrical substations, switchyard busbars, transformer bays, and steel transmission pylons with overhead lines",
  },
  {
    pattern: /central\s*utility|utility\s*building|chilled|cooling|generator|ups|mechanical|electrical|equipment\s*yard/i,
    cue: "central utility plants, chilled-water cooling loops, backup generator enclosures, and fenced equipment yards",
  },
  {
    pattern: /expansion|addition|phase|two[\s-]*story|2[\s-]*story|multi[\s-]*story/i,
    cue: "expanded multi-story campus wings, widened service roads, and newly graded neighboring pads",
  },
];

const STAGE_VISUAL_RULES: readonly VisualCueRule[] = [
  {
    pattern: /registered|planned|filed/i,
    cue: "freshly graded earthen pads, surveyed utility easements, concrete foundations, and early steel framing",
  },
  {
    pattern: /review\s*complete|in\s*progress|construction(?!\s*complete)/i,
    cue: "active structural steel erection, precast wall panels, tower cranes, and substation foundations under active build",
  },
  {
    pattern: /inspection\s*complete|construction\s*complete|closed/i,
    cue: "completed energized structures with full cladding, operational rooftop chillers, paved access roads, and active transmission ties",
  },
];

function classifyCorridorScaleCue(observations: readonly Observation[]): string {
  const projectCount = new Set(observations.map((obs) => obs.projectNumber)).size;
  const totalCostUsd = observations.reduce((sum, obs) => sum + obs.estimatedCostUsd, 0);
  const totalSqFt = observations.reduce((sum, obs) => sum + obs.squareFootage, 0);

  if (projectCount >= 12 || totalCostUsd >= 1_500_000_000 || totalSqFt >= 2_500_000) {
    return "a massive corridor-wide surge of dense hyperscale compute campuses and regional grid interconnections";
  }
  if (projectCount >= 4 || totalCostUsd >= 400_000_000 || totalSqFt >= 800_000) {
    return "a major regional expansion wave adding multiple multi-building compute campuses and grid infrastructure";
  }
  if (projectCount >= 2 || totalCostUsd >= 150_000_000 || totalSqFt >= 350_000) {
    return "a multi-facility buildout expanding compute campus wings and heavy utility equipment yards";
  }
  return "a foundational large-scale compute campus with dedicated utility and ground infrastructure";
}

function collectMatchedVisualCues(
  values: readonly string[],
  rules: readonly VisualCueRule[],
  fallbackCue: string
): string {
  const matched = rules
    .filter((rule) => values.some((value) => rule.pattern.test(value)))
    .map((rule) => rule.cue);
  return (matched.length > 0 ? matched : [fallbackCue]).join("; ");
}

function buildCorridorVisualContext(observations: readonly Observation[]): string {
  const scaleCue = classifyCorridorScaleCue(observations);
  const featureCues = collectMatchedVisualCues(
    observations.map((obs) => obs.scopeOfWork),
    INFRASTRUCTURE_VISUAL_RULES,
    "industrial compute campus buildings, graded earthwork pads, and utility corridors"
  );
  const stageCues = collectMatchedVisualCues(
    observations.map((obs) => obs.status),
    STAGE_VISUAL_RULES,
    "active earthwork grading, structural framing, and utility corridor buildout"
  );
  return `${scaleCue} featuring ${featureCues}, depicted across ${stageCues}`;
}

function resolveRegionDescription(timelineId: string): string {
  return timelineId.toLowerCase().includes("texas")
    ? "Central Texas limestone plateau corridor"
    : "regional compute and electric grid corridor";
}

/** Synthesize a text-free raised-relief bootstrap prompt from initial milestone observations. */
export function synthesizeBootstrapPrompt(timelineId: string, observations: readonly Observation[]): string {
  const region = resolveRegionDescription(timelineId);
  const visualContext = buildCorridorVisualContext(observations);
  return `${RAISED_RELIEF_STYLE_DIRECTIVE} Depict the initial buildout across the ${region}: ${visualContext}. ${TEXT_FREE_DIRECTIVE}`;
}

/** Synthesize a text-free incremental delta prompt preserving parent framing and adding new buildout cues. */
export function synthesizeMilestoneDeltaPrompt(
  timelineId: string,
  parentPlate: GeneratedIllustration,
  observations: readonly Observation[]
): string {
  const region = resolveRegionDescription(timelineId);
  const visualContext = buildCorridorVisualContext(observations);
  const progressionVerb = parentPlate.turnNumber >= 3 ? "Further densify the mature" : "Expand the emerging";
  return `Paint an incremental infrastructure buildout update onto the parent illustration while strictly preserving exact camera angle, elevated oblique perspective, raised-relief topography, terrain contours, lighting, color palette, and all existing corridor infrastructure. ${progressionVerb} ${region} by adding and advancing only the newly observed buildout: ${visualContext}. ${TEXT_FREE_DIRECTIVE}`;
}

/** Synthesize a text-free speculative Scenario Branch prompt without requesting painted watermarks. */
export function synthesizeScenarioBranchPrompt(parentPlate: GeneratedIllustration, scenarioPrompt: string): string {
  const baselineNote =
    parentPlate.turnNumber > 1
      ? "multi-phase parent corridor illustration"
      : "baseline parent corridor illustration";
  return `Paint a speculative visual variation onto the ${baselineNote}, strictly preserving the parent camera angle, raised-relief topography, lighting, color palette, and editorial architectural illustration style while modifying the scene to depict: ${scenarioPrompt}. ${TEXT_FREE_DIRECTIVE}`;
}
