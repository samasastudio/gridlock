import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import {
  ARTIFACT_BUCKET_URI, bootstrapCanvas, CANONICAL_MILESTONE_LABEL, createCorridorBaseCanvasWebp, createGridlockHttpServer,
  createInMemoryGridlockRepository, FrameTimelineResponseSchema, GeneratedIllustrationSchema, getFrameTimeline, NINETY_DAYS_MS, ObservationSchema,
  PAINTER_AGENT_MODEL, paintMilestoneDelta, RawCaptureSchema, SCENARIO_BRANCH_WATERMARK,
  type FrameTimelineResponse, type GeminiInteractionsClient, type GeneratedIllustration, type GridlockHttpDeps, type GridlockRepository,
} from "@samasastudio/gridlock-core";

const TIMELINE_FIXTURE_NOW = new Date("2026-11-15T12:00:00.000Z");

async function saveLegacyBranchFixture(
  repository: GridlockRepository,
  params: {
    parent: GeneratedIllustration;
    illustrationId: string;
    interactionId: string;
    scenarioPrompt: string;
    createdAt: string;
    rebootstrappedFromParentWebp?: boolean;
  }
): Promise<GeneratedIllustration> {
  const webp = createCorridorBaseCanvasWebp(`legacy-branch-${params.interactionId}`);
  const plate = GeneratedIllustrationSchema.parse({
    illustrationId: params.illustrationId,
    timelineId: params.parent.timelineId,
    turnNumber: params.parent.turnNumber + 1,
    model: PAINTER_AGENT_MODEL,
    interactionId: params.interactionId,
    parentInteractionId: params.parent.interactionId,
    parentIllustrationId: params.parent.illustrationId,
    rebootstrappedFromParentWebp: params.rebootstrappedFromParentWebp ?? false,
    projectNumbers: params.parent.projectNumbers,
    triggeringObservationIds: params.parent.triggeringObservationIds,
    rawCaptureHashes: params.parent.rawCaptureHashes,
    prompt: `Legacy scenario branch fixture: ${params.scenarioPrompt}`,
    storageUri: `${ARTIFACT_BUCKET_URI}/branches/ephemeral/${params.parent.timelineId}/${params.illustrationId}.webp`,
    mimeType: "image/webp",
    byteLength: webp.byteLength,
    sha256: createHash("sha256").update(webp).digest("hex"),
    isBranch: true,
    scenarioPrompt: params.scenarioPrompt,
    epistemicLabel: SCENARIO_BRANCH_WATERMARK,
    watermarkText: SCENARIO_BRANCH_WATERMARK,
    createdAt: params.createdAt,
    expiresAt: new Date(Date.parse(params.createdAt) + NINETY_DAYS_MS).toISOString(),
  });
  await repository.saveGeneratedIllustration(plate, webp);
  return plate;
}

export async function withTestTimelineServer(
  deps: GridlockHttpDeps,
  run: (apiBaseUrl: string) => Promise<void>
): Promise<void> {
  const server = createGridlockHttpServer({ now: () => TIMELINE_FIXTURE_NOW, ...deps });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

function buildFixtureArtifact(sha256: string, expiresAt: string | null) {
  return RawCaptureSchema.parse({
    sha256, connectorId: "tdlr-tabs",
    sourceUrl: `https://www.tdlr.texas.gov/TABS/Search/Project/${sha256.slice(0, 8)}`,
    contentType: "text/html", rawByteLength: 512, compressedByteLength: 128,
    storageUri: `${ARTIFACT_BUCKET_URI}/artifacts/${sha256}.gz`,
    capturedAt: "2026-10-27T14:00:00.000Z", expiresAt, referencedByMilestone: false,
  });
}

export async function seedTestFrameTimeline() {
  const repository = createInMemoryGridlockRepository();
  const [h1, h2, hAged] = ["a".repeat(64), "b".repeat(64), "c".repeat(64)];
  const gzBytes = Buffer.from("gridlock-fixture-gz");

  await repository.saveRawCapture(buildFixtureArtifact(h1, "2027-01-25T14:00:00.000Z"), gzBytes);
  await repository.saveRawCapture(buildFixtureArtifact(h2, "2027-01-25T14:00:00.000Z"), gzBytes);

  const obs1 = ObservationSchema.parse({
    id: "obs_TABS2027003697_m1", projectNumber: "TABS2027003697", rawCaptureHash: h1,
    observedAt: "2026-10-27T14:00:00.000Z", status: "Project Registered",
    estimatedCostUsd: 125_000_000, squareFootage: 250_000,
    scopeOfWork: "250,000 sq ft hyperscale data center hall and 345kV substation yard", isMilestone: true,
  });
  const obs2 = ObservationSchema.parse({
    ...obs1, id: "obs_TABS2027003697_m2", rawCaptureHash: h2,
    observedAt: "2026-10-28T09:00:00.000Z", status: "Construction Started",
    scopeOfWork: "250,000 sq ft structural steel erection and chilled-water loop expansion",
  });
  const obsAged = ObservationSchema.parse({
    id: "obs_TABS2027004200_m1", projectNumber: "TABS2027004200", rawCaptureHash: hAged,
    observedAt: "2026-10-28T09:10:00.000Z", status: "Project Registered",
    estimatedCostUsd: 65_000_000, squareFootage: 140_000,
    scopeOfWork: "140,000 sq ft adjacent switchgear interconnect building", isMilestone: true,
  });
  for (const obs of [obs1, obs2, obsAged]) await repository.appendObservation(obs);

  let seq = 0;
  const geminiClient: GeminiInteractionsClient = {
    interactions: {
      create: async () => {
        seq += 1;
        return {
          id: `inter_timeline_seed_${seq}`,
          status: "completed",
          output_image: { mime_type: "image/webp", data: createCorridorBaseCanvasWebp(`corridor-seed-${seq}`).toString("base64") },
          usage: { total_tokens: 140 },
        };
      },
    },
  };

  const t1 = await bootstrapCanvas({ observations: [obs1], now: new Date("2026-10-27T14:05:00.000Z") }, { repository, geminiClient });
  const t2 = await paintMilestoneDelta({ observations: [obs2, obsAged], now: new Date("2026-10-28T09:15:00.000Z") }, { repository, geminiClient });
  await repository.saveRawCapture(buildFixtureArtifact(hAged, "2026-10-01T00:00:00.000Z"), gzBytes);
  assert.equal(t1.status, "illustration_painted");
  assert.equal(t2.status, "illustration_painted");

  const b1 = await saveLegacyBranchFixture(repository, {
    parent: t2.illustration,
    illustrationId: `branch_${t2.illustration.timelineId}_t3_legacyb1`,
    interactionId: "inter_timeline_seed_legacy_b1",
    scenarioPrompt: "Simulate +400MW ERCOT substation interconnection delay",
    createdAt: "2026-10-29T11:00:00.000Z",
  });
  const b2 = await saveLegacyBranchFixture(repository, {
    parent: b1,
    illustrationId: `branch_${b1.timelineId}_t4_legacyb2`,
    interactionId: "inter_timeline_seed_legacy_b2",
    scenarioPrompt: "Model dual-feed 345kV transmission reroute around Ellis County",
    createdAt: "2026-10-30T15:00:00.000Z",
    rebootstrappedFromParentWebp: true,
  });

  const hydrated = await getFrameTimeline({ now: TIMELINE_FIXTURE_NOW }, { repository });
  if (!hydrated.ok) throw new Error(hydrated.message);

  return { repository, geminiClient, timeline: hydrated.timeline, t1: t1.illustration, t2: t2.illustration, b1, b2, h1, h2, hAged };
}

export function buildBranchOnlyTimeline(
  timeline: FrameTimelineResponse,
  b1IllustrationId: string,
  b2IllustrationId: string
): FrameTimelineResponse {
  const b1Node = timeline.nodes.find((node) => node.plate.illustrationId === b1IllustrationId)!;
  const b2Node = timeline.nodes.find((node) => node.plate.illustrationId === b2IllustrationId)!;

  return FrameTimelineResponseSchema.parse({
    timelineId: timeline.timelineId,
    activeCanonicalIllustrationId: null,
    nodes: [b1Node, b2Node],
    edges: timeline.edges.filter(
      (edge) => edge.parentIllustrationId === b1IllustrationId && edge.childIllustrationId === b2IllustrationId
    ),
  });
}

export async function seedTurn1ForkTimeline(
  seeded: Awaited<ReturnType<typeof seedTestFrameTimeline>>
) {
  const bFromT1 = await saveLegacyBranchFixture(seeded.repository, {
    parent: seeded.t1,
    illustrationId: `branch_${seeded.t1.timelineId}_t2_legacyt1fork`,
    interactionId: "inter_timeline_seed_legacy_t1fork",
    scenarioPrompt: "Model direct Turn 1 substation fork",
    createdAt: "2026-10-31T10:00:00.000Z",
  });
  const refreshed = await getFrameTimeline(
    { now: TIMELINE_FIXTURE_NOW },
    { repository: seeded.repository }
  );

  if (!refreshed.ok) {
    assert.fail("Expected Turn 1 legacy scenario branch timeline hydration to succeed");
  }

  return {
    timeline: refreshed.timeline,
    branchIllustration: bFromT1,
  };
}

export function buildHighDensityTurnTimeline(options?: {
  includeSecondTurn?: boolean;
}): FrameTimelineResponse {
  const hashes = ["1", "2", "3", "4", "5", "6"].map((digit) => digit.repeat(64));
  const longScope =
    "NEW CONSTRUCTION OF MULTI-HALL HYPERSCALE DATA CENTER CAMPUS WITH 345KV SUBSTATION, CHILLED WATER PLANT, BACKUP GENERATORS, AND SITE GRADING ".repeat(
      2
    );
  const makeDenseNode = (turnNumber: number, dayOffset: number) => {
    const observations = hashes.map((sha, index) =>
      ObservationSchema.parse({
        id: `obs_dense_t${turnNumber}_${index + 1}`,
        projectNumber: index < 2 ? "TABS2027001001" : `TABS202700100${index}`,
        rawCaptureHash: sha,
        observedAt: `2026-11-${String(index + 1 + dayOffset).padStart(2, "0")}T10:00:00.000Z`,
        status: "Project Registered",
        estimatedCostUsd: (index + 1) * 30_000_000,
        squareFootage: (index + 1) * 100_000,
        scopeOfWork: index === 1 ? longScope : `Milestone filing #${index + 1} substation scope`,
        isMilestone: true,
      })
    );
    const illustrationId = `plate_dense_t${turnNumber}`;
    return {
      plate: {
        illustrationId,
        timelineId: "dense-corridor",
        turnNumber,
        model: PAINTER_AGENT_MODEL,
        interactionId: `inter_dense_t${turnNumber}`,
        parentInteractionId: turnNumber > 1 ? `inter_dense_t${turnNumber - 1}` : null,
        parentIllustrationId: turnNumber > 1 ? `plate_dense_t${turnNumber - 1}` : null,
        rebootstrappedFromParentWebp: false,
        projectNumbers: Array.from(new Set(observations.map((obs) => obs.projectNumber))),
        triggeringObservationIds: observations.map((obs) => obs.id),
        rawCaptureHashes: hashes,
        prompt: `Paint dense corridor milestone turn ${turnNumber}`,
        storageUri: `${ARTIFACT_BUCKET_URI}/illustrations/${illustrationId}.webp`,
        mimeType: "image/webp" as const,
        byteLength: 1024,
        sha256: "f".repeat(64),
        isBranch: false,
        epistemicLabel: CANONICAL_MILESTONE_LABEL,
        watermarkText: null,
        createdAt: `2026-11-${String(7 + dayOffset).padStart(2, "0")}T12:00:00.000Z`,
        expiresAt: null,
      },
      assetPath: `/api/illustrations/assets/${illustrationId}.webp`,
      triggeringObservations: observations,
      rawCaptures: hashes.map((sha256, index) => ({
        sha256,
        connectorId: "tdlr-tabs",
        sourceUrl: `https://www.tdlr.texas.gov/TABS/Search/Project/${sha256.slice(0, 8)}`,
        capturedAt: `2026-11-${String(index + 1 + dayOffset).padStart(2, "0")}T10:00:00.000Z`,
        referencedByMilestone: true,
      })),
    };
  };

  const turn1 = makeDenseNode(1, 0);
  const nodes = options?.includeSecondTurn ? [turn1, makeDenseNode(2, 10)] : [turn1];
  return FrameTimelineResponseSchema.parse({
    timelineId: "dense-corridor",
    activeCanonicalIllustrationId: "plate_dense_t1",
    nodes,
    edges: [],
  });
}
