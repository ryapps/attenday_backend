import { z } from "zod";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export const workDateSchema = z
  .string()
  .regex(datePattern, "Tanggal harus menggunakan format YYYY-MM-DD.")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, "Tanggal tidak valid.");

const dateRangeFields = {
  startDate: workDateSchema,
  endDate: workDateSchema,
};

const assignmentFields = {
  status: z.enum(["DRAFT", "PUBLISHED", "CANCELLED"]).optional(),
  notes: z
    .string()
    .trim()
    .max(1000, "Catatan maksimal 1000 karakter.")
    .nullable()
    .optional(),
};

function validateDateRange(
  value: { startDate: string; endDate: string },
  context: z.RefinementCtx,
) {
  if (value.startDate > value.endDate) {
    context.addIssue({
      code: "custom",
      path: ["endDate"],
      message: "endDate tidak boleh lebih awal dari startDate.",
    });
  }
}

export const scheduleQuerySchema = z
  .object({
    ...dateRangeFields,
    employeeId: z.string().trim().min(1).optional(),
    shiftId: z.string().trim().min(1).optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .superRefine(validateDateRange);

export const myScheduleQuerySchema = z
  .object(dateRangeFields)
  .strict()
  .superRefine(validateDateRange);

export const createScheduleSchema = z
  .object({
    employeeId: z.string().trim().min(1),
    shiftId: z.string().trim().min(1),
    workDate: workDateSchema,
    ...assignmentFields,
  })
  .strict();

export const bulkScheduleSchema = z
  .object({
    employeeIds: z.array(z.string().trim().min(1)).min(1).max(500),
    shiftId: z.string().trim().min(1),
    workDate: workDateSchema,
    ...assignmentFields,
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.employeeIds).size !== value.employeeIds.length) {
      context.addIssue({
        code: "custom",
        path: ["employeeIds"],
        message: "employeeIds tidak boleh duplikat.",
      });
    }
  });

export const updateScheduleSchema = z
  .object({
    employeeId: z.string().trim().min(1).optional(),
    shiftId: z.string().trim().min(1).optional(),
    workDate: workDateSchema.optional(),
    ...assignmentFields,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Minimal satu field harus diubah.",
  });

export const bulkUpdateScheduleSchema = z
  .object({
    assignmentIds: z.array(z.string().trim().min(1)).min(1).max(500),
    employeeIds: z.array(z.string().trim().min(1)).min(1).max(500),
    shiftId: z.string().trim().min(1),
    workDate: workDateSchema,
    ...assignmentFields,
  })
  .strict()
  .superRefine((value, context) => {
    for (const [field, values] of [
      ["assignmentIds", value.assignmentIds],
      ["employeeIds", value.employeeIds],
    ] as const) {
      if (new Set(values).size !== values.length) {
        context.addIssue({
          code: "custom",
          path: [field],
          message: `${field} tidak boleh duplikat.`,
        });
      }
    }
  });

export const bulkDeleteScheduleSchema = z
  .object({
    assignmentIds: z.array(z.string().trim().min(1)).min(1).max(500),
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.assignmentIds).size !== value.assignmentIds.length) {
      context.addIssue({
        code: "custom",
        path: ["assignmentIds"],
        message: "assignmentIds tidak boleh duplikat.",
      });
    }
  });

export const unscheduledQuerySchema = z
  .object({ workDate: workDateSchema })
  .strict();

export type ScheduleQuery = z.infer<typeof scheduleQuerySchema>;
export type MyScheduleQuery = z.infer<typeof myScheduleQuerySchema>;
export type CreateScheduleInput = z.infer<typeof createScheduleSchema>;
export type BulkScheduleInput = z.infer<typeof bulkScheduleSchema>;
export type UpdateScheduleInput = z.infer<typeof updateScheduleSchema>;
export type BulkUpdateScheduleInput = z.infer<typeof bulkUpdateScheduleSchema>;
export type BulkDeleteScheduleInput = z.infer<typeof bulkDeleteScheduleSchema>;

export function dateToUtc(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function timeToMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function buildInterval(workDate: string, startTime: string, endTime: string) {
  const start = dateToUtc(workDate);
  const end = dateToUtc(workDate);
  start.setUTCMinutes(timeToMinutes(startTime));
  end.setUTCMinutes(timeToMinutes(endTime));
  if (end <= start) end.setUTCDate(end.getUTCDate() + 1);
  return { startsAt: start, endsAt: end };
}
