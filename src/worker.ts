import "dotenv/config";
import { startAttendanceScheduler } from "./modules/attendance/attendance.scheduler.js";

const stopScheduler = startAttendanceScheduler();
let shutdown: Promise<void> | null = null;

function stop() {
  if (shutdown) return shutdown;
  shutdown = stopScheduler().catch((error: unknown) => {
    console.error(
      JSON.stringify({
        event: "attendance_scheduler_shutdown_failed",
        errorType: error instanceof Error ? error.name : "UnknownError",
      }),
    );
    process.exitCode = 1;
  });
  return shutdown;
}

process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());
