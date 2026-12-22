/**
 * 本地数据快照：一键备份全部运行时数据文件并在需要时恢复。
 * 源码、profile.json、同步缓存、旧备份与截图不进入快照。
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export const SNAPSHOT_VERSION = 1;
const NAME_PATTERN = /^\d{8}-\d{6}(?:-[a-z0-9_-]{1,24})?$/i;

function dataFilesFor(csv) {
  const dir = path.dirname(csv);
  const base = path.basename(csv);
  const standard = base === "health_metrics.csv";
  const named = (standardName, suffix) =>
    path.join(dir, standard ? standardName : base + suffix);
  return [
    { key: "health", file: csv },
    { key: "energy", file: named("energy_balance.csv", ".energy.csv") },
    { key: "overrides", file: named("energy_time_overrides.json", ".energy_overrides.json") },
    { key: "nutrition", file: named("nutrition.json", ".nutrition.json") },
    { key: "foodRefs", file: named("food_refs.json", ".food_refs.json") },
    { key: "scores", file: named("daily_scores.json", ".scores.json") },
    { key: "sleep", file: named("sleep_sessions.json", ".sleep_sessions.json") },
    { key: "watchMetrics", file: named("watch_metrics.json", ".watch_metrics.json") },
    { key: "watch", file: named("watch_workouts.json", ".watch_workouts.json") },
    { key: "measurements", file: named("body_measurements.json", ".body_measurements.json") },
    { key: "hourly", file: named("activity_hourly.csv", ".hourly.csv") },
    { key: "goals", file: named("goals.json", ".goals.json") },
    { key: "context", file: named("day_context.json", ".day_context.json") },
  ];
}

export function snapshotsDirFor(csv) {
  return path.join(path.dirname(csv), "snapshots");
}

function digestFile(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function safeLabel(label) {
  const value = String(label || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return value || "";
}

function stampOf(now) {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z").replace("T", "-").slice(0, 15);
}

function readManifest(dir) {
  const file = path.join(dir, "manifest.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  if (!data || data.version !== SNAPSHOT_VERSION || !Array.isArray(data.files)) {
    throw Error("快照清单结构异常");
  }
  return data;
}

function summarize(dir, manifest) {
  const files = manifest.files.map((item) => ({
    key: item.key,
    name: item.name,
    sizeBytes: item.sizeBytes,
    sha256: item.sha256,
  }));
  return {
    name: manifest.name || path.basename(dir),
    createdAt: manifest.createdAt || null,
    label: manifest.label || "",
    fileCount: files.length,
    sizeBytes: files.reduce((sum, item) => sum + Number(item.sizeBytes || 0), 0),
    files,
    hasHealth: files.some((item) => item.key === "health"),
  };
}

export function listSnapshots(csv) {
  const root = snapshotsDirFor(csv);
  if (!fs.existsSync(root)) return [];
  const list = [];
  for (const name of fs.readdirSync(root)) {
    if (!NAME_PATTERN.test(name)) continue;
    const dir = path.join(root, name);
    try {
      if (!fs.statSync(dir).isDirectory()) continue;
      const manifest = readManifest(dir);
      list.push(summarize(dir, manifest));
    } catch {
      // 损坏或不完整的快照不进入可选列表。
    }
  }
  return list.sort((a, b) => String(b.createdAt || b.name).localeCompare(String(a.createdAt || a.name)));
}

export function createSnapshot(csv, { label = "", now = new Date() } = {}) {
  const root = snapshotsDirFor(csv);
  fs.mkdirSync(root, { recursive: true });
  const lock = path.join(root, ".snapshot.lock");
  let lockFd;
  try {
    lockFd = fs.openSync(lock, "wx");
  } catch {
    const error = Error("快照正在创建，请稍后重试");
    error.code = "EBUSY";
    throw error;
  }
  const suffix = safeLabel(label);
  let name = stampOf(now) + (suffix ? "-" + suffix : "");
  let target = path.join(root, name);
  for (let index = 2; fs.existsSync(target); index++) {
    name = stampOf(now) + (suffix ? "-" + suffix : "") + "-" + index;
    target = path.join(root, name);
  }
  const tmp = path.join(root, ".tmp-" + name);
  try {
    fs.mkdirSync(tmp, { recursive: true });
    const files = [];
    for (const item of dataFilesFor(csv)) {
      if (!fs.existsSync(item.file) || !fs.statSync(item.file).isFile()) continue;
      const copyName = path.basename(item.file);
      const copied = path.join(tmp, copyName);
      fs.copyFileSync(item.file, copied);
      const sizeBytes = fs.statSync(copied).size;
      files.push({
        key: item.key,
        name: copyName,
        sizeBytes,
        sha256: digestFile(copied),
      });
    }
    const manifest = {
      version: SNAPSHOT_VERSION,
      name,
      label: suffix,
      createdAt: now.toISOString(),
      files,
    };
    fs.writeFileSync(path.join(tmp, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", {
      encoding: "utf8",
      flush: true,
    });
    fs.renameSync(tmp, target);
    return summarize(target, manifest);
  } catch (error) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw error;
  } finally {
    fs.closeSync(lockFd);
    fs.rmSync(lock, { force: true });
  }
}

function validateRestoredFile(key, file, expected) {
  if (!fs.existsSync(file)) throw Error(`快照缺少文件：${expected.name}`);
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size !== expected.sizeBytes) {
    throw Error(`快照文件大小不一致：${expected.name}`);
  }
  if (digestFile(file) !== expected.sha256) {
    throw Error(`快照文件校验失败：${expected.name}`);
  }
  if (file.endsWith(".json")) {
    try {
      JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    } catch {
      throw Error(`快照 JSON 无法解析：${expected.name}`);
    }
  }
  if (key === "health") {
    const header = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0];
    if (!header.split(",").includes("date")) throw Error("快照健康主表缺少 date 列");
  }
}

export function restoreSnapshot(csv, name, { now = new Date() } = {}) {
  if (!NAME_PATTERN.test(String(name || ""))) throw Error("快照名称无效");
  const root = snapshotsDirFor(csv);
  const sourceDir = path.join(root, name);
  if (!sourceDir.startsWith(root + path.sep) || !fs.existsSync(sourceDir)) {
    throw Error("快照不存在");
  }
  const manifest = readManifest(sourceDir);
  const allowed = new Map(dataFilesFor(csv).map((item) => [item.key, item.file]));
  const plan = [];
  for (const item of manifest.files) {
    const target = allowed.get(item.key);
    if (!target) continue;
    const source = path.join(sourceDir, path.basename(item.name));
    validateRestoredFile(item.key, source, item);
    plan.push({ key: item.key, source, target });
  }
  if (!plan.length) throw Error("快照里没有可恢复的数据文件");
  for (const item of plan) {
    if (fs.existsSync(item.target + ".lock")) {
      const error = Error(`${path.basename(item.target)} 正被写入，请稍后恢复`);
      error.code = "EBUSY";
      throw error;
    }
  }
  const safety = createSnapshot(csv, { label: "pre-restore", now });
  const temps = [];
  try {
    for (const item of plan) {
      const tmp = item.target + "." + process.pid + ".restore.tmp";
      fs.copyFileSync(item.source, tmp);
      temps.push({ ...item, tmp });
    }
    for (const item of temps) fs.renameSync(item.tmp, item.target);
  } finally {
    for (const item of temps) fs.rmSync(item.tmp, { force: true });
  }
  return {
    ok: true,
    restoredFrom: name,
    safetySnapshot: safety.name,
    restored: plan.map((item) => path.basename(item.target)),
  };
}
