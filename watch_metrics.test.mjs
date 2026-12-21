import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createSnapshot, restoreSnapshot } from "./snapshots.mjs";
import { saveWatchMetricDays, readWatchMetrics, saveWatchMetricDay } from "./watch_metrics.mjs";

function makeTempCsv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fitness-watch-metrics-"));
  return { dir, csv: path.join(dir, "health_metrics.csv") };
}

test("保存与合并 Watch 6 身体成分及能量得分", () => {
  const { dir, csv } = makeTempCsv();
  try {
    const first = saveWatchMetricDay(csv, {
      date: "2025-06-15",
      source: "samsung_watch_screenshot",
      body: {
        weight_kg: 74.1,
        bodyfat_pct: 20.1,
        skeletal_muscle_kg: 32.5,
        fat_mass_kg: 14.9,
        body_water_kg: 42.6,
        bmi: 22.8,
        bmr_kcal: 1651,
      },
      notes: "手对手 BIA 实测",
    });
    assert.equal(first.day.version, 1);
    assert.equal(first.day.body.bodyfat_pct, 20.1);
    assert.equal(first.day.energy_score, null);

    // 同一天仅补充能量得分时保留已有 body 字段
    const second = saveWatchMetricDay(csv, {
      date: "2025-06-15",
      version: 1,
      energy_score: 84,
      energy_grade: "Good",
    });
    assert.equal(second.day.version, 2);
    assert.equal(second.day.body.skeletal_muscle_kg, 32.5);
    assert.equal(second.day.energy_score, 84);
    assert.equal(second.day.energy_grade, "Good");

    const loaded = readWatchMetrics(csv);
    assert.equal(loaded.error, undefined);
    assert.equal(loaded.days["2025-06-15"].body.bmr_kcal, 1651);
    assert.equal(loaded.days["2025-06-15"].energy_score, 84);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("版本冲突、范围校验与清空记录", () => {
  const { dir, csv } = makeTempCsv();
  try {
    saveWatchMetricDay(csv, {
      date: "2025-06-16",
      energy_score: 78,
    });
    assert.throws(
      () => saveWatchMetricDay(csv, { date: "2025-06-16", version: 99, energy_score: 80 }),
      /已被其他操作更新/
    );
    assert.throws(
      () => saveWatchMetricDay(csv, { date: "2025-06-16", energy_score: 120 }),
      /能量得分超出范围/
    );
    assert.throws(
      () => saveWatchMetricDay(csv, { date: "2025-06-16", body: { unknown_col: 1 } }),
      /未知字段/
    );

    const cleared = saveWatchMetricDay(csv, { date: "2025-06-16", clear: true });
    assert.equal(cleared.day, null);
    assert.equal(readWatchMetrics(csv).days["2025-06-16"], undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("分次补录、重复提交、无效批次回滚及快照恢复", () => {
  const {dir,csv} = makeTempCsv();
  const date = "2025-06-17";
  try {
    const record = {date,body:{bmi:22},energy_score:0};
    saveWatchMetricDay(csv,record);
    assert.equal(saveWatchMetricDay(csv,record).day.version,1);
    const partial = saveWatchMetricDay(csv,{date,body:{body_water_kg:40}}).day;
    assert.equal(partial.body.bmi,22);
    assert.equal(partial.energy_score,0);
    assert.throws(()=>saveWatchMetricDays(csv,[{date,energy_score:91},{date,energy_score:105}]));
    assert.equal(readWatchMetrics(csv).days[date].energy_score,0);
    const snapshot = createSnapshot(csv);
    saveWatchMetricDay(csv,{date,clear:true});
    assert.throws(()=>saveWatchMetricDay(csv,{...record,version:2}),/已被其他操作更新/);
    restoreSnapshot(csv,snapshot.name,{now:new Date(Date.now()+5000)});
    assert.deepEqual(readWatchMetrics(csv).days[date],partial);
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
