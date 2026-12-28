import { timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { env } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";
import * as attendanceTestController from "./attendance-test.controller.js";

const router = Router();

const requireDeveloperToken: RequestHandler = (req, _res, next) => {
  const provided = req.get("x-developer-test-token");
  const expected = env.ATTENDANCE_TEST_TOKEN;
  if (!provided || !expected) {
    return next(new HttpError(401, "Autentikasi developer diperlukan."));
  }

  const providedBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  if (
    providedBytes.length !== expectedBytes.length ||
    !timingSafeEqual(providedBytes, expectedBytes)
  ) {
    return next(new HttpError(401, "Autentikasi developer diperlukan."));
  }
  return next();
};

router.use(requireDeveloperToken);
router.get("/", attendanceTestController.status);
router.put("/time", attendanceTestController.setTime);
router.post("/advance", attendanceTestController.advanceTime);
router.delete("/time", attendanceTestController.resetTime);
router.post("/run-worker", attendanceTestController.runWorker);

export default router;
