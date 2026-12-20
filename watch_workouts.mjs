/**
 * 手表训练记录（当前主要用于网球截图）独立明细。
 * 主健康表 47 列不变，训练明细保存在 watch_workouts.json。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CSV_PATH, isValidDateStr } from "./upsert_health.mjs";

export const WATCH_FILE_VERSION = 1;

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const idPattern = /^[a-zA-Z0-9_-]{1,60}$/;
const WORKOUT_TYPES = new Set(["tennis", "running", "walking", "cycling", "strength", "other"]);
const SOURCES = new Set([
  "watch_screenshot",
  "watch",
  "manual",
  "samsung_watch_screenshot",
  "samsung_watch",
]);
const WORKOUT_KEYS = new Set([
  "id",
  "date",
  "type",
  "start",
  "end",
  "duration_sec",
  "display_duration_sec",
  "workout_kcal",
  "total_kcal",
  "avg_hr_bpm",
  "max_hr_bpm",
  "zones",
  "source",
  "notes",
]);
const ZONE_KEYS = new Set(["zone", "label", "min_bpm", "max_bpm", "level"]);

function fileFor(csv) {
  const name =
    path.basename(csv) === "health_metrics.csv"
      ? "watch_workouts.json"
      : path.basename(csv) + ".watch_workouts.json";
  return path.join(path.dirname(csv), name);
}

function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === "";
}

function optionalNumber(value, min, max, integer, label) {
  if (isBlank(value)) return null;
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

function requiredInteger(value, min, max, label) {
  const number = optionalNumber(value, min, max, true, label);
  if (number === null) throw Error(`${label}不能为空`);
  return number;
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

function minutesOf(time) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function clockFromMinutes(totalMinutes) {
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const hour = Math.floor(wrapped / 60);
  const minute = wrapped % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function normalizeZone(input, index) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error(`第 ${index + 1} 个心率区间格式无效`);
  }
  for (const key of Object.keys(input)) {
    if (!ZONE_KEYS.has(key)) throw Error(`第 ${index + 1} 个心率区间包含未知字段 ${key}`);
  }
  const zone = requiredInteger(input.zone, 1, 5, "心率区间编号");
  const label = cleanText(input.label, "心率区间名称", 40, true);
  const min = requiredInteger(input.min_bpm, 30, 250, "心率区间下限");
  const max = requiredInteger(input.max_bpm, 30, 250, "心率区间上限");
  if (min > max) throw Error(`第 ${index + 1} 个心率区间下限不能大于上限`);
  const level = requiredInteger(input.level, 0, 4, "心率区间相对等级");
  return { zone, label, min_bpm: min, max_bpm: max, level };
}

function normalizeZones(input) {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw Error("zones 必须是数组");
  if (input.length > 10) throw Error("心率区间最多 10 项");
  const zones = input.map(normalizeZone);
  if (new Set(zones.map((zone) => zone.zone)).size !== zones.length) {
    throw Error("心率区间编号重复");
  }
  return zones.sort((a, b) => a.zone - b.zone);
}

export function normalizeWatchWorkout(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error("手表训练记录必须是对象");
  }
  for (const key of Object.keys(input)) {
    if (!WORKOUT_KEYS.has(key)) throw Error(`手表训练记录包含未知字段 ${key}`);
  }
  if (!isValidDateStr(input.date)) throw Error("训练日期格式应为 YYYY-MM-DD");
  const type = String(input.type ?? "tennis").trim().toLowerCase();
  if (!WORKOUT_TYPES.has(type)) throw Error("训练类型无效");
  const start = String(input.start ?? "");
  if (!timePattern.test(start)) throw Error("开始时间格式应为 HH:MM");
  const durationSec = requiredInteger(input.duration_sec, 1, 86400, "训练时长（秒）");
  const displayDurationSec = optionalNumber(
    input.display_duration_sec,
    0,
    86400,
    true,
    "顶部显示时长（秒）"
  );

  let end = isBlank(input.end) ? "" : String(input.end).trim();
  if (!end) {
    end = clockFromMinutes(minutesOf(start) + Math.round(durationSec / 60));
  } else {
    if (!timePattern.test(end)) throw Error("结束时间格式应为 HH:MM");
    const expected = Math.round(durationSec / 60);
    const actual = (minutesOf(end) - minutesOf(start) + 1440) % 1440;
    if (Math.abs(actual - expected) > 2) {
      throw Error("结束时间与训练时长相差超过 2 分钟");
    }
  }

  const workoutKcal = optionalNumber(input.workout_kcal, 0, 20000, false, "训练热量");
  const totalKcal = optionalNumber(input.total_kcal, 0, 20000, false, "总热量");
  const avgHr = optionalNumber(input.avg_hr_bpm, 30, 250, false, "平均心率");
  const maxHr = optionalNumber(input.max_hr_bpm, 30, 250, false, "最大心率");
  if (avgHr !== null && maxHr !== null && avgHr > maxHr) {
    throw Error("平均心率不能大于最大心率");
  }
  const zones = normalizeZones(input.zones);
  const source = String(input.source ?? "watch_screenshot");
  if (!SOURCES.has(source)) throw Error("手表训练来源无效");
  const id = isBlank(input.id)
    ? `watch-${input.date}-${type}-${start.replace(":", "")}`
    : String(input.id).trim();
  if (!idPattern.test(id)) throw Error("手表训练编号无效");

  return {
    id,
    date: input.date,
    type,
    start,
    end,
    duration_sec: durationSec,
    display_duration_sec: displayDurationSec,
    workout_kcal: workoutKcal,
    total_kcal: totalKcal,
    avg_hr_bpm: avgHr,
    max_hr_bpm: maxHr,
    zones,
    source,
    notes: cleanText(input.notes, "备注", 500),
  };
}

function compareWorkouts(left, right) {
  return left.start.localeCompare(right.start) || left.id.localeCompare(right.id);
}

function loadStrict(csv) {
  const file = fileFor(csv);
  if (!fs.existsSync(file)) return { version: WATCH_FILE_VERSION, updated: null, days: {} };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw Error("手表训练文件不是合法 JSON");
  }
  if (
    !data ||
    data.version !== WATCH_FILE_VERSION ||
    !data.days ||
    typeof data.days !== "object" ||
    Array.isArray(data.days)
  ) {
    throw Error("手表训练文件结构异常");
  }
  const days = {};
  for (const [date, entry] of Object.entries(data.days)) {
    if (!isValidDateStr(date) || !entry || !Number.isInteger(entry.version) || entry.version < 1) {
      throw Error("手表训练日期或版本异常");
    }
    if (!Array.isArray(entry.workouts)) throw Error("手表训练 workouts 必须是数组");
    const workouts = entry.workouts.map(normalizeWatchWorkout).sort(compareWorkouts);
    if (workouts.some((workout) => workout.date !== date)) {
      throw Error("手表训练日期索引与记录不一致");
    }
    if (new Set(workouts.map((workout) => workout.id)).size !== workouts.length) {
      throw Error("手表训练编号重复");
    }
    days[date] = { version: entry.version, workouts };
  }
  let updated = null;
  if (data.updated !== undefined && data.updated !== null) {
    const parsed = new Date(data.updated);
    if (Number.isNaN(parsed.getTime())) throw Error("手表训练文件 updated 时间无效");
    updated = parsed.toISOString();
  }
  return { version: WATCH_FILE_VERSION, updated, days };
}

export function readWatchWorkouts(csv = CSV_PATH) {
  try {
    return loadStrict(csv);
  } catch {
    return {
      version: WATCH_FILE_VERSION,
      updated: null,
      days: {},
      error: "手表训练文件异常，请检查 watch_workouts.json 与备份。",
    };
  }
}

export function saveWatchWorkout(csv, input, { now = new Date() } = {}) {
  const record = normalizeWatchWorkout(input);
  const file = fileFor(csv);
  const lock = file + ".lock";
  const tmp = file + "." + process.pid + ".tmp";
  let fd;
  try {
    fd = fs.openSync(lock, "wx");
  } catch {
    const error = Error("手表训练文件正被占用，请稍后重试");
    error.code = "EBUSY";
    throw error;
  }

  try {
    const data = loadStrict(csv);
    const current = data.days[record.date];
    const workouts = current ? [...current.workouts] : [];
    const index = workouts.findIndex((item) => item.id === record.id);
    if (index >= 0 && JSON.stringify(workouts[index]) === JSON.stringify(record)) {
      return {
        ok: true,
        changed: false,
        date: record.date,
        id: record.id,
        version: current?.version ?? 0,
        file,
      };
    }
    if (index >= 0) workouts[index] = record;
    else workouts.push(record);
    workouts.sort(compareWorkouts);
    const nextVersion = (current?.version ?? 0) + 1;
    data.days[record.date] = { version: nextVersion, workouts };
    data.updated = now.toISOString();
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { encoding: "utf8", flush: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
    fs.renameSync(tmp, file);
    return {
      ok: true,
      changed: true,
      date: record.date,
      id: record.id,
      version: nextVersion,
      file,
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
  if (!file) throw Error("用法：node watch_workouts.mjs --file <训练 JSON> [--csv <健康主表>]");
  const payload = JSON.parse(fs.readFileSync(path.resolve(file), "utf8").replace(/^\uFEFF/, ""));
  const inputs = Array.isArray(payload) ? payload : [payload];
  if (!inputs.length) throw Error("训练文件没有记录");
  const results = inputs.map((item) => saveWatchWorkout(csv, item));
  console.log(JSON.stringify({ ok: true, saved: results }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  }
}
