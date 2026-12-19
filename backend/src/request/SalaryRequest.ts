import z from "zod";

const AdjustmentItemSchema = z.object({
  label: z.string().trim().min(1, "Label is required").max(80),
  amount: z.coerce.number().min(0, "Amount must be 0 or more"),
});

export const CreateSalaryDTO = z.object({
  employee: z.string().min(1, "Staff member is required"),
  payDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pay date must be YYYY-MM-DD"),
  basicPay: z.coerce.number().min(0, "Basic pay must be 0 or more"),
  allowances: z.array(AdjustmentItemSchema).optional().default([]),
  deductions: z.array(AdjustmentItemSchema).optional().default([]),
  paymentMethod: z.enum(["bank_transfer", "cash", "cheque", "other"]).optional().default("bank_transfer"),
  status: z.enum(["paid", "pending"]).optional().default("paid"),
  notes: z.string().trim().max(500).optional().default(""),
});

export const UpdateSalaryDTO = CreateSalaryDTO.partial();
