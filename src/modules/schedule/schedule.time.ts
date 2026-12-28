import { Temporal } from "@js-temporal/polyfill";

export class ScheduleTimeError extends Error {
  constructor(
    readonly reason: "INVALID_TIMEZONE" | "INVALID_LOCAL_TIME",
  ) {
    super(reason);
    this.name = "ScheduleTimeError";
  }
}

function localDateTime(date: Temporal.PlainDate, time: string) {
  return Temporal.PlainDateTime.from(`${date.toString()}T${time}`);
}

function toInstant(
  date: Temporal.PlainDate,
  time: string,
  timezone: string,
) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch {
    throw new ScheduleTimeError("INVALID_TIMEZONE");
  }

  try {
    return localDateTime(date, time)
      .toZonedDateTime(timezone, { disambiguation: "reject" })
      .toInstant();
  } catch {
    throw new ScheduleTimeError("INVALID_LOCAL_TIME");
  }
}

export function buildInterval(
  workDate: string,
  startTime: string,
  endTime: string,
  timezone: string,
) {
  let date: Temporal.PlainDate;
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) {
      throw new RangeError();
    }
    date = Temporal.PlainDate.from(workDate);
  } catch {
    throw new ScheduleTimeError("INVALID_LOCAL_TIME");
  }

  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) ||
    startTime === endTime
  ) {
    throw new ScheduleTimeError("INVALID_LOCAL_TIME");
  }

  const minutes = (value: string) => {
    const [hours, minute] = value.split(":").map(Number);
    return hours * 60 + minute;
  };
  const endDate =
    minutes(endTime) <= minutes(startTime)
      ? date.add({ days: 1 })
      : date;
  const startsAt = toInstant(date, startTime, timezone);
  const endsAt = toInstant(endDate, endTime, timezone);
  if (Temporal.Instant.compare(endsAt, startsAt) <= 0) {
    throw new ScheduleTimeError("INVALID_LOCAL_TIME");
  }

  return {
    startsAt: new Date(Number(startsAt.epochMilliseconds)),
    endsAt: new Date(Number(endsAt.epochMilliseconds)),
  };
}
