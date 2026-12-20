/**
 * 把合成演示数据复制到被 .gitignore 忽略的 .demo-data/，供本地演示服务使用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'demo-data');
const target = path.join(root, '.demo-data');

if (!fs.existsSync(source)) {
  console.error('未找到 demo-data/，请先运行 node scripts/generate-demo-data.mjs');
  process.exit(1);
}
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });
for (const entry of fs.readdirSync(source)) {
  const from = path.join(source, entry);
  if (fs.statSync(from).isFile()) fs.copyFileSync(from, path.join(target, entry));
}
console.log(JSON.stringify({ ok: true, source: 'demo-data', target: '.demo-data', files: fs.readdirSync(target).sort() }, null, 2));
