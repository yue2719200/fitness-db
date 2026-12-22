/**
 * 训记身体数据 vs 本地围度记录只读核对工具。
 * 主表仅补体重、体脂、腰围、胸围；其他围度与肩宽保存在独立 body_measurements.json。
 * 默认仅比对，绝不覆盖已有记录，绝不打印 API Key。
 *
 * 用法示例：
 *   node reconcile_xunji_body.mjs --start 2025-01-01 --end 2025-01-31
 *   node reconcile_xunji_body.mjs --from-cache body_full_cache.json --write-missing
 *
 * 鉴权：优先环境变量 XUNJI_BODY_KEY，其次 profile.json 的 xunji.bodyKeyDoc。
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { loadProfile } from "./profile.mjs";
import { CSV_PATH, loadCsv, upsertMany, isValidDateStr, isBlank } from "./upsert_health.mjs";

const BODY_QUERY_URL = "https://api.xunjiapp.cn/open/body/query_gzip";
const MEASUREMENTS_VERSION = 1;

export const MAPPED_TYPES = {
  weight: { col: "weight_kg", unit: "kg", label: "体重" },
  bodyfat: { col: "bodyfat_pct", unit: "%", label: "体脂率" },
  weist: { col: "waist_navel_cm", unit: "cm", label: "腰围" },
  chest: { col: "chest_cm", unit: "cm", label: "胸围" },
};

// 训记的 shoulder 是肩宽，不能写入主表的 shoulder_cm（肩围）。
export const SIDE_MEASUREMENTS = {
  neck: { key: "neck_cm", label: "颈围", unit: "cm" },
  bot: { key: "hip_cm", label: "臀围", unit: "cm" },
  arm_left: { key: "arm_left_cm", label: "左臂围", unit: "cm" },
  arm_right: { key: "arm_right_cm", label: "右臂围", unit: "cm" },
  forearm_left: { key: "forearm_left_cm", label: "左小臂围", unit: "cm" },
  forearm_right: { key: "forearm_right_cm", label: "右小臂围", unit: "cm" },
  leg_left: { key: "thigh_left_cm", label: "左腿围", unit: "cm" },
  leg_right: { key: "thigh_right_cm", label: "右腿围", unit: "cm" },
  cav_left: { key: "calf_left_cm", label: "左小腿围", unit: "cm" },
  cav_right: { key: "calf_right_cm", label: "右小腿围", unit: "cm" },
  shoulder: { key: "shoulder_width_cm", label: "肩宽", unit: "cm" },
};

const SIDE_BY_KEY = Object.fromEntries(
  Object.entries(SIDE_MEASUREMENTS).map(([apiType, spec]) => [spec.key, { ...spec, apiType }])
);

function todayLocalStr() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function credentialFromText(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const bearer = text.match(/(?:Authorization:\s*)?Bearer\s+([a-zA-Z0-9_-]{10,})/i);
  if (bearer) return bearer[1];
  return /^[a-zA-Z0-9_-]{10,}$/.test(text) ? text : "";
}

function defaultStartDate() {
  const now = new Date();
  now.setDate(now.getDate() - 29);
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function readBodyKey(keyDocPath = "") {
  const envKey = credentialFromText(process.env.XUNJI_BODY_KEY);
  if (envKey) return envKey;
  if (!keyDocPath) {
    throw new Error("未设置环境变量 XUNJI_BODY_KEY，也未配置 profile.json 的 xunji.bodyKeyDoc");
  }
  const resolved = path.resolve(keyDocPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`未找到密钥文件 ${path.basename(resolved)}，也未设置环境变量 XUNJI_BODY_KEY`);
  }
  const text = fs.readFileSync(resolved, "utf8");
  const m = text.match(/Authorization:\s*Bearer\s+(xjbody_[A-Za-z0-9_]+)/);
  if (!m) throw new Error(`未能从 ${path.basename(resolved)} 解析身体数据 API Key`);
  return m[1];
}

export async function fetchXunjiBody(startDate, endDate, keyDocPath) {
  const key = readBodyKey(keyDocPath);
  const resp = await fetch(BODY_QUERY_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "Accept-Encoding": "gzip",
    },
    body: JSON.stringify({
      start_date: startDate,
      end_date: endDate,
      include_latest: true,
      include_records: true,
      limit: 500,
      offset: 0,
    }),
  });

  const buf = Buffer.from(await resp.arrayBuffer());
  const text = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b
    ? zlib.gunzipSync(buf).toString("utf8")
    : buf.toString("utf8");

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`训记接口返回非 JSON（HTTP ${resp.status}）`);
  }
  if (resp.status !== 200 || data.success !== true || !data.res) {
    const msg = data.message || data.msg || data.error || `HTTP ${resp.status}`;
    const retry = data.retry_after_ms ? `（请等待 ${data.retry_after_ms} ms 后重试）` : "";
    throw new Error(`训记身体数据接口失败: ${msg}${retry}`);
  }
  return data;
}

function numEqual(a, b, eps = 1e-6) {
  return Math.abs(Number(a) - Number(b)) <= eps;
}

export function measurementsFileFor(csv = CSV_PATH) {
  const name = path.basename(csv) === "health_metrics.csv"
    ? "body_measurements.json"
    : path.basename(csv) + ".body_measurements.json";
  return path.join(path.dirname(csv), name);
}

export function readMeasurementFile(csv = CSV_PATH) {
  const file = measurementsFileFor(csv);
  if (!fs.existsSync(file)) return { version: MEASUREMENTS_VERSION, updated: null, days: {} };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("围度同步文件不是合法 JSON，请检查 body_measurements.json 与备份");
  }
  if (!data || data.version !== MEASUREMENTS_VERSION || !data.days || typeof data.days !== "object" || Array.isArray(data.days)) {
    throw new Error("围度同步文件结构异常，请检查 body_measurements.json 与备份");
  }
  const days = {};
  for (const [date, day] of Object.entries(data.days)) {
    if (!isValidDateStr(date) || !day || typeof day !== "object" || Array.isArray(day)) {
      throw new Error(`围度同步文件 ${date} 结构异常`);
    }
    const rawMetrics = day.metrics && typeof day.metrics === "object" && !Array.isArray(day.metrics) ? day.metrics : {};
    const metrics = {};
    for (const [key, metric] of Object.entries(rawMetrics)) {
      const spec = SIDE_BY_KEY[key];
      const value = Number(metric?.value);
      if (!spec || metric?.sourceType !== spec.apiType || !Number.isFinite(value) || value <= 0 || value > 300) {
        throw new Error(`围度同步文件 ${date} 的 ${key} 记录无效`);
      }
      metrics[key] = { value, label: spec.label, sourceType: spec.apiType };
    }
    days[date] = { date, source: "xunji", syncedAt: day.syncedAt || null, metrics };
  }
  return { version: MEASUREMENTS_VERSION, updated: data.updated || null, days };
}

export function readMeasurements(csv = CSV_PATH) {
  try {
    return readMeasurementFile(csv);
  } catch (error) {
    return { version: MEASUREMENTS_VERSION, updated: null, days: {}, error: error.message };
  }
}

export function saveMeasurements(csv, items, { now = new Date() } = {}) {
  if (!Array.isArray(items)) throw new Error("围度同步数据必须是数组");
  if (!items.length) return { wrote: false, added: 0, message: "无缺失围度需要补写" };
  const normalized = items.map((item) => {
    const date = String(item?.date ?? "");
    if (!isValidDateStr(date)) throw new Error(`围度记录日期无效：${date}`);
    const metrics = {};
    for (const [key, value] of Object.entries(item)) {
      if (key === "date") continue;
      const spec = SIDE_BY_KEY[key];
      const num = Number(value);
      if (!spec) throw new Error(`未识别的围度字段：${key}`);
      if (!Number.isFinite(num) || num <= 0 || num > 300) throw new Error(`${date} ${spec.label} 数值无效`);
      metrics[key] = num;
    }
    return { date, metrics };
  });
  const file = measurementsFileFor(csv);
  const lock = file + ".lock";
  const tmp = file + "." + process.pid + ".tmp";
  let fd;
  try {
    fd = fs.openSync(lock, "wx");
  } catch {
    const error = new Error("围度同步文件正被占用，请稍后重试");
    error.code = "EBUSY";
    throw error;
  }
  try {
    const data = readMeasurementFile(csv);
    let added = 0;
    const stamp = now.toISOString();
    for (const item of normalized) {
      for (const [key, value] of Object.entries(item.metrics)) {
        const existing = data.days[item.date]?.metrics?.[key];
        if (existing !== undefined) continue;
        if (!data.days[item.date]) {
          data.days[item.date] = { date: item.date, source: "xunji", syncedAt: stamp, metrics: {} };
        }
        const spec = SIDE_BY_KEY[key];
        data.days[item.date].metrics[key] = { value, label: spec.label, sourceType: spec.apiType };
        data.days[item.date].syncedAt = stamp;
        added += 1;
      }
    }
    if (!added) return { wrote: false, added: 0, message: "本地已有全部围度，未覆盖", file };
    data.updated = stamp;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { encoding: "utf8", flush: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
    fs.renameSync(tmp, file);
    return { wrote: true, added, file };
  } finally {
    fs.closeSync(fd);
    fs.rmSync(lock, { force: true });
    fs.rmSync(tmp, { force: true });
  }
}

export function reconcile(apiData, csvPath, startDate, endDate) {
  const records = apiData.res?.records || [];
  const truncated = Boolean(apiData.res?.truncated);
  const { map: localMap } = loadCsv(csvPath);
  const localMeasurements = readMeasurementFile(csvPath);

  const remoteByDate = new Map();
  const multiPerDay = [];
  const otherMetrics = [];

  for (const r of records) {
    const d = r.datestr;
    if (!d || !isValidDateStr(d)) continue;
    const mainSpec = MAPPED_TYPES[r.type];
    const sideSpec = SIDE_MEASUREMENTS[r.type];
    const spec = mainSpec || sideSpec;
    const unitOk = !spec || isBlank(r.unit) || String(r.unit).trim().toLowerCase() === spec.unit;
    if (!spec || !unitOk) {
      otherMetrics.push({
        date: d,
        type: r.type,
        label: r.label || r.type,
        value: r.value,
        unit: r.unit || "",
        reason: spec ? `单位与本地 ${mainSpec ? mainSpec.col : sideSpec.key}（${spec.unit}）不一致` : "未映射到本地列",
      });
      continue;
    }
    if (!remoteByDate.has(d)) remoteByDate.set(d, {});
    const slot = remoteByDate.get(d);
    const existing = slot[r.type];
    const curId = Number(r.id ?? 0);
    if (!existing) {
      slot[r.type] = { id: curId, value: r.value, side: Boolean(sideSpec) };
    } else {
      multiPerDay.push({ date: d, type: r.type, keptId: Math.max(existing.id, curId), values: [existing.value, r.value] });
      if (curId >= existing.id) slot[r.type] = { id: curId, value: r.value, side: Boolean(sideSpec) };
    }
  }

  const missingInLocal = [];
  const missingMeasurements = [];
  const conflicts = [];
  const matched = [];
  let matchedMeasurementCount = 0;
  const localOnlyInRange = [];

  const remoteDates = [...remoteByDate.keys()].sort();
  for (const d of remoteDates) {
    const rem = remoteByDate.get(d);
    const loc = localMap.get(d);
    const missingItem = { date: d };
    const missingGirths = { date: d };
    let hasMissingMain = false;
    let hasMissingSide = false;

    for (const [apiType, spec] of Object.entries(MAPPED_TYPES)) {
      const item = rem[apiType];
      if (!item || isBlank(item.value)) continue;
      const lVal = loc ? loc[spec.col] : "";
      if (isBlank(lVal)) {
        missingItem[spec.col] = item.value;
        hasMissingMain = true;
      } else if (!numEqual(lVal, item.value)) {
        conflicts.push({ date: d, field: spec.col, xunji: Number(item.value), local: Number(lVal) });
      } else {
        matched.push({ date: d, field: spec.col, value: Number(item.value) });
      }
    }

    for (const [apiType, spec] of Object.entries(SIDE_MEASUREMENTS)) {
      const item = rem[apiType];
      if (!item || isBlank(item.value)) continue;
      const lMetric = localMeasurements.days[d]?.metrics?.[spec.key];
      if (lMetric === undefined) {
        missingGirths[spec.key] = Number(item.value);
        hasMissingSide = true;
      } else if (!numEqual(lMetric.value, item.value)) {
        conflicts.push({ date: d, field: spec.key, xunji: Number(item.value), local: lMetric.value });
      } else {
        matchedMeasurementCount += 1;
      }
    }

    if (hasMissingMain) missingInLocal.push(missingItem);
    if (hasMissingSide) missingMeasurements.push(missingGirths);
  }

  for (const [d, loc] of [...localMap.entries()].sort()) {
    if (startDate && d < startDate) continue;
    if (endDate && d > endDate) continue;
    const hasLocalMapped = Object.values(MAPPED_TYPES).some((spec) => !isBlank(loc[spec.col]));
    if (hasLocalMapped && !remoteByDate.has(d)) {
      const item = { date: d };
      for (const spec of Object.values(MAPPED_TYPES)) item[spec.col] = loc[spec.col] || "";
      localOnlyInRange.push(item);
    }
  }

  return {
    dateRange: apiData.res?.date_range || { start_date: startDate, end_date: endDate },
    truncated,
    remoteRecordCount: records.length,
    remoteDateCount: remoteDates.length,
    matchedFieldCount: matched.length,
    matchedMeasurementCount,
    missingInLocal,
    missingMeasurements,
    conflicts,
    localOnlyInRange,
    multiPerDay,
    otherMetrics,
  };
}

let lastBodyFetchAt = 0;

function shiftDateLocal(dateStr, delta) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

/** 供本地服务一键只读同步近 N 天身体与围度（仅补本地空缺，冲突绝不覆盖）。 */
export async function syncXunjiBody({
  csvPath = CSV_PATH,
  profile = loadProfile(),
  days = 7,
  today = todayLocalStr(),
  writeMissing = true,
  keyDoc = "",
} = {}) {
  const span = Math.max(1, Math.min(31, Number.isInteger(Number(days)) ? Number(days) : 7));
  const endDate = isValidDateStr(today) ? today : todayLocalStr();
  const startDate = shiftDateLocal(endDate, 1 - span);
  const now = Date.now();
  const waitMs = 15000 - (now - lastBodyFetchAt);
  if (lastBodyFetchAt > 0 && waitMs > 0) {
    throw new Error(`身体同步限频中，请 ${Math.ceil(waitMs / 1000)} 秒后重试`);
  }
  const effectiveKeyDoc = keyDoc || profile?.xunji?.bodyKeyDoc || "";
  lastBodyFetchAt = now;
  let apiData;
  try {
    apiData = await fetchXunjiBody(startDate, endDate, effectiveKeyDoc);
  } catch (err) {
    lastBodyFetchAt = 0;
    throw err;
  }
  const effectiveStart = apiData.res?.date_range?.start_date || startDate;
  const effectiveEnd = apiData.res?.date_range?.end_date || endDate;
  const report = reconcile(apiData, csvPath, effectiveStart, effectiveEnd);
  let writeResult = { wrote: false, changeCount: 0, updatedDates: [], createdDates: [] };
  let measurementWriteResult = { wrote: false, added: 0 };
  if (writeMissing) {
    if (report.missingInLocal.length > 0) {
      writeResult = upsertMany(report.missingInLocal, { csvPath, migrate: false, onlyMissing: true });
    }
    if (report.missingMeasurements.length > 0) {
      measurementWriteResult = saveMeasurements(csvPath, report.missingMeasurements);
    }
  }
  return {
    ...report,
    writeResult,
    measurementWriteResult,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const profile = loadProfile();
  const startDate = getArg("--start") || profile.xunji.bodyDefaultStartDate || defaultStartDate();
  const endDate = getArg("--end") || todayLocalStr();
  const csvPath = getArg("--csv") ? path.resolve(getArg("--csv")) : CSV_PATH;
  const fromCache = getArg("--from-cache");
  const cacheOut = getArg("--cache-out");
  const keyDoc = getArg("--key-doc") || profile.xunji.bodyKeyDoc;
  const writeMissing = args.includes("--write-missing");

  try {
    let apiData;
    if (fromCache) {
      apiData = JSON.parse(fs.readFileSync(fromCache, "utf8").replace(/^\uFEFF/, ""));
    } else {
      if (!isValidDateStr(startDate) || !isValidDateStr(endDate)) {
        throw new Error(`--start / --end 必须是合法 YYYY-MM-DD（收到 ${startDate} ~ ${endDate}）`);
      }
      apiData = await fetchXunjiBody(startDate, endDate, keyDoc);
      if (cacheOut) {
        fs.mkdirSync(path.dirname(path.resolve(cacheOut)), { recursive: true });
        fs.writeFileSync(cacheOut, JSON.stringify(apiData, null, 2), "utf8");
      }
    }

    const effectiveStart = apiData.res?.date_range?.start_date || startDate;
    const effectiveEnd = apiData.res?.date_range?.end_date || endDate;
    const report = reconcile(apiData, csvPath, effectiveStart, effectiveEnd);

    let writeResult = null;
    let measurementWriteResult = null;
    if (writeMissing) {
      writeResult = report.missingInLocal.length > 0
        ? upsertMany(report.missingInLocal, { csvPath, migrate: false })
        : { wrote: false, message: "主表无缺失字段需要补写" };
      measurementWriteResult = report.missingMeasurements.length > 0
        ? saveMeasurements(csvPath, report.missingMeasurements)
        : { wrote: false, added: 0, message: "无缺失围度需要补写" };
    }

    console.log(JSON.stringify({ ...report, writeResult, measurementWriteResult }, null, 2));
  } catch (err) {
    console.error(`核对失败: ${err.message}`);
    process.exit(1);
  }
}
