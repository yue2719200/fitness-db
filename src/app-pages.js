function renderWatchOverview(){
  const box=$('watchOverview');
  const list=watchEntries();
  if(watchWorkouts.error){box.hidden=false;box.textContent=watchWorkouts.error;return}
  if(!list.length){box.hidden=true;box.innerHTML='';return}
  const workout=list[0];
  box.hidden=false;
  box.innerHTML=`<div class="watch-head"><h2>${icon('tennis')}手表网球</h2>
    <div class="actions"><span class="small">最新记录 · ${md(workout.date)}</span>
    <button id="watchJump">查看复盘${icon('right')}</button></div></div>
    <div class="watch-hero">
      <div class="watch-workout">
        <div class="watch-title"><strong>${escapeHtml(watchTypeLabel(workout.type))}</strong>
          <span>${escapeHtml(workout.start)} 开始</span>
          <span class="watch-pill">手表截图</span></div>
        ${watchStatsHtml(workout)}
        ${workout.notes?`<p class="watch-foot">${escapeHtml(workout.notes)}</p>`:''}
      </div>
      ${watchZonesHtml(workout)}
    </div>
    <p class="watch-foot">热量差沿用训记网球时长计算，手表估算仅供对照。</p>`;
  const jump=$('watchJump');
  jump.onclick=()=>{
    jumpReview('tennis');
    reviewOffset=Math.floor((Date.parse(state.today)-Date.parse(workout.date))/86400000/reviewSpan)*reviewSpan;
    renderReview();
  };
}
function renderWatchReview(start,end){
  const box=$('watchReview');
  if(watchWorkouts.error){box.textContent=watchWorkouts.error;return}
  box.hidden=false;
  const maxDate=end;
  const list=watchEntries().filter(workout=>workout.date>=start&&workout.date<=maxDate);
  const head=`<div class="watch-head"><h2>${icon('tennis')}手表网球</h2><span class="small">${start} 至 ${maxDate}${reviewOffset===0?'（含今日已记录）':''}</span></div>`;
  if(!list.length){
    box.innerHTML=head+'<div class="watch-empty">本期暂无手表网球记录。可补录手表网球截图记录。</div>';
    return;
  }
  const totalMin=Math.round(list.reduce((sum,item)=>sum+(item.duration_sec||0),0)/60);
  const counted=list.filter(item=>item.workout_kcal!=null);
  const totalKcal=counted.reduce((sum,item)=>sum+item.workout_kcal,0);
  const kcalText=counted.length?' · 手表估算 '+comma(totalKcal)+' kcal（'+counted.length+' 场）':'';
  const hr=list.filter(item=>item.avg_hr_bpm!=null).map(item=>item.avg_hr_bpm);
  const avgHr=hr.length?Math.round(hr.reduce((a,b)=>a+b,0)/hr.length):null;
  box.innerHTML=head+`<div class="small" style="margin-bottom:10px">${list.length} 次 · 合计 ${totalMin} 分钟${kcalText}${avgHr!=null?' · 场均心率 '+avgHr+' bpm':''}</div>
    <div class="watch-list">${list.map(watchWorkoutHtml).join('')}</div>
    <p class="watch-foot">热量差沿用训记网球时长计算，手表估算仅供对照。</p>`;
}
function energyChart(id,days,series){
  const box=$(id), width=box.clientWidth;
  if(!width)return;
  const intakeBand=id==='reviewPlot'&&reviewMode==='diet';
  const trainingBars=id==='reviewPlot'&&reviewMode==='strength';
  const bars=id==='gapBars'||trainingBars, dual=id==='runningPlot';
  const values=field=>days.map(r=>r[field]).filter(Number.isFinite);
  const main=dual?values('total'):series.flatMap(([field])=>values(field));
  const weights=dual?values('rolling'):[];
  if(!main.length&&!weights.length){
    box.innerHTML=empty('本期暂无可计入的数据');
    return;
  }
  const low=Math.min(...main,bars?0:Infinity), high=Math.max(...main,bars?0:-Infinity);
  const pad=Math.max(10,(high-low)*.1);
  const scale=main.length?[low-pad,high+pad]:[0,1];
  const exercise=id==='detailPlot'&&reviewMode==='strength';
  if(id==='activePlot'||trainingBars)scale[0]=0;
  if(exercise){
    const margin=Math.max(1,(high-low)*.15);
    scale[0]=Math.max(0,low-margin);
    scale[1]=high+margin;
  }
  const secondary=[Math.min(...weights)-.2,Math.max(...weights)+.2];
  const right=weights.length?45:22;
  const {x,y,dx,line,text,bottomLabels}=frame(width,225,days[0].date,days.at(-1).date,54,right,bars||intakeBand);
  let svg='';
  for(let i=0;i<=4;i++){
    const v=scale[0]+(scale[1]-scale[0])*i/4;
    const Y=y(v,scale);
    svg+=line(54,Y,width-right,Y,'stroke-dasharray="3 4"');
    if(main.length)svg+=text(48,Y+4,exercise?dec(v):comma(v),'end');
    if(weights.length)svg+=text(width-right+6,Y+4,dec(secondary[0]+(secondary[1]-secondary[0])*i/4),'start',violet);
  }
  if(intakeBand){
    for(const row of days){
      if(row.lower==null||row.upper==null)continue;
      const top=y(row.upper,scale);
      const bottom=y(row.lower,scale);
      svg+=`<rect x="${x(row)-dx/2}" y="${top}" width="${dx}" height="${bottom-top}" fill="${blue}" opacity=".34"/>`;
    }
  }
  if(bars){
    const zero=y(0,scale), w=Math.min(36,dx*.62);
    svg+=line(54,zero,width-right,zero,'style="stroke:var(--muted)"');
    for(const r of days){
      if(trainingBars?r.count==null:!r.included)continue;
      const value=trainingBars?r.count:r.gap;
      const Y=y(value,scale);
      const color=trainingBars?({推:teal,拉:blue,腿:orange}[r.status[0]]||'var(--muted)'):value>=0?teal:orange;
      if(trainingBars&&value===0){
        svg+=`<rect x="${x(r)-w/2}" y="${zero-3}" width="${w}" height="3" rx="1.5" fill="${color}"/>`;
        continue;
      }
      const opacity=trainingBars||r.steps!=null?1:.52;
      svg+='<rect class="grow'+(value<0?' down':'')+'" x="'+(x(r)-w/2)+'" y="'+Math.min(Y,zero)+'" width="'+w+'" height="'+Math.max(1,Math.abs(Y-zero))+'" rx="3" fill="'+color+'" opacity="'+opacity+'"/>';
    }
  }else for(const [field,label,color] of series){
    if(intakeBand&&field!=='intake')continue;
    const axis=field==='rolling'?secondary:scale;
    const coords=r=>[x(r),y(r[field],axis)];
    const paths=exercise?[days.filter(r=>Number.isFinite(r[field])).map(coords)]:pointsPath(days,field,coords);
    for(const path of paths){
      svg+='<polyline class="draw" pathLength="1" points="'+path.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="2.4"/>';
      for(const [cx,cy] of path)svg+='<circle class="fade" cx="'+cx+'" cy="'+cy+'" r="'+(days.length>30?1.6:3.4)+'" fill="'+color+'"/>';
    }
  }
  const tipDays=exercise?days.filter(r=>r.work.length):days;
  const tips=tipDays.map(r=>({x:x(r),text:[r.date,id==='activePlot'?'步数 '+comma(r.steps)+' · '+(r.training||'训练未知'):r.status,...series.map(([key,label])=>
    label+' '+(key==='rolling'||exercise||['protein','carbs','fat'].includes(key)?dec(r[key]??null):comma(r[key]??null)))].join('\n')}));
  chartFrame(box,225,svg+bottomLabels,tips);
}
let nutrition={days:{}};
const nutrients=[
  {key:'fiber',label:'膳食纤维',unit:'g',color:teal},
  {key:'sodium',label:'钠',unit:'mg',color:blue}
];
function nutrient(date,key){
  const row=nutrition.days[date];
  return row?.manual?.[key]??row?.auto?.[key];
}
function nutrientCell(date,key){
  const item=nutrient(date,key);
  if(item?.value==null)return '—';
  return item.value+(item.source==='部分小计'?' · 部分':item.source==='估算'?' · 估':'');
}
function drawNutrition(days){
  for(const {key,label,unit,color} of nutrients){
    const data=days.map(r=>{
      const item=nutrient(r.date,key);
      const partial=item?.source==='部分小计';
      const amount=item?.value??null;
      const windowValues=Array.from({length:7},(_,i)=>nutrient(shiftDate(r.date,-i),key))
        .filter(v=>v?.value!=null&&v.source!=='部分小计');
      const rolling=amount!=null&&!partial&&windowValues.length>=4?mean(windowValues,'value').value:null;
      const coverage=item?.matched?' · 已计 '+item.matched.length+' / '+(item.matched.length+item.missing.length)+' 项':'';
      return {date:r.date,amount,rolling,full:partial?null:amount,part:partial?amount:null,
        status:(item?.source??'缺记录')+coverage};
    });
    const full=mean(data,'full');
    const part=mean(data,'part');
    const average=full.n?'日均 '+Number(full.value.toFixed(1))+' '+unit+' · '+full.n+' 天':'暂无全天值';
    $(key+'Stat').textContent=average+'　部分小计 '+part.n+' 天';
    const values=data.flatMap(r=>[r.amount,r.rolling]).filter(Number.isFinite);
    const box=$(key+'Chart');
    const width=box.clientWidth;
    if(!width)continue;
    if(!values.length){
      box.innerHTML=empty('本期暂无'+label+'记录');
      continue;
    }
    const chart=frame(width,225,data[0].date,data.at(-1).date,49,20,true);
    const {line,text,x,y,bottom,bottomLabels,dx}=chart;
    const scale=[0,Math.max(4,Math.ceil(Math.max(...values)*1.12/4)*4)];
    let svg='';
    for(let i=0;i<=4;i++){
      const value=scale[1]*i/4;
      const Y=y(value,scale);
      svg+=line(49,Y,width-20,Y)+text(42,Y+4,comma(value),'end');
    }
    const w=Math.min(26,dx*.62);
    for(const r of data){
      if(r.amount===null)continue;
      const Y=y(r.amount,scale);
      const alpha=r.full===null?0.32:0.94;
      svg+='<rect class="grow" x="'+(x(r)-w/2)+'" y="'+Math.min(Y,bottom-2)+'" width="'+w+'" height="'+Math.max(2,bottom-Y)+'" fill="'+color+'" opacity="'+alpha+'" rx="3"/>';
    }
    for(const path of pointsPath(data,'rolling',r=>[x(r),y(r.rolling,scale)])){
      svg+='<polyline class="draw" pathLength="1" points="'+path.join(' ')+'" stroke="var(--text)" stroke-width="2" fill="none"/>';
      for(const [cx,cy] of path)svg+='<circle class="fade" cx="'+cx+'" cy="'+cy+'" r="2.5" fill="var(--text)"/>';
    }
    const tips=data.map(r=>({x:x(r),text:r.date+' · '+r.status+'\n'+label+' '+(r.amount==null?'—':r.amount+' '+unit)
      +(r.rolling==null?'':'\n7 日均值 '+dec(r.rolling)+' '+unit)}));
    chartFrame(box,225,svg+bottomLabels,tips);
  }
}
let nutritionDraft;
function openNutrition(date){
  const row=nutrition.days[date];
  nutritionDraft={date,version:row?.version??0};
  $('foodDay').textContent=date;
  $('foodForm').reset();
  $('foodError').textContent=nutrition.error||'';
  $('foodFields').innerHTML=nutrients.map(({key,label,unit})=>{
    const auto=row?.auto?.[key];
    const manual=row?.manual?.[key];
    const missChips=auto?.missing?.length?'<div class="food-miss-chips">'+[...new Set(auto.missing)].map(name=>'<button type="button" class="food-miss-chip" data-add-ref="'+escapeHtml(name)+'">+ 补标签 · '+escapeHtml(name)+'</button>').join('')+'</div>':'';
    const info=auto?'<details><summary>自动'+auto.source+' '+(auto.value??'—')+' '+unit+' · 展开食材</summary><p>已计入 '+(auto.matched.map(escapeHtml).join('<br>')||'无')+'</p><p>缺项 '+escapeHtml(auto.missing.join('、')||'无')+'</p>'+missChips+'</details>':'';
    return '<fieldset><legend>'+label+'（'+unit+'）</legend>'+info+
      '<div class="actions"><input type="number" id="'+key+'Value" aria-label="'+label+'" min="0" step="any" placeholder="全天数值" value="'+(manual?.value??'')+'">'+
      '<select id="'+key+'Source" aria-label="'+label+'来源">'+['手填','标签','估算','部分小计'].map(s=>'<option '+(s===manual?.source?'selected':'')+'>'+s+'</option>').join('')+'</select></div>'+
      '<label class="source-label" for="'+key+'Note">'+(manual?.review?'每日复盘 · ':'')+'来源与换算依据</label>'+
      '<textarea id="'+key+'Note" rows="3" placeholder="来源、每份含量、食用量或缺项" maxlength="300">'+escapeHtml(manual?.note||'')+'</textarea>'+
      (manual?'<label><input type="checkbox" id="'+key+'Reset"> 移除手填值，恢复自动结果</label>':'')+'</fieldset>';
  }).join('');
  $('foodDialog').showModal();
}
$('foodFields').onclick=e=>{
  const chip=e.target.closest('button[data-add-ref]');
  if(chip)openFoodRefDialog(chip.dataset.addRef);
};
function renderFoodRefList(){
  const items=Object.entries(foodRefs.items||{});
  if($('foodRefsCount'))$('foodRefsCount').textContent=items.length?`(${items.length})`:'';
  if(!items.length){
    $('foodRefList').innerHTML='<p class="small">暂无自定义食品标签。可在上方录入，或在「查看或补录」的缺项食材中一键补录。</p>';
    return;
  }
  $('foodRefList').innerHTML=items.map(([name,it])=>{
    const parts=[];
    if(it.sodium!=null)parts.push('钠 '+it.sodium+' mg');
    if(it.fiber!=null)parts.push('纤维 '+it.fiber+' g');
    if(it.cal!=null)parts.push('热量匹配 '+(Array.isArray(it.cal)?it.cal.join('/'):it.cal)+' kcal');
    if(it.source)parts.push(it.source);
    if(it.note)parts.push(it.note);
    return `<div class="food-ref-item"><div class="food-ref-meta"><b>${escapeHtml(name)}</b><small>${escapeHtml(parts.join(' · '))}</small></div><div class="food-ref-actions"><button type="button" data-fr-edit="${escapeHtml(name)}">编辑</button><button type="button" data-fr-del="${escapeHtml(name)}">删除</button></div></div>`;
  }).join('');
}
function openFoodRefDialog(prefillName=''){
  $('foodRefForm').reset();
  $('foodRefError').textContent=foodRefs.error||'';
  if(prefillName){
    $('frName').value=prefillName;
    const existing=foodRefs.items?.[prefillName];
    if(existing){
      $('frSodium').value=existing.sodium??'';
      $('frFiber').value=existing.fiber??'';
      $('frCal').value=existing.cal==null?'':(Array.isArray(existing.cal)?existing.cal.join(','):String(existing.cal));
      $('frSource').value=existing.source||'';
      $('frNote').value=existing.note||'';
    }else{
      $('frSource').value='包装实拍标签';
    }
  }
  renderFoodRefList();
  if(!$('foodRefDialog').open)$('foodRefDialog').showModal();
  $('frSodium').focus();
}
$('manageFoodRefs').onclick=()=>openFoodRefDialog('');
$('foodRefClose').onclick=()=>$('foodRefDialog').close();
$('foodRefReset').onclick=()=>{$('foodRefForm').reset();$('foodRefError').textContent='';};
$('foodRefList').onclick=async e=>{
  const editBtn=e.target.closest('button[data-fr-edit]');
  if(editBtn)return openFoodRefDialog(editBtn.dataset.frEdit);
  const delBtn=e.target.closest('button[data-fr-del]');
  if(!delBtn)return;
  const name=delBtn.dataset.frDel;
  if(!confirm(`删除「${name}」的自定义包装标签？`))return;
  $('foodRefError').textContent='';
  try{
    const resp=await fetch('/api/food-refs',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({version:foodRefs.revision??0,name,remove:true})});
    const data=await resp.json();
    if(!resp.ok||!data.ok)throw Error(data.error||'删除失败');
    foodRefs=data.foodRefs;
    if(data.nutrition)nutrition=data.nutrition;
    if(data.insights)insights=data.insights;
    renderFoodRefList();
    if(activePage==='insights')renderInsights();
    showBanner('ok',`已删除自定义标签：${name}`);
  }catch(err){$('foodRefError').textContent=err.message}
};
$('foodRefForm').onsubmit=async e=>{
  e.preventDefault();
  $('foodRefError').textContent='';
  const name=$('frName').value.trim();
  const sodium=$('frSodium').value.trim();
  const fiber=$('frFiber').value.trim();
  const cal=$('frCal').value.trim();
  const source=$('frSource').value.trim();
  const note=$('frNote').value.trim();
  if(!name){$('foodRefError').textContent='请填写食材名称';return;}
  if(sodium===''&&fiber===''){ $('foodRefError').textContent='钠和膳食纤维至少填写一项';return; }
  $('foodRefSave').disabled=true;
  try{
    const resp=await fetch('/api/food-refs',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        version:foodRefs.revision??0,
        name,
        sodium:sodium===''?null:Number(sodium),
        fiber:fiber===''?null:Number(fiber),
        cal:cal===''?null:cal,
        source:source||'包装实拍标签',
        note
      })});
    const data=await resp.json();
    if(!resp.ok||!data.ok)throw Error(data.error||'保存失败');
    foodRefs=data.foodRefs;
    if(data.nutrition)nutrition=data.nutrition;
    if(data.insights)insights=data.insights;
    renderFoodRefList();
    if(activePage==='insights')renderInsights();
    showBanner('ok',`已保存「${name}」包装标签（下次同步后自动按标签重算）`);
  }catch(err){$('foodRefError').textContent=err.message}
  finally{$('foodRefSave').disabled=false}
};
$('foodClose').onclick=()=>$('foodDialog').close();
$('foodForm').onsubmit=async e=>{
  e.preventDefault();
  const changes={};
  for(const {key} of nutrients){
    const value=$(key+'Value').value;
    if($(key+'Reset')?.checked)changes[key]=null;
    else if(value!==''){
      const item={value:Number(value),source:$(key+'Source').value,note:$(key+'Note').value.trim()};
      const old=nutrition.days[nutritionDraft.date]?.manual?.[key];
      if(old?.value!==item.value||old.source!==item.source||old.note!==item.note)changes[key]=item;
    }
  }
  if(!Object.keys(changes).length){
    $('foodError').textContent='请填写或修改至少一项数值';
    return;
  }
  $('foodSave').disabled=true;
  try{
    const response=await fetch('/api/nutrition',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...nutritionDraft,changes})});
    const data=await response.json();
    if(!response.ok)throw Error(data.error);
    nutrition=data.nutrition;
    if(data.scores) scores=data.scores;
    if(data.insights) insights=data.insights;
    $('foodDialog').close();
    if(activePage==='energy')renderEnergy();
    if(activePage==='review')renderReview();
    if(activePage==='history')renderHistory();
    if(activePage==='insights')renderInsights();
    renderScores();
    renderOverviewSummary();
    showBanner('ok',nutritionDraft.date+' 营养记录已保存');
  }catch(err){$('foodError').textContent=err.message}
  finally{$('foodSave').disabled=false}
};
$('editNutrition').onclick=()=>openNutrition(state.currentDate);
$('foodPick').onclick=()=>openNutrition($('foodDate').value||shiftDate(state.today,-1));

function drawEnergy(){
  if(activePage!=='energy'||!state.today)return;
  const {days}=energyWindow(period,offsetDays,$('onlySteps').checked);
  const plotted=days.map(r=>r.included?r:{...r,intake:null,burn:null,gap:null,status:r.gap!=null?'已筛除':r.status});
  drawNutrition(days);
  $('activeStats').textContent=activitySummary(days);
  energyChart('activePlot',days,[['active_min','活动分钟',blue]]);
  energyChart('balanceLines',plotted,[['intake','摄入',blue],['burn','估算消耗',teal]]);
  energyChart('gapBars',plotted,[['gap','热量差',teal]]);
  energyChart('runningPlot',plotted,[['total','累计差',teal],['rolling','均重',violet]]);
}
let hourly={days:{}};
const hourLabels=['步数','活动时长','手表估算'];
const hourColors=[teal,blue,orange];
const levels=['未见柱','低','较低','较高','高'];
const clockLabel=h=>String(h).padStart(2,'0')+':00';
function hourText(row,index){
  const value=row?.values[index];
  if(value==null)return '缺记录';
  return row.quality==='relative'?levels[value]:value+[' 步',' 分钟',' kcal'][index];
}
function sessionsOn(date){
  const start=Date.parse(date+'T00:00:00+08:00');
  const spans=[];
  for(const row of energyData.rows){
    if(!row.times)continue;
    const labels=row.training.split('+');
    row.times.split('|').forEach((pair,i)=>{
      const [from,to]=pair.split('-').map(Number);
      const a=Math.max(0,(from-start)/60000);
      const b=Math.min(1440,(to-start)/60000);
      if(b>a)spans.push({a,b,label:labels[i]||'训练',source:'xunji'});
    });
  }
  for(const workout of watchWorkouts.days?.[date]?.workouts??[]){
    const [hour,minute]=workout.start.split(':').map(Number);
    const a=hour*60+minute;
    const b=Math.min(1440,a+Math.round(workout.duration_sec/60));
    if(b<=a)continue;
    const duplicate=spans.some(span=>span.source==='xunji'&&/网球|tennis/i.test(span.label)
      &&Math.min(span.b,b)-Math.max(span.a,a)>10);
    if(!duplicate)spans.push({a,b,label:watchTypeLabel(workout.type)+' · 手表',source:'watch'});
  }
  return spans.sort((a,b)=>a.a-b.a);
}
function hourGrid(date,index,heat=false){
  const day=hourly.days[date]||{};
  const sessions=sessionsOn(date);
  const max=Math.max(1,...Object.values(day).map(r=>r.values[index]??0));
  const title=heat?'<button data-pick="'+date+'" aria-pressed="'+(date===$('hourDate').value)+'">'+md(date)+'</button>':
    '<span style="color:'+hourColors[index]+'">'+hourLabels[index]+'</span>';
  const cells=Array.from({length:24},(_,h)=>{
    const row=day[h];
    const value=row?.values[index];
    const ratio=row?.quality==='relative'?value/4:value/(heat?60:max);
    const events=sessions.filter(s=>s.a<(h+1)*60&&s.b>h*60).map(s=>s.label);
    const tip=[date,clockLabel(h)+'–'+clockLabel(h+1),...hourLabels.map((label,i)=>label+' '+hourText(row,i)),...events].join(' · ');
    const mark=heat&&events.length?'box-shadow:inset 0 -3px var(--violet);':'';
    const bar=value>0?'<i style="--tone:'+hourColors[index]+';height:'+(heat?100:ratio*100)+'%;opacity:'+(heat?ratio*.85+.15:1)+'"></i>':'';
    return '<span class="slot '+(value==null?'missing':'')+'" style="'+mark+'" data-pick="'+date+'" data-tip="'+escapeHtml(tip)+'" tabindex="'+(heat?-1:0)+'" aria-label="'+escapeHtml(tip)+'">'+bar+'</span>';
  });
  return '<div class="hourLine">'+title+cells.join('')+'</div>';
}
function hourAxis(){
  return '<div class="hourLine"><span></span>'+[0,3,6,9,12,15,18,21].map(h=>'<span style="grid-column:span 3">'+String(h).padStart(2,'0')+'</span>').join('')+'</div>';
}
function quietHours(day){
  const ranges=[];
  let start=null;
  for(let h=9;h<=18;h++){
    const row=day[h];
    const n=row?.values[1];
    if(h<18&&n!=null&&n<=(row.quality==='relative'?1:5)){
      start??=h;
    }else if(start!==null){
      if(h-start>=2)ranges.push(clockLabel(start)+'–'+clockLabel(h));
      start=null;
    }
  }
  return ranges.join('、');
}
let weekEnd='';
function showHours(date,resetWeek=false){
  if(!date||date>state.today||date<'2000-01-01')return;
  $('hourDate').value=date;
  $('hourDate').max=state.today;
  $('hourNext').disabled=date===state.today;
  $('hourBack').disabled=date==='2000-01-01';
  const day=hourly.days[date]||{};
  const health=state.rowsByDate.get(date);
  const hours=Object.keys(day).map(Number);
  const peak=hours.find(h=>day[h].peak);
  const summary=[];
  if(hours.length)summary.push(day[hours[0]].quality==='relative'?'截图 · 相对等级':'逐小时记录');
  else summary.push('暂无逐小时记录');
  if(peak!=null)summary.push('高峰 '+clockLabel(peak)+'–'+clockLabel(peak+1));
  if(numeric(health?.steps)!==null)summary.push(comma(+health.steps)+' 步');
  if(numeric(health?.active_min)!==null)summary.push('活动 '+health.active_min+' 分钟');
  if(numeric(health?.watch_active_kcal)!==null)summary.push('手表估算 '+health.watch_active_kcal+' kcal');
  $('hourInfo').textContent=hourly.error||summary.join('　');
  const sessions=sessionsOn(date);
  const tracks=sessions.map(s=>'<i style="left:'+s.a/14.4+'%;width:'+(s.b-s.a)/14.4+'%"></i>').join('');
  $('hourBars').innerHTML=hourAxis()+hourLabels.map((_,i)=>hourGrid(date,i)).join('')+
    '<div class="hourLine"><span>训练</span><div class="session">'+tracks+'</div></div>';
  $('hourTip').textContent='悬停或点按小时查看详情';
  const time=n=>clockLabel(Math.floor(n/60)).slice(0,3)+String(Math.floor(n%60)).padStart(2,'0');
  const training=energyData.rows.find(r=>r.date===date)?.training;
  $('hourSessions').textContent=sessions.length?sessions.map(s=>s.label+' '+time(s.a)+'–'+time(s.b)).join('　'):
    training==='休息'?'训记 · 休息日':'暂无训练时段记录';
  const quiet=quietHours(day);
  $('hourQuiet').textContent=quiet?'白天低活动提示 · '+quiet+'（09–18 时连续至少两小时，截图未见柱或低档，逐时记录每小时 ≤5 分钟）':'';
  if(resetWeek||!weekEnd||date>weekEnd||date<shiftDate(weekEnd,-6))weekEnd=date;
  const end=weekEnd;
  const first=shiftDate(end,-6);
  $('weekSpan').textContent=md(first)+' – '+md(end);
  $('weekNext').disabled=end>=state.today;
  $('weekBack').disabled=first<='2000-01-01';
  $('hourWeek').innerHTML=hourAxis()+Array.from({length:7},(_,i)=>hourGrid(shiftDate(first,i),1,true)).join('');
}
function latestHours(){
  const dates=[...Object.keys(hourly.days),...Object.keys(watchWorkouts.days)].filter(d=>d<=state.today).sort();
  return dates.at(-1)||shiftDate(state.today,-1);
}
$('hourDate').onchange=e=>showHours(e.target.value||latestHours());
$('hourBack').onclick=()=>showHours(shiftDate($('hourDate').value,-1));
$('hourNext').onclick=()=>showHours(shiftDate($('hourDate').value,1));
$('hourLast').onclick=()=>showHours(latestHours());
$('weekBack').onclick=()=>showHours(shiftDate(weekEnd,-7),true);
$('weekNext').onclick=()=>{
  const next=shiftDate(weekEnd,7);
  showHours(next>state.today?state.today:next,true);
};
$('hourWeek').onclick=e=>{
  const date=e.target.closest('[data-pick]')?.dataset.pick;
  if(date)showHours(date);
};
for(const event of ['pointerover','focusin','click']){
  $('hourCard').addEventListener(event,e=>{
    const tip=e.target.closest('[data-tip]')?.dataset.tip;
    if(tip)$('hourTip').textContent=tip;
  });
}

function renderEnergy(){
  showHours($('hourDate').value||latestHours());
  const {days,start,end,current,valid,measured,sum}=energyWindow(period,offsetDays,$('onlySteps').checked);
  if($('energyDates').textContent!==start+' 至 '+end)$('foodDate').value=end;
  $('energyDates').textContent=start+' 至 '+end;
  $('energyNext').disabled=offsetDays===1;
  $('energyPrev').disabled=offsetDays+2*period>365;
  for(const btn of $('periods').children)btn.setAttribute('aria-pressed',Number(btn.dataset.window)===period);
  $('syncHint').textContent=[energyData.error||syncMessage,current,'同步训记更新含今天的近 7 天，步数取自本地录入。'].filter(Boolean).join('　');
  const metrics=[
    ['日均摄入',mean(valid,'intake').value,'计入 '+valid.length+' / '+period+' 天',blue],
    ['日均估算消耗',mean(valid,'burn').value,'实录步数 '+measured+' 天',teal],
    ['日均热量差',mean(valid,'gap').value,'估算步数 '+(valid.length-measured)+' 天',sum<0?orange:teal],
    ['累计热量差',sum,'正值缺口 · 负值盈余',sum<0?orange:teal]
  ];
  $('energyKpis').innerHTML=metrics.map(([title,value,hint,color],index)=>
    '<div class="card kpi"><div class="kpi-title">'+title+'</div><div class="value" style="color:'+color+'">'+comma(value)+' <small>kcal</small></div><div class="small">'+hint+'</div>'+(index===0?ring(valid.length,period,true):'')+'</div>').join('');
  $('energyRows').innerHTML=days.reverse().map(r=>{
    const fields=[r.intake,[r.protein,r.carbs,r.fat].map(n=>n??'—').join(' / '),r.steps??(r.gap!=null?'约 '+comma(profile.activity.baselineSteps):'—'),
      r.active_min,nutrientCell(r.date,'fiber'),nutrientCell(r.date,'sodium'),r.distance,r.activeCalories,r.training||'—',(r.minutes??'—')+' / '+(r.gross??'—'),r.tennis,r.included?r.burn:null,r.included?r.gap:null,
      !r.included&&r.gap!=null?'已筛除':r.status];
    return '<tr data-date="'+r.date+'"><td><button>'+r.date+'</button></td>'+fields.map(v=>'<td>'+escapeHtml(String(v??'—'))+'</td>').join('')+'</tr>';
  }).join('');
  drawEnergy();
  calibrate(end);
}
$('energyRows').onclick=e=>{
  const date=e.target.closest('tr')?.dataset.date;
  if(!date)return;
  if([5,6].includes(e.target.closest('td')?.cellIndex))return openNutrition(date);
  const field=e.target.closest('td')?.cellIndex===4?'f_active_min':'f_steps';
  editDate(date);
  if(activePage==='entry'&&state.currentDate===date){
    const input=$(field);
    const group=input.closest('details');
    if(group)group.open=true;
    input.focus({preventScroll:true});
    input.scrollIntoView({block:'center',behavior:'smooth'});
  }
};
$('periods').onclick=e=>{
  if(!e.target.dataset.window)return;
  period=Number(e.target.dataset.window);
  offsetDays=1;
  renderEnergy();
};
$('energyPrev').onclick=()=>{offsetDays+=period;renderEnergy()};
$('energyNext').onclick=()=>{offsetDays-=period;renderEnergy()};
$('onlySteps').onchange=renderEnergy;
$('openEnergy').onclick=()=>showPage('energy');
new ResizeObserver(drawEnergy).observe($('balanceLines'));
async function syncPeriod(count,offset){
  if(syncing)return;
  syncing=true;
  $('syncWeek').disabled=$('syncRange').disabled=true;
  const warnings=[];
  let done=0;
  try{
    while(done<count){
      const days=Math.min(30,count-done);
      const started=Date.now();
      syncMessage='同步中 · 已完成 '+done+' / '+count+' 天';
      $('syncHint').textContent=syncMessage;
      const response=await fetch('/api/energy/sync',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({days,offset:offset+done})});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'同步失败');
      state.today=data.today;
      renderCalendarLabel();
      nutrition=data.nutrition??nutrition;
      energyData=data.energy;
      if(data.scores) scores=data.scores;
      if(data.insights) insights=data.insights;
      warnings.push(...(energyData.warnings||[]));
      done+=days;
      if(done<count)await new Promise(resolve=>setTimeout(resolve,Math.max(0,16000-Date.now()+started)));
    }
    if(offset===0&&!warnings.length)localStorage.setItem('energyLastWeek',state.today);
    syncMessage='已同步 '+done+' 天';
  }catch(err){
    syncMessage='已完成 '+done+' 天 · '+err.message;
  }finally{
    syncing=false;
    $('syncWeek').disabled=$('syncRange').disabled=false;
    syncMessage+=[...warnings].map(w=>' · '+w).join('');
    if(activePage==='energy')renderEnergy();
    if(activePage==='review')renderReview();
    if(activePage==='overview')renderEnergyBrief();
    if(activePage==='overview'){renderScores();renderOverviewSummary();renderPlots();}
    if(activePage==='insights')renderInsights();
  }
}
const autoEnergy=$('autoEnergy');
autoEnergy.checked=localStorage.getItem('energyAuto')==='on';
autoEnergy.onchange=()=>localStorage.setItem('energyAuto',autoEnergy.checked?'on':'off');
$('syncWeek').onclick=()=>syncPeriod(7,0);
$('syncRange').onclick=()=>syncPeriod(period,offsetDays);
let bodySyncing=false;
async function syncBodyFromXunji(){
  if(bodySyncing)return;
  bodySyncing=true;
  const btns=[$('syncBody'),$('quickSyncBody')].filter(Boolean);
  for(const b of btns)b.disabled=true;
  if($('syncHint'))$('syncHint').textContent='正在只读同步近 7 天体重、体脂与围度…';
  try{
    const resp=await fetch('/api/body/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({days:7})});
    const data=await resp.json();
    if(!resp.ok||!data.ok)throw Error(data.error||'身体同步失败');
    rows=data.rows;
    state.rowsByDate=new Map(rows.map(r=>[r.date,r]));
    if(state.currentDate&&!hasPending())selectDate(state.currentDate,{force:true});
    if(data.measurements)measurements=data.measurements;
    if(data.energy)energyData=data.energy;
    if(data.scores)scores=data.scores;
    if(data.insights)insights=data.insights;
    updateHeaderStats(data.backupCount);
    const s=data.summary||{};
    const parts=[];
    if(s.wroteMainCount)parts.push(`补录主表 ${s.wroteMainCount} 项`);
    if(s.wroteMeasurementCount)parts.push(`补录围度 ${s.wroteMeasurementCount} 项`);
    if(!parts.length)parts.push('近 7 天身体数据已全部对齐');
    if(s.conflicts?.length)parts.push(`冲突保留本地 ${s.conflicts.length} 项`);
    const msg='身体同步完成：'+parts.join(' · ');
    if($('syncHint'))$('syncHint').textContent=msg;
    showBanner('ok',msg);
    displayPage();
  }catch(err){
    const msg='身体同步失败：'+(err.message||'请检查凭据或稍后重试');
    if($('syncHint'))$('syncHint').textContent=msg;
    showBanner('err',msg);
  }finally{
    bodySyncing=false;
    for(const b of btns)b.disabled=false;
  }
}
if($('syncBody'))$('syncBody').onclick=syncBodyFromXunji;
if($('quickSyncBody'))$('quickSyncBody').onclick=syncBodyFromXunji;

let reviewSpan=30,reviewOffset=0,reviewMode='diet',reviewMove='';
const reviewColors=[teal,blue,orange,violet];
function reviewCards(metrics,covered){
  $('reviewKpis').innerHTML=metrics.map(([title,value,unit,hint],index)=>
    '<div class="card kpi"><div class="kpi-title">'+title+'</div><div class="value" style="color:'+reviewColors[index]+'">'+value+' <small>'+unit+'</small></div><div class="small">'+hint+'</div>'+(index===0?ring(covered,reviewSpan,true):'')+'</div>').join('');
}
function reviewTable(id,headers,items){
  const cells=(row,tag)=>'<tr>'+row.map(v=>'<'+tag+'>'+escapeHtml(String(v??'—'))+'</'+tag+'>').join('')+'</tr>';
  $(id).innerHTML=items.length?'<table><thead>'+cells(headers,'th')+'</thead><tbody>'+items.map(row=>cells(row,'td')).join('')+'</tbody></table>':empty('本期暂无记录');
}
function reviewChart(prefix,title,data,series){
  $(prefix+'Title').textContent=title;
  $(prefix+'Legend').innerHTML=series.map(([,label,color])=>'<span class="key" style="--color:'+color+'">'+label+'</span>').join('');
  energyChart(prefix+'Plot',data,series);
}
function reviewWeeks(days){
  const weeks=[];
  for(let end=days.length;end>0;end-=7){
    const part=days.slice(Math.max(0,end-7),end);
    weeks.push({label:md(part[0].date)+' – '+md(part.at(-1).date),part});
  }
  return weeks;
}
function renderSodium(days){
  const items=days.filter(reviewedMeal).map(r=>({date:r.date,item:nutrient(r.date,'sodium')}));
  const values=items.filter(r=>r.item?.value!=null);
  const full=values.filter(r=>r.item.source!=='部分小计');
  const max=Math.max(1,...values.map(r=>r.item.value));
  const summary=full.length?'全天日均 '+comma(mean(full.map(r=>r.item),'value').value)+' mg · '+full.length+' 天':'暂无全天值';
  $('sodiumReviewStat').textContent=summary+' · 部分小计 '+(values.length-full.length)+' 天 · 点击日期查看来源和缺项';
  $('sodiumReviewDays').innerHTML=items.reverse().map(({date,item})=>{
    const partial=item?.source==='部分小计';
    const status=item?.value==null?'缺数据':partial?'部分小计':item.source;
    const coverage=item?.matched?item.matched.length+'/'+(item.matched.length+item.missing.length)+' 项':'';
    return `<button data-nutrition-day="${date}"><b>${md(date)}</b>
      ${progressRail(item?.value??0,max,partial?'color-mix(in srgb,var(--blue) 45%,transparent)':blue)}
      <strong>${comma(item?.value??null)} mg</strong><span>${status}</span><span>${coverage}</span></button>`;
  }).join('')||empty('本期暂无已复核饮食');
}
$('sodiumReviewDays').onclick=event=>{
  const button=event.target.closest('button[data-nutrition-day]');
  if(button)openNutrition(button.dataset.nutritionDay);
};
function reviewDiet(days){
  renderSodium(days);
  const fields=[['intake','摄入','kcal'],['protein','蛋白质','g'],['carbs','碳水','g'],['fat','脂肪','g']];
  const valid=days.filter(reviewedMeal);
  const latestGoal=goalOnDate(valid.at(-1)?.date||state.today);
  const proteinTarget=latestGoal.proteinTargetG;
  for(const r of valid){
    r.kind=r.training==='休息'?'休息日':r.strength?.length||/推|拉|腿|网球/.test(r.training)?'训练日':'未分类';
    const goal=goalOnDate(r.date);
    if(r.kind==='训练日')[r.lower,r.upper]=goal.trainingDayCalories;
    if(r.kind==='休息日')[r.lower,r.upper]=goal.restDayCalories;
    r.proteinTarget=goal.proteinTargetG;
    for(const {key} of nutrients){
      const item=nutrient(r.date,key);
      if(item&&item.source!=='部分小计')r[key]=item.value;
    }
  }
  const hits=valid.filter(r=>r.protein>=r.proteinTarget).length;
  $('reviewNote').textContent='已复核 '+valid.length+' / '+days.length+' 天 · 仅计次日或之后同步且至少两餐的记录 · 纤维和钠的均值仅计全天值';
  reviewCards(fields.map(([key,label,unit])=>{
    const {value,n}=mean(valid,key);
    const hint=key==='protein'&&n?'达到 '+dec(proteinTarget)+' g · '+hits+' / '+n+' 天':n+' 天有记录';
    return ['日均'+label,key==='intake'?comma(value):dec(value),unit,hint];
  }),valid.length);
  const data=days.map(r=>valid.includes(r)?{...r,status:r.kind}:{date:r.date,status:'缺记录或待复核'});
  reviewChart('review','每日摄入 · kcal',data,[['intake','摄入',teal],['lower','目标下限',blue],['upper','目标上限',blue]]);
  $('reviewLegend').innerHTML='<span class="key" style="--color:'+teal+'">摄入</span><span class="key" style="--color:'+blue+'">目标区间</span>';
  reviewChart('detail','三大营养素 · g',data,[['protein','蛋白质',blue],['carbs','碳水',orange],['fat','脂肪',violet]]);
  const headers=['天数','摄入 kcal','蛋白质 g','碳水 g','脂肪 g','纤维 g / 天数','钠 mg / 天数'];
  function averages(list){
    const extra=nutrients.map(({key})=>{
      const {value,n}=mean(list,key);
      return n?(key==='fiber'?dec(value):comma(value))+' / '+n:'—';
    });
    return [list.length,comma(mean(list,'intake').value),...fields.slice(1).map(([key])=>dec(mean(list,key).value)),...extra];
  }
  $('reviewSummary').textContent='训练日与休息日 · 日均';
  reviewTable('reviewTable',['类型',...headers],['训练日','休息日','未分类'].map(kind=>[kind,...averages(valid.filter(r=>r.kind===kind))]).filter(row=>row[1]));
  $('weekTitle').textContent='每 7 天复盘 · 日均';
  reviewTable('weekTable',['日期',...headers],reviewWeeks(days).map(({label,part})=>[label,...averages(part.filter(r=>valid.includes(r)))]));
}
function reviewStrength(days){
  const sessions=days.flatMap(r=>r.strength??[]);
  const sets=workSets(sessions);
  const effort=mean(sets,'rpe');
  const timed=sessions.filter(t=>t.minutes!=null);
  const rest=days.filter(r=>r.training==='休息').length;
  const trained=days.filter(r=>r.strength?.length).length;
  $('reviewNote').textContent='推 / 拉 / 腿 A、B · '+trained+' 天主训 · '+rest+' 天明确休息 · '+(days.length-trained-rest)+' 天其他或缺明细 · 仅计已完成的正式组，哑铃沿用原记录重量';
  reviewCards([
    ['主训次数',sessions.length||'—','次','主训或休息 '+(trained+rest)+' / '+days.length+' 天'],
    ['正式组',sets.length||'—','组',sessions.length?'每次 '+dec(sets.length/sessions.length)+' 组':'暂无明细'],
    ['累计主训时长',timed.length?comma(timed.reduce((sum,t)=>sum+t.minutes,0)):'—','分钟',timed.length+' 次有时长'],
    ['平均 RPE',dec(effort.value),'',effort.n+' 组有评分']
  ],trained+rest);
  const names=[...new Set(sessions.flatMap(t=>t.moves.map(m=>m.name)))];
  const picker=$('reviewMove');
  if(names.length&&!names.includes(reviewMove))reviewMove=names.includes('杠铃深蹲')?'杠铃深蹲':names[0];
  picker.replaceChildren(...names.map(name=>new Option(name,name)));
  picker.hidden=!names.length;
  picker.value=reviewMove;
  const daily=days.map(r=>{
    const list=r.strength??[];
    const count=workSets(list).length;
    const moves=list.flatMap(t=>t.moves.filter(m=>m.name===reviewMove));
    const work=moves.flatMap(m=>m.sets);
    const loads=work.map(s=>s.kg).filter(Number.isFinite);
    const reps=work.map(s=>s.reps).filter(Number.isFinite);
    return {date:r.date,status:list.map(t=>t.title).join(' / ')||r.training||'缺记录',
      count:count||(r.training==='休息'?0:null),work,rpe:mean(work,'rpe').value,
      load:loads.length?Math.max(...loads):null,reps:reps.length===work.length&&work.length?reps.reduce((a,b)=>a+b,0):null};
  });
  reviewChart('review','每日训练量 · 组',daily,[['count','正式组',teal]]);
  const assisted=reviewMove.includes('辅助');
  const weighted=assisted||daily.some(r=>r.load>0);
  $('reviewLegend').innerHTML=[['推',teal],['拉',blue],['腿',orange]].map(([name,color])=>
    '<span class="key" style="--color:'+color+'">'+name+'</span>').join('')+'<span class="small">底线短标为休息日</span>';
  const metric=$('reviewMetric');
  metric.hidden=!names.length;
  metric.options[0].disabled=!weighted;
  if(!weighted&&metric.value==='load')metric.value='reps';
  const labels={load:assisted?'最大辅助重量 · kg':'最高工作重量 · kg',reps:'总次数 · 次',rpe:'平均 RPE'};
  reviewChart('detail','动作趋势',daily,[[metric.value,labels[metric.value],blue]]);
  $('reviewSummary').textContent=names.length?reviewMove+' · 逐组记录':'逐组记录';
  const details=daily.filter(r=>r.work.length).reverse().map(r=>{
    const record=r.work.map(s=>(s.kg==null?'未知':s.kg===0&&!weighted?'自重':s.kg)+' × '+(s.reps??'—')).join('　');
    return [r.date,r.status,r.work.length,r.reps,dec(mean(r.work,'rpe').value),record,r.work.map(s=>s.rpe??'—').join(' / ')];
  });
  reviewTable('reviewTable',['日期','主训','组数','总次数','平均 RPE',assisted?'辅助 kg × 次':'kg × 次','逐组 RPE'],details);
  $('weekTitle').textContent='每 7 天复盘 · 主训分布';
  reviewTable('weekTable',['日期','主训次数','正式组','推 · 组','拉 · 组','腿 · 组','平均 RPE','明确休息天数'],reviewWeeks(days).map(({label,part})=>{
    const list=part.flatMap(r=>r.strength??[]);
    const work=workSets(list);
    const groups=['推','拉','腿'].map(type=>list.length?workSets(list.filter(t=>t.title.startsWith(type))).length:'—');
    return [label,list.length||'—',work.length||'—',...groups,dec(mean(work,'rpe').value),part.filter(r=>r.training==='休息').length];
  }));
}
function renderReview(){
  if(activePage!=='review')return;
  const tennis=reviewMode==='tennis';
  $('review').classList.toggle('tennis-mode',tennis);
  $('watchReview').hidden=!tennis;
  const {days,start,end}=energyWindow(reviewSpan,reviewOffset+(tennis?0:1));
  $('reviewDates').textContent=start+' 至 '+end;
  $('reviewNext').disabled=reviewOffset===0;
  $('reviewMetric').hidden=$('reviewMove').hidden=reviewMode==='diet';
  $('sodiumReview').hidden=reviewMode!=='diet';
  if(tennis){
    $('reviewNote').textContent='手表训练 · 按开场日期统计';
    return renderWatchReview(start,end);
  }
  periodVisual(days);
  if(reviewMode==='diet')reviewDiet(days);
  else reviewStrength(days);
  if(energyData.error)$('reviewNote').textContent=energyData.error;
}
for(const button of document.querySelectorAll('#review .switch button')){
  button.onclick=()=>{
    for(const item of button.parentElement.children)item.setAttribute('aria-pressed',String(item===button));
    if(button.dataset.view)reviewMode=button.dataset.view;
    else{
      reviewSpan=Number(button.dataset.span);
      reviewOffset=0;
    }
    renderReview();
  };
}
$('reviewPrev').onclick=()=>{reviewOffset+=reviewSpan;renderReview()};
$('reviewNext').onclick=()=>{reviewOffset=Math.max(0,reviewOffset-reviewSpan);renderReview()};
$('reviewMetric').onchange=renderReview;
$('reviewMove').onchange=event=>{
  reviewMove=event.target.value;
  $('reviewMetric').value='load';
  renderReview();
};
new ResizeObserver(renderReview).observe($('reviewPlot'));

function displayPage(){
  const titles={overview:'健康总览',energy:'热量收支',review:'饮食与运动复盘',insights:'洞察与数据体检',entry:'数据录入',history:'历史明细'};
  for(const page of Object.keys(titles))$(page).hidden=page!==activePage;
  document.querySelectorAll('[data-page]').forEach(btn=>{
    if(activePage===btn.dataset.page)btn.setAttribute('aria-current','page');
    else btn.removeAttribute('aria-current');
  });
  $('pageTitle').textContent=titles[activePage];
  $('newEntry').hidden=activePage==='entry';
  $('rangeInfo').hidden=activePage!=='overview';
  playPageIntro(activePage);
  if(activePage==='overview'){
    renderScores();
    renderQuickCheckin();
    renderOverviewSummary();
    renderEnergyBrief();
    renderWatchOverview();
    renderKPIs();
    renderPlots();
    drawBody('bodyMap');
  }else if(activePage==='entry'){
    drawBody('editMap');
  }else if(activePage==='energy')renderEnergy();
  else if(activePage==='review')renderReview();
  else if(activePage==='insights')renderInsights();
  else renderHistory();
}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const PAGE_IDS=['overview','energy','review','insights','entry','history'];
let introTimer=0,themeTimer=0;
function playPageIntro(page){
  window.clearTimeout(introTimer);
  for(const name of PAGE_IDS){
    const el=$(name);
    el.classList.remove('enter');
    if(name!==page||reducedMotion.matches)continue;
    void el.offsetWidth;
    el.classList.add('enter');
    introTimer=window.setTimeout(()=>el.classList.remove('enter'),1700);
  }
}
const navLinks=[...document.querySelectorAll('#energyNav a')];
function markNav(){
  if(activePage!=='energy')return;
  const y=window.scrollY+120;
  let current=navLinks[0];
  for(const link of navLinks){
    const target=$(link.getAttribute('href').slice(1));
    if(target&&target.getBoundingClientRect().top+window.scrollY<=y)current=link;
  }
  for(const link of navLinks)link.setAttribute('aria-current',String(link===current));
}
const toTop=$('toTop');
function markToTop(){
  toTop.classList.toggle('show',window.scrollY>520);
}
window.addEventListener('scroll',()=>{markNav();markToTop()},{passive:true});
toTop.onclick=()=>window.scrollTo({top:0,behavior:reducedMotion.matches?'auto':'smooth'});
function showPage(page){
  if(!state.today||busy)return;
  hideTip();
  if(page!==activePage){
    showBanner('','');
    activePage=page;
    displayPage();
    window.scrollTo({top:0,behavior:'instant'});
    markNav();
  }
}
function editDate(date){
  selectDate(date);
  if(state.currentDate===date){
    showPage('entry');
    window.scrollTo({top:0,behavior:'smooth'});
  }
}
const HISTORY_CORE_COLUMNS = [
  { key: "date", label: "日期" }, { key: "weight_kg", label: "晨重" },
  { key: "bodyfat_pct", label: "体脂率" }, { key: "steps", label: "步数" },
  { key: "active_min", label: "活动 (分)" }, { key: "fiber", label: "纤维 (g)" },
  { key: "sodium", label: "钠 (mg)" }, { key: "sleep_actual_min", label: "实睡" },
  { key: "sleep_score", label: "睡眠评分" }, { key: "ai_score", label: "AI 评分" },
  { key: "energy_subjective", label: "精力" }, { key: "hunger_subjective", label: "饥饿" },
  { key: "waist_navel_cm", label: "腰围" }, { key: "context", label: "情境" },
  { key: "completeness", label: "完整度" }, { key: "notes", label: "备注" },
];
let historyVisible = [];
let historyColumns = HISTORY_CORE_COLUMNS;

function historyFieldColumns() {
  const field = (key, label = state.fieldSpecs[key]?.label || key) => ({ key, label });
  const spec = state.fieldSpecs;
  const group = $("historyFields").value;
  if (group === "body") {
    return ["date", "weight_kg", "bodyfat_pct", "waist_navel_cm", "shoulder_cm", "shoulder_width_cm", "chest_cm", "neck_cm", "hip_cm", "arm_flexed_cm", "arm_left_cm", "arm_right_cm", "forearm_left_cm", "forearm_right_cm", "thigh_cm", "thigh_left_cm", "thigh_right_cm", "calf_left_cm", "calf_right_cm", "s400_fat_kg", "s400_lbm_kg", "s400_muscle_kg", "s400_skeletal_muscle_kg", "s400_water_pct"].map((key) => field(key, SYNCED_GIRTH_LABELS[key]));
  }
  if (group === "sleep") {
    return ["date", ...SLEEP_FIELDS].map((key) => field(key));
  }
  if (group === "activity") {
    return [
      "date", "steps", "active_min", "active_km", "watch_active_kcal", "watch_total_kcal",
      "watch_tennis", "energy_subjective", "hunger_subjective",
    ].map((key) => field(key, key === "watch_tennis" ? "手表网球 (分)" : undefined));
  }
  if (group === "diet") {
    return [
      field("date"), field("fiber", "纤维 (g)"), field("sodium", "钠 (mg)"),
      field("intake", "摄入 kcal"), field("protein", "蛋白 g"), field("carbs", "碳水 g"),
      field("fat", "脂肪 g"), field("training", "训练"), field("gap", "热量差 kcal"),
      field("energy_status", "收支状态"),
    ];
  }
  if (group === "watchMetrics") return [field("date"), ...watchColumns.map(([k,l])=>field(k,l))];
  if (group === "s400") {
    return ["date", ...S400_FIELDS].map((key) => field(key));
  }
  if (group === "all") {
    return [
      field("date"), field("fiber", "纤维 (g)"), field("sodium", "钠 (mg)"),
      field("ai_score", "AI 评分"), field("context", "情境"), field("completeness", "完整度"),
      ...Object.keys(spec).filter((key) => key !== "date").map((key) => field(key)),
      ...watchColumns.map(([key,label])=>field(key,label)),
      ...SYNCED_GIRTHS.map((item) => field(item.key, item.label + " (训记)")),
    ];
  }
  return HISTORY_CORE_COLUMNS;
}

function historyEntryFor(date, map) {
  let entry = map.get(date);
  if (!entry) {
    entry = { ...(state.rowsByDate.get(date) || {}), date };
    map.set(date, entry);
  }
  return entry;
}

function buildHistoryEntries() {
  const map = new Map();
  for (const row of state.rowsByDate.values()) map.set(row.date, { ...row, date: row.date });
  for (const date of Object.keys(nutrition.days || {})) historyEntryFor(date, map);
  for (const row of energyData.rows || []) {
    const entry = historyEntryFor(row.date, map);
    entry.__energy = row;
  }
  for (const date of Object.keys(dayContext.days || {})) historyEntryFor(date, map);
  for (const date of Object.keys(scores.days || {})) historyEntryFor(date, map);
  for (const day of Object.values(watchMetrics.days)) {
    const entry = historyEntryFor(day.date,map);
    for (const [key] of watchBodyFields) entry["wm_"+key] = day.body?.[key] ?? "";
    entry.wm_score = day.energy_score;
    entry.wm_grade = day.energy_grade;
    entry.wm_notes = day.notes;
    entry.wm_source = day.source;
  }
  for (const date of Object.keys(watchWorkouts.days || {})) historyEntryFor(date, map);
  for (const [date, day] of Object.entries(measurements.days || {})) {
    const entry = historyEntryFor(date, map);
    for (const [key, metric] of Object.entries(day.metrics || {})) entry[key] = metric?.value ?? "";
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function historyCoreComplete(entry) {
  const energy = entry.__energy;
  const ctx = contextOn(entry.date);
  if (ctx?.tags?.includes("missed_log")) return true;
  const dietDone = Boolean(energy && energy.intake != null && energy.meals >= 2 && energy.synced > entry.date);
  const rawTraining = String(energy?.training || "");
  const trainingDone = Boolean(energy && (energy.strength?.length || rawTraining.includes("休息") || rawTraining === "无"));
  return [
    numeric(entry.weight_kg) !== null,
    numeric(entry.sleep_actual_min) !== null,
    numeric(entry.steps) !== null,
    dietDone,
    trainingDone,
  ].every(Boolean);
}

function historyTagged(entry) {
  const ctx = contextOn(entry.date);
  return Boolean(ctx && (ctx.weighing || ctx.tags?.length || ctx.excludeWeight || ctx.note));
}

function historyPrefill(entry) {
  const energy = entry.__energy;
  if (!energy) return false;
  const status = String(energy.status || "");
  return energy.intake != null && (!reviewedMeal(energy) || /预填|进行中|待核对|待复核/.test(status));
}

function watchTennisMinutes(date) {
  const workouts = watchWorkouts.days?.[date]?.workouts ?? [];
  const seconds = workouts.filter((item) => item.type === "tennis").reduce((sum, item) => sum + (numeric(item.duration_sec) || 0), 0);
  return seconds ? Math.round(seconds / 60) : null;
}

function historyRawValue(entry, key) {
  const energy = entry.__energy;
  if (key === "date") return entry.date;
  if (key === "fiber") return nutrient(entry.date, "fiber")?.value ?? null;
  if (key === "sodium") return nutrient(entry.date, "sodium")?.value ?? null;
  if (key === "ai_score") return scores.days?.[entry.date]?.overall ?? null;
  if (key === "context") return contextPlainText(entry.date);
  if (key === "completeness") {
    const fields = Object.keys(state.fieldSpecs).filter((name) => name !== "date");
    const count = fields.filter((name) => String(entry[name] ?? "").trim() !== "").length;
    return count + "/" + fields.length;
  }
  if (key === "watch_tennis") return watchTennisMinutes(entry.date);
  if (["intake", "protein", "carbs", "fat", "training", "gap", "energy_status"].includes(key)) {
    if (key === "training") return energy?.training || "";
    if (key === "energy_status") return energy?.status || "";
    return energy?.[key] ?? null;
  }
  return entry[key] ?? "";
}

function historyDisplayValue(entry, key) {
  const raw = historyRawValue(entry, key);
  if (raw === null || raw === undefined || String(raw).trim() === "") return "—";
  if (key === "fiber") return nutrientCell(entry.date, "fiber");
  if (key === "sodium") return nutrientCell(entry.date, "sodium");
  if (key === "ai_score") {
    const record = scores.days?.[entry.date];
    return raw + (record?.stale === true ? " · 待复核" : "");
  }
  if (key === "sleep_actual_min") {
    const count = sleepRowsFor(entry.date).length;
    return fmtMin(raw) + (count > 1 ? " · " + count + " 段" : "");
  }
  if (key === "steps" || key === "active_min") return comma(raw);
  if (key === "intake" || key === "gap") return comma(raw);
  if (key === "protein" || key === "carbs" || key === "fat") return dec(raw);
  if (key === "weight_kg") return raw + " kg";
  if (key === "bodyfat_pct") return raw + "%";
  if (key.endsWith("_cm")) return raw + " cm";
  if (key === "watch_tennis") return raw + " 分";
  return String(raw);
}

function historyCellHtml(entry, key) {
  if (key === "context") return `<td>${contextChipHtml(entry.date, "—")}</td>`;
  if (key === "notes") {
    return `<td class="note-cell" title="${escapeHtml(entry.notes || "")}">${escapeHtml(entry.notes || "—")}</td>`;
  }
  const nutritionCellFlag = key === "fiber" || key === "sodium" ? ' data-nutrition="1" title="点击补录或修改营养"' : "";
  return `<td${nutritionCellFlag}>${escapeHtml(historyDisplayValue(entry, key))}</td>`;
}

function renderHistory() {
  const term = $("filter").value.trim().toLowerCase();
  const from = $("historyFrom").value;
  const to = $("historyTo").value;
  const status = $("historyStatus").value;
  historyColumns = historyFieldColumns();
  $("historyHead").innerHTML = "<tr>" + historyColumns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join("") + "</tr>";
  historyVisible = buildHistoryEntries().filter((entry) => {
    if ($("historyFields").value === "watchMetrics" && !watchMetrics.days[entry.date]) return false;
    if (from && entry.date < from) return false;
    if (to && entry.date > to) return false;
    const searchable = [
      entry.date, entry.notes || "", entry.wm_notes || "", entry.__energy?.training || "", contextPlainText(entry.date),
    ].join(" ").toLowerCase();
    if (term && !searchable.includes(term)) return false;
    if (status === "missing_core" && historyCoreComplete(entry)) return false;
    if (status === "prefill" && !historyPrefill(entry)) return false;
    if (status === "tagged" && !historyTagged(entry)) return false;
    if (status === "stale" && scores.days?.[entry.date]?.stale !== true) return false;
    if (status === "scored" && !Number.isInteger(scores.days?.[entry.date]?.overall)) return false;
    return true;
  }).reverse();
  $("historyBody").innerHTML = historyVisible.map((entry) => {
    const cls = entry.date === state.currentDate ? "selected" : "";
    return `<tr class="${cls}" data-date="${entry.date}" tabindex="0">${historyColumns.map((column) => historyCellHtml(entry, column.key)).join("")}</tr>`;
  }).join("");
  $("tblHint").textContent = historyVisible.length
    ? `共 ${historyVisible.length} 天 · 显示 ${historyColumns.length} 个字段 · 点击日期行编辑，点击纤维或钠补录营养`
    : "没有匹配的记录";
}

function csvField(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function exportHistoryCsv() {
  if (!historyVisible.length) {
    showBanner("warn", "当前筛选没有可导出的记录。");
    return;
  }
  const lines = [
    historyColumns.map((column) => csvField(column.label)).join(","),
    ...historyVisible.map((entry) => historyColumns.map((column) => csvField(historyRawValue(entry, column.key))).join(",")),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const from = $("historyFrom").value || "all";
  const to = $("historyTo").value || "all";
  anchor.href = url;
  anchor.download = `fitness_history_${from}_${to}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  showBanner("ok", `已导出当前筛选 ${historyVisible.length} 天、${historyColumns.length} 个字段的 CSV。`);
}
function updateHeaderStats(backupCount){
  rows=[...state.rowsByDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const lw=latest('weight_kg');
  $('statRows').innerHTML='已记录 <strong>'+rows.length+'</strong> 天';
  $('statWeight').textContent=lw?'最新体重 '+lw.weight_kg+' kg · '+md(lw.date):'暂无体重记录';
  $('backupCount').textContent='备份 '+backupCount+' 份';
  renderCalendarLabel();
  $('status').className='connected';
  $('status').textContent='本地已连接';
}
function renderCalendarLabel(){
  const current=new Date(state.today+'T00:00:00Z');
  $('calendarLabel').textContent=current.toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'short',timeZone:'UTC'});
}
let busy=false;
function lockUI(value) {
  busy=value;
  $('entry').inert=value;
  $('btnReload').disabled=value;
}
function hasPending(){
  return state.built && (buildPayload().changeCount>0 || !!document.querySelector('#entry input:invalid'));
}
function validInputs(){
  const input=document.querySelector('#entry input:invalid');
  if(!input)return true;
  const group=input.closest('details');
  if(group)group.open=true;
  input.reportValidity();
  return false;
}
async function refresh(keep){
  if(busy)return;
  if(keep&&hasPending()&&!confirm('刷新会丢弃当前未保存修改，确定继续？'))return;
  lockUI(true);
  try{
    await loadData(keep);
    displayPage();
    showBanner(keep?'ok':'',keep?'已从本地数据库刷新。':'');
  }catch(err){
    $('status').textContent='连接失败';
    $('status').className='err';
    showBanner('err',location.protocol==='file:'?'请通过原目录的「启动录入界面.bat」启动本地服务，再打开页面。':'读取失败，'+err.message);
  }finally{
    lockUI(false);
  }
}

function setTheme(value){
  document.documentElement.dataset.theme=value;
  const dark=value==='dark';
  $('btnTheme').innerHTML=icon(dark?'sun':'moon');
  $('btnTheme').title=dark?'切换浅色主题':'切换深色主题';
}
const preference=matchMedia('(prefers-color-scheme: dark)');
setTheme(localStorage.getItem('health_gui_theme')||(preference.matches?'dark':'light'));
preference.onchange=()=>{if(!localStorage.getItem('health_gui_theme'))setTheme(preference.matches?'dark':'light')};
$('btnTheme').onclick=()=>{
  const value=document.documentElement.dataset.theme==='dark'?'light':'dark';
  const root=document.documentElement;
  if(!reducedMotion.matches){
    root.classList.add('theme-shift');
    window.clearTimeout(themeTimer);
    themeTimer=window.setTimeout(()=>root.classList.remove('theme-shift'),360);
  }
  setTheme(value);
  localStorage.setItem('health_gui_theme',value);
};
document.querySelectorAll('[data-page]').forEach(btn=>btn.onclick=()=>showPage(btn.dataset.page));
$('goalAdd').onclick=()=>openGoalDialog();
$('goalClose').onclick=()=>$('goalDialog').close();
$('goalCancel').onclick=()=>$('goalDialog').close();
$('goalForm').onsubmit=async event=>{
  event.preventDefault();
  $('goalError').textContent='';
  $('goalSubmit').disabled=true;
  try{
    const item=readGoalForm();
    const phases=[...(goals.phases??[])];
    if(item.id){
      const index=phases.findIndex(phase=>phase.id===item.id);
      if(index>=0)phases[index]=item;
      else phases.push(item);
    }else{
      delete item.id;
      phases.push(item);
    }
    await persistGoals(phases);
    $('goalDialog').close();
    showBanner('ok','目标阶段已保存，洞察与复盘目标已更新。');
  }catch(error){
    $('goalError').textContent=error.message;
  }finally{
    $('goalSubmit').disabled=false;
  }
};
$('insightRefresh').onclick=async()=>{
  if(busy)return;
  lockUI(true);
  try{
    await loadData(true);
    displayPage();
    showBanner('ok','已重新读取本地数据并计算洞察。');
  }catch(error){
    showBanner('err','刷新洞察失败：'+error.message);
  }finally{
    lockUI(false);
  }
};
$('newEntry').onclick=()=>editDate(state.today);
$('goMeasure').onclick=()=>focusMeasure(selectedSite);
let massMode=localStorage.getItem('massMode')==='combined'?'combined':'split';
function markMassMode(){
  for(const button of $('massMode').children)button.setAttribute('aria-pressed',String(button.dataset.mode===massMode));
}
markMassMode();
$('massMode').onclick=e=>{
  if(!e.target.dataset.mode)return;
  massMode=e.target.dataset.mode;
  localStorage.setItem('massMode',massMode);
  markMassMode();
  renderPlots();
};
$('ranges').onclick=e=>{
  const btn=e.target.closest('button');
  if(!btn)return;
  rangeDays=Number(btn.dataset.days);
  document.querySelectorAll('[data-days]').forEach(el=>el.setAttribute('aria-pressed',String(el===btn)));
  renderPlots();
};
$('filter').oninput=renderHistory;
for(const id of ['historyFrom','historyTo','historyStatus','historyFields']){
  $(id).onchange=renderHistory;
}
$('historyFrom').oninput=renderHistory;
$('historyTo').oninput=renderHistory;
$('historyExport').onclick=exportHistoryCsv;
$('historyBody').onclick=e=>{
  if(e.target.closest('td[data-nutrition]'))return openNutrition(e.target.closest('tr').dataset.date);
  const tr=e.target.closest('tr[data-date]');
  if(tr)editDate(tr.dataset.date);
};
$('historyBody').onkeydown=e=>{if(e.key==='Enter')e.target.click()};
$('reports').onclick=e=>{
  const editBtn=e.target.closest('button[data-edit-report]');
  if(editBtn)return editDate(editBtn.dataset.editReport);
  const tr=e.target.closest('tr[data-report-date]');
  if(!tr)return;
  const d=tr.dataset.reportDate;
  expandedReportDate=expandedReportDate===d?null:d;
  renderPlots();
};
$('reports').onkeydown=e=>{if(e.key==='Enter')e.target.click()};
$('statBackups').onclick=async()=>{
  $('backups').showModal();
  $('backupList').textContent='正在读取…';
  try{
    const res=await fetch('/api/backups');
    const data=await res.json();
    if(!res.ok)throw new Error(data.error||'读取失败');
    const backups=data.backups.slice(0,5);
    $('backupList').innerHTML=backups.map(b=>`<div>${escapeHtml(b.name)}<br><small>${new Date(b.mtime).toLocaleString('zh-CN')} · ${(b.sizeBytes/1024).toFixed(1)} KB</small></div>`).join('')||'暂无备份';
  }catch(err){$('backupList').textContent=err.message}
};
$('closeDialog').onclick=()=>$('backups').close();
$('datePicker').onchange=e=>{
  if(e.target.value&&e.target.validity.valid)selectDate(e.target.value);
  else e.target.value=state.currentDate;
};
$('btnPrevDay').onclick=()=>selectDate(shiftDate(state.currentDate,-1));
$('btnNextDay').onclick=()=>selectDate(shiftDate(state.currentDate,1));
$('btnToday').onclick=()=>selectDate(state.today);
$('btnYesterday').onclick=()=>selectDate(shiftDate(state.today,-1));
$('btnReset').onclick=()=>selectDate(state.currentDate,{force:true});
$('btnDryRun').onclick=()=>submitForm(true);
$('btnSave').onclick=()=>submitForm(false);
$('btnReload').onclick=()=>refresh(!!state.today);
$('measureDetails').ontoggle=()=>drawBody('editMap');
$('gridMeasure').onfocusin=e=>{
  const site=sites.find(s=>e.target.id==='f_'+s.field);
  if(site){selectedSite=site;drawBody('editMap')}
};
$('entry').addEventListener('input',()=>showBanner('',''));
window.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
    e.preventDefault();
    if(activePage==='entry'&&!document.querySelector('dialog[open]'))submitForm(false);
  }
});
window.addEventListener('beforeunload',e=>{
  if(hasPending()){e.preventDefault();e.returnValue=''}
});
window.addEventListener('scroll',hideTip,{passive:true});
const sizes=new ResizeObserver(entries=>{
  for(const {target} of entries){
    if(!target.clientWidth)continue;
    if(target.closest('#shapeLab'))renderTrial();
    else if(target.classList.contains('anatomy'))drawBody(target.id);
    else renderPlots();
  }
});
for(const id of ['bodyMap','editMap','weightPlot','beforeModel','afterModel'])sizes.observe($(id));
let checkingLocal=false;
function canRefreshOverview(){
  return !document.hidden&&state.today&&['overview','insights'].includes(activePage)&&!busy&&!syncing&&!hasPending()&&!document.querySelector('dialog[open]');
}
async function checkLocalUpdates(){
  if(checkingLocal||!canRefreshOverview())return;
  checkingLocal=true;
  const original=state.rowsByDate;
  try{
    const response=await fetch('/api/data',{cache:'no-store',signal:AbortSignal.timeout(5000)});
    if(!response.ok)throw Error('读取失败');
    const data=await response.json();
    if(!canRefreshOverview()||original!==state.rowsByDate)return;
    $('status').textContent='本地已连接';
    if(data.today===state.today&&JSON.stringify(data.rows)===JSON.stringify(rows)
      &&JSON.stringify(data.nutrition)===JSON.stringify(nutrition)&&JSON.stringify(data.foodRefs)===JSON.stringify(foodRefs)&&JSON.stringify(data.hourly)===JSON.stringify(hourly)
      &&JSON.stringify(data.sleepSessions)===JSON.stringify(sleepSessions)
      &&JSON.stringify(data.scores)===JSON.stringify(scores)
      &&JSON.stringify(data.watchMetrics)===JSON.stringify(watchMetrics)
      &&JSON.stringify(data.watchWorkouts)===JSON.stringify(watchWorkouts)
      &&JSON.stringify(data.measurements)===JSON.stringify(measurements)
      &&JSON.stringify(data.goals)===JSON.stringify(goals)
      &&JSON.stringify(data.dayContext)===JSON.stringify(dayContext)
      &&JSON.stringify(data.insights)===JSON.stringify(insights)
      &&JSON.stringify(data.snapshots)===JSON.stringify(dataSnapshots)
    &&JSON.stringify(data.profile)===JSON.stringify(profile)
      &&JSON.stringify(data.energy)===JSON.stringify(energyData))return;
    applyLocalData(data,true);
    displayPage();
  }catch{
    $('status').textContent='自动刷新失败，显示上次记录';
  }finally{checkingLocal=false}
}
window.addEventListener('focus',checkLocalUpdates);
document.addEventListener('visibilitychange',checkLocalUpdates);
setInterval(checkLocalUpdates,30000);
legend('massLegend',massSeries);
legend('girthLegend',girthSeries);
refresh(false).then(()=>{
  if(autoEnergy.checked&&state.today&&!energyData.error&&localStorage.getItem('energyLastWeek')!==state.today){
    syncPeriod(7,0);
  }
});
