import z from "zod";

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const CreateShiftDTO = z.object({
  name: z.string().trim().min(2, "Shift name must be at least 2 characters").max(60),
  startTime: z.string().regex(timeRegex, "Start time must be HH:mm"),
  endTime: z.string().regex(timeRegex, "End time must be HH:mm"),
  lateGracePeriodMinutes: z.coerce.number().min(0).max(180).optional().default(15),
  minimumWorkingMinutes: z.coerce.number().min(15).max(1440).optional(),
  halfDayMinimumMinutes: z.coerce.number().min(15).max(1440).optional(),
  isActive: z.boolean().optional().default(true),
});

export const UpdateShiftDTO = CreateShiftDTO.partial();
