/**
 * 生成可重复的合成演示数据。所有日期、体重、睡眠和训练记录均为虚构。
 * 用法：node scripts/generate-demo-data.mjs [--out demo-data]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProfile } from '../profile.mjs';
import { upsertMany, readDatabase } from '../upsert_health.mjs';
import { syncEnergy } from '../sync_energy.mjs';
import { saveSleepDay, readSleepSessions } from '../sleep_sessions.mjs';
import { saveScore } from '../scores.mjs';
import { saveWatchMetricDays } from '../watch_metrics.mjs';
import { saveWatchWorkout } from '../watch_workouts.mjs';
import { saveGoals } from '../goals.mjs';
import { saveDayContext } from '../day_context.mjs';
import { saveMeasurements } from '../reconcile_xunji_body.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const outArg = args.indexOf('--out') >= 0 ? args[args.indexOf('--out') + 1] : 'demo-data';
const outDir = path.resolve(root, outArg);
const profile = loadProfile({ profilePath: path.join(root, 'profile.example.json') });
const csv = path.join(outDir, 'health_metrics.csv');

function iso(date) {
  return date.toISOString().slice(0, 10);
}
function addDays(day, count) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return iso(date);
}
function localEpoch(day, hour, minute = 0) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).getTime();
}
function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function healthRow(day, index) {
  const weight = round(72.6 - index * 0.035 + Math.sin(index * 1.3) * 0.18, 1);
  const bodyfat = round(21.8 - index * 0.025 + Math.sin(index * 0.8) * 0.12, 1);
  const fat = round(weight * bodyfat / 100, 1);
  const lbm = round(weight - fat, 1);
  const bmi = round(weight / (1.75 * 1.75), 1);
  return {
    date: day,
    steps: 7100 + ((index * 431) % 1600),
    active_min: 48 + ((index * 7) % 22),
    active_km: round(4.2 + (index % 5) * 0.42, 1),
    watch_active_kcal: 190 + ((index * 17) % 80),
    watch_total_kcal: 2380 + ((index * 13) % 120),
    resting_hr_bpm: 59 + (index % 5),
    energy_subjective: 3 + (index % 2),
    hunger_subjective: 2 + (index % 2),
    weight_kg: weight,
    bodyfat_pct: bodyfat,
    s400_bmi: bmi,
    s400_score: 80 + (index % 5),
    s400_fat_kg: fat,
    s400_lbm_kg: lbm,
    s400_muscle_kg: round(lbm * 0.78, 1),
    s400_muscle_pct: round(78 + (index % 3) * 0.3, 1),
    s400_skeletal_muscle_kg: round(lbm * 0.46, 1),
    s400_water_kg: round(weight * 0.59, 1),
    s400_water_pct: round(59 + (index % 4) * 0.2, 1),
    s400_protein_kg: round(weight * 0.14, 1),
    s400_protein_pct: 14,
    s400_bone_kg: 3.1,
    s400_visceral_fat: 5,
    s400_bmr_kcal: 1640 + (index % 4) * 3,
    s400_whr: 0.84,
    s400_body_type: '健康型',
    waist_navel_cm: 82 + (index % 3) * 0.2,
    shoulder_cm: 112,
    chest_cm: 96,
    arm_flexed_cm: 33,
    thigh_cm: 56,
    notes: '合成演示数据，非真实用户记录。',
  };
}

const startDay = '2025-06-01';
const dayCount = 14;
const days = Array.from({ length: dayCount }, (_, i) => addDays(startDay, i));

function foodDay(day, index) {
  const foods = [
    { name: '鸡蛋', amount: 100, unit: 'g', ntr: { cal: 143, protein: 12.6, carb: 0.7, fat: 9.5, fiber: 0 } },
    { name: '燕麦', amount: 80, unit: 'g', ntr: { cal: 389, protein: 16.9, carb: 66.3, fat: 6.9, fiber: 10.1 } },
    { name: '香蕉', amount: 120, unit: 'g', ntr: { cal: 89, protein: 1.1, carb: 22.8, fat: 0.3, fiber: 2.6 } },
    { name: '鸡胸肉', amount: 160, unit: 'g', ntr: { cal: 165, protein: 31, carb: 0, fat: 3.6, fiber: 0 } },
    { name: '糙米饭', amount: 200, unit: 'g', ntr: { cal: 111, protein: 2.6, carb: 23, fat: 0.9, fiber: 1.8 } },
    { name: '西兰花', amount: 150, unit: 'g', ntr: { cal: 34, protein: 2.8, carb: 6.6, fat: 0.4, fiber: 2.6 } },
    { name: '三文鱼', amount: 110, unit: 'g', ntr: { cal: 208, protein: 20, carb: 0, fat: 13, fiber: 0 } },
    { name: '土豆', amount: 180, unit: 'g', ntr: { cal: 77, protein: 2, carb: 17, fat: 0.1, fiber: 1.8 } },
    { name: '菠菜', amount: 120, unit: 'g', ntr: { cal: 23, protein: 2.9, carb: 3.6, fat: 0.4, fiber: 2.2 } },
    { name: '牛油果', amount: 50, unit: 'g', ntr: { cal: 160, protein: 2, carb: 8.5, fat: 14.7, fiber: 6.7 } },
    { name: '奇亚籽', amount: 10, unit: 'g', ntr: { cal: 486, protein: 16.5, carb: 42, fat: 30.7, fiber: 34.4 } },
  ];
  const picks = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8, 9, 10],
  ];
  const mealTypes = ['morning', 'noon', 'night'];
  const records = [];
  for (const [mealIndex, ids] of picks.entries()) {
    for (const id of ids) {
      const item = foods[id];
      records.push({
        ...item,
        meal_type: mealTypes[mealIndex],
        ntr: { ...item.ntr, sodium: 0 },
      });
    }
  }
  const totals = records.reduce((sum, item) => {
    for (const key of ['cal', 'protein', 'carb', 'fat']) {
      sum[key] += item.ntr[key] * item.amount / 100;
    }
    return sum;
  }, { cal: 0, protein: 0, carb: 0, fat: 0 });
  const adjustment = (index % 3 - 1) * 60;
  return {
    date: day,
    item_count: records.length,
    totals: {
      totalCal: Math.round(totals.cal + adjustment),
      totalProtein: round(totals.protein, 1),
      totalCarb: round(totals.carb, 1),
      totalFat: round(totals.fat, 1),
    },
    foods: { records },
  };
}

const titles = ['休息日', '推A', '拉A', '腿A', '休息日', '推B', '拉B', '休息日', '腿B', '休息日', '推A', '拉A', '腿A', '推B'];
function trainingFor(day, index) {
  const title = titles[index % titles.length];
  if (title === '休息日') {
    return { datestr: day, trains: [{ localid: 9000 + index, title: '休息日' }] };
  }
  const duration = 48 + (index % 4) * 5;
  const start = localEpoch(day, 18, 10);
  const end = start + duration * 60000;
  const movements = title.startsWith('腿')
    ? [
        { name: '杠铃深蹲', sets: [8, 8, 8.5, 8.5].map((rpe, i) => ({ done: true, weight: 80 + i * 2.5, unit: 'kg', reps: 6, rpe })) },
        { name: '罗马尼亚硬拉', sets: [7.5, 8, 8].map((rpe) => ({ done: true, weight: 70, unit: 'kg', reps: 8, rpe })) },
        { name: '腿举', sets: [8, 8.5, 9].map((rpe) => ({ done: true, weight: 140, unit: 'kg', reps: 10, rpe })) },
      ]
    : title.startsWith('推')
      ? [
          { name: '杠铃卧推', sets: [8, 8.5, 8.5, 9].map((rpe, i) => ({ done: true, weight: 62.5 + i * 2.5, unit: 'kg', reps: 6, rpe })) },
          { name: '上斜哑铃卧推', sets: [8, 8.5, 8.5].map((rpe) => ({ done: true, weight: 22, unit: 'kg', reps: 8, rpe })) },
          { name: '侧平举', sets: [8, 8.5, 9].map((rpe) => ({ done: true, weight: 8, unit: 'kg', reps: 12, rpe })) },
        ]
      : [
          { name: '高位下拉', sets: [8, 8.5, 8.5, 9].map((rpe) => ({ done: true, weight: 50, unit: 'kg', reps: 8, rpe })) },
          { name: '杠铃划船', sets: [8, 8.5, 8.5].map((rpe) => ({ done: true, weight: 55, unit: 'kg', reps: 8, rpe })) },
          { name: '哑铃弯举', sets: [8, 8.5, 9].map((rpe) => ({ done: true, weight: 12, unit: 'kg', reps: 10, rpe })) },
        ];
  const calories = title.startsWith('腿') ? 230 : title.startsWith('推') ? 180 : 195;
  return {
    datestr: day,
    trains: [{ localid: 9000 + index, title, start, end, note: `calorie:${calories}`, movements }],
  };
}

function sleepNight(day, index) {
  const actual = 442 + (index % 5) * 3;
  const awake = 18 + (index % 4);
  const rem = Math.round(actual * 0.23);
  const deep = Math.round(actual * 0.19);
  const light = actual - rem - deep;
  return {
    id: `night-${day}`,
    kind: 'night',
    start: '23:10',
    end: '07:05',
    score: 84 + (index % 5),
    total_min: actual + awake,
    actual_min: actual,
    latency_min: 12 + (index % 5),
    awake_min: awake,
    rem_min: rem,
    light_min: light,
    deep_min: deep,
    spo2_avg_pct: 97,
    skin_temp_diff_c: -0.2,
    hr_avg_bpm: 57 + (index % 3),
    resp_avg: 15.2,
    source: 'manual',
  };
}

function sleepNap(day, start = '14:10', end = '15:00') {
  return {
    id: `nap-${day}`,
    kind: 'nap',
    start,
    end,
    score: null,
    total_min: 50,
    actual_min: 46,
    latency_min: null,
    awake_min: 4,
    rem_min: 14,
    light_min: 24,
    deep_min: 8,
    spo2_avg_pct: 97,
    skin_temp_diff_c: -0.8,
    hr_avg_bpm: 61,
    resp_avg: 16.1,
    source: 'manual',
  };
}

function watchWorkout(day, index) {
  return {
    id: `watch-${day}-tennis-${index}`,
    date: day,
    type: 'tennis',
    start: index % 2 ? '10:08' : '18:05',
    duration_sec: 2820 + index * 120,
    display_duration_sec: 2818 + index * 120,
    workout_kcal: 290 + index * 18,
    total_kcal: 290 + index * 18,
    avg_hr_bpm: 118 + index,
    max_hr_bpm: 146 + index,
    zones: [
      { zone: 1, label: 'Low intensity', min_bpm: 98, max_bpm: 117, level: 4 },
      { zone: 2, label: 'Weight control', min_bpm: 118, max_bpm: 137, level: 3 },
      { zone: 3, label: 'Aerobic', min_bpm: 138, max_bpm: 156, level: 1 },
      { zone: 4, label: 'Anaerobic', min_bpm: 157, max_bpm: 176, level: 0 },
      { zone: 5, label: 'Maximum', min_bpm: 177, max_bpm: 196, level: 0 },
    ],
    source: 'manual',
    notes: '合成演示数据。',
  };
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

upsertMany(days.map(healthRow), { csvPath: csv, maxBackups: 0 });

for (const [index, day] of days.entries()) {
  const sessions = [sleepNight(day, index)];
  if (index === 6) sessions.push(sleepNap(day));
  if (index === 13) sessions.push(sleepNap(day, '13:30', '14:20'));
  saveSleepDay(csv, { date: day, version: 0, sessions });
}

const foodByDate = new Map(days.map((day, index) => [day, foodDay(day, index)]));
const trainingByDate = new Map(days.map((day, index) => [day, trainingFor(day, index)]));
async function demoRequest(type, params) {
  if (type === 'diet') {
    const result = [];
    for (let day = params.start_date; day <= params.end_date; day = addDays(day, 1)) {
      result.push(foodByDate.get(day));
    }
    return { days: result };
  }
  return trainingByDate.get(params.datestr);
}
await syncEnergy({ csv, days: dayCount, offset: 1, today: addDays(days.at(-1), 1), request: demoRequest, profile });

const watchDays = days.map((date,index) => {
  const row = healthRow(date,index);
  const fat = round(row.bodyfat_pct + 1.2 + Math.sin(index)*0.3);
  return {
    date,
    source: 'manual',
    energy_score: 73 + ((index*7)%21),
    body: {
      weight_kg: row.weight_kg,
      bodyfat_pct: fat,
      skeletal_muscle_kg: round(row.s400_skeletal_muscle_kg + 0.7),
      fat_mass_kg: round(row.weight_kg*fat/100),
      body_water_kg: round(row.s400_water_kg - 0.6),
      bmi: row.s400_bmi,
      bmr_kcal: row.s400_bmr_kcal - 16,
    },
    notes: '合成演示数据',
  };
});
saveWatchMetricDays(csv,watchDays,{now:new Date(days.at(-1)+'T10:00:00Z')});

saveGoals(
  csv,
  {
    phases: [
      {
        id: 'demo-cut',
        name: '合成减脂阶段',
        type: 'cut',
        start: days[0],
        end: days.at(-1),
        targetWeightRangeKg: [68, 72],
        targetBodyfatPct: 18,
        targetWaistCm: 80,
        proteinTargetG: 130,
        trainingDayCalories: [2200, 2400],
        restDayCalories: [1900, 2100],
        trainingDaysPerWeek: 4,
        tennisDaysPerWeek: 1,
        deloadStartDates: [days[9]],
        notes: '合成演示数据，非真实目标。',
      },
    ],
  },
  { now: new Date(`${days[0]}T08:00:00+08:00`) }
);
saveDayContext(
  csv,
  {
    date: days[3],
    version: 0,
    weighing: 'clothed',
    tags: ['travel'],
    excludeWeight: true,
    note: '合成演示情境：称重条件不同。',
  },
  { now: new Date(`${days[3]}T08:00:00+08:00`) }
);

const hourly = ['date,hour,steps,active_min,active_kcal,source,quality,peak'];
for (const [index, day] of days.entries()) {
  const peakHour = 10 + (index % 2) * 8;
  for (let hour = 6; hour <= 22; hour++) {
    const active = hour === peakHour ? 4 : hour % 3 === 0 ? 2 : hour % 2 === 0 ? 1 : 0;
    hourly.push([day, hour, active, active, active, 'screenshot', 'relative', hour === peakHour ? 1 : 0].join(','));
  }
}
fs.writeFileSync(path.join(outDir, 'activity_hourly.csv'), hourly.join('\n') + '\n');

for (const [index, day] of [days[8], days[12]].entries()) {
  saveWatchWorkout(csv, watchWorkout(day, index), { now: new Date(`${day}T09:00:00+08:00`) });
}

const demoMeasurements = [
  { date: days[8], neck_cm: 36.5, hip_cm: 95.2, arm_left_cm: 31.4, arm_right_cm: 31.6, forearm_left_cm: 26.1, forearm_right_cm: 26.3, thigh_left_cm: 54.8, thigh_right_cm: 54.9, calf_left_cm: 37.2, calf_right_cm: 37.3 },
  { date: days[12], neck_cm: 36.3, hip_cm: 94.6, arm_left_cm: 31.6, arm_right_cm: 31.8, forearm_left_cm: 26.2, forearm_right_cm: 26.4, thigh_left_cm: 54.5, thigh_right_cm: 54.7, calf_left_cm: 37.1, calf_right_cm: 37.2 },
];
for (const item of demoMeasurements) {
  saveMeasurements(csv, [item], { now: new Date(`${item.date}T09:00:00+08:00`) });
}

const scores = [
  { day: days[10], overall: 84, diet: 86, training: 88, recovery: 80, activity: 78, summary: '合成演示评分：饮食与训练执行稳定，活动量略低于目标。' },
  { day: days[11], overall: 82, diet: 84, training: 85, recovery: 78, activity: 76, summary: '合成演示评分：蛋白质达标，恢复记录仍有提升空间。' },
  { day: days[12], overall: 86, diet: 88, training: 90, recovery: 82, activity: 80, summary: '合成演示评分：训练质量高，整体节奏保持良好。' },
];
for (const [index, item] of scores.entries()) {
  saveScore(csv, {
    date: item.day,
    generatedAt: new Date(`${addDays(item.day, 1)}T08:50:00+08:00`).toISOString(),
    source: 'demo-ai',
    model: 'demo-ai',
    rubricVersion: 'v1.15.0',
    deltaReasons: ['合成演示：依据更完整的记录重新评分'],
    confidence: 'high',
    dimensions: {
      diet: { score: item.diet, summary: '摄入与宏量营养记录完整，蛋白质达到示例目标。', evidence: ['合成饮食记录', '蛋白质目标已覆盖'] },
      training: { score: item.training, summary: '计划内主训完成，正式组与 RPE 记录完整。', evidence: ['合成力量训练', '主训动作有逐组记录'] },
      recovery: { score: item.recovery, summary: '睡眠与主观恢复处于可接受范围。', evidence: ['合成睡眠记录', '晨间恢复评分正常'] },
      activity: { score: item.activity, summary: '日常活动接近示例基线。', evidence: ['合成步数与活动时长'] },
    },
    overall: item.overall,
    summary: item.summary,
    highlights: ['记录完整', '训练按计划完成'],
    watchouts: ['示例评分不代表真实健康结论'],
    dataGaps: [],
  }, { now: new Date(`${addDays(item.day, 1)}T08:50:00+08:00`) });
}

for (const file of fs.readdirSync(outDir)) {
  if (file.endsWith('.bak') || file.endsWith('.lock') || file.endsWith('.tmp')) {
    fs.rmSync(path.join(outDir, file), { force: true });
  }
}
fs.rmSync(path.join(outDir, 'backups'), { recursive: true, force: true });

const db = readDatabase(csv);
const sleep = readSleepSessions(csv);
console.log(JSON.stringify({
  out: outDir,
  healthRows: db.rows.length,
  sleepDays: Object.keys(sleep.days).length,
  files: fs.readdirSync(outDir).sort(),
}, null, 2));
