/**
 * 本地档案配置加载与校验。
 *
 * profile.json 保存个人目标、模型参数和本地集成路径，默认不进入版本控制；
 * profile.example.json 只包含通用示例值，供公开仓库与首次使用参考。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROFILE_VERSION = 1;

export const DEFAULT_PROFILE = {
  version: PROFILE_VERSION,
  body: {
    heightCm: 175,
    referenceMassKg: 72,
    assessmentRangeKg: [68, 72],
  },
  nutrition: {
    proteinTargetG: 120,
    trainingDayCalories: [2200, 2400],
    restDayCalories: [1900, 2100],
  },
  activity: {
    baselineSteps: 7000,
    sleepTargetMin: 420,
  },
  energy: {
    maintenanceKcal: 2400,
    averageTrainingKcal: 100,
    averageTennisKcal: 50,
    stepsKcalPer1000: 30,
    fallbackMassKg: 72,
    tennisMet: 5.8,
  },
  xunji: {
    dietKeyDoc: "",
    trainKeyDoc: "",
    bodyKeyDoc: "",
    bodyDefaultStartDate: "",
  },
};

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function mergeProfile(base, input) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(input ?? {})) {
    if (!(key in base)) throw Error(`档案配置包含未知字段：${key}`);
    if (isObject(base[key])) {
      if (!isObject(value)) throw Error(`档案配置 ${key} 必须是对象`);
      merged[key] = mergeProfile(base[key], value);
    } else if (Array.isArray(base[key])) {
      if (!Array.isArray(value) || value.length !== 2) {
        throw Error(`档案配置 ${key} 必须是两个数字组成的区间`);
      }
      merged[key] = value.map(Number);
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

function requireNumber(value, label, min, max, integer = false) {
  const number = Number(value);
  if (
    !Number.isFinite(number) ||
    (integer && !Number.isInteger(number)) ||
    number < min ||
    number > max
  ) {
    throw Error(`档案配置 ${label} 超出范围或格式无效`);
  }
  return number;
}

function requireRange(value, label, min, max) {
  const [low, high] = value.map((item) => requireNumber(item, `${label}下限/上限`, min, max));
  if (low > high) throw Error(`档案配置 ${label} 下限不能大于上限`);
  return [low, high];
}

function requireText(value, label, maxLength = 500) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw Error(`档案配置 ${label} 必须是文本`);
  const text = value.trim();
  if (text.length > maxLength) throw Error(`档案配置 ${label} 过长`);
  return text;
}

function isDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function normalizeProfile(input = {}) {
  if (!isObject(input)) throw Error("档案配置必须是对象");
  if (input.version !== undefined && input.version !== PROFILE_VERSION) {
    throw Error(`档案配置版本不受支持：${input.version}`);
  }
  const profile = mergeProfile(DEFAULT_PROFILE, input);
  profile.version = PROFILE_VERSION;
  profile.body.heightCm = requireNumber(profile.body.heightCm, "body.heightCm", 100, 240);
  profile.body.referenceMassKg = requireNumber(
    profile.body.referenceMassKg,
    "body.referenceMassKg",
    30,
    250
  );
  profile.body.assessmentRangeKg = requireRange(
    profile.body.assessmentRangeKg,
    "body.assessmentRangeKg",
    30,
    250
  );
  profile.nutrition.proteinTargetG = requireNumber(
    profile.nutrition.proteinTargetG,
    "nutrition.proteinTargetG",
    0,
    500
  );
  profile.nutrition.trainingDayCalories = requireRange(
    profile.nutrition.trainingDayCalories,
    "nutrition.trainingDayCalories",
    0,
    20000
  );
  profile.nutrition.restDayCalories = requireRange(
    profile.nutrition.restDayCalories,
    "nutrition.restDayCalories",
    0,
    20000
  );
  profile.activity.baselineSteps = requireNumber(
    profile.activity.baselineSteps,
    "activity.baselineSteps",
    0,
    200000,
    true
  );
  profile.activity.sleepTargetMin = requireNumber(
    profile.activity.sleepTargetMin,
    "activity.sleepTargetMin",
    0,
    1440,
    true
  );
  profile.energy.maintenanceKcal = requireNumber(
    profile.energy.maintenanceKcal,
    "energy.maintenanceKcal",
    500,
    20000
  );
  profile.energy.averageTrainingKcal = requireNumber(
    profile.energy.averageTrainingKcal,
    "energy.averageTrainingKcal",
    0,
    10000
  );
  profile.energy.averageTennisKcal = requireNumber(
    profile.energy.averageTennisKcal,
    "energy.averageTennisKcal",
    0,
    10000
  );
  profile.energy.stepsKcalPer1000 = requireNumber(
    profile.energy.stepsKcalPer1000,
    "energy.stepsKcalPer1000",
    0,
    500
  );
  profile.energy.fallbackMassKg = requireNumber(
    profile.energy.fallbackMassKg,
    "energy.fallbackMassKg",
    30,
    250
  );
  profile.energy.tennisMet = requireNumber(profile.energy.tennisMet, "energy.tennisMet", 0, 30);
  profile.xunji.dietKeyDoc = requireText(profile.xunji.dietKeyDoc, "xunji.dietKeyDoc");
  profile.xunji.trainKeyDoc = requireText(profile.xunji.trainKeyDoc, "xunji.trainKeyDoc");
  profile.xunji.bodyKeyDoc = requireText(profile.xunji.bodyKeyDoc, "xunji.bodyKeyDoc");
  profile.xunji.bodyDefaultStartDate = requireText(
    profile.xunji.bodyDefaultStartDate,
    "xunji.bodyDefaultStartDate"
  );
  if (
    profile.xunji.bodyDefaultStartDate &&
    !isDateString(profile.xunji.bodyDefaultStartDate)
  ) {
    throw Error("档案配置 xunji.bodyDefaultStartDate 必须是 YYYY-MM-DD");
  }
  return profile;
}

export function resolveProfilePath(explicitPath = "") {
  if (explicitPath) return path.resolve(explicitPath);
  if (process.env.FITNESS_PROFILE && process.env.FITNESS_PROFILE.trim()) {
    return path.resolve(process.env.FITNESS_PROFILE.trim());
  }
  const local = path.join(__dirname, "profile.json");
  if (fs.existsSync(local)) return local;
  const example = path.join(__dirname, "profile.example.json");
  if (fs.existsSync(example)) return example;
  return "";
}

export function loadProfile({ profilePath = "" } = {}) {
  const file = resolveProfilePath(profilePath);
  if (!file) return normalizeProfile();
  if (!fs.existsSync(file)) throw Error(`档案配置不存在：${path.basename(file)}`);
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw Error(`档案配置不是合法 JSON：${path.basename(file)}`);
  }
  return normalizeProfile(data);
}

/** 浏览器只需要目标与模型参数，不接收本地密钥文档路径。 */
export function toClientProfile(profile) {
  const { xunji, ...safe } = profile;
  return safe;
}
