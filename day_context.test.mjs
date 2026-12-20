import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DAY_CONTEXT_VERSION,
  fileFor,
  readDayContext,
  saveDayContext,
} from "./day_context.mjs";

function tempCsv(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "day-context-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "health_metrics.csv");
}

test("情境标签保存、称重排除、版本冲突与清空", (t) => {
  const csv = tempCsv(t);
  const first = saveDayContext(
    csv,
    {
      date: "2025-12-20",
      weighing: "clothed",
      tags: ["travel", "rest_day", "travel"],
      excludeWeight: true,
      note: "穿长裤称重",
    },
    { now: new Date("2025-12-20T01:00:00Z") }
  );
  assert.equal(first.ok, true);
  assert.equal(first.version, 1);
  const stored = readDayContext(csv);
  assert.equal(stored.version, DAY_CONTEXT_VERSION);
  assert.deepEqual(stored.days["2025-12-20"].tags, ["travel", "rest_day"]);
  assert.equal(stored.days["2025-12-20"].excludeWeight, true);

  assert.throws(
    () =>
      saveDayContext(csv, {
        date: "2025-12-20",
        version: 0,
        weighing: "standard",
        tags: [],
      }),
    /其他窗口更新/
  );
  const cleared = saveDayContext(csv, {
    date: "2025-12-20",
    version: 1,
    weighing: "",
    tags: [],
    excludeWeight: false,
    note: "",
  });
  assert.equal(cleared.version, 0);
  assert.equal(readDayContext(csv).days["2025-12-20"], undefined);
  assert.ok(fs.existsSync(fileFor(csv) + ".bak"));
});

test("拒绝未知标签与非法日期", (t) => {
  const csv = tempCsv(t);
  assert.throws(
    () => saveDayContext(csv, { date: "2025-13-01", tags: [] }),
    /日期格式/
  );
  assert.throws(
    () =>
      saveDayContext(csv, {
        date: "2025-12-20",
        tags: ["not-a-tag"],
      }),
    /未知标签/
  );
});
