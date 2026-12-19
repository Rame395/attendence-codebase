import z from "zod";

export const CreateCalendarTypeDTO = z.object({
  name: z.string().trim().min(2, "Type name must be at least 2 characters").max(50),
  category: z.enum(["event", "holiday", "both"]).default("both"),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a valid hex code (e.g. #28469e)"),
});

export const UpdateCalendarTypeDTO = CreateCalendarTypeDTO.partial();
