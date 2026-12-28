import { attendanceTestControlsEnabled } from "../../config/env.js";
import {
  closeAttendanceWorkerPool,
  runAttendanceEvaluationJob,
} from "./attendance.worker.js";

const evaluationIntervalMs = 60_000;

export function startAttendanceScheduler() {
  let activeRun: Promise<void> | null = null;

  const trigger = () => {
    if (activeRun) return activeRun;
    activeRun = runAttendanceEvaluationJob(undefined, {
      testOnly: attendanceTestControlsEnabled,
    })
      .then(() => undefined)
      .catch((error: unknown) => {
        console.error(
          JSON.stringify({
            event: "attendance_scheduler_run_failed",
            errorType: error instanceof Error ? error.name : "UnknownError",
          }),
        );
      })
      .finally(() => {
        activeRun = null;
      });
    return activeRun;
  };

  const timer = setInterval(() => {
    void trigger();
  }, evaluationIntervalMs);
  void trigger();
  console.info(
    JSON.stringify({
      event: "attendance_scheduler_started",
      intervalMs: evaluationIntervalMs,
    }),
  );

  return async function stopAttendanceScheduler() {
    clearInterval(timer);
    if (activeRun) await activeRun;
    await closeAttendanceWorkerPool();
    console.info(JSON.stringify({ event: "attendance_scheduler_stopped" }));
  };
}
