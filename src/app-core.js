const MEASURE_FIELDS = ["waist_navel_cm", "shoulder_cm", "chest_cm", "arm_flexed_cm", "thigh_cm"];
const SYNCED_GIRTHS = [
  { key: "neck_cm", label: "颈围" },
  { key: "hip_cm", label: "臀围" },
  { key: "shoulder_width_cm", label: "肩宽" },
  { key: "arm_left_cm", label: "左臂围" },
  { key: "arm_right_cm", label: "右臂围" },
  { key: "forearm_left_cm", label: "左小臂围" },
  { key: "forearm_right_cm", label: "右小臂围" },
  { key: "thigh_left_cm", label: "左腿围" },
  { key: "thigh_right_cm", label: "右腿围" },
  { key: "calf_left_cm", label: "左小腿围" },
  { key: "calf_right_cm", label: "右小腿围" },
];
const SYNCED_GIRTH_LABELS = Object.fromEntries(SYNCED_GIRTHS.map((item) => [item.key, item.label]));
const SLEEP_FIELDS = [
  "sleep_score", "sleep_start", "sleep_end",
  "sleep_total_min", "sleep_actual_min", "sleep_latency_min", "sleep_awake_min",
  "sleep_rem_min", "sleep_light_min", "sleep_deep_min",
  "sleep_spo2_avg_pct", "sleep_skin_temp_diff_c", "sleep_hr_avg_bpm", "sleep_resp_avg"
];
const ACTIVITY_FIELDS = ["steps", "active_min", "active_km", "watch_active_kcal", "watch_total_kcal"];
const S400_FIELDS = [
  "s400_bmi", "s400_score", "s400_fat_kg", "s400_lbm_kg",
  "s400_muscle_kg", "s400_muscle_pct", "s400_skeletal_muscle_kg",
  "s400_water_kg", "s400_water_pct", "s400_protein_kg", "s400_protein_pct",
  "s400_bone_kg", "s400_visceral_fat", "s400_bmr_kcal", "s400_whr", "s400_body_type"
];
const QUICK_FIELDS = ["weight_kg", "bodyfat_pct", "resting_hr_bpm", "energy_subjective", "hunger_subjective", "notes"];
const SEG_LABELS = {
  energy_subjective: ["很累", "偏累", "正常", "充沛", "极佳"],
  hunger_subjective: ["无感", "微饿", "正常", "明显", "强烈"],
};
const SLEEP_KIND_LABELS = { night: "主睡", nap: "午睡", other: "其他补觉" };
const WEIGHING_OPTIONS = [
  ["", "未标记"], ["standard", "标准晨起"], ["clothed", "穿衣服"],
  ["post_meal", "餐后/饮水后"], ["different_scale", "不同秤"],
  ["travel", "旅行环境"], ["unknown", "条件不明"],
];
const CONTEXT_TAGS = [
  ["deload", "减载"], ["illness", "生病"], ["travel", "旅行"],
  ["eating_out", "外食"], ["high_sodium", "高钠"], ["poor_sleep", "睡眠差"],
  ["tennis_match", "网球比赛"], ["rest_day", "计划休息"], ["missed_log", "漏记"],
  ["stress", "高压力"], ["supplement", "补剂"], ["other", "其他"],
];
const PHASE_TYPES = [
  ["cut", "减脂"], ["maintain", "维持"], ["gain", "增肌"],
  ["recomp", "重组"], ["deload", "减载"], ["custom", "自定义"],
];
let sleepSessions = { days: {} };
let scores = { version: 1, updated: null, days: {} };
let watchMetrics = {days:{}};
let foodRefs = { version: 1, revision: 0, updated: null, items: {} };
let watchWorkouts = { version: 1, updated: null, days: {} };
let measurements = { version: 1, updated: null, days: {} };
let goals = { version: 1, revision: 0, updated: null, phases: [] };
let dayContext = { version: 1, updated: null, days: {} };
let insights = {};
let dataSnapshots = [];
let sleepEditingId = null;
let sleepEditingSource = "manual";
let sleepSaving = false;
let profile = {
  body: { heightCm: 175, referenceMassKg: 72, assessmentRangeKg: [68, 72] },
  nutrition: { proteinTargetG: 120, trainingDayCalories: [2200, 2400], restDayCalories: [1900, 2100] },
  activity: { baselineSteps: 7000, sleepTargetMin: 420 },
  energy: { maintenanceKcal: 2400, averageTrainingKcal: 100, averageTennisKcal: 50, stepsKcalPer1000: 30, fallbackMassKg: 72, tennisMet: 5.8 }
};

let state = {
  schemaVersion: "",
  today: "",
  csvName: "",
  fieldSpecs: {},
  columns: [],
  extraColumns: [],
  rowsByDate: new Map(),
  currentDate: "",
  originalRow: {},
  clearSet: new Set(),
  segValues: { energy_subjective: "", hunger_subjective: "" },
  built: false,
};

const $ = (id) => document.getElementById(id);

function shiftDate(dateStr, delta) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function fmtMin(minStr) {
  if (!minStr && minStr !== 0) return "—";
  const n = Number(minStr);
  if (!Number.isFinite(n)) return minStr;
  return `${Math.floor(n / 60)}h${String(n % 60).padStart(2, "0")}m`;
}

function showBanner(type, text) {
  const el = $("banner");
  if (!text) { el.className = "banner"; el.textContent = ""; return; }
  el.className = `banner show ${type}`;
  el.textContent = text;
  if (el.getBoundingClientRect().top < 0) el.scrollIntoView({block:"start"});
}

function makeFieldEl(field, container) {
  const spec = state.fieldSpecs[field];
  const isNote = field === "notes";
  const unit = spec.unit ? `<span class="unit">${spec.unit}</span>` : "";
  container.innerHTML = `
    <label for="f_${field}">
      <span class="lbl-main"><span class="dot-saved" id="d_${field}" style="display:none" title="已入库"></span>${spec.label}</span>
      ${unit}
    </label>
    ${isNote
      ? `<textarea id="f_${field}" maxlength="${spec.maxLen || 1000}" placeholder="记录客观现象，如晚练感受、睡眠中断、聚餐等"></textarea>`
      : `<input id="f_${field}" type="${spec.type === "time" ? "time" : spec.type === "text" ? "text" : "number"}" ${spec.type === "int" ? 'step="1"' : spec.type === "number" ? 'step="any"' : ""} ${spec.min !== undefined ? `min="${spec.min}"` : ""} ${spec.max !== undefined ? `max="${spec.max}"` : ""} placeholder="${spec.type === "text" ? "如 健康型" : spec.min !== undefined ? `${spec.min}–${spec.max}` : ""}" />`
    }
    <div class="meta-hint" id="h_${field}"></div>
  `;
  const input = $(`f_${field}`);
  input.addEventListener("input", () => {
    if (input.value.trim() !== "") state.clearSet.delete(field);
    updateFieldVisual(field);
    updateDirtyState();
    if (SLEEP_FIELDS.includes(field)) updateSleepLive();
  });
}

function makeSegEl(field, container) {
  const spec = state.fieldSpecs[field];
  const labels = SEG_LABELS[field];
  container.innerHTML = `
    <label>
      <span class="lbl-main"><span class="dot-saved" id="d_${field}" style="display:none" title="已入库"></span>${spec.label}</span>
      <span class="unit">再点取消</span>
    </label>
    <div class="seg" id="seg_${field}">
      ${[1,2,3,4,5].map((n, i) => `<button type="button" data-val="${n}">${n}<span>${labels[i]}</span></button>`).join("")}
    </div>
    <div class="meta-hint" id="h_${field}"></div>
  `;
  container.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      const v = btn.dataset.val;
      if (state.segValues[field] === v) {
        state.segValues[field] = "";
      } else {
        state.segValues[field] = v;
        state.clearSet.delete(field);
      }
      updateSegVisual(field);
      updateDirtyState();
    });
  });
}

function buildFormOnce() {
  if (state.built) return;
  document.querySelectorAll("[data-field]").forEach((el) => makeFieldEl(el.dataset.field, el));
  document.querySelectorAll("[data-seg]").forEach((el) => makeSegEl(el.dataset.seg, el));
  const mountGrid = (id, list) => {
    const g = $(id);
    g.innerHTML = "";
    for (const f of list) {
      const div = document.createElement("div");
      div.className = "field";
      g.appendChild(div);
      makeFieldEl(f, div);
    }
  };
  mountGrid("gridMeasure", MEASURE_FIELDS);
  mountGrid("gridActivity", ACTIVITY_FIELDS);
  mountGrid("gridS400", S400_FIELDS);
  setupSleepEditor();
  setupContextEditor();

  $("f_prev_day_steps").addEventListener("input", () => {
    updatePrevStepsHint();
    updateDirtyState();
  });
  $("chkAppendNotes").addEventListener("change", (e) => {
    const input = $("f_notes");
    const orig = state.originalRow.notes ?? "";
    if (e.target.checked) {
      state.clearSet.delete("notes");
      input.value = appendText();
      input.placeholder = orig ? "输入要追加的新备注（保存时将自动拼在原备注后）" : "输入备注内容";
    } else {
      if (orig) input.value = appendText() ? orig + "；" + appendText() : orig;
      input.placeholder = "记录客观现象，如晚练感受、睡眠中断、聚餐等";
    }
    updateFieldVisual("notes");
    updateDirtyState();
  });
  state.built = true;
}

function updateFieldVisual(field) {
  const input = $(`f_${field}`);
  if (!input) return;
  const orig = state.originalRow[field] ?? "";
  const cur = input.value.trim();
  const dot = $(`d_${field}`);
  const hint = $(`h_${field}`);
  if (dot) dot.style.display = orig !== "" ? "inline-block" : "none";

  const isClear = state.clearSet.has(field);
  input.classList.toggle("marked-clear", isClear);
  const isDirty = isClear || (cur !== "" && fieldChanged(field,cur,orig));
  input.classList.toggle("dirty", !isClear && isDirty);

  hint.className = "meta-hint";
  hint.removeAttribute("title");
  const isAppendNote = field === "notes" && $("chkAppendNotes")?.checked && orig !== "";
  if (isAppendNote) {
    hint.textContent = appendText()
      ? `原备注　${orig}\n追加预览　${orig}；${appendText()}`
      : `当前原备注：${orig}（留空则保持不变）`;
  } else if (isClear) {
    hint.classList.add("err");
    hint.innerHTML = `保存时将清空原值（${escapeHtml(orig)}） <button type="button" class="link-btn undo">撤销</button>`;
    hint.querySelector("button").onclick = () => {
      state.clearSet.delete(field);
      input.value = orig;
      updateFieldVisual(field);
      updateDirtyState();
      if (SLEEP_FIELDS.includes(field)) updateSleepLive();
    };
  } else if (orig !== "" && cur === "") {
    hint.classList.add("warn");
    hint.innerHTML = `留空不覆盖原值（${escapeHtml(orig)}） <button type="button" class="link-btn">标记清空</button>`;
    hint.querySelector("button").onclick = () => {
      state.clearSet.add(field);
      updateFieldVisual(field);
      if (SLEEP_FIELDS.includes(field)) updateSleepLive();
      updateDirtyState();
    };
  } else if (orig !== "" && fieldChanged(field,cur,orig)) {
    hint.textContent = `原值：${orig}`;
  } else {
    hint.textContent = "";
    if (MEASURE_FIELDS.includes(field) && input.validity.valid) showPreviousMeasure(field,hint);
  }
}

function updateSegVisual(field) {
  const wrap = $(`seg_${field}`);
  const orig = state.originalRow[field] ?? "";
  const cur = state.segValues[field] ?? "";
  const dot = $(`d_${field}`);
  const hint = $(`h_${field}`);
  if (dot) dot.style.display = orig !== "" ? "inline-block" : "none";

  wrap.classList.toggle("dirty", cur !== "" && cur !== orig);
  wrap.querySelectorAll("button").forEach((b) => {
    b.classList.toggle("active", b.dataset.val === cur);
    b.setAttribute("aria-pressed", String(b.dataset.val === cur));
  });
  const isClear = state.clearSet.has(field);
  wrap.classList.toggle("marked-clear", isClear);
  hint.className = "meta-hint";
  if (isClear) {
    hint.classList.add("err");
    hint.innerHTML = `保存时将清空原值（${escapeHtml(orig)}） <button type="button" class="link-btn undo">撤销</button>`;
    hint.querySelector("button").onclick = () => {
      state.clearSet.delete(field);
      state.segValues[field] = orig;
      updateSegVisual(field);
      updateDirtyState();
    };
  } else if (orig !== "" && cur === "") {
    hint.classList.add("warn");
    hint.innerHTML = `未选不覆盖原值（${escapeHtml(orig)}） <button type="button" class="link-btn">标记清空</button>`;
    hint.querySelector("button").onclick = () => {
      state.clearSet.add(field);
      updateSegVisual(field);
      updateDirtyState();
    };
  } else if (orig !== "" && cur !== orig) {
    hint.textContent = `原值：${orig}`;
  } else {
    hint.textContent = "";
  }
}

function updatePrevStepsHint() {
  const prevD = shiftDate(state.currentDate, -1);
  const prevRow = state.rowsByDate.get(prevD);
  const existing = prevRow?.steps || "";
  const input = $("f_prev_day_steps");
  const cur = input.value.trim();
  const hint = $("h_prev_day_steps");
  input.classList.toggle("dirty", cur !== "" && Number(cur) !== numeric(existing));
  hint.className = "meta-hint";
  hint.textContent = existing
    ? `${prevD} · 已录 ${existing} 步`
    : `${prevD} · 暂无步数`;
}

function sleepEntry(date) {
  return sleepSessions.days?.[date] ?? null;
}

function sleepLegacySession(row) {
  if (!row || !SLEEP_FIELDS.some((field) => String(row[field] ?? "").trim() !== "")) return null;
  return {
    id: "legacy-night", kind: "night", start: row.sleep_start || "", end: row.sleep_end || "",
    score: numeric(row.sleep_score), total_min: numeric(row.sleep_total_min),
    actual_min: numeric(row.sleep_actual_min), latency_min: numeric(row.sleep_latency_min),
    awake_min: numeric(row.sleep_awake_min), rem_min: numeric(row.sleep_rem_min),
    light_min: numeric(row.sleep_light_min), deep_min: numeric(row.sleep_deep_min),
    spo2_avg_pct: numeric(row.sleep_spo2_avg_pct), skin_temp_diff_c: numeric(row.sleep_skin_temp_diff_c),
    hr_avg_bpm: numeric(row.sleep_hr_avg_bpm), resp_avg: numeric(row.sleep_resp_avg), source: "manual",
  };
}

function sleepRowsFor(date) {
  const entry = sleepEntry(date);
  if (Array.isArray(entry?.sessions)) return entry.sessions;
  const legacy = sleepLegacySession(state.rowsByDate.get(date));
  return legacy ? [legacy] : [];
}

function sleepModeLabel(kind) {
  return SLEEP_KIND_LABELS[kind] || "补觉";
}

function sleepValidationParts(values) {
  const { total_min: total, actual_min: actual, awake_min: awake, rem_min: rem, light_min: light, deep_min: deep } = values;
  const parts = [];
  if (total !== null) parts.push(`总窗口 <strong>${fmtMin(total)}</strong>`);
  if (actual !== null) parts.push(`实睡 <strong>${fmtMin(actual)}</strong>`);
  if (actual !== null && total !== null && actual > total) {
    parts.push(`<span style="color:var(--err);font-weight:600">错误：实睡大于总窗口</span>`);
  }
  if (rem !== null && light !== null && deep !== null) {
    const sum = rem + light + deep;
    const diff = actual !== null ? sum - actual : null;
    const color = diff !== null && Math.abs(diff) > 3 ? "var(--err)" : diff ? "var(--warn)" : "var(--ok)";
    const pct = actual > 0
      ? `（按实睡：REM ${(rem / actual * 100).toFixed(1)}% / 浅 ${(light / actual * 100).toFixed(1)}% / 深 ${(deep / actual * 100).toFixed(1)}%）`
      : "";
    parts.push(`分期之和 <strong>${sum}m</strong>${diff !== null ? ` <span style="color:${color}">(差 ${diff >= 0 ? "+" : ""}${diff}m)</span>` : ""}${pct}`);
  }
  if (actual !== null && awake !== null && total !== null) {
    const diff = actual + awake - total;
    const color = Math.abs(diff) > 3 ? "var(--err)" : diff ? "var(--warn)" : "var(--ok)";
    parts.push(`实睡+清醒 <strong>${actual + awake}m</strong> <span style="color:${color}">(差 ${diff >= 0 ? "+" : ""}${diff}m)</span>`);
  }
  return parts;
}

function updateSleepLive() {
  const sessions = sleepRowsFor(state.currentDate);
  if (!sessions.length) {
    $("sleepLive").innerHTML = "当日暂无睡眠段。点击「添加睡眠段」录入主睡、午睡或补觉。";
    return;
  }
  const sum = (key) => sessions.reduce((total, session) => total + (numeric(session[key]) ?? 0), 0);
  const all = (key) => sessions.every((session) => numeric(session[key]) !== null);
  const total = sum("total_min"), actual = sum("actual_min");
  const parts = [`<strong>${sessions.length} 段</strong>`, `合计总窗口 <strong>${fmtMin(total)}</strong>`, `实睡 <strong>${fmtMin(actual)}</strong>`];
  if (all("awake_min")) parts.push(`清醒 ${fmtMin(sum("awake_min"))}`);
  if (all("rem_min") && all("light_min") && all("deep_min") && actual > 0) {
    parts.push(`REM ${(sum("rem_min") / actual * 100).toFixed(1)}% / 浅睡 ${(sum("light_min") / actual * 100).toFixed(1)}% / 深睡 ${(sum("deep_min") / actual * 100).toFixed(1)}%`);
  }
  $("sleepLive").innerHTML = parts.join(" ｜ ");
}

function sleepStageBar(session) {
  const segments = [
    ["deep_min", "#6353c8"], ["light_min", "#a69af0"], ["rem_min", "#5ea8ed"], ["awake_min", "#eda16d"],
  ];
  if (!segments.every(([key]) => numeric(session[key]) !== null)) return "";
  const denominator = numeric(session.total_min);
  if (!denominator) return "";
  return '<div class="session-bar" aria-hidden="true">' + segments.map(([key, color]) => {
    const width = Math.max(0, Math.min(100, numeric(session[key]) / denominator * 100));
    return `<i style="width:${width.toFixed(1)}%;background:${color}"></i>`;
  }).join("") + "</div>";
}

function renderSleepEditor() {
  const box = $("sleepList");
  if (!box) return;
  if (sleepSessions.error) {
    box.innerHTML = `<div class="sleep-empty">${escapeHtml(sleepSessions.error)}</div>`;
    updateSleepLive();
    return;
  }
  const sessions = sleepRowsFor(state.currentDate);
  $("sleepSummary").textContent = sessions.length ? `${sessions.length} 段睡眠` : "";
  if (!sessions.length) {
    box.innerHTML = '<div class="sleep-empty">当天还没有分段的睡眠记录。</div>';
    updateSleepLive();
    return;
  }
  box.innerHTML = sessions.map((session) => {
    const duration = `${session.start || "—"} – ${session.end || "—"}`;
    const score = numeric(session.score) !== null ? `<span class="pill">评分 ${session.score}</span>` : "";
    const stages = [
      numeric(session.deep_min) !== null ? `深睡 ${numeric(session.deep_min)}m` : "",
      numeric(session.light_min) !== null ? `浅睡 ${numeric(session.light_min)}m` : "",
      numeric(session.rem_min) !== null ? `REM ${numeric(session.rem_min)}m` : "",
      numeric(session.awake_min) !== null ? `清醒 ${numeric(session.awake_min)}m` : "",
    ].filter(Boolean);
    const vitals = [
      numeric(session.spo2_avg_pct) !== null ? `血氧 ${session.spo2_avg_pct}%` : "",
      numeric(session.skin_temp_diff_c) !== null ? `皮温 ${Number(session.skin_temp_diff_c) > 0 ? "+" : ""}${session.skin_temp_diff_c}°C` : "",
      numeric(session.hr_avg_bpm) !== null ? `均心率 ${session.hr_avg_bpm} bpm` : "",
      numeric(session.resp_avg) !== null ? `呼吸 ${session.resp_avg} 次/分` : "",
    ].filter(Boolean);
    return `<article class="sleep-session" data-sleep-id="${escapeHtml(session.id)}">
      <div class="sleep-session-head">
        <strong>${escapeHtml(sleepModeLabel(session.kind))} · ${escapeHtml(duration)}</strong>
        <span class="pill">总窗口 ${fmtMin(session.total_min)}</span>
        <span class="pill">实睡 ${fmtMin(session.actual_min)}</span>
        ${score}
        <div class="session-actions">
          <button type="button" data-sleep-action="edit" title="编辑这段睡眠" aria-label="编辑睡眠">${icon("edit")}</button>
          <button type="button" data-sleep-action="delete" title="删除这段睡眠" aria-label="删除睡眠">${icon("close")}</button>
        </div>
      </div>
      ${sleepStageBar(session)}
      <div class="session-meta">${stages.map(escapeHtml).join("<span>·</span>") || "<span>未填写睡眠分期</span>"}</div>
      ${vitals.length ? `<div class="session-meta">${vitals.map(escapeHtml).join("<span>·</span>")}</div>` : ""}
    </article>`;
  }).join("");
  updateSleepLive();
}

function setupSleepEditor() {
  if ($("sleepDialog").dataset.bound === "1") return;
  $("sleepDialog").dataset.bound = "1";
  $("addSleep").onclick = () => openSleepDialog();
  $("sleepDialogClose").onclick = $("sleepCancel").onclick = () => $("sleepDialog").close();
  $("sleepSessionForm").onsubmit = async (event) => {
    event.preventDefault();
    await submitSleepDialog();
  };
  for (const id of [
    "sl_kind", "sl_start", "sl_end", "sl_score", "sl_total_min", "sl_actual_min",
    "sl_latency_min", "sl_awake_min", "sl_rem_min", "sl_light_min", "sl_deep_min",
    "sl_spo2_avg_pct", "sl_skin_temp_diff_c", "sl_hr_avg_bpm", "sl_resp_avg",
  ]) $(id).addEventListener("input", () => {
    $("sleepError").textContent = "";
    updateSleepDialogLive();
  });
  $("sleepList").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-sleep-action]");
    if (!button || sleepSaving) return;
    const id = button.closest("[data-sleep-id]")?.dataset.sleepId;
    const session = sleepRowsFor(state.currentDate).find((item) => item.id === id);
    if (!session) return;
    if (button.dataset.sleepAction === "edit") {
      openSleepDialog(session);
      return;
    }
    if (!confirm(`确定删除 ${sleepModeLabel(session.kind)} ${session.start}–${session.end} 这段睡眠吗？`)) return;
    const sessions = sleepRowsFor(state.currentDate).filter((item) => item.id !== id);
    try {
      sleepSaving = true;
      await saveSleepRequest(state.currentDate, sleepEntry(state.currentDate)?.version ?? 0, sessions);
      showBanner("ok", "已删除该段睡眠，并重算当日汇总。");
    } catch (err) {
      showBanner("err", err.message);
    } finally {
      sleepSaving = false;
    }
  });
}

function setSleepDialogValue(id, value) {
  $(id).value = value === null || value === undefined ? "" : String(value);
}

function openSleepDialog(session = null) {
  sleepEditingId = session?.id ?? null;
  sleepEditingSource = session?.source ?? "manual";
  const existing = sleepRowsFor(state.currentDate);
  const defaults = session || { kind: existing.some((item) => item.kind === "night") ? "nap" : "night" };
  $("sleepDialogTitleText").textContent = session ? "编辑睡眠段" : "添加睡眠段";
  setSleepDialogValue("sl_kind", defaults.kind || "night");
  for (const [id, key] of [
    ["sl_start", "start"], ["sl_end", "end"], ["sl_score", "score"], ["sl_total_min", "total_min"],
    ["sl_actual_min", "actual_min"], ["sl_latency_min", "latency_min"], ["sl_awake_min", "awake_min"],
    ["sl_rem_min", "rem_min"], ["sl_light_min", "light_min"], ["sl_deep_min", "deep_min"],
    ["sl_spo2_avg_pct", "spo2_avg_pct"], ["sl_skin_temp_diff_c", "skin_temp_diff_c"],
    ["sl_hr_avg_bpm", "hr_avg_bpm"], ["sl_resp_avg", "resp_avg"],
  ]) setSleepDialogValue(id, defaults[key]);
  $("sleepError").textContent = "";
  updateSleepDialogLive();
  $("sleepDialog").showModal();
  $("sl_start").focus();
}

function dialogNumber(id) {
  const raw = $(id).value.trim();
  return raw === "" ? null : Number(raw);
}

function updateSleepDialogLive() {
  const parts = sleepValidationParts({
    total_min: dialogNumber("sl_total_min"), actual_min: dialogNumber("sl_actual_min"),
    awake_min: dialogNumber("sl_awake_min"), rem_min: dialogNumber("sl_rem_min"),
    light_min: dialogNumber("sl_light_min"), deep_min: dialogNumber("sl_deep_min"),
  });
  $("sleepDialogLive").innerHTML = parts.length
    ? parts.join(" ｜ ")
    : "填写总窗口、实睡及分期后将在此自动核对。";
}

function readSleepDialog() {
  if (!$("sleepSessionForm").reportValidity()) return null;
  const required = ["sl_start", "sl_end", "sl_total_min", "sl_actual_min"];
  if (required.some((id) => !$(id).value.trim())) throw Error("请填写完整的起止时间和睡眠分钟数");
  const integer = (id) => {
    const value = dialogNumber(id);
    return value === null ? null : Math.round(value);
  };
  const session = {
    id: sleepEditingId || `sleep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    kind: $("sl_kind").value,
    start: $("sl_start").value,
    end: $("sl_end").value,
    score: integer("sl_score"),
    total_min: integer("sl_total_min"),
    actual_min: integer("sl_actual_min"),
    latency_min: integer("sl_latency_min"),
    awake_min: integer("sl_awake_min"),
    rem_min: integer("sl_rem_min"),
    light_min: integer("sl_light_min"),
    deep_min: integer("sl_deep_min"),
    spo2_avg_pct: dialogNumber("sl_spo2_avg_pct"),
    skin_temp_diff_c: dialogNumber("sl_skin_temp_diff_c"),
    hr_avg_bpm: dialogNumber("sl_hr_avg_bpm"),
    resp_avg: dialogNumber("sl_resp_avg"),
    source: sleepEditingSource,
  };
  if (session.total_min < 1 || session.actual_min < 0) throw Error("总窗口或实睡分钟数无效");
  if (session.actual_min > session.total_min) throw Error("实际睡眠不能大于总窗口");
  if (session.awake_min !== null && Math.abs(session.actual_min + session.awake_min - session.total_min) > 3) {
    throw Error("实际睡眠加清醒与总窗口差超过 3 分钟");
  }
  const stages = [session.rem_min, session.light_min, session.deep_min];
  if (stages.some((value) => value === null) && stages.some((value) => value !== null)) {
    throw Error("REM、浅睡和深睡需要同时填写，或全部留空");
  }
  if (session.rem_min !== null && Math.abs(session.rem_min + session.light_min + session.deep_min - session.actual_min) > 3) {
    throw Error("REM、浅睡和深睡之和与实睡差超过 3 分钟");
  }
  return session;
}

function applySleepSave(data, date) {
  sleepSessions = data.sleepSessions ?? sleepSessions;
  if (data.scores) scores = data.scores;
  if (data.insights) insights = data.insights;
  if (Array.isArray(data.rows)) {
    state.rowsByDate = new Map(data.rows.map((row) => [row.date, row]));
    const saved = state.rowsByDate.get(date);
    if (saved) for (const field of SLEEP_FIELDS) state.originalRow[field] = saved[field] ?? "";
  }
  if (data.energy) energyData = data.energy;
  updateHeaderStats(data.backupCount ?? $("backupCount").textContent.match(/\d+/)?.[0]);
  renderSleepEditor();
  updateSectionCounts(state.originalRow);
  updateDirtyState();
}

function contextOn(date) {
  return dayContext?.days?.[date] ?? null;
}

function meanWeight(list) {
  return mean(list.filter((row) => !contextOn(row.date)?.excludeWeight), "weight_kg");
}

function weighingLabel(key) {
  return WEIGHING_OPTIONS.find(([value]) => value === key)?.[1] || "未标记";
}

function contextTagLabel(key) {
  return CONTEXT_TAGS.find(([value]) => value === key)?.[1] || key;
}

function contextPlainText(date) {
  const ctx = contextOn(date);
  if (!ctx) return "";
  const parts = [];
  if (ctx.weighing) parts.push("称重：" + weighingLabel(ctx.weighing));
  if (ctx.tags?.length) parts.push("标签：" + ctx.tags.map(contextTagLabel).join("、"));
  if (ctx.excludeWeight) parts.push("不纳入 7 日均重");
  if (ctx.note) parts.push("备注：" + ctx.note);
  return parts.join("；");
}

function contextChipHtml(date, empty = "") {
  const ctx = contextOn(date);
  if (!ctx) return empty;
  const chips = [];
  if (ctx.weighing) chips.push(`<span class="context-chip">${escapeHtml(weighingLabel(ctx.weighing))}</span>`);
  for (const tag of ctx.tags ?? []) {
    chips.push(`<span class="context-chip">${escapeHtml(contextTagLabel(tag))}</span>`);
  }
  if (ctx.excludeWeight) chips.push('<span class="context-chip exclude">不入均重</span>');
  if (ctx.note) chips.push(`<span class="context-chip" title="${escapeHtml(ctx.note)}">有备注</span>`);
  return chips.join("") || empty;
}

function setupContextEditor() {
  const select = $("ctxWeighing");
  if (!select || select.options.length) return;
  select.innerHTML = WEIGHING_OPTIONS.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  $("ctxTags").innerHTML = CONTEXT_TAGS.map(([value, label]) =>
    `<label><input type="checkbox" value="${value}">${label}</label>`).join("");
  $("ctxSave").onclick = saveContextFromEditor;
  for (const id of ["ctxWeighing", "ctxExclude", "ctxNote"]) {
    $(id).addEventListener("input", markContextDirty);
    $(id).addEventListener("change", markContextDirty);
  }
  $("ctxTags").addEventListener("change", markContextDirty);
}

function markContextDirty() {
  if ($("ctxStatus")) $("ctxStatus").textContent = "有未保存的情境修改";
}

function renderDayContextEditor() {
  setupContextEditor();
  if (!state.currentDate || !$("ctxWeighing")) return;
  const ctx = contextOn(state.currentDate) || {};
  const tags = new Set(ctx.tags ?? []);
  $("ctxWeighing").value = ctx.weighing || "";
  $("ctxExclude").checked = Boolean(ctx.excludeWeight);
  $("ctxNote").value = ctx.note || "";
  for (const input of document.querySelectorAll("#ctxTags input")) input.checked = tags.has(input.value);
  const active = (ctx.weighing ? 1 : 0) + (ctx.tags?.length ?? 0) + (ctx.excludeWeight ? 1 : 0) + (ctx.note ? 1 : 0);
  $("cntContext").textContent = active ? `${active} 项标记` : "未标记";
  $("ctxStatus").innerHTML = ctx.version
    ? `<span class="context-chip">已保存第 ${ctx.version} 版</span>${contextChipHtml(state.currentDate)}`
    : '<span class="context-chip">尚无情境记录</span>';
}

async function saveContextFromEditor() {
  if (!state.currentDate) return;
  const date = state.currentDate;
  const version = contextOn(date)?.version ?? 0;
  const payload = {
    date,
    version,
    weighing: $("ctxWeighing").value,
    tags: [...document.querySelectorAll("#ctxTags input:checked")].map((input) => input.value),
    excludeWeight: $("ctxExclude").checked,
    note: $("ctxNote").value.trim(),
  };
  $("ctxSave").disabled = true;
  try {
    const response = await fetch("/api/day-context", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw Error(data.error || "情境保存失败");
    dayContext = data.dayContext ?? dayContext;
    if (data.scores) scores = data.scores;
    if (data.insights) insights = data.insights;
    renderDayContextEditor();
    renderScores();
    renderOverviewSummary();
    renderPlots();
    if (activePage === "review") renderReview();
    if (activePage === "insights") renderInsights();
    showBanner("ok", `${date} 的情境已保存，趋势解释与数据体检已更新。`);
  } catch (error) {
    showBanner("err", "情境保存失败：" + error.message);
  } finally {
    $("ctxSave").disabled = false;
  }
}

async function saveSleepRequest(date, version, sessions) {
  const response = await fetch("/api/sleep-sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ date, version, sessions }),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw Error(data.error || "多段睡眠保存失败");
  applySleepSave(data, date);
  return data;
}

async function submitSleepDialog() {
  if (sleepSaving) return;
  $("sleepError").textContent = "";
  let session;
  try {
    session = readSleepDialog();
    if (!session) return;
  } catch (err) {
    $("sleepError").textContent = err.message;
    return;
  }
  const current = sleepRowsFor(state.currentDate).filter((item) => item.id !== sleepEditingId);
  if (sleepEditingId && !sleepRowsFor(state.currentDate).some((item) => item.id === sleepEditingId)) {
    $("sleepError").textContent = "当前睡眠段已变化，请关闭后刷新重试。";
    return;
  }
  current.push(session);
  sleepSaving = true;
  $("sleepSubmit").disabled = true;
  try {
    await saveSleepRequest(state.currentDate, sleepEntry(state.currentDate)?.version ?? 0, current);
    $("sleepDialog").close();
    showBanner("ok", sleepEditingId ? "睡眠段已更新，当日汇总已重算。" : "睡眠段已添加，当日汇总已重算。");
  } catch (err) {
    $("sleepError").textContent = err.message;
  } finally {
    sleepSaving = false;
    $("sleepSubmit").disabled = false;
  }
}

function buildPayload() {
  const rec = { date: state.currentDate };
  const appendNotes = $("chkAppendNotes").checked;
  let count = 0;

  for (const field of Object.keys(state.fieldSpecs)) {
    if (field === "date") continue;
    const orig = state.originalRow[field] ?? "";
    if (SEG_LABELS[field]) {
      const cur = state.segValues[field] ?? "";
      if (cur !== "" && cur !== orig && !state.clearSet.has(field)) {
        rec[field] = cur;
        count++;
      }
      continue;
    }
    const input = $(`f_${field}`);
    if (!input) continue;
    const cur = input.value.trim();
    if (cur !== "" && !state.clearSet.has(field)) {
      if (field === "notes" && appendNotes) {
        const fragment = appendText();
        if (fragment) {
          rec[field] = fragment;
          count++;
        }
      } else if (fieldChanged(field,cur,orig)) {
        rec[field] = cur;
        count++;
      }
    }
  }

  const prevSteps = $("f_prev_day_steps").value.trim();
  if (prevSteps !== "" && Number(prevSteps) !== numeric(state.rowsByDate.get(shiftDate(state.currentDate,-1))?.steps)) {
    rec.prev_day_steps = prevSteps;
    count++;
  }

  if (state.clearSet.size > 0) {
    rec.clear_fields = [...state.clearSet];
    count += state.clearSet.size;
  }

  return { record: rec, appendNotes, changeCount: count };
}

function updateDirtyState() {
  const { changeCount, record } = buildPayload();
  refreshCounts(record);
  $("dirtyDot").hidden = changeCount === 0;
  if (activePage === "entry") drawBody("editMap");
  const badge = $("dirtyBadge");
  if (changeCount > 0) {
    badge.style.display = "inline-flex";
    badge.textContent = `有 ${changeCount} 项未保存`;
  } else {
    badge.style.display = "none";
  }
}

function updateSectionCounts(row) {
  const cnt = (list) => list.filter((f) => (row[f] ?? "") !== "").length;
  $("cntQuick").textContent = `${cnt(QUICK_FIELDS)}/${QUICK_FIELDS.length}`;
  $("cntMeasure").textContent = `${cnt(MEASURE_FIELDS)}/${MEASURE_FIELDS.length}`;
  const sessions = sleepRowsFor(state.currentDate);
  $("cntSleep").textContent = sessions.length
    ? `${sessions.length} 段 · ${fmtMin(sessions.reduce((total, session) => total + (numeric(session.actual_min) ?? 0), 0))}`
    : "未记录";
  $("cntActivity").textContent = `${cnt(ACTIVITY_FIELDS)}/${ACTIVITY_FIELDS.length}`;
  $("cntS400").textContent = `${cnt(S400_FIELDS)}/${S400_FIELDS.length}`;
}

function selectDate(dateStr, { force = false } = {}) {
  if (!force && dateStr === state.currentDate) return;
  if (dateStr < '2000-01-01' || dateStr > '2100-12-31') return;
  if (!force && state.currentDate && dateStr !== state.currentDate) {
    const { changeCount } = buildPayload();
    if (hasPending() && !confirm(`当前 ${state.currentDate} 还有 ${changeCount} 项未保存修改，确定放弃并切换日期吗？`)) {
      $("datePicker").value = state.currentDate;
      return;
    }
  }
  showBanner("", "");
  state.currentDate = dateStr;
  $("datePicker").value = dateStr;
  const existing = state.rowsByDate.get(dateStr);
  state.originalRow = existing ? { ...existing } : {};
  state.clearSet = new Set();
  $("f_prev_day_steps").value = "";
  $("chkAppendNotes").checked = false;
  if ($("f_notes")) $("f_notes").placeholder = "记录客观现象，如晚练感受、睡眠中断、聚餐等";

  for (const field of Object.keys(state.fieldSpecs)) {
    if (field === "date") continue;
    const orig = state.originalRow[field] ?? "";
    if (SEG_LABELS[field]) {
      state.segValues[field] = orig;
      updateSegVisual(field);
    } else {
      const input = $(`f_${field}`);
      if (input) {
        input.value = orig;
        updateFieldVisual(field);
      }
    }
  }

  const filled = Object.keys(state.fieldSpecs).filter((c) => c !== "date" && (state.originalRow[c] ?? "") !== "").length;
  const totalCols = Object.keys(state.fieldSpecs).filter(f=>f!=="date").length;
  const st = $("rowStatus");
  if (existing) {
    st.className = "pill ok";
    st.textContent = `已有记录（${filled}/${totalCols} 项）`;
  } else {
    st.className = "pill accent";
    st.textContent = "新建日期";
  }
  updateSectionCounts(state.originalRow);
  updatePrevStepsHint();
  renderSleepEditor();
  renderDayContextEditor();
  renderWatchEntryCard();
  updateDirtyState();
  renderHistory();
  if (activePage === "entry") drawBody("editMap");
}


async function loadData(keepDate = false) {
  const resp = await fetch("/api/data");
  const data = await resp.json();
  if (!resp.ok) throw new Error(data.error || "加载失败");
  applyLocalData(data,keepDate);
}
function applyLocalData(data,keepDate){
  applyProfile(data.profile);
  nutrition=data.nutrition??{days:{}};
  foodRefs=data.foodRefs??{version:1,revision:0,updated:null,items:{}};
  if ($("foodRefsCount")) {
    const cnt = Object.keys(foodRefs.items || {}).length;
    $("foodRefsCount").textContent = cnt ? `(${cnt})` : "";
  }
  hourly=data.hourly??{days:{}};
  sleepSessions=data.sleepSessions??{days:{}};
  scores=data.scores??{version:1,updated:null,days:{}};
  watchMetrics=data.watchMetrics??{days:{}};
  watchWorkouts=data.watchWorkouts??{version:1,updated:null,days:{}};
  measurements=data.measurements??{version:1,updated:null,days:{}};
  goals=data.goals??{version:1,revision:0,updated:null,phases:[]};
  dayContext=data.dayContext??{version:1,updated:null,days:{}};
  insights=data.insights??{};
  dataSnapshots=data.snapshots??[];
  state.schemaVersion = data.schemaVersion;
  state.today = data.today;
  energyData=data.energy??{rows:[],error:'请重启本地服务以加载收支'};
  state.csvName = data.csvName;
  state.fieldSpecs = data.fieldSpecs;
  state.columns = data.columns;
  state.extraColumns = data.extraColumns || [];
  state.rowsByDate = new Map(data.rows.map((r) => [r.date, r]));

  $("extraTip").hidden = !state.extraColumns.length;
  $("extraTip").textContent = "已保留额外列　" + state.extraColumns.join("、");
  $("subInfo").textContent = "应用 v"+(data.appVersion??"1.0.0")+" · "+data.csvName + " · Schema v" + data.schemaVersion + " · " + data.columns.length + " 列 · 本地存储";
  buildFormOnce();
  updateHeaderStats(data.backupCount);
  const target = keepDate && state.currentDate ? state.currentDate : data.today;
  selectDate(target, { force: true });
}

async function submitForm(dryRun) {
  if (busy || !validInputs()) return;
  const { record, appendNotes, changeCount } = buildPayload();
  if (changeCount === 0) {
    showBanner("warn", "当前没有需要保存的改动。");
    return;
  }
  lockUI(true);
  $("btnSave").disabled = true;
  $("btnDryRun").disabled = true;
  try {
    const resp = await fetch("/api/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ record, dryRun, appendNotes }),
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      showBanner("err", `校验/保存失败：${data.error || "未知错误"}`);
      return;
    }
    const r = data.result;
    const lines = [];
    lines.push(dryRun
      ? `校验通过（尚未写入磁盘），预计变更 ${r.changeCount} 项：`
      : r.wrote
        ? `保存成功！已变更 ${r.changeCount} 项（已自动备份上一版）。`
        : `内容与磁盘一致，无需写入。`
    );
    for (const c of r.fieldChanges) {
      const label = state.fieldSpecs[c.field]?.label || c.field;
      const from = c.from === "" ? "(空)" : c.from;
      const to = c.to === "" ? "(清空)" : c.to;
      const via = c.via ? " [经由昨日步数自动回填]" : "";
      lines.push(`• [${c.date}] ${label}：${from} → ${to}${via}`);
    }
    for (const w of r.warnings || []) lines.push(`⚠ ${w}`);

    if (!dryRun) {
      energyData=data.energy??energyData;
      if(data.scores) scores=data.scores;
      if(data.insights) insights=data.insights;
      state.rowsByDate = new Map(data.rows.map((row) => [row.date, row]));
      updateHeaderStats(data.backupCount);
      selectDate(state.currentDate, { force: true });
    }
    showBanner(r.warnings?.length ? "warn" : "ok", lines.join("\n"));
  } catch (err) {
    showBanner("err", `请求失败（请确认本地录入窗口仍在运行）：${err.message}`);
  } finally {
    lockUI(false);
    $("btnSave").disabled = false;
    $("btnDryRun").disabled = false;
  }
}


const symbols = {
  watch:'<rect x="5" y="5" width="14" height="14" rx="5"/><path d="m8 5 1-3h6l1 3m0 14-1 3H9l-1-3m4-11v4l2 1"/>',
  pulse:'<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  muscle:'<path d="M5 18c-2-2-2-5-1-8l3-7h5l1 4-4 1-1 5c2-3 5-3 7-1 5-3 8 2 5 5-4 4-11 5-15 1Z"/>',
  percent:'<path d="M5 19 19 5"/><circle cx="7" cy="7" r="3"/><circle cx="17" cy="17" r="3"/>',
  spark:'<path d="m12 2 1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/>',
  leaf:'<path d="M20 4C11 4 5 8 5 15c0 2 1 4 3 5 3-6 6-8 10-10-4 3-7 6-9 10 5 2 11-1 11-16Z"/>',
  dumbbell:'<path d="M6 8v8M3 10v4M18 8v8M21 10v4M6 12h12M8 6v12M16 6v12"/>',
  tennis:'<circle cx="12" cy="12" r="9"/><path d="M4.4 8.4c4.1 1.1 6.2 4.2 7.2 10.2M19.6 15.6c-4.1-1.1-6.2-4.2-7.2-10.2"/>',
  energy:'<path d="M14 2 4 14h7l-1 8 10-12h-7z"/>',
  compare:'<path d="M12 3v18M8 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3M16 5h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3M6 9v6m12-6v6"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.2"/>',
  rotate:'<path d="M6 8C4 9 2 10 2 12c0 3 4 5 10 5s10-2 10-5c0-2-2-3-4-4M9 14l3 3-3 3M12 4v6"/>',
  dashboard:'<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  edit:'<path d="M12 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-5M18 3a2.2 2.2 0 0 1 3 3L11 16l-4 1 1-4zM16 5l3 3"/>',
  history:'<path d="M3 4v5h5M3.5 9a9 9 0 1 1 0 6M12 7v5l3 2"/>',
  save:'<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v6h9V3M7 21v-8h10v8"/>',
  refresh:'<path d="M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 16.5 0M20 15a8.5 8.5 0 0 1-16.5 0"/>',
  undo:'<path d="M9 5 3 11l6 6M3 11h12a6 6 0 0 1 6 6v2"/>',
  check:'<path d="m5 12 4 4 10-10"/>',
  moon:'<path d="M20 15.5A9 9 0 0 1 8.5 4a9 9 0 1 0 11.5 11.5Z"/><path d="M17 3v6m-3-3h6M12 10h.1"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19"/>',
  plus:'<path d="M12 4v16M4 12h16"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M7 3v4m10-4v4"/>',
  database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
  right:'<path d="m9 5 7 7-7 7"/>',left:'<path d="m15 5-7 7 7 7"/>',down:'<path d="m6 9 6 6 6-6"/>',
  up:'<path d="m6 15 6-6 6 6"/>',
  scale:'<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M7 9q5-4 10 0l-2 4a8 8 0 0 0-6 0zm5 3 1-3"/>',
  drop:'<path d="M12 2C10 6 5 10 5 14a7 7 0 0 0 14 0c0-4-5-8-7-12ZM9 14c0 1.8 1 3 2.6 3.3"/>',
  steps:'<path d="M4 12C2.6 8 4.2 3 6.5 3 9 3 10 7.5 9.5 11L9 13zM4.5 15 9 16c-.3 4.8-5.1 3.6-4.5-1ZM20 15c1.4-4-.2-9-2.5-9-2.5 0-3.5 4.5-3 8l.5 2zM19.5 18 15 19c.3 4.4 5.1 3.3 4.5-1Z"/>',
  trend:'<path d="M3 3v17h18M6 15l5-6 4 3 6-8"/>',
  scan:'<path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M6 11l6 1 6-1m-6 1v3m-3 4 3-4 3 4"/><circle cx="12" cy="7" r="2"/>',
  ruler:'<path d="m3 15 12-12 6 6L9 21zM7 11l2 2M10 8l3 3m0-6 2 2"/>'
};
function icon(name) {
  return '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+symbols[name]+'</svg>';
}
document.querySelectorAll('[data-icon]').forEach(node => node.outerHTML = icon(node.dataset.icon));

// 模型使用归一化纵坐标（全高 170）。各横截面都是以身体中线为原点的椭圆。
// 绘制比例仅用于示意。缺失围度对应的截面尺寸始终留在渲染器内部。
const bound = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
let defaultHeight = profile.body.heightCm;
let referenceMass = profile.body.referenceMassKg;
const heightKey = 'health_gui_height_cm';
const initialHeight = numeric(localStorage.getItem(heightKey));
const hasSavedHeight = initialHeight >= 100 && initialHeight <= 240;
let profileHeight = hasSavedHeight ? initialHeight : defaultHeight;

function applyProfile(next){
  if(!next)return;
  profile=next;
  defaultHeight=profile.body.heightCm;
  referenceMass=profile.body.referenceMassKg;
  if(!hasSavedHeight)profileHeight=defaultHeight;
  const heightLabel=$('defaultHeight');
  if(heightLabel)heightLabel.textContent=defaultHeight;
  const band=$('massBandText');
  if(band){
    const [low,high]=profile.body.assessmentRangeKg;
    band.textContent=`阶段评估区间 ${dec(low)}–${dec(high)} kg`;
  }
  const base=$('energyMethodBase');
  if(base){
    const energy=profile.energy;
    const resting=energy.maintenanceKcal-energy.averageTrainingKcal-energy.averageTennisKcal;
    base.textContent=`起点为档案日均维持热量 ${comma(energy.maintenanceKcal)} kcal。扣除平摊训练 ${comma(energy.averageTrainingKcal)} 和网球 ${comma(energy.averageTennisKcal)}，得到 ${comma(resting)} kcal。每天按相对 ${comma(profile.activity.baselineSteps)} 步的差量调整，每千步约 ${dec(energy.stepsKcalPer1000)} kcal。缺步数可按基线试算，实录 0 步照常计入。`;
  }
  const training=$('energyMethodTraining');
  if(training){
    const energy=profile.energy;
    training.textContent=`训练按训记备注总热量扣除时段静息消耗，含独立热身和拉伸。网球按净 ${energy.tennisMet} MET 折算。体重取同日晨重，缺失时参考 ${dec(energy.fallbackMassKg)} kg。手表全天消耗单独留存。训练热量口径、运动计步重叠与饮食漏记都可能影响估算。`;
  }
}

function shapeDimensions(values, height) {
  const stature = height / defaultHeight;
  const mass = values.weight_kg;
  // 假设形状近似相似，截面面积随质量/身高变化。参照体重仅用于归一化。
  const build = mass == null ? 1 : bound(Math.sqrt(mass / referenceMass / stature) / stature, .72, 1.65);
  const volume = 1 + (build - 1) * .7;
  // 实测值优先。将围度转换为美术截面半径，根据身高归一，再限制极端输入的显示范围。
  function radius(key, base, factor, estimated, low, high) {
    const value = values[key];
    return bound(value == null ? base * estimated : value * factor / stature, low, high);
  }
  const shoulder = radius('shoulder_cm', 23, .207, 1 + (build - 1) * .48, 17, 34);
  const chest = radius('chest_cm', 17.1, .179, volume, 11.5, 27);
  const waist = radius('waist_navel_cm', 14.35, .177, build, 9, 31);
  const arm = radius('arm_flexed_cm', 5.05, .154, volume, 3, 9.8);
  const thigh = radius('thigh_cm', 8.45, .15, volume, 5.3, 14.5);
  const hip = bound(16.6 + (waist-14.35)*.45 + (thigh-8.45)*.53 + (build-1)*2, 12, 28);
  const halfShoulder = Math.max(chest+2.1, shoulder);
  const upperArmX = Math.max(halfShoulder-2.1, chest+arm+.8, waist*.8+arm+2);
  const handX = Math.max(upperArmX+10.8,hip+9,waist+8);
  const legX = Math.max(thigh+.1, hip*.5);
  return {build,volume,shoulder:halfShoulder,chest,waist,arm,hip,thigh,legX,upperArmX,handX};
}

function makeMesh(shape) {
  const {chest,shoulder,waist,hip,arm,thigh,legX,upperArmX,handX,volume,build} = shape;
  const neck = 5.8 * (1+(volume-1)*.46);
  const kneeX = legX+1.8;
  const knee = 4.65*(1+(volume-1)*.45);
  const wrist = 2.68*(1+(volume-1)*.36);
  const elbowX = upperArmX+(handX-upperArmX)*.39;
  const elbow = 3.72+(arm-5)*.36;
  const ankleX = kneeX+1.7;
  const lowerChest = .7*chest+.3*waist;
  const meshes = [];
  let region = 'head';
  // 在相邻截面间做三次插值，保证肩、髋、膝等部位的坡度连续。
  function loft(knots, material, sculpt, sides=[0], segments=36, divisions=4) {
    const rings = [];
    for(let k=0;k<knots.length-1;k++) {
      const a=knots[Math.max(0,k-1)], b=knots[k], c=knots[k+1], d=knots[Math.min(knots.length-1,k+2)];
      const count = k===knots.length-2 ? divisions+1 : divisions;
      for(let i=0;i<count;i++) {
        const t=i/divisions;
        const ring=b.map((v,j)=>{
          const span=c[0]-b[0];
          const enter=(c[j]-a[j])*span/(c[0]-a[0]);
          const exit=(d[j]-b[j])*span/(d[0]-b[0]);
          return v+(c[j]-v)*t*t*(3-2*t)+t*(1-t)*((1-t)*enter-t*exit);
        });
        rings.push(ring);
      }
    }
    for(const side of sides) {
      const vertices=new Float32Array(rings.length*segments*6);
      for(let row=0;row<rings.length;row++){
        const [y,rx,rz,cx,cz]=rings[row];
        for(let col=0;col<segments;col++){
          const theta=2*Math.PI*col/segments;
          const u=Math.sin(theta), v=Math.cos(theta);
          const x=cx*side+rx*u;
          const z=cz+rz*v+(sculpt?sculpt(x,y,u,v,side):0);
          const j=(row*segments+col)*6;
          vertices[j]=x;
          vertices[j+1]=y;
          vertices[j+2]=z;
        }
      }
      // 用整圈相邻采样点计算光滑法线，旋转时复用网格。
      for(let row=0;row<rings.length;row++){
        for(let col=0;col<segments;col++){
          const j=(row*segments+col)*6;
          const left=col===0?j+(segments-1)*6:j-6;
          const right=col===segments-1?j-(segments-1)*6:j+6;
          const down=row===rings.length-1?j:j+segments*6;
          const up=row===0?j:j-segments*6;
          const dx=vertices[right]-vertices[left], dz=vertices[right+2]-vertices[left+2];
          const ax=vertices[down]-vertices[up], ay=vertices[down+1]-vertices[up], az=vertices[down+2]-vertices[up+2];
          const nx=-dz*ay, ny=dz*ax-dx*az, nz=dx*ay;
          const length=Math.hypot(nx,ny,nz)||1;
          vertices[j+3]=nx/length;
          vertices[j+4]=ny/length;
          vertices[j+5]=nz/length;
        }
      }
      meshes.push({vertices,segments,material,region});
    }
  }
  const both=[-1,1];
  const bump=(x,w)=>Math.exp(-((x/w)**2));
  // 头、颈、肩带和躯干。前后表面分别描绘胸廓与肩胛的起伏。
  loft([
    [0,.2,.3,0,0],[.65,3.4,4,0,0],[2.4,5.8,7,0,0],[6.2,7.25,9,0,0],
    [10,7.2,9.1,0,.3],[14.5,6.45,8,0,1],[17.8,5.9,6.2,0,2.5],
    [20.8,3.5,3.3,0,5.15],[21.4,.4,.6,0,6]
  ],'body',(x,y,u,v)=>v>0 ? (1.1*bump(x,1.35)*bump(y-13,2.3)-.46*bump(y-10.7,1.05)*bump(Math.abs(x)-3,2))*v : 0);
  loft([[9.8,.2,.4,7,0],[10.6,1.1,1.5,7,0],[13.2,.85,1.1,6.9,.05],[14.7,.2,.4,6.6,.2]],'body',null,both,14,2);
  region = 'torso';
  loft([
    [13,neck*.8,5,0,0],[21,neck,6.2,0,-.8],[24,neck+1,7,0,-1.3],
    [27,shoulder*.58,8.2,0,-1.1],[30,shoulder*.84,9.3*volume,0,-.9],
    [34,shoulder*.87,10.7*volume,0,-.5],[39,chest+.35,chest*.67,0,-.35],
    [44,chest,chest*.68,0,-.25],[48,chest*.975,chest*.65,0,-.2],
    [54,lowerChest,lowerChest*.68,0,0],[60,.25*chest+.75*waist,waist*.71,0,.6],
    [66,waist,waist*.745,0,1.05],[72,waist*.86+hip*.14,waist*.74,0,.85],
    [76,waist*.6+hip*.4,waist*.68,0,.7],[80,hip*.84,hip*.53,0,0]
  ],'body',(x,y,u,v)=>{
    const a=Math.abs(x);
    const relief=bound(1.08-(build-1)*1.7,.28,1.15);
    if(v<0){
      return v*relief*(1.4*bump(a-chest*.53,6)*bump(y-39,8)-1.15*bump(a,1.5)*bump(y-47,20));
    }
    const pec=1.6*bump(a-chest*.45,chest*.44)*bump(y-42.5,5.4)-.55*bump(y-48+u*u,1.1);
    const abs=.52*bump(a-3.6,3.4)*(bump(y-52,2.1)+bump(y-57,2.25)+bump(y-62,2.55));
    const groove=.72*bump(x,1.3)*bump(y-46,17);
    const collar=.64*bump(y-32+a*.18,1.15)*bump(a-8,6);
    return v*relief*(pec+abs-groove+collar-.38*bump(x,1.1)*bump(y-66,.75));
  },[0],52,5);
  region = 'arm';
  const cap=shoulder*.237;
  loft([
    [29,1.2,1.7,shoulder*.74,-.6],[30.6,cap*.78,5.9,shoulder*.76,-.75],
    [34,cap,7.4*volume,shoulder-cap,-.3],[38,cap,7.45*volume,shoulder-cap+.9,-.2],
    [43,arm*.94,arm*1.15,upperArmX-1.2,.2],[49,arm,arm*1.12,upperArmX,0],
    [54,arm*.91,arm*1.07,upperArmX+(elbowX-upperArmX)*.32,-.5],
    [61,elbow,elbow*1.1,elbowX,-1.3],[64,elbow+.4,elbow*1.19,elbowX+.9,-1],
    [68,elbow+.57,elbow*1.2,elbowX+2,-.45],[76,wrist+.8,wrist*1.11,handX-2.6,.8],
    [82,wrist*.8,wrist,handX-1,1.8],[84,wrist*.81,wrist*1.08,handX-.5,2.1],
    [86,1.75,3.35,handX,2.15],[89,1.75,3.7,handX+.75,2.25],
    [94,1.4,3.25,handX+1.6,2.52],[99,.88,2.2,handX+1.35,2.8],[100.8,.35,.6,handX+1,3]
  ],'body',(x,y,u,v)=>v*(.5*bump(y-50,4)+.2*bump(y-65,4)),both,28,3);
  loft([[85,.6,.6,handX-.6,4],[88,1.13,1.16,handX-.7,5.6],[91,.8,1,handX-.5,6.7],[92,.35,.45,handX-.4,7]],'body',null,both,14,2);

  region = 'torso';
  // 运动短裤包覆髋部，两侧裤腿跟随大腿的实际宽度。
  const belt=waist*.82+hip*.18;
  loft([[72,belt+.15,waist*.75+.35,0,.78],[74.8,belt+.6,waist*.75+.48,0,.6]],'belt');
  loft([
    [74.7,belt+.53,waist*.75+.44,0,.55],[80,hip+.42,hip*.69+.6,0,-.2],
    [85,hip+.3,hip*.68+.3,0,-.65],[88,hip-.5,hip*.63,0,-.65],[91,hip*.7,hip*.48,0,-.8]
  ],'fabric');
  loft([
    [80,thigh*.71,thigh,legX*.74,-.6],[85,thigh*.98,thigh*1.3,legX*.88,-.55],
    [89,thigh+.6,thigh*1.31,legX*.97,-.15],[96,thigh+.48,thigh*1.18,legX+.35,.65],
    [98,thigh+.42,thigh*1.16,legX+.47,.83]
  ],'fabric',null,both);
  loft([
    [97.9,thigh+.44,thigh*1.16,legX+.47,.83],[98.75,thigh+.42,thigh*1.15,legX+.5,.86]
  ],'trim',null,both,36,1);
  region = 'leg';
  loft([
    [96,thigh,thigh*1.11,legX+.36,.72],[100,thigh*.985,thigh*1.11,legX+.6,1.1],
    [106,thigh*.91,thigh*1.02,legX+.95,1.3],[115,knee*1.15,knee*1.25,kneeX-.5,1.7],
    [119,knee,knee*1.14,kneeX,1.8],[122,knee*.98,knee*1.16,kneeX,1.7],
    [126,knee*.97,knee*1.08,kneeX+.28,.4],[133,5.75*volume,6.28*volume,kneeX+.8,-1.25],
    [138,5.53*volume,6.26*volume,kneeX+.96,-1.58],[146,4.11*volume,4.66*volume,ankleX-.5,-1.4],
    [155,2.95,3.8,ankleX,-1],[160,3.08,3.65,ankleX,-1.1],[165,3.1,3.8,ankleX,-1.4]
  ],'body',(x,y,u,v)=>v>0 ? v*(.52*bump(y-121,2.7)+.38*bump(u,.4)*bump(y-108,8)) : v*.54*bump(y-134,4),both,28,3);
  loft([
    [160,2.96,3.55,ankleX,-1],[163,3.6,5.6,ankleX+.5,.5],[165,3.85,8.5,ankleX+1.35,3.2],
    [167,4.28,11.9,ankleX+2.15,6.4],[169.4,4.55,12.3,ankleX+2.2,6.75],[170,4.2,11.67,ankleX+2.3,6.75]
  ],'body',null,both,30,3);
  return meshes;
}


// 离线正交投影。在 Canvas 像素缓冲中按深度绘制三角形，不依赖显卡接口。
const materials = {
  body: [[71,99,121],[234,245,249]],
  fabric: [[13,40,58],[50,114,123]],
  belt: [[13,34,47],[39,83,96]],
  trim: [[15,92,93],[62,209,186]]
};
function paletteFor([shadow,light]) {
  const colors = new Uint32Array(256);
  const channels = new Uint8ClampedArray(colors.buffer);
  for(let n=0;n<256;n++){
    for(let i=0;i<3;i++)channels[n*4+i]=shadow[i]+(light[i]-shadow[i])*n/255;
    channels[n*4+3]=255;
  }
  return colors;
}
const palettes=Object.fromEntries(Object.entries(materials).map(([name,colors])=>[name,paletteFor(colors)]));
const accentPalette=paletteFor([[0,99,93],[99,235,209]]);
