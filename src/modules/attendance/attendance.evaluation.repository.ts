import {
  EmployeeStatus,
  Prisma,
} from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import { evaluateAutomaticAttendanceStatus } from "./attendance.domain.js";
import { isAssignmentTimeVerified } from "./attendance.assignment-readiness.js";
import {
  attendanceTestAssignmentMarker,
  attendanceTestEmployeeCode,
  attendanceTestOrganizationName,
} from "./attendance-test-data.js";

export type EvaluationOutcome =
  | "skipped"
  | "absent-created"
  | "absent-updated"
  | "incomplete-updated";

export function findCandidateAssignmentIds(
  now: Date,
  after: { id: string; endsAt: Date } | null,
  limit: number,
  testOnly = false,
) {
  const checkInDeadline = new Date(now.getTime() - 60 * 60_000);
  return prisma.shiftAssignment.findMany({
    where: {
      status: "PUBLISHED",
      endsAt: { lt: now },
      employee: { is: { status: EmployeeStatus.ACTIVE } },
      AND: [
        ...(testOnly
          ? [
              {
                notes: attendanceTestAssignmentMarker,
                organization: { is: { name: attendanceTestOrganizationName } },
                employee: { is: { employeeCode: attendanceTestEmployeeCode } },
              },
            ]
          : []),
        ...(after
          ? [
              {
                OR: [
                  { endsAt: { gt: after.endsAt } },
                  { endsAt: after.endsAt, id: { gt: after.id } },
                ],
              },
            ]
          : []),
        {
          OR: [
            {
              attendance: { is: null },
              startsAt: { lt: checkInDeadline },
            },
            {
              attendance: {
                is: {
                  checkInAt: null,
                  checkOutAt: null,
                  status: { not: "ABSENT" },
                },
              },
              startsAt: { lt: checkInDeadline },
            },
            {
              attendance: {
                is: {
                  checkInAt: { not: null },
                  checkOutAt: null,
                  status: { not: "INCOMPLETE" },
                },
              },
            },
          ],
        },
      ],
    },
    orderBy: [{ endsAt: "asc" }, { id: "asc" }],
    take: limit,
    select: { id: true, endsAt: true },
  });
}

export async function evaluateAssignment(
  assignmentId: string,
  now: Date,
): Promise<EvaluationOutcome> {
  return prisma.$transaction(async (transaction) => {
    const locked = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "ShiftAssignment"
      WHERE "id" = ${assignmentId}
      FOR UPDATE SKIP LOCKED
    `;
    if (locked.length === 0) return "skipped";

    const assignment = await transaction.shiftAssignment.findUnique({
      where: { id: assignmentId },
      select: {
        id: true,
        organizationId: true,
        employeeId: true,
        workDate: true,
        startTime: true,
        endTime: true,
        timezone: true,
        startsAt: true,
        endsAt: true,
        status: true,
        employee: { select: { status: true } },
        organization: { select: { id: true } },
        attendance: {
          select: {
            id: true,
            checkInAt: true,
            checkOutAt: true,
            status: true,
          },
        },
      },
    });
    if (
      !assignment ||
      assignment.status !== "PUBLISHED" ||
      assignment.employee.status !== EmployeeStatus.ACTIVE ||
      !assignment.organization ||
      !isAssignmentTimeVerified(assignment)
    ) {
      return "skipped";
    }

    if (assignment.attendance?.checkOutAt) return "skipped";
    const automaticStatus = evaluateAutomaticAttendanceStatus(
      assignment.startsAt,
      assignment.endsAt,
      assignment.attendance,
      now,
    );
    if (!automaticStatus) return "skipped";
    if (
      automaticStatus === "ABSENT" &&
      assignment.attendance?.status === "ABSENT"
    ) {
      return "skipped";
    }
    if (
      automaticStatus === "INCOMPLETE" &&
      assignment.attendance?.status === "INCOMPLETE"
    ) {
      return "skipped";
    }

    if (automaticStatus === "ABSENT") {
      if (!assignment.attendance) {
        await transaction.attendance.create({
          data: {
            organizationId: assignment.organizationId,
            employeeId: assignment.employeeId,
            assignmentId: assignment.id,
            workDate: assignment.workDate,
            scheduledStartsAt: assignment.startsAt,
            scheduledEndsAt: assignment.endsAt,
            status: "ABSENT",
          },
          select: { id: true },
        });
        return "absent-created";
      }

      const updated = await transaction.attendance.updateMany({
        where: {
          id: assignment.attendance.id,
          checkInAt: null,
          checkOutAt: null,
          status: { not: "ABSENT" },
        },
        data: { status: "ABSENT" },
      });
      return updated.count === 1 ? "absent-updated" : "skipped";
    }

    const updated = await transaction.attendance.updateMany({
      where: {
        id: assignment.attendance?.id,
        checkInAt: { not: null },
        checkOutAt: null,
        status: { not: "INCOMPLETE" },
      },
      data: { status: "INCOMPLETE" },
    });
    return updated.count === 1 ? "incomplete-updated" : "skipped";
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export function isUniqueConstraintError(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export function isTransactionConflictError(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  );
}
