import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { env } from "../../config/env.js";
import { attendanceClock } from "../../lib/attendance-clock.js";
import {
  runAttendanceEvaluation,
  type AttendanceEvaluationSummary,
} from "./attendance.evaluation.service.js";

const advisoryLockKeys = [47_111, 5] as const;
const lockPool = new Pool({ connectionString: env.DATABASE_URL, max: 2 });

function errorMetadata(error: unknown) {
  if (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return { errorType: error.name, errorCode: error.code };
  }
  return {
    errorType: error instanceof Error ? error.name : "UnknownError",
  };
}

const emptySummary = (): AttendanceEvaluationSummary => ({
  processed: 0,
  absentCreated: 0,
  absentUpdated: 0,
  incompleteUpdated: 0,
  skipped: 0,
  failed: 0,
});

export async function runAttendanceEvaluationJob(
  now: Date | undefined = undefined,
  options: { testOnly?: boolean } = {},
) {
  const executionId = randomUUID();
  const startedAt = new Date();
  let client: PoolClient | null = null;
  let lockAcquired = false;

  try {
    client = await lockPool.connect();
    const lockResult = await client.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_lock($1, $2) AS acquired",
      [...advisoryLockKeys],
    );
    lockAcquired = lockResult.rows[0]?.acquired === true;
    if (!lockAcquired) {
      console.info(
        JSON.stringify({
          event: "attendance_evaluation_skipped",
          executionId,
          reason: "another_instance_running",
          startedAt: startedAt.toISOString(),
          finishedAt: new Date().toISOString(),
          ...emptySummary(),
        }),
      );
      return { lockAcquired: false, summary: emptySummary() };
    }

    const summary = await runAttendanceEvaluation(
      now ?? (await attendanceClock.now()),
      {
      executionId,
      testOnly: options.testOnly,
      },
    );
    console.info(
      JSON.stringify({
        event: "attendance_evaluation_completed",
        executionId,
        startedAt: startedAt.toISOString(),
        finishedAt: new Date().toISOString(),
        ...summary,
      }),
    );
    return { lockAcquired: true, summary };
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "attendance_evaluation_job_failed",
        executionId,
        startedAt: startedAt.toISOString(),
        finishedAt: new Date().toISOString(),
        ...errorMetadata(error),
      }),
    );
    throw error;
  } finally {
    if (client) {
      try {
        if (lockAcquired) {
          await client.query("SELECT pg_advisory_unlock($1, $2)", [
            ...advisoryLockKeys,
          ]);
        }
        client.release();
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "attendance_evaluation_lock_release_failed",
            executionId,
            ...errorMetadata(error),
          }),
        );
        client.release(
          error instanceof Error ? error : new Error("Lock release failed"),
        );
        throw error;
      }
    }
  }
}

export async function closeAttendanceWorkerPool() {
  await lockPool.end();
}
