import type { Request, Response, NextFunction } from "express";
import CalendarTypeModel from "../model/CalendarTypeModel.js";
import AuditLogService from "../services/AuditLogService.js";

const toSlug = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || `type_${Date.now()}`;

class CalendarTypeController {
  getAll = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const category = String(req.query.category || "").trim();
      const filter: Record<string, any> = {};
      if (category === "event" || category === "holiday") {
        filter.category = { $in: [category, "both"] };
      }

      const data = await CalendarTypeModel.find(filter).sort({ createdAt: 1 }).lean();
      res.json({
        data,
        message: "Calendar types fetched successfully",
        meta: null,
      });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, category = "both", color } = req.body;
      const slug = toSlug(name);

      const existing = await CalendarTypeModel.findOne({ slug, category }).lean();
      if (existing) {
        throw { code: 409, message: "A type with this name already exists" };
      }

      const doc = await CalendarTypeModel.create({
        name: name.trim(),
        slug,
        category,
        color,
        createdBy: req.loggedInUser?._id ?? null,
      });

      await AuditLogService.logAction(
        req.loggedInUser?._id?.toString(),
        "Calendar Type Created",
        category === "holiday" ? "holiday" : "event",
        {
          targetId: (doc as any)?._id?.toString(),
          newData: { name: doc.name, slug: doc.slug, category: doc.category, color: doc.color },
          ipAddress: req.ip,
        },
      );

      res.status(201).json({
        data: doc,
        message: "Calendar type created successfully",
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

      const deleted: any = await CalendarTypeModel.findByIdAndDelete(id);
      if (!deleted) {
        throw { code: 404, message: "Calendar type not found" };
      }

      await AuditLogService.logAction(
        req.loggedInUser?._id?.toString(),
        "Calendar Type Deleted",
        deleted.category === "holiday" ? "holiday" : "event",
        {
          targetId: id,
          oldData: { name: deleted.name, color: deleted.color },
          ipAddress: req.ip,
        },
      );

      res.json({
        data: null,
        message: "Calendar type deleted successfully",
        meta: null,
      });
    } catch (error) {
      next(error);
    }
  };
}

export default CalendarTypeController;
