/** 训记只读同步。保存按日汇总及力量正式组，步骤和体重在读取时与健康库重新关联。 */
import {importNutrition,readNutrition} from './nutrition.mjs';
import {loadProfile} from './profile.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CSV_PATH, isValidDateStr, loadCsv, readDatabase } from './upsert_health.mjs';

export const APP_VERSION = '1.20.0';
const sourceColumns = ['date','intake','protein','carbs','fat','meals','training','minutes','gross','tennis','synced','model'];
const columns = [...sourceColumns,'steps','weight','net','burn','gap','status','times','strength'];
const dateStamp = date => date.toISOString().slice(0,10);
export const localDay = () => dateStamp(new Date(Date.now()-new Date().getTimezoneOffset()*60000));
export const addDays = (day,n) => dateStamp(new Date(Date.parse(day)+n*86400000));
const number = value => value == null || String(value).trim()==='' || !Number.isFinite(Number(value)) ? null : Number(value);
const rounded = value => number(value)===null ? null : Math.round(Number(value)*10)/10;
const storeFor = csv => path.join(path.dirname(csv),path.basename(csv)==='health_metrics.csv'?'energy_balance.csv':path.basename(csv)+'.energy.csv');
const overridesFor = csv => path.join(path.dirname(csv),path.basename(csv)==='health_metrics.csv'?'energy_time_overrides.json':path.basename(csv)+'.energy_overrides.json');
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

function localEpoch(date,time){
  const [year,month,day]=date.split('-').map(Number);
  const [hour,minute]=time.split(':').map(Number);
  return new Date(year,month-1,day,hour,minute,0,0).getTime();
}

/** 本地只读时间校正：按训练 localid 修正“晚上补记、实际晨练”等时间，不改训记云端。 */
export function readTimeOverrides(csv){
  const file=overridesFor(csv);
  if(!fs.existsSync(file))return new Map();
  let data;
  try{data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))}
  catch{throw Error('训练时间校正文件不是合法 JSON')}
  if(!data||data.version!==1||!data.days||typeof data.days!=='object'||Array.isArray(data.days))
    throw Error('训练时间校正文件结构异常');
  const result=new Map();
  for(const [date,day] of Object.entries(data.days)){
    if(!isValidDateStr(date)||!day||typeof day!=='object'||Array.isArray(day))
      throw Error('训练时间校正日期异常');
    const map=new Map();
    for(const [localid,override] of Object.entries(day)){
      if(!/^\d+$/.test(localid)||!override||typeof override!=='object'||
        !timePattern.test(override.start??'')||!timePattern.test(override.end??''))
        throw Error(date+' 训练时间校正异常');
      let start=localEpoch(date,override.start);
      let end=localEpoch(date,override.end);
      if(end<=start)end+=86400000;
      map.set(localid,{start,end,reason:String(override.reason??'').slice(0,120)});
    }
    if(map.size)result.set(date,map);
  }
  return result;
}

function parseSources(csv) {
  const file=storeFor(csv);
  if(!fs.existsSync(file))return new Map();
  const header=fs.readFileSync(file,'utf8').split(/\r?\n/,1)[0];
  if(![columns.join(','),columns.slice(0,-1).join(','),columns.slice(0,-2).join(',')].includes(header))throw Error('热量表表头异常，已暂停同步');
  const result=new Map();
  const nutrition=readNutrition(csv);
  for(const [date,row] of loadCsv(file).map){
    if(!isValidDateStr(date)||/[,"\r\n]/.test(row.training))throw Error('热量表记录异常');
    if(row.model!=='1' || !isValidDateStr(row.synced))throw Error('热量表版本或日期异常');
    const times=row.times||'';
    if(times&&!times.split('|').every(pair=>/^\d{1,13}-\d{1,13}$/.test(pair)))throw Error('训练时间异常');
    const strength=row.strength?JSON.parse(Buffer.from(row.strength,'base64').toString('utf8')):null;
    if(strength!==null&&!Array.isArray(strength))throw Error('力量记录格式异常');
    const source={date,times,strength,training:row.training,synced:row.synced,model:row.model};
    for(const key of ['intake','protein','carbs','fat','meals','minutes','gross','tennis']){
      source[key]=number(row[key]);
      if(row[key]!=='' && (source[key]===null||source[key]<0))throw Error('热量表数值异常');
    }
    const entry=nutrition.days[date];
    if(entry?.confirmedMeals)applyConfirmedMeals(source,entry);
    result.set(date,source);
  }
  return result;
}

function strengthSession(t,duration){
  const title=String(t.title??'').trim().match(/^[推拉腿]\s*[AB]/i)?.[0];
  if(!title||!Array.isArray(t.movements)||t.movements.some(m=>m.truncated||!Array.isArray(m.sets)))return null;
  const moves=[];
  for(const movement of t.movements){
    const sets=[];
    for(const s of movement.sets){
      if(!s.done||/热|warm/i.test(s.setType??''))continue;
      const rpe=number(s.rpe);
      const load=number(s.weight);
      const unit=String(s.unit??'kg').toLowerCase();
      const kg=load===null?null:unit==='kg'?load:unit==='lb'?Math.round(load*0.45359237*100)/100:null;
      sets.push({kg,reps:number(s.reps),rpe:rpe>0&&rpe<=10?rpe:null});
    }
    if(sets.length)moves.push({name:String(movement.name??'未命名').trim(),sets});
  }
  if(!moves.length)return null;
  return {title:title.replace(/\s/g,'').toUpperCase(),minutes:duration>0&&duration<=720?Math.round(duration):null,moves};
}

export function summarize(day, response, date, synced, overrides=new Map()){
  if(!Array.isArray(response?.trains)||response.datestr!==date||response.truncated)throw Error(date+' 训练记录不完整');
  const trains=response.trains.map(t=>{
    const override=overrides?.get(String(t.localid));
    return override?{...t,start:override.start,end:override.end}:t;
  });
  const totals=day?.totals;
  const hasFood=day?.item_count>0 && number(totals?.totalCal)>0;
  const meals=new Set((day?.foods?.records??[]).map(item=>item.meal_type).filter(Boolean)).size;
  const sessions=new Map();
  let rest=false;
  for(const t of trains){
    if(t.truncated)throw Error(date+' 训练被截断');
    if(t.title==='休息日' && !t.movements?.some(m=>m.sets?.some(s=>s.done))){rest=true;continue}
    const key=t.localid??[t.title,t.start,t.end].join('-');
    sessions.set(key,t);
  }
  let minutes=0, gross=0, tennis=0, uncertain=false, lastEnd=0;
  const names=[];
  const intervals=[];
  const strength=[];
  for(const t of [...sessions.values()].sort((a,b)=>a.start-b.start)){
    const duration=(t.end-t.start)/60000;
    const session=strengthSession(t,duration);
    if(session)strength.push(session);
    if(!Number.isFinite(duration)||duration<=0||duration>720||t.start<lastEnd)uncertain=true;
    if(Number.isSafeInteger(t.start)&&Number.isSafeInteger(t.end)&&duration>0&&duration<=720){
      intervals.push(t.start+'-'+t.end);
    }
    lastEnd=t.end;
    const title=String(t.title??'').trim();
    if(title.includes('网球')){
      tennis+=Math.round(duration);
      names.push('网球');
      continue;
    }
    const label=title.match(/^(推|拉|腿)[AB]|^热身|^拉伸/)?.[0]??'训练';
    names.push(label);
    const cal=number(String(t.note??'').match(/\bcalorie\s*[:：]\s*(\d+(?:\.\d+)?)/i)?.[1]);
    if(!(cal>0))uncertain=true;
    else gross+=cal;
    minutes+=Math.round(duration);
  }
  const training=uncertain?'待核对':names.length?names.join('+'):rest?'休息':'';
  const known=!!training&&!uncertain;
  return {date,strength,times:intervals.join('|'),intake:hasFood?Math.round(totals.totalCal):null,
    protein:hasFood?rounded(totals.totalProtein):null,carbs:hasFood?rounded(totals.totalCarb):null,
    fat:hasFood?rounded(totals.totalFat):null,meals:hasFood?meals:null,
    training,minutes:known?minutes:null,gross:known?Math.round(gross):null,tennis:known?tennis:null,synced,model:'1'};
}

// v1 是冻结的估算参数。旧版本保留，避免未来基线变动重写历史口径。
export function calculate(source,health,today,profile=loadProfile()){
  const steps=number(health?.steps);
  const weight=number(health?.weight_kg);
  const energy=profile.energy;
  const baseline=profile.activity.baselineSteps;
  const mass=weight??energy.fallbackMassKg;
  const known=source.gross!==null && source.minutes!==null && source.tennis!==null;
  const net=known?Math.max(0,source.gross-source.minutes*mass/60)+source.tennis*energy.tennisMet*mass/60:null;
  const row={...source,steps,weight,net:net===null?null:Math.round(net),burn:null,gap:null};
  if(source.date>=today)row.status='进行中';
  else if(source.synced<=source.date)row.status='待复核';
  else if(source.intake===null)row.status='缺饮食';
  else if(!(source.meals>=2))row.status='餐次不足';
  else if(!known)row.status=source.training||'缺训练记录';
  else{
    row.burn=Math.round(
      energy.maintenanceKcal-energy.averageTrainingKcal-energy.averageTennisKcal+
      ((steps??baseline)-baseline)*(energy.stepsKcalPer1000/1000)+net
    );
    row.gap=row.burn-source.intake;
    row.status=steps===null?'步数估算':'已记录步数';
  }
  return row;
}

function joinRows(sources,health,today,profile){
  const byDate=new Map(health.map(r=>[r.date,r]));
  return [...sources.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(s=>calculate(s,byDate.get(s.date),today,profile));
}
export function readEnergy(csv,health,today=localDay(),profile=loadProfile()){
  try{return {rows:joinRows(parseSources(csv),health,today,profile)}}
  catch{return {rows:[],error:'热量文件异常，请检查表头、日期及备份。'}}
}

function credentialFromText(raw){
  const text=String(raw??'').trim();
  if(!text)return '';
  const bearer=text.match(/(?:Authorization:\s*)?Bearer\s+([a-zA-Z0-9_-]{10,})/i);
  if(bearer)return bearer[1];
  return /^[a-zA-Z0-9_-]{10,}$/.test(text)?text:'';
}

async function query(type,params,profile=loadProfile()){
  const diet=type==='diet';
  const endpoint=diet?'https://eatings.xunjiapp.cn/open/food/query_gzip':'https://trains.xunjiapp.cn/api_trains_for_llm_v2';
  const envName=diet?'XUNJI_DIET_KEY':'XUNJI_TRAIN_KEY';
  const keyDoc=diet?profile.xunji.dietKeyDoc:profile.xunji.trainKeyDoc;
  let auth=credentialFromText(process.env[envName]);
  if(!auth&&keyDoc){
    try{auth=credentialFromText(fs.readFileSync(path.resolve(keyDoc),'utf8'))}catch{}
  }
  if(!auth)throw Error('请配置训记'+(diet?'饮食':'训练')+' API 凭据（环境变量或 profile.json）');
  let res,data;
  try{
    res=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(params)});
    data=await res.json();
  }catch{throw Error('训记服务暂时无法连接，已保留本地记录')}
  if(res.status===429 || data.retry_after_ms>0)throw Error('训记限频，请在 '+Math.ceil((Number(data.retry_after_ms)||30000)/1000)+' 秒后重试');
  if(!res.ok||!data.res||data.success===false)throw Error('训记查询失败，请检查授权或稍后重试');
  return data.res;
}

function save(file,rows){
  const encoded=rows.map(row=>{
    const strength=row.strength?Buffer.from(JSON.stringify(row.strength)).toString('base64'):'';
    return columns.map(key=>key==='strength'?strength:row[key]??'').join(',');
  });
  const content=[columns.join(','),...encoded].join('\n')+'\n';
  if(fs.existsSync(file)&&fs.readFileSync(file,'utf8')===content)return;
  const tmp=file+'.'+process.pid+'.tmp';
  try{
    fs.writeFileSync(tmp,content,{encoding:'utf8',flush:true});
    if(loadCsv(tmp).map.size!==rows.length)throw Error('热量表回读失败');
    if(fs.existsSync(file))fs.copyFileSync(file,file+'.bak');
    fs.renameSync(tmp,file);
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}

// 主表已经提交，派生文件刷新失败时允许下一次读取重新关联。
export function refreshEnergy(csv,trainingCache=new Map(),confirmedDate=null,profile=loadProfile()){
  const file=storeFor(csv);
  if(!fs.existsSync(file))return;
  const lock=file+'.lock';
  const fd=fs.openSync(lock,'wx');
  try{
    const sources=parseSources(csv);
    const overrides=readTimeOverrides(csv);
    if(confirmedDate){
      const entry=readNutrition(csv).days[confirmedDate];
      const row=sources.get(confirmedDate);
      if(!row||!entry?.confirmedMeals||!entry.mealsComplete)throw Error('请先确认全天餐次和日期');
      applyConfirmedMeals(row,entry);
      row.synced=localDay();
    }
    for(const [date,response] of trainingCache){
      const row=sources.get(date);
      if(!row||row.strength!=null)continue;
      const cached=summarize(null,response,date,row.synced,overrides.get(date));
      if(cached.training===row.training&&cached.minutes===row.minutes&&cached.gross===row.gross&&cached.tennis===row.tennis){
        row.times||=cached.times;
        row.strength=cached.strength;
      }
    }
    save(file,joinRows(sources,readDatabase(csv).rows,localDay(),profile));
  }finally{
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}

function applyConfirmedMeals(row,entry){
  const meals=Object.values(entry.confirmedMeals);
  const sum=key=>meals.reduce((total,meal)=>total+meal.totals[key],0);
  row.intake=Math.round(sum('cal'));
  row.protein=rounded(sum('protein'));
  row.carbs=rounded(sum('carb'));
  row.fat=rounded(sum('fat'));
  row.meals=meals.length;
  // 沿用复盘口径，未确认全天时不推进饮食复核日期。
  if(!entry.mealsComplete)row.synced=row.date;
}

export async function syncEnergy({csv=CSV_PATH,days=7,today=localDay(),request=query,offset=0,reviewDate,profile=loadProfile()}={}){
  if(!Number.isInteger(days)||days<1||days>31||!Number.isInteger(offset)||offset<0||offset+days>365)throw Error('同步范围无效');
  const file=storeFor(csv);
  const lock=file+'.lock';
  let fd;
  try{fd=fs.openSync(lock,'wx')}catch{throw Error('热量表正被占用，请稍后重试')}
  try{
    const sources=parseSources(csv);
    const overrides=readTimeOverrides(csv);
    const end=addDays(today,-offset);
    const start=addDays(end,1-days);
    const food=await request('diet',{start_date:start,end_date:end,include_detail:true},profile);
    if(!Array.isArray(food?.days)||food.truncated)throw Error('饮食返回不完整');
    const nutrition=readNutrition(csv);
    if(nutrition.error)throw Error(nutrition.error);
    const diet=new Map(food.days.map(day=>[day.date??day.datestr,day]));
    const warnings=[];
    const accepted=[];
    for(let date=start;date<=end;date=addDays(date,1)){
      const result=await request('training',{schema_version:'train_open_api_v2',datestr:date,include_full_data:true},profile);
      const entry=nutrition.days[date];
      const old=sources.get(date);
      if(entry?.confirmedMeals&&!entry.mealsComplete){
        const pending=new Set((diet.get(date)?.foods?.records??[]).map(r=>r.meal_type)
          .filter(type=>type&&!Object.hasOwn(entry.confirmedMeals,type)));
        if(pending.size)warnings.push(date+' 训记另有待确认餐次 '+[...pending].join('、'));
      }
      if(entry?.confirmedMeals||date===today)diet.delete(date);
      const row=summarize(diet.get(date),result,date,today,overrides.get(date));
      if(entry?.confirmedMeals){
        applyConfirmedMeals(row,entry);
        if(!entry.mealsComplete)warnings.push(date+' 仅计已确认餐次，全天待确认');
      }else if(date===today&&old){
        for(const key of ['intake','protein','carbs','fat','meals'])row[key]=old[key];
      }
      if((old?.intake!=null && row.intake===null)||(old?.gross!=null && row.gross===null)){
        warnings.push(date+' 源数据缺失，保留原快照');
        continue;
      }
      if(old?.strength?.length&&!row.strength.length&&row.training!=='休息'){
        warnings.push(date+' 力量明细缺失，保留原训练组');
        row.strength=old.strength;
      }
      sources.set(date,row);
      if(row.intake!==null&&diet.has(date))accepted.push(diet.get(date));
    }
    const rows=joinRows(sources,readDatabase(csv).rows,today,profile);
    save(file,rows);
    try{importNutrition(csv,accepted)}
    catch{warnings.push('收支已保存，营养快照更新失败，请重试')}
    const result={rows,warnings};
    if(reviewDate){
      result.foods=(diet.get(reviewDate)?.foods?.records??[]).map(({meal_type,name,amount,unit,ntr})=>({
        meal_type,name,amount,unit,fiber:ntr?.fiber,sodium:ntr?.sodium
      }));
    }
    return result;
  }finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const today=localDay();
    const reviewDate=process.argv.includes('--review-yesterday')?addDays(today,-1):undefined;
    const result=await syncEnergy({today,days:Number(process.argv[2]??7),offset:Number(process.argv[3]??0),reviewDate});
    if(reviewDate)console.log(JSON.stringify({reviewDate,foods:result.foods}));
    console.log('热量历史共 '+result.rows.length+' 天',result.warnings);
  }catch(err){console.error(err.message);process.exitCode=1}
}
