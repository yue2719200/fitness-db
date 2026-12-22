import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {isValidDateStr} from './upsert_health.mjs';
import {readFoodRefs} from './food_refs.mjs';

// 通用示例食物参考表，每 100 g 的膳食纤维 g、钠 mg。
// 真实使用时应按自己的食材与包装标签扩展，不应把本表当作完整营养数据库。
const foods={
  鸡蛋:[0,142],鸡蛋白:[0,166],煮鸡蛋:[0,124],鸡胸肉:[0,45],
  香蕉:[2.6,1],西兰花:[2.6,33],菠菜:[2.2,79],洋葱:[1.7,4],
  胡萝卜:[2.8,69],土豆:[1.8,5],燕麦:[10.1,2],糙米饭:[1.8,5],
  三文鱼:[0,44],奇亚籽:[34.4,16],牛油果:[6.7,7],熟蛋清:[0,170]
};
// 钠 mg / 100 g。source 用于说明估算依据。
const sodiumRefs={
  鸡胸肉:[45,'示例参考','去皮生鸡胸肉'],
  洋葱:[4,'示例参考'],
  熟蛋清:[170,'示例参考','熟蛋清近似'],
  示例包装食品:[500,'示例标签','按示例份量 100 g',300]
};
function calMatches(cal,record){
  if(cal==null)return true;
  const actual=Number(record?.ntr?.cal);
  if(!Number.isFinite(actual))return false;
  return Array.isArray(cal)?cal.some(c=>Math.abs(actual-c)<=0.5):Math.abs(actual-cal)<=0.5;
}
function sodiumReference(name,record){
  const entry=sodiumRefs[name];
  if(!Array.isArray(entry))return null;
  const [value,id,description,cal]=entry;
  if(!calMatches(cal,record))return null;
  const source=typeof id==='number'?'参考编号 '+id:id;
  return {value,source:description?source+' · '+description:source};
}

const fileFor=csv=>path.join(path.dirname(csv),path.basename(csv)==='health_metrics.csv'?'nutrition.json':path.basename(csv)+'.nutrition.json');
const metrics=['fiber','sodium'];

function simpleSodiumReference(name){
  const entry=sodiumRefs[name];
  if(!Array.isArray(entry))return null;
  if(entry[3]!=null)return null;
  const value=Number(entry[0]);
  return Number.isFinite(value)?value:null;
}

/** 餐次蛋白/热量来自训记确认快照；纤维与钠仅使用无需配方校验的通用参考值，覆盖不足时标记 partial。 */
export function mealBreakdown(row,customRefs=null){
  const meals=row?.confirmedMeals;
  if(!meals||typeof meals!=='object'||Array.isArray(meals))return null;
  const customItems=customRefs?.items&&typeof customRefs.items==='object'?customRefs.items:{};
  const result={};
  for(const [type,meal] of Object.entries(meals)){
    if(!Array.isArray(meal?.items))continue;
    let fiber=0,sodium=0,fiberMatched=0,sodiumMatched=0;
    for(const item of meal.items){
      const name=String(item?.name??'').trim();
      const amount=Number(item?.amount);
      const grams=item?.unit==='g'||item?.unit==='克';
      if(!grams||!Number.isFinite(amount)||amount<=0)continue;
      const custom=customItems[name];
      const simpleCustom=custom&&custom.cal==null?custom:null;
      const fiberRef=simpleCustom?.fiber!=null?simpleCustom.fiber:foods[name]?.[0];
      if(fiberRef!=null&&Number.isFinite(Number(fiberRef))){
        fiber+=amount*Number(fiberRef)/100;
        fiberMatched++;
      }
      const sodiumRef=simpleCustom?.sodium!=null?simpleCustom.sodium:simpleSodiumReference(name);
      if(sodiumRef!=null){
        sodium+=amount*sodiumRef/100;
        sodiumMatched++;
      }
    }
    result[type]={
      items:meal.items.length,
      totals:meal.totals??null,
      fiber:fiberMatched?Number(fiber.toFixed(1)):null,
      fiberMatched,
      fiberPartial:fiberMatched<meal.items.length,
      sodium:sodiumMatched?Math.round(sodium):null,
      sodiumMatched,
      sodiumPartial:sodiumMatched<meal.items.length,
    };
  }
  return Object.keys(result).length?result:null;
}

function present(data,csv=null){
  const customRefs=csv?readFoodRefs(csv):null;
  for(const row of Object.values(data)){
    if(row&&typeof row==='object')row.mealBreakdown=mealBreakdown(row,customRefs);
  }
  return data;
}

export function estimate(day,customRefs=null){
  const records=day?.foods?.records;
  if(!Array.isArray(records)||!records.length||records.length!==Number(day.item_count))return null;
  const customItems=customRefs?.items&&typeof customRefs.items==='object'?customRefs.items:{};
  const signature=records.map(r=>[r.name,r.amount,r.unit,r.ntr?.fiber,r.ntr?.sodium]);
  const result={signature:createHash('sha256').update(JSON.stringify(signature)).digest('hex')};
  for(const [i,key] of metrics.entries()){
    let total=0;
    const missing=[],matched=[];
    for(const r of records){
      const name=String(r.name||'未知食材').trim();
      const grams=Number(r.amount);
      const unit=r.unit==='g'||r.unit==='克';
      const listed=Number(r.ntr?.fiber);
      const useListed=key==='fiber'&&listed>0&&listed<=100;
      const custom=customItems[name];
      const customOk=Boolean(custom&&calMatches(custom.cal,r));
      const customLabel=customOk?(custom.note?`${custom.source||'自定义标签'} · ${custom.note}`:(custom.source||'自定义标签')):null;
      const customFiber=key==='fiber'&&customOk&&custom.fiber!=null?custom.fiber:null;
      const customSodium=key==='sodium'&&customOk&&custom.sodium!=null?{value:custom.sodium,source:customLabel}:null;
      const ref=key==='sodium'?(customSodium??sodiumReference(name,r)):null;
      const per100=useListed?listed:customFiber??ref?.value??foods[name]?.[i];
      if(!unit||!Number.isFinite(grams)||grams<=0||per100==null){
        missing.push(name);
        continue;
      }
      total+=grams*per100/100;
      if(key==='sodium'){
        const basis=ref?.source??'示例参考';
        matched.push(`${name} · ${grams} g × ${Number(per100.toFixed(2))} mg/100 g ≈ ${Number((grams*per100/100).toFixed(1))} mg（${basis}）`);
      }else{
        matched.push(name+(useListed?'（记录值）':customFiber!=null?`（${custom.source||'自定义标签'}）`:'（参考）'));
      }
    }
    result[key]={value:matched.length?Number(total.toFixed(i===0?1:0)):null,
      source:missing.length?'部分小计':'估算',missing,matched};
  }
  return result;
}

function load(csv){
  const file=fileFor(csv);
  if(!fs.existsSync(file))return {};
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!data||Array.isArray(data)||typeof data!=='object')throw Error('营养记录格式错误');
  for(const [date,row] of Object.entries(data)){
    if(!isValidDateStr(date)||!Number.isInteger(row?.version))throw Error('营养记录日期或版本错误');
    for(const item of [row.auto,row.manual]){
      if(!item)continue;
      for(const key of metrics){
        const field=item[key];
        if(field&&(!['手填','估算','部分小计','标签'].includes(field.source)||
          (field.value!==null&&(!Number.isFinite(field.value)||field.value<0))))throw Error('营养数值异常');
      }
    }
  }
  return data;
}
export function readNutrition(csv){
  try{return {days:present(load(csv),csv)}}
  catch{return {days:{},error:'营养文件异常，请检查 nutrition.json 与备份'}}
}
function update(csv,change){
  const file=fileFor(csv);
  const lock=file+'.lock';
  const tmp=file+'.'+process.pid+'.tmp';
  const fd=fs.openSync(lock,'wx');
  try{
    const data=load(csv);
    const before=JSON.stringify(data);
    change(data);
    if(before!==JSON.stringify(data)){
      fs.writeFileSync(tmp,JSON.stringify(data,null,2),{flush:true});
      if(fs.existsSync(file))fs.copyFileSync(file,file+'.bak');
      fs.renameSync(tmp,file);
    }
    return {days:present(data,csv)};
  }finally{
    fs.closeSync(fd);
    fs.rmSync(lock,{force:true});
    fs.rmSync(tmp,{force:true});
  }
}
// 明确预填的日期只使用已吃餐次。全天确认后仍按确认快照复盘。
export function confirmMeals(csv,day,types,complete=false){
  const date=day.date??day.datestr;
  const records=day.foods?.records;
  if(!isValidDateStr(date)||!Array.isArray(records)||day.item_count!==records.length||
    !Array.isArray(types)||!types.length||typeof complete!=='boolean')throw Error('请核对日期和餐次明细');
  const confirmedMeals={};
  const selected=[];
  for(const type of new Set(types)){
    const items=records.filter(r=>r.meal_type===type);
    if(!items.length||!/^\w+$/.test(type)||Object.hasOwn(Object.prototype,type))throw Error('餐次不完整');
    const totals={};
    for(const key of ['cal','protein','carb','fat']){
      let sum=0;
      for(const r of items){
        const value=r.ntr?.[key];
        if(!['g','克'].includes(r.unit)||!(Number(r.amount)>0)||value==null||!Number.isFinite(Number(value)))throw Error('请核对克数和营养值');
        sum+=Number(value)*Number(r.amount)/100;
      }
      totals[key]=Number(sum.toFixed(3));
    }
    selected.push(...items);
    confirmedMeals[type]={items:items.map(({name,amount,unit})=>({name,amount,unit})),totals};
  }
  const auto=estimate({item_count:selected.length,foods:{records:selected}},readFoodRefs(csv));
  if(!complete){
    for(const key of metrics)auto[key].source='部分小计';
  }
  return update(csv,data=>{
    const row=data[date]??{version:0};
    if(JSON.stringify(row.confirmedMeals)===JSON.stringify(confirmedMeals)&&
       row.mealsComplete===complete&&JSON.stringify(row.auto)===JSON.stringify(auto))return;
    const manual={...row.manual};
    for(const key of metrics)if(manual[key]?.review)delete manual[key];
    data[date]={...row,auto,manual,confirmedMeals,mealsComplete:complete,version:row.version+1};
  });
}
export function importNutrition(csv,days){
  const customRefs=readFoodRefs(csv);
  return update(csv,data=>{
    for(const day of days){
      const date=day.date??day.datestr;
      if(!isValidDateStr(date))throw Error('日期无效');
      const auto=estimate(day,customRefs);
      const row=data[date]??{version:0};
      if(row.confirmedMeals||!auto||JSON.stringify(row.auto)===JSON.stringify(auto))continue;
      const manual={...row.manual};
      if(row.auto?.signature!==auto.signature){
        for(const key of metrics)if(manual[key]?.review)delete manual[key];
      }
      data[date]={...row,manual,auto,version:row.version+1};
    }
  });
}
export function fillNutrition(csv,date,estimates){
  const row=load(csv)[date];
  if(row?.confirmedMeals&&!row.mealsComplete)return [];
  const changes={};
  for(const [key,field] of Object.entries(estimates)){
    if(!row?.manual?.[key]&&field?.source==='估算'&&field.note?.trim())changes[key]=field;
  }
  if(!Object.keys(changes).length)return [];
  saveNutrition(csv,{date,version:row?.version??0,changes},true);
  return Object.keys(changes);
}

export function saveNutrition(csv,{date,version,changes},review=false){
  if(!isValidDateStr(date)||!changes||!Object.keys(changes).length)throw Error('请检查日期和修改项');
  return update(csv,data=>{
    const row=data[date]??{version:0};
    if(version!==row.version)throw Error('记录已有更新，请刷新后核对');
    row.manual??={};
    for(const [key,field] of Object.entries(changes)){
      if(!metrics.includes(key))throw Error('指标无效');
      if(field===null){delete row.manual[key];continue}
      const {value,source,note=''}=field;
      if(!Number.isFinite(value)||value<0||value>(key==='fiber'?500:100000)||
        !['手填','标签','估算','部分小计'].includes(source)||typeof note!=='string'||note.length>300)throw Error('请检查营养数值、单位及来源');
      row.manual[key]={value,source,note};
      if(review)row.manual[key].review=true;
    }
    row.version++;
    data[date]=row;
  });
}
