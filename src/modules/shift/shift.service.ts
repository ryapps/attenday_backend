import { HttpError } from "../../lib/http-error.js";
import type { AuthContext } from "../../types/auth.js";
import * as shiftRepository from "./shift.repository.js";
import {
  durationMinutes,
  type CreateShiftInput,
  type UpdateShiftInput,
} from "./shift.validation.js";

async function assertOwner(auth: AuthContext, organizationId: string) {
  if (!(await shiftRepository.isOwner(auth.user.id, organizationId))) {
    throw new HttpError(403, "Anda tidak memiliki akses.");
  }
}

function withDuration<T extends { startTime: string; endTime: string }>(
  shift: T,
) {
  return {
    ...shift,
    durationMinutes: durationMinutes(shift.startTime, shift.endTime),
  };
}

export async function list(
  auth: AuthContext,
  organizationId: string,
  activeOnly: boolean,
) {
  await assertOwner(auth, organizationId);
  const shifts = await shiftRepository.findByOrganizationId(
    organizationId,
    activeOnly,
  );
  return shifts.map(withDuration);
}

export async function create(
  auth: AuthContext,
  organizationId: string,
  input: CreateShiftInput,
) {
  await assertOwner(auth, organizationId);
  return withDuration(await shiftRepository.create(organizationId, input));
}

export async function update(
  auth: AuthContext,
  organizationId: string,
  shiftId: string,
  input: UpdateShiftInput,
) {
  await assertOwner(auth, organizationId);
  const current = await shiftRepository.findById(organizationId, shiftId);
  if (!current) throw new HttpError(404, "Shift tidak ditemukan.");
  const startTime = input.startTime ?? current.startTime;
  const endTime = input.endTime ?? current.endTime;
  if (startTime === endTime) {
    throw new HttpError(400, "Waktu mulai dan selesai tidak boleh sama.");
  }
  const updated = await shiftRepository.update(organizationId, shiftId, {
    ...input,
    startTime,
    endTime,
  });
  if ("error" in updated) {
    if (updated.error === "missing") {
      throw new HttpError(404, "Shift tidak ditemukan.");
    }
    throw new HttpError(
      409,
      "Kapasitas shift tidak boleh lebih kecil dari assignment yang sudah ada.",
      [
        { path: "capacity", message: `Masih ada ${updated.filled} assignment.` },
      ],
      "SHIFT_CAPACITY_BELOW_EXISTING_ASSIGNMENTS",
    );
  }
  return withDuration(
    updated.shift,
  );
}

export async function remove(
  auth: AuthContext,
  organizationId: string,
  shiftId: string,
) {
  await assertOwner(auth, organizationId);
  const current = await shiftRepository.findById(organizationId, shiftId);
  if (!current) throw new HttpError(404, "Shift tidak ditemukan.");
  if (await shiftRepository.hasAssignments(shiftId)) {
    throw new HttpError(
      409,
      "Shift sudah digunakan dalam assignment dan tidak dapat dihapus.",
    );
  }
  await shiftRepository.deleteShift(organizationId, shiftId);
}
