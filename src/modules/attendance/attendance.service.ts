import { OrganizationRole, Prisma } from "../../generated/prisma/client.js";
import {
  createAttendanceEvidenceKey,
  deleteAttendanceEvidence,
  uploadAttendanceEvidence,
} from "../../lib/object-storage.js";
import { HttpError } from "../../lib/http-error.js";
import { attendanceClock } from "../../lib/attendance-clock.js";
import type { AuthContext } from "../../types/auth.js";
import {
  evaluateAttendanceState,
  getCheckInStatus,
  validateGeofence,
  validateGpsAccuracy,
} from "./attendance.domain.js";
import {
  assertAssignmentTimeVerified,
  isAssignmentTimeVerified,
} from "./attendance.assignment-readiness.js";
import type { AttendanceImageType } from "./attendance.evidence.js";
import {
  assertAttendanceEvidenceReady,
  isAttendanceEvidenceReady,
} from "./attendance.readiness.js";
import * as attendanceRepository from "./attendance.repository.js";
import type {
  AttendanceHistoryQuery,
  CheckInInput,
  CheckOutInput,
} from "./attendance.validation.js";

type AttendanceRow =
  Awaited<ReturnType<typeof attendanceRepository.findMyAttendances>>["attendances"][number];

function attendanceResponse(attendance: AttendanceRow) {
  return {
    id: attendance.id,
    status: attendance.status,
    workDate: attendance.workDate?.toISOString().slice(0, 10) ?? null,
    scheduleSnapshot: {
      workDate: attendance.workDate?.toISOString().slice(0, 10) ?? null,
      startTime: attendance.scheduledStartsAt
        ?.toISOString()
        .slice(11, 16) ?? null,
      endTime: attendance.scheduledEndsAt?.toISOString().slice(11, 16) ?? null,
      timezone: null,
      instantsVerified: false,
    },
    checkInAt: attendance.checkInAt?.toISOString() ?? null,
    checkOutAt: attendance.checkOutAt?.toISOString() ?? null,
    checkInAccuracyMeters: attendance.checkInAccuracyM?.toNumber() ?? null,
    checkOutAccuracyMeters: attendance.checkOutAccuracyM?.toNumber() ?? null,
    evidence: {
      checkInAvailable: Boolean(attendance.checkInPhotoKey),
      checkOutAvailable: Boolean(attendance.checkOutPhotoKey),
    },
    createdAt: attendance.createdAt.toISOString(),
    updatedAt: attendance.updatedAt.toISOString(),
  };
}

async function activeEmployeeScopes(auth: AuthContext) {
  const organizationIds = [
    ...new Set(
      auth.user.memberships
        .filter((membership) => membership.role === OrganizationRole.EMPLOYEE)
        .map((membership) => membership.organization.id),
    ),
  ];
  const scopes = await attendanceRepository.findActiveEmployeeScopes(
    auth.user.id,
    organizationIds,
  );
  if (scopes.length === 0) {
    throw new HttpError(403, "Anda tidak memiliki akses.");
  }
  return scopes;
}

export async function assertEmployeeAccess(auth: AuthContext) {
  await activeEmployeeScopes(auth);
}

export function assertEvidenceReadiness() {
  assertAttendanceEvidenceReady();
}

export async function getStatus(auth: AuthContext) {
  const scopes = await activeEmployeeScopes(auth);
  const now = await attendanceClock.now();
  const assignments = await attendanceRepository.findAssignmentsForStatus(
    scopes,
    now,
  );
  const evidenceReady = isAttendanceEvidenceReady();
  const assignmentStates = assignments.map((assignment) => {
    const timeVerified = isAssignmentTimeVerified(assignment);
    const evaluatedState = timeVerified
      ? evaluateAttendanceState(
          assignment.startsAt,
          assignment.endsAt,
          assignment.attendance,
          now,
        )
      : "UNAVAILABLE" as const;
    const possibleActions =
      evaluatedState === "CHECK_IN_AVAILABLE"
        ? ["CHECK_IN"]
        : evaluatedState === "CHECK_OUT_AVAILABLE"
          ? ["CHECK_OUT"]
          : [];
    const state =
      timeVerified && !evidenceReady && possibleActions.length > 0
        ? "UNAVAILABLE" as const
        : evaluatedState;
    const availableActions =
      timeVerified && evidenceReady ? possibleActions : [];
    return {
      assignmentId: assignment.id,
      state,
      availableActions,
      reason: !timeVerified
        ? "ASSIGNMENT_TIMEZONE_NOT_VERIFIED"
        : !evidenceReady && possibleActions.length > 0
          ? "TEMPORARILY_UNAVAILABLE"
          : null,
      timeReadiness: {
        eligible: timeVerified,
        ...(timeVerified
          ? {}
          : { errorCode: "ASSIGNMENT_TIMEZONE_NOT_VERIFIED" }),
      },
    };
  });

  const priority: Record<string, number> = {
    CHECK_IN_AVAILABLE: 0,
    CHECK_OUT_AVAILABLE: 0,
    WAITING_FOR_CHECK_OUT: 1,
    BEFORE_CHECK_IN_WINDOW: 2,
    CHECK_IN_EXPIRED: 3,
    INCOMPLETE: 4,
    ABSENT: 4,
    COMPLETED: 5,
    UNAVAILABLE: 6,
  };
  const primary =
    [...assignmentStates].sort(
      (first, second) =>
        (priority[first.state] ?? 7) - (priority[second.state] ?? 7) ||
        Number(second.timeReadiness.eligible) -
          Number(first.timeReadiness.eligible),
    )[0] ?? null;
  const primaryState =
    primary?.state ?? "NOT_SCHEDULED";
  return {
    state: primaryState,
    availableActions: primary?.availableActions ?? [],
    reason: primary?.reason ?? null,
    ...(primary ? { assignmentId: primary.assignmentId } : {}),
    assignments: assignmentStates,
  };
}

export async function listMine(
  auth: AuthContext,
  input: AttendanceHistoryQuery,
) {
  const scopes = await activeEmployeeScopes(auth);
  const { attendances, total } = await attendanceRepository.findMyAttendances(
    scopes,
    input,
  );
  return {
    attendances: attendances.map(attendanceResponse),
    pagination: {
      page: input.page,
      limit: input.limit,
      total,
      totalPages: Math.ceil(total / input.limit),
    },
  };
}

export async function detailMine(auth: AuthContext, attendanceId: string) {
  const attendance = await attendanceRepository.findMyAttendance(
    attendanceId,
    await activeEmployeeScopes(auth),
  );
  if (!attendance) {
    throw new HttpError(404, "Absensi tidak ditemukan.");
  }
  return attendanceResponse(attendance);
}

function toNumber(value: Prisma.Decimal | null) {
  return value?.toNumber() ?? null;
}

async function cleanupEvidence(key: string) {
  try {
    await deleteAttendanceEvidence(key);
  } catch (error) {
    console.error(
      "Attendance evidence cleanup failed:",
      error instanceof Error ? error.name : "Unknown error",
    );
  }
}

export async function checkIn(
  auth: AuthContext,
  input: CheckInInput,
  photo: Buffer,
  contentType: AttendanceImageType,
) {
  const scopes = await activeEmployeeScopes(auth);
  const assignment = await attendanceRepository.findOwnedAssignment(
    input.assignmentId,
    scopes,
  );
  if (!assignment) {
    throw new HttpError(404, "Jadwal tidak ditemukan.");
  }
  const verifiedAssignment = assertAssignmentTimeVerified(assignment);
  if (assignment.status !== "PUBLISHED") {
    throw new HttpError(409, "Jadwal belum dapat digunakan untuk absensi.");
  }
  assertEvidenceReadiness();
  validateGpsAccuracy(input.accuracy);
  validateGeofence(
    input.latitude,
    input.longitude,
    toNumber(assignment.organization.worksiteLatitude),
    toNumber(assignment.organization.worksiteLongitude),
  );
  const checkInAt = await attendanceClock.now();
  const status = getCheckInStatus(assignment.startsAt, checkInAt);
  const key = createAttendanceEvidenceKey(
    assignment.organizationId,
    assignment.employeeId,
    assignment.id,
    "check-in",
    contentType,
  );
  let uploaded = false;
  try {
    await uploadAttendanceEvidence(key, photo, contentType);
    uploaded = true;
    const result = await attendanceRepository.createCheckIn(
      assignment.id,
      assignment.organizationId,
      assignment.employeeId,
      auth.user.id,
      {
        status,
        checkInAt,
        checkInLat: input.latitude,
        checkInLng: input.longitude,
        checkInAccuracyM: input.accuracy,
        checkInPhotoKey: key,
        expectedWorkDate: verifiedAssignment.workDate,
        expectedStartTime: verifiedAssignment.startTime,
        expectedEndTime: verifiedAssignment.endTime,
        expectedTimezone: verifiedAssignment.timezone,
        expectedStartsAt: verifiedAssignment.startsAt,
        expectedEndsAt: verifiedAssignment.endsAt,
      },
    );
    if ("error" in result) {
      throw new HttpError(
        409,
        "Jadwal berubah dan tidak dapat digunakan untuk absensi.",
      );
    }
    return attendanceResponse(result.attendance);
  } catch (error) {
    if (uploaded) await cleanupEvidence(key);
    if (attendanceRepository.isUniqueConstraintError(error)) {
      throw new HttpError(
        409,
        "Check-in untuk jadwal ini sudah tercatat.",
        undefined,
        "ATTENDANCE_ALREADY_EXISTS",
      );
    }
    if (attendanceRepository.isTransactionConflictError(error)) {
      throw new HttpError(
        409,
        "Absensi sedang diproses; silakan coba lagi.",
        undefined,
        "ATTENDANCE_CONFLICT",
      );
    }
    throw error;
  }
}

export async function checkOut(
  auth: AuthContext,
  input: CheckOutInput,
  photo: Buffer,
  contentType: AttendanceImageType,
) {
  const scopes = await activeEmployeeScopes(auth);
  const attendance = await attendanceRepository.findOwnedAttendanceForCheckOut(
    input.attendanceId,
    scopes,
  );
  if (!attendance) {
    throw new HttpError(404, "Absensi tidak ditemukan.");
  }
  const assignment = assertAssignmentTimeVerified(attendance.assignment);
  if (
    attendance.workDate?.getTime() !== assignment.workDate.getTime() ||
    attendance.scheduledStartsAt?.getTime() !== assignment.startsAt.getTime() ||
    attendance.scheduledEndsAt?.getTime() !== assignment.endsAt.getTime()
  ) {
    throw new HttpError(
      503,
      "Jadwal absensi tidak lagi cocok dengan snapshot yang terverifikasi.",
      undefined,
      "ASSIGNMENT_TIMEZONE_NOT_VERIFIED",
    );
  }
  assertEvidenceReadiness();
  if (!attendance.checkInAt) {
    throw new HttpError(
      409,
      "Check-in belum tercatat.",
      undefined,
      "CHECK_IN_REQUIRED",
    );
  }
  if (attendance.checkOutAt) {
    throw new HttpError(
      409,
      "Check-out sudah tercatat.",
      undefined,
      "CHECK_OUT_ALREADY_COMPLETED",
    );
  }
  if (!attendance.scheduledEndsAt) {
    throw new HttpError(
      503,
      "Layanan absensi sementara tidak tersedia.",
      undefined,
      "ATTENDANCE_UNAVAILABLE",
    );
  }

  validateGpsAccuracy(input.accuracy);
  validateGeofence(
    input.latitude,
    input.longitude,
    toNumber(attendance.organization.worksiteLatitude),
    toNumber(attendance.organization.worksiteLongitude),
  );
  const checkOutAt = await attendanceClock.now();
  if (checkOutAt.getTime() < attendance.scheduledEndsAt.getTime()) {
    throw new HttpError(
      422,
      "Check-out belum tersedia.",
      undefined,
      "EARLY_CHECK_OUT",
    );
  }

  const key = createAttendanceEvidenceKey(
    attendance.organizationId,
    attendance.employeeId,
    attendance.id,
    "check-out",
    contentType,
  );
  let uploaded = false;
  try {
    await uploadAttendanceEvidence(key, photo, contentType);
    uploaded = true;
    const result = await attendanceRepository.completeCheckOut(
      attendance.id,
      attendance.organizationId,
      attendance.employeeId,
      auth.user.id,
      {
        checkOutAt,
        checkOutLat: input.latitude,
        checkOutLng: input.longitude,
        checkOutAccuracyM: input.accuracy,
        checkOutPhotoKey: key,
        expectedWorkDate: assignment.workDate,
        expectedStartsAt: assignment.startsAt,
        expectedEndsAt: assignment.endsAt,
        expectedStartTime: assignment.startTime,
        expectedEndTime: assignment.endTime,
        expectedTimezone: assignment.timezone,
      },
    );
    if ("error" in result) {
      if (result.error === "missing") {
        throw new HttpError(404, "Absensi tidak ditemukan.");
      }
      if (result.error === "check-in") {
        throw new HttpError(409, "Check-in belum tercatat.");
      }
      if (result.error === "early") {
        throw new HttpError(422, "Check-out belum tersedia.");
      }
      if (result.error === "schedule") {
        throw new HttpError(
          503,
          "Layanan absensi sementara tidak tersedia.",
          undefined,
          "ATTENDANCE_UNAVAILABLE",
        );
      }
      if (result.error === "schedule-unverified") {
        throw new HttpError(
          503,
          "Jadwal absensi tidak lagi cocok dengan snapshot yang terverifikasi.",
          undefined,
          "ASSIGNMENT_TIMEZONE_NOT_VERIFIED",
        );
      }
      throw new HttpError(
        409,
        "Check-out sudah tercatat.",
        undefined,
        "CHECK_OUT_ALREADY_COMPLETED",
      );
    }
    return attendanceResponse(result.attendance);
  } catch (error) {
    if (uploaded) await cleanupEvidence(key);
    if (attendanceRepository.isTransactionConflictError(error)) {
      throw new HttpError(
        409,
        "Absensi sedang diproses; silakan coba lagi.",
        undefined,
        "ATTENDANCE_CONFLICT",
      );
    }
    throw error;
  }
}
