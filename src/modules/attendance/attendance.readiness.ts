import { env } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";
import { resolveAttendanceEvidenceStorageConfig } from "../../lib/attendance-evidence-storage.js";

export function isAttendanceEvidenceReady() {
  if (!env.ATTENDANCE_EVIDENCE_PRIVATE_ACCESS_VERIFIED) {
    return false;
  }
  try {
    resolveAttendanceEvidenceStorageConfig();
    return true;
  } catch (error) {
    if (error instanceof HttpError) {
      return false;
    }
    throw error;
  }
}

export function assertAttendanceEvidenceReady() {
  if (!isAttendanceEvidenceReady()) {
    throw new HttpError(
      503,
      "Layanan absensi sementara tidak tersedia.",
      undefined,
      "ATTENDANCE_UNAVAILABLE",
    );
  }
}
