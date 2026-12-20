import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  WATCH_FILE_VERSION,
  normalizeWatchWorkout,
  readWatchWorkouts,
  saveWatchWorkout,
} from "./watch_workouts.mjs";

const tennis = {
  id: "watch-2025-06-01-tennis-1008",
  date: "2025-06-01",
  type: "tennis",
  start: "10:08",
  duration_sec: 2940,
  display_duration_sec: 2936,
  workout_kcal: 312,
  total_kcal: 312,
  avg_hr_bpm: 119,
  max_hr_bpm: 149,
  zones: [
    { zone: 1, label: "Low intensity", min_bpm: 98, max_bpm: 117, level: 4 },
    { zone: 2, label: "Weight control", min_bpm: 118, max_bpm: 137, level: 3 },
    { zone: 3, label: "Aerobic", min_bpm: 138, max_bpm: 156, level: 1 },
    { zone: 4, label: "Anaerobic", min_bpm: 157, max_bpm: 176, level: 0 },
    { zone: 5, label: "Maximum", min_bpm: 177, max_bpm: 196, level: 0 },
  ],
  source: "watch_screenshot",
  notes: "手表截图；心率区间柱高为相对等级。",
};

function tempCsv(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "watch-workouts-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "health_metrics.csv");
}

test("手表训练归一化、推导结束时间并保留相对心率区间", () => {
  const record = normalizeWatchWorkout(tennis);
  assert.equal(record.end, "10:57");
  assert.equal(record.display_duration_sec, 2936);
  assert.equal(record.zones.length, 5);
  assert.equal(record.zones[0].level, 4);
  assert.equal(record.source, "watch_screenshot");
});

test("独立保存、同日多条排序、幂等更新与备份回读", (t) => {
  const csv = tempCsv(t);
  const first = saveWatchWorkout(csv, tennis, { now: new Date("2025-06-01T05:30:00.000Z") });
  assert.equal(first.ok, true);
  assert.equal(first.changed, true);
  assert.equal(first.version, 1);
  let stored = readWatchWorkouts(csv);
  assert.equal(stored.version, WATCH_FILE_VERSION);
  assert.equal(stored.updated, "2025-06-01T05:30:00.000Z");
  assert.equal(stored.days["2025-06-01"].workouts[0].end, "10:57");
  assert.equal(fs.existsSync(csv), false);

  const duplicate = saveWatchWorkout(csv, tennis);
  assert.equal(duplicate.changed, false);
  assert.equal(duplicate.version, 1);

  const later = saveWatchWorkout(
    csv,
    {
      ...tennis,
      id: "watch-2025-06-01-tennis-1800",
      start: "18:00",
      duration_sec: 3600,
      display_duration_sec: null,
      zones: [],
    },
    { now: new Date("2025-06-01T12:00:00.000Z") }
  );
  assert.equal(later.version, 2);
  stored = readWatchWorkouts(csv);
  assert.deepEqual(
    stored.days["2025-06-01"].workouts.map((item) => item.start),
    ["10:08", "18:00"]
  );

  const updated = saveWatchWorkout(
    csv,
    { ...tennis, notes: "核对后的备注" },
    { now: new Date("2025-06-01T13:00:00.000Z") }
  );
  assert.equal(updated.version, 3);
  const file = path.join(path.dirname(csv), "watch_workouts.json");
  assert.ok(fs.existsSync(file + ".bak"));
  assert.equal(readWatchWorkouts(csv).days["2025-06-01"].workouts[0].notes, "核对后的备注");
});

test("拒绝无效心率、时长、区间、结束时间与未知字段", () => {
  assert.throws(
    () => normalizeWatchWorkout({ ...tennis, avg_hr_bpm: 150, max_hr_bpm: 140 }),
    /平均心率不能大于最大心率/
  );
  assert.throws(
    () => normalizeWatchWorkout({ ...tennis, duration_sec: 0 }),
    /训练时长/
  );
  assert.throws(
    () => normalizeWatchWorkout({ ...tennis, end: "11:30" }),
    /结束时间与训练时长/
  );
  assert.throws(
    () =>
      normalizeWatchWorkout({
        ...tennis,
        zones: [{ ...tennis.zones[0], level: 5 }],
      }),
    /相对等级/
  );
  assert.throws(
    () =>
      normalizeWatchWorkout({
        ...tennis,
        zones: [tennis.zones[0], { ...tennis.zones[1], zone: 1 }],
      }),
    /编号重复/
  );
  assert.throws(() => normalizeWatchWorkout({ ...tennis, surprise: 1 }), /未知字段/);
});

test("损坏文件降级只读，保存时拒绝覆盖原文件", (t) => {
  const csv = tempCsv(t);
  const file = path.join(path.dirname(csv), "watch_workouts.json");
  fs.writeFileSync(file, "{broken");
  const broken = readWatchWorkouts(csv);
  assert.match(broken.error, /手表训练文件异常/);
  assert.deepEqual(broken.days, {});
  assert.throws(() => saveWatchWorkout(csv, tennis), /不是合法 JSON/);
  assert.equal(fs.readFileSync(file, "utf8"), "{broken");
});

test("手表训练文件锁生效", (t) => {
  const csv = tempCsv(t);
  const lock = path.join(path.dirname(csv), "watch_workouts.json.lock");
  fs.writeFileSync(lock, "locked");
  assert.throws(() => saveWatchWorkout(csv, tennis), /正被占用/);
  fs.rmSync(lock, { force: true });
});
