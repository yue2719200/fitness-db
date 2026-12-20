import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {calculate, summarize, syncEnergy, readEnergy, refreshEnergy} from './sync_energy.mjs';
import {confirmMeals,readNutrition} from './nutrition.mjs';
import {upsertMany} from './upsert_health.mjs';

const PROFILE={
  version:1,
  body:{heightCm:175,referenceMassKg:72,assessmentRangeKg:[68,72]},
  nutrition:{proteinTargetG:120,trainingDayCalories:[2200,2400],restDayCalories:[1900,2100]},
  activity:{baselineSteps:7000,sleepTargetMin:420},
  energy:{maintenanceKcal:2400,averageTrainingKcal:100,averageTennisKcal:50,stepsKcalPer1000:30,fallbackMassKg:72,tennisMet:5.8},
  xunji:{dietKeyDoc:'',trainKeyDoc:'',bodyKeyDoc:'',bodyDefaultStartDate:''}
};
const date='2025-06-10', today='2025-06-11';
const food={date,item_count:2,totals:{totalCal:2100},foods:{records:[{meal_type:1},{meal_type:2}]}};
const session={localid:1,start:60000,end:2460000,note:'calorie:180',title:'腿A'};
const source=trains=>summarize(food,{datestr:date,trains},date,today);

test('主训逐组去重、单位换算、热身与未完成组过滤及落盘回读',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'strength-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const csv=path.join(dir,'health_metrics.csv');
  upsertMany([{date,steps:7000}],{csvPath:csv});
  const main={...session,movements:[{name:'杠铃深蹲',sets:[
    {done:true,setType:'热身',weight:20},{done:false,weight:30},
    {done:true,weight:100,unit:'lb',reps:6},{done:true,weight:60,reps:6,rpe:9}
  ]}]};
  const trains=[main,main,{...main,title:'拉伸',localid:2,start:2460000,end:2500000}];
  const request=async type=>type==='diet'?{days:[food]}:{datestr:date,trains};
  await syncEnergy({csv,request,today,days:1,offset:1,profile:PROFILE});
  assert.deepEqual(readEnergy(csv,[],today,PROFILE).rows[0].strength,[
    {title:'腿A',minutes:40,moves:[{name:'杠铃深蹲',sets:[
      {kg:45.36,reps:6,rpe:null},{kg:60,reps:6,rpe:9}
    ]}]}
  ]);
});

test('预填餐在当日、次日重拉和营养复盘均排除，全天确认后才计算收支',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'confirmed-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const csv=path.join(dir,'health_metrics.csv');
  upsertMany([{date,steps:7000}],{csvPath:csv});
  const types=['morning','noon','night'];
  const records=types.map(meal_type=>({name:meal_type,meal_type,amount:100,unit:'g',ntr:{cal:300,protein:20,carb:30,fat:10}}));
  const day={date,item_count:3,totals:{totalCal:900},foods:{records}};
  const request=async type=>type==='diet'?{days:[day]}:{datestr:date,trains:[{title:'休息日'}]};
  const sync=(offset)=>syncEnergy({csv,request,days:1,today:offset?today:date,offset,reviewDate:date,profile:PROFILE});
  assert.equal((await sync(0)).rows[0].intake,null);
  confirmMeals(csv,day,types.slice(0,2));
  for(const offset of [0,1]){
    const result=await sync(offset);
    assert.equal(result.rows[0].intake,600);
    assert.equal(result.rows[0].gap,null);
    assert.deepEqual(result.foods,[]);
    assert.deepEqual(readNutrition(csv).days[date].auto.sodium.missing,types.slice(0,2));
  }
  confirmMeals(csv,day,types,true);
  refreshEnergy(csv,new Map(),date,PROFILE);
  assert.equal(readEnergy(csv,[],today,PROFILE).rows[0].gap,1350);
  assert.equal((await sync(1)).rows[0].gap,1350);
});

test('当天、预填、空训练、重叠、缺热量均跳过',()=>{
  const row=source([session]);
  assert.equal(calculate(row,{},date,PROFILE).gap,null);
  assert.equal(calculate({...row,synced:date},{},today,PROFILE).status,'待复核');
  for(const list of [[],[session,{...session,localid:2}],[{...session,note:''}]]){
    assert.equal(calculate(source(list),{},today,PROFILE).gap,null);
  }
  assert.equal(calculate({...row,meals:1},{},today,PROFILE).gap,null);
});
test('同一训练去重、净消耗、零步与缺步数',()=>{
  const row=source([session,session]);
  assert.equal(row.gross,180);
  assert.equal(calculate(row,{weight_kg:60},today,PROFILE).net,140);
  const rest=source([{title:'休息日'}]);
  assert.equal(calculate(rest,{},today,PROFILE).gap,150);
  assert.equal(calculate(rest,{steps:0},today,PROFILE).gap,-60);
});
test('副本同步、幂等、空响应保护、锁与重算',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'energy-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const csv=path.join(dir,'health_metrics.csv');
  const file=path.join(dir,'energy_balance.csv');
  upsertMany([{date,steps:7000}],{csvPath:csv});
  const request=async type=>type==='diet'?{days:[food]}:{datestr:date,trains:[{title:'休息日'}]};
  const options={csv,request,today,days:1,offset:1,profile:PROFILE};
  await syncEnergy(options);
  await syncEnergy(options);
  assert.equal(fs.existsSync(file+'.bak'),false);
  const result=await syncEnergy({...options,request:async type=>type==='diet'?{days:[]}:request(type)});
  assert.equal(result.warnings.length,1);
  fs.writeFileSync(file+'.lock','');
  await assert.rejects(syncEnergy(options),/占用/);
  fs.unlinkSync(file+'.lock');
  await assert.rejects(syncEnergy({...options,request:async()=>{throw Error('offline')}}));
  assert.equal(readEnergy(csv,[],today,PROFILE).rows[0].gap,150);
  upsertMany([{date,steps:8000}],{csvPath:csv});
  refreshEnergy(csv,new Map(),null,PROFILE);
  assert.match(fs.readFileSync(file,'utf8'),/,8000,/);
});

test('本地时间校正可消除晚间补记网球与力量训练的重叠',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'energy-override-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const csv=path.join(dir,'health_metrics.csv');
  upsertMany([{date,steps:7000,weight_kg:72}],{csvPath:csv});
  const stamp=(hour,minute)=>new Date(2025,5,10,hour,minute,0,0).getTime();
  const strength={
    localid:1797672593943,title:'腿B',start:stamp(18,16),end:stamp(19,28),note:'calorie:246',movements:[]
  };
  const tennis={
    localid:1797678181870,title:'网球 发球机',start:stamp(18,23),end:stamp(19,3),note:'',movements:[]
  };
  const overlapping={datestr:date,trains:[strength,tennis]};
  assert.equal(summarize(null,overlapping,date,today).training,'待核对');
  fs.writeFileSync(path.join(dir,'energy_time_overrides.json'),JSON.stringify({
    version:1,
    days:{[date]:{'1797678181870':{start:'10:00',end:'10:40',reason:'晚间补记'}}}
  }));
  const request=async type=>type==='diet'?{days:[food]}:overlapping;
  const result=await syncEnergy({csv,request,today,days:1,offset:1,profile:PROFILE});
  const row=result.rows[0];
  assert.equal(row.training,'网球+腿B');
  assert.equal(row.minutes,72);
  assert.equal(row.gross,246);
  assert.equal(row.tennis,40);
  assert.equal(row.status,'已记录步数');
  assert.notEqual(row.gap,null);
});
