import assert from "node:assert/strict";
import test from "node:test";
import {
  bulkScheduleSchema,
  bulkUpdateScheduleSchema,
  createScheduleSchema,
  myScheduleQuerySchema,
  updateScheduleSchema,
} from "../src/modules/schedule/schedule.validation.js";

const assignment = {
  employeeId: "employee-1",
  shiftId: "shift-1",
  workDate: "2026-11-20",
};

test("employee my-schedule query validates inclusive date range", () => {
  assert.equal(
    myScheduleQuerySchema.safeParse({
      startDate: "2026-11-24",
      endDate: "2026-11-30",
    }).success,
    true,
  );
  assert.equal(
    myScheduleQuerySchema.safeParse({
      startDate: "2026-02-30",
      endDate: "2026-03-01",
    }).success,
    false,
  );
  assert.equal(
    myScheduleQuerySchema.safeParse({
      startDate: "2026-11-25",
      endDate: "2026-11-24",
    }).success,
    false,
  );
  assert.equal(
    myScheduleQuerySchema.safeParse({
      startDate: "2026-11-24",
      endDate: "2026-11-30",
      employeeId: "employee-1",
    }).success,
    false,
  );
});

test("schedule create validates optional notes and status", () => {
  assert.equal(createScheduleSchema.safeParse(assignment).success, true);
  assert.equal(
    createScheduleSchema.safeParse({
      ...assignment,
      notes: " Catatan buka toko ",
      status: "PUBLISHED",
    }).data?.notes,
    "Catatan buka toko",
  );
  assert.equal(
    createScheduleSchema.safeParse({
      ...assignment,
      status: "INVALID",
    }).success,
    false,
  );
  assert.equal(
    createScheduleSchema.safeParse({
      ...assignment,
      notes: "x".repeat(1001),
    }).success,
    false,
  );
});

test("bulk schedule and update validate notes and status", () => {
  assert.equal(
    bulkScheduleSchema.safeParse({
      employeeIds: ["employee-1"],
      shiftId: "shift-1",
      workDate: "2026-11-20",
      notes: "Catatan",
      status: "DRAFT",
    }).success,
    true,
  );
  assert.equal(
    updateScheduleSchema.safeParse({ notes: null, status: "CANCELLED" })
      .success,
    true,
  );
  assert.equal(
    updateScheduleSchema.safeParse({ notes: "x".repeat(1001) }).success,
    false,
  );
});

test("bulk schedule update requires unique assignment and employee IDs", () => {
  const valid = {
    assignmentIds: ["assignment-1", "assignment-2"],
    employeeIds: ["employee-1", "employee-2"],
    shiftId: "shift-1",
    workDate: "2026-11-20",
    status: "PUBLISHED",
  };
  assert.equal(bulkUpdateScheduleSchema.safeParse(valid).success, true);
  assert.equal(
    bulkUpdateScheduleSchema.safeParse({
      ...valid,
      assignmentIds: ["assignment-1", "assignment-1"],
    }).success,
    false,
  );
  assert.equal(
    bulkUpdateScheduleSchema.safeParse({
      ...valid,
      employeeIds: ["employee-1", "employee-1"],
    }).success,
    false,
  );
  assert.equal(
    bulkUpdateScheduleSchema.safeParse({
      ...valid,
      status: "INVALID",
    }).success,
    false,
  );
});
