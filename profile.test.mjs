import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadProfile, normalizeProfile, toClientProfile } from "./profile.mjs";

test("档案配置合并默认值并校验区间", () => {
  const profile = normalizeProfile({
    body: { heightCm: 180, assessmentRangeKg: [70, 75] },
    nutrition: { proteinTargetG: 130 },
  });
  assert.equal(profile.body.heightCm, 180);
  assert.equal(profile.body.referenceMassKg, 72);
  assert.deepEqual(profile.body.assessmentRangeKg, [70, 75]);
  assert.equal(profile.nutrition.proteinTargetG, 130);
  assert.equal(profile.activity.baselineSteps, 7000);
});

test("档案配置拒绝倒置区间、未知字段与非法版本", () => {
  assert.throws(
    () => normalizeProfile({ body: { assessmentRangeKg: [75, 70] } }),
    /下限不能大于上限/
  );
  assert.throws(() => normalizeProfile({ unknown: true }), /未知字段/);
  assert.throws(() => normalizeProfile({ version: 2 }), /版本不受支持/);
});

test("从临时文件读取档案并向浏览器隐藏本地集成路径", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "profile-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "profile.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      body: { heightCm: 172 },
      xunji: { bodyKeyDoc: "C:/example/private/body.md" },
    })
  );
  const profile = loadProfile({ profilePath: file });
  assert.equal(profile.body.heightCm, 172);
  assert.equal(profile.xunji.bodyKeyDoc, "C:/example/private/body.md");
  const client = toClientProfile(profile);
  assert.equal(client.xunji, undefined);
  assert.equal(client.body.heightCm, 172);
});
