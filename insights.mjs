/**
 * 纯函数分析层：数据体检、周报、训练进步、睡眠规律、餐次营养与围度提醒。
 * 所有结果由本地原始数据确定性计算，不调用外部服务，不修改任何数据文件。
 */
import { goalForDate, isDeloadDate } from "./goals.mjs";
import { CONTEXT_TAGS, WEIGHING_OPTIONS } from "./day_context.mjs";

const DAY_MS = 86400000;
const TAG_LABELS = Object.fromEntries(CONTEXT_TAGS.map((item) => [item.key, item.label]));
const WEIGHING_LABELS = Object.fromEntries(
  WEIGHING_OPTIONS.map((item) => [item.key, item.label])
);
export const MEAL_LABELS = {
  morning: "早餐",
  noon: "午餐",
  night: "晚餐",
  postworkout: "练后",
  snack: "加餐",
  other: "其他",
};

const num = (value) =>
  value === undefined ||
  value === null ||
  String(value).trim() === "" ||
  !Number.isFinite(Number(value))
    ? null
    : Number(value);

const round = (value, digits = 1) =>
  value === null || !Number.isFinite(value)
    ? null
    : Number(value.toFixed(digits));

const addDays = (date, days) =>
  new Date(Date.parse(date + "T00:00:00Z") + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

const daysBetween = (from, to) =>
  Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / DAY_MS);

const inRange = (date, start, end) => date >= start && date <= end;

function mean(values) {
  const clean = values.filter((value) => Number.isFinite(value));
  if (!clean.length) return { value: null, n: 0 };
  return {
    value: clean.reduce((sum, value) => sum + value, 0) / clean.length,
    n: clean.length,
  };
}

function total(values) {
  const clean = values.filter((value) => Number.isFinite(value));
  return clean.length ? clean.reduce((sum, value) => sum + value, 0) : null;
}

function pearson(pairs) {
  if (pairs.length < 3) return null;
  const xs = pairs.map((item) => item[0]);
  const ys = pairs.map((item) => item[1]);
  const mx = mean(xs).value;
  const my = mean(ys).value;
  let numerator = 0;
  let dx = 0;
  let dy = 0;
  for (let index = 0; index < pairs.length; index++) {
    const ax = xs[index] - mx;
    const ay = ys[index] - my;
    numerator += ax * ay;
    dx += ax * ax;
    dy += ay * ay;
  }
  if (!dx || !dy) return null;
  return numerator / Math.sqrt(dx * dy);
}

function correlationText(value) {
  if (value === null) return "样本不足";
  const strength =
    Math.abs(value) >= 0.6 ? "较强" : Math.abs(value) >= 0.3 ? "中等" : "较弱";
  const direction = value > 0.08 ? "正相关" : value < -0.08 ? "负相关" : "接近无相关";
  return `${strength}${direction}`;
}

function nutrientFor(nutrition, date, key) {
  const row = nutrition?.days?.[date];
  if (!row) return null;
  const manual = row.manual?.[key];
  if (manual && Number.isFinite(Number(manual.value))) {
    return { value: Number(manual.value), source: manual.source || "手填", full: true };
  }
  const auto = row.auto?.[key];
  if (auto && Number.isFinite(Number(auto.value))) {
    return {
      value: Number(auto.value),
      source: auto.source || "估算",
      full: auto.source !== "部分小计",
    };
  }
  return null;
}

function energyByDate(energy) {
  return new Map((energy?.rows ?? []).map((row) => [row.date, row]));
}

function reviewedDiet(row, today) {
  return Boolean(
    row &&
      row.date < today &&
      num(row.intake) !== null &&
      num(row.meals) >= 2 &&
      row.synced &&
      row.synced > row.date
  );
}

function isRestDay(energyRow, contextRow) {
  if (contextRow?.tags?.includes("rest_day")) return true;
  return Boolean(energyRow && String(energyRow.training || "").includes("休息"));
}

function isTrainingDay(energyRow) {
  if (!energyRow) return false;
  if (Array.isArray(energyRow.strength) && energyRow.strength.length) return true;
  const training = String(energyRow.training || "").trim();
  return Boolean(training && !training.includes("休息") && training !== "待核对");
}

function isDeloadDay(goals, profile, date) {
  return isDeloadDate(goalForDate(goals, date, profile), date);
}

function averageWeight(rows, context, start, end) {
  const values = rows
    .filter(
      (row) =>
        inRange(row.date, start, end) &&
        !context?.days?.[row.date]?.excludeWeight &&
        num(row.weight_kg) !== null
    )
    .map((row) => num(row.weight_kg));
  return mean(values);
}

function metricCell(status, label, date, page = "entry", field = "") {
  return { status, label, date, page, field };
}

export function buildDataAudit({
  rows = [],
  energy = { rows: [] },
  nutrition = { days: {} },
  scores = { days: {} },
  sleepSessions = { days: {} },
  watchWorkouts = { days: {} },
  dayContext = { days: {} },
  goals = { phases: [] },
  profile = {},
  today,
}) {
  const windowDays = 30;
  const end = addDays(today, -1);
  const start = addDays(end, -(windowDays - 1));
  const rowByDate = new Map(rows.map((row) => [row.date, row]));
  const energyMap = energyByDate(energy);
  const core = ["weight", "sleep", "steps", "diet", "training"];
  const optional = ["waist", "fiber", "sodium", "score"];
  const calendar = [];
  const actions = [];
  let expectedCore = 0;
  let completedCore = 0;
  let fullyCompleteDays = 0;

  for (let offset = 0; offset < windowDays; offset++) {
    const date = addDays(start, offset);
    const row = rowByDate.get(date) || {};
    const energyRow = energyMap.get(date);
    const contextRow = dayContext?.days?.[date];
    const missed = contextRow?.tags?.includes("missed_log");
    const statuses = {};
    const missingLabels = [];

    statuses.weight = num(row.weight_kg) !== null ? "complete" : missed ? "na" : "missing";
    statuses.sleep =
      num(row.sleep_actual_min) !== null ? "complete" : missed ? "na" : "missing";
    statuses.steps = num(row.steps) !== null ? "complete" : missed ? "na" : "missing";
    if (reviewedDiet(energyRow, today)) statuses.diet = "complete";
    else if (energyRow && num(energyRow.intake) !== null) statuses.diet = "partial";
    else statuses.diet = missed ? "na" : "missing";
    if (isRestDay(energyRow, contextRow)) statuses.training = "rest";
    else if (isTrainingDay(energyRow)) statuses.training = "complete";
    else statuses.training = missed ? "na" : "missing";

    const fiber = nutrientFor(nutrition, date, "fiber");
    const sodium = nutrientFor(nutrition, date, "sodium");
    statuses.waist = num(row.waist_navel_cm) !== null ? "complete" : "missing";
    statuses.fiber = fiber ? (fiber.full ? "complete" : "partial") : "missing";
    statuses.sodium = sodium ? (sodium.full ? "complete" : "partial") : "missing";
    statuses.score = scores?.days?.[date] ? "complete" : "missing";

    const labels = {
      weight: "体重",
      sleep: "睡眠",
      steps: "步数",
      diet: "饮食",
      training: "训练",
      waist: "腰围",
      fiber: "纤维",
      sodium: "钠",
      score: "评分",
    };
    let dayExpected = 0;
    let dayDone = 0;
    for (const key of core) {
      if (statuses[key] === "na") continue;
      expectedCore++;
      dayExpected++;
      if (statuses[key] === "complete" || statuses[key] === "rest") {
        completedCore++;
        dayDone++;
      } else {
        missingLabels.push(labels[key]);
        actions.push(
          metricCell(
            statuses[key],
            statuses[key] === "partial" ? `确认 ${date} 饮食` : `补录 ${date} ${labels[key]}`,
            date,
            key === "diet" ? "energy" : "entry",
            key
          )
        );
      }
    }
    for (const key of optional) {
      if (statuses[key] !== "missing" && statuses[key] !== "partial") continue;
      // 围度有独立的 14 天复测提醒，不在 30 天日历里逐日刷屏。
      if (key === "waist") continue;
      // 纤维、钠只对已复核的完整饮食日提示；评分只对已完整结算的核心日提示。
      if ((key === "fiber" || key === "sodium") && statuses.diet !== "complete") continue;
      if (key === "score" && (date === today || dayExpected === 0 || dayDone !== dayExpected)) continue;
      actions.push(
        metricCell(
          statuses[key],
          statuses[key] === "partial" ? `核对 ${date} ${labels[key]}` : `补录 ${date} ${labels[key]}`,
          date,
          key === "score" ? "insights" : key === "fiber" || key === "sodium" ? "energy" : "entry",
          key
        )
      );
    }
    if (dayExpected && dayDone === dayExpected) fullyCompleteDays++;
    calendar.push({
      date,
      statuses,
      complete: dayExpected ? dayDone / dayExpected : 1,
      missing: missingLabels,
      tags: contextRow?.tags ?? [],
      weighing: contextRow?.weighing || "",
      deload: isDeloadDay(goals, profile, date),
    });
  }

  const latestSynced = (energy?.rows ?? [])
    .map((row) => row.synced)
    .filter(Boolean)
    .sort()
    .at(-1);
  const lastWith = (field) =>
    rows
      .filter((row) => num(row[field]) !== null)
      .map((row) => row.date)
      .sort()
      .at(-1) || null;
  const freshness = [
    { key: "weight", label: "体重", date: lastWith("weight_kg") },
    { key: "waist", label: "腰围", date: lastWith("waist_navel_cm") },
    { key: "sleep", label: "睡眠", date: lastWith("sleep_actual_min") },
    { key: "energy", label: "饮食与训练", date: latestSynced || null },
    {
      key: "nutrition",
      label: "纤维与钠",
      date: Object.keys(nutrition?.days ?? {}).sort().at(-1) || null,
    },
    {
      key: "watch",
      label: "手表训练",
      date: Object.keys(watchWorkouts?.days ?? {}).sort().at(-1) || null,
    },
    {
      key: "score",
      label: "AI 评分",
      date: Object.keys(scores?.days ?? {}).sort().at(-1) || null,
    },
  ].map((item) => {
    if (!item.date) return { ...item, daysAgo: null, status: "missing" };
    const daysAgo = Math.max(0, daysBetween(item.date, today));
    return {
      ...item,
      daysAgo,
      status: daysAgo <= 2 ? "fresh" : daysAgo <= 7 ? "recent" : "stale",
    };
  });

  actions.sort((a, b) => b.date.localeCompare(a.date));
  const percent = expectedCore ? Math.round((completedCore / expectedCore) * 100) : 0;
  const biggestGap = core
    .map((key) => ({
      key,
      label: { weight: "体重", sleep: "睡眠", steps: "步数", diet: "饮食", training: "训练" }[key],
      count: calendar.filter((day) => day.statuses[key] === "missing" || day.statuses[key] === "partial").length,
    }))
    .sort((a, b) => b.count - a.count)[0];
  return {
    windowDays,
    start,
    end,
    completeness: {
      percent,
      expected: expectedCore,
      completed: completedCore,
      fullyCompleteDays,
    },
    calendar,
    actions: actions.slice(0, 24),
    freshness,
    summary: expectedCore
      ? `近 ${windowDays} 天核心记录完整度 ${percent}%，${fullyCompleteDays} 天全部齐全${
          biggestGap?.count ? `，主要缺口是${biggestGap.label} ${biggestGap.count} 天` : ""
        }。`
      : "近 30 天暂无可评估的核心记录。",
  };
}

function rangeMetrics(data, start, end) {
  const { rows, energy, nutrition, dayContext, goals, profile, today } = data;
  const energyMap = energyByDate(energy);
  const rangeRows = rows.filter((row) => inRange(row.date, start, end));
  const weight = averageWeight(rows, dayContext, start, end);
  const diet = (energy?.rows ?? []).filter(
    (row) => inRange(row.date, start, end) && reviewedDiet(row, today)
  );
  const trainingRows = (energy?.rows ?? []).filter(
    (row) => inRange(row.date, start, end) && isTrainingDay(row)
  );
  const restDays = (energy?.rows ?? []).filter(
    (row) => inRange(row.date, start, end) && isRestDay(row, dayContext?.days?.[row.date])
  ).length;
  const sessions = trainingRows.flatMap((row) => row.strength ?? []);
  const trainingSetCount = sessions.reduce(
    (sum, session) =>
      sum +
      (session.moves ?? []).reduce(
        (moveSum, move) =>
          moveSum + (move.sets ?? []).filter((set) => num(set.reps) > 0).length,
        0
      ),
    0
  );
  const proteinTargetAt = (date) =>
    goalForDate(goals, date, profile).proteinTargetG;
  const proteinHits = diet.filter(
    (row) => num(row.protein) !== null && num(row.protein) >= proteinTargetAt(row.date)
  ).length;
  const fiber = [];
  const sodium = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const f = nutrientFor(nutrition, date, "fiber");
    const s = nutrientFor(nutrition, date, "sodium");
    if (f?.full) fiber.push(f.value);
    if (s?.full) sodium.push(s.value);
  }
  return {
    weight,
    intake: mean(diet.map((row) => num(row.intake))),
    protein: mean(diet.map((row) => num(row.protein))),
    carbs: mean(diet.map((row) => num(row.carbs))),
    fat: mean(diet.map((row) => num(row.fat))),
    proteinHits,
    dietDays: diet.length,
    trainingDays: trainingRows.length,
    sessions: sessions.length,
    trainingSets: trainingSetCount,
    restDays,
    steps: mean(rangeRows.map((row) => num(row.steps))),
    sleep: mean(rangeRows.map((row) => num(row.sleep_actual_min))),
    gap: total((energy?.rows ?? []).filter((row) => inRange(row.date, start, end)).map((row) => num(row.gap))),
    gapDays: (energy?.rows ?? []).filter(
      (row) => inRange(row.date, start, end) && num(row.gap) !== null
    ).length,
    tennisMin: total((energy?.rows ?? []).filter((row) => inRange(row.date, start, end)).map((row) => num(row.tennis))),
    fiber: mean(fiber),
    sodium: mean(sodium),
  };
}

export function buildWeeklyReport(data, endDate, days = 7) {
  const { rows, energy, dayContext, goals, profile, today } = data;
  const end = endDate || addDays(today, -1);
  const start = addDays(end, -(days - 1));
  const previousEnd = addDays(start, -1);
  const previousStart = addDays(previousEnd, -(days - 1));
  const current = rangeMetrics(data, start, end);
  const previous = rangeMetrics(data, previousStart, previousEnd);
  const goal = goalForDate(goals, end, profile);
  const periodDates = [];
  for (let date = start; date <= end; date = addDays(date, 1)) periodDates.push(date);
  const weightChange =
    current.weight.value !== null && previous.weight.value !== null
      ? current.weight.value - previous.weight.value
      : null;
  const metrics = [
    {
      key: "weight",
      label: "均重",
      unit: "kg",
      current: round(current.weight.value),
      previous: round(previous.weight.value),
      n: current.weight.n,
      previousN: previous.weight.n,
      change: round(weightChange),
      note: "排除已标记不入均值的称重日",
    },
    {
      key: "intake",
      label: "日均摄入",
      unit: "kcal",
      current: round(current.intake.value, 0),
      previous: round(previous.intake.value, 0),
      n: current.intake.n,
      previousN: previous.intake.n,
      change:
        current.intake.value !== null && previous.intake.value !== null
          ? Math.round(current.intake.value - previous.intake.value)
          : null,
      note: "仅已确认完整饮食日",
    },
    {
      key: "protein",
      label: "日均蛋白质",
      unit: "g",
      current: round(current.protein.value),
      previous: round(previous.protein.value),
      n: current.protein.n,
      previousN: previous.protein.n,
      change:
        current.protein.value !== null && previous.protein.value !== null
          ? round(current.protein.value - previous.protein.value)
          : null,
      note: `${current.proteinHits}/${current.dietDays} 天达到阶段目标 ${goal.proteinTargetG} g`,
    },
    {
      key: "training",
      label: "力量主训",
      unit: "天",
      current: current.trainingDays,
      previous: previous.trainingDays,
      n: current.trainingDays,
      previousN: previous.trainingDays,
      change: current.trainingDays - previous.trainingDays,
      note: `${current.trainingSets} 正式组 · 明确休息 ${current.restDays} 天`,
    },
    {
      key: "sleep",
      label: "平均实睡",
      unit: "分钟",
      current: round(current.sleep.value, 0),
      previous: round(previous.sleep.value, 0),
      n: current.sleep.n,
      previousN: previous.sleep.n,
      change:
        current.sleep.value !== null && previous.sleep.value !== null
          ? Math.round(current.sleep.value - previous.sleep.value)
          : null,
      note: `目标 ${profile?.activity?.sleepTargetMin ?? 420} 分钟`,
    },
    {
      key: "steps",
      label: "日均步数",
      unit: "步",
      current: round(current.steps.value, 0),
      previous: round(previous.steps.value, 0),
      n: current.steps.n,
      previousN: previous.steps.n,
      change:
        current.steps.value !== null && previous.steps.value !== null
          ? Math.round(current.steps.value - previous.steps.value)
          : null,
      note: `基线 ${profile?.activity?.baselineSteps ?? 7000} 步`,
    },
    {
      key: "gap",
      label: "累计热量差",
      unit: "kcal",
      current: round(current.gap, 0),
      previous: round(previous.gap, 0),
      n: current.gapDays,
      previousN: previous.gapDays,
      change:
        current.gap !== null && previous.gap !== null
          ? Math.round(current.gap - previous.gap)
          : null,
      note: `已计入 ${current.gapDays} 天`,
    },
    {
      key: "fiber",
      label: "日均纤维",
      unit: "g",
      current: round(current.fiber.value),
      previous: round(previous.fiber.value),
      n: current.fiber.n,
      previousN: previous.fiber.n,
      change:
        current.fiber.value !== null && previous.fiber.value !== null
          ? round(current.fiber.value - previous.fiber.value)
          : null,
      note: "仅完整日值",
    },
    {
      key: "sodium",
      label: "日均钠",
      unit: "mg",
      current: round(current.sodium.value, 0),
      previous: round(previous.sodium.value, 0),
      n: current.sodium.n,
      previousN: previous.sodium.n,
      change:
        current.sodium.value !== null && previous.sodium.value !== null
          ? Math.round(current.sodium.value - previous.sodium.value)
          : null,
      note: "仅完整日值",
    },
  ];
  const actions = [];
  const targetRange = goal.targetWeightRangeKg;
  if (current.weight.value !== null && targetRange?.length === 2) {
    if (current.weight.value > targetRange[1]) {
      actions.push(`本周均重 ${round(current.weight.value)} kg，高于阶段区间上限 ${targetRange[1]} kg。`);
    } else if (current.weight.value < targetRange[0]) {
      actions.push(`本周均重 ${round(current.weight.value)} kg，低于阶段区间下限 ${targetRange[0]} kg，建议复盘阶段目标。`);
    }
  }
  if (weightChange !== null && weightChange <= -0.8) {
    actions.push(`本周均重较前一周下降 ${Math.abs(round(weightChange))} kg，速度偏快，优先核对热量缺口、训练与恢复。`);
  }
  if (current.dietDays && current.proteinHits / current.dietDays < 0.7) {
    actions.push(`蛋白质达标 ${current.proteinHits}/${current.dietDays} 天，优先在未达标餐次补足蛋白质。`);
  }
  if (goal.trainingDaysPerWeek !== null && current.trainingDays < goal.trainingDaysPerWeek) {
    actions.push(`力量主训 ${current.trainingDays} 天，低于阶段目标 ${goal.trainingDaysPerWeek} 天。`);
  }
  const sleepTarget = profile?.activity?.sleepTargetMin ?? 420;
  if (current.sleep.value !== null && current.sleep.value < sleepTarget - 30) {
    actions.push(`平均实睡 ${Math.round(current.sleep.value)} 分钟，比目标少 ${Math.round(sleepTarget - current.sleep.value)} 分钟。`);
  }
  if (current.sodium.value !== null && current.sodium.value >= 3000) {
    actions.push(`完整记录日钠日均约 ${Math.round(current.sodium.value)} mg，优先减少高钠加工食品和酱料。`);
  }
  if (!actions.length) {
    actions.push("本周核心指标基本稳定，保持当前节奏并继续补齐缺失记录。");
  }
  return {
    start,
    end,
    days,
    previousStart,
    previousEnd,
    goal,
    deloadDays: periodDates.filter((date) => isDeloadDay(goals, profile, date)).length,
    metrics,
    actions: actions.slice(0, 4),
  };
}

function sessionCategory(title, movement = "") {
  const move = String(movement || "");
  const session = String(title || "");
  // 腹肌动作即使放在腿日或推日，也单独计入核心，避免扭曲推拉腿平衡。
  if (/卷腹|收腹|平板|核心|腹/.test(move)) return "core";
  if (/卧推|推胸|推肩|肩推|飞鸟|侧平举|臂屈伸|俯卧撑/.test(move)) {
    return "push";
  }
  if (/下拉|引体|划船|弯举|反向飞鸟|面拉|直臂/.test(move)) {
    return "pull";
  }
  if (/深蹲|硬拉|腿举|箭步|提踵|腿屈伸|腿弯举|臀|后踢/.test(move)) {
    return "legs";
  }
  if (/^推/i.test(session)) return "push";
  if (/^拉/i.test(session)) return "pull";
  if (/^腿/i.test(session)) return "legs";
  return "other";
}

function exerciseSets(sets) {
  return (sets ?? []).filter((set) => num(set.reps) > 0);
}

function exerciseE1rm(sets, mode) {
  if (mode !== "loaded") return null;
  const values = sets
    .map((set) => {
      const kg = num(set.kg);
      const reps = num(set.reps);
      return kg > 0 && reps >= 1 && reps <= 20 ? kg * (1 + reps / 30) : null;
    })
    .filter((value) => value !== null);
  return values.length ? Math.max(...values) : null;
}

export function buildTrainingProgress({ energy = { rows: [] }, today }) {
  const byExercise = new Map();
  const sessions = [];
  for (const row of [...(energy.rows ?? [])].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const session of row.strength ?? []) {
      const title = String(session.title || "");
      const moves = session.moves ?? [];
      let sessionSets = 0;
      let rpeValues = [];
      for (const move of moves) {
        const sets = exerciseSets(move.sets);
        if (!sets.length) continue;
        sessionSets += sets.length;
        const name = String(move.name || "未命名动作").trim();
        const loads = sets.map((set) => num(set.kg)).filter((value) => value !== null);
        const positiveLoads = loads.filter((value) => value > 0);
        const mode = /辅助|assist/i.test(name)
          ? "assisted"
          : positiveLoads.length
            ? "loaded"
            : "bodyweight";
        const reps = sets.map((set) => num(set.reps)).filter((value) => value !== null);
        const rpes = sets.map((set) => num(set.rpe)).filter((value) => value !== null);
        rpeValues.push(...rpes);
        const record = {
          date: row.date,
          title,
          name,
          category: sessionCategory(title, name),
          mode,
          sets: sets.length,
          totalReps: reps.reduce((sum, value) => sum + value, 0),
          maxLoad: positiveLoads.length
            ? Math.max(...positiveLoads)
            : mode === "assisted" && loads.length
              ? Math.max(...loads)
              : null,
          avgRpe: mean(rpes).value,
          e1rm: exerciseE1rm(sets, mode),
        };
        if (!byExercise.has(name)) byExercise.set(name, []);
        byExercise.get(name).push(record);
      }
      sessions.push({
        date: row.date,
        title,
        minutes: num(session.minutes),
        sets: sessionSets,
        avgRpe: mean(rpeValues).value,
        categories: [...new Set(moves.map((move) => sessionCategory(title, move.name)))],
      });
    }
  }
  const exercises = [...byExercise.entries()].map(([name, list]) => {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const latest = list.at(-1);
    const previous = list.slice(0, -1);
    let isPR = false;
    if (latest.mode === "loaded") {
      const prevLoad = Math.max(...previous.map((item) => item.maxLoad ?? 0), 0);
      const prevE1rm = Math.max(...previous.map((item) => item.e1rm ?? 0), 0);
      isPR =
        (latest.maxLoad !== null && latest.maxLoad > prevLoad) ||
        (latest.e1rm !== null && latest.e1rm > prevE1rm && previous.length > 0);
    } else if (latest.mode === "bodyweight") {
      const prevReps = Math.max(...previous.map((item) => item.totalReps ?? 0), 0);
      isPR = latest.totalReps > prevReps;
    } else if (latest.mode === "assisted") {
      const prevAssist = Math.min(...previous.map((item) => item.maxLoad ?? Infinity));
      isPR =
        latest.maxLoad !== null &&
        latest.maxLoad < prevAssist &&
        previous.length > 0;
    }
    const last3 = list.slice(-3);
    let stall = false;
    if (last3.length === 3) {
      const rpe = mean(last3.map((item) => item.avgRpe)).value;
      if (latest.mode === "loaded") {
        const loads = last3.map((item) => item.maxLoad ?? 0);
        const reps = last3.map((item) => item.totalReps);
        stall = loads[2] <= loads[0] && reps[2] <= reps[0] && (rpe ?? 0) >= 8;
      } else if (latest.mode === "assisted") {
        const assist = last3.map((item) => item.maxLoad ?? 0);
        stall = assist[2] >= assist[0] && last3[2].totalReps <= last3[0].totalReps && (rpe ?? 0) >= 8;
      } else {
        stall = last3[2].totalReps <= last3[0].totalReps && (rpe ?? 0) >= 8;
      }
    }
    const recent = list.slice(-5).reverse();
    return {
      name,
      category: latest.category,
      mode: latest.mode,
      sessionCount: list.length,
      lastDate: latest.date,
      latest: recent[0],
      recent,
      bestLoadKg: latest.mode === "loaded" ? Math.max(...list.map((item) => item.maxLoad ?? 0)) : null,
      bestE1rm: latest.mode === "loaded" ? Math.max(...list.map((item) => item.e1rm ?? 0)) : null,
      bestReps: Math.max(...list.map((item) => item.totalReps ?? 0)),
      isPR,
      stall,
      suggestion: isPR
        ? "最近一次刷新最好成绩，下次优先保持动作质量并小幅加重或加 1 次。"
        : stall
          ? "最近 3 次未见进展且 RPE 偏高，可维持重量、减载或先修正动作。"
          : "当前趋势平稳，可按计划增加 1 次或小幅加重。",
    };
  });
  exercises.sort(
    (a, b) => b.lastDate.localeCompare(a.lastDate) || b.sessionCount - a.sessionCount
  );
  const start28 = addDays(today, -27);
  const balance = { push: 0, pull: 0, legs: 0, core: 0, other: 0 };
  for (const row of energy.rows ?? []) {
    if (row.date < start28 || row.date >= today) continue;
    for (const strength of row.strength ?? []) {
      for (const move of strength.moves ?? []) {
        const count = exerciseSets(move.sets).length;
        if (count) balance[sessionCategory(strength.title, move.name)] += count;
      }
    }
  }
  const recentSessions = sessions
    .filter((item) => item.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);
  return {
    exercises,
    recentSessions,
    balance,
    balanceHint:
      balance.push && balance.pull && balance.pull < balance.push * 0.7
        ? "近 28 天拉类正式组少于推类，留意推拉平衡。"
        : balance.push && balance.legs && balance.legs < balance.push * 0.6
          ? "近 28 天腿部正式组明显少于推类，检查腿部训练覆盖。"
          : "近 28 天推拉腿结构基本可比较。",
    recentPRs: exercises.filter((item) => item.isPR).slice(0, 6),
    stalls: exercises.filter((item) => item.stall).slice(0, 6),
    totalSessions28: sessions.filter((item) => item.date >= start28 && item.date < today).length,
    totalSets28: Object.values(balance).reduce((sum, value) => sum + value, 0),
  };
}

function stddev(values) {
  if (values.length < 2) return null;
  const avg = mean(values).value;
  return Math.sqrt(
    values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length
  );
}

function clockMinutes(time, bedtime = false) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time || "")) return null;
  const [hour, minute] = time.split(":").map(Number);
  let value = hour * 60 + minute;
  if (bedtime && hour < 12) value += 1440;
  return value;
}

export function buildSleepInsights({
  rows = [],
  sleepSessions = { days: {} },
  energy = { rows: [] },
  profile = {},
  today,
}) {
  const start = addDays(today, -29);
  const relevant = rows.filter((row) => row.date >= start && row.date <= today);
  const actual = relevant.map((row) => num(row.sleep_actual_min)).filter((value) => value !== null);
  const target = profile?.activity?.sleepTargetMin ?? 420;
  const debt = actual.reduce((sum, value) => sum + Math.max(0, target - value), 0);
  const sleepScores = relevant
    .map((row) => num(row.sleep_score))
    .filter((value) => value !== null);
  const remPct = [];
  const deepPct = [];
  for (const row of relevant) {
    const totalSleep = num(row.sleep_actual_min);
    const rem = num(row.sleep_rem_min);
    const deep = num(row.sleep_deep_min);
    if (totalSleep > 0 && rem !== null) remPct.push((rem / totalSleep) * 100);
    if (totalSleep > 0 && deep !== null) deepPct.push((deep / totalSleep) * 100);
  }
  const bedtimes = [];
  const wakeTimes = [];
  for (const row of relevant) {
    const sessions = sleepSessions?.days?.[row.date]?.sessions ?? [];
    const main = sessions.find((session) => session.kind === "night") || sessions[0];
    const startTime = main?.start ?? row.sleep_start;
    const endTime = main?.end ?? row.sleep_end;
    const bed = clockMinutes(startTime, true);
    const wake = clockMinutes(endTime, false);
    if (bed !== null) bedtimes.push(bed);
    if (wake !== null) wakeTimes.push(wake);
  }
  const bedStd = stddev(bedtimes);
  const wakeStd = stddev(wakeTimes);
  const maxStd = Math.max(bedStd ?? 0, wakeStd ?? 0);
  const regularity =
    bedStd === null && wakeStd === null
      ? { label: "样本不足", score: null, level: "unknown" }
      : maxStd <= 30
        ? { label: "稳定", score: 90, level: "good" }
        : maxStd <= 60
          ? { label: "有波动", score: 72, level: "mid" }
          : { label: "波动较大", score: 52, level: "fair" };
  const rowByDate = new Map(rows.map((row) => [row.date, row]));
  const energyMap = energyByDate(energy);
  const energyPairs = relevant
    .map((row) => [num(row.sleep_actual_min), num(row.energy_subjective)])
    .filter(([sleep, energyValue]) => sleep !== null && energyValue !== null);
  const rpeByDate = new Map();
  for (const row of energy?.rows ?? []) {
    const rpes = (row.strength ?? []).flatMap((session) =>
      (session.moves ?? []).flatMap((move) =>
        (move.sets ?? []).map((set) => num(set.rpe)).filter((value) => value !== null)
      )
    );
    if (rpes.length) rpeByDate.set(row.date, mean(rpes).value);
  }
  const rpePairs = relevant
    .map((row) => [num(row.sleep_actual_min), rpeByDate.get(row.date) ?? null])
    .filter(([sleep, rpe]) => sleep !== null && rpe !== null);
  const energyR = pearson(energyPairs);
  const rpeR = pearson(rpePairs);
  return {
    windowDays: 30,
    recordedDays: actual.length,
    avgActualMin: round(mean(actual).value, 0),
    avgScore: round(mean(sleepScores).value, 1),
    totalDebtMin: actual.length ? Math.round(debt) : null,
    avgDebtMin: actual.length ? Math.round(debt / actual.length) : null,
    remPct: round(mean(remPct).value),
    deepPct: round(mean(deepPct).value),
    bedtimeStdMin: round(bedStd, 0),
    wakeStdMin: round(wakeStd, 0),
    regularity,
    correlations: {
      sleepVsEnergy: {
        r: energyR === null ? null : round(energyR, 2),
        n: energyPairs.length,
        text: correlationText(energyR),
      },
      sleepVsRpe: {
        r: rpeR === null ? null : round(rpeR, 2),
        n: rpePairs.length,
        text: correlationText(rpeR),
      },
    },
    recent: relevant
      .filter((row) => num(row.sleep_actual_min) !== null)
      .slice(-10)
      .reverse()
      .map((row) => {
        const value = num(row.sleep_actual_min);
        return {
          date: row.date,
          actualMin: value,
          targetMin: target,
          deltaMin: value - target,
          score: num(row.sleep_score),
          remPct:
            num(row.sleep_rem_min) !== null
              ? round((num(row.sleep_rem_min) / value) * 100)
              : null,
          deepPct:
            num(row.sleep_deep_min) !== null
              ? round((num(row.sleep_deep_min) / value) * 100)
              : null,
        };
      }),
    summary: actual.length
      ? `近 30 天有 ${actual.length} 天睡眠记录，平均实睡 ${fmtMinutes(mean(actual).value)}，作息规律性${regularity.label}。`
      : "近 30 天暂无睡眠记录。",
  };
}

function fmtMinutes(value) {
  if (value === null || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  return `${Math.floor(rounded / 60)} 小时 ${String(rounded % 60).padStart(2, "0")} 分`;
}

export function buildMealInsights({ nutrition = { days: {} }, energy = { rows: [] }, goals, profile, today }) {
  const start = addDays(today, -29);
  const mealStats = {};
  const days = [];
  let totalMeals = 0;
  let proteinMeals = 0;
  let totalProtein = 0;
  let largestProteinSum = 0;
  let largestProteinDays = 0;
  let proteinHitDays = 0;
  const postProtein = [];
  const postCarbs = [];
  const highSodiumMeals = [];
  for (const [date, row] of Object.entries(nutrition?.days ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    if (date < start || date > today || !row?.confirmedMeals) continue;
    const entries = [];
    for (const [type, meal] of Object.entries(row.confirmedMeals)) {
      const totals = meal?.totals ?? {};
      const protein = num(totals.protein);
      const carbs = num(totals.carb);
      const entry = {
        type,
        label: MEAL_LABELS[type] || type,
        cal: num(totals.cal),
        protein,
        carbs,
        fat: num(totals.fat),
        items: meal?.items?.length ?? 0,
      };
      entries.push(entry);
      totalMeals++;
      if (protein !== null) {
        proteinMeals++;
        totalProtein += protein;
      }
      if (!mealStats[type]) {
        mealStats[type] = { type, label: entry.label, count: 0, cal: [], protein: [], carbs: [], fat: [] };
      }
      const stat = mealStats[type];
      stat.count++;
      if (entry.cal !== null) stat.cal.push(entry.cal);
      if (protein !== null) stat.protein.push(protein);
      if (carbs !== null) stat.carbs.push(carbs);
      if (entry.fat !== null) stat.fat.push(entry.fat);
      if (type === "postworkout") {
        if (protein !== null) postProtein.push(protein);
        if (carbs !== null) postCarbs.push(carbs);
      }
      const breakdown = row.mealBreakdown?.[type];
      if (
        breakdown?.sodium !== null &&
        breakdown?.sodium !== undefined &&
        breakdown.items > 0 &&
        breakdown.sodiumMatched / breakdown.items >= 0.5 &&
        breakdown.sodium >= 800
      ) {
        highSodiumMeals.push({
          date,
          type,
          label: entry.label,
          sodium: breakdown.sodium,
          coverage: Math.round((breakdown.sodiumMatched / breakdown.items) * 100),
        });
      }
    }
    const dayProtein = total(entries.map((item) => item.protein));
    const largest = entries
      .filter((item) => item.protein !== null)
      .sort((a, b) => b.protein - a.protein)[0];
    if (dayProtein !== null) {
      const target = goalForDate(goals, date, profile).proteinTargetG;
      if (dayProtein >= target) proteinHitDays++;
      if (largest) {
        largestProteinSum += largest.protein;
        largestProteinDays++;
      }
    }
    days.push({
      date,
      meals: entries,
      protein: dayProtein,
      mealsComplete: Boolean(row.mealsComplete),
      largestProteinMeal: largest
        ? { type: largest.type, label: largest.label, protein: largest.protein }
        : null,
    });
  }
  const mealTypeAverages = Object.values(mealStats)
    .map((stat) => ({
      type: stat.type,
      label: stat.label,
      count: stat.count,
      avgCal: round(mean(stat.cal).value, 0),
      avgProtein: round(mean(stat.protein).value),
      avgCarbs: round(mean(stat.carbs).value),
      avgFat: round(mean(stat.fat).value),
    }))
    .sort(
      (a, b) =>
        ["morning", "noon", "night", "postworkout", "snack", "other"].indexOf(a.type) -
        ["morning", "noon", "night", "postworkout", "snack", "other"].indexOf(b.type)
    );
  const favorite = [...mealTypeAverages]
    .filter((item) => item.avgProtein !== null)
    .sort((a, b) => b.avgProtein - a.avgProtein)[0];
  const postAvgProtein = mean(postProtein).value;
  const postAvgCarbs = mean(postCarbs).value;
  return {
    windowDays: 30,
    recordedDays: days.length,
    avgMealsPerDay: days.length ? round(totalMeals / days.length) : null,
    avgProteinPerMeal: proteinMeals ? round(totalProtein / proteinMeals) : null,
    avgLargestProteinMeal: largestProteinDays ? round(largestProteinSum / largestProteinDays) : null,
    proteinHitDays,
    postworkout: {
      days: Math.max(postProtein.length, postCarbs.length),
      avgProtein: round(postAvgProtein),
      avgCarbs: round(postAvgCarbs),
    },
    highSodiumMeals: highSodiumMeals.reverse().slice(0, 12),
    mealTypeAverages,
    recent: days.slice(-7).reverse(),
    summary: days.length
      ? `近 30 天有 ${days.length} 天餐次明细，平均每餐蛋白 ${
          proteinMeals ? round(totalProtein / proteinMeals) : "—"
        } g${
          favorite ? `，单餐蛋白最高的是${favorite.label}` : ""
        }。`
      : "近 30 天暂无确认餐次明细。",
  };
}

const MEASUREMENTS = [
  { field: "waist_navel_cm", label: "腰围", intervalDays: 14 },
  { field: "shoulder_cm", label: "肩围", intervalDays: 14 },
  { field: "chest_cm", label: "胸围", intervalDays: 14 },
  { field: "arm_flexed_cm", label: "臂围", intervalDays: 14 },
  { field: "thigh_cm", label: "大腿围", intervalDays: 14 },
];

export function buildMeasurementReminders({ rows = [], today }) {
  const list = MEASUREMENTS.map((item) => {
    const latest = rows
      .filter((row) => num(row[item.field]) !== null)
      .sort((a, b) => a.date.localeCompare(b.date))
      .at(-1);
    if (!latest) {
      return {
        ...item,
        lastDate: null,
        lastValue: null,
        daysAgo: null,
        dueDate: today,
        status: "missing",
      };
    }
    const daysAgo = Math.max(0, daysBetween(latest.date, today));
    return {
      ...item,
      lastDate: latest.date,
      lastValue: num(latest[item.field]),
      daysAgo,
      dueDate: addDays(latest.date, item.intervalDays),
      status: daysAgo >= item.intervalDays ? "due" : "ok",
    };
  });
  const dueCount = list.filter((item) => item.status !== "ok").length;
  return {
    items: list,
    dueCount,
    summary: dueCount
      ? `${dueCount} 项围度已到复测时间或尚无记录。`
      : "全部围度都在 14 天测量周期内。",
  };
}

export function buildInsights(data) {
  const { goals, profile, today } = data;
  const currentGoal = goalForDate(goals, today, profile);
  return {
    audit: buildDataAudit(data),
    weekly: buildWeeklyReport(data, addDays(today, -1), 7),
    training: buildTrainingProgress(data),
    sleep: buildSleepInsights(data),
    meals: buildMealInsights(data),
    measurements: buildMeasurementReminders(data),
    goal: {
      current: currentGoal,
      phaseCount: goals?.phases?.length ?? 0,
      deloadNow: isDeloadDate(currentGoal, today),
    },
  };
}

export const INSIGHT_TAG_LABELS = TAG_LABELS;
export const INSIGHT_WEIGHING_LABELS = WEIGHING_LABELS;
