import { OrganizationRole } from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import type { CreateShiftInput, UpdateShiftInput } from "./shift.validation.js";

const shiftFields = {
  id: true,
  organizationId: true,
  name: true,
  startTime: true,
  endTime: true,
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

export function update(
  organizationId: string,
  shiftId: string,
  input: UpdateShiftInput & { startTime: string; endTime: string },
) {
  return prisma.shift.updateMany({
    where: { id: shiftId, organizationId },
    data: input,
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
