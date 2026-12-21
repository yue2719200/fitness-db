/**
 * 三星 Watch 6 身体成分（手对手 BIA）与每日能量得分（Energy Score）独立侧表。
 * 主健康表 47 列不变，手表侧数据保存在 watch_metrics.json，与 S400 脚对脚口径严格隔离。
 *
 * 用法示例：
 *   node watch_metrics.mjs --file work/watch_metrics_2025-06-15.json
 *   node watch_metrics.mjs --csv <path> --file <json>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CSV_PATH, isValidDateStr } from "./upsert_health.mjs";

export const WATCH_METRICS_VERSION = 1;

const SOURCES = new Set(["samsung_watch_screenshot", "samsung_watch", "manual"]);
const DAY_KEYS = new Set([
  "date",
  "version",
  "source",
  "body",
  "energy_score",
  "energy_grade",
  "notes",
  "clear",
]);
const BODY_SPECS = {
  weight_kg: { min: 20, max: 300, integer: false, label: "手表体重(kg)" },
  bodyfat_pct: { min: 2, max: 75, integer: false, label: "手表体脂率(%)" },
  skeletal_muscle_kg: { min: 5, max: 120, integer: false, label: "手表骨骼肌(kg)" },
  fat_mass_kg: { min: 1, max: 200, integer: false, label: "手表脂肪量(kg)" },
  body_water_kg: { min: 10, max: 150, integer: false, label: "手表体水分(kg)" },
  bmi: { min: 10, max: 80, integer: false, label: "手表 BMI" },
  bmr_kcal: { min: 500, max: 5000, integer: true, label: "手表基础代谢(kcal)" },
};

function fileFor(csv) {
  const name =
    path.basename(csv) === "health_metrics.csv"
      ? "watch_metrics.json"
      : path.basename(csv) + ".watch_metrics.json";
  return path.join(path.dirname(csv), name);
}

function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === "";
}

function optionalNumber(value, min, max, integer, label) {
  if (isBlank(value)) return null;
  if (!["string", "number"].includes(typeof value)) throw Error(`${label}格式无效`);
  const num = Number(value);
  if (!Number.isFinite(num) || (integer && !Number.isInteger(num)) || num < min || num > max) {
    throw Error(`${label}超出范围或格式无效`);
  }
  return integer ? num : Math.round(num * 100) / 100;
}

function cleanText(value, label, maxLength) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw Error(`${label}必须是文本`);
  const text = value.trim();
  if (text.length > maxLength) throw Error(`${label}不能超过 ${maxLength} 字`);
  return text;
}

export function normalizeWatchBody(input) {
  if (input === undefined || input === null) return null;
  if (typeof input !== "object" || Array.isArray(input)) {
    throw Error("手表身体成分 body 必须是对象");
  }
  const body = {};
  let hasAny = false;
  for (const [key, raw] of Object.entries(input)) {
    const spec = BODY_SPECS[key];
    if (!Object.hasOwn(BODY_SPECS, key)) throw Error(`手表身体成分包含未知字段 ${key}`);
    const val = optionalNumber(raw, spec.min, spec.max, spec.integer, spec.label);
    if (val !== null) {
      body[key] = val;
      hasAny = true;
    }
  }
  return hasAny ? body : null;
}

export function normalizeWatchMetricDay(input, existing = null) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error("手表指标记录必须是对象");
  }
  for (const key of Object.keys(input)) {
    if (!DAY_KEYS.has(key)) throw Error(`手表指标记录包含未知字段 ${key}`);
  }
  if (!isValidDateStr(input.date)) throw Error("日期格式应为 YYYY-MM-DD");

  if (input.clear === true) return null;
  if (input.clear !== undefined && input.clear !== false) throw Error("clear 必须为布尔值");

  const source = isBlank(input.source)
    ? existing?.source || "samsung_watch_screenshot"
    : String(input.source).trim();
  if (!SOURCES.has(source)) throw Error("手表指标来源无效");

  let body;
  if (Object.prototype.hasOwnProperty.call(input, "body")) {
    normalizeWatchBody(input.body);
    body = input.body === null ? null : normalizeWatchBody({ ...existing?.body, ...input.body });
  } else {
    body = existing?.body ? normalizeWatchBody(existing.body) : null;
  }

  let energyScore;
  if (Object.prototype.hasOwnProperty.call(input, "energy_score")) {
    energyScore = optionalNumber(input.energy_score, 0, 100, true, "能量得分");
  } else {
    energyScore = existing?.energy_score ?? null;
  }

  let energyGrade;
  if (Object.prototype.hasOwnProperty.call(input, "energy_grade")) {
    energyGrade = cleanText(input.energy_grade, "能量等级", 40);
  } else {
    energyGrade = existing?.energy_grade ?? "";
  }

  let notes;
  if (Object.prototype.hasOwnProperty.call(input, "notes")) {
    notes = cleanText(input.notes, "备注", 300);
  } else {
    notes = existing?.notes ?? "";
  }

  if (!body && energyScore === null && !energyGrade && !notes) {
    return null;
  }

  return {
    date: input.date,
    version: Number.isInteger(existing?.version) ? existing.version + 1 : 1,
    source,
    body,
    energy_score: energyScore,
    energy_grade: energyGrade,
    notes,
  };
}

function loadStrict(csv) {
  const file = fileFor(csv);
  if (!fs.existsSync(file)) {
    return { version: WATCH_METRICS_VERSION, updated: null, days: {} };
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw Error("手表指标文件不是合法 JSON");
  }
  if (
    !data ||
    data.version !== WATCH_METRICS_VERSION ||
    !data.days ||
    typeof data.days !== "object" ||
    Array.isArray(data.days)
  ) {
    throw Error("手表指标文件结构异常");
  }
  const days = {};
  for (const [date, entry] of Object.entries(data.days)) {
    if (!isValidDateStr(date) || !entry || entry.date !== date) {
      throw Error("手表指标文件日期或索引异常");
    }
    const normalized = normalizeWatchMetricDay(
      {
        date: entry.date,
        source: entry.source,
        body: entry.body ?? null,
        energy_score: entry.energy_score ?? null,
        energy_grade: entry.energy_grade ?? "",
        notes: entry.notes ?? "",
      },
      null
    );
    if (!normalized) throw Error(`${date} 手表指标记录为空`);
    normalized.version = Number.isInteger(entry.version) && entry.version >= 1 ? entry.version : 1;
    days[date] = normalized;
  }
  return {
    version: WATCH_METRICS_VERSION,
    updated: typeof data.updated === "string" ? data.updated : null,
    days,
  };
}

export function readWatchMetrics(csv = CSV_PATH) {
  try {
    return loadStrict(csv);
  } catch (error) {
    return {
      version: WATCH_METRICS_VERSION,
      updated: null,
      days: {},
      error: error?.message || "手表指标文件读取失败",
    };
  }
}

export function saveWatchMetricDay(csv = CSV_PATH, input, options) {
  return saveWatchMetricDays(csv, [input], options);
}

export function saveWatchMetricDays(csv, list, { now = new Date() } = {}) {
  if (!Array.isArray(list) || !list.length) throw Error("缺少手表指标记录");
  const file = fileFor(csv);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = file + ".lock";
  let lockFd;
  try {
    lockFd = fs.openSync(lock, "wx");
  } catch {
    const error = Error("手表指标文件正在写入，请稍后重试");
    error.code = "EBUSY";
    throw error;
  }

  const tmp = `${file}.${process.pid}.tmp`;
  try {
    const current = loadStrict(csv);
    const nextDays = { ...current.days };
    let nextDay;
    let changed = false;
    for (const input of list) {
      const existing = nextDays[input?.date] || null;
      if (input?.version !== undefined && input.version !== (existing?.version ?? 0)) {
        const error = Error("手表指标记录已被其他操作更新，请刷新后重试");
        error.code = "ECONFLICT";
        throw error;
      }
      nextDay = normalizeWatchMetricDay(input, existing);
      if (!nextDay && input.clear !== true) throw Error("请填写指标，清空整天需明确确认");
      if (nextDay) {
        if (existing && JSON.stringify({ ...nextDay, version: existing.version }) === JSON.stringify(existing)) {
          nextDay = existing;
          continue;
        }
        nextDays[input.date] = nextDay;
      } else {
        if (!existing) continue;
        delete nextDays[input.date];
      }
      changed = true;
    }
    if (!changed) return { watchMetrics: current, day: nextDay };

    const sortedDays = Object.fromEntries(
      Object.entries(nextDays).sort(([a], [b]) => a.localeCompare(b))
    );
    const payload = {
      version: WATCH_METRICS_VERSION,
      updated: now.toISOString(),
      days: sortedDays,
    };

    const content = JSON.stringify(payload, null, 2) + "\n";
    fs.writeFileSync(tmp, content, { encoding: "utf8", flush: true });
    JSON.parse(fs.readFileSync(tmp, "utf8"));
    if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
    fs.renameSync(tmp, file);
    return { watchMetrics: payload, day: nextDay };
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    fs.closeSync(lockFd);
    if (fs.existsSync(lock)) fs.unlinkSync(lock);
  }
}

function parseArgs(argv) {
  const opts = { csv: CSV_PATH, file: "", json: "" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--csv") opts.csv = argv[++i];
    else if (arg === "--file") opts.file = argv[++i];
    else if (arg === "--json") opts.json = argv[++i];
    else throw Error(`未知参数: ${arg}`);
  }
  return opts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const raw = opts.file
      ? fs.readFileSync(path.resolve(opts.file), "utf8").replace(/^\uFEFF/, "")
      : opts.json;
    if (!raw) {
      throw Error("请通过 --file <JSON文件> 或 --json <JSON字符串> 提供手表指标数据");
    }
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const result = saveWatchMetricDays(opts.csv, list);
    console.log(
      JSON.stringify(
        {
          ok: true,
          count: list.length,
          days: Object.keys(result?.watchMetrics?.days || {}).length,
          latest: result?.day || null,
        },
        null,
        2
      )
    );
  } catch (error) {
    console.error("错误:", error?.message || error);
    process.exit(1);
  }
}
