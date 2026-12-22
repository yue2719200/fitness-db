function renderKPIs(){
  const week=rows.filter(r=>r.date>=shiftDate(state.today,-6)&&r.date<=state.today);
  const weightMean=meanWeight(week), sleep=mean(week,'sleep_actual_min'), steps=mean(week,'steps');
  const weights=rows.filter(r=>numeric(r.weight_kg)!==null);
  const weight=numeric(weights.at(-1)?.weight_kg);
  const diff=weights.length>1?weight-Number(weights.at(-2).weight_kg):null;
  const delta=diff===null?'':`<span class="delta" title="较 ${weights.at(-2).date}">${diff>0?'↑':diff<0?'↓':'±'} ${dec(Math.abs(diff))} kg</span>`;
  const fat=latest('bodyfat_pct'), bf=numeric(fat?.bodyfat_pct);
  const lbm=numeric(fat?.weight_kg)===null?null:+fat.weight_kg*(1-bf/100);
  const sample=s=>s.n?'近 7 天 · '+s.n+' 天有记录':'近 7 天暂无记录';
  const card=(cls,name,label,value,note,visual)=>`<section class="card kpi ${cls}">
    <div class="kpi-title"><span class="tile">${icon(name)}</span>${label}</div>
    <div class="value">${value}</div><div class="small">${note}</div>${visual}</section>`;
  const sleepValue=sleep.n?Math.floor(Math.round(sleep.value)/60)+'<small>h</small> '+Math.round(sleep.value)%60+'<small>min</small>':'—';
  $('kpis').innerHTML=
    card('','scale','最新晨重',dec(weight)+'<small>kg</small>',delta+'<span title="'+sample(weightMean)+'">'+(weightMean.n?'近 7 日均重 '+dec(weightMean.value)+' · '+weightMean.n+' 天':'近 7 天暂无记录')+'</span>',sparkline('weight_kg'))+
    card('orange','drop','体脂率'+(fat?' · '+md(fat.date):''),dec(bf)+'<small>%</small>',lbm===null?'待同日体重与体脂':'去脂体重 '+dec(lbm)+' kg · BIA 估算',sparkline('bodyfat_pct'))+
    card('violet','moon','近 7 日平均实睡',sleepValue,(sleep.n?sleep.n+' 天有记录 · ':'')+'目标 '+dec(profile.activity.sleepTargetMin/60)+' 小时',ring(sleep.value,profile.activity.sleepTargetMin))+
    card('blue','steps','近 7 日平均步数',comma(steps.value)+'<small>步</small>',(steps.n?steps.n+' 天有记录 · ':'')+'基线 '+comma(profile.activity.baselineSteps)+' 步',ring(steps.value,profile.activity.baselineSteps));
}
function empty(text){
  return '<div class="empty">'+icon('trend')+text+'</div>';
}
function hideTip(){
  $('tip').hidden=true;
  document.querySelectorAll('.cursor').forEach(el=>el.style.opacity=0);
}
function tooltip(svg,points){
  if(!points.length) return;
  const tip=$('tip');
  let index=points.length-1;
  function show(i,clientX,clientY){
    index=i;
    const bounds=svg.getBoundingClientRect();
    const item=points[i];
    tip.textContent=item.text;
    tip.hidden=false;
    const guide=svg.querySelector('.cursor');
    if(guide){
      guide.setAttribute('x1',item.x);
      guide.setAttribute('x2',item.x);
      guide.style.opacity=.7;
    }
    const px=clientX??bounds.left+item.x;
    const py=clientY??bounds.top+60;
    tip.style.left=Math.max(8,Math.min(px+15,window.innerWidth-tip.offsetWidth-10))+'px';
    tip.style.top=Math.max(8,Math.min(py+16,window.innerHeight-tip.offsetHeight-10))+'px';
  }
  svg.tabIndex=0;
  svg.setAttribute('aria-label','用左右方向键查看记录');
  svg.onpointermove=e=>{
    const x=e.clientX-svg.getBoundingClientRect().left;
    let nearest=0;
    for(let i=1;i<points.length;i++) if(Math.abs(points[i].x-x)<Math.abs(points[nearest].x-x))nearest=i;
    show(nearest,e.clientX,e.clientY);
  };
  svg.onfocus=()=>show(index);
  svg.onkeydown=e=>{
    if(e.key==='Escape') hideTip();
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();
      show(Math.min(points.length-1,Math.max(0,index+(e.key==='ArrowRight'?1:-1))));
    }
  };
  svg.onpointerleave=svg.onblur=hideTip;
}
function legend(id,list){
  const box=$(id);
  box.innerHTML=list.map(s=>`<button aria-pressed="${!s.hidden}" class="${s.field==='average'?'dashed':''}" style="--color:${s.color}">${s.label}</button>`).join('');
  box.querySelectorAll('button').forEach((btn,i)=>{
    btn.onclick=()=>{
      list[i].hidden=!list[i].hidden;
      btn.setAttribute('aria-pressed',String(!list[i].hidden));
      renderPlots();
    };
  });
}
function axis(min,max,step){
  const start=Math.floor(min/step)*step;
  return [start, Math.max(start+step,Math.ceil(max/step)*step)];
}
function frame(width,height,start,end,left,right,bar=false){
  const top=23,bottom=height-30;
  const span=daysBetween(start,end);
  const dx=(width-left-right)/Math.max(1,span+(bar?1:0));
  const x=r=>left+dx*(daysBetween(start,r.date)+(bar ? 0.5 : 0));
  const y=(v,[lo,hi])=>bottom-(v-lo)*(bottom-top)/(hi-lo);
  const line=(a,b,c,d,style='')=>`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="var(--grid)" ${style}/>`;
  const text=(a,b,str,anchor='middle',color='var(--muted)')=>`<text x="${a}" y="${b}" text-anchor="${anchor}" style="fill:${color}">${str}</text>`;
  const ticks=Math.max(1,Math.min(span,Math.floor((width-left-right)/75)));
  let dates='';
  for(let i=0;i<=ticks;i++){
    const date=shiftDate(start,Math.round(span*i/ticks));
    dates+=text(x({date}),height-5,md(date));
  }
  const bottomLabels=dates+line(0,top,0,bottom,'class="cursor"');
  return {top,bottom,dx,x,y,line,text,bottomLabels};
}
function chartFrame(box,h,content,tips){
  box.innerHTML=`<svg width="100%" height="${h}" viewBox="0 0 ${box.clientWidth} ${h}">${content}</svg>`;
  tooltip(box.querySelector('svg'),tips);
}
function rangePlot(id,data,start,end,series,body=false){
  const box=$(id);
  const visible=series.filter(s=>!s.hidden);
  const shown=data.filter(r=>visible.some(s=>numeric(r[s.field])!==null));
  if(!shown.length||(!body&&shown.length<2)){
    box.innerHTML=empty(!visible.length?'选择上方指标查看曲线':shown.length?'已有 1 天记录，再记录一天即可查看变化':'所选时间内暂无记录');
    return;
  }
  const width=box.clientWidth;
  const fatOnly=body&&visible.every(s=>s.field==='bodyfat_pct');
  const dual=body&&!fatOnly&&visible.some(s=>s.field==='bodyfat_pct');
  const height = id==='fatPlot' ? box.clientHeight-10 : Math.max(210,box.clientHeight);
  const right=body?(dual?101:66):24;
  const leftDate=body?start:shown[0].date;
  const rightDate=body?end:shown.at(-1).date;
  const {top,bottom,x,y,line,text,bottomLabels}=frame(width,height,leftDate,rightDate,42,right);
  const values=fields=>data.flatMap(r=>fields.map(f=>numeric(r[f]))).filter(v=>v!==null);
  const main=values(body?['weight_kg','average']:visible.map(s=>s.field));
  const secondary=values(['bodyfat_pct']);
  const band=profile.body.assessmentRangeKg;
  const weightScale=body?axis(Math.min(band[0]-.1,...main),Math.max(band[1],...main)+.2,1):axis(Math.min(...main)-1,Math.max(...main)+1,1);
  const rightScale=secondary.length?axis(Math.min(...secondary)-.25,Math.max(...secondary)+.25,.5):[0,1];
  const primary=fatOnly?rightScale:weightScale;
  const axisColor=fatOnly?orange:body?teal:undefined;
  let svg=text(6,13,fatOnly?'体脂 %':body?'体重 kg':'cm','start',axisColor);
  if(dual&&secondary.length) svg+=text(width-5,13,'%','end',orange);
  const ticks=fatOnly?4:body?Math.min(6,primary[1]-primary[0]):4;
  for(let i=0;i<=ticks;i++){
    const value=primary[0]+(primary[1]-primary[0])*i/ticks;
    const Y=y(value,primary);
    svg+=line(42,Y,width-right,Y,'stroke-dasharray="3 4"')+text(34,Y+4,dec(value),'end',axisColor);
    if(dual&&secondary.length)svg+=text(width-30,Y+4,dec(rightScale[0]+(rightScale[1]-rightScale[0])*i/ticks),'start',orange);
  }
  if(body&&!fatOnly){
    const topBand=y(band[1],primary),bottomBand=y(band[0],primary);
    svg+=`<rect x="42" y="${topBand}" width="${width-42-right}" height="${bottomBand-topBand}" fill="var(--teal)" opacity=".065"/>`;
    for(const level of [topBand,bottomBand]) svg+=line(42,level,width-right,level,'style="stroke:var(--teal);opacity:.5" stroke-dasharray="5 5"');
  }
  if(body){
    for(const row of shown){
      const ctx=contextOn(row.date);
      if(!ctx||!(ctx.tags?.length||ctx.weighing||ctx.excludeWeight))continue;
      const color=ctx.excludeWeight?'var(--orange)':'var(--violet)';
      svg+=`<rect x="${x(row)-5}" y="${top}" width="10" height="${bottom-top}" fill="${color}" opacity=".07"/>`;
      svg+=`<circle cx="${x(row)}" cy="${top-8}" r="2.8" fill="${color}"/>`;
    }
  }
  for(const s of visible){
    const scale=s.field==='bodyfat_pct'?rightScale:primary;
    const paths=pointsPath(shown,s.field,r=>[x(r),y(+r[s.field],scale)]);
    const avg=s.field==='average';
    const fillId='area-'+id+'-'+s.field;
    if(body&&!avg)svg+='<defs><linearGradient id="'+fillId+'" x1="0" y1="0" x2="0" y2="1"><stop stop-color="'+s.color+'" stop-opacity=".19"/><stop offset="1" stop-color="'+s.color+'" stop-opacity="0"/></linearGradient></defs>';
    for(const path of paths){
      if(body&&!avg&&path.length>1)svg+='<path d="M'+path.join(' L')+' V'+bottom+' H'+path[0][0]+' Z" fill="url(#'+fillId+')"/>';
      if(path.length>1)svg+=`<path d="M${path.join(' L')}" stroke="${s.color}" stroke-width="${avg?2:2.4}" fill="none" stroke-linejoin="round" stroke-linecap="round" ${avg?'stroke-dasharray="5 5"':'class="draw" pathLength="1"'}/>`;
      if(avg&&path.length>1)continue;
      svg+=path.map(([a,b])=>`<circle class="fade" cx="${a}" cy="${b}" r="${shown.length>80?1.7:3.5}" fill="var(--surface)" stroke="${s.color}" stroke-width="2"/>`).join('');
    }
  }
  if(body){
    const labels=[];
    for(const s of visible){
      if(s.field==='average'&&visible.some(item=>item.field==='weight_kg'))continue;
      const last=shown.findLast(r=>numeric(r[s.field])!==null);
      if(!last)continue;
      const value=Number(last[s.field]);
      const Y=y(value,s.field==='bodyfat_pct'?rightScale:primary);
      labels.push({Y,label:dec(value)+' '+s.unit,color:s.color});
    }
    labels.sort((a,b)=>a.Y-b.Y);
    if(labels.length===2&&labels[1].Y-labels[0].Y<20){
      const mid=(labels[0].Y+labels[1].Y)/2;
      labels[0].Y=mid-10;
      labels[1].Y=mid+10;
    }
    for(const item of labels){
      svg+='<g font-weight="700">'+text(width-right+7,item.Y+4,item.label,'start',item.color)+'</g>';
    }
  }
  const tipSeries=body?massSeries:visible;
  const tips=shown.map(r=>{
    const ctx=contextPlainText(r.date);
    return {x:x(r),text:[r.date,...tipSeries.map(s=>{
      const v=numeric(r[s.field]);
      const n=s.field==='average'&&v!==null?'（'+r.samples+' 天）':'';
      return s.label+'   '+(v===null?'—':dec(v)+' '+s.unit+n);
    }),...(body&&ctx?[ctx]:[])].join('\n')};
  });
  chartFrame(box,height,svg+bottomLabels,tips);
}
const stages=[
  ['sleep_deep_min','深睡','#6353c8'],['sleep_light_min','浅睡','#a69af0'],
  ['sleep_rem_min','REM','#5ea8ed'],['sleep_awake_min','清醒','#eda16d']
];
function sleepDescription(r){
  const actual=numeric(r.sleep_actual_min),total=numeric(r.sleep_total_min);
  const pct=(v,d)=>d>0?(v/d*100).toFixed(1)+'%':'—';
  const sessions=sleepRowsFor(r.date);
  const ranges=sessions.length>1
    ? ['分段  '+sessions.map(s=>sleepModeLabel(s.kind)+' '+s.start+'→'+s.end+'（实睡 '+fmtMin(s.actual_min)+'）').join('  /  ')]
    : [];
  const details=stages.map(([k,label])=>{
    const v=numeric(r[k]);
    if(v===null)return label+'  —';
    return label+'  '+v+' min  ·  '+pct(v,total)+' / '+(k==='sleep_awake_min'?'—':pct(v,actual));
  });
  return [
    r.date+(sessions.length>1?' · '+sessions.length+' 段睡眠':''),
    (r.sleep_start||'—')+' → '+(r.sleep_end||'—')+'   主睡评分 '+(r.sleep_score||'—'),
    ...ranges,
    '当日合计实睡 '+fmtMin(actual)+'   总窗口 '+fmtMin(total),
    '分期合计占比    总窗口 / 实睡',
    ...details
  ].join('\n');
}
function sleepDayDetail(r){
  const sessions=sleepRowsFor(r.date);
  if(sessions.length>1)return sessions.length+' 段 · '+sessions.map(s=>sleepModeLabel(s.kind)+' '+s.start+'–'+s.end).join(' / ')+' · 总分 '+r.sleep_score;
  return (r.sleep_start||'—')+' – '+(r.sleep_end||'—')+' · 评分 '+(r.sleep_score||'—');
}
function structure(r){
  if(stages.slice(0,3).every(([key])=>numeric(r[key])!==null)){
    return stages.filter(([key])=>numeric(r[key])!==null).map(([k,name,color])=>({value:+r[k],name,color}));
  }
  if(numeric(r.sleep_actual_min)!==null)return [{value:+r.sleep_actual_min,name:'实睡',color:violet}];
  return [];
}
function activitySummary(data){
  const {value,n}=mean(data,'active_min');
  if(!n)return '暂无手表活动时长记录';
  return '活动 '+n+' 天有记录 · 日均 '+comma(value)+' 分钟 · 合计 '+comma(value*n)+' 分钟';
}
function activityPlot(data,sleep){
  const box=$(sleep?'sleepPlot':'stepPlot');
  const baseline=profile.activity.baselineSteps;
  const sleepGoal=profile.activity.sleepTargetMin;
  const goal=sleep?sleepGoal:baseline;
  const goalText=sleep?'实睡目标 '+dec(sleepGoal/60)+' h':'基线 '+comma(baseline)+' 步';
  const items=data.map(r=>{
    const values=sleep?structure(r):numeric(r.steps)===null?[]:[{value:+r.steps,color:blue,name:'步数'}];
    const total=values.reduce((a,v)=>a+v.value,0);
    return {date:r.date,values,total,r,tip:sleep?sleepDescription(r):r.date+'\n'+comma(numeric(r.steps))+' 步 · 基线 '+comma(baseline)+' 步'+'\n活动 '+comma(numeric(r.active_min))+' 分钟 · '+(r.active_km||'—')+' km'};
  }).filter(d=>d.values.length);
  $(sleep?'sleepSample':'stepSample').textContent=items.length===1?items[0].date+' · 1 天':items.length+' 天有记录';
  if(!items.length){box.innerHTML=empty('所选时间内暂无'+(sleep?'睡眠':'步数')+'记录');return}
  const key=(name,color)=>`<span class="key" style="--color:${color}">${name}</span>`;
  if(items.length===1){
    const {r,values,total,tip}=items[0];
    const metric=sleep?fmtMin(r.sleep_actual_min):comma(total)+'<small>步</small>';
    const detail=sleep?sleepDayDetail(r):(total>=goal?'高于基线 ':'距基线 ')+comma(Math.abs(total-goal))+' 步';
    let pos=0;
    const limit=Math.max(goal,total)*1.09;
    const marks=values.map(v=>{
      const width=v.value/limit*100;
      const block=`<rect x="${pos}%" y="9" width="${width}%" height="18" fill="${v.color}"/>`;
      pos+=width;
      return block;
    }).join('');
    const activity=[];
    if(numeric(r.active_min)!==null)activity.push('活动 '+Number(r.active_min)+' 分钟');
    if(numeric(r.active_km)!==null)activity.push('距离 '+Number(r.active_km)+' km');
    const keys=sleep?values.map(v=>key(v.name+' '+v.value+' 分',v.color)).join(''):activity.map(label=>key(label,blue)).join('');
    const target=goal/limit*100;
    box.innerHTML=`<div class="detail-line"><strong class="result-num" style="color:var(--text)">${metric}</strong><span>${escapeHtml(detail)}</span></div>
      <div class="one-day"><svg width="100%" height="36">
      <clipPath id="bar${box.id}"><rect width="100%" y="9" height="18" rx="7"/></clipPath>
      <g clip-path="url(#bar${box.id})"><rect width="100%" y="9" height="18" fill="var(--soft)"/>${marks}</g>
      <path d="M0 3v30" transform="translate(${box.clientWidth*target/100} 0)" stroke="var(--muted)" stroke-width="1.7" stroke-dasharray="3 2"/>
      </svg></div><div class="detail-line"><span>${goalText}</span><span>再记录一天即可查看趋势</span></div>
      ${keys?'<div class="breakdown">'+keys+'</div>':''}`;
    tooltip(box.querySelector('svg'),[{x:0,text:tip}]);
    return;
  }
  const width=box.clientWidth,height=185;
  // 在选定范围内按首末有效记录定界，中间的缺测日期仍然留空。
  const {bottom,dx,x,y,line,text,bottomLabels}=frame(width,height,items[0].date,items.at(-1).date,42,22,true);
  const max=Math.max(goal,...items.map(d=>d.total))*1.15;
  const at=v=>y(v,[0,max]);
  const barWidth=Math.max(1,Math.min(24,dx*.72));
  let svg='';
  for(let i=0;i<=3;i++){
    const v=max*i/3;
    svg+=line(42,at(v),width-22,at(v))+text(34,at(v)+3,sleep?(v/60).toFixed(1)+'h':comma(v),'end');
  }
  for(const d of items){
    let base=0;
    for(const v of d.values){
      svg+=`<rect class="grow" x="${x(d)-barWidth/2}" y="${at(base+v.value)}" width="${barWidth}" height="${at(base)-at(base+v.value)}" fill="${v.color}" rx="1.2"/>`;
      base+=v.value;
    }
    if(d.total===0)svg+=`<circle cx="${x(d)}" cy="${bottom}" r="2.5" fill="${d.values[0].color}"/>`;
  }
  svg+=line(42,at(goal),width-22,at(goal),'style="stroke:var(--muted)" stroke-dasharray="5 4"')+text(width-22,15,goalText,'end');
  chartFrame(box,height,svg+bottomLabels,items.map(d=>({text:d.tip,x:x(d)})));
  if(sleep){
    const keys=new Map(items.flatMap(d=>d.values.map(v=>[v.name,v.color])));
    box.insertAdjacentHTML('beforeend','<div class="breakdown">'+[...keys].map(([n,c])=>key(n,c)).join('')+'</div>');
  }
}
const watchBodyFields = [
  ["bodyfat_pct", "体脂率", "%", "bodyfat_pct"],
  ["skeletal_muscle_kg", "骨骼肌", "kg", "s400_skeletal_muscle_kg"],
  ["fat_mass_kg", "脂肪量", "kg", "s400_fat_kg"],
  ["body_water_kg", "身体水分", "kg", "s400_water_kg"],
  ["bmi", "BMI", "", "s400_bmi"],
  ["bmr_kcal", "基础代谢", "kcal", "s400_bmr_kcal"],
  ["weight_kg", "体重", "kg", "weight_kg"],
];
const watchColumns = [
  ...watchBodyFields.map(([key,label,unit]) => ["wm_"+key, "手表"+label+(unit?" ("+unit+")":"")]),
  ["wm_score","三星能量得分"], ["wm_grade","能量等级"], ["wm_notes","手表备注"], ["wm_source","手表来源"]
];
let watchPeriod = 30;

function drawWatchSeries(id, days, series, unit, height) {
  const box = $(id);
  const width = box.clientWidth;
  const samples = days.filter(day => series.some(s => day[s.key] != null));
  if (!samples.length || !width) {
    box.innerHTML = empty("所选时段暂无测量");
    return;
  }
  const values = samples.flatMap(day=>series.map(s=>day[s.key])).filter(v=>v!=null);
  const span = Math.max(...values)-Math.min(...values);
  const margin = Math.max(span>20 ? 3 : 0.6, span*0.2);
  const scale = id==="wmEnergy" ? [0,100] : [Math.max(0,Math.min(...values)-margin),Math.max(...values)+margin];
  const left = Math.max(...values)>999 ? 50 : 38;
  const right = Math.max(...values)>999 ? 44 : 38;
  const {x,y,line,text,bottomLabels,bottom} = frame(width,height,days[0].date,state.today,left,right);
  let svg = bottomLabels;
  for (const fraction of [0,0.5,1]) {
    const value = scale[0]+(scale[1]-scale[0])*fraction;
    const pos = y(value,scale);
    svg += line(left,pos,width-right,pos,'stroke-dasharray="3 5"') + text(left-6,pos+4,Number(value.toFixed(1)),"end");
  }
  const labels = [];
  for (const s of series) {
    const pts = [];
    for (const day of days) {
      if (day[s.key]==null) continue;
      pts.push({date:day.date,x:x(day),y:y(day[s.key],scale),value:day[s.key]});
    }
    if (!pts.length) continue;

    if (s.fill && pts.length>1) {
      const gradient = id+"-"+s.key;
      svg += '<defs><linearGradient id="'+gradient+'" x2="0" y2="1"><stop stop-color="'+s.color+'" stop-opacity=".18"/><stop offset="1" stop-color="'+s.color+'" stop-opacity=".01"/></linearGradient></defs>';
      const fullPath = "M"+pts.map(p=>p.x+","+p.y).join(" L");
      svg += '<path d="'+fullPath+' V'+bottom+' H'+pts[0].x+' Z" fill="url(#'+gradient+')"/>';
    }

    if (pts.length>1) {
      if (s.dashed) {
        const d = "M"+pts.map(p=>p.x+","+p.y).join(" L");
        svg += '<path d="'+d+'" stroke="'+s.color+'" stroke-width="2.2" stroke-dasharray="6 4" stroke-linejoin="round" stroke-linecap="round" fill="none"/>';
      } else {
        for (let i=1;i<pts.length;i++) {
          const prev = pts[i-1], curr = pts[i];
          const gapDays = daysBetween(prev.date,curr.date);
          const dash = gapDays>1 ? ' stroke-dasharray="4 4" stroke-opacity=".55"' : '';
          svg += '<line x1="'+prev.x+'" y1="'+prev.y+'" x2="'+curr.x+'" y2="'+curr.y+'" stroke="'+s.color+'" stroke-width="2.3" stroke-linecap="round"'+dash+'/>';
        }
      }
    } else if (s.key==="watch") {
      const only = pts[0];
      svg += '<line x1="'+left+'" y1="'+only.y+'" x2="'+(width-right)+'" y2="'+only.y+'" stroke="'+s.color+'" stroke-width="1" stroke-dasharray="3 4" stroke-opacity=".45"/>';
      const sameDay = days.find(d=>d.date===only.date && d.scale!=null);
      if (sameDay) {
        const sy = y(sameDay.scale,scale);
        const delta = watchDelta(only.value - sameDay.scale) + unit;
        svg += '<line x1="'+only.x+'" y1="'+only.y+'" x2="'+only.x+'" y2="'+sy+'" stroke="'+s.color+'" stroke-width="1.4" stroke-dasharray="2 3" stroke-opacity=".75"/>';
        const midY = (only.y + sy) / 2;
        const deltaX = only.x + 8 < width - right - 34 ? only.x + 8 : only.x - 8;
        const anchor = deltaX > only.x ? "start" : "end";
        svg += text(deltaX, midY + 4, delta, anchor, s.color);
      }
    }

    const last = pts.at(-1);
    for (const p of pts) {
      const isLast = p===last;
      const radius = isLast ? s.radius+1.1 : (pts.length>35 ? 2.1 : s.radius);
      svg += '<circle cx="'+p.x+'" cy="'+p.y+'" r="'+radius+'" fill="'+s.color+'" stroke="var(--surface)" stroke-width="1.5"/>';
    }
    const atEnd = last.date===state.today || last.x > width - right - 24;
    const labelX = atEnd ? last.x+7 : Math.max(left+16,last.x);
    let labelY = atEnd ? last.y+4 : last.y-11;
    if (labelY < 16) labelY = last.y + 18;
    if (labels.some(p=>Math.abs(p.x-labelX)<42 && Math.abs(p.y-labelY)<16)) {
      labelY += labelY>bottom-18 ? -18 : 18;
    }
    labels.push({x:labelX,y:labelY,value:last.value+unit,color:s.color,anchor:atEnd?"start":"middle"});
  }
  for(const label of labels) {
    svg += text(label.x,label.y,label.value,label.anchor,label.color);
  }
  chartFrame(box,height,svg,samples.map(day => {
    const lines = [day.date];
    for (const s of series) {
      if (day[s.key]!=null) lines.push(s.name+" "+day[s.key]+unit);
    }
    if (day.scale!=null && day.watch!=null) {
      lines.push("表 − 主 "+watchDelta(day.watch-day.scale)+(unit==="%"?" 个百分点":unit));
    }
    return { x:x(day), text:lines.join("\n") };
  }));
}

function watchDelta(n) {
  const rounded = Number(n.toFixed(2));
  return (rounded>0?"+":"")+rounded;
}

function renderRecovery() {
  const days = Array.from({length:7},(_,i)=>{
    const date=shiftDate(state.today,i-6);
    return {date,score:watchMetrics.days[date]?.energy_score};
  });
  const last = days.findLast(d=>d.score!=null);
  const showCard = Boolean(last || watchMetrics.error);
  $("wmRecovery").hidden = !showCard;
  $("wmRecoveryBody").hidden = !last;
  $("wmSleepAddScore").hidden = showCard;
  if (!last) {
    $("wmGrade").textContent = watchMetrics.error ? "手表能量记录读取失败" : "";
    return;
  }
  const previous = shiftDate(last.date,-1);
  const priorScore = watchMetrics.days[previous]?.energy_score;
  const grade = watchMetrics.days[last.date].energy_grade;
  const change = priorScore==null ? "" : "较前日 "+watchDelta(last.score-priorScore)+" 分";
  $("wmGrade").textContent = [last.date,grade,change].filter(Boolean).join(" · ");
  const ring = $("wmRing");
  if (ring.dataset.score!==String(last.score)) {
    ring.dataset.score=String(last.score);
    ring.innerHTML = '<svg aria-hidden="true" viewBox="0 0 110 110" fill="none" stroke-width="9"><circle cx="55" cy="55" r="48" stroke="var(--line)"/>'+
      '<circle class="score-arc" cx="55" cy="55" r="48" stroke="var(--teal)" pathLength="100" stroke-dasharray="'+last.score+' 100" stroke-linecap="'+(last.score?'round':'butt')+'"/></svg><strong>'+last.score+'</strong>';
  }
  const row = state.rowsByDate.get(last.date);
  const workout = energyData.rows.find(r=>r.date===previous);
  const minutes = Number(workout?.minutes||0)+Number(workout?.tennis||0);
  const cells = [
    ["moon","实睡", numeric(row?.sleep_actual_min)!=null ? fmtMin(+row.sleep_actual_min) : null],
    ["pulse","睡眠心率", numeric(row?.sleep_hr_avg_bpm)!=null ? row.sleep_hr_avg_bpm+" bpm" : null],
    ["energy","主观精力", numeric(row?.energy_subjective)!=null ? row.energy_subjective+"/5" : null],
    ["dumbbell","前日训练", workout?.training && workout.training+(minutes ? " "+minutes+" 分" : "")]
  ];
  $("wmContext").innerHTML = cells.map(([image,label,value])=>'<div><small>'+icon(image)+label+'</small><b>'+escapeHtml(value||"—")+'</b></div>').join("");
  drawWatchSeries("wmEnergy",days,[{key:"score",name:"能量得分",color:teal,radius:3.5,fill:true}]," 分",132);
}
function openEnergyScoreForm() {
  openWatchForm(state.today);
  $("wm_score").focus();
}
$("wmAddScore").onclick = openEnergyScoreForm;
$("wmSleepAddScore").onclick = openEnergyScoreForm;

let watchMetricKey = "bodyfat_pct";
const watchIcons = ["percent","muscle","leaf","drop","ruler","energy","scale"];
for (const [index,[key,label]] of watchBodyFields.entries()) {
  const button = document.createElement("button");
  button.dataset.metric=key;
  button.innerHTML = icon(watchIcons[index])+label;
  button.onclick = ()=>selectWatchMetric(key);
  $("wmMetric").append(button);
}
function selectWatchMetric(key) {
  watchMetricKey = key;
  renderWatchMetrics();
  const active = $("wmMetric").querySelector('[aria-pressed="true"]');
  const strip = $("wmMetric");
  if (strip.scrollWidth>strip.clientWidth) {
    const dx = active.getBoundingClientRect().left-strip.getBoundingClientRect().left;
    strip.scrollBy({left:dx+(active.offsetWidth-strip.clientWidth)/2,behavior:reducedMotion.matches?"instant":"smooth"});
  }
}
function renderDeviceCards(days,series,unit) {
  const cards = $("wmValues");
  const content = series.map(s=>{
    const samples = days.filter(day=>day[s.key]!=null);
    const last = samples.at(-1);
    const previous = samples.at(-2);
    const change = previous ? Number((last[s.key]-previous[s.key]).toFixed(2)) : null;
    const delta = change ? watchDelta(change)+(unit==="%"?"%":" "+unit) : "持平";
    const hint = previous ? "较 "+previous.date : "";
    return '<div class="wm-mini"><div class="wm-mini-head"><span>'+icon(s.icon)+s.shortName+'</span><small>'+(last?md(last.date):"")+'</small></div>'+
      '<div class="wm-mini-val"><b>'+(last?last[s.key]:"—")+'</b>'+(last&&unit?'<span>'+unit+'</span>':'')+'</div>'+
      '<div class="wm-mini-delta" title="'+hint+'">'+(last ? (previous ? "较上次 "+delta : "仅 1 次记录") : "暂无记录")+'</div></div>';
  }).join("");
  if (cards.dataset.current===content) return;
  cards.dataset.current=content;
  cards.innerHTML = content;
}

function renderWatchMetrics() {
  const [key,label,unit,main] = watchBodyFields.find(([field])=>field===watchMetricKey);
  for (const button of $("wmMetric").children) {
    button.setAttribute("aria-pressed",String(button.dataset.metric===key));
  }
  $("wmAxis").textContent = label+(unit?"（"+unit+"）":"");
  $("wmWarning").hidden = !watchMetrics.error;
  $("wmWarning").textContent = watchMetrics.error || "";
  const allDates = [
    ...rows.map(r=>r.date),
    ...Object.keys(watchMetrics.days)
  ].filter(d=>d<=state.today).sort();
  const spanDays = watchPeriod > 0
    ? watchPeriod
    : Math.max(7, allDates.length ? daysBetween(allDates[0], state.today) + 1 : 30);
  const days = Array.from({length:spanDays},(_,index)=>{
    const date = shiftDate(state.today, index+1-spanDays);
    const row = state.rowsByDate.get(date);
    const record = watchMetrics.days[date];
    return {date, scale:numeric(row?.[main]), watch:record?.body?.[key]};
  });
  const pairs = days.filter(r=>r.scale!=null && r.watch!=null);
  const latestPair = pairs.at(-1);
  const deltaUnit = unit==="%"?" 个百分点":unit;
  $("wmDates").textContent = md(days[0].date)+" – "+md(state.today);
  let diff = "暂无同日配对";
  let pairTag = "同日录双设备即对比";
  if (latestPair) {
    const delta = Number((latestPair.watch-latestPair.scale).toFixed(2));
    const comparison = delta===0 ? "与主表持平" : "比主表"+(delta>0?"高 ":"低 ")+Math.abs(delta)+deltaUnit;
    diff = md(latestPair.date)+" 同日：表 "+comparison;
    pairTag = latestPair.watch+unit+" vs "+latestPair.scale+unit;
  }
  $("wmDiff").textContent = diff;
  $("wmPairTag").textContent = pairTag;
  const series = [
    {key:"scale",name:"主表 · 体脂秤",shortName:"主表体脂秤",color:teal,radius:3.2,icon:"scale",fill:true,dashed:false},
    {key:"watch",name:"手表",shortName:"手表",color:violet,radius:3.8,icon:"watch",fill:false,dashed:true}
  ];
  renderDeviceCards(days,series,unit);
  drawWatchSeries("wmChart",days,series,unit,288);
  $("wmSummary").textContent = pairs.length === 1
    ? "仅有 1 天同日样本，暂不判断长期系统偏移；点击上方任意指标行切换右侧曲线。"
    : pairs.length
      ? pairs.length+" 天同日配对 · 手表相对主表平均差 "+watchDelta(pairs.reduce((sum,r)=>sum+r.watch-r.scale,0)/pairs.length)+deltaUnit
      : "在同一天同时记录体脂秤与手表，即可在此横向核对口径差异。";
  const pairedDays = days.filter(d => watchMetrics.days[d.date]?.body && state.rowsByDate.has(d.date));
  const paired = latestPair ?? pairedDays.findLast(d => watchBodyFields.some(([k,,,m])=>
    watchMetrics.days[d.date].body[k]!=null && numeric(state.rowsByDate.get(d.date)[m])!=null));
  const tableBox = $("wmTableBox");
  const table = $("wmPairs");
  table.replaceChildren();
  tableBox.hidden = !paired;
  if (paired) {
    const row = state.rowsByDate.get(paired.date);
    const body = watchMetrics.days[paired.date].body;
    table.innerHTML = "<div><span>"+md(paired.date)+" 同日横评</span><span>主表</span><span>手表</span><span>表 − 主</span></div>";
    for (const [k,name,u,m] of watchBodyFields) {
      const a = numeric(row[m]), b = body[k];
      const difference = a!=null && b!=null ? watchDelta(b-a) : "—";
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-pressed",String(key===k));
      button.innerHTML = "<span>"+name+(u?" ("+u+")":"")+"</span><span>"+(a??"—")+"</span><span>"+(b??"—")+"</span><span>"+difference+"</span>";
      button.onclick = ()=>selectWatchMetric(k);
      table.append(button);
    }
  }
  renderRecovery();
}
for (const button of $("wmRange").children) {
  button.onclick = () => {
    watchPeriod = Number(button.dataset.period);
    for (const other of $("wmRange").children) other.setAttribute("aria-pressed",String(other===button));
    renderWatchMetrics();
  };
}

function renderWatchEntryCard() {
  const cnt = $("cntWatchEntry");
  const box = $("watchEntrySummary");
  if (!cnt || !box) return;
  const entry = watchMetrics.days[state.currentDate];
  if (!entry) {
    cnt.textContent = "未录入";
    box.innerHTML = '<p class="small" style="margin:6px 0 12px">当前日期暂无手表身体成分或能量得分记录。</p>';
    return;
  }
  const chips = [];
  let count = 0;
  for (const [key,label,unit] of watchBodyFields) {
    const v = entry.body?.[key];
    if (v != null) {
      count++;
      chips.push('<span class="wm-chip"><small>'+label+'</small>'+v+(unit?" "+unit:"")+'</span>');
    }
  }
  if (entry.energy_score != null) {
    count++;
    chips.unshift('<span class="wm-chip energy"><small>能量得分</small>'+entry.energy_score+' 分'+(entry.energy_grade?' · '+escapeHtml(entry.energy_grade):'')+'</span>');
  }
  cnt.textContent = count+" 项已入库";
  const noteHtml = entry.notes ? '<p class="small" style="margin:0 0 10px">备注：'+escapeHtml(entry.notes)+'</p>' : '';
  box.innerHTML = '<div class="wm-entry-chips">'+chips.join("")+'</div>'+noteHtml;
}

let watchDraft;
function loadWatchDraft() {
  const date = $("wmDate").value;
  const entry = watchMetrics.days[date];
  delete $("wmForm").dataset.dirty;
  watchDraft = {date, version:entry?.version ?? 0};
  $("wmBodyInputs").innerHTML = watchBodyFields.map(([key,label,unit]) =>
    '<label>'+label+(unit?' ('+unit+')':'')+'<input id="wm_'+key+'" type="number" step="any"></label>'
  ).join("");
  $("wmEnergyInputs").innerHTML =
    '<label>能量得分 (0–100)<input id="wm_score" type="number" min="0" max="100" step="1"></label>'+
    '<label>能量等级<input maxlength="40" id="wm_grade" placeholder="如 Excellent / Good"></label>';
  for (const [key] of watchBodyFields) $("wm_"+key).value = entry?.body?.[key] ?? "";
  $("wm_score").value = entry?.energy_score ?? "";
  $("wm_grade").value = entry?.energy_grade ?? "";
  $("wmNotes").value = entry?.notes ?? "";
  $("wmClear").hidden = !entry;
  $("wmError").textContent = watchMetrics.error || "";
}
function openWatchForm(date) {
  $("wmDate").value = date;
  loadWatchDraft();
  $("wmDialog").showModal();
}
$("wmDate").onchange = ()=>{
  if ($("wmForm").dataset.dirty && !confirm("切换日期会放弃未保存的手表编辑，继续？")) {
    $("wmDate").value = watchDraft.date;
    return;
  }
  loadWatchDraft();
};
$("wmForm").oninput = event=>{
  if (event.target !== $("wmDate")) $("wmForm").dataset.dirty = "1";
};
$("wmOpen").onclick = ()=>openWatchForm(state.today);
$("wmEntry").onclick = ()=>openWatchForm(state.currentDate);
$("wmForm").onsubmit = e=>{
  e.preventDefault();
  const body = Object.fromEntries(watchBodyFields.map(([key])=>[key,$("wm_"+key).value]));
  saveWatchDraft({...watchDraft,body,energy_score:$("wm_score").value,energy_grade:$("wm_grade").value,notes:$("wmNotes").value,source:"manual"});
};
$("wmClear").onclick = ()=>{
  if (confirm("清空 "+watchDraft.date+" 的手表身体成分、能量得分和备注？")) saveWatchDraft({...watchDraft,clear:true});
};
async function saveWatchDraft(input) {
  const form = $("wmForm");
  const controls = [...form.querySelectorAll("input,button")];
  for (const control of controls) control.disabled = true;
  try {
    const response = await fetch("/api/watch-metrics",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw Error(result.error || "保存失败");
    watchMetrics = result.watchMetrics;
    $("wmDialog").close();
    renderWatchEntryCard();
    if (activePage==="overview") renderWatchMetrics();
    if (activePage==="history") renderHistory();
    showBanner("success","已更新 "+input.date+" 的手表记录");
  } catch (error) {
    $("wmError").textContent = error.message;
  } finally {
    for (const control of controls) control.disabled = false;
  }
}

let expandedReportDate = null;
let quickCheckinEditing = false;

function renderQuickCheckin() {
  const box = $("quickCheckin");
  if (!box || !state.today) return;
  const row = state.rowsByDate.get(state.today) || {};
  const energy = String(row.energy_subjective || "").trim();
  const hunger = String(row.hunger_subjective || "").trim();
  const bothDone = Boolean(energy && hunger);
  box.hidden = false;
  box.classList.toggle("done", bothDone && !quickCheckinEditing);
  if (bothDone && !quickCheckinEditing) {
    box.onclick = null;
    const eLabel = SEG_LABELS.energy_subjective[Number(energy) - 1] || energy;
    const hLabel = SEG_LABELS.hunger_subjective[Number(hunger) - 1] || hunger;
    box.innerHTML = `<div class="qc-done-text"><span>✓ 今日（${md(state.today)}）已打卡：精力 <b>${energy} · ${eLabel}</b>　饥饿 <b>${hunger} · ${hLabel}</b></span></div><button type="button" class="text-btn" id="qcEditBtn">修改</button>`;
    $("qcEditBtn").onclick = () => {
      quickCheckinEditing = true;
      renderQuickCheckin();
    };
    return;
  }
  const pillGroup = (field, title, current) =>
    `<div class="qc-group"><span>${title}</span><div class="qc-pills">${SEG_LABELS[field]
      .map(
        (lbl, idx) =>
          `<button type="button" data-qc-field="${field}" data-qc-val="${idx + 1}" aria-pressed="${String(current === String(idx + 1))}">${idx + 1} ${lbl}</button>`
      )
      .join("")}</div></div>`;
  box.innerHTML = `<div class="qc-head"><span>今日 3 秒打卡</span><small>${md(state.today)} · 点选即存</small></div><div class="qc-groups">${pillGroup("energy_subjective", "精力", energy)}${pillGroup("hunger_subjective", "饥饿", hunger)}${bothDone ? '<button type="button" class="text-btn" id="qcCollapseBtn">收起</button>' : ""}</div>`;
  if ($("qcCollapseBtn")) {
    $("qcCollapseBtn").onclick = () => {
      quickCheckinEditing = false;
      renderQuickCheckin();
    };
  }
  box.onclick = async (e) => {
    const btn = e.target.closest("button[data-qc-field]");
    if (!btn || btn.disabled) return;
    const field = btn.dataset.qcField;
    const val = Number(btn.dataset.qcVal);
    box.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      const resp = await fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ record: { date: state.today, [field]: val }, dryRun: false }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw Error(data.error || "保存失败");
      state.rowsByDate = new Map(data.rows.map((r) => [r.date, r]));
      rows = data.rows;
      if (state.currentDate === state.today && !hasPending()) selectDate(state.today, { force: true });
      if (data.energy) energyData = data.energy;
      if (data.scores) scores = data.scores;
      if (data.insights) insights = data.insights;
      updateHeaderStats(data.backupCount);
      const updated = state.rowsByDate.get(state.today) || {};
      if (updated.energy_subjective && updated.hunger_subjective) quickCheckinEditing = false;
      renderQuickCheckin();
      renderScores();
      renderOverviewSummary();
      renderKPIs();
      showBanner("ok", `已记录今日${field === "energy_subjective" ? "精力" : "饥饿"}：${val}（${SEG_LABELS[field][val - 1]}）`);
    } catch (err) {
      showBanner("err", err.message || "快捷打卡保存失败");
      renderQuickCheckin();
    }
  };
}

function renderSleepHrAlert() {
  const box = $("sleepHrAlert");
  if (!box) return;
  const hrRows = rows
    .filter((r) => r.date <= state.today && numeric(r.sleep_hr_avg_bpm) !== null)
    .map((r) => ({ date: r.date, hr: Number(r.sleep_hr_avg_bpm) }));
  if (hrRows.length < 2) {
    box.hidden = true;
    return;
  }
  const latest = hrRows.at(-1);
  const cutoff = shiftDate(latest.date, -14);
  const window14 = hrRows.filter((r) => r.date >= cutoff && r.date <= latest.date);
  const basePool = window14.length >= 4 ? window14.slice(0, -1) : window14;
  const sorted = basePool.map((r) => r.hr).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const baseline = Number(
    (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2).toFixed(1)
  );
  const delta = Number((latest.hr - baseline).toFixed(1));
  let cls = "good";
  let statusText = "已回稳";
  if (delta >= 3) {
    cls = "warn-high";
    statusText = "偏疲劳";
  } else if (delta >= 1.5) {
    cls = "warn-mid";
    statusText = "略偏高";
  } else if (delta <= -1.5) {
    cls = "good";
    statusText = "恢复佳";
  }
  const sign = delta > 0 ? "+" : "";
  const recent = hrRows.slice(-7);
  const vals = recent.map((r) => r.hr).concat(baseline);
  const lo = Math.floor(Math.min(...vals) - 1);
  const hi = Math.ceil(Math.max(...vals) + 1);
  const span = Math.max(2, hi - lo);
  const W = 540, H = 48, padX = 18, padY = 9;
  const sx = (i) => recent.length === 1 ? W / 2 : padX + (i / (recent.length - 1)) * (W - padX * 2);
  const sy = (v) => padY + ((hi - v) / span) * (H - padY * 2);
  const baseY = sy(baseline).toFixed(1);
  const pts = recent.map((r, i) => [sx(i), sy(r.hr)]);
  const pathD = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const dots = recent
    .map((r, i) => {
      const d = r.hr - baseline;
      const color = d >= 3 ? "var(--err)" : d >= 1.5 ? "var(--orange)" : "var(--teal)";
      return `<circle cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="${i === recent.length - 1 ? 4.4 : 3.3}" fill="${color}" stroke="var(--surface)" stroke-width="1.6"><title>${r.date}：${r.hr} bpm（较基线 ${d >= 0 ? "+" : ""}${d.toFixed(1)}）</title></circle>`;
    })
    .join("");
  box.hidden = false;
  box.innerHTML = `<div class="sleep-hr-top">
    <div class="sleep-hr-left">
      <span>睡眠均心率</span>
      <b>${latest.hr} bpm</b>
      <span class="sleep-hr-badge ${cls}">${statusText}（${sign}${delta} bpm）</span>
    </div>
    <span class="small">${md(latest.date)} · 基线 ${baseline} bpm（${basePool.length} 天中位）</span>
  </div>
  <svg class="sleep-hr-spark" viewBox="0 0 ${W} ${H}" aria-label="近 7 次睡眠均心率趋势">
    <line x1="${padX}" y1="${baseY}" x2="${W - padX}" y2="${baseY}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3" opacity="0.65"/>
    <path d="${pathD}" fill="none" stroke="var(--violet)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}
  </svg>`;
}

function renderS400Reports(data) {
  const reports = data
    .filter((r) => S400_FIELDS.every((f) => String(r[f] ?? "").trim()) && numeric(r.weight_kg) !== null && numeric(r.bodyfat_pct) !== null)
    .slice(-5)
    .reverse();
  $("reportCount").textContent = `最近 ${reports.length} 份完整报告 · 点击展开全部 16 项`;
  if (!reports.length) {
    $("reports").innerHTML = empty("所选时间内暂无完整报告");
    return;
  }
  const detailItems = (r) => {
    const w = numeric(r.weight_kg);
    const bone = numeric(r.s400_bone_kg);
    const bonePct = w && bone ? `${((bone / w) * 100).toFixed(1)}%` : "—";
    const list = [
      ["BMI", r.s400_bmi],
      ["身体得分", `${r.s400_score} 分`],
      ["脂肪量", `${r.s400_fat_kg} kg`],
      ["去脂体重", `${r.s400_lbm_kg} kg`],
      ["肌肉量 / 率", `${r.s400_muscle_kg} kg · ${r.s400_muscle_pct}%`],
      ["骨骼肌量", `${r.s400_skeletal_muscle_kg} kg`],
      ["体水分 / 率", `${r.s400_water_kg} kg · ${r.s400_water_pct}%`],
      ["蛋白质量 / 率", `${r.s400_protein_kg} kg · ${r.s400_protein_pct}%`],
      ["骨盐量 / 推算率", `${r.s400_bone_kg} kg · ${bonePct}`],
      ["内脏脂肪等级", `${r.s400_visceral_fat} 级`],
      ["基础代谢", `${r.s400_bmr_kcal} kcal`],
      ["推测腰臀比", r.s400_whr],
      ["体型分类", r.s400_body_type],
    ];
    return `<div class="s400-detail-grid">${list
      .map(([k, v]) => `<div class="s400-detail-item"><small>${k}</small><b>${escapeHtml(v)}</b></div>`)
      .join("")}</div><div class="s400-detail-foot"><span>${r.notes ? "备注：" + escapeHtml(r.notes) : "点击表格行可收起详情"}</span><button type="button" class="text-btn" data-edit-report="${r.date}">在录入页编辑 →</button></div>`;
  };
  const bodyHtml = reports
    .map((r) => {
      const open = expandedReportDate === r.date;
      const mainRow = `<tr class="report-row${open ? " expanded" : ""}" tabindex="0" data-report-date="${r.date}" aria-expanded="${open}"><td>${r.date}</td>${[
        "weight_kg",
        "bodyfat_pct",
        "s400_lbm_kg",
        "s400_skeletal_muscle_kg",
        "s400_water_pct",
        "s400_visceral_fat",
        "s400_score",
      ]
        .map((f) => "<td>" + escapeHtml(r[f]) + "</td>")
        .join("")}</tr>`;
      return open
        ? mainRow + `<tr class="report-detail-row"><td colspan="8">${detailItems(r)}</td></tr>`
        : mainRow;
    })
    .join("");
  $("reports").innerHTML = `<table><thead><tr><th>测量日期</th><th>体重 kg</th><th>体脂率 %</th><th>去脂体重 kg</th><th>骨骼肌 kg</th><th>水分率 %</th><th>内脏脂肪</th><th>身体评分</th></tr></thead><tbody>${bodyHtml}</tbody></table>`;
}

function renderPlots(){
  if(activePage!=='overview'||!state.today)return;
  renderWatchMetrics();
  hideTip();
  const end=state.today;
  let start=rangeDays?shiftDate(end,1-rangeDays):rows[0]?.date??end;
  if(start>=end)start=shiftDate(end,-1);
  const data=rows.filter(r=>r.date>=start&&r.date<=end).map(r=>{
    if(numeric(r.weight_kg)===null)return r;
    const windowRows=Array.from({length:7},(_,i)=>state.rowsByDate.get(shiftDate(r.date,-i))).filter(Boolean);
    const avg=meanWeight(windowRows);
    return {...r,average:avg.n>=2?avg.value:null,samples:avg.n};
  });
  const count=field=>data.filter(r=>numeric(r[field])!==null).length;
  $('massSummary').textContent='晨重 '+count('weight_kg')+' 天 · 体脂 '+count('bodyfat_pct')+' 天';
  $('rangeInfo').textContent=start+' 至 '+end;
  const weightSeries=massSeries.filter(s=>s.field!=='bodyfat_pct');
  const hasWeight=weightSeries.some(s=>!s.hidden);
  const split=massMode==='split'&&hasWeight&&!massSeries[1].hidden;
  $('massBand').hidden=!hasWeight;
  $('fatPlot').hidden=!split;
  $('weightPlot').classList.toggle('split',split);
  $('massLatest').innerHTML=massSeries.slice(0,2).filter(s=>!s.hidden).map(s=>{
    const points=data.filter(r=>numeric(r[s.field])!==null);
    if(!points.length)return '<span>'+s.label+' 暂无记录</span>';
    const first=points[0],last=points.at(-1);
    const change=Number(last[s.field])-Number(first[s.field]);
    const unit=s.field==='weight_kg'?' kg':' 个百分点';
    const delta=points.length>1?' · '+(change>0?'+':'')+dec(change)+unit:'';
    return '<span>'+s.label+' '+md(first.date)+(points.length>1?'–'+md(last.date):'')+
      '<b>'+dec(Number(last[s.field]))+s.unit+'</b>'+delta+'</span>';
  }).join('');
  rangePlot('weightPlot',data,start,end,split?weightSeries:massSeries,true);
  if(split)rangePlot('fatPlot',data,start,end,[massSeries[1]],true);
  activityPlot(data,true);
  renderSleepHrAlert();
  activityPlot(data,false);
  $('activeSummary').textContent=activitySummary(data);
  $('girthCard').hidden=!girthSeries.some(s=>count(s.field)>0);
  if(!$('girthCard').hidden)rangePlot('girthPlot',data,start,end,girthSeries);
  if ($("siteDetails").open) renderSiteRows();
  renderS400Reports(data);
}


function effectiveValue(field) {
  if(state.clearSet.has(field))return null;
  const raw=$('f_'+field)?.value.trim();
  return numeric(raw||state.originalRow[field]);
}
function fieldChanged(field,value,original) {
  const type=state.fieldSpecs[field].type;
  if (type==='int'||type==='number')return numeric(value)!==numeric(original);
  return value!==original;
}
function escapeHtml(value) {
  return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'",'&#39;');
}
function appendText(){
  const original=(state.originalRow.notes||'').trim();
  let text=$('f_notes').value.trim();
  if(original&&text.startsWith(original))text=text.slice(original.length).replace(/^[\s；;]+/,'').trim();
  return original.includes(text)?'':text;
}
function refreshCounts(record){
  const draft={...state.originalRow,...record};
  state.clearSet.forEach(field=>delete draft[field]);
  updateSectionCounts(draft);
}
let energyData={rows:[]};
let period=7, offsetDays=1, syncing=false, syncMessage='';
function energyWindow(size,offset,strict=false){
  const end=shiftDate(state.today,-offset);
  const map=new Map(energyData.rows.map(r=>[r.date,r]));
  let sum=0;
  const days=Array.from({length:size},(_,i)=>{
    const date=shiftDate(end,i+1-size);
    const health=state.rowsByDate.get(date);
    const row={...(map.get(date)??{date,status:'未同步'}),
      steps:numeric(health?.steps),active_min:numeric(health?.active_min),
      distance:numeric(health?.active_km),activeCalories:numeric(health?.watch_active_kcal)};
    const included=row.gap!=null&&(!strict||row.steps!=null);
    if(included)sum+=row.gap;
    const weights=meanWeight(rows.filter(r=>r.date<=date&&r.date>=shiftDate(date,-6)));
    return {...row,included,total:included?sum:null,rolling:weights.n>=4?weights.value:null};
  });
  const valid=days.filter(r=>r.included);
  const measured=valid.filter(r=>r.steps!=null).length;
  const today=map.get(state.today);
  return {days,valid,measured,sum:valid.length?sum:null,end,start:days[0].date,
    current:'今日进行中 · '+(today?.intake!=null?'已确认 '+comma(today.intake)+' kcal':'暂无摄入快照')};
}
function reviewedMeal(row){
  return row.intake!=null&&row.meals>=2&&row.synced>row.date;
}
function workSets(list){
  return list.flatMap(session=>session.moves.flatMap(move=>move.sets));
}
function progressRail(value,max,color=teal){
  const width=max?Math.min(100,100*value/max):0;
  return '<span class="progressRail"><i style="width:'+width+'%;background:'+color+'"></i></span>';
}
function balanceBars(days){
  const values=days.map(r=>r.gap??0);
  const high=Math.max(0,...values),low=Math.min(0,...values);
  const scale=62/(high-low||1);
  const zero=18+high*scale;
  return days.map(({gap,date})=>{
    const top=zero-Math.max(0,gap)*scale;
    const height=Math.abs(gap)*scale;
    const label=gap<0?zero+height+1:top-18;
    const caption=gap==null?'—':(gap>0?'+':'')+gap;
    const bar=gap<0?'#ffb787':'var(--citron)';
    return `<div title="${date} · ${gap==null?'缺记录':caption+' kcal'}">
      <div class="dayColumn" style="--zero:${zero}px;--height:${height}px;--top:${top}px;--label:${label}px;--bar:${bar}">
        <i></i><b>${caption}</b>
      </div>${md(date)}</div>`;
  }).join('');
}
function renderEnergyBrief(){
  const {days,valid,sum,measured,current,start,end}=energyWindow(7,1);
  const diet=days.filter(reviewedMeal);
  const previous=energyWindow(7,8).days.filter(reviewedMeal);
  const change=diet.length===7&&previous.length===7
    ?Math.round(mean(diet,'intake').value-mean(previous,'intake').value):null;
  const comparison=change==null?'':'<small>日均摄入较前周 '+(change>0?'+':'')+change+' kcal</small>';
  const protein=mean(diet,'protein');
  const proteinTarget=goalOnDate(state.today).proteinTargetG;
  const sessions=days.flatMap(r=>r.strength??[]);
  const count=workSets(sessions).length;
  $('balanceCaption').textContent='近 7 天 · 估算'+(sum==null?'热量差':sum<0?'热量盈余':sum===0?'热量平衡':'热量缺口');
  $('balanceHero').innerHTML=`<div><strong>${sum==null?'—':comma(Math.abs(sum))}</strong>
    <small>kcal · 计入 ${valid.length} / 7 天</small>${comparison}</div>
    <div class="weekBars">${balanceBars(days)}</div>`;
  $('balanceFoot').innerHTML=`<span>日均摄入 ${comma(mean(valid,'intake').value)} · 估算消耗 ${comma(mean(valid,'burn').value)} kcal</span>
    <span>＋缺口　− 盈余 · ${valid.length-measured} 天估算步数</span>`;
  $('pulseDates').textContent=md(start)+' – '+md(end);
  $('dietJump').innerHTML=`<span class="pulseLine"><b>蛋白质 ${dec(protein.value)} g / 日</b>
    <span class="pulseSub">达到 ${dec(proteinTarget)} g · ${diet.filter(r=>r.protein>=proteinTarget).length} / ${protein.n} 天 ${icon('right')}</span></span>
    ${progressRail(protein.value,proteinTarget)}`;
  const tiles=days.map(r=>{
    const title=r.strength?.map(t=>t.title).join('/')||'';
    const tone={推:teal,拉:blue,腿:orange}[title[0]]||violet;
    const detail=title?workSets(r.strength).length+' 组':r.training==='休息'?'休息':'其他或缺记录';
    return `<span class="${title?'session':''}" style="--tone:${tone}" title="${r.date} · ${detail}">${escapeHtml(title||(r.training==='休息'?'休':'—'))}</span>`;
  });
  $('strengthJump').innerHTML=`<span class="pulseLine"><b>力量训练 ${sessions.length||'—'} 次</b>
    <span class="pulseSub">${count||'—'} 正式组 · RPE ${dec(mean(workSets(sessions),'rpe').value)} ${icon('right')}</span></span>
    <span class="trainDays">${tiles.join('')}</span>`;
  $('briefText').textContent=[energyData.error,syncMessage,current].filter(Boolean).join(' · ');
}
const scoreDimensions=[
  {key:'diet',label:'饮食',icon:'leaf',tone:'var(--teal)'},
  {key:'training',label:'训练',icon:'dumbbell',tone:'var(--orange)'},
  {key:'recovery',label:'恢复',icon:'moon',tone:'var(--violet)'},
  {key:'activity',label:'活动',icon:'steps',tone:'var(--blue)'}
];
function scoreBand(value){
  if(value>=90)return {key:'high',label:'出色'};
  if(value>=80)return {key:'high',label:'稳健'};
  if(value>=70)return {key:'mid',label:'良好'};
  if(value>=60)return {key:'fair',label:'需调整'};
  return {key:'low',label:'优先改善'};
}
function scoreTime(iso){
  const date=new Date(iso);
  if(Number.isNaN(date.getTime()))return '';
  const pad=n=>String(n).padStart(2,'0');
  return `${date.getMonth()+1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function renderScores(){
  const box=$('scoreCard');
  if(!box)return;
  const records=Object.values(scores?.days??{})
    .filter(record=>record&&Number.isInteger(record.overall))
    .sort((a,b)=>a.date.localeCompare(b.date));
  if(!records.length){
    box.dataset.band='none';
    box.innerHTML=`<div class="score-empty">
      <span class="tile">${icon('spark')}</span>
      <div><strong>每日评分尚未生成</strong>
      <p>每日同步复盘后，分析层会评估饮食、训练、恢复与活动，并把分数保存到本地。</p></div>
    </div>`;
    return;
  }
  const latest=records.at(-1),previous=records.at(-2);
  const overall=latest.overall;
  const band=scoreBand(overall);
  const delta=previous&&Number.isInteger(previous.overall)?overall-previous.overall:null;
  const deltaText=delta===null?'':delta>0?`↑ ${delta}`:delta<0?`↓ ${Math.abs(delta)}`:'持平';
  const confidence={high:'高置信度',medium:'中等置信度',low:'低置信度'}[latest.confidence]||'置信度未标注';
  const generated=scoreTime(latest.generatedAt);
  const offset=(326.73*(1-overall/100)).toFixed(2);
  const dimensions=scoreDimensions.map(dim=>{
    const item=latest.dimensions?.[dim.key];
    if(!item||!Number.isInteger(item.score)){
      return `<div class="score-dim score-dim-missing" style="--tone:${dim.tone}">
        <strong>${dim.label} · 未评分</strong><span>数据不足，未按 0 分处理</span></div>`;
    }
    const evidence=(item.evidence??[]).filter(Boolean).map(line=>`<span>${escapeHtml(line)}</span>`).join('');
    return `<details class="score-dim" style="--tone:${dim.tone}">
      <summary>
        <div class="score-dim-title">${icon(dim.icon)}<b>${dim.label}</b></div>
        <div class="score-dim-score">${item.score}<small>/100</small></div>
        <div class="score-dim-rail"><i style="--w:${item.score}%"></i></div>
        <div class="score-dim-brief">${escapeHtml(item.summary||'')}</div>
      </summary>
      <div class="score-evidence">${evidence||'<span>暂无补充依据</span>'}</div>
    </details>`;
  }).join('');
  const good=(latest.highlights??[]).filter(Boolean).slice(0,3)
    .map(text=>`<div class="score-chip good">${escapeHtml(text)}</div>`).join('');
  const watch=(latest.watchouts??[]).filter(Boolean).slice(0,3)
    .map(text=>`<div class="score-chip watch">${escapeHtml(text)}</div>`).join('');
  const gaps=(latest.dataGaps??[]).filter(Boolean);
  const staleNotice=latest.stale===true?'<div class="score-stale">评分生成后本地数据又有更新，当前分数可能已过时，建议在下一次复盘时重算。</div>':'';
  const deltaReasons=(latest.deltaReasons??[]).filter(Boolean);
  const history=records.slice(-7).map(record=>{
    const height=Math.max(3,Math.round(record.overall*.3));
    return `<div class="score-history-day" data-band="${scoreBand(record.overall).key}" title="${record.date} · 综合 ${record.overall} 分">
      <div class="score-history-bar"><i style="--h:${height}px"></i></div><span>${md(record.date)}</span></div>`;
  }).join('');
  box.dataset.band=band.key;
  box.innerHTML=`
    <div class="score-head">
      <div>
        <span class="score-kicker">${icon('spark')} AI DAILY REVIEW</span>
        <h2>${icon('spark')}每日综合评分</h2>
      </div>
      <div class="score-meta">评分对象 ${latest.date} · ${confidence}${generated?' · 生成于 '+generated:''}<br>规则 ${escapeHtml(latest.rubricVersion||'legacy')} · 模型 ${escapeHtml(latest.model||'—')}</div>
    </div>
    <div class="score-grid">
      <div class="score-gauge-wrap">
        <div class="score-gauge">
          <svg viewBox="0 0 132 132" aria-hidden="true">
            <circle class="track" cx="66" cy="66" r="52"/>
            <circle class="value" cx="66" cy="66" r="52" style="--score-offset:${offset}"/>
          </svg>
          <div class="score-gauge-center"><strong>${overall}</strong><span>综合分 / 100</span></div>
        </div>
        <div class="score-band">${band.label}</div>
        ${deltaText?`<div class="score-delta ${delta<0?'down':''}">${deltaText}${previous?' · 较 '+md(previous.date):''}</div>`:''}
      </div>
      <div class="score-story">
        <div class="score-summary">${escapeHtml(latest.summary||'')}</div>
        ${good||watch?`<div class="score-chips">${good}${watch}</div>`:''}
        ${gaps.length?`<div class="score-gaps">${icon('info')}<div>数据缺口：${escapeHtml(gaps.join('；'))}</div></div>`:''}
        ${deltaReasons.length?`<div class="score-gaps">${icon('trend')}<div>变化原因：${escapeHtml(deltaReasons.join('；'))}</div></div>`:''}
        ${staleNotice}
      </div>
      <div class="score-dims">${dimensions}</div>
    </div>
    <div class="score-foot">
      <div class="score-history" aria-label="最近评分趋势">${history}</div>
      <div class="score-foot-note">综合分按饮食 35% · 训练 25% · 恢复 25% · 活动 15% 加权，缺失分项不按 0 分处理。点击分项可查看依据；评分后数据变化会提示待重算。</div>
    </div>`;
}
function goalOnDate(date) {
  const phases = [...(goals.phases ?? [])].sort((a, b) => a.start.localeCompare(b.start));
  const phase = phases.find((item) => item.start <= date && (!item.end || date <= item.end)) || null;
  return {
    id: phase?.id ?? null,
    name: phase?.name ?? "档案默认",
    type: phase?.type ?? "maintain",
    start: phase?.start ?? null,
    end: phase?.end ?? null,
    targetWeightKg: phase?.targetWeightKg ?? null,
    targetWeightRangeKg: phase?.targetWeightRangeKg ?? profile.body?.assessmentRangeKg ?? [60, 80],
    targetBodyfatPct: phase?.targetBodyfatPct ?? null,
    targetWaistCm: phase?.targetWaistCm ?? null,
    proteinTargetG: phase?.proteinTargetG ?? profile.nutrition?.proteinTargetG ?? 120,
    trainingDayCalories: phase?.trainingDayCalories ?? profile.nutrition?.trainingDayCalories ?? [2200, 2400],
    restDayCalories: phase?.restDayCalories ?? profile.nutrition?.restDayCalories ?? [1900, 2100],
    trainingDaysPerWeek: phase?.trainingDaysPerWeek ?? null,
    tennisDaysPerWeek: phase?.tennisDaysPerWeek ?? null,
    deloadStartDates: phase?.deloadStartDates ?? [],
    notes: phase?.notes ?? "",
    isDefault: !phase,
  };
}

function goalTypeLabel(type) {
  return PHASE_TYPES.find(([key]) => key === type)?.[1] || type || "自定义";
}

function rangeText(range, unit = "") {
  if (!Array.isArray(range) || range.length !== 2) return "—";
  return `${dec(range[0])}–${dec(range[1])}${unit}`;
}

function goalRangeLabel(goal) {
  if (goal.targetWeightRangeKg) return rangeText(goal.targetWeightRangeKg, " kg");
  if (goal.targetWeightKg) return dec(goal.targetWeightKg) + " kg";
  return "—";
}

function insightMinutes(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  const rounded = Math.round(Number(value));
  return `${Math.floor(rounded / 60)}h${String(rounded % 60).padStart(2, "0")}m`;
}

function auditLevel(day) {
  const core = ["weight", "sleep", "steps", "diet", "training"];
  const states = core.map((key) => day.statuses[key]);
  if (states.every((value) => value === "na")) return "na";
  if (states.every((value) => value === "complete" || value === "rest")) {
    return day.statuses.training === "rest" ? "rest" : "complete";
  }
  if (states.some((value) => value === "complete" || value === "rest")) return "partial";
  return "missing";
}

function jumpInsight(target) {
  showPage("insights");
  window.setTimeout(() => {
    const el = $(target);
    if (el) el.scrollIntoView({ block: "start", behavior: reducedMotion.matches ? "auto" : "smooth" });
  }, 60);
}

function renderOverviewSummary() {
  const box = $("overviewSummary");
  if (!box) return;
  if (!insights?.audit) {
    box.innerHTML = "";
    return;
  }
  const goal = goalOnDate(state.today);
  const audit = insights.audit;
  const week = insights.weekly;
  const measures = insights.measurements;
  const weight = week?.metrics?.find((item) => item.key === "weight");
  const dueText = measures?.dueCount
    ? measures.items.filter((item) => item.status !== "ok").map((item) => item.label).slice(0, 3).join("、")
    : "全部在 14 天周期内";
  box.innerHTML = `
    <section class="card summary-card">
      <div>
        <div class="summary-top"><h3>${icon("spark")}当前阶段</h3><span class="summary-pill">${escapeHtml(goalTypeLabel(goal.type))}</span></div>
        <div class="summary-value">${escapeHtml(goal.name)}</div>
        <div class="summary-sub">目标区间 ${escapeHtml(goalRangeLabel(goal))} · 蛋白 ${dec(goal.proteinTargetG)} g<br>训练日 ${rangeText(goal.trainingDayCalories)} · 休息日 ${rangeText(goal.restDayCalories)} kcal</div>
      </div>
      <button type="button" data-overview-jump="goalCard">管理目标阶段 ${icon("right")}</button>
    </section>
    <section class="card summary-card">
      <div>
        <div class="summary-top"><h3>${icon("check")}近 30 天数据体检</h3><span class="summary-pill ${audit.completeness.percent >= 90 ? "good" : audit.completeness.percent >= 70 ? "" : "warn"}">${audit.completeness.percent}%</span></div>
        <div class="summary-value">${audit.completeness.completed}/${audit.completeness.expected}</div>
        <div class="summary-sub">${escapeHtml(audit.summary)}</div>
      </div>
      <button type="button" data-overview-jump="auditCard">查看缺项与行动 ${icon("right")}</button>
    </section>
    <section class="card summary-card">
      <div>
        <div class="summary-top"><h3>${icon("ruler")}周报与围度</h3><span class="summary-pill ${measures?.dueCount ? "warn" : "good"}">${measures?.dueCount ? measures.dueCount + " 项待测" : "周期正常"}</span></div>
        <div class="summary-value">${weight?.current != null ? dec(weight.current) + " kg" : "—"}</div>
        <div class="summary-sub">${weight?.n ? "近 7 日均重 · " + weight.n + " 次称重" : "近 7 天暂无均重"}<br>围度：${escapeHtml(dueText)}</div>
      </div>
      <button type="button" data-overview-jump="weeklyCard">打开周报与恢复分析 ${icon("right")}</button>
    </section>`;
  box.querySelectorAll("[data-overview-jump]").forEach((button) => {
    button.onclick = () => jumpInsight(button.dataset.overviewJump);
  });
}

function metricDisplay(metric, value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  if (metric.key === "weight") return dec(number);
  if (metric.key === "protein") return dec(number);
  if (metric.key === "sleep") return Math.round(number) + "m";
  if (metric.key === "steps") return comma(number);
  if (metric.key === "gap" || metric.key === "intake" || metric.key === "sodium") return comma(number);
  if (metric.key === "fiber") return dec(number);
  return String(number);
}

function deltaDisplay(metric) {
  if (metric.change === null || metric.change === undefined || !Number.isFinite(Number(metric.change))) return '<span>—</span>';
  const number = Number(metric.change);
  if (number === 0) return '<span>持平</span>';
  const positive = number > 0;
  const text = (positive ? "+" : "") + (metric.key === "steps" || metric.key === "gap" || metric.key === "intake" || metric.key === "sodium" ? comma(number) : dec(number));
  return `<span class="${positive ? "up" : "down"}">${text}</span>`;
}

function renderAudit() {
  const audit = insights.audit;
  const body = $("auditBody");
  if (!audit) {
    body.innerHTML = empty("数据体检暂不可用");
    return;
  }
  const calendar = audit.calendar.map((day) => {
    const level = auditLevel(day);
    const titles = [
      day.date,
      level === "complete" ? "核心项齐全" : level === "rest" ? "核心项齐全 · 计划休息" : level === "na" ? "标记为漏记/不适用" : "缺 " + (day.missing.join("、") || "记录"),
      day.tags.length ? "情境：" + day.tags.map(contextTagLabel).join("、") : "",
      day.weighing ? "称重：" + weighingLabel(day.weighing) : "",
      day.deload ? "减载周" : "",
    ].filter(Boolean).join("\n");
    return `<button type="button" class="audit-day" data-audit-date="${day.date}" data-level="${level}" title="${escapeHtml(titles)}">
      <b>${day.date.slice(5)}</b>
      <small>${level === "complete" ? "齐全" : level === "rest" ? "休息" : level === "na" ? "不适用" : day.missing.length ? "缺 " + day.missing.length + " 项" : "完整"}</small>
      ${day.tags.length || day.deload ? '<i class="audit-tags"></i>' : ""}
    </button>`;
  }).join("");
  const freshness = audit.freshness.map((item) => {
    const status = item.status === "fresh" ? "最新" : item.status === "recent" ? "较近" : item.status === "stale" ? "偏旧" : "无记录";
    const detail = item.date ? `${md(item.date)} · ${item.daysAgo === 0 ? "今天" : item.daysAgo + " 天前"}` : "暂无记录";
    return `<div class="fresh-row"><span>${escapeHtml(item.label)}</span><small class="${item.status === "fresh" ? "ok" : item.status === "missing" || item.status === "stale" ? "warn" : ""}">${escapeHtml(detail)} · ${status}</small></div>`;
  }).join("");
  const actions = audit.actions.slice(0, 10).map((action) => `
    <div class="action-row">
      <div><span>${escapeHtml(action.label)}</span><br><small>${action.status === "partial" ? "部分记录" : "缺失"}</small></div>
      <button type="button" data-insight-action="${escapeHtml(action.page)}" data-date="${action.date}" data-field="${escapeHtml(action.field)}">前往</button>
    </div>`).join("");
  body.innerHTML = `
    <div class="insight-section-title">
      <h2>${icon("check")}近 30 天数据体检</h2>
      <span class="small">${escapeHtml(audit.summary)}</span>
    </div>
    <div class="audit-calendar">${calendar}</div>
    <div class="audit-legend">
      <span><i class="complete"></i>齐全</span><span><i class="rest"></i>计划休息</span>
      <span><i class="partial"></i>部分/待确认</span><span><i class="missing"></i>缺失</span>
      <span>紫点：情境标签或减载周</span>
    </div>
    <div class="pair" style="margin-top:15px">
      <div><h3 style="font-size:13px;margin:0 0 8px">数据新鲜度</h3><div class="fresh-list">${freshness}</div></div>
      <div><h3 style="font-size:13px;margin:0 0 8px">待补录行动 · ${audit.actions.length}</h3><div class="action-list">${actions || '<div class="small">近期核心记录没有明显缺口。</div>'}</div></div>
    </div>`;
  body.querySelectorAll("[data-audit-date]").forEach((button) => {
    button.onclick = () => editDate(button.dataset.auditDate);
  });
  body.querySelectorAll("[data-insight-action]").forEach((button) => {
    button.onclick = () => {
      const { insightAction: page, date, field } = button.dataset;
      if (page === "energy") {
        $("foodDate").value = date;
        showPage("energy");
        if (field === "fiber" || field === "sodium") openNutrition(date);
        else window.setTimeout(() => $("energyDetail")?.scrollIntoView({ block: "start" }), 50);
        return;
      }
      editDate(date);
      window.setTimeout(() => {
        const target = field === "weight" ? $("f_weight_kg") : field === "steps" ? $("f_steps") : null;
        if (!target) return;
        const details = target.closest("details");
        if (details) details.open = true;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "center", behavior: "smooth" });
      }, 120);
    };
  });
}

function renderWeekly() {
  const week = insights.weekly;
  const body = $("weeklyBody");
  if (!week) {
    body.innerHTML = empty("周报暂不可用");
    return;
  }
  const rows = week.metrics.map((metric) => `
    <div class="metric-compare-row">
      <span>${escapeHtml(metric.label)} <small>${escapeHtml(metric.unit)}</small></span>
      <strong>${metricDisplay(metric, metric.current)}</strong>
      ${deltaDisplay(metric)}
      <span>${metricDisplay(metric, metric.previous)}</span>
    </div>`).join("");
  const actions = week.actions.map((text) => `<div class="action-row"><span>${escapeHtml(text)}</span></div>`).join("");
  body.innerHTML = `
    <div class="insight-section-title">
      <h2>${icon("trend")}最近 7 天周报</h2>
      <span class="small">${week.start} 至 ${week.end}</span>
    </div>
    <div class="metric-compare-row"><span>指标</span><strong>本期</strong><span>变化</span><span>上期</span></div>
    <div class="metric-compare">${rows}</div>
    ${week.deloadDays ? `<p class="insight-note">本周包含 ${week.deloadDays} 天减载标记。</p>` : ""}
    <div class="insight-section-title" style="margin-top:14px"><h3 style="font-size:13px;margin:0">本周行动提示</h3></div>
    <div class="insight-list">${actions}</div>
    <p class="insight-note">均值只计已确认完整日或有效记录日；缺测不按 0 处理。蛋白目标按当天生效的阶段目标判断。</p>`;
}

function renderMeasurements() {
  const data = insights.measurements;
  const body = $("measureBody");
  if (!data) {
    body.innerHTML = empty("围度提醒暂不可用");
    return;
  }
  const cards = data.items.map((item) => {
    const stateText = item.status === "missing" ? "尚无记录" : item.status === "due" ? "已到期" : "周期内";
    const detail = item.lastDate ? `${md(item.lastDate)} · ${item.daysAgo} 天前` : "等待首次测量";
    return `<div class="measure-card" data-status="${item.status}">
      <strong>${escapeHtml(item.label)}</strong>
      <span>${item.lastValue !== null ? dec(item.lastValue) + " cm" : "—"}<br>${detail} · ${stateText}</span>
      <button type="button" data-measure-field="${item.field}">${item.status === "ok" ? "复测记录" : "去补测"}</button>
    </div>`;
  }).join("");
  body.innerHTML = `
    <div class="insight-section-title">
      <h2>${icon("ruler")}围度复测提醒</h2>
      <span class="small">${escapeHtml(data.summary)}</span>
    </div>
    <div class="measure-grid">${cards}</div>`;
  body.querySelectorAll("[data-measure-field]").forEach((button) => {
    button.onclick = () => focusMeasurement(button.dataset.measureField);
  });
}

function focusMeasurement(field) {
  if (!field) return;
  editDate(state.today);
  window.setTimeout(() => {
    const target = $("f_" + field);
    if (!target) return;
    $("measureDetails").open = true;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center", behavior: reducedMotion.matches ? "auto" : "smooth" });
  }, 120);
}

function syncedGirthLatest(key, maxDate = state.today) {
  let latestRecord = null;
  for (const day of Object.values(measurements.days || {})) {
    if (!day || day.date > maxDate) continue;
    const value = numeric(day.metrics?.[key]?.value);
    if (value === null) continue;
    if (!latestRecord || day.date > latestRecord.date) latestRecord = { date: day.date, value };
  }
  return latestRecord;
}

function regionSamples(site) {
  const synced = site.synced;
  const samples = [];
  for (const day of Object.values(measurements.days)) {
    if (day.date > state.today) continue;
    const sides = synced.map(key => numeric(day.metrics?.[key]?.value));
    if (sides.some(v => v !== null)) samples.push({date:day.date, sides});
  }
  return samples.sort((a,b)=>b.date.localeCompare(a.date));
}

function measureChange(value,previous,date) {
  if (value == null || previous == null) return "";
  return "较 "+md(date)+(value===previous?" 持平":" "+changeText(value,previous)+" cm");
}

function regionDetail(site) {
  const main = rows.filter(row => row.date<=state.today && numeric(row[site.field])!==null);
  const last = main.at(-1);
  const previous = main.at(-2);
  const result = [];
  if (last) {
    const delta = previous ? measureChange(numeric(last[site.field]),numeric(previous[site.field]),previous.date) : "";
    result.push("<p>"+site.name+" "+numeric(last[site.field])+" cm · "+md(last.date)+(delta?" · "+delta:"")+"</p>");
  }
  if (!site.synced) return result.join("");
  const records = regionSamples(site);
  const latest = records[0];
  if (!latest) return result.join("");
  const pair = latest.sides.length===2;
  const parts = latest.sides.map((v,i)=>{
    const side = pair ? (i===0?"左 ":"右 ") : "";
    const prior = records.slice(1).find(day=>day.sides[i]!=null);
    if (v==null && prior) return side+prior.sides[i]+" cm（"+md(prior.date)+"）";
    const delta = prior ? measureChange(v,prior.sides[i],prior.date) : "";
    return side+(v==null?"—":v+" cm")+(delta?"（"+delta+"）":"");
  });
  result.push("<p>"+site.syncedName+" · "+md(latest.date)+"<br>"+parts.join("　")+"</p>");
  const [left,right] = latest.sides;
  if (pair && left!=null && right!=null) {
    const maximum = Math.max(left,right,1);
    const bar = value => '<i style="--fraction:'+100*value/maximum+'%"></i>';
    result.push('<div class="arm-bars">左'+bar(left)+
      '<b>相差 '+Number(Math.abs(left-right).toFixed(2))+' cm</b>'+bar(right)+'右</div>');
  }
  return result.join("");
}

function renderSiteInfo() {
  const site = selectedSite;
  const reading = siteReading(site,false);
  const sourceLabel = reading.source==="xunji" ? "训记同步" : "本地固定口径";
  $("siteInfo").innerHTML = '<div class="wm-row"><b>'+reading.name+'</b><small>'+sourceLabel+'</small></div>'+
    (regionDetail(site)||'<p>'+site.hint+'</p>');
  $("goMeasure").hidden = !MEASURE_FIELDS.includes(site.field);
  $("measureTip").textContent = $("goMeasure").hidden ? "扩展围度由训记同步" : "模型仅按本地围度示意";
}

function renderSiteRows() {
  const box = $("siteRows");
  box.replaceChildren();
  if (measurements.error) {
    const warning = document.createElement("p");
    warning.textContent = measurements.error;
    box.append(warning);
  }
  for (const site of [...sites].sort((a,b)=>a.y-b.y)) {
    const details = regionDetail(site);
    if (!details) continue;
    const row = document.createElement("div");
    row.className = "region-row";
    const button = document.createElement("button");
    button.className = "text-btn";
    button.textContent = siteReading(site,false).name;
    button.onclick = ()=>{
      selectedSite = site;
      $("siteDetails").open = false;
      drawBody("bodyMap");
      scenes.get("bodyMap").buttons[sites.indexOf(site)].focus();
    };
    row.append(button);
    const content = document.createElement("span");
    content.innerHTML = details;
    row.append(content);
    box.append(row);
  }
  if (!box.childElementCount) box.textContent = "记录围度后可查看左右对比";
}
$("siteDetails").ontoggle = ()=>{
  if ($("siteDetails").open) renderSiteRows();
};

function renderGoals() {
  const body = $("goalBody");
  if (!body) return;
  const current = goalOnDate(state.today);
  const phases = [...(goals.phases ?? [])].sort((a, b) => a.start.localeCompare(b.start));
  const phaseCards = phases.map((phase) => {
    const active = phase.id === current.id;
    const metrics = [];
    if (phase.targetWeightRangeKg) metrics.push("目标 " + rangeText(phase.targetWeightRangeKg, " kg"));
    else if (phase.targetWeightKg) metrics.push("目标 " + dec(phase.targetWeightKg) + " kg");
    if (phase.targetBodyfatPct) metrics.push("体脂 " + dec(phase.targetBodyfatPct) + "%");
    if (phase.targetWaistCm) metrics.push("腰围 " + dec(phase.targetWaistCm) + " cm");
    if (phase.proteinTargetG) metrics.push("蛋白 " + dec(phase.proteinTargetG) + " g");
    if (phase.trainingDayCalories) metrics.push("训练日 " + rangeText(phase.trainingDayCalories));
    if (phase.restDayCalories) metrics.push("休息日 " + rangeText(phase.restDayCalories));
    if (phase.trainingDaysPerWeek !== null) metrics.push("力量 " + phase.trainingDaysPerWeek + " 天/周");
    if (phase.tennisDaysPerWeek !== null) metrics.push("网球 " + phase.tennisDaysPerWeek + " 天/周");
    return `<article class="goal-phase ${active ? "active" : ""}">
      <div>
        <h3>${escapeHtml(phase.name)}<span class="phase-type">${escapeHtml(goalTypeLabel(phase.type))}</span>${active ? '<span class="summary-pill good">当前生效</span>' : ""}</h3>
        <p>${phase.start} 至 ${phase.end || "长期"} · 修订 ${goals.revision}</p>
        ${metrics.length ? `<div class="goal-metrics">${metrics.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>` : ""}
        ${phase.notes ? `<p>${escapeHtml(phase.notes)}</p>` : ""}
      </div>
      <div class="goal-actions">
        <button type="button" data-goal-edit="${escapeHtml(phase.id)}">编辑</button>
        <button type="button" data-goal-delete="${escapeHtml(phase.id)}">删除</button>
      </div>
    </article>`;
  }).join("");
  body.innerHTML = `
    <div class="insight-section-title">
      <h2>${icon("spark")}目标阶段</h2>
      <span class="small">当前：${escapeHtml(current.name)} · ${escapeHtml(goalTypeLabel(current.type))}</span>
    </div>
    <p class="small">未命中任何阶段时回退档案默认目标。每个阶段可单独设置减载周、热量区间和蛋白目标。</p>
    <div class="goal-timeline">${phaseCards || empty("还没有分阶段目标，当前使用档案默认值。")}</div>`;
  body.querySelectorAll("[data-goal-edit]").forEach((button) => {
    button.onclick = () => openGoalDialog(phases.find((item) => item.id === button.dataset.goalEdit));
  });
  body.querySelectorAll("[data-goal-delete]").forEach((button) => {
    button.onclick = () => deleteGoalPhase(button.dataset.goalDelete);
  });
}

function metricNumber(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function openGoalDialog(phase = null) {
  const form = $("goalForm");
  form.reset();
  $("goalError").textContent = "";
  $("goalType").innerHTML = PHASE_TYPES.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  $("goalId").value = phase?.id || "";
  $("goalDialogTitle").innerHTML = `${icon("spark")}${phase ? "编辑目标阶段" : "新增目标阶段"}`;
  $("goalName").value = phase?.name || "";
  $("goalType").value = phase?.type || "cut";
  $("goalStart").value = phase?.start || state.today;
  $("goalEnd").value = phase?.end || "";
  $("goalWeight").value = phase?.targetWeightKg ?? "";
  $("goalBodyfat").value = phase?.targetBodyfatPct ?? "";
  $("goalWaist").value = phase?.targetWaistCm ?? "";
  $("goalRangeLow").value = phase?.targetWeightRangeKg?.[0] ?? "";
  $("goalRangeHigh").value = phase?.targetWeightRangeKg?.[1] ?? "";
  $("goalProtein").value = phase?.proteinTargetG ?? "";
  $("goalTrainDays").value = phase?.trainingDaysPerWeek ?? "";
  $("goalTennisDays").value = phase?.tennisDaysPerWeek ?? "";
  $("goalTrainLow").value = phase?.trainingDayCalories?.[0] ?? "";
  $("goalTrainHigh").value = phase?.trainingDayCalories?.[1] ?? "";
  $("goalRestLow").value = phase?.restDayCalories?.[0] ?? "";
  $("goalRestHigh").value = phase?.restDayCalories?.[1] ?? "";
  $("goalDeload").value = (phase?.deloadStartDates ?? []).join("\n");
  $("goalNotes").value = phase?.notes || "";
  $("goalDialog").showModal();
}

function goalRangeValue(lowId, highId, label) {
  const low = metricNumber($(lowId).value);
  const high = metricNumber($(highId).value);
  if (low === null && high === null) return null;
  if (low === null || high === null) throw Error(label + "需要同时填写上下限");
  return [low, high];
}

function readGoalForm() {
  const name = $("goalName").value.trim();
  if (!name) throw Error("阶段名称不能为空");
  const deload = $("goalDeload").value.split(/[\s,，;；]+/).map((item) => item.trim()).filter(Boolean);
  return {
    id: $("goalId").value || undefined,
    name,
    type: $("goalType").value,
    start: $("goalStart").value,
    end: $("goalEnd").value || "",
    targetWeightKg: metricNumber($("goalWeight").value),
    targetWeightRangeKg: goalRangeValue("goalRangeLow", "goalRangeHigh", "体重评估区间"),
    targetBodyfatPct: metricNumber($("goalBodyfat").value),
    targetWaistCm: metricNumber($("goalWaist").value),
    proteinTargetG: metricNumber($("goalProtein").value),
    trainingDayCalories: goalRangeValue("goalTrainLow", "goalTrainHigh", "训练日热量"),
    restDayCalories: goalRangeValue("goalRestLow", "goalRestHigh", "休息日热量"),
    trainingDaysPerWeek: metricNumber($("goalTrainDays").value),
    tennisDaysPerWeek: metricNumber($("goalTennisDays").value),
    deloadStartDates: deload,
    notes: $("goalNotes").value.trim(),
  };
}

async function persistGoals(nextPhases) {
  const response = await fetch("/api/goals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ revision: goals.revision, phases: nextPhases }),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw Error(data.error || "目标阶段保存失败");
  goals = data.goals;
  if (data.insights) insights = data.insights;
  renderGoals();
  renderOverviewSummary();
  if (activePage === "review") renderReview();
  if (activePage === "insights") renderInsights();
  if (activePage === "overview") renderPlots();
  return data;
}

async function deleteGoalPhase(id) {
  const phase = (goals.phases ?? []).find((item) => item.id === id);
  if (!phase) return;
  if (!confirm(`确定删除目标阶段「${phase.name}」吗？删除后仍会先保留 goals.json 备份。`)) return;
  try {
    await persistGoals((goals.phases ?? []).filter((item) => item.id !== id));
    showBanner("ok", `已删除目标阶段「${phase.name}」。`);
  } catch (error) {
    showBanner("err", error.message);
  }
}

function renderTrainingInsights() {
  const training = insights.training;
  const body = $("trainingInsightBody");
  if (!training) {
    body.innerHTML = empty("训练进步暂不可用");
    return;
  }
  const balanceLabels = { push: "推", pull: "拉", legs: "腿", core: "核心", other: "其他" };
  const balanceColors = { push: teal, pull: blue, legs: orange, core: violet, other: "var(--muted)" };
  const maxBalance = Math.max(1, ...Object.values(training.balance ?? {}));
  const bars = Object.entries(balanceLabels).map(([key, label]) => `
    <div class="balance-item">
      <span>${label}</span>
      <b>${training.balance?.[key] ?? 0} 组</b>
      ${progressRail(training.balance?.[key] ?? 0, maxBalance, balanceColors[key])}
    </div>`).join("");
  const modeLabel = { loaded: "负重", assisted: "辅助引体", bodyweight: "自重" };
  const exercises = (training.exercises ?? []).slice(0, 8).map((item) => {
    const latest = item.latest;
    const load = item.mode === "loaded" ? `${dec(latest.maxLoad)} kg` : item.mode === "assisted" ? `辅助 ${dec(latest.maxLoad)} kg` : "自重";
    const badges = [
      `<span class="mode-badge">${modeLabel[item.mode] || item.mode}</span>`,
      item.isPR ? '<span class="pr-badge">PR</span>' : "",
      item.stall ? '<span class="stall-badge">可能停滞</span>' : "",
    ].filter(Boolean).join("");
    return `<article class="exercise-card">
      <div class="exercise-card-head"><strong>${escapeHtml(item.name)}</strong><div>${badges}</div></div>
      <div class="exercise-card-meta">
        <span>最近 ${item.lastDate}</span><span>${latest.sets} 组 · ${latest.totalReps} 次</span>
        <span>${load}</span><span>RPE ${dec(latest.avgRpe)}</span>
      </div>
      <div class="exercise-card-meta">
        ${item.mode === "loaded" && item.bestE1rm ? `<span>估算 1RM ${dec(item.bestE1rm)} kg</span>` : ""}
        <span>最好次数 ${item.bestReps}</span><span>共 ${item.sessionCount} 次</span>
      </div>
      <p>${escapeHtml(item.suggestion)}</p>
      <button type="button" data-open-exercise="${escapeHtml(item.name)}">在复盘中查看</button>
    </article>`;
  }).join("");
  body.innerHTML = `
    <div class="insight-section-title">
      <h2>${icon("dumbbell")}训练进步与结构</h2>
      <span class="small">近 28 天 ${training.totalSessions28} 次主训 · ${training.totalSets28} 正式组</span>
    </div>
    <div class="balance-bars">${bars}</div>
    <p class="small">${escapeHtml(training.balanceHint)} · 腹肌动作按核心统计；辅助引体重量越低代表能力越强；自重动作按总次数比较。</p>
    <div class="insight-section-title" style="margin-top:16px">
      <h3 style="font-size:13px;margin:0">动作表现</h3>
      <span class="small">${training.recentPRs?.length ? "近期 PR " + training.recentPRs.length + " 项" : "近期暂无新 PR"} · 停滞 ${training.stalls?.length ?? 0} 项</span>
    </div>
    <div class="training-insight-grid">${exercises || empty("还没有可分析的力量训练逐组明细")}</div>`;
  body.querySelectorAll("[data-open-exercise]").forEach((button) => {
    button.onclick = () => {
      reviewMove = button.dataset.openExercise;
      reviewMode = "strength";
      reviewSpan = 90;
      reviewOffset = 0;
      for (const item of $("reviewMode").children) item.setAttribute("aria-pressed", String(item.dataset.view === "strength"));
      for (const item of $("reviewPeriod").children) item.setAttribute("aria-pressed", String(item.dataset.span === "90"));
      showPage("review");
    };
  });
}

function renderSleepInsights() {
  const sleep = insights.sleep;
  const body = $("sleepInsightBody");
  if (!sleep) {
    body.innerHTML = empty("睡眠规律暂不可用");
    return;
  }
  const recent = sleep.recent.map((item) => `
    <tr><td>${item.date}</td><td>${insightMinutes(item.actualMin)}</td><td>${item.score ?? "—"}</td>
    <td>${item.remPct != null ? dec(item.remPct) + "%" : "—"}</td><td>${item.deepPct != null ? dec(item.deepPct) + "%" : "—"}</td>
    <td>${item.deltaMin != null ? (item.deltaMin >= 0 ? "+" : "") + item.deltaMin + "m" : "—"}</td></tr>`).join("");
  body.innerHTML = `
    <div class="insight-section-title">
      <h2>${icon("moon")}睡眠规律与恢复</h2>
      <span class="small">近 30 天 · ${sleep.recordedDays} 天有记录</span>
    </div>
    <div class="meal-cards">
      <div class="meal-card"><strong>${insightMinutes(sleep.avgActualMin)}</strong><span>平均实睡</span></div>
      <div class="meal-card"><strong>${sleep.totalDebtMin === null ? "—" : insightMinutes(sleep.totalDebtMin)}</strong><span>累计睡眠债</span></div>
      <div class="meal-card"><strong>${escapeHtml(sleep.regularity.label)}</strong><span>入睡/醒来规律性</span></div>
      <div class="meal-card"><strong>${sleep.avgScore ?? "—"}</strong><span>平均睡眠评分</span></div>
    </div>
    <div class="insight-list">
      <div class="fresh-row"><span>REM / 深睡占比</span><small>${sleep.remPct != null ? dec(sleep.remPct) + "%" : "—"} / ${sleep.deepPct != null ? dec(sleep.deepPct) + "%" : "—"}</small></div>
      <div class="fresh-row"><span>入睡时间波动</span><small>${sleep.bedtimeStdMin != null ? sleep.bedtimeStdMin + " 分钟" : "样本不足"}</small></div>
      <div class="fresh-row"><span>醒来时间波动</span><small>${sleep.wakeStdMin != null ? sleep.wakeStdMin + " 分钟" : "样本不足"}</small></div>
      <div class="fresh-row"><span>实睡 ↔ 主观精力</span><small>${sleep.correlations.sleepVsEnergy.r ?? "—"} · ${escapeHtml(sleep.correlations.sleepVsEnergy.text)}（n=${sleep.correlations.sleepVsEnergy.n}）</small></div>
      <div class="fresh-row"><span>实睡 ↔ 平均 RPE</span><small>${sleep.correlations.sleepVsRpe.r ?? "—"} · ${escapeHtml(sleep.correlations.sleepVsRpe.text)}（n=${sleep.correlations.sleepVsRpe.n}）</small></div>
    </div>
    <p class="insight-note">${escapeHtml(sleep.summary)} 午睡与分段睡眠按醒来日期归属，规律性取每日主睡或第一段入睡/醒来时间。</p>
    <div class="tbl-wrap"><table class="insight-table"><thead><tr><th>日期</th><th>实睡</th><th>评分</th><th>REM%</th><th>深睡%</th><th>较目标</th></tr></thead><tbody>${recent || '<tr><td colspan="6">暂无睡眠记录</td></tr>'}</tbody></table></div>`;
}

function renderMealInsights() {
  const meals = insights.meals;
  const body = $("mealInsightBody");
  if (!meals) {
    body.innerHTML = empty("餐次分析暂不可用");
    return;
  }
  const mealRows = meals.mealTypeAverages.map((item) => `
    <tr><td>${escapeHtml(item.label)}</td><td>${item.count}</td><td>${item.avgCal != null ? comma(item.avgCal) : "—"}</td>
    <td>${item.avgProtein != null ? dec(item.avgProtein) : "—"}</td><td>${item.avgCarbs != null ? dec(item.avgCarbs) : "—"}</td>
    <td>${item.avgFat != null ? dec(item.avgFat) : "—"}</td></tr>`).join("");
  const highSodium = meals.highSodiumMeals.slice(0, 5).map((item) => `
    <div class="action-row"><span>${md(item.date)} · ${escapeHtml(item.label)} · ${comma(item.sodium)} mg</span>
    <button type="button" data-meal-nutrition="${item.date}">查看</button></div>`).join("");
  const recent = meals.recent.slice(0, 5).map((day) => `
    <tr><td>${md(day.date)}</td><td>${day.meals.length}</td><td>${day.protein != null ? dec(day.protein) + " g" : "—"}</td>
    <td>${day.largestProteinMeal ? escapeHtml(day.largestProteinMeal.label) + " " + dec(day.largestProteinMeal.protein) + " g" : "—"}</td></tr>`).join("");
  body.innerHTML = `
    <div class="insight-section-title">
      <h2>${icon("leaf")}餐次营养</h2>
      <span class="small">近 30 天 · ${meals.recordedDays} 天有确认餐次</span>
    </div>
    <div class="meal-cards">
      <div class="meal-card"><strong>${meals.avgMealsPerDay ?? "—"}</strong><span>日均餐次</span></div>
      <div class="meal-card"><strong>${meals.avgProteinPerMeal != null ? dec(meals.avgProteinPerMeal) + " g" : "—"}</strong><span>平均每餐蛋白</span></div>
      <div class="meal-card"><strong>${meals.postworkout.avgProtein != null ? dec(meals.postworkout.avgProtein) + " g" : "—"}</strong><span>练后餐蛋白 · ${meals.postworkout.days} 天</span></div>
      <div class="meal-card"><strong>${meals.highSodiumMeals.length}</strong><span>高钠餐次提示</span></div>
    </div>
    <p class="insight-note">${escapeHtml(meals.summary)} 单餐蛋白按有蛋白快照的餐次求均值；钠仅覆盖可匹配的通用食材。</p>
    <div class="tbl-wrap"><table class="insight-table"><thead><tr><th>餐型</th><th>天数</th><th>均热量</th><th>蛋白 g</th><th>碳水 g</th><th>脂肪 g</th></tr></thead><tbody>${mealRows || '<tr><td colspan="6">暂无餐次</td></tr>'}</tbody></table></div>
    ${highSodium ? `<div class="insight-section-title" style="margin-top:14px"><h3 style="font-size:13px;margin:0">高钠餐次</h3></div><div class="insight-list">${highSodium}</div>` : ""}
    <div class="insight-section-title" style="margin-top:14px"><h3 style="font-size:13px;margin:0">最近 5 天</h3></div>
    <div class="tbl-wrap"><table class="insight-table"><thead><tr><th>日期</th><th>餐次</th><th>蛋白合计</th><th>蛋白最高餐</th></tr></thead><tbody>${recent || '<tr><td colspan="4">暂无记录</td></tr>'}</tbody></table></div>`;
  body.querySelectorAll("[data-meal-nutrition]").forEach((button) => {
    button.onclick = () => openNutrition(button.dataset.mealNutrition);
  });
}

function renderSnapshots() {
  const body = $("snapshotBody");
  if (!body) return;
  const rows = dataSnapshots.slice(0, 10).map((item) => {
    const date = item.createdAt ? new Date(item.createdAt).toLocaleString("zh-CN") : item.name;
    const label = item.label ? " · " + item.label : "";
    return `<div class="snapshot-row">
      <div><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(date + label)} · ${item.fileCount} 个文件 · ${(item.sizeBytes / 1024).toFixed(1)} KB</small></div>
      <button type="button" data-snapshot-restore="${escapeHtml(item.name)}">恢复</button>
    </div>`;
  }).join("");
  body.innerHTML = `
    <div class="insight-section-title">
      <h2>${icon("database")}本地快照与恢复</h2>
      <span class="small">${dataSnapshots.length} 个快照</span>
    </div>
    <p class="small">快照包含健康主表及运行时数据文件，不包含 profile.json、同步缓存、旧备份和截图。恢复前会自动再做一份 pre-restore 快照。</p>
    <div class="snapshot-controls">
      <input id="snapshotLabel" type="text" maxlength="24" placeholder="快照标签（可选）">
      <button type="button" class="primary" id="snapshotCreate"><i data-icon="save"></i>创建快照</button>
    </div>
    <div class="snapshot-list">${rows || '<div class="small">还没有本地快照。</div>'}</div>`;
  $("snapshotCreate").onclick = createSnapshotFromUi;
  body.querySelectorAll("[data-snapshot-restore]").forEach((button) => {
    button.onclick = () => restoreSnapshotFromUi(button.dataset.snapshotRestore);
  });
}

async function createSnapshotFromUi() {
  const button = $("snapshotCreate");
  if (!button) return;
  button.disabled = true;
  try {
    const response = await fetch("/api/backup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: $("snapshotLabel")?.value.trim() || "" }),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw Error(data.error || "快照创建失败");
    dataSnapshots = data.snapshots ?? dataSnapshots;
    renderSnapshots();
    showBanner("ok", `已创建本地快照 ${data.snapshot.name}。`);
  } catch (error) {
    showBanner("err", "快照创建失败：" + error.message);
  } finally {
    if ($("snapshotCreate")) $("snapshotCreate").disabled = false;
  }
}

async function restoreSnapshotFromUi(name) {
  if (!confirm(`确定恢复到快照 ${name} 吗？\n\n恢复前系统会自动创建预恢复快照；恢复后页面会重新载入本地数据。`)) return;
  lockUI(true);
  try {
    const response = await fetch("/api/snapshots/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, confirm: true }),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw Error(data.error || "快照恢复失败");
    await loadData(true);
    displayPage();
    showBanner("ok", `已从 ${name} 恢复。恢复前快照：${data.safetySnapshot}。`);
  } catch (error) {
    showBanner("err", "快照恢复失败：" + error.message);
  } finally {
    lockUI(false);
  }
}

function renderScoreAudit() {
  const body = $("scoreAuditBody");
  if (!body) return;
  const records = Object.values(scores?.days ?? {}).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  const rows = records.map((record) => {
    const stale = record.stale === true ? "待重算" : record.stale === false ? "有效" : "旧版";
    const staleClass = record.stale === true ? "warn" : record.stale === false ? "good" : "";
    const details = [
      `规则 ${record.rubricVersion || "legacy"}`,
      `模型 ${record.model || "—"}`,
      record.evidenceHash ? `指纹 ${record.evidenceHash.slice(0, 10)}…` : "无证据指纹",
      (record.deltaReasons ?? []).length ? "变化：" + record.deltaReasons.join("；") : "",
    ].filter(Boolean).join(" · ");
    return `<div class="score-audit-row" data-stale="${record.stale === true}">
      <strong>${record.date}</strong><b>${record.overall}</b>
      <small>${escapeHtml(details)}</small>
      <span class="summary-pill score-audit-flag ${staleClass}">${stale}</span>
    </div>`;
  }).join("");
  body.innerHTML = `
    <div class="insight-section-title">
      <h2>${icon("spark")}AI 评分审计</h2>
      <span class="small">${records.length} 条最近评分</span>
    </div>
    <p class="small">评分保存规则版本、模型、数据指纹和变化原因。数据在评分后又被修正时显示「待重算」，系统不会自动把旧分当成最新结论。</p>
    <div class="score-audit-list">${rows || '<div class="small">还没有保存的 AI 评分。</div>'}</div>`;
}

function renderInsights() {
  if (activePage !== "insights" || !state.today) return;
  if (insights?.error) {
    $("insightHeadline").innerHTML = `<section class="card"><h2>${icon("info")}洞察暂不可用</h2><p>${escapeHtml(insights.error)}</p></section>`;
    return;
  }
  const audit = insights.audit;
  const week = insights.weekly;
  const goal = goalOnDate(state.today);
  const measures = insights.measurements;
  $("insightScope").textContent = audit ? `体检窗口 ${audit.start} 至 ${audit.end} · 周报 ${week?.start} 至 ${week?.end}` : "";
  if (audit) {
    const weightMetric = week?.metrics?.find((item) => item.key === "weight");
    $("insightHeadline").innerHTML = `
      <div class="insight-kpi"><span>当前阶段</span><strong>${escapeHtml(goal.name)}</strong><small>${escapeHtml(goalTypeLabel(goal.type))} · 目标区间 ${escapeHtml(goalRangeLabel(goal))}</small></div>
      <div class="insight-kpi"><span>核心记录完整度</span><strong>${audit.completeness.percent}%</strong><small>${audit.completeness.completed}/${audit.completeness.expected} 项 · ${audit.completeness.fullyCompleteDays} 天全齐</small></div>
      <div class="insight-kpi"><span>近 7 日均重</span><strong>${weightMetric?.current != null ? dec(weightMetric.current) + " kg" : "—"}</strong><small>${weightMetric?.n ? weightMetric.n + " 次有效称重 · 排除标记日" : "暂无有效称重"}</small></div>
      <div class="insight-kpi"><span>围度提醒</span><strong>${measures?.dueCount ?? "—"} 项</strong><small>${escapeHtml(measures?.summary || "暂无提醒")}</small></div>`;
  }
  renderAudit();
  renderWeekly();
  renderMeasurements();
  renderGoals();
  renderTrainingInsights();
  renderSleepInsights();
  renderMealInsights();
  renderSnapshots();
  renderScoreAudit();
}

function jumpReview(mode){
  reviewOffset=0;
  reviewSpan=7;
  reviewMode=mode;
  for(const button of $('reviewMode').children)button.setAttribute('aria-pressed',button.dataset.view===mode);
  for(const button of $('reviewPeriod').children)button.setAttribute('aria-pressed',button.dataset.span==='7');
  showPage('review');
}
$('dietJump').onclick=()=>jumpReview('diet');
$('strengthJump').onclick=()=>jumpReview('strength');

function periodVisual(days){
  const diet=reviewMode==='diet';
  const weekly=days.length>7;
  const groups=weekly?reviewWeeks(days):days.slice().reverse().map(r=>({label:md(r.date),part:[r]}));
  const records=groups.map(({label,part})=>{
    const meals=part.filter(reviewedMeal);
    const sessions=part.flatMap(r=>r.strength??[]);
    const sets=workSets(sessions);
    const rest=part.every(r=>r.training==='休息');
    const values=diet?['intake','protein','carbs','fat'].map(key=>mean(meals,key).value):
      ['推','拉','腿'].map(type=>sessions.length||rest?workSets(sessions.filter(t=>t.title.startsWith(type))).length:null);
    return {label,values,complete:diet?meals.length:part.filter(r=>r.strength?.length||r.training==='休息').length,size:part.length};
  });
  const titles=diet?['平均摄入 · kcal','平均蛋白质 · g','平均碳水 · g','平均脂肪 · g']:['推 · 正式组','拉 · 正式组','腿 · 正式组'];
  const charts=titles.map((title,index)=>{
    const max=Math.max(0,...records.map(r=>r.values[index]));
    const bars=records.map(r=>{
      const value=r.values[index];
      const number=diet&&index?dec(value):comma(value);
      const partial=r.size<7&&weekly||r.complete<r.size;
      return `<div class="barRow" title="记录 ${r.complete} / ${r.size} 天"><span>${r.label}${partial?' *':''}</span>
        ${progressRail(value,max,reviewColors[index])}<b>${number}</b></div>`;
    }).join('');
    return '<section><h3>'+title+'</h3>'+bars+'</section>';
  });
  $('periodVisual').innerHTML=`<div class="card-title"><h2>${weekly?'每周':'每日'}${diet?'饮食变化':'训练分布'}</h2>
    <span class="small">各列独立刻度 · * 缺记录或不足整期</span></div><div class="compareSeries ${diet?'diet':''}">${charts.join('')}</div>`;
}
function calibrate(end){
  const estimates=[];
  for(let i=0;i<5;i++){
    const last=shiftDate(end,-7*i);
    const first=shiftDate(last,-34);
    const a=meanWeight(rows.filter(r=>r.date>=first&&r.date<=shiftDate(first,6)));
    const b=meanWeight(rows.filter(r=>r.date>=shiftDate(last,-6)&&r.date<=last));
    const intake=mean(energyData.rows.filter(r=>r.date>shiftDate(first,3)&&r.date<=shiftDate(last,-3)
      &&r.synced>r.date&&r.meals>=2),'intake');
    const missing=[];
    if(a.n<4)missing.push('起始周缺 '+(4-a.n)+' 次晨重');
    if(b.n<4)missing.push('结束周缺 '+(4-b.n)+' 次晨重');
    if(intake.n<28)missing.push('缺 '+(28-intake.n)+' 天有效饮食');
    const value=missing.length?missing.join('，'):comma(intake.value+(a.value-b.value)*7700/28)+' kcal/日';
    estimates.push(first+' 至 '+last+'　'+value);
  }
  $('calibration').textContent='维持热量回估 · '+estimates.shift();
  $('calibrationList').innerText=estimates.join('\n');
}
const WATCH_TYPE_LABELS={tennis:'网球',running:'跑步',walking:'步行',cycling:'骑行',strength:'力量',other:'其他'};
const WATCH_LEVELS=['未见柱','低','较低','较高','高'];
function watchTypeLabel(type){return WATCH_TYPE_LABELS[type]||type||'训练'}
function watchEntries(){
  return Object.values(watchWorkouts.days??{}).flatMap(day=>day.workouts??[]).filter(item=>item.type==='tennis')
    .sort((a,b)=>b.date.localeCompare(a.date)||b.start.localeCompare(a.start));
}
function watchSecondsText(sec){
  if(!Number.isFinite(sec))return '—';
  const value=Math.round(sec),h=Math.floor(value/3600),m=Math.floor((value%3600)/60),s=value%60;
  return h?`${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`:`${m}:${String(s).padStart(2,'0')}`;
}
function watchZoneColor(zone){
  return zone===1?blue:zone===2?teal:zone===3?orange:violet;
}
function watchZonesHtml(workout){
  if(!workout.zones?.length){
    return `<div class="watch-zones"><h3>心率区间 <small>未提供区间图</small></h3>
      <p class="watch-foot">可补充手表心率区间截图。</p></div>`;
  }
  const rows=workout.zones.map(zone=>{
    const width=Math.max(0,Math.min(4,zone.level))*25;
    return `<div class="watch-zone" title="${escapeHtml(zone.label)} · ${zone.min_bpm}–${zone.max_bpm} bpm · 相对等级 ${zone.level}">
      <b title="${escapeHtml(zone.label)}">Z${zone.zone} · ${["","低强度","体重管理","有氧","无氧","极限"][zone.zone]} <small>${zone.min_bpm}–${zone.max_bpm}</small></b>
      <span class="rail" style="--tone:${watchZoneColor(zone.zone)}"><i style="width:${width}%"></i></span>
      <em>${escapeHtml(WATCH_LEVELS[zone.level]||'—')}</em>
    </div>`;
  }).join('');
  return `<div class="watch-zones"><h3>心率区间 <small>心率范围 · bpm</small></h3>${rows}
    <p class="watch-foot">条长按截图中各区间的相对时长分档。</p></div>`;
}
function watchStatsHtml(workout){
  const display=workout.display_duration_sec!=null&&workout.display_duration_sec!==workout.duration_sec
    ?'顶部 '+watchSecondsText(workout.display_duration_sec):'训练总时长';
  const stats=[
    ['时长',watchSecondsText(workout.duration_sec),display],
    ['训练热量',workout.workout_kcal==null?'—':comma(workout.workout_kcal)+' kcal','手表估算'],
    ['平均心率',workout.avg_hr_bpm==null?'—':workout.avg_hr_bpm+' bpm','训练期间'],
    ['最大心率',workout.max_hr_bpm==null?'—':workout.max_hr_bpm+' bpm','峰值']
  ];
  return '<div class="watch-stats">'+stats.map(([label,value,hint])=>
    `<div class="watch-stat"><span>${label}</span><b>${escapeHtml(value)}</b><span>${escapeHtml(hint)}</span></div>`).join('')+'</div>';
}
function watchWorkoutHtml(workout){
  return `<article class="watch-item">
    <div class="watch-title"><strong>${escapeHtml(watchTypeLabel(workout.type))}</strong>
      <span>${workout.date} · ${escapeHtml(workout.start)} 开始</span>
      <span class="watch-pill">手表截图</span></div>
    <div class="watch-hero">
      <div class="watch-workout">${watchStatsHtml(workout)}
        ${workout.notes?`<p class="watch-foot">${escapeHtml(workout.notes)}</p>`:''}</div>
      ${watchZonesHtml(workout)}
    </div>
  </article>`;
}