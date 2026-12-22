import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { readFoodRefs, saveFoodRef, foodRefsFileFor } from "./food_refs.mjs";
import { importNutrition, mealBreakdown } from "./nutrition.mjs";

test("自定义食材标签保存、乐观锁、删除与优先覆盖 nutrition 估算", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "food-refs-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const csv = path.join(dir, "health_metrics.csv");

  const empty = readFoodRefs(csv);
  assert.equal(empty.revision, 0);
  assert.deepEqual(empty.items, {});

  // 保存一个带热量双匹配的自定义食品和一个无热量限制的自定义食品
  const r1 = saveFoodRef(csv, {
    version: 0,
    name: "测试燕麦脆",
    fiber: 8.5,
    sodium: 180,
    cal: [410, 420],
    source: "实拍包装",
    note: "每份 30 g",
  });
  assert.equal(r1.changed, true);
  assert.equal(r1.foodRefs.revision, 1);
  assert.ok(fs.existsSync(foodRefsFileFor(csv)));

  // 乐观锁冲突
  assert.throws(
    () => saveFoodRef(csv, { version: 0, name: "测试酸奶", sodium: 55 }),
    (err) => err.code === "ECONFLICT"
  );

  // 保存第二个无热量限制食品
  const r2 = saveFoodRef(csv, {
    version: 1,
    name: "测试希腊酸奶",
    fiber: 0,
    sodium: 60,
    source: "包装标签",
  });
  assert.equal(r2.foodRefs.revision, 2);

  // importNutrition 优先使用自定义表（并校验 cal 匹配）
  const date = "2026-12-22";
  const records = [
    { name: "测试燕麦脆", amount: 50, unit: "g", ntr: { cal: 420 } },
    { name: "测试希腊酸奶", amount: 100, unit: "g", ntr: { cal: 110 } },
  ];
  const imported = importNutrition(csv, [{ date, item_count: 2, foods: { records } }]).days[date];
  assert.equal(imported.auto.fiber.value, 4.3);
  assert.equal(imported.auto.sodium.value, 150);
  assert.equal(imported.auto.sodium.source, "估算");

  // 热量不匹配时留缺
  records[0].ntr.cal = 300;
  const mismatch = importNutrition(csv, [{ date: "2026-12-23", item_count: 2, foods: { records } }]).days["2026-12-23"];
  assert.equal(mismatch.auto.sodium.value, 60);
  assert.equal(mismatch.auto.sodium.source, "部分小计");
  assert.deepEqual(mismatch.auto.sodium.missing, ["测试燕麦脆"]);

  // mealBreakdown 命中无 cal 限制的自定义标签，跳过有 cal 限制项
  const mb = mealBreakdown(
    {
      confirmedMeals: {
        morning: {
          items: [
            { name: "测试希腊酸奶", amount: 100, unit: "g" },
            { name: "测试燕麦脆", amount: 50, unit: "g" },
          ],
          totals: { cal: 320, protein: 12 },
        },
      },
    },
    readFoodRefs(csv)
  );
  assert.equal(mb.morning.sodium, 60);
  assert.equal(mb.morning.sodiumMatched, 1);
  assert.equal(mb.morning.sodiumPartial, true);

  // 删除条目
  const r3 = saveFoodRef(csv, { version: 2, name: "测试燕麦脆", remove: true });
  assert.equal(r3.changed, true);
  assert.equal(r3.foodRefs.revision, 3);
  assert.equal(r3.foodRefs.items["测试燕麦脆"], undefined);
});
