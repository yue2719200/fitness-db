/**
 * 本地健康日志图形录入服务（零依赖，仅监听 127.0.0.1）
 * 直接复用 upsert_health.mjs 的校验、文件锁、原子写入与滚动备份逻辑，
 * 与 AI 写入 100% 互通且互不覆盖未填字段。
 *
 * 用法：
 *   node gui_server.mjs [--port 4318] [--open] [--csv <path>]
 */

import http from "node:http";
import {readNutrition,saveNutrition} from './nutrition.mjs';
import { readHourly } from './activity_hourly.mjs';
import { readSleepSessions, saveSleepDay } from "./sleep_sessions.mjs";
import { readScores } from "./scores.mjs";
import { readWatchWorkouts } from "./watch_workouts.mjs";
import { loadProfile, resolveProfilePath, toClientProfile } from "./profile.mjs";
import { APP_VERSION, readEnergy, refreshEnergy, syncEnergy } from "./sync_energy.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  CSV_PATH,
  FIELD_SPECS,
  SCHEMA_VERSION,
  isValidDateStr,
  readDatabase,
  upsertMany,
} from "./upsert_health.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = path.join(__dirname, "gui.html");
const MAX_BODY_BYTES = 64 * 1024;

function todayLocalStr() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function listBackups(csvPath) {
  const backupDir = path.join(path.dirname(csvPath), "backups");
  if (!fs.existsSync(backupDir)) return [];
  const base = path.basename(csvPath, path.extname(csvPath));
  return fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith(`${base}.`) && f.endsWith(".bak.csv"))
    .sort()
    .reverse()
    .map((name) => {
      const st = fs.statSync(path.join(backupDir, name));
      return { name, sizeBytes: st.size, mtime: st.mtime.toISOString() };
    });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("请求体过大（上限 64 KB）"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("请求体不是合法 JSON"));
      }
    });
    req.on("error", reject);
  });
}

function isAllowedOrigin(req, port) {
  const origin = req.headers.origin;
  if (!origin) return true;
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

function openBrowser(url) {
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
  }
}

export function createGuiServer({ port = 4318, csvPath = CSV_PATH, profilePath = "", todayOverride = "" } = {}) {
  const profile = loadProfile({ profilePath });
  const pinnedToday = todayOverride && isValidDateStr(todayOverride) ? todayOverride : "";
  const currentToday = () => pinnedToday || todayLocalStr();
  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${port}`);
    const pathname = reqUrl.pathname;

    try {
      if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        const html = fs.readFileSync(HTML_PATH, "utf8");
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        res.end(html);
        return;
      }

      if (req.method === "GET" && pathname === "/api/data") {
        const db = readDatabase(csvPath);
        const backups = listBackups(csvPath);
        sendJson(res, 200, {
          schemaVersion: SCHEMA_VERSION,
          today: currentToday(),
          appVersion: APP_VERSION,
          profile: toClientProfile(profile),
          nutrition: readNutrition(csvPath),
          hourly: readHourly(csvPath),
          sleepSessions: readSleepSessions(csvPath),
          scores: readScores(csvPath),
          watchWorkouts: readWatchWorkouts(csvPath),
          energy: readEnergy(csvPath, db.rows, pinnedToday || undefined, profile),
          csvName: path.basename(csvPath),
          columns: db.columns,
          extraColumns: db.extraColumns,
          fieldSpecs: FIELD_SPECS,
          rows: db.rows,
          backupCount: backups.length,
          latestBackup: backups[0] || null,
        });
        return;
      }

      if (req.method === "GET" && pathname === "/api/backups") {
        sendJson(res, 200, { backups: listBackups(csvPath) });
        return;
      }

      if (req.method === "POST" && pathname === "/api/nutrition") {
        if(!req.headers.origin||!isAllowedOrigin(req,port)||!req.headers['content-type']?.startsWith('application/json')){
          sendJson(res,403,{error:'仅接受本机页面的请求'});
          return;
        }
        try{
          const input=await readJsonBody(req);
          sendJson(res,200,{nutrition:saveNutrition(csvPath,input)});
        }catch(err){
          sendJson(res,400,{error:err.code?'营养文件暂时不可写，请重试':err.message});
        }
        return;
      }

      if (req.method === "POST" && pathname === "/api/sleep-sessions") {
        if (!req.headers.origin || !isAllowedOrigin(req, port) || !req.headers["content-type"]?.startsWith("application/json")) {
          sendJson(res, 403, { error: "仅接受本机页面的睡眠保存请求" });
          return;
        }
        try {
          const input = await readJsonBody(req);
          const result = saveSleepDay(csvPath, input);
          if (result.changed) refreshEnergy(csvPath, new Map(), null, profile);
          const db = readDatabase(csvPath);
          const backups = listBackups(csvPath);
          sendJson(res, 200, {
            ok: true,
            result,
            sleepSessions: readSleepSessions(csvPath),
            rows: db.rows,
            energy: readEnergy(csvPath, db.rows, undefined, profile),
            backupCount: backups.length,
            latestBackup: backups[0] || null,
          });
        } catch (err) {
          const status = ["ECONFLICT", "EBUSY"].includes(err.code) ? 409 : 400;
          sendJson(res, status, { ok: false, error: err?.message || "多段睡眠保存失败" });
        }
        return;
      }

      if (req.method === "POST" && pathname === "/api/energy/sync") {
        if (!req.headers.origin || !isAllowedOrigin(req, port) || !req.headers['content-type']?.startsWith('application/json')) {
          sendJson(res, 403, {error:'仅接受本机页面的同步请求'});
          return;
        }
        try {
          const {days, offset} = await readJsonBody(req);
          const energy = await syncEnergy({csv:csvPath, days, offset, profile, today:pinnedToday || undefined});
          sendJson(res, 200, {energy, nutrition:readNutrition(csvPath), today:currentToday()});
        } catch (err) {
          sendJson(res, 400, {error:err.message});
        }
        return;
      }

      if (req.method === "POST" && pathname === "/api/save") {
        if (!isAllowedOrigin(req, port)) {
          sendJson(res, 403, { error: "拒绝跨站请求（仅允许本机页面访问）" });
          return;
        }
        const body = await readJsonBody(req);
        const dryRun = Boolean(body.dryRun);
        const appendNotes = Boolean(body.appendNotes);
        let list;
        if (Array.isArray(body.records)) {
          list = body.records;
        } else if (body.record && typeof body.record === "object") {
          list = [body.record];
        } else {
          sendJson(res, 400, { error: "请提供 record 对象或 records 数组" });
          return;
        }

        try {
          const result = upsertMany(list, { csvPath, dryRun, appendNotes });
          if(!dryRun){
            try{refreshEnergy(csvPath, new Map(), null, profile)}
            catch{(result.warnings??=[]).push('健康数据已保存，收支文件暂未刷新，页面将按主表重算。')}
          }
          const db = readDatabase(csvPath);
          const backups = listBackups(csvPath);
          sendJson(res, 200, {
            ok: true,
            result,
            energy: readEnergy(csvPath, db.rows, pinnedToday || undefined, profile),
            sleepSessions: readSleepSessions(csvPath),
            rows: db.rows,
            backupCount: backups.length,
            latestBackup: backups[0] || null,
          });
        } catch (err) {
          const msg = err?.message || "写入失败";
          const status = msg.includes("正在被其他进程写入") || msg.includes("打开占用") ? 409 : 400;
          sendJson(res, status, { ok: false, error: msg });
        }
        return;
      }

      sendJson(res, 404, { error: "接口不存在" });
    } catch (err) {
      sendJson(res, 500, { error: err?.message || "服务器内部错误" });
    }
  });

  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const port = Number(getArg("--port") || 4318);
  const csvPath = getArg("--csv") ? path.resolve(getArg("--csv")) : CSV_PATH;
  const profilePath = getArg("--profile") ? path.resolve(getArg("--profile")) : "";
  const todayOverride = getArg("--today") || "";
  const shouldOpen = args.includes("--open");

  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    console.error(`端口无效: ${port}（请使用 1024–65535）`);
    process.exit(1);
  }
  if (todayOverride && !isValidDateStr(todayOverride)) {
    console.error(`日期无效: ${todayOverride}（请使用 YYYY-MM-DD）`);
    process.exit(1);
  }

  const server = createGuiServer({ port, csvPath, profilePath, todayOverride });
  server.on("error", async (err) => {
    if (err.code === "EADDRINUSE") {
      if (shouldOpen && !getArg("--csv")) {
        const url = "http://127.0.0.1:" + port;
        try {
          const response = await fetch(url + "/api/data", {redirect:"error", signal:AbortSignal.timeout(2500)});
          const data = await response.json();
          if (data.appVersion === APP_VERSION && data.csvName === path.basename(CSV_PATH) && Array.isArray(data.energy?.rows)) {
            openBrowser(url);
            return;
          }
        } catch {
          // 端口可能由其他程序占用，沿用原提示。
        }
      }
      console.error(`端口 ${port} 已被占用（可能已在后台运行录入界面）。请直接访问 http://127.0.0.1:${port} 或改用 --port 参数。`);
    } else {
      console.error(`启动失败: ${err.message}`);
    }
    process.exit(1);
  });

  server.listen(port, "127.0.0.1", () => {
    const url = `http://127.0.0.1:${port}`;
    console.log("==================================================");
    console.log(`本地健康数据录入界面已启动: ${url}`);
    console.log(`数据文件: ${csvPath} (Schema v${SCHEMA_VERSION})`);
    console.log(`档案配置: ${path.basename(resolveProfilePath(profilePath) || "内置默认")}`);
    console.log("提示: 仅限本机访问；关闭此窗口即停止服务。");
    console.log("==================================================");
    if (shouldOpen) openBrowser(url);
  });
}
