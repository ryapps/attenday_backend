import { z } from "zod";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

const businessDateSchema = z
  .string()
  .regex(datePattern)
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  });

export const attendanceHistoryQuerySchema = z
  .object({
    startDate: businessDateSchema.optional(),
    endDate: businessDateSchema.optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["PRESENT", "LATE", "INCOMPLETE", "ABSENT"]).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.startDate &&
      value.endDate &&
      value.startDate > value.endDate
    ) {
      context.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "endDate tidak boleh lebih awal dari startDate.",
      });
    }
  });

const multipartNumberSchema = z.preprocess((value) => {
  if (typeof value === "string" && value.trim() !== "") {
    return Number(value);
  }
  return value;
}, z.number().finite());

export const checkInBodySchema = z
  .object({
    assignmentId: z.string().trim().min(1),
    latitude: multipartNumberSchema,
    longitude: multipartNumberSchema,
    accuracy: multipartNumberSchema,
  })
  .strict();

export const checkOutBodySchema = z
  .object({
    attendanceId: z.string().trim().min(1),
    latitude: multipartNumberSchema,
    longitude: multipartNumberSchema,
    accuracy: multipartNumberSchema,
  })
  .strict();

export type AttendanceHistoryQuery = z.infer<
  typeof attendanceHistoryQuerySchema
>;
export type CheckInInput = z.infer<typeof checkInBodySchema>;
export type CheckOutInput = z.infer<typeof checkOutBodySchema>;
