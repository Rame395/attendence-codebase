import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import ShiftModel from "../model/ShiftModel.js";
import EmployeeModel from "../model/EmployeeModel.js";
import AuditLogService from "../services/AuditLogService.js";

function computeShiftDurationMinutes(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  const sMin = (sh || 0) * 60 + (sm || 0);
  let eMin = (eh || 0) * 60 + (em || 0);
  if (eMin <= sMin) eMin += 1440; // overnight / midnight end (e.g. 19:00 -> 00:00)
  return Math.max(60, eMin - sMin);
}

class ShiftController {
  getAll = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await ShiftModel.find().sort({ startTime: 1, createdAt: 1 }).lean();
      res.json({
        data,
        message: "Shifts fetched successfully",
        meta: null,
      });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, startTime, endTime, lateGracePeriodMinutes } = req.body;
      const duration = computeShiftDurationMinutes(startTime, endTime);
      const minimumWorkingMinutes =
        req.body.minimumWorkingMinutes ?? Math.max(30, Math.round(duration * 0.85));
      const halfDayMinimumMinutes =
        req.body.halfDayMinimumMinutes ?? Math.min(Math.max(30, Math.round(duration * 0.5)), minimumWorkingMinutes);

      if (halfDayMinimumMinutes > minimumWorkingMinutes) {
        throw { code: 422, message: "Half-day minimum minutes cannot exceed full-day minimum minutes" };
      }

      const rawUserId = req.loggedInUser?._id?.toString();
      const actorId = rawUserId && mongoose.isObjectIdOrHexString(rawUserId) ? rawUserId : null;

      const created = await ShiftModel.create({
        name: name.trim(),
        startTime,
        endTime,
        lateGracePeriodMinutes: lateGracePeriodMinutes ?? 15,
        minimumWorkingMinutes,
        halfDayMinimumMinutes,
        isActive: req.body.isActive ?? true,
        createdBy: actorId,
      });

      try {
        await AuditLogService.logAction(
          actorId ?? undefined,
          "Shift Created",
          "settings",
          {
            targetId: (created as any)?._id?.toString(),
            newData: { name: created.name, startTime, endTime, minimumWorkingMinutes, halfDayMinimumMinutes },
            ipAddress: req.ip,
          },
        );
      } catch {
        // ignore audit log error
      }

      res.status(201).json({
        data: created,
        message: "Shift created successfully",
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

      const existingShift = await ShiftModel.findById(id).lean();
      if (!existingShift) throw { code: 404, message: "Shift not found" };

      const nextMin = req.body.minimumWorkingMinutes ?? existingShift.minimumWorkingMinutes;
      const nextHalf = req.body.halfDayMinimumMinutes ?? existingShift.halfDayMinimumMinutes;
      if (nextHalf > nextMin) {
        throw { code: 422, message: "Half-day minimum minutes cannot exceed full-day minimum minutes" };
      }

      const rawUserId = req.loggedInUser?._id?.toString();
      const actorId = rawUserId && mongoose.isObjectIdOrHexString(rawUserId) ? rawUserId : null;

      const updated = await ShiftModel.findByIdAndUpdate(
        id,
        { ...req.body, updatedBy: actorId },
        { new: true, runValidators: true },
      );
      if (!updated) throw { code: 404, message: "Shift not found" };

      try {
        await AuditLogService.logAction(
          actorId ?? undefined,
          "Shift Updated",
          "settings",
          {
            targetId: id,
            newData: {
              name: updated.name,
              startTime: updated.startTime,
              endTime: updated.endTime,
              minimumWorkingMinutes: updated.minimumWorkingMinutes,
              halfDayMinimumMinutes: updated.halfDayMinimumMinutes,
            },
            ipAddress: req.ip,
          },
        );
      } catch {
        // ignore audit log error
      }

      res.json({
        data: updated,
        message: "Shift updated successfully",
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

      const deleted: any = await ShiftModel.findByIdAndDelete(id);
      if (!deleted) throw { code: 404, message: "Shift not found" };

      // unassign deleted shift from employees cleanly
      await EmployeeModel.updateMany({ shift: id }, { $set: { shift: null } });

      const rawUserId = req.loggedInUser?._id?.toString();
      const actorId = rawUserId && mongoose.isObjectIdOrHexString(rawUserId) ? rawUserId : null;

      try {
        await AuditLogService.logAction(
          actorId ?? undefined,
          "Shift Deleted",
          "settings",
          {
            targetId: id,
            oldData: { name: deleted.name, startTime: deleted.startTime, endTime: deleted.endTime },
            ipAddress: req.ip,
          },
        );
      } catch {
        // ignore audit log error
      }

      res.json({
        data: null,
        message: "Shift deleted successfully",
        meta: null,
      });
    } catch (error) {
      next(error);
    }
  };
}

export default ShiftController;
