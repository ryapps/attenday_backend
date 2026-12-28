import {
  EmployeeStatus,
  OrganizationRole,
  Prisma,
} from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import type {
  BulkUpdateScheduleInput,
  BulkScheduleInput,
  CreateScheduleInput,
  UpdateScheduleInput,
} from "./schedule.validation.js";
import {
  dateToUtc,
} from "./schedule.validation.js";
import { buildInterval, ScheduleTimeError } from "./schedule.time.js";

const scheduleSelect = {
  id: true,
  organizationId: true,
  employeeId: true,
  shiftId: true,
  workDate: true,
  startTime: true,
  endTime: true,
  timezone: true,
  startsAt: true,
  endsAt: true,
  status: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  employee: {
    select: {
      id: true,
      userId: true,
      fullName: true,
      position: true,
      status: true,
      user: {
        select: {
          name: true,
          email: true,
          phone: true,
          photoProfile: true,
        },
      },
    },
  },
  shift: {
    select: {
      id: true,
      name: true,
      startTime: true,
      endTime: true,
      capacity: true,
      isActive: true,
    },
  },
} as const;

export function findOwnerOrganizationIds(userId: string) {
  return prisma.organizationMembership.findMany({
    where: { userId, role: OrganizationRole.OWNER },
    select: { organizationId: true },
  });
}

export function findEmployeeOrganizationIds(
  userId: string,
  organizationIds: string[],
) {
  return prisma.employee.findMany({
    where: {
      userId,
      organizationId: { in: organizationIds },
      status: EmployeeStatus.ACTIVE,
    },
    select: { id: true, organizationId: true },
  });
}

export function findEmployeeOrganization(
  employeeId: string,
  organizationIds: string[],
) {
  return prisma.employee.findFirst({
    where: {
      id: employeeId,
      organizationId: { in: organizationIds },
      status: EmployeeStatus.ACTIVE,
    },
    select: { organizationId: true },
  });
}

export function findSchedules(
  organizationIds: string[],
  input: {
    startDate: string;
    endDate: string;
    employeeId?: string;
    shiftId?: string;
    page?: number;
    limit?: number;
    employeeIds?: string[];
  },
) {
  const where: Prisma.ShiftAssignmentWhereInput = {
    ...(input.employeeIds
      ? { employeeId: { in: input.employeeIds } }
      : { organizationId: { in: organizationIds } }),
    workDate: {
      gte: dateToUtc(input.startDate),
      lte: dateToUtc(input.endDate),
    },
    ...(input.employeeId ? { employeeId: input.employeeId } : {}),
    ...(input.shiftId ? { shiftId: input.shiftId } : {}),
  };
  const page = input.page ?? 1;
  const limit = input.limit ?? 20;
  return prisma.$transaction([
    prisma.shiftAssignment.findMany({
      where,
      orderBy: [{ workDate: "asc" }, { startsAt: "asc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
      select: scheduleSelect,
    }),
    prisma.shiftAssignment.count({ where }),
  ]);
}

export async function findCapacitySummaries(
  organizationIds: string[],
  input: { startDate: string; endDate: string; shiftId?: string },
) {
  const dateStart = dateToUtc(input.startDate);
  const dateEnd = dateToUtc(input.endDate);
  const [shifts, counts] = await prisma.$transaction([
    prisma.shift.findMany({
      where: {
        organizationId: { in: organizationIds },
        ...(input.shiftId ? { id: input.shiftId } : {}),
      },
      select: { id: true, capacity: true },
    }),
    prisma.shiftAssignment.groupBy({
      by: ["shiftId", "workDate"],
      where: {
        organizationId: { in: organizationIds },
        shiftId: { not: null },
        workDate: { gte: dateStart, lte: dateEnd },
        ...(input.shiftId ? { shiftId: input.shiftId } : {}),
      },
      _count: { _all: true },
    }),
  ]);
  const countByKey = new Map(
    counts.map((item) => [
      `${item.shiftId}:${item.workDate.toISOString().slice(0, 10)}`,
      item._count._all,
    ]),
  );
  const summaries = [];
  for (const shift of shifts) {
    for (
      let date = new Date(dateStart);
      date <= dateEnd;
      date.setUTCDate(date.getUTCDate() + 1)
    ) {
      const workDate = date.toISOString().slice(0, 10);
      const filled = countByKey.get(`${shift.id}:${workDate}`) ?? 0;
      summaries.push({
        shiftId: shift.id,
        workDate,
        capacity: shift.capacity,
        filled,
        remaining: Math.max(shift.capacity - filled, 0),
        isFull: filled >= shift.capacity,
      });
    }
  }
  return summaries;
}

export function findSchedule(id: string, organizationIds: string[]) {
  return prisma.shiftAssignment.findFirst({
    where: { id, organizationId: { in: organizationIds } },
    select: scheduleSelect,
  });
}

export function findSchedulesByIds(ids: string[], organizationIds: string[]) {
  return prisma.shiftAssignment.findMany({
    where: { id: { in: ids }, organizationId: { in: organizationIds } },
    select: { id: true, organizationId: true },
  });
}

export function findUnscheduledEmployees(
  organizationIds: string[],
  workDate: string,
) {
  return prisma.employee.findMany({
    where: {
      organizationId: { in: organizationIds },
      status: EmployeeStatus.ACTIVE,
      assignments: {
        none: { workDate: dateToUtc(workDate) },
      },
    },
    orderBy: [{ fullName: "asc" }, { id: "asc" }],
    select: {
      id: true,
      userId: true,
      fullName: true,
      position: true,
      user: {
        select: {
          name: true,
          email: true,
          phone: true,
          photoProfile: true,
        },
      },
    },
  });
}

async function lockEmployee(
  transaction: Prisma.TransactionClient,
  employeeId: string,
) {
  await transaction.$queryRaw`
    WITH lock AS (
      SELECT pg_advisory_xact_lock(hashtext(${employeeId}))
    )
    SELECT 1::int AS locked FROM lock
  `;
}

async function lockShift(
  transaction: Prisma.TransactionClient,
  shiftId: string,
) {
  await transaction.$queryRaw`
    WITH lock AS (
      SELECT pg_advisory_xact_lock(hashtext(${shiftId}))
    )
    SELECT 1::int AS locked FROM lock
  `;
}

async function getAssignmentContext(
  transaction: Prisma.TransactionClient,
  organizationId: string,
  employeeId: string,
  shiftId: string,
  workDate: string,
) {
  const [employee, shift, organization] = await Promise.all([
    transaction.employee.findFirst({
      where: { id: employeeId, organizationId, status: EmployeeStatus.ACTIVE },
      select: { id: true },
    }),
    transaction.shift.findFirst({
      where: { id: shiftId, organizationId },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        capacity: true,
        isActive: true,
      },
    }),
    transaction.organization.findUnique({
      where: { id: organizationId },
      select: { timezone: true },
    }),
  ]);
  if (!employee) return { error: "employee" as const };
  if (!shift) return { error: "shift" as const };
  if (!shift.isActive) return { error: "inactive-shift" as const };
  if (!organization) return { error: "organization" as const };
  try {
    return {
      employee,
      shift,
      timezone: organization.timezone,
      interval: buildInterval(
        workDate,
        shift.startTime,
        shift.endTime,
        organization.timezone,
      ),
    };
  } catch (error) {
    if (error instanceof ScheduleTimeError) {
      return { error: "invalid-time" as const };
    }
    throw error;
  }
}

async function assertNoOverlap(
  transaction: Prisma.TransactionClient,
  employeeId: string,
  startsAt: Date,
  endsAt: Date,
  excludeIds?: string[],
) {
  const conflict = await transaction.shiftAssignment.findFirst({
    where: {
      employeeId,
      ...(excludeIds?.length ? { id: { notIn: excludeIds } } : {}),
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
    },
    select: { id: true },
  });
  return Boolean(conflict);
}

export async function create(
  organizationId: string,
  input: CreateScheduleInput,
) {
  return prisma.$transaction(
    async (transaction) => {
      await lockEmployee(transaction, input.employeeId);
      await lockShift(transaction, input.shiftId);
      const context = await getAssignmentContext(
        transaction,
        organizationId,
        input.employeeId,
        input.shiftId,
        input.workDate,
      );
      if ("error" in context) return context;
      const filled = await transaction.shiftAssignment.count({
        where: {
          shiftId: context.shift.id,
          workDate: dateToUtc(input.workDate),
        },
      });
      if (filled >= context.shift.capacity) {
        return {
          error: "capacity" as const,
          capacity: context.shift.capacity,
          filled,
          requested: 1,
        };
      }
      if (
        await assertNoOverlap(
          transaction,
          input.employeeId,
          context.interval.startsAt,
          context.interval.endsAt,
        )
      ) {
        return { error: "overlap" as const };
      }
      const assignment = await transaction.shiftAssignment.create({
        data: {
          organizationId,
          employeeId: input.employeeId,
          shiftId: input.shiftId,
          workDate: dateToUtc(input.workDate),
          startTime: context.shift.startTime,
          endTime: context.shift.endTime,
          timezone: context.timezone,
          ...context.interval,
          ...(input.status ? { status: input.status } : {}),
          notes: input.notes || null,
        },
        select: scheduleSelect,
      });
      return { assignment };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export async function createBulk(
  organizationId: string,
  input: BulkScheduleInput,
) {
  return prisma.$transaction(
    async (transaction) => {
      for (const employeeId of input.employeeIds) {
        await lockEmployee(transaction, employeeId);
      }
      await lockShift(transaction, input.shiftId);
      const context = await getAssignmentContext(
        transaction,
        organizationId,
        input.employeeIds[0],
        input.shiftId,
        input.workDate,
      );
      if ("error" in context) return context;
      const employeeRecords = await transaction.employee.findMany({
        where: {
          id: { in: input.employeeIds },
          organizationId,
          status: EmployeeStatus.ACTIVE,
        },
        select: { id: true },
      });
      if (employeeRecords.length !== input.employeeIds.length) {
        return { error: "employee" as const };
      }
      const filled = await transaction.shiftAssignment.count({
        where: {
          shiftId: context.shift.id,
          workDate: dateToUtc(input.workDate),
        },
      });
      if (filled + input.employeeIds.length > context.shift.capacity) {
        return {
          error: "capacity" as const,
          capacity: context.shift.capacity,
          filled,
          requested: input.employeeIds.length,
        };
      }
      for (const employeeId of input.employeeIds) {
        if (
          await assertNoOverlap(
            transaction,
            employeeId,
            context.interval.startsAt,
            context.interval.endsAt,
          )
        ) {
          return { error: "overlap" as const };
        }
      }
      const created = [];
      for (const employeeId of input.employeeIds) {
        created.push(
          await transaction.shiftAssignment.create({
            data: {
              organizationId,
              employeeId,
              shiftId: input.shiftId,
              workDate: dateToUtc(input.workDate),
              startTime: context.shift.startTime,
              endTime: context.shift.endTime,
              timezone: context.timezone,
              ...context.interval,
              ...(input.status ? { status: input.status } : {}),
              notes: input.notes || null,
            },
            select: scheduleSelect,
          }),
        );
      }
      return { assignments: created };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export async function update(
  organizationId: string,
  assignmentId: string,
  input: UpdateScheduleInput,
) {
  return prisma.$transaction(
    async (transaction) => {
      const current = await transaction.shiftAssignment.findFirst({
        where: { id: assignmentId, organizationId },
        select: {
          id: true,
          employeeId: true,
          shiftId: true,
          workDate: true,
          startsAt: true,
          endsAt: true,
          startTime: true,
          endTime: true,
          timezone: true,
          notes: true,
          status: true,
        },
      });
      if (!current) return { error: "missing" as const };
      const scheduleChanged =
        input.employeeId !== undefined ||
        input.shiftId !== undefined ||
        input.workDate !== undefined;
      if (!scheduleChanged) {
        const assignment = await transaction.shiftAssignment.update({
          where: { id: assignmentId },
          data: {
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
          },
          select: scheduleSelect,
        });
        return { assignment };
      }
      const employeeId = input.employeeId ?? current.employeeId;
      const shiftId = input.shiftId ?? current.shiftId;
      if (!shiftId) return { error: "shift" as const };
      const workDate =
        input.workDate ??
        current.workDate.toISOString().slice(0, 10);
      await lockEmployee(transaction, current.employeeId);
      if (employeeId !== current.employeeId) await lockEmployee(transaction, employeeId);
      await lockShift(transaction, shiftId);
      const context = await getAssignmentContext(
        transaction,
        organizationId,
        employeeId,
        shiftId,
        workDate,
      );
      if ("error" in context) return context;
      const sameGroup =
        current.shiftId === context.shift.id &&
        current.workDate.toISOString().slice(0, 10) === workDate;
      const filled = await transaction.shiftAssignment.count({
        where: {
          shiftId: context.shift.id,
          workDate: dateToUtc(workDate),
        },
      });
      if (!sameGroup && filled >= context.shift.capacity) {
        return {
          error: "capacity" as const,
          capacity: context.shift.capacity,
          filled,
          requested: 1,
        };
      }
      if (
        await assertNoOverlap(
          transaction,
          employeeId,
          context.interval.startsAt,
          context.interval.endsAt,
          [assignmentId],
        )
      ) {
        return { error: "overlap" as const };
      }
      const assignment = await transaction.shiftAssignment.update({
        where: { id: assignmentId },
        data: {
          employeeId,
          shiftId,
          workDate: dateToUtc(workDate),
          startTime: context.shift.startTime,
          endTime: context.shift.endTime,
          timezone: context.timezone,
          ...context.interval,
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
        },
        select: scheduleSelect,
      });
      return { assignment };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export async function updateBulk(
  organizationId: string,
  input: BulkUpdateScheduleInput,
) {
  return prisma.$transaction(
    async (transaction) => {
      const current = await transaction.shiftAssignment.findMany({
        where: {
          id: { in: input.assignmentIds },
          organizationId,
        },
        select: {
          id: true,
          employeeId: true,
          shiftId: true,
          workDate: true,
        },
      });
      if (current.length !== input.assignmentIds.length) {
        return { error: "missing" as const };
      }
      const currentShiftId = current[0]?.shiftId;
      const currentWorkDate = current[0]?.workDate.toISOString().slice(0, 10);
      if (
        current.some(
          (assignment) =>
            assignment.shiftId !== currentShiftId ||
            assignment.workDate.toISOString().slice(0, 10) !== currentWorkDate,
        )
      ) {
        return { error: "group" as const };
      }

      const employeeIdsToLock = [
        ...new Set([...current.map((item) => item.employeeId), ...input.employeeIds]),
      ].sort();
      for (const employeeId of employeeIdsToLock) {
        await lockEmployee(transaction, employeeId);
      }
      const shiftIdsToLock = [...new Set([currentShiftId, input.shiftId])]
        .filter((shiftId): shiftId is string => shiftId !== null)
        .sort();
      for (const shiftId of shiftIdsToLock) {
        await lockShift(transaction, shiftId);
      }

      const [employees, shift] = await Promise.all([
        transaction.employee.findMany({
          where: {
            id: { in: input.employeeIds },
            organizationId,
            status: EmployeeStatus.ACTIVE,
          },
          select: { id: true },
        }),
        transaction.shift.findFirst({
          where: { id: input.shiftId, organizationId },
          select: {
            id: true,
            startTime: true,
            endTime: true,
            capacity: true,
            isActive: true,
          },
        }),
      ]);
      if (employees.length !== input.employeeIds.length) {
        return { error: "employee" as const };
      }
      if (!shift) return { error: "shift" as const };
      if (!shift.isActive) return { error: "inactive-shift" as const };

      const workDate = dateToUtc(input.workDate);
      const filled = await transaction.shiftAssignment.count({
        where: {
          shiftId: shift.id,
          workDate,
          id: { notIn: input.assignmentIds },
        },
      });
      if (filled + input.employeeIds.length > shift.capacity) {
        return {
          error: "capacity" as const,
          capacity: shift.capacity,
          filled,
          requested: input.employeeIds.length,
        };
      }

      let interval: ReturnType<typeof buildInterval>;
      let timezone: string;
      try {
        const organization = await transaction.organization.findUnique({
          where: { id: organizationId },
          select: { timezone: true },
        });
        if (!organization) return { error: "organization" as const };
        timezone = organization.timezone;
        interval = buildInterval(
          input.workDate,
          shift.startTime,
          shift.endTime,
          timezone,
        );
      } catch (error) {
        if (error instanceof ScheduleTimeError) {
          return { error: "invalid-time" as const };
        }
        throw error;
      }
      for (const employeeId of input.employeeIds) {
        if (
          await assertNoOverlap(
            transaction,
            employeeId,
            interval.startsAt,
            interval.endsAt,
            input.assignmentIds,
          )
        ) {
          return { error: "overlap" as const };
        }
      }

      const currentByEmployee = new Map(
        current.map((assignment) => [assignment.employeeId, assignment.id]),
      );
      const retainedIds = new Set<string>();
      const assignments = [];
      for (const employeeId of input.employeeIds) {
        const existingId = currentByEmployee.get(employeeId);
        const data = {
          employeeId,
          shiftId: shift.id,
          workDate,
          startTime: shift.startTime,
          endTime: shift.endTime,
          timezone,
          ...interval,
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
        };
        if (existingId) {
          retainedIds.add(existingId);
          assignments.push(
            await transaction.shiftAssignment.update({
              where: { id: existingId },
              data,
              select: scheduleSelect,
            }),
          );
        } else {
          assignments.push(
            await transaction.shiftAssignment.create({
              data: { organizationId, ...data },
              select: scheduleSelect,
            }),
          );
        }
      }
      const removedIds = current
        .map((assignment) => assignment.id)
        .filter((id) => !retainedIds.has(id));
      if (removedIds.length > 0) {
        await transaction.shiftAssignment.deleteMany({
          where: { id: { in: removedIds }, organizationId },
        });
      }
      return { assignments };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export function remove(id: string, organizationIds: string[]) {
  return prisma.shiftAssignment.deleteMany({
    where: { id, organizationId: { in: organizationIds } },
  });
}

export function removeBulk(ids: string[], organizationIds: string[]) {
  return prisma.shiftAssignment.deleteMany({
    where: {
      id: { in: ids },
      organizationId: { in: organizationIds },
    },
  });
}

export function findMySchedules(
  employeeIds: string[],
  organizationIds: string[],
  input: { startDate: string; endDate: string },
) {
  return prisma.shiftAssignment.findMany({
    where: {
      employeeId: { in: employeeIds },
      organizationId: { in: organizationIds },
      workDate: {
        gte: dateToUtc(input.startDate),
        lte: dateToUtc(input.endDate),
      },
    },
    orderBy: [{ workDate: "asc" }, { startsAt: "asc" }, { id: "asc" }],
    select: scheduleSelect,
  });
}

export function findMyScheduleInOrganizations(
  id: string,
  employeeIds: string[],
  organizationIds: string[],
) {
  return prisma.shiftAssignment.findFirst({
    where: {
      id,
      employeeId: { in: employeeIds },
      organizationId: { in: organizationIds },
    },
    select: scheduleSelect,
  });
}

export function findPublishedCoworkerAssignments(schedule: {
  id: string;
  organizationId: string;
  employeeId: string;
  shiftId: string | null;
  workDate: Date;
}) {
  if (!schedule.shiftId) return Promise.resolve([]);

  return prisma.shiftAssignment.findMany({
    where: {
      id: { not: schedule.id },
      organizationId: schedule.organizationId,
      employeeId: { not: schedule.employeeId },
      shiftId: schedule.shiftId,
      workDate: schedule.workDate,
      status: "PUBLISHED",
    },
    orderBy: [{ employeeId: "asc" }, { id: "asc" }],
    select: {
      id: true,
      employeeId: true,
      employee: {
        select: {
          id: true,
          fullName: true,
          position: true,
          user: {
            select: {
              name: true,
              photoProfile: true,
            },
          },
        },
      },
    },
  });
}
