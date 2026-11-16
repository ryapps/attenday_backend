import { Router } from "express";
import {
  requireAuth,
  requireOrganizationRole,
} from "../../middlewares/auth.middleware.js";
import * as shiftController from "./shift.controller.js";

const router = Router();
router.use(requireAuth);
router.get(
  "/:organizationId/shifts",
  requireOrganizationRole("OWNER"),
  shiftController.list,
);
router.post(
  "/:organizationId/shifts",
  requireOrganizationRole("OWNER"),
  shiftController.create,
);
router.patch(
  "/:organizationId/shifts/:shiftId",
  requireOrganizationRole("OWNER"),
  shiftController.update,
);
router.delete(
  "/:organizationId/shifts/:shiftId",
  requireOrganizationRole("OWNER"),
  shiftController.remove,
);

export default router;
