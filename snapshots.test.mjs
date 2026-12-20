import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createSnapshot,
  listSnapshots,
  restoreSnapshot,
  snapshotsDirFor,
} from "./snapshots.mjs";

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "snapshots-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const csv = path.join(dir, "health_metrics.csv");
  fs.writeFileSync(csv, "date,weight_kg,notes\n2025-12-19,72.4,ok\n", "utf8");
  fs.writeFileSync(path.join(dir, "nutrition.json"), JSON.stringify({ days: {} }), "utf8");
  fs.writeFileSync(path.join(dir, "profile.json"), '{"secret":"local"}', "utf8");
  return { dir, csv };
}

test("快照创建、列表、恢复与恢复前自动快照", (t) => {
  const { dir, csv } = setup(t);
  const created = createSnapshot(csv, {
    label: "Before Test",
    now: new Date("2025-12-20T04:05:06.000Z"),
  });
  assert.equal(created.name, "20251220-040506-before-test");
  assert.equal(created.hasHealth, true);
  assert.equal(created.files.some((item) => item.name === "profile.json"), false);
  const list = listSnapshots(csv);
  assert.equal(list.length, 1);
  assert.equal(list[0].label, "before-test");

  fs.writeFileSync(csv, "date,weight_kg,notes\n2025-12-20,70.8,changed\n", "utf8");
  fs.writeFileSync(path.join(dir, "nutrition.json"), '{"days":{"x":1}}', "utf8");
  const restored = restoreSnapshot(csv, created.name, {
    now: new Date("2025-12-20T05:00:00.000Z"),
  });
  assert.equal(restored.ok, true);
  assert.match(restored.safetySnapshot, /pre-restore$/);
  assert.match(fs.readFileSync(csv, "utf8"), /2025-12-19/);
  assert.equal(fs.readFileSync(path.join(dir, "nutrition.json"), "utf8"), '{"days":{}}');
  const after = listSnapshots(csv);
  assert.equal(after.length, 2);
  assert.ok(fs.readdirSync(snapshotsDirFor(csv)).includes(restored.safetySnapshot));
});

test("损坏快照校验失败且不覆盖当前数据", (t) => {
  const { csv } = setup(t);
  const created = createSnapshot(csv);
  const tampered = path.join(snapshotsDirFor(csv), created.name, "health_metrics.csv");
  fs.writeFileSync(tampered, "date,weight_kg,notes\n2025-12-19,99.9,bad\n", "utf8");
  const original = fs.readFileSync(csv, "utf8");
  assert.throws(() => restoreSnapshot(csv, created.name), /校验失败|大小不一致/);
  assert.equal(fs.readFileSync(csv, "utf8"), original);
  assert.equal(listSnapshots(csv).length, 1);
});
