/**
 * 训记身体数据 vs 本地 health_metrics.csv 只读差异核对工具
 * 默认仅只读比对、绝不自动覆盖已有冲突数据、绝不打印 API Key。
 *
 * 用法示例：
 *   node reconcile_xunji_body.mjs --start 2025-01-01 --end 2025-01-31
 *   node reconcile_xunji_body.mjs --from-cache body_full_cache.json
 *   node reconcile_xunji_body.mjs --from-cache body_full_cache.json --write-missing
 *
 * 鉴权：
 *   优先读取环境变量 XUNJI_BODY_KEY，否则读取 profile.json 的
 *   xunji.bodyKeyDoc 指向的本地密钥文档，或显式传入 --key-doc。
 *   脚本源码与输出均不包含任何密钥。
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { loadProfile } from "./profile.mjs";
import { CSV_PATH, loadCsv, upsertMany, isValidDateStr, isBlank } from "./upsert_health.mjs";

const BODY_QUERY_URL = "https://api.xunjiapp.cn/open/body/query_gzip";
const MAPPED_TYPES = {
  weight: { col: "weight_kg", unit: "kg", label: "体重" },
  bodyfat: { col: "bodyfat_pct", unit: "%", label: "体脂率" },
  weist: { col: "waist_navel_cm", unit: "cm", label: "腰围" },
};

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
  if (envKey) {
    return envKey;
  }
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

async function fetchXunjiBody(startDate, endDate, keyDocPath) {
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

export function reconcile(apiData, csvPath, startDate, endDate) {
  const records = apiData.res?.records || [];
  const truncated = Boolean(apiData.res?.truncated);
  const { map: localMap } = loadCsv(csvPath);

  // 按 datestr 聚合本地可映射指标（同日多条取 id 最大者并标记）
  const remoteByDate = new Map();
  const multiPerDay = [];
  const otherMetrics = [];

  for (const r of records) {
    const d = r.datestr;
    if (!d || !isValidDateStr(d)) continue;
    const spec = MAPPED_TYPES[r.type];
    const unitOk = !spec || isBlank(r.unit) || String(r.unit).trim().toLowerCase() === spec.unit;
    if (!spec || !unitOk) {
      otherMetrics.push({
        date: d,
        type: r.type,
        label: r.label || r.type,
        value: r.value,
        unit: r.unit || "",
        reason: spec ? `单位与本地 ${spec.col}（${spec.unit}）不一致` : "未映射到本地列",
      });
      continue;
    }
    if (!remoteByDate.has(d)) remoteByDate.set(d, {});
    const slot = remoteByDate.get(d);
    const existing = slot[r.type];
    const curId = Number(r.id ?? 0);
    if (!existing) {
      slot[r.type] = { id: curId, value: r.value };
    } else {
      multiPerDay.push({ date: d, type: r.type, keptId: Math.max(existing.id, curId), values: [existing.value, r.value] });
      if (curId >= existing.id) slot[r.type] = { id: curId, value: r.value };
    }
  }

  const missingInLocal = [];
  const conflicts = [];
  const matched = [];
  const localOnlyInRange = [];

  const remoteDates = [...remoteByDate.keys()].sort();
  for (const d of remoteDates) {
    const rem = remoteByDate.get(d);
    const loc = localMap.get(d);
    const missingItem = { date: d };
    let hasMissing = false;

    for (const [apiType, spec] of Object.entries(MAPPED_TYPES)) {
      if (!rem[apiType] || isBlank(rem[apiType].value)) continue;
      const csvCol = spec.col;
      const rVal = rem[apiType].value;
      const lVal = loc ? loc[csvCol] : "";
      if (isBlank(lVal)) {
        missingItem[csvCol] = rVal;
        hasMissing = true;
      } else if (!numEqual(lVal, rVal)) {
        conflicts.push({ date: d, field: csvCol, xunji: Number(rVal), local: Number(lVal) });
      } else {
        matched.push({ date: d, field: csvCol, value: Number(rVal) });
      }
    }

    if (hasMissing) missingInLocal.push(missingItem);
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
    missingInLocal,
    conflicts,
    localOnlyInRange,
    multiPerDay,
    otherMetrics,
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
    if (writeMissing) {
      if (report.missingInLocal.length > 0) {
        writeResult = upsertMany(report.missingInLocal, { csvPath, migrate: false });
      } else {
        writeResult = { wrote: false, message: "无缺失字段需要补写" };
      }
    }

    console.log(JSON.stringify({ ...report, writeResult }, null, 2));
  } catch (err) {
    console.error(`核对失败: ${err.message}`);
    process.exit(1);
  }
}
