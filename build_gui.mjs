/**
 * 身体日志单文件离线前端构建脚本（零外部依赖）。
 * 源码拆分为 src/template.html、src/styles.css 与 src/app-*.js，
 * 运行本脚本拼装为单文件离线 gui.html，同时校验内联 JS 语法与静态 HTML id 唯一性。
 *
 * 用法：
 *   node build_gui.mjs           # 重新生成 gui.html
 *   node build_gui.mjs --check   # 仅校验 gui.html 与 src/ 一致且无语法/ID 异常
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(__dirname, "src");
const OUT_PATH = path.join(__dirname, "gui.html");
const JS_PARTS = ["app-core.js", "app-body3d.js", "app-charts.js", "app-pages.js"];

function readNorm(file) {
  return fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
}

export function assembleGui(srcDir = SRC_DIR) {
  const template = readNorm(path.join(srcDir, "template.html"));
  const css = readNorm(path.join(srcDir, "styles.css")).replace(/\n$/, "");
  const js = JS_PARTS.map((name) => readNorm(path.join(srcDir, name)).replace(/\n$/, "")).join("\n");
  if (!template.includes("/*__INLINE_CSS__*/") || !template.includes("/*__INLINE_JS__*/")) {
    throw new Error("src/template.html 缺少 /*__INLINE_CSS__*/ 或 /*__INLINE_JS__*/ 占位符");
  }
  const html = template
    .replace("/*__INLINE_CSS__*/", () => css)
    .replace("/*__INLINE_JS__*/", () => js);
  return { html, css, js };
}

export function validateGui({ html, js }) {
  // 1. 静态 HTML id 唯一性检查（仅扫描 <script> 之前的静态模板段）
  const scriptIndex = html.indexOf('<script type="module">');
  const markup = scriptIndex >= 0 ? html.slice(0, scriptIndex) : html;
  const seen = new Map();
  const duplicates = [];
  for (const match of markup.matchAll(/\bid="([^"]+)"/g)) {
    const id = match[1];
    seen.set(id, (seen.get(id) || 0) + 1);
    if (seen.get(id) === 2) duplicates.push(id);
  }
  if (duplicates.length) {
    throw new Error(`发现重复静态 HTML id: ${duplicates.join(", ")}`);
  }

  // 2. 内联 ESM JS 语法校验
  const tmpFile = path.join(os.tmpdir(), `fitness-gui-check-${process.pid}-${Date.now()}.mjs`);
  try {
    fs.writeFileSync(tmpFile, js, "utf8");
    const check = spawnSync(process.execPath, ["--check", tmpFile], { encoding: "utf8" });
    if (check.status !== 0) {
      throw new Error(`内联 JS 语法错误:\n${check.stderr || check.stdout}`);
    }
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const checkOnly = process.argv.includes("--check");
  try {
    const built = assembleGui(SRC_DIR);
    validateGui(built);
    if (checkOnly) {
      const current = readNorm(OUT_PATH);
      if (current !== built.html) {
        console.error("gui.html 与 src/ 源码不一致，请运行 `node build_gui.mjs` 重新生成。");
        process.exit(1);
      }
      console.log(`BUILD_CHECK_OK bytes=${Buffer.byteLength(built.html, "utf8")} parts=${JS_PARTS.length}`);
    } else {
      const tmp = OUT_PATH + "." + process.pid + ".tmp";
      fs.writeFileSync(tmp, built.html, { encoding: "utf8", flush: true });
      fs.renameSync(tmp, OUT_PATH);
      console.log(`BUILT_OK gui.html bytes=${Buffer.byteLength(built.html, "utf8")} parts=${JS_PARTS.length}`);
    }
  } catch (err) {
    console.error("构建失败:", err.message);
    process.exit(1);
  }
}
