import { Router } from "express";
import multer from "multer";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { MAX_ATTENDANCE_EVIDENCE_SIZE } from "./attendance.evidence.js";
import * as attendanceController from "./attendance.controller.js";

const router = Router();
const uploadEvidence = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTENDANCE_EVIDENCE_SIZE, files: 1 },
});

router.use(requireAuth);
router.get("/me/attendance/status", attendanceController.status);
router.get("/me/attendance", attendanceController.listMine);
router.get("/me/attendance/:attendanceId", attendanceController.detailMine);
router.post(
  "/me/attendance/check-in",
  attendanceController.ensureEmployeeAccess,
  uploadEvidence.single("photo"),
  attendanceController.checkIn,
);
router.post(
  "/me/attendance/check-out",
  attendanceController.ensureEmployeeAccess,
  uploadEvidence.single("photo"),
  attendanceController.checkOut,
);

export default router;
