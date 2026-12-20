/**
 * health_metrics.csv 真原子写入/更新（Upsert）与校验工具
 * Schema 版本：1.1（共 47 列，UTF-8 无 BOM，1 天 1 行，主键 date 升序）
 *
 * 推荐用法（Windows PowerShell 优先用 --file 避免引号转义）：
 *   node upsert_health.mjs --file tmp_upsert.json
 *   node upsert_health.mjs --file tmp_upsert.json --dry-run
 *   node upsert_health.mjs --file tmp_upsert.json --append-notes
 *   node upsert_health.mjs --json '{"date":"2025-06-10","weight_kg":72.4,"prev_day_steps":8120}'
 *   node upsert_health.mjs --migrate
 *   node upsert_health.mjs --file data.json --csv "D:\copy\health_metrics.csv"
 *
 * 核心保障：
 *   - 真原子写入：同目录临时文件 + fsync + 回读解析校验 + 滚动备份(最近5份) + 原子替换；
 *   - 批量事务性：数组输入先全部在内存校验并合并，任一条失败整批零改动；
 *   - 严格校验：真实自然日期、HH:MM、数值类型/合理区间、prev_day_steps、睡眠跨字段逻辑(±3m容差)；
 *   - 数据保护：空值不覆盖已有字段（仅显式 clear_fields 可清空）；保留 CSV 未知历史列；检测重复日期与错列；
 *   - 并发保护：基于 .lock 独占文件的轻量进程锁（含过期死锁恢复与 finally 释放）。
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA_VERSION = "1.1";
export const CSV_PATH = path.join(__dirname, "health_metrics.csv");
export const DEFAULT_MAX_BACKUPS = 5;
const LOCK_STALE_MS = 30_000;
const SLEEP_SUM_TOLERANCE_MIN = 3;

export const COLUMNS = [
  // 基础与活动（9 列）
  "date",
  "steps",
  "active_min",
  "active_km",
  "watch_active_kcal",
  "watch_total_kcal",
  "resting_hr_bpm",
  "energy_subjective",
  "hunger_subjective",
  // 手表睡眠（14 列）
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
  // 体脂秤身体成分（18 列，沿用兼容字段前缀 s400_）
  "weight_kg",
  "bodyfat_pct",
  "s400_bmi",
  "s400_score",
  "s400_fat_kg",
  "s400_lbm_kg",
  "s400_muscle_kg",
  "s400_muscle_pct",
  "s400_skeletal_muscle_kg",
  "s400_water_kg",
  "s400_water_pct",
  "s400_protein_kg",
  "s400_protein_pct",
  "s400_bone_kg",
  "s400_visceral_fat",
  "s400_bmr_kcal",
  "s400_whr",
  "s400_body_type",
  // 身体围度与备注（6 列）
  "waist_navel_cm",
  "shoulder_cm",
  "chest_cm",
  "arm_flexed_cm",
  "thigh_cm",
  "notes",
];

const COLUMN_SET = new Set(COLUMNS);

/** 字段校验规范（导出供本地 GUI 与文档保持单一事实来源） */
export const FIELD_SPECS = {
  date: { type: "date", label: "日期", unit: "" },
  steps: { type: "int", min: 0, max: 200000, label: "当日总步数", unit: "步" },
  active_min: { type: "int", min: 0, max: 1440, label: "活动时长", unit: "min" },
  active_km: { type: "number", min: 0, max: 300, label: "活动距离", unit: "km" },
  watch_active_kcal: { type: "number", min: 0, max: 20000, label: "表估活动消耗", unit: "kcal" },
  watch_total_kcal: { type: "number", min: 0, max: 30000, label: "表估总消耗", unit: "kcal" },
  resting_hr_bpm: { type: "int", min: 25, max: 220, label: "静息心率", unit: "bpm" },
  energy_subjective: { type: "int", min: 1, max: 5, label: "主观精力", unit: "1-5" },
  hunger_subjective: { type: "int", min: 1, max: 5, label: "主观饥饿感", unit: "1-5" },

  sleep_score: { type: "int", min: 0, max: 100, label: "睡眠评分", unit: "分" },
  sleep_start: { type: "time", label: "入睡时间", unit: "HH:MM" },
  sleep_end: { type: "time", label: "起床时间", unit: "HH:MM" },
  sleep_total_min: { type: "int", min: 0, max: 1440, label: "总睡眠窗口", unit: "min" },
  sleep_actual_min: { type: "int", min: 0, max: 1440, label: "实际睡眠", unit: "min" },
  sleep_latency_min: { type: "int", min: 0, max: 600, label: "入睡潜伏期", unit: "min" },
  sleep_awake_min: { type: "int", min: 0, max: 1440, label: "清醒时长", unit: "min" },
  sleep_rem_min: { type: "int", min: 0, max: 1440, label: "REM 睡眠", unit: "min" },
  sleep_light_min: { type: "int", min: 0, max: 1440, label: "浅睡时长", unit: "min" },
  sleep_deep_min: { type: "int", min: 0, max: 1440, label: "深睡时长", unit: "min" },
  sleep_spo2_avg_pct: { type: "number", min: 50, max: 100, label: "睡眠血氧均值", unit: "%" },
  sleep_skin_temp_diff_c: { type: "number", min: -5, max: 5, label: "皮温较基线差", unit: "°C" },
  sleep_hr_avg_bpm: { type: "number", min: 25, max: 220, label: "睡眠均心率", unit: "bpm" },
  sleep_resp_avg: { type: "number", min: 4, max: 60, label: "均呼吸频率", unit: "次/分" },

  weight_kg: { type: "number", min: 30, max: 250, label: "晨起体重", unit: "kg" },
  bodyfat_pct: { type: "number", min: 2, max: 70, label: "体脂率", unit: "%" },
  s400_bmi: { type: "number", min: 10, max: 60, label: "BMI", unit: "" },
  s400_score: { type: "number", min: 0, max: 100, label: "体脂秤身体得分", unit: "分" },
  s400_fat_kg: { type: "number", min: 1, max: 150, label: "脂肪量", unit: "kg" },
  s400_lbm_kg: { type: "number", min: 15, max: 150, label: "去脂体重", unit: "kg" },
  s400_muscle_kg: { type: "number", min: 15, max: 150, label: "肌肉量", unit: "kg" },
  s400_muscle_pct: { type: "number", min: 20, max: 95, label: "肌肉率", unit: "%" },
  s400_skeletal_muscle_kg: { type: "number", min: 10, max: 100, label: "骨骼肌量", unit: "kg" },
  s400_water_kg: { type: "number", min: 10, max: 120, label: "身体水分", unit: "kg" },
  s400_water_pct: { type: "number", min: 25, max: 85, label: "水分率", unit: "%" },
  s400_protein_kg: { type: "number", min: 1, max: 50, label: "蛋白质重量", unit: "kg" },
  s400_protein_pct: { type: "number", min: 5, max: 35, label: "蛋白质率", unit: "%" },
  s400_bone_kg: { type: "number", min: 0.5, max: 10, label: "骨盐量", unit: "kg" },
  s400_visceral_fat: { type: "number", min: 1, max: 59, label: "内脏脂肪等级", unit: "" },
  s400_bmr_kcal: { type: "number", min: 500, max: 6000, label: "体脂秤基础代谢", unit: "kcal" },
  s400_whr: { type: "number", min: 0.4, max: 1.5, label: "体脂秤腰臀比", unit: "" },
  s400_body_type: { type: "text", maxLen: 30, label: "体脂秤体型分类", unit: "" },

  waist_navel_cm: { type: "number", min: 40, max: 200, label: "肚脐腰围", unit: "cm" },
  shoulder_cm: { type: "number", min: 60, max: 200, label: "肩围", unit: "cm" },
  chest_cm: { type: "number", min: 50, max: 200, label: "胸围", unit: "cm" },
  arm_flexed_cm: { type: "number", min: 15, max: 80, label: "屈臂围", unit: "cm" },
  thigh_cm: { type: "number", min: 25, max: 120, label: "大腿围", unit: "cm" },
  notes: { type: "text", maxLen: 1000, label: "备注", unit: "" },
};

export function isBlank(v) {
  return v === undefined || v === null || (typeof v === "string" && v.trim() === "");
}

/** 校验 YYYY-MM-DD 且为真实存在的自然日期（拒绝 2026-02-30 等） */
export function isValidDateStr(str) {
  if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split("-").map(Number);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function prevDateStr(dateStr) {
  if (!isValidDateStr(dateStr)) throw new Error(`非法日期: ${dateStr}`);
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

/** 校验并规范化单个字段值，返回用于写入 CSV 的字符串 */
export function normalizeFieldValue(field, rawVal, contextLabel = "") {
  const spec = field === "prev_day_steps" ? FIELD_SPECS.steps : FIELD_SPECS[field];
  if (!spec) throw new Error(`${contextLabel}未知字段: ${field}`);
  const prefix = `${contextLabel}${field}（${spec.label}）`;

  if (spec.type === "date") {
    const s = typeof rawVal === "string" ? rawVal.trim() : "";
    if (!isValidDateStr(s)) throw new Error(`${prefix} 必须是真实有效的 YYYY-MM-DD 日期，收到: ${JSON.stringify(rawVal)}`);
    return s;
  }

  if (spec.type === "time") {
    const s = typeof rawVal === "string" ? rawVal.trim() : "";
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) {
      throw new Error(`${prefix} 必须是合法 24 小时制 HH:MM，收到: ${JSON.stringify(rawVal)}`);
    }
    return s;
  }

  if (spec.type === "int" || spec.type === "number") {
    if (typeof rawVal === "boolean" || typeof rawVal === "object") {
      throw new Error(`${prefix} 必须是数字，收到: ${JSON.stringify(rawVal)}`);
    }
    const s = String(rawVal).trim();
    if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(s)) {
      throw new Error(`${prefix} 必须是合法数字，收到: ${JSON.stringify(rawVal)}`);
    }
    const num = Number(s);
    if (!Number.isFinite(num)) throw new Error(`${prefix} 数值无效: ${JSON.stringify(rawVal)}`);
    if (spec.type === "int" && !Number.isInteger(num)) {
      throw new Error(`${prefix} 必须是整数，收到: ${s}`);
    }
    if (spec.min !== undefined && num < spec.min) {
      throw new Error(`${prefix} 不能小于 ${spec.min}，收到: ${num}`);
    }
    if (spec.max !== undefined && num > spec.max) {
      throw new Error(`${prefix} 不能大于 ${spec.max}，收到: ${num}`);
    }
    // 消除 -0 与无意义前导零/正号，保留原始有效小数
    return Object.is(num, -0) ? "0" : String(num);
  }

  if (spec.type === "text") {
    if (typeof rawVal === "object") {
      throw new Error(`${prefix} 必须是文本，收到对象`);
    }
    const s = String(rawVal).replace(/\r?\n/g, " ").trim();
    if (spec.maxLen && s.length > spec.maxLen) {
      throw new Error(`${prefix} 长度不能超过 ${spec.maxLen} 字符（当前 ${s.length}）`);
    }
    return s;
  }

  throw new Error(`${prefix} 未知校验类型: ${spec.type}`);
}

/** 校验合并后的单行跨字段逻辑，返回 warnings 数组；严重矛盾直接抛错 */
function validateMergedRowLogic(row, warnings, sleepToleranceMin = SLEEP_SUM_TOLERANCE_MIN) {
  const num = (k) => (isBlank(row[k]) ? null : Number(row[k]));
  const d = row.date;
  const tolerance = Math.max(SLEEP_SUM_TOLERANCE_MIN, sleepToleranceMin);

  const total = num("sleep_total_min");
  const actual = num("sleep_actual_min");
  const awake = num("sleep_awake_min");
  const rem = num("sleep_rem_min");
  const light = num("sleep_light_min");
  const deep = num("sleep_deep_min");

  if (total !== null && actual !== null && actual > total) {
    throw new Error(`[${d}] 实际睡眠 (${actual} min) 不能大于总睡眠窗口 (${total} min)`);
  }
  if (actual !== null && rem !== null && light !== null && deep !== null) {
    const sum = rem + light + deep;
    const diff = Math.abs(sum - actual);
    if (diff > tolerance) {
      throw new Error(
        `[${d}] 睡眠分期之和 REM(${rem})+浅睡(${light})+深睡(${deep})=${sum} 与实际睡眠(${actual}) 偏差 ${diff} min，超过容差 ${tolerance} min`
      );
    }
    if (diff > 0) {
      warnings.push(`[${d}] 睡眠分期之和(${sum})与实际睡眠(${actual})相差 ${diff} min（容差内，通常为设备四舍五入）`);
    }
  }
  if (total !== null && actual !== null && awake !== null) {
    const sum = actual + awake;
    const diff = Math.abs(sum - total);
    if (diff > tolerance) {
      throw new Error(
        `[${d}] 实际睡眠(${actual})+清醒(${awake})=${sum} 与总睡眠窗口(${total}) 偏差 ${diff} min，超过容差 ${tolerance} min`
      );
    }
    if (diff > 0) {
      warnings.push(`[${d}] 实际睡眠+清醒(${sum})与总睡眠窗口(${total})相差 ${diff} min（容差内）`);
    }
  }

  const w = num("weight_kg");
  const fat = num("s400_fat_kg");
  const lbm = num("s400_lbm_kg");
  if (w !== null && fat !== null && lbm !== null) {
    const diff = Math.abs(fat + lbm - w);
    if (diff > 0.5) {
      warnings.push(`[${d}] 体脂秤脂肪(${fat})+去脂(${lbm})=${(fat + lbm).toFixed(1)} 与体重(${w}) 偏差 ${diff.toFixed(1)} kg`);
    }
  }
}

function parseCsvLine(line, lineNo) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQ = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (inQ) throw new Error(`CSV 第 ${lineNo} 行存在未闭合的双引号`);
  out.push(cur);
  return out;
}

function escapeCsv(val) {
  if (val === null || val === undefined) return "";
  const s = String(val).replace(/\r?\n/g, " ");
  if (s.includes(",") || s.includes('"')) return `"${s.replaceAll('"', '""')}"`;
  return s;
}

/** 严格解析 CSV 文本并检查表头、列数对齐与重复日期 */
function parseCsvText(rawText, sourceLabel = "CSV") {
  const cleaned = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const trimmed = cleaned.trim();
  if (!trimmed) {
    return { map: new Map(), header: [], extraColumns: [] };
  }
  const lines = trimmed.split("\n");
  const header = parseCsvLine(lines[0], 1).map((h) => h.trim());
  const seenCols = new Set();
  for (const col of header) {
    if (!col) throw new Error(`${sourceLabel} 表头存在空列名`);
    if (seenCols.has(col)) throw new Error(`${sourceLabel} 表头存在重复列名: ${col}`);
    seenCols.add(col);
  }
  if (!seenCols.has("date")) throw new Error(`${sourceLabel} 表头缺少主键列 date`);

  const extraColumns = header.filter((c) => !COLUMN_SET.has(c));
  const map = new Map();
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const lineNo = i + 1;
    const vals = parseCsvLine(line, lineNo);
    if (vals.length !== header.length) {
      throw new Error(`${sourceLabel} 第 ${lineNo} 列数不匹配：表头 ${header.length} 列，实际 ${vals.length} 列`);
    }
    const row = {};
    for (let c = 0; c < header.length; c++) row[header[c]] = vals[c] ?? "";
    const d = (row.date || "").trim();
    if (!isValidDateStr(d)) {
      throw new Error(`${sourceLabel} 第 ${lineNo} 行日期非法: ${JSON.stringify(row.date)}`);
    }
    row.date = d;
    if (map.has(d)) {
      throw new Error(`${sourceLabel} 第 ${lineNo} 行发现重复日期: ${d}，请先人工合并冲突行`);
    }
    map.set(d, row);
  }
  return { map, header, extraColumns };
}

export function loadCsv(csvPath = CSV_PATH) {
  if (!fs.existsSync(csvPath)) {
    return { map: new Map(), header: [], extraColumns: [] };
  }
  const raw = fs.readFileSync(csvPath, "utf8");
  return parseCsvText(raw, path.basename(csvPath));
}

/** 向后兼容：返回按日期索引的 Map */
export function loadRows(csvPath = CSV_PATH) {
  return loadCsv(csvPath).map;
}

/** 读取完整数据库供本地 GUI 或分析脚本使用 */
export function readDatabase(csvPath = CSV_PATH) {
  const { map, extraColumns } = loadCsv(csvPath);
  const columns = [...COLUMNS, ...extraColumns];
  const dates = [...map.keys()].sort();
  const rows = dates.map((d) => {
    const src = map.get(d);
    const out = {};
    for (const c of columns) out[c] = src[c] ?? "";
    return out;
  });
  return { schemaVersion: SCHEMA_VERSION, csvPath, columns, extraColumns, rows };
}

/** 轻量独占文件锁，防多 AI/多进程并发覆盖 */
export function withFileLock(csvPath, fn) {
  const dir = path.dirname(csvPath);
  fs.mkdirSync(dir, { recursive: true });
  const lockPath = `${csvPath}.lock`;
  let fd = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fd = fs.openSync(lockPath, "wx");
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), "utf8");
      break;
    } catch (err) {
      if (err && err.code === "EEXIST") {
        let stale = false;
        try {
          const st = fs.statSync(lockPath);
          if (Date.now() - st.mtimeMs > LOCK_STALE_MS) stale = true;
        } catch {
          stale = true;
        }
        if (stale && attempt === 0) {
          try {
            fs.unlinkSync(lockPath);
          } catch {
            // 忽略并发清理竞争
          }
          continue;
        }
        throw new Error(`数据库正在被其他进程写入（存在锁文件 ${path.basename(lockPath)}），请稍后重试`);
      }
      throw err;
    }
  }

  try {
    return fn();
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // 忽略关闭错误
      }
    }
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // 忽略已删除锁
    }
  }
}

function makeBackup(csvPath, maxBackups) {
  if (!fs.existsSync(csvPath) || maxBackups <= 0) return null;
  const dir = path.dirname(csvPath);
  const backupDir = path.join(dir, "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const base = path.basename(csvPath, path.extname(csvPath));
  const now = new Date();
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${pad(now.getMilliseconds(), 3)}`;
  const backupPath = path.join(backupDir, `${base}.${stamp}.bak.csv`);
  fs.copyFileSync(csvPath, backupPath);

  const prefix = `${base}.`;
  const suffix = ".bak.csv";
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith(prefix) && f.endsWith(suffix))
    .sort();
  while (files.length > maxBackups) {
    const oldest = files.shift();
    try {
      fs.unlinkSync(path.join(backupDir, oldest));
    } catch {
      // 忽略清理失败
    }
  }
  return backupPath;
}

/** 真原子保存：临时文件 + fsync + 回读校验 + 滚动备份 + 替换 */
function saveCsvAtomic(map, outColumns, csvPath, maxBackups = DEFAULT_MAX_BACKUPS) {
  const dir = path.dirname(csvPath);
  fs.mkdirSync(dir, { recursive: true });
  const dates = [...map.keys()].sort();
  const lines = [outColumns.map(escapeCsv).join(",")];
  for (const d of dates) {
    const r = map.get(d);
    lines.push(outColumns.map((c) => escapeCsv(r[c] ?? "")).join(","));
  }
  const content = lines.join("\n") + "\n";

  const tmpPath = path.join(dir, `.${path.basename(csvPath)}.tmp.${process.pid}.${Date.now()}`);
  try {
    const fd = fs.openSync(tmpPath, "w");
    try {
      fs.writeFileSync(fd, content, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }

    // 回读并严格校验临时文件
    const verifyText = fs.readFileSync(tmpPath, "utf8");
    const verified = parseCsvText(verifyText, "临时校验文件");
    if (verified.header.length !== outColumns.length) {
      throw new Error("临时文件校验失败：表头列数不一致");
    }
    if (verified.map.size !== dates.length) {
      throw new Error(`临时文件校验失败：行数不一致（预期 ${dates.length}，实际 ${verified.map.size}）`);
    }
    for (const d of dates) {
      if (!verified.map.has(d)) throw new Error(`临时文件校验失败：缺失日期 ${d}`);
    }

    const backupPath = makeBackup(csvPath, maxBackups);
    try {
      fs.renameSync(tmpPath, csvPath);
    } catch (err) {
      if (err && (err.code === "EPERM" || err.code === "EBUSY" || err.code === "EACCES")) {
        throw new Error(`无法替换 ${path.basename(csvPath)}（文件可能正被 Excel/WPS 打开占用），请关闭后重试`);
      }
      throw err;
    }
    return backupPath;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // 忽略清理错误
    }
    throw err;
  }
}

function mergeNotes(oldVal, newVal, appendNotes) {
  if (!appendNotes || isBlank(oldVal)) return newVal;
  const oldClean = String(oldVal).trim();
  const newClean = String(newVal).trim();
  if (!newClean) return oldClean;
  if (oldClean.includes(newClean)) return oldClean;
  const merged = `${oldClean}；${newClean}`;
  if (merged.length > FIELD_SPECS.notes.maxLen) {
    throw new Error(`合并后的 notes 超过 ${FIELD_SPECS.notes.maxLen} 字符上限`);
  }
  return merged;
}

/**
 * 批量校验并原子写入（任一条失败则整批不落盘）
 * @param {Array<object>} items 待写入记录数组
 * @param {object} options 选项
 */
export function upsertMany(items, options = {}) {
  const {
    csvPath = CSV_PATH,
    dryRun = false,
    appendNotes = false,
    onlyMissing = false,
    migrate = false,
    maxBackups = DEFAULT_MAX_BACKUPS,
    sleepToleranceMin = SLEEP_SUM_TOLERANCE_MIN,
  } = options;

  if (!Array.isArray(items)) throw new Error("upsertMany 必须接收数组");
  if (items.length === 0 && !migrate) throw new Error("没有可写入的记录");

  // 1. 先预校验全部输入（避免持有锁做纯校验，同时给出准确索引）
  const normalizedItems = items.map((raw, idx) => {
    const tag = items.length > 1 ? `第 ${idx + 1} 条记录: ` : "";
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`${tag}必须是 JSON 对象`);
    }
    const date = normalizeFieldValue("date", raw.date, tag);
    const fields = {};
    let prevDaySteps = null;
    let clearFields = [];

    for (const [k, v] of Object.entries(raw)) {
      if (k === "date") continue;
      if (k === "prev_day_steps") {
        if (!isBlank(v)) prevDaySteps = normalizeFieldValue("prev_day_steps", v, tag);
        continue;
      }
      if (k === "clear_fields") {
        if (!Array.isArray(v)) throw new Error(`${tag}clear_fields 必须是字段名数组`);
        for (const cf of v) {
          if (typeof cf !== "string" || cf === "date" || !COLUMN_SET.has(cf)) {
            throw new Error(`${tag}clear_fields 包含非法或不可清空字段: ${JSON.stringify(cf)}`);
          }
          clearFields.push(cf);
        }
        continue;
      }
      if (!COLUMN_SET.has(k)) throw new Error(`${tag}未知字段: ${k}`);
      if (isBlank(v)) continue;
      fields[k] = normalizeFieldValue(k, v, tag);
    }

    return { date, fields, prevDaySteps, clearFields: [...new Set(clearFields)] };
  });

  // 检查同批次内是否存在同日同字段冲突（尤其是 steps 与 prev_day_steps 互相踩踏）
  const batchStepsSource = new Map();
  for (const it of normalizedItems) {
    if (it.fields.steps !== undefined) {
      const prev = batchStepsSource.get(it.date);
      if (prev && prev.value !== it.fields.steps) {
        throw new Error(`同批次中 [${it.date}] 的 steps 存在冲突：${prev.value}（来自 ${prev.from}） vs ${it.fields.steps}`);
      }
      batchStepsSource.set(it.date, { value: it.fields.steps, from: `${it.date}.steps` });
    }
    if (it.prevDaySteps !== null) {
      const pd = prevDateStr(it.date);
      const prev = batchStepsSource.get(pd);
      if (prev && prev.value !== it.prevDaySteps) {
        throw new Error(`同批次中 [${pd}] 的 steps 存在冲突：${prev.value}（来自 ${prev.from}） vs ${it.prevDaySteps}（来自 ${it.date}.prev_day_steps）`);
      }
      batchStepsSource.set(pd, { value: it.prevDaySteps, from: `${it.date}.prev_day_steps` });
    }
  }

  const run = () => {
    const { map, header, extraColumns } = loadCsv(csvPath);
    const outColumns = [...COLUMNS, ...extraColumns];
    const warnings = [];
    if (extraColumns.length > 0) {
      warnings.push(`检测到并已保留 CSV 额外自定义列: ${extraColumns.join(", ")}`);
    }

    const headerChanged =
      header.length !== outColumns.length || header.some((col, i) => col !== outColumns[i]);

    const createdDates = new Set();
    const touchedDates = new Set();
    const prevStepsDates = new Set();
    const fieldChanges = [];

    const ensure = (d) => {
      if (!map.has(d)) {
        map.set(d, { date: d });
        createdDates.add(d);
      }
      return map.get(d);
    };

    for (const it of normalizedItems) {
      const row = ensure(it.date);
      let rowModified = createdDates.has(it.date);

      for (const cf of it.clearFields) {
        const oldVal = row[cf] ?? "";
        if (oldVal !== "") {
          row[cf] = "";
          rowModified = true;
          fieldChanges.push({ date: it.date, field: cf, from: oldVal, to: "" });
        }
      }

      for (const [k, v] of Object.entries(it.fields)) {
        const oldVal = row[k] ?? "";
        if (onlyMissing && oldVal !== "") continue;
        const nextVal = k === "notes" ? mergeNotes(oldVal, v, appendNotes) : v;
        if (oldVal !== nextVal) {
          row[k] = nextVal;
          rowModified = true;
          fieldChanges.push({ date: it.date, field: k, from: oldVal, to: nextVal });
        }
      }

      if (rowModified) touchedDates.add(it.date);

      if (it.prevDaySteps !== null) {
        const pd = prevDateStr(it.date);
        const prevRow = ensure(pd);
        const oldSteps = prevRow.steps ?? "";
        if (oldSteps !== it.prevDaySteps) {
          prevRow.steps = it.prevDaySteps;
          touchedDates.add(pd);
          prevStepsDates.add(pd);
          fieldChanges.push({ date: pd, field: "steps", from: oldSteps, to: it.prevDaySteps, via: `${it.date}.prev_day_steps` });
        } else {
          prevStepsDates.add(pd);
        }
      }
    }

    // 2. 校验所有被触及行的跨字段逻辑
    for (const d of [...touchedDates].sort()) {
      validateMergedRowLogic(map.get(d), warnings, sleepToleranceMin);
    }

    // 若没有任何实质修改且无需迁移，跳过重写避免多余备份
    const needsWrite = fieldChanges.length > 0 || createdDates.size > 0 || (migrate && headerChanged) || !fs.existsSync(csvPath);
    let backupPath = null;
    if (!dryRun && needsWrite) {
      backupPath = saveCsvAtomic(map, outColumns, csvPath, maxBackups);
    }

    return {
      schemaVersion: SCHEMA_VERSION,
      dryRun,
      wrote: !dryRun && needsWrite,
      migrated: migrate && headerChanged,
      headerChanged,
      columnCount: outColumns.length,
      extraColumns,
      totalRows: map.size,
      createdDates: [...createdDates].sort(),
      updatedDates: [...touchedDates].filter((d) => !createdDates.has(d)).sort(),
      prevStepsDates: [...prevStepsDates].sort(),
      changeCount: fieldChanges.length,
      fieldChanges,
      warnings,
      backupPath,
    };
  };

  return dryRun ? run() : withFileLock(csvPath, run);
}

/** 向后兼容：单条写入 */
export function upsertRecord(input, csvPathOrOpts = CSV_PATH) {
  const opts = typeof csvPathOrOpts === "string" ? { csvPath: csvPathOrOpts } : csvPathOrOpts || {};
  const res = upsertMany([input], opts);
  return {
    ...res,
    updatedDate: input.date,
    prevStepsDate: res.prevStepsDates[0] ?? null,
  };
}

// CLI 入口
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const fileArg = getArg("--file");
  const jsonArg = getArg("--json");
  const csvArg = getArg("--csv");
  const dryRun = args.includes("--dry-run");
  const appendNotes = args.includes("--append-notes");
  const migrate = args.includes("--migrate");

  if (!fileArg && !jsonArg && !migrate) {
    console.error(
      "用法:\n" +
        "  node upsert_health.mjs --file <data.json> [--dry-run] [--append-notes] [--csv <path>]\n" +
        "  node upsert_health.mjs --json '<JSON>'    [--dry-run] [--append-notes] [--csv <path>]\n" +
        "  node upsert_health.mjs --migrate          [--dry-run] [--csv <path>]"
    );
    process.exit(1);
  }

  try {
    let list = [];
    if (fileArg) {
      const raw = fs.readFileSync(fileArg, "utf8").replace(/^\uFEFF/, "");
      const payload = JSON.parse(raw);
      list = Array.isArray(payload) ? payload : [payload];
    } else if (jsonArg) {
      const payload = JSON.parse(jsonArg);
      list = Array.isArray(payload) ? payload : [payload];
    }

    const res = upsertMany(list, {
      csvPath: csvArg ? path.resolve(csvArg) : CSV_PATH,
      dryRun,
      appendNotes,
      migrate,
    });
    console.log(JSON.stringify(res, null, 2));
    if (!dryRun) {
      // 不阻塞本模块初始化，避免与同步模块循环等待。
      import("./sync_energy.mjs")
        .then(({refreshEnergy}) => refreshEnergy(csvArg ? path.resolve(csvArg) : CSV_PATH))
        .catch(() => console.warn("健康数据已保存，收支快照暂未刷新。"));
    }
  } catch (err) {
    console.error(`写入失败: ${err.message}`);
    process.exit(1);
  }
}
