/**
 * 每日 AI 评分：结构化校验、综合分计算、原子保存与命令行入口。
 * 评分属于分析层，写入独立 daily_scores.json，不修改健康主表 47 列。
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { CSV_PATH, isValidDateStr, readDatabase } from "./upsert_health.mjs";

export const SCORE_VERSION = 1;
export const CURRENT_RUBRIC_VERSION = "v1.15.0";

export const SCORE_DIMENSIONS = [
  { key: "diet", label: "饮食", weight: 0.35 },
  { key: "training", label: "训练", weight: 0.25 },
  { key: "recovery", label: "恢复", weight: 0.25 },
  { key: "activity", label: "活动", weight: 0.15 },
];

const CONFIDENCE = new Set(["high", "medium", "low"]);
const SOURCE_PATTERN = /^[a-zA-Z0-9_.:-]{1,48}$/;

function fileFor(csv) {
  const name =
    path.basename(csv) === "health_metrics.csv"
      ? "daily_scores.json"
      : path.basename(csv) + ".scores.json";
  return path.join(path.dirname(csv), name);
}

function relatedFile(csv, standardName, suffix) {
  const name =
    path.basename(csv) === "health_metrics.csv" ? standardName : path.basename(csv) + suffix;
  return path.join(path.dirname(csv), name);
}

function readJsonDay(file, date) {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    return data?.days?.[date] ?? null;
  } catch {
    return null;
  }
}

function readEnergyLine(csv, date) {
  const file = relatedFile(csv, "energy_balance.csv", ".energy.csv");
  try {
    const lines = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
    return lines.find((line) => line.startsWith(date + ",")) ?? null;
  } catch {
    return null;
  }
}

/** 生成评分时对应日期的数据指纹，用于发现评分后数据又被修正的情况。 */
export function scoreEvidenceHash(csv, date) {
  let health = null;
  try {
    health = readDatabase(csv).rows.find((row) => row.date === date) ?? null;
  } catch {
    health = null;
  }
  const payload = {
    health,
    energy: readEnergyLine(csv, date),
    nutrition: readJsonDay(
      relatedFile(csv, "nutrition.json", ".nutrition.json"),
      date
    ),
    sleep: readJsonDay(
      relatedFile(csv, "sleep_sessions.json", ".sleep_sessions.json"),
      date
    ),
    watch: readJsonDay(
      relatedFile(csv, "watch_workouts.json", ".watch_workouts.json"),
      date
    ),
    context: readJsonDay(
      relatedFile(csv, "day_context.json", ".day_context.json"),
      date
    ),
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32);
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

function cleanList(value, label, maxItems = 6, maxLength = 120) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw Error(`${label}必须是数组`);
  if (value.length > maxItems) throw Error(`${label}最多 ${maxItems} 项`);
  return value.map((item, index) => cleanText(item, `${label}第 ${index + 1} 项`, maxLength, true));
}

function cleanScore(value, label) {
  if (value === undefined || value === null) return null;
  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw Error(`${label}必须是 0–100 的整数`);
  }
  return value;
}

export function computeOverall(dimensions) {
  let weighted = 0;
  let totalWeight = 0;
  const included = [];
  for (const spec of SCORE_DIMENSIONS) {
    const score = dimensions?.[spec.key]?.score;
    if (!Number.isInteger(score) || score < 0 || score > 100) continue;
    weighted += score * spec.weight;
    totalWeight += spec.weight;
    included.push(spec.key);
  }
  if (!totalWeight) return { overall: null, included, usedWeight: 0 };
  return {
    overall: Math.round(weighted / totalWeight),
    included,
    usedWeight: Number(totalWeight.toFixed(2)),
  };
}

export function normalizeScore(input, now = new Date()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error("评分记录必须是对象");
  }
  if (!isValidDateStr(input.date)) throw Error("评分日期格式应为 YYYY-MM-DD");
  const rawDimensions = input.dimensions;
  if (!rawDimensions || typeof rawDimensions !== "object" || Array.isArray(rawDimensions)) {
    throw Error("dimensions 必须是按分项组织的对象");
  }
  const allowed = new Set(SCORE_DIMENSIONS.map((item) => item.key));
  for (const key of Object.keys(rawDimensions)) {
    if (!allowed.has(key)) throw Error(`未知评分分项：${key}`);
  }

  const dimensions = {};
  for (const spec of SCORE_DIMENSIONS) {
    const raw = rawDimensions[spec.key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== "object" || Array.isArray(raw)) {
      throw Error(`${spec.label}评分必须是对象`);
    }
    const score = cleanScore(raw.score, `${spec.label}分`);
    if (score === null) continue;
    dimensions[spec.key] = {
      score,
      summary: cleanText(raw.summary, `${spec.label}点评`, 180, true),
      evidence: cleanList(raw.evidence, `${spec.label}依据`, 8, 160),
    };
  }
  const { overall, included } = computeOverall(dimensions);
  if (overall === null) throw Error("至少需要一个有效的评分分项");

  const confidence = String(input.confidence ?? "medium");
  if (!CONFIDENCE.has(confidence)) throw Error("confidence 只能是 high、medium 或 low");
  const source = String(input.source ?? "codex-ai");
  if (!SOURCE_PATTERN.test(source)) throw Error("source 格式无效");
  const rubricVersion = cleanText(
    input.rubricVersion ?? CURRENT_RUBRIC_VERSION,
    "评分规则版本",
    40,
    true
  );
  const model = cleanText(input.model ?? source, "模型标识", 60, true);
  let evidenceHash = null;
  if (input.evidenceHash !== undefined && input.evidenceHash !== null && input.evidenceHash !== "") {
    if (typeof input.evidenceHash !== "string" || !/^[a-f0-9]{12,64}$/i.test(input.evidenceHash)) {
      throw Error("evidenceHash 格式无效");
    }
    evidenceHash = input.evidenceHash.toLowerCase();
  }
  let generatedAt;
  if (input.generatedAt === undefined || input.generatedAt === null || input.generatedAt === "") {
    generatedAt = now.toISOString();
  } else {
    const parsed = new Date(input.generatedAt);
    if (Number.isNaN(parsed.getTime())) throw Error("generatedAt 不是有效时间");
    generatedAt = parsed.toISOString();
  }

  return {
    date: input.date,
    generatedAt,
    source,
    model,
    rubricVersion,
    confidence,
    dimensions,
    overall,
    summary: cleanText(input.summary, "综合点评", 500, true),
    highlights: cleanList(input.highlights, "亮点", 6, 120),
    watchouts: cleanList(input.watchouts, "注意项", 6, 120),
    dataGaps: cleanList(input.dataGaps, "数据缺口", 6, 140),
    deltaReasons: cleanList(input.deltaReasons, "评分变化原因", 4, 140),
    evidenceHash,
    includedDimensions: included,
  };
}

function loadStrict(csv) {
  const file = fileFor(csv);
  if (!fs.existsSync(file)) return { version: SCORE_VERSION, updated: null, days: {} };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw Error("评分文件不是合法 JSON");
  }
  if (
    !data ||
    data.version !== SCORE_VERSION ||
    !data.days ||
    typeof data.days !== "object" ||
    Array.isArray(data.days)
  ) {
    throw Error("评分文件结构异常");
  }
  const days = {};
  for (const [date, entry] of Object.entries(data.days)) {
    if (!isValidDateStr(date) || !entry || entry.date !== date) {
      throw Error("评分文件日期或索引异常");
    }
    const record = normalizeScore(
      { ...entry, rubricVersion: entry.rubricVersion ?? "legacy" },
      new Date(entry.generatedAt || Date.now())
    );
    if (entry.overall !== record.overall) throw Error(`${date} 综合分与分项不一致`);
    days[date] = record;
  }
  let updated = null;
  if (data.updated !== undefined && data.updated !== null) {
    const parsed = new Date(data.updated);
    if (Number.isNaN(parsed.getTime())) throw Error("评分文件 updated 时间无效");
    updated = parsed.toISOString();
  }
  return { version: SCORE_VERSION, updated, days };
}

export function readScores(csv = CSV_PATH) {
  try {
    const data = loadStrict(csv);
    for (const [date, record] of Object.entries(data.days)) {
      record.stale =
        record.evidenceHash === null
          ? null
          : record.evidenceHash !== scoreEvidenceHash(csv, date);
    }
    return data;
  } catch {
    return {
      version: SCORE_VERSION,
      updated: null,
      days: {},
      error: "评分文件异常，请检查 daily_scores.json 与备份。",
    };
  }
}

export function saveScore(csv, input, { now = new Date() } = {}) {
  const file = fileFor(csv);
  const lock = file + ".lock";
  const tmp = file + "." + process.pid + ".tmp";
  const record = normalizeScore(input, now);
  record.evidenceHash = scoreEvidenceHash(csv, record.date);
  const fd = fs.openSync(lock, "wx");
  try {
    const data = loadStrict(csv);
    data.updated = now.toISOString();
    data.days[record.date] = record;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { flush: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
    fs.renameSync(tmp, file);
    return {
      ok: true,
      date: record.date,
      overall: record.overall,
      dimensions: Object.fromEntries(
        Object.entries(record.dimensions).map(([key, value]) => [key, value.score])
      ),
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
  if (!file) throw Error("用法：node scores.mjs --file <评分 JSON> [--csv <健康主表>]");
  const payload = JSON.parse(fs.readFileSync(path.resolve(file), "utf8").replace(/^\uFEFF/, ""));
  const inputs = Array.isArray(payload) ? payload : [payload];
  if (!inputs.length) throw Error("评分文件没有记录");
  const results = inputs.map((item) => saveScore(csv, item));
  console.log(JSON.stringify({ ok: true, saved: results }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  }
}
