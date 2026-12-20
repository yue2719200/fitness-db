/**
 * 每日情境标签：称重条件、减载、生病、旅行、外食等。
 * 独立保存在 day_context.json，供趋势、数据体检和评分参考，不修改 47 列主表。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CSV_PATH, isValidDateStr } from "./upsert_health.mjs";

export const DAY_CONTEXT_VERSION = 1;
export const WEIGHING_OPTIONS = [
  { key: "", label: "未标记" },
  { key: "standard", label: "标准晨起" },
  { key: "clothed", label: "穿衣服" },
  { key: "post_meal", label: "餐后/饮水后" },
  { key: "different_scale", label: "不同秤" },
  { key: "travel", label: "旅行环境" },
  { key: "unknown", label: "条件不明" },
];
export const CONTEXT_TAGS = [
  { key: "deload", label: "减载" },
  { key: "illness", label: "生病" },
  { key: "travel", label: "旅行" },
  { key: "eating_out", label: "外食" },
  { key: "high_sodium", label: "高钠" },
  { key: "poor_sleep", label: "睡眠差" },
  { key: "tennis_match", label: "网球比赛" },
  { key: "rest_day", label: "计划休息" },
  { key: "missed_log", label: "漏记" },
  { key: "stress", label: "高压力" },
  { key: "supplement", label: "补剂" },
  { key: "other", label: "其他" },
];
const WEIGHING_KEYS = new Set(WEIGHING_OPTIONS.map((item) => item.key));
const TAG_KEYS = new Set(CONTEXT_TAGS.map((item) => item.key));

export function fileFor(csv = CSV_PATH) {
  const name =
    path.basename(csv) === "health_metrics.csv"
      ? "day_context.json"
      : path.basename(csv) + ".day_context.json";
  return path.join(path.dirname(csv), name);
}

function cleanText(value, label, maxLength) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw Error(`${label}必须是文本`);
  const text = value.trim();
  if (text.length > maxLength) throw Error(`${label}不能超过 ${maxLength} 字`);
  return text;
}

function normalizeDay(entry, date) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw Error(`${date} 情境记录必须是对象`);
  }
  const allowed = new Set(["version", "weighing", "tags", "excludeWeight", "note"]);
  for (const key of Object.keys(entry)) {
    if (!allowed.has(key)) throw Error(`情境记录包含未知字段：${key}`);
  }
  const version = entry.version;
  if (!Number.isInteger(version) || version < 1) throw Error(`${date} 情境版本无效`);
  const weighing = String(entry.weighing ?? "");
  if (!WEIGHING_KEYS.has(weighing)) throw Error(`${date} 称重条件无效`);
  const tags = [];
  if (entry.tags !== undefined && entry.tags !== null) {
    if (!Array.isArray(entry.tags)) throw Error(`${date} 标签必须是数组`);
    for (const tag of entry.tags) {
      if (!TAG_KEYS.has(tag)) throw Error(`${date} 包含未知标签：${tag}`);
      if (!tags.includes(tag)) tags.push(tag);
    }
  }
  return {
    version,
    weighing,
    tags,
    excludeWeight: Boolean(entry.excludeWeight),
    note: cleanText(entry.note, "情境备注", 200),
  };
}

function loadStrict(csv) {
  const file = fileFor(csv);
  if (!fs.existsSync(file)) {
    return { version: DAY_CONTEXT_VERSION, updated: null, days: {} };
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw Error("情境标签文件不是合法 JSON");
  }
  if (
    !data ||
    data.version !== DAY_CONTEXT_VERSION ||
    !data.days ||
    typeof data.days !== "object" ||
    Array.isArray(data.days)
  ) {
    throw Error("情境标签文件结构异常");
  }
  const days = {};
  for (const [date, entry] of Object.entries(data.days)) {
    if (!isValidDateStr(date)) throw Error("情境标签日期异常");
    days[date] = normalizeDay(entry, date);
  }
  let updated = null;
  if (data.updated !== undefined && data.updated !== null) {
    const parsed = new Date(data.updated);
    if (Number.isNaN(parsed.getTime())) throw Error("情境标签 updated 时间无效");
    updated = parsed.toISOString();
  }
  return { version: DAY_CONTEXT_VERSION, updated, days };
}

export function readDayContext(csv = CSV_PATH) {
  try {
    return loadStrict(csv);
  } catch (error) {
    return {
      version: DAY_CONTEXT_VERSION,
      updated: null,
      days: {},
      error: error?.message || "情境标签文件异常",
    };
  }
}

export function saveDayContext(csv, input, { now = new Date() } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error("情境更新必须是对象");
  }
  if (!isValidDateStr(input.date)) throw Error("日期格式应为 YYYY-MM-DD");
  const file = fileFor(csv);
  const lock = file + ".lock";
  const tmp = file + "." + process.pid + ".tmp";
  let fd;
  try {
    fd = fs.openSync(lock, "wx");
  } catch {
    const error = Error("情境标签文件正被占用，请稍后重试");
    error.code = "EBUSY";
    throw error;
  }
  try {
    const data = loadStrict(csv);
    const current = data.days[input.date];
    const currentVersion = current?.version ?? 0;
    if (input.version !== undefined && input.version !== currentVersion) {
      const error = Error("当天情境标签已被其他窗口更新，请刷新后重试");
      error.code = "ECONFLICT";
      throw error;
    }
    const candidate = {
      version: currentVersion + 1,
      weighing: String(input.weighing ?? ""),
      tags: Array.isArray(input.tags) ? input.tags : [],
      excludeWeight: Boolean(input.excludeWeight),
      note: input.note ?? "",
    };
    const empty =
      !candidate.weighing &&
      !candidate.tags.length &&
      !candidate.excludeWeight &&
      !String(candidate.note).trim();
    if (empty && current) {
      delete data.days[input.date];
    } else if (!empty) {
      data.days[input.date] = normalizeDay(candidate, input.date);
    }
    data.updated = now.toISOString();
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", {
      encoding: "utf8",
      flush: true,
    });
    if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
    fs.renameSync(tmp, file);
    return {
      ok: true,
      date: input.date,
      version: data.days[input.date]?.version ?? 0,
      dayContext: data,
    };
  } finally {
    fs.closeSync(fd);
    fs.rmSync(lock, { force: true });
    fs.rmSync(tmp, { force: true });
  }
}

function runCli(argv) {
  let file = "";
  let csv = CSV_PATH;
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === "--file") file = argv[++index] || "";
    else if (argv[index] === "--csv") csv = argv[++index] || "";
    else throw Error(`未知参数：${argv[index]}`);
  }
  if (!file) throw Error("用法：node day_context.mjs --file <情境 JSON> [--csv <健康主表>]");
  const payload = JSON.parse(fs.readFileSync(path.resolve(file), "utf8").replace(/^\uFEFF/, ""));
  const inputs = Array.isArray(payload) ? payload : [payload];
  if (!inputs.length) throw Error("情境文件没有记录");
  const results = inputs.map((item) => saveDayContext(csv, item));
  console.log(JSON.stringify({ ok: true, saved: results.map(({ date, version }) => ({ date, version })) }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  }
}
