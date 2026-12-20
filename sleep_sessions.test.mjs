import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readDatabase, upsertMany } from "./upsert_health.mjs";
import {
  readSleepSessions,
  saveSleepDay,
  sleepSummary,
} from "./sleep_sessions.mjs";

const date = "2025-06-10";
const night = {
  id: "night-main",
  kind: "night",
  start: "23:10",
  end: "07:05",
  score: 86,
  total_min: 475,
  actual_min: 451,
  latency_min: 14,
  awake_min: 24,
  rem_min: 114,
  light_min: 250,
  deep_min: 87,
  spo2_avg_pct: 97,
  skin_temp_diff_c: -0.2,
  hr_avg_bpm: 57,
  resp_avg: 15.2,
  source: "screenshot",
};
const nap = {
  id: "nap-afternoon",
  kind: "nap",
  start: "14:10",
  end: "15:00",
  score: null,
  total_min: 50,
  actual_min: 46,
  latency_min: null,
  awake_min: 4,
  rem_min: 14,
  light_min: 24,
  deep_min: 8,
  spo2_avg_pct: 97,
  skin_temp_diff_c: -0.8,
  hr_avg_bpm: 61,
  resp_avg: 16.1,
  source: "screenshot",
};

test("多段睡眠汇总并保留主睡时间与加权均心率", () => {
  const summary = sleepSummary(date, [night, nap]);
  assert.equal(summary.sleep_total_min, 525);
  assert.equal(summary.sleep_actual_min, 497);
  assert.equal(summary.sleep_latency_min, 14);
  assert.equal(summary.sleep_awake_min, 28);
  assert.equal(summary.sleep_rem_min, 128);
  assert.equal(summary.sleep_light_min, 274);
  assert.equal(summary.sleep_deep_min, 95);
  assert.equal(summary.sleep_score, 86);
  assert.equal(summary.sleep_start, "23:10");
  assert.equal(summary.sleep_end, "07:05");
  assert.equal(summary.sleep_spo2_avg_pct, 97);
  assert.equal(summary.sleep_skin_temp_diff_c, -0.3);
  assert.equal(summary.sleep_hr_avg_bpm, 57.4);
  assert.equal(summary.sleep_resp_avg, 15.3);
});

test("多段睡眠独立落盘、回写主表、版本冲突与清空", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sleep-sessions-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const csv = path.join(dir, "health_metrics.csv");
  upsertMany([{ date, weight_kg: 72.4 }], { csvPath: csv });

  const first = saveSleepDay(csv, { date, version: 0, sessions: [night, nap] });
  assert.equal(first.changed, true);
  assert.equal(first.version, 1);
  assert.equal(readSleepSessions(csv).days[date].sessions.length, 2);
  const row = readDatabase(csv).rows.find((item) => item.date === date);
  assert.equal(row.sleep_total_min, "525");
  assert.equal(row.sleep_actual_min, "497");
  assert.equal(row.sleep_rem_min, "128");
  assert.equal(row.sleep_light_min, "274");
  assert.equal(row.sleep_deep_min, "95");
  assert.equal(row.sleep_awake_min, "28");
  assert.equal(row.sleep_start, "23:10");
  assert.equal(row.sleep_end, "07:05");
  assert.equal(row.sleep_hr_avg_bpm, "57.4");

  assert.throws(
    () => saveSleepDay(csv, { date, version: 0, sessions: [night] }),
    /已有更新/
  );

  const second = saveSleepDay(csv, { date, version: 1, sessions: [night] });
  assert.equal(second.version, 2);
  assert.ok(fs.existsSync(path.join(dir, "sleep_sessions.json.bak")));
  assert.equal(readSleepSessions(csv).days[date].sessions.length, 1);
  const updated = readDatabase(csv).rows.find((item) => item.date === date);
  assert.equal(updated.sleep_actual_min, "451");
  assert.equal(updated.sleep_rem_min, "114");

  const cleared = saveSleepDay(csv, { date, version: 2, sessions: [] });
  assert.equal(cleared.version, 3);
  assert.deepEqual(readSleepSessions(csv).days[date].sessions, []);
  const empty = readDatabase(csv).rows.find((item) => item.date === date);
  assert.equal(empty.sleep_actual_min, "");
  assert.equal(empty.sleep_start, "");
});

test("分期或窗口不足三分钟容差才允许，缺失分期按空处理", () => {
  assert.throws(
    () => sleepSummary(date, [{ ...night, rem_min: 170 }]),
    /分期之和/
  );
  assert.throws(
    () => sleepSummary(date, [{ ...night, awake_min: 35 }]),
    /实睡加清醒/
  );
  const partial = {
    ...night,
    id: "nap-without-stages",
    kind: "nap",
    score: null,
    total_min: 50,
    actual_min: 46,
    awake_min: 4,
    rem_min: null,
    light_min: null,
    deep_min: null,
    latency_min: null,
  };
  const summary = sleepSummary(date, [night, partial]);
  assert.equal(summary.sleep_rem_min, undefined);
  assert.ok(summary.clear_fields.includes("sleep_rem_min"));
  assert.equal(summary.sleep_actual_min, 497);
});

test("多段各自符合三分钟容差时，主表汇总允许累计舍入差", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sleep-sessions-tolerance-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const csv = path.join(dir, "health_metrics.csv");
  const roundedNight = {
    ...night,
    actual_min: 449,
    awake_min: 26,
    rem_min: 114,
    light_min: 250,
    deep_min: 87,
  };
  const roundedNap = {
    ...nap,
    actual_min: 45,
    awake_min: 5,
    rem_min: 14,
    light_min: 25,
    deep_min: 8,
  };
  upsertMany([{ date, weight_kg: 72.4 }], { csvPath: csv });
  const result = saveSleepDay(csv, {
    date,
    version: 0,
    sessions: [roundedNight, roundedNap],
  });
  assert.equal(result.changed, true);
  const row = readDatabase(csv).rows.find((item) => item.date === date);
  assert.equal(row.sleep_total_min, "525");
  assert.equal(row.sleep_actual_min, "494");
  assert.equal(row.sleep_awake_min, "31");
});
