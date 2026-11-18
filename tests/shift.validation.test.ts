import assert from "node:assert/strict";
import test from "node:test";
import {
  createShiftSchema,
  durationMinutes,
  updateShiftSchema,
} from "../src/modules/shift/shift.validation.js";

test("shift validation accepts same-day and overnight HH:mm ranges", () => {
  const defaultCapacity = createShiftSchema.safeParse({
      name: "Shift Pagi",
      startTime: "08:00",
      endTime: "16:00",
    });
  assert.equal(defaultCapacity.success, true);
  if (defaultCapacity.success) assert.equal(defaultCapacity.data.capacity, 1);
  assert.equal(
    createShiftSchema.safeParse({
      name: "Shift Malam",
      startTime: "20:00",
      endTime: "04:00",
    }).success,
    true,
  );
  assert.equal(durationMinutes("08:00", "16:00"), 480);
  assert.equal(durationMinutes("20:00", "04:00"), 480);
});

test("shift validation rejects malformed and equal times", () => {
  for (const [startTime, endTime] of [
    ["8:00", "16:00"],
    ["25:00", "16:00"],
    ["08:00", "12:60"],
    ["08:00", "08:00"],
  ]) {
    assert.equal(
      createShiftSchema.safeParse({
        name: "Invalid",
        startTime,
        endTime,
      }).success,
      false,
    );
  }
});

test("partial update accepts one field and validates provided time format", () => {
  assert.equal(updateShiftSchema.safeParse({ endTime: "04:00" }).success, true);
  assert.equal(
    createShiftSchema.safeParse({
      name: "Capacity",
      startTime: "08:00",
      endTime: "16:00",
      capacity: 3,
    }).data?.capacity,
    3,
  );
  assert.equal(
    createShiftSchema.safeParse({
      name: "Invalid capacity",
      startTime: "08:00",
      endTime: "16:00",
      capacity: 0,
    }).success,
    false,
  );
  assert.equal(updateShiftSchema.safeParse({ capacity: 2 }).success, true);
  assert.equal(
    updateShiftSchema.safeParse({ startTime: "8:00" }).success,
    false,
  );
});
