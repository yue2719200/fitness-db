import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readDatabase, upsertMany } from "./upsert_health.mjs";
import { reconcile } from "./reconcile_xunji_body.mjs";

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

test("训记 weist 映射为本地肚脐腰围并仅在缺失时补写", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xunji-body-reconcile-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const csv = path.join(dir, "health_metrics.csv");
  upsertMany([{ date, weight_kg: 72.4 }], { csvPath: csv });

  const api = makeApi([
    { id: 3, datestr: date, type: "weist", value: 82, unit: "cm", label: "腰围" },
    { id: 2, datestr: date, type: "bodyfat", value: 21.5, unit: "%", label: "体脂率" },
    { id: 1, datestr: date, type: "weight", value: 72.4, unit: "kg", label: "体重" },
    { id: 4, datestr: date, type: "neck", value: 38, unit: "cm", label: "脖围" },
  ]);
  const first = reconcile(api, csv, date, date);
  assert.deepEqual(first.missingInLocal, [
    { date, bodyfat_pct: 21.5, waist_navel_cm: 82 },
  ]);
  assert.equal(first.otherMetrics.length, 1);
  assert.equal(first.otherMetrics[0].type, "neck");
  assert.equal(first.otherMetrics[0].reason, "未映射到本地列");

  upsertMany(first.missingInLocal, { csvPath: csv });
  const row = readDatabase(csv).rows.find((item) => item.date === date);
  assert.equal(row.waist_navel_cm, "82");

  const second = reconcile(api, csv, date, date);
  assert.equal(second.missingInLocal.length, 0);
  assert.equal(second.matchedFieldCount, 3);
});

test("训记腰围与本地已有值冲突时不进入缺失补写", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xunji-body-conflict-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const csv = path.join(dir, "health_metrics.csv");
  upsertMany([{ date, waist_navel_cm: 83 }], { csvPath: csv });

  const report = reconcile(
    makeApi([{ id: 3, datestr: date, type: "weist", value: 82, unit: "cm", label: "腰围" }]),
    csv,
    date,
    date
  );
  assert.equal(report.missingInLocal.length, 0);
  assert.deepEqual(report.conflicts, [
    { date, field: "waist_navel_cm", xunji: 82, local: 83 },
  ]);
});
