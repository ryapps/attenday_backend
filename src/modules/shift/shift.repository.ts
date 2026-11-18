import { OrganizationRole, Prisma } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import type { CreateShiftInput, UpdateShiftInput } from "./shift.validation.js";

const shiftFields = {
  id: true,
  organizationId: true,
  name: true,
  startTime: true,
  endTime: true,
  capacity: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

export function findByOrganizationId(
  organizationId: string,
  activeOnly: boolean,
) {
  return prisma.shift.findMany({
    where: { organizationId, ...(activeOnly ? { isActive: true } : {}) },
    orderBy: [{ startTime: "asc" }, { name: "asc" }, { id: "asc" }],
    select: shiftFields,
  });
}

export function findById(organizationId: string, shiftId: string) {
  return prisma.shift.findFirst({
    where: { id: shiftId, organizationId },
    select: shiftFields,
  });
}

export async function create(organizationId: string, input: CreateShiftInput) {
  return prisma.shift.create({
    data: { organizationId, ...input },
    select: shiftFields,
  });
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

export async function update(
  organizationId: string,
  shiftId: string,
  input: UpdateShiftInput & { startTime: string; endTime: string },
) {
  return prisma.$transaction(async (transaction) => {
    await lockShift(transaction, shiftId);
    const current = await transaction.shift.findFirst({
      where: { id: shiftId, organizationId },
      select: { id: true, capacity: true },
    });
    if (!current) return { error: "missing" as const };

    if (input.capacity !== undefined && input.capacity < current.capacity) {
      const assignments = await transaction.shiftAssignment.groupBy({
        by: ["workDate"],
        where: { shiftId },
        _count: { _all: true },
      });
      const exceeded = assignments.find(
        (item) => item._count._all > input.capacity!,
      );
      if (exceeded) {
        return {
          error: "capacity" as const,
          capacity: input.capacity,
          filled: exceeded._count._all,
        };
      }
    }

    const shift = await transaction.shift.update({
      where: { id: shiftId },
      data: input,
      select: shiftFields,
    });
    return { shift };
  });
}

export async function deleteShift(organizationId: string, shiftId: string) {
  return prisma.shift.deleteMany({ where: { id: shiftId, organizationId } });
}

export function hasAssignments(shiftId: string) {
  return prisma.shiftAssignment
    .count({ where: { shiftId } })
    .then((count) => count > 0);
}

export function isOwner(userId: string, organizationId: string) {
  return prisma.organizationMembership
    .findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { role: true },
    })
    .then((membership) => membership?.role === OrganizationRole.OWNER);
}
