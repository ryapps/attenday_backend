import { deleteAttendanceEvidence } from "../../lib/object-storage.js";
import prisma from "../../lib/prisma.js";

export const attendanceTestOrganizationName =
  "ATTENDAY_ATTENDANCE_TEST_ORGANIZATION";
export const attendanceTestEmployeeCode = "ATTENDAY_ATTENDANCE_TEST_EMPLOYEE";
export const attendanceTestAssignmentMarker =
  "ATTENDAY_ATTENDANCE_TEST_FIXTURE";

export async function resetAttendanceTestRecords(
  organizationId: string,
  employeeId: string,
) {
  return prisma.$transaction(async (transaction) => {
    const assignments = await transaction.shiftAssignment.findMany({
      where: {
        organizationId,
        employeeId,
        notes: attendanceTestAssignmentMarker,
        organization: { is: { name: attendanceTestOrganizationName } },
        employee: { is: { employeeCode: attendanceTestEmployeeCode } },
      },
      select: { id: true },
    });
    if (assignments.length === 0) return 0;

    const assignmentIds = assignments.map(({ id }) => id);
    const attendanceRows = await transaction.attendance.findMany({
      where: {
        organizationId,
        employeeId,
        assignmentId: { in: assignmentIds },
      },
      select: {
        checkInPhotoKey: true,
        checkOutPhotoKey: true,
      },
    });
    for (const attendance of attendanceRows) {
      for (const key of [
        attendance.checkInPhotoKey,
        attendance.checkOutPhotoKey,
      ]) {
        if (key) await deleteAttendanceEvidence(key);
      }
    }

    const result = await transaction.attendance.deleteMany({
      where: {
        organizationId,
        employeeId,
        assignmentId: { in: assignmentIds },
      },
    });
    return result.count;
  });
}
