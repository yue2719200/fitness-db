import fs from 'node:fs';
import path from 'node:path';
import {isValidDateStr} from './upsert_health.mjs';

const header='date,hour,steps,active_min,active_kcal,source,quality,peak';
const limits=[100000,60,5000];
export function readHourly(csv){
  const name=path.basename(csv)==='health_metrics.csv'?'activity_hourly.csv':path.basename(csv)+'.hourly.csv';
  const file=path.join(path.dirname(csv),name);
  if(!fs.existsSync(file))return {days:{}};
  try{
    const [first,...lines]=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/);
    if(first!==header)throw Error();
    const days={};
    for(const line of lines){
      const cells=line.split(',');
      const [date,hour,steps,minutes,kcal,source,quality,peak]=cells;
      if(cells.length!==8||!isValidDateStr(date)||!/^([01]?\d|2[0-3])$/.test(hour)
        ||!['relative','recorded'].includes(quality)||!['screenshot','device','manual'].includes(source)
        ||!['0','1',''].includes(peak))throw Error();
      const day=days[date]??={};
      if(day[+hour]||Object.values(day).some(row=>row.quality!==quality))throw Error();
      const values=[steps,minutes,kcal].map((str,i)=>{
        if(str==='')return null;
        if(!/^\d+(\.\d+)?$/.test(str))throw Error();
        const n=Number(str);
        if(quality==='relative'?(!Number.isInteger(n)||n>4):n>limits[i])throw Error();
        return n;
      });
      day[+hour]={values,quality,source,peak:peak==='1'};
    }
    return {days};
  }catch{
    return {days:{},error:'活动分布文件异常，请检查表头、重复小时与数值。'};
  }
}
