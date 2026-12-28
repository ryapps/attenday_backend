import type { Request, RequestHandler } from "express";
import { HttpError } from "../../lib/http-error.js";
import * as attendanceService from "./attendance.service.js";
import { validateAttendanceSelfie } from "./attendance.evidence.js";
import {
  attendanceHistoryQuerySchema,
  checkInBodySchema,
  checkOutBodySchema,
} from "./attendance.validation.js";

function auth(req: Request) {
  if (!req.auth) {
    throw new HttpError(401, "Autentikasi diperlukan.");
  }
  return req.auth;
}

function parse<T>(
  schema: {
    safeParse: (input: unknown) =>
      | { success: true; data: T }
      | {
          success: false;
          error: { issues: { path: PropertyKey[]; message: string }[] };
        };
  },
  value: unknown,
): T {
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

function param(req: Request, key: string) {
  const value = req.params[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new HttpError(400, "Parameter tidak valid.");
  }
  return value;
}

async function selfie(req: Request) {
  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (!file) {
    throw new HttpError(
      400,
      "Foto bukti wajib disertakan.",
      undefined,
      "EVIDENCE_REQUIRED",
    );
  }
  const contentType = await validateAttendanceSelfie(file.buffer);
  return { buffer: file.buffer, contentType };
}

export const status: RequestHandler = async (req, res) => {
  const data = await attendanceService.getStatus(auth(req));
  res.status(200).json({ status: "ok", data });
};

export const listMine: RequestHandler = async (req, res) => {
  const input = parse(attendanceHistoryQuerySchema, req.query);
  const data = await attendanceService.listMine(auth(req), input);
  res.status(200).json({ status: "ok", data });
};

export const detailMine: RequestHandler = async (req, res) => {
  const attendance = await attendanceService.detailMine(
    auth(req),
    param(req, "attendanceId"),
  );
  res.status(200).json({ status: "ok", data: { attendance } });
};

export const ensureEmployeeAccess: RequestHandler = async (
  req,
  _res,
  next,
) => {
  await attendanceService.assertEmployeeAccess(auth(req));
  next();
};

export const checkIn: RequestHandler = async (req, res) => {
  if (req.body?.latitude === undefined || req.body?.longitude === undefined) {
    throw new HttpError(
      422,
      "Izin lokasi diperlukan untuk absensi.",
      undefined,
      "LOCATION_PERMISSION_REQUIRED",
    );
  }
  const input = parse(checkInBodySchema, req.body);
  const photo = await selfie(req);
  const attendance = await attendanceService.checkIn(
    auth(req),
    input,
    photo.buffer,
    photo.contentType,
  );
  res.status(201).json({ status: "ok", data: { attendance } });
};

export const checkOut: RequestHandler = async (req, res) => {
  if (req.body?.latitude === undefined || req.body?.longitude === undefined) {
    throw new HttpError(
      422,
      "Izin lokasi diperlukan untuk absensi.",
      undefined,
      "LOCATION_PERMISSION_REQUIRED",
    );
  }
  const input = parse(checkOutBodySchema, req.body);
  const photo = await selfie(req);
  const attendance = await attendanceService.checkOut(
    auth(req),
    input,
    photo.buffer,
    photo.contentType,
  );
  res.status(200).json({ status: "ok", data: { attendance } });
};
