import type { RequestHandler } from "express";
import type { AuthContext } from "../../types/auth.js";
import { HttpError } from "../../lib/http-error.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import * as shiftService from "./shift.service.js";
import { createShiftSchema, updateShiftSchema } from "./shift.validation.js";

type AuthenticatedRequest = Parameters<RequestHandler>[0] & {
  auth?: AuthContext;
};

function auth(req: AuthenticatedRequest) {
  if (!req.auth) throw new HttpError(401, "Autentikasi diperlukan.");
  return req.auth;
}

function param(req: Parameters<RequestHandler>[0], name: string) {
  const value = req.params[name];
  if (typeof value !== "string" || !value)
    throw new HttpError(400, "Parameter tidak valid.");
  return value;
}

export const list: RequestHandler = async (req, res) => {
  const activeOnly = req.query.activeOnly === "true";
  const shifts = await shiftService.list(
    auth(req as AuthenticatedRequest),
    param(req, "organizationId"),
    activeOnly,
  );
  res.status(200).json({ status: "ok", data: { shifts } });
};

export const create: RequestHandler = validateBody(
  createShiftSchema,
  async (req, res, input) => {
    const shift = await shiftService.create(
      auth(req as AuthenticatedRequest),
      param(req, "organizationId"),
      input,
    );
    res.status(201).json({ status: "ok", data: { shift } });
  },
);

export const update: RequestHandler = validateBody(
  updateShiftSchema,
  async (req, res, input) => {
    const shift = await shiftService.update(
      auth(req as AuthenticatedRequest),
      param(req, "organizationId"),
      param(req, "shiftId"),
      input,
    );
    res.status(200).json({ status: "ok", data: { shift } });
  },
);

export const remove: RequestHandler = async (req, res) => {
  await shiftService.remove(
    auth(req as AuthenticatedRequest),
    param(req, "organizationId"),
    param(req, "shiftId"),
  );
  res.status(204).send();
};
