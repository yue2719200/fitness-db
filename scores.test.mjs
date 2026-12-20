import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  SCORE_VERSION,
  computeOverall,
  normalizeScore,
  readScores,
  saveScore,
} from "./scores.mjs";

const base = {
  date: "2025-06-10",
  confidence: "high",
  dimensions: {
    diet: { score: 90, summary: "蛋白质达标。", evidence: ["摄入 2100 kcal"] },
    training: { score: 80, summary: "完成全身训练。", evidence: ["18 正式组"] },
    recovery: { score: 70, summary: "睡眠记录不完整。", evidence: [] },
    activity: { score: 60, summary: "步数接近基线。", evidence: ["8000 步"] },
  },
  summary: "整体稳定，恢复记录不足。",
  highlights: ["蛋白质达标"],
  watchouts: ["睡眠缺失"],
  dataGaps: ["夜间睡眠未记录"],
};

function tempCsv(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scores-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "health_metrics.csv");
}

test("综合分按固定权重计算并覆盖 AI 传入总分", () => {
  const record = normalizeScore(
    { ...base, overall: 1 },
    new Date("2025-06-11T00:50:00.000Z")
  );
  assert.equal(record.overall, 78);
  assert.deepEqual(record.includedDimensions, ["diet", "training", "recovery", "activity"]);
  assert.equal(record.generatedAt, "2025-06-11T00:50:00.000Z");
});

test("缺失分项不按零分处理，综合分自动重新归一化", () => {
  const record = normalizeScore({
    ...base,
    dimensions: {
      diet: { score: 80, summary: "饮食稳定。", evidence: [] },
      training: { score: 60, summary: "训练完成。", evidence: [] },
      recovery: { score: null, summary: "忽略", evidence: [] },
      activity: null,
    },
  });
  assert.deepEqual(Object.keys(record.dimensions), ["diet", "training"]);
  assert.equal(record.overall, 72);
  assert.deepEqual(computeOverall(record.dimensions).included, ["diet", "training"]);
});

test("拒绝无效分数、未知分项、过长文本和空分项", () => {
  assert.throws(
    () =>
      normalizeScore({
        ...base,
        dimensions: { diet: { score: 85.5, summary: "非整数", evidence: [] } },
      }),
    /整数/
  );
  assert.throws(
    () =>
      normalizeScore({
        ...base,
        dimensions: { diet: { score: 101, summary: "超限", evidence: [] } },
      }),
    /0–100/
  );
  assert.throws(
    () => normalizeScore({ ...base, dimensions: { sleep: { score: 80, summary: "未知" } } }),
    /未知评分分项/
  );
  assert.throws(
    () =>
      normalizeScore({
        ...base,
        dimensions: { diet: { score: 80, summary: "x".repeat(181), evidence: [] } },
      }),
    /不能超过/
  );
  assert.throws(
    () =>
      normalizeScore({
        ...base,
        dimensions: { diet: { score: null, summary: "空", evidence: [] } },
      }),
    /至少需要一个/
  );
});

test("独立保存、回读、同日覆盖备份与损坏文件降级", (t) => {
  const csv = tempCsv(t);
  const first = saveScore(csv, base, { now: new Date("2025-06-11T00:50:00.000Z") });
  assert.equal(first.ok, true);
  assert.equal(first.overall, 78);
  let stored = readScores(csv);
  assert.equal(stored.version, SCORE_VERSION);
  assert.equal(stored.days["2025-06-10"].overall, 78);
  assert.equal(stored.days["2025-06-10"].dimensions.diet.evidence[0], "摄入 2100 kcal");
  assert.equal(fs.existsSync(csv), false);

  const second = saveScore(
    csv,
    {
      ...base,
      dimensions: {
        ...base.dimensions,
        diet: { score: 95, summary: "更新后的饮食点评。", evidence: [] },
      },
    },
    { now: new Date("2025-06-11T01:00:00.000Z") }
  );
  assert.equal(second.overall, 80);
  const file = path.join(path.dirname(csv), "daily_scores.json");
  assert.ok(fs.existsSync(file + ".bak"));
  stored = readScores(csv);
  assert.equal(stored.days["2025-06-10"].dimensions.diet.score, 95);
  assert.equal(stored.updated, "2025-06-11T01:00:00.000Z");

  fs.writeFileSync(file, "{broken");
  const broken = readScores(csv);
  assert.match(broken.error, /评分文件异常/);
  assert.deepEqual(broken.days, {});
});

test("评分文件锁生效", (t) => {
  const csv = tempCsv(t);
  const lock = path.join(path.dirname(csv), "daily_scores.json.lock");
  fs.writeFileSync(lock, "locked");
  assert.throws(() => saveScore(csv, base), /EEXIST/);
  fs.rmSync(lock, { force: true });
});
