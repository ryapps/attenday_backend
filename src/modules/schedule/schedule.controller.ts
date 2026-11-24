import type { RequestHandler } from "express";
import { z } from "zod";
import type { AuthContext } from "../../types/auth.js";
import { HttpError } from "../../lib/http-error.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import * as scheduleService from "./schedule.service.js";
import {
  bulkDeleteScheduleSchema,
  bulkScheduleSchema,
  bulkUpdateScheduleSchema,
  createScheduleSchema,
  myScheduleQuerySchema,
  scheduleQuerySchema,
  unscheduledQuerySchema,
  updateScheduleSchema,
} from "./schedule.validation.js";

type AuthenticatedRequest = Parameters<RequestHandler>[0] & {
  auth?: AuthContext;
};

function auth(req: AuthenticatedRequest) {
  if (!req.auth) throw new HttpError(401, "Autentikasi diperlukan.");
  return req.auth;
}

function param(req: Parameters<RequestHandler>[0], name: string) {
  const value = req.params[name];
  if (typeof value !== "string" || !value) {
    throw new HttpError(400, "Parameter tidak valid.");
  }
  return value;
}

function query<T>(schema: z.ZodType<T>, value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(
      400,
      "Data permintaan tidak valid.",
      result.error.issues.map((issue) => ({
        path: issue.path.map(String).join(".") || "query",
        message: issue.message,
      })),
    );
  }
  return result.data;
}

export const list: RequestHandler = async (req, res) => {
  const data = await scheduleService.list(
    auth(req as AuthenticatedRequest),
    query(scheduleQuerySchema, req.query),
  );
  res.status(200).json({ status: "ok", data });
};

export const detail: RequestHandler = async (req, res) => {
  const schedule = await scheduleService.detail(
    auth(req as AuthenticatedRequest),
    param(req, "assignmentId"),
  );
  res.status(200).json({ status: "ok", data: { schedule } });
};

export const create: RequestHandler = validateBody(
  createScheduleSchema,
  async (req, res, input) => {
    const schedule = await scheduleService.create(
      auth(req as AuthenticatedRequest),
      input,
    );
    res.status(201).json({ status: "ok", data: { schedule } });
  },
);

export const bulk: RequestHandler = validateBody(
  bulkScheduleSchema,
  async (req, res, input) => {
    const schedules = await scheduleService.bulk(
      auth(req as AuthenticatedRequest),
      input,
    );
    res.status(201).json({ status: "ok", data: { schedules } });
  },
);

export const update: RequestHandler = validateBody(
  updateScheduleSchema,
  async (req, res, input) => {
    const schedule = await scheduleService.update(
      auth(req as AuthenticatedRequest),
      param(req, "assignmentId"),
      input,
    );
    res.status(200).json({ status: "ok", data: { schedule } });
  },
);

export const updateBulk: RequestHandler = validateBody(
  bulkUpdateScheduleSchema,
  async (req, res, input) => {
    const schedules = await scheduleService.updateBulk(
      auth(req as AuthenticatedRequest),
      input,
    );
    res.status(200).json({ status: "ok", data: { schedules } });
  },
);

export const remove: RequestHandler = async (req, res) => {
  await scheduleService.remove(
    auth(req as AuthenticatedRequest),
    param(req, "assignmentId"),
  );
  res.status(204).send();
};

export const removeBulk: RequestHandler = validateBody(
  bulkDeleteScheduleSchema,
  async (req, res, input) => {
    await scheduleService.removeBulk(
      auth(req as AuthenticatedRequest),
      input.assignmentIds,
    );
    res.status(204).send();
  },
);

export const unscheduled: RequestHandler = async (req, res) => {
  const input = query(unscheduledQuerySchema, req.query);
  const employees = await scheduleService.unscheduled(
    auth(req as AuthenticatedRequest),
    input.workDate,
  );
  res.status(200).json({ status: "ok", data: { employees } });
};

export const listMine: RequestHandler = async (req, res) => {
  const data = await scheduleService.listMine(
    auth(req as AuthenticatedRequest),
    query(myScheduleQuerySchema, req.query),
  );
  res.status(200).json({ status: "ok", data });
};

export const detailMine: RequestHandler = async (req, res) => {
  const schedule = await scheduleService.detailMine(
    auth(req as AuthenticatedRequest),
    param(req, "assignmentId"),
  );
  res.status(200).json({ status: "ok", data: { schedule } });
};
