import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  GOALS_VERSION,
  fileFor,
  goalForDate,
  isDeloadDate,
  phaseForDate,
  readGoals,
  saveGoals,
} from "./goals.mjs";

function tempCsv(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "goals-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "health_metrics.csv");
}

const phaseA = {
  id: "cut-a",
  name: "减脂一阶段",
  type: "cut",
  start: "2025-11-01",
  end: "2025-12-31",
  targetWeightRangeKg: [60, 80],
  targetBodyfatPct: 15,
  proteinTargetG: 150,
  trainingDayCalories: [2200, 2400],
  restDayCalories: [1900, 2100],
  trainingDaysPerWeek: 4,
  deloadStartDates: ["2025-12-22"],
  notes: "测试阶段",
};

test("目标阶段排序、日期生效、回退默认与减载周识别", (t) => {
  const csv = tempCsv(t);
  const first = saveGoals(
    csv,
    {
      phases: [
        {
          id: "maintain-b",
          name: "维持",
          type: "maintain",
          start: "2026-01-01",
          proteinTargetG: 135,
        },
        phaseA,
      ],
    },
    { now: new Date("2025-12-20T00:00:00Z") }
  );
  assert.equal(first.version, GOALS_VERSION);
  assert.equal(first.revision, 1);
  assert.deepEqual(first.phases.map((item) => item.id), ["cut-a", "maintain-b"]);
  const stored = readGoals(csv);
  assert.equal(stored.phases.length, 2);
  assert.equal(phaseForDate(stored, "2025-12-20").id, "cut-a");
  assert.equal(phaseForDate(stored, "2026-01-01").id, "maintain-b");
  assert.equal(phaseForDate(stored, "2025-10-31"), null);

  const profile = {
    body: { assessmentRangeKg: [60, 70] },
    nutrition: {
      proteinTargetG: 120,
      trainingDayCalories: [2000, 2200],
      restDayCalories: [1800, 1900],
    },
  };
  const goal = goalForDate(stored, "2025-12-20", profile);
  assert.equal(goal.id, "cut-a");
  assert.equal(goal.proteinTargetG, 150);
  assert.equal(goal.targetWeightRangeKg[1], 80);
  assert.equal(isDeloadDate(goal, "2025-12-22"), true);
  assert.equal(isDeloadDate(goal, "2025-12-29"), false);
  const fallback = goalForDate(stored, "2025-10-20", profile);
  assert.equal(fallback.isDefault, true);
  assert.equal(fallback.proteinTargetG, 120);
  assert.deepEqual(fallback.trainingDayCalories, [2000, 2200]);
});

test("目标阶段拒绝重叠、乐观锁冲突并保留备份", (t) => {
  const csv = tempCsv(t);
  saveGoals(csv, { phases: [phaseA] });
  assert.throws(
    () =>
      saveGoals(csv, {
        revision: 1,
        phases: [
          phaseA,
          {
            id: "overlap",
            name: "重叠",
            type: "maintain",
            start: "2025-12-31",
            end: "2026-02-01",
          },
        ],
      }),
    /日期重叠/
  );
  assert.throws(
    () =>
      saveGoals(csv, {
        revision: 0,
        phases: [{ ...phaseA, proteinTargetG: 155 }],
      }),
    /其他窗口更新/
  );
  const updated = saveGoals(csv, {
    revision: 1,
    phases: [{ ...phaseA, proteinTargetG: 145 }],
  });
  assert.equal(updated.revision, 2);
  assert.ok(fs.existsSync(fileFor(csv) + ".bak"));
});
