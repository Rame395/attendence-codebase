import { Router } from "express";
import checkLogin from "../middlewares/AuthMiddleware.js";
import { allowRoles } from "../middlewares/RoleMiddleware.js";
import { requireAnyPermission } from "../middlewares/PermissionMiddleware.js";
import bodyValidator from "../middlewares/ValidationMiddleware.js";
import CalendarTypeController from "../controller/CalendarTypeController.js";
import { CreateCalendarTypeDTO } from "../request/CalendarTypeRequest.js";

const calendarTypeRouter = Router();
const ctrl = new CalendarTypeController();

calendarTypeRouter.get("/", checkLogin(), ctrl.getAll);
calendarTypeRouter.post(
  "/",
  checkLogin(),
  allowRoles("super_admin", "hr_admin"),
  requireAnyPermission("events", "holidays"),
  bodyValidator(CreateCalendarTypeDTO),
  ctrl.create,
);
calendarTypeRouter.delete(
  "/:id",
  checkLogin(),
  allowRoles("super_admin", "hr_admin"),
  requireAnyPermission("events", "holidays"),
  ctrl.delete,
);

export default calendarTypeRouter;
