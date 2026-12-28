import { HttpError } from "../../lib/http-error.js";

export type AttendanceActionState =
  | "NOT_SCHEDULED"
  | "BEFORE_CHECK_IN_WINDOW"
  | "CHECK_IN_AVAILABLE"
  | "CHECK_IN_EXPIRED"
  | "WAITING_FOR_CHECK_OUT"
  | "CHECK_OUT_AVAILABLE"
  | "COMPLETED"
  | "ABSENT"
  | "INCOMPLETE"
  | "UNAVAILABLE";

export interface AttendanceEventState {
  checkInAt: Date | null;
  checkOutAt: Date | null;
}

export function getCheckInStatus(startsAt: Date, checkInAt: Date) {
  const delta = checkInAt.getTime() - startsAt.getTime();
  if (delta < -30 * 60_000 || delta > 60 * 60_000) {
    throw new HttpError(
      422,
      "Check-in tidak tersedia pada waktu ini.",
      undefined,
      "CHECK_IN_WINDOW_CLOSED",
    );
  }
  return delta <= 5 * 60_000 ? ("PRESENT" as const) : ("LATE" as const);
}

export function evaluateAttendanceState(
  startsAt: Date | null,
  endsAt: Date | null,
  attendance: AttendanceEventState | null,
  now: Date,
): AttendanceActionState {
  if (!startsAt || !endsAt) {
    return "NOT_SCHEDULED";
  }
  if (attendance?.checkOutAt) {
    return "COMPLETED";
  }
  const nowMs = now.getTime();
  if (!attendance?.checkInAt) {
    if (nowMs < startsAt.getTime() - 30 * 60_000) {
      return "BEFORE_CHECK_IN_WINDOW";
    }
    if (nowMs <= startsAt.getTime() + 60 * 60_000) {
      return "CHECK_IN_AVAILABLE";
    }
    if (
      nowMs > endsAt.getTime() &&
      nowMs > startsAt.getTime() + 60 * 60_000
    ) {
      return "ABSENT";
    }
    return "CHECK_IN_EXPIRED";
  }
  if (nowMs > endsAt.getTime()) {
    return "INCOMPLETE";
  }
  return nowMs >= endsAt.getTime()
    ? "CHECK_OUT_AVAILABLE"
    : "WAITING_FOR_CHECK_OUT";
}

export function validateGpsAccuracy(accuracy: number) {
  if (!Number.isFinite(accuracy) || accuracy <= 0) {
    throw new HttpError(
      422,
      "Akurasi lokasi tidak valid.",
      undefined,
      "INVALID_ACCURACY",
    );
  }
  if (accuracy > 50) {
    throw new HttpError(
      422,
      "Ketidakpastian GPS melebihi batas 50 meter.",
      undefined,
      "LOCATION_ACCURACY_TOO_LOW",
    );
  }
}

export function validateCoordinates(latitude: number, longitude: number) {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new HttpError(
      422,
      "Koordinat lokasi tidak valid.",
      undefined,
      "INVALID_COORDINATES",
    );
  }
}

export function haversineDistanceMeters(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number,
) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadiusMeters = 6_371_000;
  const latitudeDelta = radians(latitudeB - latitudeA);
  const longitudeDelta = radians(longitudeB - longitudeA);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(latitudeA)) *
      Math.cos(radians(latitudeB)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return (
    2 * earthRadiusMeters * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  );
}

export function validateGeofence(
  latitude: number,
  longitude: number,
  worksiteLatitude: number | null,
  worksiteLongitude: number | null,
) {
  validateCoordinates(latitude, longitude);
  if (worksiteLatitude === null || worksiteLongitude === null) {
    throw new HttpError(
      422,
      "Lokasi tempat kerja belum dikonfigurasi.",
      undefined,
      "WORKSITE_LOCATION_NOT_CONFIGURED",
    );
  }
  validateCoordinates(worksiteLatitude, worksiteLongitude);
  if (
    haversineDistanceMeters(
      latitude,
      longitude,
      worksiteLatitude,
      worksiteLongitude,
    ) > 50 + 1e-6
  ) {
    throw new HttpError(
      422,
      "Anda berada di luar area kerja.",
      undefined,
      "OUTSIDE_GEOFENCE",
    );
  }
}

export function evaluateAutomaticAttendanceStatus(
  startsAt: Date,
  endsAt: Date,
  attendance: AttendanceEventState | null,
  now: Date,
) {
  if (
    !attendance?.checkInAt &&
    now.getTime() > endsAt.getTime() &&
    now.getTime() > startsAt.getTime() + 60 * 60_000
  ) {
    return "ABSENT" as const;
  }
  if (
    attendance?.checkInAt &&
    !attendance.checkOutAt &&
    now.getTime() > endsAt.getTime()
  ) {
    return "INCOMPLETE" as const;
  }
  return null;
}
