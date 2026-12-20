import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDataAudit,
  buildInsights,
  buildMealInsights,
  buildMeasurementReminders,
  buildSleepInsights,
  buildTrainingProgress,
  buildWeeklyReport,
} from "./insights.mjs";

const profile = {
  body: { assessmentRangeKg: [60, 80] },
  nutrition: {
    proteinTargetG: 120,
    trainingDayCalories: [2200, 2400],
    restDayCalories: [1900, 2100],
  },
  activity: { baselineSteps: 8000, sleepTargetMin: 420 },
};

function dayRows(count, start = "2025-12-01") {
  const startMs = Date.parse(start + "T00:00:00Z");
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(startMs + index * 86400000).toISOString().slice(0, 10);
    return {
      date,
      weight_kg: 72 + index * 0.05,
      sleep_actual_min: 420 + (index % 3) * 10,
      sleep_score: 90,
      sleep_start: "23:30",
      sleep_end: "07:00",
      steps: 5000 + index * 100,
      energy_subjective: 3 + (index % 2),
      waist_navel_cm: index === count - 1 ? 79 : "",
    };
  });
}

test("数据体检不使用零替代缺测，且不被围度缺项刷屏", () => {
  const rows = dayRows(3, "2025-12-01");
  const energy = {
    rows: rows.map((row) => ({
      date: row.date,
      intake: 2050,
      protein: 125,
      meals: 3,
      synced: "2025-12-05",
      training: row.date.endsWith("02") ? "休息" : "腿A",
      strength:
        row.date.endsWith("02")
          ? []
          : [{ title: "腿A", moves: [{ name: "杠铃深蹲", sets: [{ kg: 60, reps: 6, rpe: 8 }] }] }],
    })),
  };
  const audit = buildDataAudit({
    rows,
    energy,
    nutrition: { days: {} },
    scores: { days: {} },
    sleepSessions: { days: {} },
    watchWorkouts: { days: {} },
    dayContext: { days: {} },
    goals: { phases: [] },
    profile,
    today: "2025-12-04",
  });
  const first = audit.calendar.find((item) => item.date === "2025-12-01");
  assert.equal(first.statuses.weight, "complete");
  const missing = audit.calendar.find((item) => item.date === "2025-11-10");
  assert.equal(missing.statuses.weight, "missing");
  assert.equal(missing.statuses.sleep, "missing");
  assert.equal(audit.actions.some((item) => item.field === "waist"), false);
  assert.ok(audit.completeness.expected > 0);
  assert.ok(audit.completeness.percent > 0 && audit.completeness.percent < 100);
});

test("周报按阶段目标计算并排除标记不纳入均重的日期", () => {
  const rows = dayRows(14, "2025-12-01");
  rows[12].weight_kg = 90;
  const energy = {
    rows: rows.map((row) => ({
      date: row.date,
      intake: 2050,
      protein: 125,
      carbs: 220,
      fat: 70,
      meals: 3,
      synced: "2025-12-20",
      training: "推A",
      strength: [{ title: "推A", moves: [] }],
      gap: 300,
    })),
  };
  const data = {
    rows,
    energy,
    nutrition: { days: {} },
    dayContext: { days: { "2025-12-13": { excludeWeight: true } } },
    goals: {
      phases: [
        {
          id: "phase-1",
          name: "测试阶段",
          type: "cut",
          start: "2025-12-01",
          end: "",
          targetWeightRangeKg: [60, 80],
          proteinTargetG: 140,
          trainingDaysPerWeek: 4,
          deloadStartDates: ["2025-12-08"],
        },
      ],
    },
    profile,
    today: "2025-12-15",
  };
  const report = buildWeeklyReport(data, "2025-12-14", 7);
  assert.equal(report.start, "2025-12-08");
  assert.equal(report.end, "2025-12-14");
  const weight = report.metrics.find((item) => item.key === "weight");
  assert.equal(weight.n, 6);
  assert.ok(weight.current < 80, "应排除 90 kg 的非标准称重日");
  assert.equal(report.deloadDays, 7);
  assert.deepEqual(report.goal.targetWeightRangeKg, [60, 80]);
});

test("训练进步区分负重、辅助与自重，并单独统计核心动作", () => {
  const dates = ["2025-12-01", "2025-12-05", "2025-12-09", "2025-12-13"];
  const makeRow = (date, squats, assists, crunches, rpe) => ({
    date,
    strength: [
      {
        title: "腿A",
        minutes: 40,
        moves: [
          {
            name: "杠铃深蹲",
            sets: squats.map((kg) => ({ kg, reps: 6, rpe })),
          },
          {
            name: "平板蝴蝶收腹",
            sets: crunches.map((reps) => ({ kg: 0, reps, rpe })),
          },
        ],
      },
      {
        title: "拉A",
        moves: [
          {
            name: "引体向上（辅助）",
            sets: [{ kg: assists, reps: 8, rpe }],
          },
        ],
      },
    ],
  });
  const energy = {
    rows: [
      makeRow(dates[0], [50, 50, 50], 24, [12, 12, 12], 7),
      makeRow(dates[1], [50, 50, 50], 24, [12, 12, 12], 8),
      makeRow(dates[2], [50, 50, 50], 24, [12, 12, 12], 9),
      makeRow(dates[3], [60, 60, 60], 18, [15, 15, 15], 8),
    ],
  };
  const result = buildTrainingProgress({ energy, today: "2025-12-14" });
  const squat = result.exercises.find((item) => item.name === "杠铃深蹲");
  assert.equal(squat.mode, "loaded");
  assert.equal(squat.isPR, true);
  assert.ok(squat.bestE1rm > 60);
  const assisted = result.exercises.find((item) => item.name.includes("辅助"));
  assert.equal(assisted.mode, "assisted");
  assert.equal(assisted.isPR, true);
  assert.equal(assisted.bestLoadKg, null);
  const core = result.exercises.find((item) => item.name === "平板蝴蝶收腹");
  assert.equal(core.mode, "bodyweight");
  assert.equal(core.category, "core");
  assert.equal(result.balance.core, 12);
  assert.ok(result.balance.legs > 0);
});

test("睡眠规律支持跨午夜与多段主睡，并计算恢复相关性", () => {
  const rows = [
    { date: "2025-12-01", sleep_actual_min: 360, sleep_start: "00:00", sleep_end: "06:00", sleep_score: 82, sleep_rem_min: 80, sleep_deep_min: 70, energy_subjective: 2 },
    { date: "2025-12-02", sleep_actual_min: 420, sleep_start: "23:40", sleep_end: "06:10", sleep_score: 90, sleep_rem_min: 100, sleep_deep_min: 85, energy_subjective: 4 },
    { date: "2025-12-03", sleep_actual_min: 480, sleep_start: "00:20", sleep_end: "06:20", sleep_score: 95, sleep_rem_min: 120, sleep_deep_min: 90, energy_subjective: 5 },
  ];
  const sleepSessions = {
    days: {
      "2025-12-01": {
        sessions: [
          { kind: "night", start: "00:00", end: "06:00" },
          { kind: "nap", start: "14:00", end: "14:30" },
        ],
      },
      "2025-12-02": { sessions: [{ kind: "night", start: "23:40", end: "06:10" }] },
      "2025-12-03": { sessions: [{ kind: "night", start: "00:20", end: "06:20" }] },
    },
  };
  const result = buildSleepInsights({
    rows,
    sleepSessions,
    energy: {
      rows: [
        { date: "2025-12-01", strength: [{ moves: [{ sets: [{ rpe: 8 }] }] }] },
        { date: "2025-12-02", strength: [{ moves: [{ sets: [{ rpe: 7 }] }] }] },
        { date: "2025-12-03", strength: [{ moves: [{ sets: [{ rpe: 6 }] }] }] },
      ],
    },
    profile,
    today: "2025-12-04",
  });
  assert.equal(result.recordedDays, 3);
  assert.equal(result.avgActualMin, 420);
  assert.equal(result.totalDebtMin, 60);
  assert.equal(result.regularity.level, "good");
  assert.ok(result.bedtimeStdMin < 40, "23:40 与 00:20 应视为相差 40 分钟");
  assert.equal(result.correlations.sleepVsEnergy.n, 3);
  assert.equal(result.correlations.sleepVsRpe.n, 3);
  assert.ok(result.remPct > 0 && result.deepPct > 0);
});

test("餐次分析只对已知蛋白求均值并识别高钠餐", () => {
  const nutrition = {
    days: {
      "2025-12-19": {
        confirmedMeals: {
          morning: {
            items: [
              { name: "熟蛋清", amount: 500, unit: "g" },
              { name: "熟蛋清", amount: 500, unit: "g" },
            ],
            totals: { cal: 260, protein: 25, carb: 2, fat: 0 },
          },
          noon: {
            items: [{ name: "外卖", amount: 1, unit: "份" }],
            totals: { cal: 700, protein: null, carb: 80, fat: 30 },
          },
        },
        mealBreakdown: {
          morning: { items: 2, sodium: 1700, sodiumMatched: 2, sodiumPartial: false },
          noon: { items: 1, sodium: null, sodiumMatched: 0, sodiumPartial: true },
        },
      },
    },
  };
  const result = buildMealInsights({ nutrition, energy: { rows: [] }, goals: { phases: [] }, profile, today: "2025-12-20" });
  assert.equal(result.recordedDays, 1);
  assert.equal(result.avgProteinPerMeal, 25);
  assert.equal(result.highSodiumMeals.length, 1);
  assert.equal(result.highSodiumMeals[0].sodium, 1700);
  assert.equal(result.postworkout.days, 0);
});

test("围度提醒按 14 天周期识别缺失和到期", () => {
  const rows = [
    { date: "2025-12-18", waist_navel_cm: 78.5, shoulder_cm: 112 },
    { date: "2025-11-20", chest_cm: 96 },
  ];
  const reminders = buildMeasurementReminders({ rows, today: "2025-12-20" });
  assert.equal(reminders.items.find((item) => item.field === "waist_navel_cm").status, "ok");
  assert.equal(reminders.items.find((item) => item.field === "shoulder_cm").status, "ok");
  assert.equal(reminders.items.find((item) => item.field === "chest_cm").status, "due");
  assert.equal(reminders.items.find((item) => item.field === "thigh_cm").status, "missing");
  assert.ok(reminders.dueCount >= 3);
});

test("buildInsights 汇总目标、体检、周报与各分析模块", () => {
  const rows = dayRows(8, "2025-12-10");
  const energy = {
    rows: rows.map((row) => ({
      date: row.date,
      intake: 2050,
      protein: 125,
      meals: 3,
      synced: "2025-12-19",
      training: "推A",
      strength: [{ title: "推A", moves: [] }],
      gap: 300,
    })),
  };
  const data = {
    rows,
    energy,
    nutrition: { days: {} },
    scores: { days: {} },
    sleepSessions: { days: {} },
    watchWorkouts: { days: {} },
    dayContext: { days: {} },
    goals: { phases: [] },
    profile,
    today: "2025-12-18",
  };
  const result = buildInsights(data);
  assert.ok(result.audit);
  assert.ok(result.weekly);
  assert.ok(result.training);
  assert.ok(result.sleep);
  assert.ok(result.meals);
  assert.ok(result.measurements);
  assert.equal(result.goal.current.isDefault, true);
  assert.equal(result.goal.phaseCount, 0);
});
