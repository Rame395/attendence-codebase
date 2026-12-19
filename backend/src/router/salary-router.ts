import { Router } from "express";
import checkLogin from "../middlewares/AuthMiddleware.js";
import { allowRoles } from "../middlewares/RoleMiddleware.js";
import { requirePermissions } from "../middlewares/PermissionMiddleware.js";
import bodyValidator from "../middlewares/ValidationMiddleware.js";
import SalaryController from "../controller/SalaryController.js";
import { CreateSalaryDTO, UpdateSalaryDTO } from "../request/SalaryRequest.js";

const salaryRouter = Router();
const ctrl = new SalaryController();

salaryRouter.get("/my", checkLogin(), ctrl.mySalaries);

salaryRouter.get(
  "/",
  checkLogin(),
  allowRoles("super_admin", "hr_admin"),
  requirePermissions("salaries"),
  ctrl.list,
);

salaryRouter.post(
  "/",
  checkLogin(),
  allowRoles("super_admin", "hr_admin"),
  requirePermissions("salaries"),
  bodyValidator(CreateSalaryDTO),
  ctrl.create,
);

salaryRouter.put(
  "/:id",
  checkLogin(),
  allowRoles("super_admin", "hr_admin"),
  requirePermissions("salaries"),
  bodyValidator(UpdateSalaryDTO),
  ctrl.update,
);

salaryRouter.delete(
  "/:id",
  checkLogin(),
  allowRoles("super_admin", "hr_admin"),
  requirePermissions("salaries"),
  ctrl.delete,
);

export default salaryRouter;
