import { Prisma } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/http-error.js";
import type { AuthContext } from "../../types/auth.js";
import * as scheduleRepository from "./schedule.repository.js";
import type {
  BulkScheduleInput,
  BulkUpdateScheduleInput,
  CreateScheduleInput,
  MyScheduleQuery,
  ScheduleQuery,
  UpdateScheduleInput,
} from "./schedule.validation.js";

function ownerOrganizationIds(auth: AuthContext, ids: string[]) {
  const owned = new Set(
    auth.user.memberships
      .filter((membership) => membership.role === "OWNER")
      .map((membership) => membership.organization.id),
  );
  const result = ids.filter((id) => owned.has(id));
  if (result.length === 0) throw new HttpError(403, "Anda tidak memiliki akses.");
  return result;
}

async function getOwnerOrganizations(auth: AuthContext) {
  const memberships = await scheduleRepository.findOwnerOrganizationIds(auth.user.id);
  return ownerOrganizationIds(auth, memberships.map((item) => item.organizationId));
}

function employeeResponse(employee: {
  id: string;
  userId: string | null;
  fullName: string;
  position: string | null;
  user: { name: string; email: string; phone: string | null; photoProfile: string | null } | null;
}) {
  return {
    id: employee.id,
    userId: employee.userId,
    name: employee.user?.name ?? employee.fullName,
    position: employee.position,
    photoProfile: employee.user?.photoProfile ?? null,
    email: employee.user?.email ?? null,
    phone: employee.user?.phone ?? null,
  };
}

function scheduleResponse(schedule: {
  id: string;
  organizationId: string;
  employeeId: string;
  shiftId: string | null;
  workDate: Date;
  startTime: string | null;
  endTime: string | null;
  timezone: string | null;
  startsAt: Date;
  endsAt: Date;
  status: string;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  employee: Parameters<typeof employeeResponse>[0];
  shift: {
    id: string;
    name: string;
    startTime: string;
    endTime: string;
    capacity: number;
    isActive: boolean;
  } | null;
  capacitySummary?: {
    capacity: number;
    filled: number;
    remaining: number;
    isFull: boolean;
  };
}) {
  const formatTime = (value: Date) => value.toISOString().slice(11, 16);
  return {
    id: schedule.id,
    organizationId: schedule.organizationId,
    employeeId: schedule.employeeId,
    shiftId: schedule.shiftId,
    workDate: schedule.workDate.toISOString().slice(0, 10),
    startTime:
      schedule.startTime ?? schedule.shift?.startTime ?? formatTime(schedule.startsAt),
    endTime:
      schedule.endTime ?? schedule.shift?.endTime ?? formatTime(schedule.endsAt),
    timezone: schedule.timezone,
    startsAt: schedule.startsAt,
    endsAt: schedule.endsAt,
    status: schedule.status,
    notes: schedule.notes,
    employee: employeeResponse(schedule.employee),
    shift: schedule.shift
      ? {
          id: schedule.shift.id,
          name: schedule.shift.name,
          startTime: schedule.shift.startTime,
          endTime: schedule.shift.endTime,
          capacity: schedule.shift.capacity,
          isActive: schedule.shift.isActive,
        }
      : null,
    ...(schedule.capacitySummary
      ? { capacitySummary: schedule.capacitySummary }
      : {}),
    createdAt: schedule.createdAt,
    updatedAt: schedule.updatedAt,
  };
}

function handleRepositoryError(result: {
  error?: string;
  capacity?: number;
  filled?: number;
  requested?: number;
}): never {
  switch (result.error) {
    case "employee":
      throw new HttpError(404, "Employee tidak ditemukan atau tidak aktif.");
    case "shift":
      throw new HttpError(404, "Shift tidak ditemukan.");
    case "organization":
      throw new HttpError(404, "Organisasi tidak tersedia.");
    case "invalid-time":
      throw new HttpError(
        422,
        "Timezone atau waktu lokal shift tidak valid.",
        undefined,
        "INVALID_SCHEDULE_TIME",
      );
    case "inactive-shift":
      throw new HttpError(409, "Shift tidak aktif.");
    case "overlap":
      throw new HttpError(409, "Jadwal employee bertabrakan dengan assignment lain.");
    case "capacity":
      throw new HttpError(
        409,
        "Kapasitas shift sudah penuh.",
        [
          { path: "capacity", message: `Maksimal ${result.capacity} employee.` },
          { path: "filled", message: `Sudah terisi ${result.filled} slot.` },
          {
            path: "requested",
            message: `Membutuhkan ${result.requested} slot.`,
          },
        ],
        "SHIFT_CAPACITY_EXCEEDED",
      );
    case "missing":
      throw new HttpError(404, "Jadwal tidak ditemukan.");
    case "group":
      throw new HttpError(400, "Assignment harus berasal dari shift dan tanggal yang sama.");
    default:
      throw new HttpError(409, "Jadwal tidak dapat diproses.");
  }
}

export async function list(auth: AuthContext, input: ScheduleQuery) {
  const organizationIds = await getOwnerOrganizations(auth);
  const [schedules, total] = await scheduleRepository.findSchedules(organizationIds, input);
  const summaries = await scheduleRepository.findCapacitySummaries(
    organizationIds,
    input,
  );
  const summaryByKey = new Map(
    summaries.map((summary) => [
      `${summary.shiftId}:${summary.workDate}`,
      summary,
    ]),
  );
  return {
    schedules: schedules.map((schedule) =>
      scheduleResponse({
        ...schedule,
        capacitySummary:
          schedule.shiftId == null
            ? undefined
            : summaryByKey.get(
                `${schedule.shiftId}:${schedule.workDate.toISOString().slice(0, 10)}`,
              ),
      }),
    ),
    capacitySummaries: summaries,
    pagination: {
      page: input.page,
      limit: input.limit,
      total,
      totalPages: Math.ceil(total / input.limit),
    },
  };
}

export async function detail(auth: AuthContext, id: string) {
  const schedule = await scheduleRepository.findSchedule(
    id,
    await getOwnerOrganizations(auth),
  );
  if (!schedule) throw new HttpError(404, "Jadwal tidak ditemukan.");
  const summaries = schedule.shiftId
    ? await scheduleRepository.findCapacitySummaries(
        await getOwnerOrganizations(auth),
        {
          startDate: schedule.workDate.toISOString().slice(0, 10),
          endDate: schedule.workDate.toISOString().slice(0, 10),
          shiftId: schedule.shiftId,
        },
      )
    : [];
  return scheduleResponse({
    ...schedule,
    capacitySummary: summaries[0],
  });
}

export async function create(auth: AuthContext, input: CreateScheduleInput) {
  const organizationIds = await getOwnerOrganizations(auth);
  const employee = await scheduleRepository.findEmployeeOrganization(
    input.employeeId,
    organizationIds,
  );
  if (!employee) throw new HttpError(404, "Employee tidak ditemukan atau tidak aktif.");
  try {
    const result = await scheduleRepository.create(
      employee.organizationId,
      input,
    );
    if (!("assignment" in result) || !result.assignment) {
      handleRepositoryError(result);
    }
    return scheduleResponse(result.assignment);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      throw new HttpError(409, "Jadwal sedang diproses; coba lagi.");
    }
    throw error;
  }
}

export async function bulk(auth: AuthContext, input: BulkScheduleInput) {
  const organizationIds = await getOwnerOrganizations(auth);
  const employees = await Promise.all(
    input.employeeIds.map((employeeId) =>
      scheduleRepository.findEmployeeOrganization(employeeId, organizationIds),
    ),
  );
  if (
    employees.some((employee) => !employee) ||
    new Set(employees.map((employee) => employee?.organizationId)).size !== 1
  ) {
    throw new HttpError(404, "Employee tidak ditemukan atau berasal dari organisasi berbeda.");
  }
  try {
    const result = await scheduleRepository.createBulk(
      employees[0]!.organizationId,
      input,
    );
    if (!("assignments" in result) || !result.assignments) {
      handleRepositoryError(result);
    }
    return result.assignments.map(scheduleResponse);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      throw new HttpError(409, "Jadwal sedang diproses; coba lagi.");
    }
    throw error;
  }
}

export async function update(
  auth: AuthContext,
  id: string,
  input: UpdateScheduleInput,
) {
  const organizationIds = await getOwnerOrganizations(auth);
  try {
    const current = await scheduleRepository.findSchedule(id, organizationIds);
    if (!current) throw new HttpError(404, "Jadwal tidak ditemukan.");
    const result = await scheduleRepository.update(
      current.organizationId,
      id,
      input,
    );
    if (!("assignment" in result) || !result.assignment) {
      handleRepositoryError(result);
    }
    return scheduleResponse(result.assignment);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      throw new HttpError(409, "Jadwal sedang diproses; coba lagi.");
    }
    throw error;
  }
}

export async function updateBulk(
  auth: AuthContext,
  input: BulkUpdateScheduleInput,
) {
  const organizationIds = await getOwnerOrganizations(auth);
  const current = await scheduleRepository.findSchedulesByIds(
    input.assignmentIds,
    organizationIds,
  );
  const currentOrganizationIds = new Set(
    current.map((assignment) => assignment.organizationId),
  );
  if (
    current.length !== input.assignmentIds.length ||
    currentOrganizationIds.size !== 1
  ) {
    throw new HttpError(404, "Jadwal tidak ditemukan.");
  }
  try {
    const result = await scheduleRepository.updateBulk(
      current[0]!.organizationId,
      input,
    );
    if (!("assignments" in result) || !result.assignments) {
      handleRepositoryError(result);
    }
    return result.assignments.map(scheduleResponse);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      throw new HttpError(409, "Jadwal sedang diproses; coba lagi.");
    }
    throw error;
  }
}

export async function remove(auth: AuthContext, id: string) {
  const deleted = await scheduleRepository.remove(
    id,
    await getOwnerOrganizations(auth),
  );
  if (deleted.count !== 1) throw new HttpError(404, "Jadwal tidak ditemukan.");
}

export async function removeBulk(auth: AuthContext, ids: string[]) {
  const uniqueIds = [...new Set(ids)];
  const deleted = await scheduleRepository.removeBulk(
    uniqueIds,
    await getOwnerOrganizations(auth),
  );
  if (deleted.count !== uniqueIds.length) {
    throw new HttpError(404, "Sebagian jadwal tidak ditemukan.");
  }
}

export async function unscheduled(auth: AuthContext, workDate: string) {
  const employees = await scheduleRepository.findUnscheduledEmployees(
    await getOwnerOrganizations(auth),
    workDate,
  );
  return employees.map(employeeResponse);
}

async function myEmployeeRecords(auth: AuthContext) {
  const organizationIds = [
    ...new Set(
      auth.user.memberships
        .filter((membership) => membership.role === "EMPLOYEE")
        .map((membership) => membership.organization.id),
    ),
  ];
  if (organizationIds.length === 0) {
    throw new HttpError(403, "Anda tidak memiliki akses.");
  }
  const ids = await scheduleRepository.findEmployeeOrganizationIds(
    auth.user.id,
    organizationIds,
  );
  if (ids.length === 0) throw new HttpError(403, "Anda tidak memiliki akses.");
  return ids;
}

export async function listMine(auth: AuthContext, input: MyScheduleQuery) {
  const employees = await myEmployeeRecords(auth);
  const organizationIds = [...new Set(employees.map((item) => item.organizationId))];
  const schedules = await scheduleRepository.findMySchedules(
    employees.map((item) => item.id),
    organizationIds,
    input,
  );
  return {
    schedules: schedules.map(scheduleResponse),
  };
}

export async function detailMine(auth: AuthContext, id: string) {
  const employees = await myEmployeeRecords(auth);
  const schedule = await scheduleRepository.findMyScheduleInOrganizations(
    id,
    employees.map((item) => item.id),
    [...new Set(employees.map((item) => item.organizationId))],
  );
  if (!schedule) throw new HttpError(404, "Jadwal tidak ditemukan.");

  const coworkerAssignments =
    await scheduleRepository.findPublishedCoworkerAssignments(schedule);
  const seenEmployeeIds = new Set([schedule.employeeId]);
  const coworkers = coworkerAssignments.flatMap((assignment) => {
    if (seenEmployeeIds.has(assignment.employeeId)) return [];
    seenEmployeeIds.add(assignment.employeeId);
    return [
      {
        id: assignment.id,
        employee: {
          id: assignment.employee.id,
          name: assignment.employee.user?.name ?? assignment.employee.fullName,
          position: assignment.employee.position,
          photoProfile: assignment.employee.user?.photoProfile ?? null,
        },
      },
    ];
  });

  return { ...scheduleResponse(schedule), coworkers };
}
