/** 同一天多段睡眠的独立明细。主健康表 47 列不变，当日 14 个睡眠字段保存汇总。 */
import fs from "node:fs";
import path from "node:path";
import { isValidDateStr, upsertMany } from "./upsert_health.mjs";

const FILE_VERSION = 1;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const idPattern = /^[a-zA-Z0-9_-]{1,40}$/;

export const SLEEP_FIELDS = [
  "sleep_score",
  "sleep_start",
  "sleep_end",
  "sleep_total_min",
  "sleep_actual_min",
  "sleep_latency_min",
  "sleep_awake_min",
  "sleep_rem_min",
  "sleep_light_min",
  "sleep_deep_min",
  "sleep_spo2_avg_pct",
  "sleep_skin_temp_diff_c",
  "sleep_hr_avg_bpm",
  "sleep_resp_avg",
];

const SESSION_KEYS = new Set([
  "id",
  "kind",
  "start",
  "end",
  "score",
  "total_min",
  "actual_min",
  "latency_min",
  "awake_min",
  "rem_min",
  "light_min",
  "deep_min",
  "spo2_avg_pct",
  "skin_temp_diff_c",
  "hr_avg_bpm",
  "resp_avg",
  "source",
]);
const KINDS = new Set(["night", "nap", "other"]);
const SOURCES = new Set(["manual", "screenshot", "watch"]);

function fileFor(csv) {
  const name =
    path.basename(csv) === "health_metrics.csv"
      ? "sleep_sessions.json"
      : path.basename(csv) + ".sleep_sessions.json";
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

function normalizeSession(input, index, allowMissingId) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error(`第 ${index + 1} 段睡眠格式无效`);
  }
  for (const key of Object.keys(input)) {
    if (!SESSION_KEYS.has(key)) throw Error(`第 ${index + 1} 段睡眠包含未知字段 ${key}`);
  }
  const id = isBlank(input.id) ? null : String(input.id).trim();
  if (id === null ? !allowMissingId : !idPattern.test(id)) {
    throw Error(`第 ${index + 1} 段睡眠编号无效`);
  }
  const kind = String(input.kind ?? "");
  if (!KINDS.has(kind)) throw Error(`第 ${index + 1} 段睡眠类型无效`);
  const start = String(input.start ?? "");
  const end = String(input.end ?? "");
  if (!timePattern.test(start) || !timePattern.test(end)) {
    throw Error(`第 ${index + 1} 段睡眠的起止时间无效`);
  }
  const total = requiredInteger(input.total_min, 1, 1440, "总窗口");
  const actual = requiredInteger(input.actual_min, 0, 1440, "实睡");
  if (actual > total) throw Error(`第 ${index + 1} 段睡眠的实睡不能大于总窗口`);
  const latency = optionalNumber(input.latency_min, 0, 600, true, "入睡潜伏");
  const awake = optionalNumber(input.awake_min, 0, 1440, true, "清醒");
  if (awake !== null && Math.abs(actual + awake - total) > 3) {
    throw Error(`第 ${index + 1} 段睡眠的实睡加清醒与总窗口差超过 3 分钟`);
  }
  const rem = optionalNumber(input.rem_min, 0, 1440, true, "REM");
  const light = optionalNumber(input.light_min, 0, 1440, true, "浅睡");
  const deep = optionalNumber(input.deep_min, 0, 1440, true, "深睡");
  const stageValues = [rem, light, deep];
  if (stageValues.some((value) => value === null) && stageValues.some((value) => value !== null)) {
    throw Error(`第 ${index + 1} 段睡眠的 REM、浅睡和深睡需同时填写`);
  }
  if (rem !== null && Math.abs(rem + light + deep - actual) > 3) {
    throw Error(`第 ${index + 1} 段睡眠分期之和与实睡差超过 3 分钟`);
  }
  const source = String(input.source ?? "manual");
  if (!SOURCES.has(source)) throw Error(`第 ${index + 1} 段睡眠来源无效`);

  return {
    id,
    kind,
    start,
    end,
    score: optionalNumber(input.score, 0, 100, true, "评分"),
    total_min: total,
    actual_min: actual,
    latency_min: latency,
    awake_min: awake,
    rem_min: rem,
    light_min: light,
    deep_min: deep,
    spo2_avg_pct: optionalNumber(input.spo2_avg_pct, 50, 100, false, "血氧"),
    skin_temp_diff_c: optionalNumber(input.skin_temp_diff_c, -5, 5, false, "皮温差"),
    hr_avg_bpm: optionalNumber(input.hr_avg_bpm, 25, 220, false, "平均心率"),
    resp_avg: optionalNumber(input.resp_avg, 4, 60, false, "平均呼吸"),
    source,
  };
}

function minutesOf(time) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function compareSessions(left, right) {
  const order = { night: 0, nap: 1, other: 2 };
  if (order[left.kind] !== order[right.kind]) return order[left.kind] - order[right.kind];
  const leftMinutes = minutesOf(left.start);
  const rightMinutes = minutesOf(right.start);
  const leftOrder =
    left.kind === "night" && leftMinutes < 720 ? leftMinutes + 1440 : leftMinutes;
  const rightOrder =
    right.kind === "night" && rightMinutes < 720 ? rightMinutes + 1440 : rightMinutes;
  return leftOrder - rightOrder || left.id.localeCompare(right.id);
}

function normalizeSessions(input, allowMissingId) {
  if (!Array.isArray(input)) throw Error("睡眠段必须是数组");
  const sessions = input.map((session, index) => normalizeSession(session, index, allowMissingId));
  const seen = new Set();
  for (const session of sessions) {
    if (session.id === null) continue;
    if (seen.has(session.id)) throw Error("睡眠段编号重复");
    seen.add(session.id);
  }
  return sessions.sort(compareSessions);
}

function loadStrict(csv) {
  const file = fileFor(csv);
  if (!fs.existsSync(file)) return { version: FILE_VERSION, days: {} };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw Error("多段睡眠文件不是合法 JSON");
  }
  if (!data || data.version !== FILE_VERSION || !data.days || typeof data.days !== "object" || Array.isArray(data.days)) {
    throw Error("多段睡眠文件结构异常");
  }
  const days = {};
  for (const [date, entry] of Object.entries(data.days)) {
    if (!isValidDateStr(date) || !entry || !Number.isInteger(entry.version) || entry.version < 1) {
      throw Error("多段睡眠日期或版本异常");
    }
    days[date] = {
      version: entry.version,
      sessions: normalizeSessions(entry.sessions, false),
    };
  }
  return { version: FILE_VERSION, days };
}

export function readSleepSessions(csv) {
  try {
    return loadStrict(csv);
  } catch {
    return {
      version: FILE_VERSION,
      days: {},
      error: "多段睡眠文件异常，请检查 sleep_sessions.json 与备份。",
    };
  }
}

function sumIfComplete(sessions, field) {
  if (!sessions.length || sessions.some((session) => session[field] === null)) return null;
  return sessions.reduce((total, session) => total + session[field], 0);
}

function weightedAverage(sessions, field, digits = 1) {
  const valid = sessions.filter((session) => session[field] !== null && session.actual_min > 0);
  if (!valid.length) return null;
  const weight = valid.reduce((total, session) => total + session.actual_min, 0);
  const value =
    valid.reduce((total, session) => total + session[field] * session.actual_min, 0) / weight;
  return Number(value.toFixed(digits));
}

export function sleepSummary(date, sessions) {
  if (!isValidDateStr(date)) throw Error("日期无效");
  const checked = sessions.length ? normalizeSessions(sessions, false) : [];
  if (!checked.length) return { date, clear_fields: [...SLEEP_FIELDS] };
  const primary = checked.find((session) => session.kind === "night") ?? checked[0];
  const values = {
    sleep_score: primary.score,
    sleep_start: primary.start,
    sleep_end: primary.end,
    sleep_total_min: checked.reduce((total, session) => total + session.total_min, 0),
    sleep_actual_min: checked.reduce((total, session) => total + session.actual_min, 0),
    sleep_latency_min: primary.latency_min,
    sleep_awake_min: sumIfComplete(checked, "awake_min"),
    sleep_rem_min: sumIfComplete(checked, "rem_min"),
    sleep_light_min: sumIfComplete(checked, "light_min"),
    sleep_deep_min: sumIfComplete(checked, "deep_min"),
    sleep_spo2_avg_pct: weightedAverage(checked, "spo2_avg_pct"),
    sleep_skin_temp_diff_c: weightedAverage(checked, "skin_temp_diff_c"),
    sleep_hr_avg_bpm: weightedAverage(checked, "hr_avg_bpm"),
    sleep_resp_avg: weightedAverage(checked, "resp_avg"),
  };
  const record = { date, clear_fields: [] };
  for (const field of SLEEP_FIELDS) {
    if (values[field] === null) record.clear_fields.push(field);
    else record[field] = values[field];
  }
  if (!record.clear_fields.length) delete record.clear_fields;
  return record;
}

function backup(csv) {
  const file = fileFor(csv);
  if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
}

function restore(csv, previous) {
  const file = fileFor(csv);
  if (previous === null) fs.rmSync(file, { force: true });
  else fs.writeFileSync(file, previous);
}

export function saveSleepDay(csv, input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error("睡眠保存请求格式无效");
  }
  const { date, version, sessions } = input;
  if (!isValidDateStr(date)) throw Error("睡眠日期无效");
  if (!Number.isInteger(version) || version < 0) throw Error("睡眠记录版本无效");
  const normalized = normalizeSessions(sessions, true).map((session, index) => ({
    ...session,
    id: session.id ?? `sleep-${Date.now().toString(36)}-${index + 1}`,
  }));
  if (new Set(normalized.map((session) => session.id)).size !== normalized.length) {
    throw Error("睡眠段编号重复");
  }

  const file = fileFor(csv);
  const lock = file + ".lock";
  let fd;
  try {
    fd = fs.openSync(lock, "wx");
  } catch {
    const error = Error("多段睡眠文件正被占用，请稍后重试");
    error.code = "EBUSY";
    throw error;
  }

  const previous = fs.existsSync(file) ? fs.readFileSync(file) : null;
  try {
    const data = loadStrict(csv);
    const current = data.days[date];
    const currentVersion = current?.version ?? 0;
    if (version !== currentVersion) {
      const error = Error("睡眠记录已有更新，请刷新后重试");
      error.code = "ECONFLICT";
      throw error;
    }
    if (JSON.stringify(current?.sessions ?? []) === JSON.stringify(normalized)) {
      return { changed: false, date, version: currentVersion, sleepSessions: data };
    }

    const nextVersion = currentVersion + 1;
    data.days[date] = { version: nextVersion, sessions: normalized };
    const tmp = file + "." + process.pid + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { encoding: "utf8", flush: true });
    backup(csv);
    fs.renameSync(tmp, file);

    let main;
    try {
      main = upsertMany([sleepSummary(date, normalized)], {
        csvPath: csv,
        sleepToleranceMin: Math.max(3, normalized.length * 3),
      });
    } catch (err) {
      restore(csv, previous);
      throw err;
    }
    return {
      changed: true,
      date,
      version: nextVersion,
      sleepSessions: data,
      main,
    };
  } finally {
    fs.closeSync(fd);
    fs.rmSync(lock, { force: true });
  }
}
