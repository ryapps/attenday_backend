import "dotenv/config";
import { Temporal } from "@js-temporal/polyfill";
import prisma from "../src/lib/prisma.js";
import { buildInterval, ScheduleTimeError } from "../src/modules/schedule/schedule.time.js";

type AssignmentRow = {
  id: string;
  workDate: string;
  startsAt: Date;
  endsAt: Date;
  timezoneSnapshot: string | null;
  startTimeSnapshot: string | null;
  endTimeSnapshot: string | null;
  currentTimezone: string | null;
  currentStartTime: string | null;
  currentEndTime: string | null;
  attendanceCount: bigint;
  swapCount: bigint;
};

const recommendations = {
  SAFE_TO_RECONSTRUCT:
    "No timestamp rewrite is needed; retain the captured timezone and local-time snapshots.",
  HISTORICAL_TIMEZONE_UNKNOWN:
    "Do not use the current organization timezone as historical evidence; require an approved source or manual review.",
  SHIFT_SNAPSHOT_UNKNOWN:
    "Recover the assignment's original local start/end times from an authoritative historical source.",
  TIMESTAMP_INCONSISTENT:
    "Do not update automatically; investigate the stored instants and authoritative source records.",
  REQUIRES_MANUAL_REVIEW:
    "Review related attendance/swap history and approve a record-specific preservation plan.",
} as const;

function categoryFor(row: AssignmentRow) {
  if (row.endsAt.getTime() <= row.startsAt.getTime()) {
    return {
      category: "TIMESTAMP_INCONSISTENT" as const,
      proposed: null,
    };
  }
  if (Number(row.attendanceCount) > 0 || Number(row.swapCount) > 0) {
    return { category: "REQUIRES_MANUAL_REVIEW" as const, proposed: null };
  }
  if (!row.timezoneSnapshot) {
    return { category: "HISTORICAL_TIMEZONE_UNKNOWN" as const, proposed: null };
  }
  if (!row.startTimeSnapshot || !row.endTimeSnapshot) {
    return { category: "SHIFT_SNAPSHOT_UNKNOWN" as const, proposed: null };
  }
  try {
    const interval = buildInterval(
      row.workDate,
      row.startTimeSnapshot,
      row.endTimeSnapshot,
      row.timezoneSnapshot,
    );
    if (
      interval.startsAt.getTime() !== row.startsAt.getTime() ||
      interval.endsAt.getTime() !== row.endsAt.getTime()
    ) {
      return { category: "TIMESTAMP_INCONSISTENT" as const, proposed: interval };
    }
    return { category: "SAFE_TO_RECONSTRUCT" as const, proposed: interval };
  } catch (error) {
    if (error instanceof ScheduleTimeError) {
      return { category: "REQUIRES_MANUAL_REVIEW" as const, proposed: null };
    }
    throw error;
  }
}

async function main() {
  const columns = await prisma.$queryRaw<Array<{ column_name: string }>>`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'ShiftAssignment'
  `;
  const existing = new Set(columns.map((column) => column.column_name));
  const optionalColumn = (name: string) =>
    existing.has(name) ? `a."${name}"` : "NULL::text";

  const rows = await prisma.$queryRawUnsafe<AssignmentRow[]>(`
    SELECT
      a."id",
      a."workDate"::text AS "workDate",
      a."startsAt",
      a."endsAt",
      ${optionalColumn("timezone")} AS "timezoneSnapshot",
      ${optionalColumn("startTime")} AS "startTimeSnapshot",
      ${optionalColumn("endTime")} AS "endTimeSnapshot",
      o."timezone" AS "currentTimezone",
      s."startTime" AS "currentStartTime",
      s."endTime" AS "currentEndTime",
      (SELECT COUNT(*) FROM "Attendance" at WHERE at."assignmentId" = a."id")
        AS "attendanceCount",
      (SELECT COUNT(*) FROM "ShiftSwapRequest" sw
        WHERE sw."sourceAssignmentId" = a."id"
           OR sw."targetAssignmentId" = a."id")
        AS "swapCount"
    FROM "ShiftAssignment" a
    LEFT JOIN "Organization" o ON o."id" = a."organizationId"
    LEFT JOIN "Shift" s ON s."id" = a."shiftId"
    ORDER BY a."id" ASC
  `);

  const counts = {
    SAFE_TO_RECONSTRUCT: 0,
    HISTORICAL_TIMEZONE_UNKNOWN: 0,
    SHIFT_SNAPSHOT_UNKNOWN: 0,
    TIMESTAMP_INCONSISTENT: 0,
    REQUIRES_MANUAL_REVIEW: 0,
  };
  const samples = new Map<string, Array<Record<string, string | null>>>();
  const observations = {
    missingTimezoneSnapshot: 0,
    missingStartTimeSnapshot: 0,
    missingEndTimeSnapshot: 0,
    withAttendance: 0,
    withSwapRequests: 0,
  };

  for (const row of rows) {
    if (!row.timezoneSnapshot) observations.missingTimezoneSnapshot++;
    if (!row.startTimeSnapshot) observations.missingStartTimeSnapshot++;
    if (!row.endTimeSnapshot) observations.missingEndTimeSnapshot++;
    if (Number(row.attendanceCount) > 0) observations.withAttendance++;
    if (Number(row.swapCount) > 0) observations.withSwapRequests++;
    const result = categoryFor(row);
    counts[result.category]++;
    const categorySamples = samples.get(result.category) ?? [];
    if (categorySamples.length < 5) {
      categorySamples.push({
        assignment: `${row.id.slice(0, 8)}…`,
        workDate: row.workDate,
        currentStartsAt: row.startsAt.toISOString(),
        currentEndsAt: row.endsAt.toISOString(),
        currentOrganizationTimezone: row.currentTimezone,
        currentShiftStartTime: row.currentStartTime,
        currentShiftEndTime: row.currentEndTime,
        proposedStartsAt: result.proposed?.startsAt.toISOString() ?? null,
        proposedEndsAt: result.proposed?.endsAt.toISOString() ?? null,
      });
      samples.set(result.category, categorySamples);
    }
  }

  const output = {
    mode: "DRY_RUN_READ_ONLY",
    totalAssignments: rows.length,
    asOfUtcDate: Temporal.Now.plainDateISO("UTC").toString(),
    observations,
    categories: Object.fromEntries(
      Object.entries(counts).map(([category, count]) => [
        category,
        { count, recommendation: recommendations[category as keyof typeof recommendations] },
      ]),
    ),
    samples: Object.fromEntries(samples),
  };
  console.log(JSON.stringify(output, null, 2));
}

main()
  .catch((error: unknown) => {
    console.error(
      "Schedule timezone audit failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
