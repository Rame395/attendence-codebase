import { Router } from "express";
import checkLogin from "../middlewares/AuthMiddleware.js";
import { allowRoles } from "../middlewares/RoleMiddleware.js";
import { requirePermissions } from "../middlewares/PermissionMiddleware.js";
import bodyValidator from "../middlewares/ValidationMiddleware.js";
import ShiftController from "../controller/ShiftController.js";
import { CreateShiftDTO, UpdateShiftDTO } from "../request/ShiftRequest.js";

const shiftRouter = Router();
const ctrl = new ShiftController();

shiftRouter.get("/", checkLogin(), ctrl.getAll);
shiftRouter.post(
  "/",
  checkLogin(),
  allowRoles("super_admin", "hr_admin"),
  requirePermissions("settings"),
  bodyValidator(CreateShiftDTO),
  ctrl.create,
);
shiftRouter.put(
  "/:id",
  checkLogin(),
  allowRoles("super_admin", "hr_admin"),
  requirePermissions("settings"),
  bodyValidator(UpdateShiftDTO),
  ctrl.update,
);
shiftRouter.delete(
  "/:id",
  checkLogin(),
  allowRoles("super_admin", "hr_admin"),
  requirePermissions("settings"),
  ctrl.delete,
);

export default shiftRouter;
