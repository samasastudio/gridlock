import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "node:test";
import {
  DEFAULT_TIMELINE_ID,
  FilingDateRangeSchema,
  bootstrapCanvas,
  createInMemoryGridlockRepository,
  getFrameTimeline,
  ingestTdlrFiling,
  runTdlrDiscoverySweep,
} from "../src/index.ts";
import { FROZEN_TABS_2027003697_HTML, createFixtureWebpBuffer } from "./helpers/fixtures.ts";

describe("TDLR filing dates (`filedOn`) and timeline `filingDateRange`", () => {
  test("persists filedOn from ProjectCreatedOn, backfills missing filedOn on unchanged_artifact without duplicate observations, and hydrates filingDateRange on getFrameTimeline", async () => {
    const repo = createInMemoryGridlockRepository();
    const htmlA = FROZEN_TABS_2027003697_HTML.replaceAll("TABS2027003697", "TABS2025001001");
    const htmlB = FROZEN_TABS_2027003697_HTML.replaceAll("TABS2027003697", "TABS2025002002").replace(
      "QTS Cedar Park Data Center",
      "Ellis Data Center Hall B"
    );

    const pageLoader = async (url: string) => {
      if (url.endsWith("/robots.txt")) {
        return {
          status: 200,
          headers: {},
          body: "User-agent: *\nAllow: /",
          contentType: "text/plain",
        };
      }
      if (url.includes("TABS2025001001")) {
        return { status: 200, headers: {}, body: htmlA, contentType: "text/html" };
      }
      return { status: 200, headers: {}, body: htmlB, contentType: "text/html" };
    };

    // First ingest TABS2025001001 without filedOn (simulating pre-existing stored project)
    const first = await ingestTdlrFiling(
      {
        projectNumber: "TABS2025001001",
        now: new Date("2025-11-01T12:00:00.000Z"),
        robotsTxt: "User-agent: *\nAllow: /",
      },
      { repository: repo, pageLoader }
    );
    assert.equal(first.status, "ingested");
    assert.equal(first.project.filedOn, undefined);

    // Discovery sweep with ProjectCreatedOn backfills filedOn on TABS2025001001 and ingests TABS2025002002
    const sweep = await runTdlrDiscoverySweep(
      {
        mode: "backfill",
        backfillStartYear: 2024,
        backfillEndYear: 2026,
        searchFilters: [{ field: "ProjectName", value: "Data Center" }],
        minDelayMs: 0,
        now: new Date("2025-11-02T12:00:00.000Z"),
      },
      {
        repository: repo,
        pageLoader,
        sleep: async () => {},
        jitterMs: () => 0,
        searchLoader: async () => ({
          status: 200,
          headers: {},
          contentType: "application/json",
          body: JSON.stringify({
            data: [
              {
                ProjectCreatedOn: "02/14/2025",
                ProjectNumber: "TABS2025001001",
                ProjectName: "Ellis Data Center Hall A",
              },
              {
                ProjectCreatedOn: "2025-04-20T00:00:00Z",
                ProjectNumber: "TABS2025002002",
                ProjectName: "Ellis Data Center Hall B",
              },
            ],
          }),
        }),
      }
    );
    assert.equal(sweep.status, "completed");

    const projA = await repo.getProjectByNumber("TABS2025001001");
    const projB = await repo.getProjectByNumber("TABS2025002002");
    assert.equal(projA?.filedOn, "2025-02-14");
    assert.equal(projB?.filedOn, "2025-04-20");
    assert.equal((await repo.listObservationsByProject("TABS2025001001")).length, 1);

    const obsA = (await repo.listObservationsByProject("TABS2025001001"))[0]!;
    const obsB = (await repo.listObservationsByProject("TABS2025002002"))[0]!;
    const sampleWebp = createFixtureWebpBuffer("filing-date-t1");
    const paintResult = await bootstrapCanvas(
      {
        timelineId: DEFAULT_TIMELINE_ID,
        observations: [obsA, obsB],
        now: new Date("2025-11-02T12:05:00.000Z"),
      },
      {
        repository: repo,
        geminiClient: {
          interactions: {
            create: async () => ({
              id: "inter_filing_date_t1",
              status: "completed",
              outputs: [{ type: "image", data: sampleWebp.toString("base64"), mime_type: "image/webp" }],
              usage: { total_tokens: 120 },
            }),
          },
        },
        imageEncoder: async () => ({
          ok: true,
          webpBuffer: sampleWebp,
          sha256: createHash("sha256").update(sampleWebp).digest("hex"),
        }),
      }
    );
    assert.equal(paintResult.status, "illustration_painted");

    const timeline = await getFrameTimeline(
      { timelineId: DEFAULT_TIMELINE_ID, now: new Date("2025-11-02T12:10:00.000Z") },
      { repository: repo }
    );
    assert.equal(timeline.ok, true);
    if (timeline.ok) {
      assert.deepEqual(timeline.timeline.nodes[0]?.filingDateRange, {
        earliest: "2025-02-14",
        latest: "2025-04-20",
      });
    }
  });

  test("FilingDateRangeSchema rejects inverted ranges", () => {
    assert.equal(
      FilingDateRangeSchema.safeParse({ earliest: "2025-05-01", latest: "2025-02-01" }).success,
      false
    );
  });

  test("public ingestTdlrFiling accepts filedOn formats without timezone day drift and getFrameTimeline fails closed on corrupt stored Project records", async () => {
    const repo = createInMemoryGridlockRepository();
    const htmlC = FROZEN_TABS_2027003697_HTML.replaceAll("TABS2027003697", "TABS2025003003");
    const htmlD = FROZEN_TABS_2027003697_HTML.replaceAll("TABS2027003697", "TABS2025004004");
    const htmlE = FROZEN_TABS_2027003697_HTML.replaceAll("TABS2027003697", "TABS2025005005");
    const pageLoader = async (url: string) => ({
      status: 200,
      headers: {},
      contentType: "text/html",
      body: url.includes("3003") ? htmlC : url.includes("4004") ? htmlD : htmlE,
    });

    const slashWithTime = await ingestTdlrFiling(
      {
        projectNumber: "TABS2025003003",
        filedOn: "02/14/2025 12:00:00 AM",
        now: new Date("2025-11-02T12:00:00.000Z"),
        robotsTxt: "User-agent: *\nAllow: /",
      },
      { repository: repo, pageLoader }
    );
    assert.equal(slashWithTime.status, "ingested");
    assert.equal(slashWithTime.project.filedOn, "2025-02-14");

    const tzLessIso = await ingestTdlrFiling(
      {
        projectNumber: "TABS2025004004",
        filedOn: "2025-03-01T00:30:00",
        now: new Date("2025-11-02T12:00:00.000Z"),
        robotsTxt: "User-agent: *\nAllow: /",
      },
      { repository: repo, pageLoader }
    );
    assert.equal(tzLessIso.status, "ingested");
    assert.equal(tzLessIso.project.filedOn, "2025-03-01");

    const monthName = await ingestTdlrFiling(
      {
        projectNumber: "TABS2025005005",
        filedOn: "Sep 14, 2026",
        now: new Date("2025-11-02T12:00:00.000Z"),
        robotsTxt: "User-agent: *\nAllow: /",
      },
      { repository: repo, pageLoader }
    );
    assert.equal(monthName.status, "ingested");
    assert.equal(monthName.project.filedOn, "2026-09-14");

    const obsC = (await repo.listObservationsByProject("TABS2025003003"))[0]!;
    const sampleWebp = createFixtureWebpBuffer("corrupt-project-check");
    const painted = await bootstrapCanvas(
      {
        timelineId: DEFAULT_TIMELINE_ID,
        observations: [obsC],
        now: new Date("2025-11-02T12:05:00.000Z"),
      },
      {
        repository: repo,
        geminiClient: {
          interactions: {
            create: async () => ({
              id: "inter_corrupt_proj",
              status: "completed",
              outputs: [{ type: "image", data: sampleWebp.toString("base64"), mime_type: "image/webp" }],
              usage: { total_tokens: 100 },
            }),
          },
        },
        imageEncoder: async () => ({
          ok: true,
          webpBuffer: sampleWebp,
          sha256: createHash("sha256").update(sampleWebp).digest("hex"),
        }),
      }
    );
    assert.equal(painted.status, "illustration_painted");

    const corruptRepo = {
      ...repo,
      getProjectByNumber: async () =>
        ({ projectNumber: "TABS9999999999", broken: true }) as unknown as Awaited<
          ReturnType<typeof repo.getProjectByNumber>
        >,
    };
    const failedTimeline = await getFrameTimeline(
      { timelineId: DEFAULT_TIMELINE_ID, now: new Date("2025-11-02T12:10:00.000Z") },
      { repository: corruptRepo }
    );
    assert.equal(failedTimeline.ok, false);
    if (!failedTimeline.ok) {
      assert.equal(failedTimeline.error, "frame_timeline_error");
    }
  });
});
