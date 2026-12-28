import type { RequestHandler } from "express";
import { z } from "zod";
import { attendanceClock } from "../../lib/attendance-clock.js";
import { HttpError } from "../../lib/http-error.js";
import { runAttendanceEvaluationJob } from "./attendance.worker.js";

const setTimeSchema = z.object({
  instant: z.string().datetime({ offset: true }),
}).strict();
const advanceTimeSchema = z.object({
  seconds: z.number().int().positive().max(31_536_000),
}).strict();

function invalidBody() {
  return new HttpError(400, "Data waktu simulasi tidak valid.");
}

export const status: RequestHandler = async (_req, res) => {
  res.status(200).json({
    status: "ok",
    data: await attendanceClock.status(),
  });
};

export const setTime: RequestHandler = async (req, res) => {
  const input = setTimeSchema.safeParse(req.body);
  if (!input.success) throw invalidBody();
  const now = await attendanceClock.setSimulatedTime(
    new Date(input.data.instant),
  );
  res.status(200).json({
    status: "ok",
    data: { ...(await attendanceClock.status()), currentTime: now.toISOString() },
  });
};

export const advanceTime: RequestHandler = async (req, res) => {
  const input = advanceTimeSchema.safeParse(req.body);
  if (!input.success) throw invalidBody();
  const now = await attendanceClock.advanceSimulatedTime(
    input.data.seconds * 1_000,
  );
  res.status(200).json({
    status: "ok",
    data: { ...(await attendanceClock.status()), currentTime: now.toISOString() },
  });
};

export const resetTime: RequestHandler = async (_req, res) => {
  const now = await attendanceClock.reset();
  res.status(200).json({
    status: "ok",
    data: { ...(await attendanceClock.status()), currentTime: now.toISOString() },
  });
};

export const runWorker: RequestHandler = async (_req, res) => {
  const result = await runAttendanceEvaluationJob(undefined, {
    testOnly: true,
  });
  res.status(200).json({ status: "ok", data: result });
};
