import type { Request, Response, NextFunction } from "express";
import SalaryService from "../services/SalaryService.js";
import AuditLogService from "../services/AuditLogService.js";
import { getRequesterBranchId } from "../utils/branchScope.js";

class SalaryController {
  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scopeBranch = await getRequesterBranchId(req.loggedInUser);
      const qBranch = String(req.query.branchId || "").trim();
      if (scopeBranch && qBranch && qBranch !== scopeBranch) {
        throw { code: 403, message: "Access denied for this branch" };
      }

      const data = await SalaryService.listSalaries({
        startDate: req.query.startDate ? String(req.query.startDate) : undefined,
        endDate: req.query.endDate ? String(req.query.endDate) : undefined,
        employeeId: req.query.employeeId ? String(req.query.employeeId) : undefined,
        branchId: scopeBranch || (qBranch || undefined),
        status: req.query.status ? String(req.query.status) : undefined,
        q: req.query.q ? String(req.query.q) : undefined,
      });

      res.json({
        data,
        message: "Salary records fetched successfully",
        meta: null,
      });
    } catch (error) {
      next(error);
    }
  };

  mySalaries = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const empRef = (req.loggedInUser as any)?.employee;
      const empId = empRef?._id?.toString() || empRef?.toString();
      if (!empId) {
        res.json({ data: [], message: "No employee profile linked", meta: null });
        return;
      }

      const data = await SalaryService.getMySalaries(empId);
      res.json({
        data,
        message: "My salary records fetched successfully",
        meta: null,
      });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { created, employeeName } = await SalaryService.createSalary(
        req.body,
        req.loggedInUser?._id?.toString(),
      );

      await AuditLogService.logAction(
        req.loggedInUser?._id?.toString(),
        "Salary Logged",
        "salary",
        {
          targetId: (created as any)?._id?.toString(),
          employee: req.body.employee,
          newData: {
            payDate: req.body.payDate,
            basicPay: created.basicPay,
            totalAllowances: created.totalAllowances,
            totalDeductions: created.totalDeductions,
            netPay: created.netPay,
            status: created.status,
            staff: employeeName,
          },
          ipAddress: req.ip,
        },
      );

      res.status(201).json({
        data: created,
        message: "Salary logged successfully",
        meta: null,
      });
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      if (Array.isArray(id)) throw { code: 400, message: "Invalid ID" };

      const { oldData, updated } = await SalaryService.updateSalary(
        id,
        req.body,
        req.loggedInUser?._id?.toString(),
      );

      await AuditLogService.logAction(
        req.loggedInUser?._id?.toString(),
        "Salary Updated",
        "salary",
        {
          targetId: id,
          employee: ((updated as any)?.employee?._id || (updated as any)?.employee)?.toString(),
          oldData,
          newData: {
            basicPay: (updated as any)?.basicPay,
            totalAllowances: (updated as any)?.totalAllowances,
            totalDeductions: (updated as any)?.totalDeductions,
            netPay: (updated as any)?.netPay,
            status: (updated as any)?.status,
          },
          ipAddress: req.ip,
        },
      );

      res.json({
        data: updated,
        message: "Salary updated successfully",
        meta: null,
      });
    } catch (error) {
      next(error);
    }
  };

  delete = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      if (Array.isArray(id)) throw { code: 400, message: "Invalid ID" };

      const deleted: any = await SalaryService.deleteSalary(id);
      if (!deleted) throw { code: 404, message: "Salary record not found" };

      await AuditLogService.logAction(
        req.loggedInUser?._id?.toString(),
        "Salary Deleted",
        "salary",
        {
          targetId: id,
          employee: (deleted?.employee?._id || deleted?.employee)?.toString(),
          oldData: {
            basicPay: deleted.basicPay,
            netPay: deleted.netPay,
            staff: deleted.employee?.name,
          },
          ipAddress: req.ip,
        },
      );

      res.json({
        data: null,
        message: "Salary record deleted successfully",
        meta: null,
      });
    } catch (error) {
      next(error);
    }
  };
}

export default SalaryController;
