import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import * as scheduleController from "./schedule.controller.js";

const router = Router();
router.use(requireAuth);

router.get("/schedules", scheduleController.list);
router.get("/schedules/unscheduled", scheduleController.unscheduled);
router.get("/schedules/:assignmentId", scheduleController.detail);
router.post("/schedules", scheduleController.create);
router.post("/schedules/bulk", scheduleController.bulk);
router.patch("/schedules/bulk", scheduleController.updateBulk);
router.patch("/schedules/:assignmentId", scheduleController.update);
router.delete("/schedules/bulk", scheduleController.removeBulk);
router.delete("/schedules/:assignmentId", scheduleController.remove);

router.get("/me/schedules", scheduleController.listMine);
router.get("/me/schedules/:assignmentId", scheduleController.detailMine);

export default router;
