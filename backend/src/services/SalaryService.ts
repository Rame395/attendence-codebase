import SalaryModel from "../model/SalaryModel.js";
import EmployeeModel from "../model/EmployeeModel.js";
import UserModel from "../model/UserModel.js";
import { tzDayRange } from "../utils/timezone.js";

function computeTotals(
  basicPay: number,
  allowances: Array<{ label: string; amount: number }> = [],
  deductions: Array<{ label: string; amount: number }> = [],
) {
  const cleanAllowances = allowances.map((a) => ({
    label: String(a.label || "").trim(),
    amount: Math.max(0, Number(a.amount) || 0),
  }));
  const cleanDeductions = deductions.map((d) => ({
    label: String(d.label || "").trim(),
    amount: Math.max(0, Number(d.amount) || 0),
  }));
  const totalAllowances = cleanAllowances.reduce((s, a) => s + a.amount, 0);
  const totalDeductions = cleanDeductions.reduce((s, d) => s + d.amount, 0);
  const netPay = Math.max(0, Math.round((Number(basicPay) + totalAllowances - totalDeductions) * 100) / 100);
  return {
    allowances: cleanAllowances,
    deductions: cleanDeductions,
    totalAllowances,
    totalDeductions,
    netPay,
  };
}

class SalaryService {
  static async listSalaries(filters: {
    startDate?: string;
    endDate?: string;
    employeeId?: string;
    branchId?: string;
    status?: string;
    q?: string;
  }) {
    const query: Record<string, any> = {};

    if (filters.startDate && filters.endDate) {
      const { start } = tzDayRange(filters.startDate);
      const { end } = tzDayRange(filters.endDate);
      query.payDate = { $gte: start, $lte: end };
    } else if (filters.startDate) {
      const { start } = tzDayRange(filters.startDate);
      query.payDate = { $gte: start };
    } else if (filters.endDate) {
      const { end } = tzDayRange(filters.endDate);
      query.payDate = { $lte: end };
    }

    if (filters.employeeId) query.employee = filters.employeeId;
    if (filters.status) query.status = filters.status;

    if (filters.branchId) {
      const empIds = await EmployeeModel.find({ branch: filters.branchId }).distinct("_id");
      if (empIds.length === 0) return [];
      query.employee = filters.employeeId
        ? empIds.some((id: any) => String(id) === String(filters.employeeId))
          ? filters.employeeId
          : { $in: [] }
        : { $in: empIds };
    }

    const rows = await SalaryModel.find(query)
      .populate({
        path: "employee",
        select: "name employeeId email branch department designation",
        populate: [
          { path: "branch", select: "name code" },
          { path: "department", select: "name" },
          { path: "designation", select: "name" },
        ],
      })
      .sort({ payDate: -1, createdAt: -1 })
      .lean();

    // attach linked user role for subtitle (e.g., MANAGER, STAFF, etc.)
    const empIds = rows.map((r: any) => r.employee?._id).filter(Boolean);
    const users = empIds.length
      ? await UserModel.find({ employee: { $in: empIds } }).select("employee role").lean()
      : [];
    const roleMap = new Map<string, string>();
    users.forEach((u: any) => {
      if (u.employee) roleMap.set(String(u.employee), u.role);
    });

    const enriched = rows.map((r: any) => ({
      ...r,
      staffRole: r.employee?._id ? roleMap.get(String(r.employee._id)) || "employee" : "employee",
    }));

    const search = (filters.q || "").trim().toLowerCase();
    if (!search) return enriched;

    return enriched.filter((r: any) => {
      const name = String(r.employee?.name || "").toLowerCase();
      const empId = String(r.employee?.employeeId || "").toLowerCase();
      const desig = String(r.employee?.designation?.name || "").toLowerCase();
      return name.includes(search) || empId.includes(search) || desig.includes(search);
    });
  }

  static async getMySalaries(employeeId: string) {
    return await SalaryModel.find({ employee: employeeId })
      .populate({
        path: "employee",
        select: "name employeeId email branch department designation",
        populate: [
          { path: "branch", select: "name code" },
          { path: "department", select: "name" },
          { path: "designation", select: "name" },
        ],
      })
      .sort({ payDate: -1, createdAt: -1 })
      .lean();
  }

  static async createSalary(data: any, userId?: string) {
    const emp: any = await EmployeeModel.findById(data.employee).select("name employeeId branch").lean();
    if (!emp) {
      throw { code: 404, message: "Staff member not found" };
    }

    const { start: payDate } = tzDayRange(data.payDate);
    const totals = computeTotals(data.basicPay, data.allowances, data.deductions);

    const created = await SalaryModel.create({
      employee: data.employee,
      payDate,
      basicPay: Number(data.basicPay),
      ...totals,
      paymentMethod: data.paymentMethod || "bank_transfer",
      status: data.status || "paid",
      notes: data.notes || "",
      createdBy: userId ?? null,
    });

    return { created, employeeName: emp.name, employeeCode: emp.employeeId };
  }

  static async updateSalary(id: string, data: any, userId?: string) {
    const existing: any = await SalaryModel.findById(id);
    if (!existing) {
      throw { code: 404, message: "Salary record not found" };
    }

    const basicPay = data.basicPay !== undefined ? Number(data.basicPay) : existing.basicPay;
    const allowances = data.allowances !== undefined ? data.allowances : existing.allowances;
    const deductions = data.deductions !== undefined ? data.deductions : existing.deductions;
    const totals = computeTotals(basicPay, allowances, deductions);

    const updatePayload: Record<string, any> = {
      basicPay,
      ...totals,
      updatedBy: userId ?? null,
    };
    if (data.employee) updatePayload.employee = data.employee;
    if (data.payDate) updatePayload.payDate = tzDayRange(data.payDate).start;
    if (data.paymentMethod) updatePayload.paymentMethod = data.paymentMethod;
    if (data.status) updatePayload.status = data.status;
    if (data.notes !== undefined) updatePayload.notes = data.notes;

    const oldData = {
      basicPay: existing.basicPay,
      totalAllowances: existing.totalAllowances,
      totalDeductions: existing.totalDeductions,
      netPay: existing.netPay,
      status: existing.status,
    };

    const updated = await SalaryModel.findByIdAndUpdate(id, updatePayload, { new: true })
      .populate("employee", "name employeeId");

    return { oldData, updated };
  }

  static async deleteSalary(id: string) {
    return await SalaryModel.findByIdAndDelete(id).populate("employee", "name employeeId");
  }
}

export default SalaryService;
