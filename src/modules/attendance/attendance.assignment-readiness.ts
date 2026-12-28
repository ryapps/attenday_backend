import { HttpError } from "../../lib/http-error.js";
import { buildInterval, ScheduleTimeError } from "../schedule/schedule.time.js";

export interface AssignmentTimeSnapshot {
  workDate: Date;
  startTime: string | null;
  endTime: string | null;
  timezone: string | null;
  startsAt: Date;
  endsAt: Date;
}

export type VerifiedAssignmentTimeSnapshot = Omit<
  AssignmentTimeSnapshot,
  "startTime" | "endTime" | "timezone"
> & {
  startTime: string;
  endTime: string;
  timezone: string;
};

export function isAssignmentTimeVerified(
  assignment: AssignmentTimeSnapshot | null,
): boolean {
  if (
    !assignment?.startTime ||
    !assignment.endTime ||
    !assignment.timezone ||
    !Number.isFinite(assignment.workDate.getTime()) ||
    !Number.isFinite(assignment.startsAt.getTime()) ||
    !Number.isFinite(assignment.endsAt.getTime()) ||
    assignment.endsAt.getTime() <= assignment.startsAt.getTime()
  ) {
    return false;
  }

  try {
    const expected = buildInterval(
      assignment.workDate.toISOString().slice(0, 10),
      assignment.startTime,
      assignment.endTime,
      assignment.timezone,
    );
    return (
      expected.startsAt.getTime() === assignment.startsAt.getTime() &&
      expected.endsAt.getTime() === assignment.endsAt.getTime()
    );
  } catch (error) {
    if (error instanceof ScheduleTimeError) return false;
    throw error;
  }
}

export function assertAssignmentTimeVerified(
  assignment: AssignmentTimeSnapshot | null,
): VerifiedAssignmentTimeSnapshot {
  if (
    !assignment ||
    !assignment.startTime ||
    !assignment.endTime ||
    !assignment.timezone ||
    !isAssignmentTimeVerified(assignment)
  ) {
    throw new HttpError(
      503,
      "Jadwal belum memiliki snapshot waktu yang terverifikasi.",
      undefined,
      "ASSIGNMENT_TIMEZONE_NOT_VERIFIED",
    );
  }
  return {
    ...assignment,
    startTime: assignment.startTime,
    endTime: assignment.endTime,
    timezone: assignment.timezone,
  };
}
