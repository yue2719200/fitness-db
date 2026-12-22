/**
 * 本地自定义食材纤维/钠参考表（每 100 g）。
 * 独立保存在 Git 忽略的 food_refs.json，优先级高于 nutrition.mjs 内置表，
 * 便于用户按实拍包装标签随时补录或修正，无需修改源码或重启服务。
 *
 * 用法示例：
 *   node food_refs.mjs --file work/food_ref.json
 *   node food_refs.mjs --csv <path> --file <json>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CSV_PATH } from "./upsert_health.mjs";

export const FOOD_REFS_VERSION = 1;

export function foodRefsFileFor(csv = CSV_PATH) {
  const name =
    path.basename(csv) === "health_metrics.csv"
      ? "food_refs.json"
      : path.basename(csv) + ".food_refs.json";
  return path.join(path.dirname(csv), name);
}

function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === "";
}

function optionalNumber(value, min, max, label) {
  if (isBlank(value)) return null;
  if (!["string", "number"].includes(typeof value)) throw Error(`${label}格式无效`);
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw Error(`${label}超出范围（${min}–${max}）`);
  }
  return Math.round(num * 100) / 100;
}

function cleanText(value, label, maxLength) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw Error(`${label}必须是文本`);
  const text = value.trim();
  if (text.length > maxLength) throw Error(`${label}不能超过 ${maxLength} 字`);
  return text;
}

function normalizeCal(value) {
  if (isBlank(value)) return null;
  const list = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,，/\s]+/).filter(Boolean)
      : [value];
  if (!list.length) return null;
  if (list.length > 6) throw Error("热量匹配值最多 6 个");
  const parsed = [];
  for (const raw of list) {
    const num = optionalNumber(raw, 0, 950, "每 100g 热量匹配值");
    if (num === null) continue;
    if (!parsed.includes(num)) parsed.push(num);
  }
  if (!parsed.length) return null;
  return parsed.length === 1 ? parsed[0] : parsed;
}

export function normalizeFoodRefEntry(input, now = new Date()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error("食材参考项必须是对象");
  }
  const allowed = new Set(["name", "fiber", "sodium", "cal", "source", "note", "updatedAt", "remove", "version"]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw Error(`食材参考项包含未知字段：${key}`);
  }
  const fiber = optionalNumber(input.fiber, 0, 100, "每 100g 膳食纤维");
  const sodium = optionalNumber(input.sodium, 0, 100000, "每 100g 钠");
  if (fiber === null && sodium === null) {
    throw Error("膳食纤维和钠至少填写一项");
  }
  const cal = normalizeCal(input.cal);
  const source = cleanText(input.source, "来源", 80) || "包装标签";
  const note = cleanText(input.note, "备注", 160);
  const updatedAt =
    typeof input.updatedAt === "string" && !Number.isNaN(Date.parse(input.updatedAt))
      ? new Date(input.updatedAt).toISOString()
      : now.toISOString();
  return { fiber, sodium, cal, source, note, updatedAt };
}

function loadStrict(csv) {
  const file = foodRefsFileFor(csv);
  if (!fs.existsSync(file)) {
    return { version: FOOD_REFS_VERSION, revision: 0, updated: null, items: {} };
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw Error("自定义食材参考文件不是合法 JSON");
  }
  if (
    !data ||
    data.version !== FOOD_REFS_VERSION ||
    !Number.isInteger(data.revision) ||
    data.revision < 0 ||
    !data.items ||
    typeof data.items !== "object" ||
    Array.isArray(data.items)
  ) {
    throw Error("自定义食材参考文件结构异常");
  }
  const items = {};
  for (const [rawName, entry] of Object.entries(data.items)) {
    const name = cleanText(rawName, "食材名称", 80);
    if (!name) throw Error("食材名称不能为空");
    items[name] = normalizeFoodRefEntry(entry);
  }
  const updated =
    data.updated && !Number.isNaN(Date.parse(data.updated))
      ? new Date(data.updated).toISOString()
      : null;
  return { version: FOOD_REFS_VERSION, revision: data.revision, updated, items };
}

export function readFoodRefs(csv = CSV_PATH) {
  try {
    return loadStrict(csv);
  } catch {
    return {
      version: FOOD_REFS_VERSION,
      revision: 0,
      updated: null,
      items: {},
      error: "自定义食材参考表异常，请检查 food_refs.json 与备份",
    };
  }
}

export function saveFoodRef(csv, input, { now = new Date() } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw Error("请求体必须是对象");
  }
  const name = cleanText(input.name, "食材名称", 80);
  if (!name) throw Error("请填写食材名称");
  const remove = Boolean(input.remove);
  const expectedRevision = input.version;
  if (expectedRevision !== undefined && (!Number.isInteger(expectedRevision) || expectedRevision < 0)) {
    throw Error("版本号必须是大于等于 0 的整数");
  }

  const file = foodRefsFileFor(csv);
  const lock = file + ".lock";
  let fd;
  try {
    fd = fs.openSync(lock, "wx");
  } catch {
    const error = Error("自定义食材参考表正被其他进程写入，请稍后重试");
    error.code = "EBUSY";
    throw error;
  }

  try {
    const data = loadStrict(csv);
    if (expectedRevision !== undefined && expectedRevision !== data.revision) {
      const error = Error("自定义食材参考表已有更新，请刷新后重试");
      error.code = "ECONFLICT";
      throw error;
    }

    const nextItems = { ...data.items };
    let changed = false;
    if (remove) {
      if (Object.hasOwn(nextItems, name)) {
        delete nextItems[name];
        changed = true;
      }
    } else {
      const normalized = normalizeFoodRefEntry(input, now);
      const prev = nextItems[name];
      const same =
        prev &&
        prev.fiber === normalized.fiber &&
        prev.sodium === normalized.sodium &&
        JSON.stringify(prev.cal) === JSON.stringify(normalized.cal) &&
        prev.source === normalized.source &&
        prev.note === normalized.note;
      if (!same) {
        nextItems[name] = normalized;
        changed = true;
      }
    }

    if (!changed) {
      return { changed: false, foodRefs: data };
    }

    const sortedItems = Object.fromEntries(
      Object.entries(nextItems).sort(([a], [b]) => a.localeCompare(b, "zh-CN"))
    );
    const next = {
      version: FOOD_REFS_VERSION,
      revision: data.revision + 1,
      updated: now.toISOString(),
      items: sortedItems,
    };
    const tmp = file + "." + process.pid + ".tmp";
    try {
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { encoding: "utf8", flush: true });
      if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
      fs.renameSync(tmp, file);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
    return { changed: true, foodRefs: next };
  } finally {
    fs.closeSync(fd);
    fs.rmSync(lock, { force: true });
  }
}

export function saveFoodRefsBatch(csv, list, { now = new Date() } = {}) {
  if (!Array.isArray(list) || !list.length) throw Error("请提供至少一条食材参考");
  let last = null;
  for (const item of list) {
    last = saveFoodRef(csv, item, { now });
  }
  return last;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const csvPath = getArg("--csv") ? path.resolve(getArg("--csv")) : CSV_PATH;
  const file = getArg("--file");
  if (!file) {
    console.error("用法：node food_refs.mjs --file <json> [--csv <health_metrics.csv>]");
    process.exit(1);
  }
  try {
    const payload = JSON.parse(fs.readFileSync(path.resolve(file), "utf8").replace(/^\uFEFF/, ""));
    const res = Array.isArray(payload)
      ? saveFoodRefsBatch(csvPath, payload)
      : saveFoodRef(csvPath, payload);
    console.log(
      JSON.stringify(
        {
          ok: true,
          changed: res.changed,
          revision: res.foodRefs.revision,
          count: Object.keys(res.foodRefs.items).length,
          file: foodRefsFileFor(csvPath),
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error("错误:", err.message);
    process.exit(1);
  }
}
