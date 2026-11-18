import { z } from "zod";

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export const shiftTimeSchema = z
  .string()
  .regex(timePattern, "Waktu harus menggunakan format HH:mm yang valid.");

export const shiftCapacitySchema = z
  .number()
  .int()
  .min(1, "Kapasitas shift minimal 1.");

function validateDifferentTimes(
  value: { startTime?: string; endTime?: string },
  context: z.RefinementCtx,
) {
  if (
    value.startTime !== undefined &&
    value.endTime !== undefined &&
    value.startTime === value.endTime
  ) {
    context.addIssue({
      code: "custom",
      path: ["endTime"],
      message: "Waktu mulai dan selesai tidak boleh sama.",
    });
  }
}

export const createShiftSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    startTime: shiftTimeSchema,
    endTime: shiftTimeSchema,
    capacity: shiftCapacitySchema.default(1),
  })
  .superRefine(validateDifferentTimes);

export const updateShiftSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    startTime: shiftTimeSchema.optional(),
    endTime: shiftTimeSchema.optional(),
    isActive: z.boolean().optional(),
    capacity: shiftCapacitySchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Minimal satu field harus diubah.",
  });

export type CreateShiftInput = z.infer<typeof createShiftSchema>;
export type UpdateShiftInput = z.infer<typeof updateShiftSchema>;

export function durationMinutes(startTime: string, endTime: string) {
  const toMinutes = (value: string) => {
    const [hours, minutes] = value.split(":").map(Number);
    return hours * 60 + minutes;
  };
  const start = toMinutes(startTime);
  const end = toMinutes(endTime);
  return end > start ? end - start : end + 24 * 60 - start;
}
