import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readDatabase, upsertMany } from "./upsert_health.mjs";
import {
  reconcile,
  readMeasurements,
  saveMeasurements,
  measurementsFileFor,
} from "./reconcile_xunji_body.mjs";

const date = "2025-06-10";

function makeApi(records) {
  return {
    res: {
      date_range: { start_date: date, end_date: date },
      records,
      truncated: false,
    },
  };
}

function tempCsv(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "health_metrics.csv");
}

test("训记腰围、胸围等主表字段仅在缺失时补写", (t) => {
  const csv = tempCsv(t, "xunji-body-reconcile-");
  upsertMany([{ date, weight_kg: 68.4 }], { csvPath: csv });

  const api = makeApi([
    { id: 3, datestr: date, type: "weist", value: 70, unit: "cm", label: "腰围" },
    { id: 2, datestr: date, type: "bodyfat", value: 19.5, unit: "%", label: "体脂率" },
    { id: 1, datestr: date, type: "weight", value: 68.4, unit: "kg", label: "体重" },
    { id: 4, datestr: date, type: "chest", value: 82, unit: "cm", label: "胸围" },
    { id: 5, datestr: date, type: "mystery", value: 1, unit: "cm", label: "未知" },
  ]);
  const first = reconcile(api, csv, date, date);
  assert.deepEqual(first.missingInLocal, [
    { date, bodyfat_pct: 19.5, waist_navel_cm: 70, chest_cm: 82 },
  ]);
  assert.equal(first.otherMetrics.length, 1);
  assert.equal(first.otherMetrics[0].type, "mystery");
  assert.equal(first.otherMetrics[0].reason, "未映射到本地列");

  upsertMany(first.missingInLocal, { csvPath: csv });
  const row = readDatabase(csv).rows.find((item) => item.date === date);
  assert.equal(row.waist_navel_cm, "70");
  assert.equal(row.chest_cm, "82");

  const second = reconcile(api, csv, date, date);
  assert.equal(second.missingInLocal.length, 0);
  assert.equal(second.matchedFieldCount, 4);
});

test("训记腰围、胸围与本地已有值冲突时不覆盖", (t) => {
  const csv = tempCsv(t, "xunji-body-conflict-");
  upsertMany([{ date, waist_navel_cm: 71, chest_cm: 80 }], { csvPath: csv });

  const report = reconcile(
    makeApi([
      { id: 3, datestr: date, type: "weist", value: 70, unit: "cm", label: "腰围" },
      { id: 4, datestr: date, type: "chest", value: 82, unit: "cm", label: "胸围" },
    ]),
    csv,
    date,
    date
  );
  assert.equal(report.missingInLocal.length, 0);
  assert.deepEqual(report.conflicts, [
    { date, field: "waist_navel_cm", xunji: 70, local: 71 },
    { date, field: "chest_cm", xunji: 82, local: 80 },
  ]);
});

test("其他围度、左右侧和肩宽进入独立记录，不混入主表肩围", (t) => {
  const csv = tempCsv(t, "xunji-body-sidecar-");
  upsertMany([{ date, weight_kg: 68.4 }], { csvPath: csv });
  const records = [
    ["neck", 37], ["bot", 92], ["arm_left", 31], ["arm_right", 31.5],
    ["forearm_left", 27], ["forearm_right", 27], ["leg_left", 56], ["leg_right", 56.5],
    ["cav_left", 37], ["cav_right", 37], ["shoulder", 44],
  ].map(([type, value], index) => ({ id: index + 1, datestr: date, type, value, unit: "cm", label: type }));

  const first = reconcile(makeApi(records), csv, date, date);
  assert.equal(first.otherMetrics.length, 0);
  assert.deepEqual(first.missingMeasurements, [{
    date,
    neck_cm: 37,
    hip_cm: 92,
    arm_left_cm: 31,
    arm_right_cm: 31.5,
    forearm_left_cm: 27,
    forearm_right_cm: 27,
    thigh_left_cm: 56,
    thigh_right_cm: 56.5,
    calf_left_cm: 37,
    calf_right_cm: 37,
    shoulder_width_cm: 44,
  }]);
  assert.equal(first.missingInLocal.length, 0);
  assert.equal(path.basename(measurementsFileFor(csv)), "body_measurements.json");

  const written = saveMeasurements(csv, first.missingMeasurements);
  assert.equal(written.wrote, true);
  assert.equal(written.added, 11);
  const saved = readMeasurements(csv);
  assert.equal(saved.days[date].metrics.arm_left_cm.value, 31);
  assert.equal(saved.days[date].metrics.arm_right_cm.value, 31.5);
  assert.equal(saved.days[date].metrics.shoulder_width_cm.label, "肩宽");
  assert.equal(saved.days[date].metrics.shoulder_cm, undefined);
  const row = readDatabase(csv).rows.find((item) => item.date === date);
  assert.equal(row.shoulder_cm, "");

  const second = reconcile(makeApi(records), csv, date, date);
  assert.equal(second.missingMeasurements.length, 0);
  assert.equal(second.matchedMeasurementCount, 11);
});

test("已有围度不被覆盖，冲突单独报告，再次保存无改动", (t) => {
  const csv = tempCsv(t, "xunji-body-side-conflict-");
  saveMeasurements(csv, [{ date, neck_cm: 38 }]);
  const report = reconcile(
    makeApi([
      { id: 1, datestr: date, type: "neck", value: 37, unit: "cm", label: "脖围" },
      { id: 2, datestr: date, type: "arm_left", value: 30, unit: "cm", label: "左臂围" },
    ]),
    csv,
    date,
    date
  );
  assert.deepEqual(report.missingMeasurements, [{ date, arm_left_cm: 30 }]);
  assert.deepEqual(report.conflicts, [{ date, field: "neck_cm", xunji: 37, local: 38 }]);

  const saved = saveMeasurements(csv, report.missingMeasurements);
  assert.equal(saved.added, 1);
  const again = saveMeasurements(csv, [{ date, neck_cm: 37, arm_left_cm: 30 }]);
  assert.equal(again.wrote, false);
  const data = readMeasurements(csv);
  assert.equal(data.days[date].metrics.neck_cm.value, 38);
  assert.equal(data.days[date].metrics.arm_left_cm.value, 30);
});

test("同日多条取较大 id，异常单位和无效围度不写入", (t) => {
  const csv = tempCsv(t, "xunji-body-side-validate-");
  const report = reconcile(
    makeApi([
      { id: 3, datestr: date, type: "neck", value: 37, unit: "cm", label: "颈围" },
      { id: 8, datestr: date, type: "neck", value: 38, unit: "cm", label: "颈围" },
      { id: 9, datestr: date, type: "arm_left", value: 30, unit: "in", label: "左臂围" },
      { id: 10, datestr: date, type: "arm_right", value: "", unit: "cm", label: "右臂围" },
    ]),
    csv,
    date,
    date
  );
  assert.deepEqual(report.missingMeasurements, [{ date, neck_cm: 38 }]);
  assert.equal(report.multiPerDay.length, 1);
  assert.equal(report.otherMetrics.length, 1);
  assert.match(report.otherMetrics[0].reason, /单位/);
  assert.throws(() => saveMeasurements(csv, [{ date, unknown_cm: 1 }]), /未识别的围度字段/);
  assert.throws(() => saveMeasurements(csv, [{ date, neck_cm: 0 }]), /数值无效/);
});

test("写入新一天的围度前保留备份，损坏文件只读返回错误", (t) => {
  const csv = tempCsv(t, "xunji-body-side-backup-");
  saveMeasurements(csv, [{ date, neck_cm: 37 }]);
  saveMeasurements(csv, [{ date: "2025-06-11", neck_cm: 37 }]);
  const file = measurementsFileFor(csv);
  assert.equal(fs.existsSync(file + ".bak"), true);
  assert.deepEqual(Object.keys(readMeasurements(csv).days).sort(), [date, "2025-06-11"]);
  fs.writeFileSync(file, "{broken", "utf8");
  assert.match(readMeasurements(csv).error, /合法 JSON/);
  assert.equal(fs.existsSync(file + ".lock"), false);
});
