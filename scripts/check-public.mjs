/**
 * 公共仓库脱敏与文件边界检查。
 * 在提交或推送前运行：node scripts/check-public.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(process.argv.includes('--root') ? process.argv[process.argv.indexOf('--root') + 1] : process.cwd());
const TEXT_EXTENSIONS = new Set(['.md', '.mjs', '.js', '.css', '.html', '.json', '.yml', '.yaml', '.bat', '.txt', '.gitignore', '.example']);
const DATA_FILES = new Set([
  'health_metrics.csv',
  'energy_balance.csv',
  'nutrition.json',
  'food_refs.json',
  'daily_scores.json',
  'sleep_sessions.json',
  'watch_workouts.json',
  'watch_metrics.json',
  'body_measurements.json',
  'activity_hourly.csv',
  'energy_time_overrides.json',
  'goals.json',
  'day_context.json',
]);
const ALLOWED_ROOT_JSON = new Set(['profile.example.json', 'food_refs.example.json']);
const FORBIDDEN_PATTERNS = [
  { label: '本地用户目录路径', re: /(?:[A-Za-z]:[\\/]+Users[\\/]+|\/Users\/[^/\s]+\/)/i },
  { label: '疑似 GitHub 令牌', re: /gh[pousr]_[A-Za-z0-9]{20,}/ },
  { label: '疑似 OpenAI 令牌', re: /sk-[A-Za-z0-9]{20,}/ },
  { label: '疑似 Google API 令牌', re: /AIza[0-9A-Za-z_-]{20,}/ },
  { label: '疑似 Xunji 身体数据令牌', re: /xjbody_[A-Za-z0-9_]{12,}/ },
  { label: '疑似实际 Bearer 令牌', re: /Bearer\s+[A-Za-z0-9_-]{24,}/ },
  { label: '本地技能密钥目录引用', re: /xunji-fitness[\\/]+references/i },
  { label: '个人上下文文件名', re: new RegExp(['xunji', 'fitness', 'context'].join('-'), 'i') },
  { label: '私人本地用户名', re: new RegExp(['jin', 'feng', 'yun'].join(''), 'i') },
];

function gitFiles() {
  try {
    const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return output.split('\0').filter(Boolean).map((file) => file.replaceAll('\\', '/'));
  } catch {
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['.git', 'node_modules', '.demo-data'].includes(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else files.push(path.relative(root, full).replaceAll('\\', '/'));
      }
    };
    walk(root);
    return files;
  }
}

function isTextFile(file) {
  if (path.basename(file) === '.gitignore') return true;
  return TEXT_EXTENSIONS.has(path.extname(file).toLowerCase());
}

function lineOf(text, index) {
  return text.slice(0, index).split(/\r?\n/).length;
}

const violations = [];
const files = gitFiles().sort();
for (const file of files) {
  const full = path.join(root, file);
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) continue;
  const base = path.basename(file);
  const ext = path.extname(file).toLowerCase();
  const inDemo = file.startsWith('demo-data/');

  if (base === 'profile.json' || /^\.env(?:\.|$)/i.test(base)) {
    violations.push(`${file}: 私人配置或环境文件不能进入公共仓库`);
  }
  if (/\.(?:bak|lock|tmp|png|jpe?g|webp|gif|pdf|sqlite3?)$/i.test(base)) {
    violations.push(`${file}: 备份、锁、截图、PDF 或数据库文件不能进入公共仓库`);
  }
  if (!inDemo && DATA_FILES.has(base)) {
    violations.push(`${file}: 真实数据文件必须留在本地或 .gitignore 中`);
  }
  if (!inDemo && ext === '.csv') {
    violations.push(`${file}: CSV 数据只能放在 demo-data/ 合成示例目录`);
  }
  if (!inDemo && ext === '.json' && !ALLOWED_ROOT_JSON.has(base)) {
    violations.push(`${file}: JSON 数据只能保留 profile.example.json 或 demo-data/ 合成示例`);
  }
  if (!inDemo && /^(backups|outputs|snapshots)\//i.test(file)) {
    violations.push(`${file}: 备份或输出目录不能进入公共仓库`);
  }
  if (!isTextFile(file)) continue;
  const text = fs.readFileSync(full, 'utf8');
  for (const { label, re } of FORBIDDEN_PATTERNS) {
    const match = re.exec(text);
    if (match) violations.push(`${file}:${lineOf(text, match.index)} 命中${label}`);
  }
  if (inDemo && base === 'health_metrics.csv' && !text.includes('合成演示数据')) {
    violations.push(`${file}: 合成示例数据必须带“合成演示数据”标记`);
  }
}

if (!files.includes('demo-data/health_metrics.csv')) {
  violations.push('缺少 demo-data/health_metrics.csv 合成示例数据');
}
if (!files.includes('profile.example.json')) {
  violations.push('缺少 profile.example.json 通用示例配置');
}
if (!files.includes('.gitignore')) {
  violations.push('缺少 .gitignore');
}

if (violations.length) {
  console.error(`公共仓库检查失败，共 ${violations.length} 项：`);
  for (const item of violations) console.error(`- ${item}`);
  process.exit(1);
}

console.log(JSON.stringify({ ok: true, scannedFiles: files.length, root }, null, 2));
