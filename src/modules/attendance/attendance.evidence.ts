import { fileTypeFromBuffer } from "file-type";
import { HttpError } from "../../lib/http-error.js";

export const MAX_ATTENDANCE_EVIDENCE_SIZE = 5 * 1024 * 1024;
export type AttendanceImageType = "image/jpeg" | "image/png" | "image/webp";

function isAttendanceImageType(value: string): value is AttendanceImageType {
  return (
    value === "image/jpeg" ||
    value === "image/png" ||
    value === "image/webp"
  );
}

export async function validateAttendanceSelfie(buffer: Buffer) {
  if (buffer.length === 0) {
    throw new HttpError(
      400,
      "Foto bukti tidak boleh kosong.",
      undefined,
      "INVALID_EVIDENCE",
    );
  }
  if (buffer.length > MAX_ATTENDANCE_EVIDENCE_SIZE) {
    throw new HttpError(
      413,
      "Ukuran file maksimal 5 MB.",
      undefined,
      "EVIDENCE_TOO_LARGE",
    );
  }

  const type = await fileTypeFromBuffer(buffer);
  if (!type || !isAttendanceImageType(type.mime)) {
    throw new HttpError(
      400,
      "Format foto harus JPEG, PNG, atau WebP.",
      undefined,
      "INVALID_EVIDENCE",
    );
  }
  return type.mime;
}
