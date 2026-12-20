/**
 * 分阶段目标：减脂、维持、增肌、减载等目标按日期生效。
 * 独立保存在 goals.json，不修改 47 列健康主表。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CSV_PATH, isValidDateStr } from "./upsert_health.mjs";

export const GOALS_VERSION = 1;
export const PHASE_TYPES = [
  { key: "cut", label: "减脂" },
  { key: "maintain", label: "维持" },
  { key: "gain", label: "增肌" },
  { key: "recomp", label: "重组" },
  { key: "deload", label: "减载" },
  { key: "custom", label: "自定义" },
];
const TYPE_KEYS = new Set(PHASE_TYPES.map((item) => item.key));
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,60}$/;

export function fileFor(csv = CSV_PATH) {
  const name =
    path.basename(csv) === "health_metrics.csv"
      ? "goals.json"
      : path.basename(csv) + ".goals.json";
  return path.join(path.dirname(csv), name);
}

function optionalNumber(value, label, min, max, integer = false) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const number = Number(value);
  if (
    !Number.isFinite(number) ||
    (integer && !Number.isInteger(number)) ||
    number < min ||
    number > max
  ) {
    throw Error(`${label}超出范围或格式无效`);
  }
  return number;
}

function optionalRange(value, label, min, max) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length !== 2) {
    throw Error(`${label}必须是两个数字组成的区间`);
  }
  const low = optionalNumber(value[0], `${label}下限`, min, max);
  const high = optionalNumber(value[1], `${label}上限`, min, max);
  if (low === null || high === null || low > high) {
    throw Error(`${label}下限不能大于上限`);
  }
  return [low, high];
}

function cleanText(value, label, maxLength, required = false) {
  if (value === undefined || value === null) {
    if (required) throw Error(`${label}不能为空`);
    return "";
  }
  if (typeof value !== "string") throw Error(`${label}必须是文本`);
  const text = value.trim();
  if (required && !text) throw Error(`${label}不能为空`);
  if (text.length > maxLength) throw Error(`${label}不能超过 ${maxLength} 字`);
  return text;
}

function normalizePhase(input, index) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error(`第 ${index + 1} 个目标阶段必须是对象`);
  }
  const allowed = new Set([
    "id",
    "name",
    "type",
    "start",
    "end",
    "targetWeightKg",
    "targetWeightRangeKg",
    "targetBodyfatPct",
    "targetWaistCm",
    "proteinTargetG",
    "trainingDayCalories",
    "restDayCalories",
    "trainingDaysPerWeek",
    "tennisDaysPerWeek",
    "deloadStartDates",
    "notes",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw Error(`目标阶段包含未知字段：${key}`);
  }
  const name = cleanText(input.name, "阶段名称", 40, true);
  const type = String(input.type ?? "custom");
  if (!TYPE_KEYS.has(type)) throw Error(`阶段类型无效：${type}`);
  if (!isValidDateStr(input.start)) throw Error("阶段开始日期格式应为 YYYY-MM-DD");
  let end = "";
  if (input.end !== undefined && input.end !== null && String(input.end).trim() !== "") {
    if (!isValidDateStr(input.end)) throw Error("阶段结束日期格式应为 YYYY-MM-DD");
    if (input.end < input.start) throw Error("阶段结束日期不能早于开始日期");
    end = input.end;
  }
  const deloadStartDates = [];
  if (input.deloadStartDates !== undefined && input.deloadStartDates !== null) {
    if (!Array.isArray(input.deloadStartDates)) throw Error("减载周开始日期必须是数组");
    if (input.deloadStartDates.length > 24) throw Error("减载周最多记录 24 个");
    for (const date of input.deloadStartDates) {
      if (!isValidDateStr(date)) throw Error("减载周开始日期格式应为 YYYY-MM-DD");
      deloadStartDates.push(date);
    }
  }
  const id =
    input.id === undefined || input.id === null || String(input.id).trim() === ""
      ? `phase-${input.start}-${String(index + 1).padStart(2, "0")}`
      : String(input.id);
  if (!ID_PATTERN.test(id)) throw Error("阶段编号格式无效");
  return {
    id,
    name,
    type,
    start: input.start,
    end,
    targetWeightKg: optionalNumber(input.targetWeightKg, "目标体重", 30, 250),
    targetWeightRangeKg: optionalRange(input.targetWeightRangeKg, "目标体重区间", 30, 250),
    targetBodyfatPct: optionalNumber(input.targetBodyfatPct, "目标体脂率", 3, 60),
    targetWaistCm: optionalNumber(input.targetWaistCm, "目标腰围", 40, 200),
    proteinTargetG: optionalNumber(input.proteinTargetG, "蛋白质目标", 0, 500),
    trainingDayCalories: optionalRange(input.trainingDayCalories, "训练日热量", 0, 20000),
    restDayCalories: optionalRange(input.restDayCalories, "休息日热量", 0, 20000),
    trainingDaysPerWeek: optionalNumber(input.trainingDaysPerWeek, "每周力量训练次数", 0, 14, true),
    tennisDaysPerWeek: optionalNumber(input.tennisDaysPerWeek, "每周网球次数", 0, 14, true),
    deloadStartDates: [...new Set(deloadStartDates)].sort(),
    notes: cleanText(input.notes, "阶段备注", 300),
  };
}

export function normalizeGoals(input = {}, now = new Date()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error("目标文件必须是对象");
  }
  if (input.version !== undefined && input.version !== GOALS_VERSION) {
    throw Error(`目标文件版本不受支持：${input.version}`);
  }
  const rawPhases = input.phases ?? [];
  if (!Array.isArray(rawPhases)) throw Error("phases 必须是数组");
  if (rawPhases.length > 40) throw Error("目标阶段最多 40 个");
  const phases = rawPhases
    .map(normalizePhase)
    .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  if (new Set(phases.map((phase) => phase.id)).size !== phases.length) {
    throw Error("目标阶段编号不能重复");
  }
  for (let index = 1; index < phases.length; index++) {
    const previous = phases[index - 1];
    const current = phases[index];
    if (!previous.end || current.start <= previous.end) {
      throw Error(`目标阶段日期重叠：${previous.name} 与 ${current.name}`);
    }
  }
  const revision = input.revision === undefined ? 0 : input.revision;
  if (!Number.isInteger(revision) || revision < 0) throw Error("目标文件 revision 无效");
  let updated = null;
  if (input.updated !== undefined && input.updated !== null) {
    const parsed = new Date(input.updated);
    if (Number.isNaN(parsed.getTime())) throw Error("目标文件 updated 时间无效");
    updated = parsed.toISOString();
  }
  return { version: GOALS_VERSION, revision, updated, phases };
}

function loadStrict(csv) {
  const file = fileFor(csv);
  if (!fs.existsSync(file)) {
    return { version: GOALS_VERSION, revision: 0, updated: null, phases: [] };
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw Error("目标文件不是合法 JSON");
  }
  return normalizeGoals(data);
}

export function readGoals(csv = CSV_PATH) {
  try {
    return loadStrict(csv);
  } catch (error) {
    return {
      version: GOALS_VERSION,
      revision: 0,
      updated: null,
      phases: [],
      error: error?.message || "目标文件异常",
    };
  }
}

export function saveGoals(csv, input, { now = new Date() } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error("目标更新必须是对象");
  }
  const file = fileFor(csv);
  const lock = file + ".lock";
  const tmp = file + "." + process.pid + ".tmp";
  let fd;
  try {
    fd = fs.openSync(lock, "wx");
  } catch {
    const error = Error("目标文件正被占用，请稍后重试");
    error.code = "EBUSY";
    throw error;
  }
  try {
    const data = loadStrict(csv);
    if (input.revision !== undefined && input.revision !== data.revision) {
      const error = Error("目标阶段已被其他窗口更新，请刷新后重试");
      error.code = "ECONFLICT";
      throw error;
    }
    const normalized = normalizeGoals(
      {
        version: GOALS_VERSION,
        revision: data.revision + 1,
        updated: now.toISOString(),
        phases: input.phases,
      },
      now
    );
    fs.writeFileSync(tmp, JSON.stringify(normalized, null, 2) + "\n", {
      encoding: "utf8",
      flush: true,
    });
    if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
    fs.renameSync(tmp, file);
    return normalized;
  } finally {
    fs.closeSync(fd);
    fs.rmSync(lock, { force: true });
    fs.rmSync(tmp, { force: true });
  }
}

export function phaseForDate(goals, date) {
  if (!isValidDateStr(date) || !Array.isArray(goals?.phases)) return null;
  return (
    goals.phases.find(
      (phase) => phase.start <= date && (!phase.end || date <= phase.end)
    ) || null
  );
}

export function goalForDate(goals, date, profile) {
  const phase = phaseForDate(goals, date);
  return {
    id: phase?.id ?? null,
    name: phase?.name ?? "档案默认",
    type: phase?.type ?? "maintain",
    start: phase?.start ?? null,
    end: phase?.end ?? null,
    targetWeightKg: phase?.targetWeightKg ?? null,
    targetWeightRangeKg:
      phase?.targetWeightRangeKg ?? profile?.body?.assessmentRangeKg ?? [60, 80],
    targetBodyfatPct: phase?.targetBodyfatPct ?? null,
    targetWaistCm: phase?.targetWaistCm ?? null,
    proteinTargetG:
      phase?.proteinTargetG ?? profile?.nutrition?.proteinTargetG ?? 120,
    trainingDayCalories:
      phase?.trainingDayCalories ?? profile?.nutrition?.trainingDayCalories ?? [2200, 2400],
    restDayCalories:
      phase?.restDayCalories ?? profile?.nutrition?.restDayCalories ?? [1900, 2100],
    trainingDaysPerWeek: phase?.trainingDaysPerWeek ?? null,
    tennisDaysPerWeek: phase?.tennisDaysPerWeek ?? null,
    deloadStartDates: phase?.deloadStartDates ?? [],
    isDefault: !phase,
  };
}

export function isDeloadDate(goal, date) {
  if (!goal?.deloadStartDates?.length) return false;
  return goal.deloadStartDates.some((start) => {
    const end = new Date(Date.parse(start + "T00:00:00Z") + 6 * 86400000)
      .toISOString()
      .slice(0, 10);
    return date >= start && date <= end;
  });
}

function runCli(argv) {
  let file = "";
  let csv = CSV_PATH;
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === "--file") file = argv[++index] || "";
    else if (argv[index] === "--csv") csv = argv[++index] || "";
    else throw Error(`未知参数：${argv[index]}`);
  }
  if (!file) throw Error("用法：node goals.mjs --file <目标 JSON> [--csv <健康主表>]");
  const payload = JSON.parse(fs.readFileSync(path.resolve(file), "utf8").replace(/^\uFEFF/, ""));
  const result = saveGoals(csv, payload);
  console.log(JSON.stringify({ ok: true, revision: result.revision, phases: result.phases.length }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  }
}
