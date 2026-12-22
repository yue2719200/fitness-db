function drawSurface(canvas, meshes, projection, highlight) {
  const {width,height,scale,base,angle}=projection;
  const cos=Math.cos(angle),sin=Math.sin(angle);
  const ratio=Math.min(2.5,Math.max(2,window.devicePixelRatio));
  // 仅绘制中央人物，外侧的文字与指引线由 SVG 负责。
  const pixels=Math.ceil(Math.min(width,scale*118)*ratio);
  const lines=Math.ceil(height*ratio);
  const cssWidth=pixels/ratio;
  const context=canvas.getContext('2d');
  if(canvas.width!==pixels||canvas.height!==lines){
    canvas.width=pixels;
    canvas.height=lines;
    canvas.style.width=cssWidth+'px';
    canvas.style.height=height+'px';
  }
  const frame=context.createImageData(pixels,lines);
  const out=new Uint32Array(frame.data.buffer);
  const depth=new Float32Array(out.length).fill(-Infinity);
  const step=scale*ratio;
  const origin=(base-170*scale)*ratio;
  function triangle(p,a,b,c,palette) {
    const x=p[a],y=p[a+1];
    const bx=p[b]-x, by=p[b+1]-y, cx=p[c]-x, cy=p[c+1]-y;
    const area=bx*cy-by*cx;
    if(area<=.00001)return;
    const x0=Math.max(0,Math.ceil(x+Math.min(0,bx,cx)));
    const x1=Math.min(pixels-1,Math.floor(x+Math.max(0,bx,cx)));
    const y0=Math.max(0,Math.ceil(y+Math.min(0,by,cy)));
    const y1=Math.min(lines-1,Math.floor(y+Math.max(0,by,cy)));
    const z=p[a+2],shade=p[a+3];
    const bz=p[b+2]-z,cz=p[c+2]-z;
    const bs=p[b+3]-shade,cs=p[c+3]-shade;
    for(let py=y0;py<=y1;py++){
      let u=(x0-x)*cy-(py-y)*cx;
      let v=(py-y)*bx-(x0-x)*by;
      let offset=py*pixels+x0;
      for(let px=x0;px<=x1;px++,offset++,u+=cy,v-=by){
        if(u<-.0001||v<-.0001||u+v>area+.0001)continue;
        const distance=z+(u*bz+v*cz)/area;
        if(distance<=depth[offset])continue;
        depth[offset]=distance;
        const level=shade+(u*bs+v*cs)/area;
        out[offset]=palette[Math.round(level)];
      }
    }
  }
  for(const mesh of meshes){
    const {vertices,segments,material}=mesh;
    const count=vertices.length/6;
    const screen=new Float32Array(4*count);
    for(let i=0,j=0;i<vertices.length;i+=6,j+=4){
      const x=vertices[i],y=vertices[i+1],z=vertices[i+2];
      const nx=vertices[i+3]*cos+vertices[i+5]*sin;
      const ny=vertices[i+4];
      const nz=vertices[i+5]*cos-vertices[i+3]*sin;
      screen[j]=pixels/2+(x*cos+z*sin)*step;
      screen[j+1]=origin+y*step;
      screen[j+2]=z*cos-x*sin;
      const key=bound(-.48*nx-.56*ny+.67*nz,0,1);
      const edge=bound(.8*nx-.45*ny-.22*nz,0,1);
      const shadow=y<37 ? .15*Math.exp(-((x*x+(y-23)**2)/42)) : 0;
      screen[j+3]=bound(.18+key*.64+edge*.37+nz*.13-shadow,.03,1)*255;
    }
    const stride=segments*4;
    for(let j=0;j<screen.length-stride;j+=4){
      const next=(j+4)%stride===0 ? j+4-stride : j+4;
      const y=vertices[j/4*6+1];
      const active = highlight && (material==='body' || material==='fabric') &&
        Math.abs(y-highlight.y)<highlight.band && mesh.region===highlight.region;
      const palette = active ? accentPalette : palettes[material];
      triangle(screen,j,next,j+stride,palette);
      triangle(screen,next,next+stride,j+stride,palette);
    }
  }
  context.putImageData(frame,0,0);
}


const sites = [
  {field:'shoulder_cm',name:'肩围',region:'arm',y:35,band:3.5,left:true,level:15,hint:'双臂自然下垂，绕三角肌最宽处。',synced:['shoulder_width_cm'],syncedName:'肩宽',radius:(s,f,side)=>s.shoulder*.78*f+side*3.1},
  {field:'chest_cm',name:'胸围',region:'torso',y:44,band:2.4,left:false,level:23,hint:'平乳头绕一圈，自然呼气末读数。',radius:(s,f,side)=>s.chest*Math.hypot(.61*f,.63*side)},
  {field:'arm_flexed_cm',name:'屈臂围',region:'arm',y:49,band:3.5,left:true,level:37,hint:'固定同侧，建议右臂，屈臂发力量最粗处。',synced:['arm_left_cm','arm_right_cm'],syncedName:'臂围',radius:(s,f,side)=>s.upperArmX*f+side*s.arm*.76},
  {field:'waist_navel_cm',name:'肚脐腰围',region:'torso',y:66,band:2.5,left:false,level:47,hint:'放松腹部，过肚脐水平绕一圈。',radius:(s,f,side)=>s.waist*Math.hypot(.84*f,.69*side)},
  {field:'thigh_cm',name:'大腿围',region:'leg',y:102,band:3.5,left:true,level:67,hint:'站立放松，固定同侧量大腿最粗处。',synced:['thigh_left_cm','thigh_right_cm'],syncedName:'腿围',radius:(s,f,side)=>(s.legX+.5)*f+s.thigh*.65*side},
  {field:'neck_cm',name:'颈围',region:'torso',y:20,band:3,left:false,level:8,hint:'喉结下方水平绕一圈，放松不仰头。',synced:['neck_cm'],syncedName:'颈围',radius:(s,f,side)=>5.8*(1+(s.volume-1)*.46)*f+side*5.2},
  {field:'hip_cm',name:'臀围',region:'torso',y:80,band:3,left:false,level:60,hint:'双脚并拢，臀部最突出处水平绕一圈。',synced:['hip_cm'],syncedName:'臀围',radius:(s,f,side)=>s.hip*.84*f+side*s.hip*.53},
  {field:'forearm_cm',name:'小臂围',region:'arm',y:64,band:3,left:true,level:52,hint:'屈肘，前臂最粗处绕一圈。',synced:['forearm_left_cm','forearm_right_cm'],syncedName:'小臂围',radius:(s,f,side)=>{const elbowX=s.upperArmX+(s.handX-s.upperArmX)*.39;return (elbowX+1.8)*f+side*s.arm*.55}},
  {field:'calf_cm',name:'小腿围',region:'leg',y:133,band:3.5,left:true,level:82,hint:'站立放松，小腿最粗处水平绕一圈。',synced:['calf_left_cm','calf_right_cm'],syncedName:'小腿围',radius:(s,f,side)=>{const kneeX=s.legX+1.8;return (kneeX+.8)*f+side*5.75*s.volume}}
];
const shapeFields=['weight_kg',...sites.filter(site=>MEASURE_FIELDS.includes(site.field)).map(site=>site.field)];
let selectedSite=sites[3];
const scenes=new Map();
const angles={front:0,side:90,back:180};
let orientation=0;
let labOrientation=0;

function formMeasurement(field){
  const input=$('f_'+field);
  if(!input.validity.valid)return numeric(state.originalRow[field]);
  return effectiveValue(field);
}
function readShape(edit) {
  const pairs=shapeFields.map(field=>[field,edit?formMeasurement(field):numeric(latest(field)?.[field])]);
  return Object.fromEntries(pairs);
}
function shoulderRatio(values){
  const shoulder=numeric(values.shoulder_cm),waist=numeric(values.waist_navel_cm);
  return shoulder>0 && waist>0 ? (shoulder/waist).toFixed(2) : '—';
}
function changeText(value,previous){
  if(value===null || previous===null)return '—';
  const difference=Math.round((value-previous)*100)/100;
  return difference>0?'+'+difference:String(difference);
}
function showPreviousMeasure(field,hint){
  const previous=rows.findLast(row=>row.date<state.currentDate && numeric(row[field])!==null);
  if(!previous)return;
  const value=numeric(previous[field]);
  const current=formMeasurement(field);
  const change=current===null?'':' · '+changeText(current,value)+' cm';
  hint.textContent='上次 '+md(previous.date)+' '+value+' cm'+change;
  hint.title=previous.date+' · '+value+' cm';
}
function focusMeasure(site) {
  if(busy)return;
  if(activePage==='overview' && state.currentDate!==state.today){
    selectDate(state.today);
    if(state.currentDate!==state.today)return;
  }
  selectedSite=site;
  openShapeField($('f_'+site.field));
}
function openShapeField(input){
  showPage('entry');
  $('measureDetails').open=true;
  drawBody('editMap');
  input.focus({preventScroll:true});
  input.scrollIntoView({block:'center',behavior:'smooth'});
}
function setupScene(box, lab){
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  const overlay=document.createElementNS('http://www.w3.org/2000/svg','svg');
  overlay.setAttribute('aria-hidden','true');
  overlay.classList.add('leaders');
  const handle=document.createElement('div');
  handle.className='turntable';
  handle.tabIndex=0;
  handle.setAttribute('role','slider');
  handle.setAttribute('aria-label','旋转体型示意，左右拖动或使用方向键');
  handle.setAttribute('aria-valuemin','0');
  handle.setAttribute('aria-valuemax','359');
  box.append(canvas,handle,overlay);
  let pointer=null;
  const angle=()=>lab?labOrientation:orientation;
  handle.onpointerdown=event=>{
    if(!event.isPrimary||event.button!==0)return;
    handle.setPointerCapture(event.pointerId);
    pointer={x:event.clientX,y:event.clientY,degrees:angle()};
    event.preventDefault();
  };
  // 横向旋转时阻止浏览器启动惯性滚动，保留纵向滑动和旋转后紧接的点击。
  handle.addEventListener('touchmove',event=>{
    if(!pointer || !event.cancelable || event.touches.length!==1)return;
    const touch=event.touches[0];
    const dx=Math.abs(touch.clientX-pointer.x);
    const dy=Math.abs(touch.clientY-pointer.y);
    if(dx>dy)event.preventDefault();
  },{passive:false});
  handle.onpointermove=event=>{
    if(pointer && handle.hasPointerCapture(event.pointerId)){
      const dx=(event.clientX-pointer.x)/Math.max(180,box.clientWidth*.72);
      rotateTo(pointer.degrees+dx*270,lab);
    }
  };
  handle.onlostpointercapture=()=>pointer=null;
  handle.onkeydown=event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    if(event.key==='Home'||event.key==='End')rotateTo(event.key==='Home'?0:359,lab);
    else rotateTo(angle()+(event.key==='ArrowLeft'?-15:15),lab);
  };
  const buttons=[];
  if(!lab){
    sites.forEach((s,i)=>{
      const label=document.createElement('button');
      label.className='map-label'+(s.left?'':' right');
      label.dataset.site=i;
      label.style.top=s.level+'%';
      label.onclick=()=>selectSite(s);
      label.onfocus=()=>{
        if(selectedSite===s)return;
        selectedSite=s;
        drawBody(box.id);
      };
      buttons.push(label);
      box.append(label);
    });
    function selectSite(site) {
      selectedSite=site;
      drawBody(box.id);
      if (box.id==='editMap' && MEASURE_FIELDS.includes(site.field)) focusMeasure(site);
    }
    overlay.onclick=event=>{
      const target=event.target.closest('[data-site]');
      if (target) selectSite(sites[+target.dataset.site]);
    };
  }
  const scene={canvas,handle,overlay,buttons,lab,box};
  scenes.set(box.id,scene);
  return scene;
}
function rotateTo(degrees,lab){
  const next=(Math.round(degrees)%360+360)%360;
  if(lab)labOrientation=next;
  else orientation=next;
  for(const selector of document.querySelectorAll(lab?'[data-lab-view]':'[data-view]')){
    const key=lab?selector.dataset.labView:selector.dataset.view;
    selector.setAttribute('aria-pressed',String(angles[key]===next));
  }
  for(const scene of scenes.values()){
    if(scene.lab!==lab || !scene.box.clientWidth || scene.paintQueued)continue;
    scene.paintQueued=true;
    requestAnimationFrame(()=>{
      scene.paintQueued=false;
      if(scenes.get(scene.box.id)===scene)paintScene(scene);
    });
  }
}
function setScene(id,values,height,lab=false,sharedScale=null){
  const box=$(id);
  if(!box.clientWidth || !box.clientHeight)return;
  const scene=scenes.get(id)||setupScene(box,lab);
  const shape=shapeDimensions(values,height);
  const signature=JSON.stringify(shape);
  if(scene.signature!==signature){
    scene.signature=signature;
    scene.shape=shape;
    scene.meshes=makeMesh(shape);
  }
  scene.stature=height;
  scene.sharedScale=sharedScale;
  paintScene(scene);
}
function paintScene(scene){
  const {box,canvas,handle,overlay,meshes,shape,lab,stature,sharedScale}=scene;
  const width=box.clientWidth,height=box.clientHeight;
  if(!width||!height)return;
  const degrees=lab?labOrientation:orientation;
  const angle=degrees*Math.PI/180;
  // 固定脚底基线，比较视图采用同一纵向比例尺。
  const room=Math.max(width-132,width*.55);
  // 单人卡片给头顶留白，较高的身高逐渐贴近可用空间。双人对照始终使用同一比例尺。
  const heightFraction=stature<=172 ? stature/181 : 1-9/181*Math.exp((172-stature)/9);
  const scale=sharedScale??Math.min((height-14)/170*heightFraction,room/(2*(shape.handX+4)));
  const frame=[scene.signature,width,height,scale,degrees,lab?'':selectedSite.field].join('|');
  if(frame===scene.lastFrame)return;
  scene.lastFrame=frame;
  const base=height-9;
  handle.setAttribute('aria-valuenow',String(degrees));
  handle.setAttribute('aria-valuetext',degrees+' 度');
  drawSurface(canvas,meshes,{width,height,angle,scale,base},lab?null:selectedSite);
  if(lab){
    if(box.id==='beforeModel' && $('showOutline').checked)drawOutline(canvas);
    return;
  }
  overlay.setAttribute('viewBox','0 0 '+width+' '+height);
  const sideAmount=Math.abs(Math.sin(angle));
  const frontAmount=Math.abs(Math.cos(angle));
  const radiusBySite=sites.map(site=>site.radius(shape,frontAmount,sideAmount));
  overlay.innerHTML=sites.map((s,i)=>{
    const direction=s.left?-1:1;
    const x=width/2+direction*radiusBySite[i]*scale;
    const y=base-(170-s.y)*scale;
    const anchor=height*s.level/100;
    const end=s.left?62:width-62;
    const elbow=x+(end-x)*.48;
    return `<g class="target ${s===selectedSite?'active':''}" data-site="${i}">
      <path d="M${x} ${y} H${elbow} L${end-direction*11} ${anchor} H${end}" stroke="var(--model)" fill="none"/>
      <circle class="halo" cx="${x}" cy="${y}" r="10" fill="var(--teal)"/>
      <circle class="spot" cx="${x}" cy="${y}" r="4"/>
      <circle class="hit" cx="${x}" cy="${y}" r="10" fill="transparent"/></g>`;
  }).join('');
}
function syncedPairReading(keys,maxDate){
  const found=keys.map(key=>({key,record:syncedGirthLatest(key,maxDate)})).filter(item=>item.record);
  if(!found.length)return null;
  const date=found.map(item=>item.record.date).sort().at(-1);
  const current=found.filter(item=>item.record.date===date);
  const value=current.reduce((sum,item)=>sum+item.record.value,0)/current.length;
  return {value:Math.round(value*10)/10,date,detail:current.map(item=>item.record.value).join(' / ')};
}
function siteReading(site,edit){
  if(edit && MEASURE_FIELDS.includes(site.field))return {name:site.name,value:formMeasurement(site.field),date:state.currentDate,source:'local',detail:''};
  const row=edit?null:rows.findLast(r=>r.date<=state.today && numeric(r[site.field])!==null);
  const value=numeric(row?.[site.field]);
  if(value!==null)return {name:site.name,value,date:row.date,source:'local',detail:''};
  if(site.synced){
    const synced=syncedPairReading(site.synced,edit?state.currentDate:state.today);
    if(synced)return {name:site.syncedName,value:synced.value,date:synced.date,source:'xunji',detail:synced.detail};
  }
  return {name:site.name,value:null,date:edit?state.currentDate:null,source:'local',detail:''};
}
function drawBody(id){
  const box=$(id);
  const edit=id==='editMap';
  if(!box.clientWidth||!box.clientHeight)return;
  const values=readShape(edit);
  const readings=sites.map(site=>siteReading(site,edit));
  setScene(id,values,profileHeight);
  const scene=scenes.get(id);
  scene.buttons.forEach((button,i)=>{
    const site=sites[i];
    const reading=readings[i];
    const fromSynced=reading.source==='xunji';
    button.classList.toggle('selected',site===selectedSite);
    button.setAttribute('aria-pressed',String(site===selectedSite));
    button.title=(reading.date?reading.date+' · ':'')+(fromSynced
      ?('训记同步 '+reading.name+(reading.detail?' '+reading.detail+' cm':'')+(site.name!==reading.name?'（本地口径为'+site.name+'）':''))
      :site.hint);
    const readingKey=reading.name+'|'+String(reading.value);
    if(button.dataset.reading!==readingKey){
      button.dataset.reading=readingKey;
      button.innerHTML=reading.name+'<strong>'+(reading.value??'—')+' <small>cm</small></strong>';
    }
  });
  if(edit){
    $('editTip').textContent=selectedSite.name+' · '+selectedSite.hint;
    $('editRatio').textContent='肩腰比 '+shoulderRatio(values);
    $('editMass').textContent=values.weight_kg===null?'体重待录入':values.weight_kg+' kg';
    $('editHeight').textContent=profileHeight+' cm';
    return;
  }
  renderSiteInfo();
  $('openHeight').textContent=profileHeight+' cm';
  $('overviewMass').textContent=values.weight_kg===null?'待称重':values.weight_kg+' kg';
  $('overviewMass').title=latest('weight_kg')?.date??'';
  const waistDate=latest('waist_navel_cm')?.date;
  const sameDate=waistDate && waistDate===latest('shoulder_cm')?.date;
  const filledCount=readings.filter(reading=>reading.value!==null).length;
  const syncedCount=readings.filter(reading=>reading.source==='xunji').length;
  $('overviewRatio').textContent=sameDate?'肩腰比 '+shoulderRatio(values):filledCount+'/'+sites.length+' 项围度'+(syncedCount?' · 含训记 '+syncedCount+' 项':'');
  $('overviewRatio').title=sameDate?'同日测量 · '+waistDate:'按最近记录汇总；含训记同步的围度，口径不同分别记录';
}


// 身高是浏览器级显示设置，不参与每日表单的载荷。
$('defaultHeight').textContent=defaultHeight;
for(const button of document.querySelectorAll('[data-height]')){
  button.onclick=()=>{
    $('heightValue').value=profileHeight;
    $('heightDialog').showModal();
    $('heightValue').select();
  };
}
$('restoreHeight').onclick=()=>$('heightValue').value=defaultHeight;
$('heightForm').onsubmit=event=>{
  event.preventDefault();
  profileHeight=$('heightValue').valueAsNumber;
  localStorage.setItem(heightKey,String(profileHeight));
  $('heightDialog').close();
  drawBody(activePage==='entry'?'editMap':'bodyMap');
};
for(const button of document.querySelectorAll('[data-close]')){
  button.onclick=()=>button.closest('dialog').close();
}

// 试调在窗口内保留两个单日快照，日期互相独立，所有输入均位于 #entry 之外。
const trialFields=['height', 'weight_kg', ...MEASURE_FIELDS];
const shapeLab=$('shapeLab');
let snapshots;
let baseline;
let trial;
function buildTrialInputs(){
  const heightSpec={label:'身高',unit:'cm',min:100,max:240};
  for(const key of trialFields){
    const spec=key==='height'?heightSpec:state.fieldSpecs[key];
    const label=key==='weight_kg'?'体重':spec.label;
    const row=document.createElement('div');
    row.className='trial-row';
    row.innerHTML=`<label for="trial_${key}">${escapeHtml(label)} <small>${escapeHtml(spec.unit)}</small></label>
      <span id="base_${key}"></span>
      <input type="number" id="trial_${key}" min="${spec.min}" max="${spec.max}" step="${key==='height'?'0.1':'any'}"
        inputmode="decimal" placeholder="—" title="${spec.min}–${spec.max} ${escapeHtml(spec.unit)}" ${key==='height'?'required':''}>
      <span id="diff_${key}"></span>`;
    $('trialInputs').append(row);
  }
}
function openLab(){
  if(busy)return;
  if(!$('trialInputs').childElementCount)buildTrialInputs();
  snapshots=new Map();
  const selects=[$('baselineDate'),$('trialDate')];
  for(const select of selects)select.replaceChildren();
  function addSnapshot(id,label,values){
    snapshots.set(id,{height:profileHeight,...values});
    for(const select of selects)select.add(new Option(label,id));
  }
  if(activePage==='entry')addSnapshot('draft',state.currentDate+' · 录入中',readShape(true));
  for(const row of [...rows].reverse()){
    const values=Object.fromEntries(shapeFields.map(field=>[field,numeric(row[field])]));
    if(!Object.values(values).some(value=>value!==null))continue;
    const count=MEASURE_FIELDS.filter(key=>values[key]!==null).length;
    addSnapshot(row.date,count?row.date+' · 围度 '+count+'/5':row.date,values);
  }
  if(!snapshots.size)addSnapshot('empty','暂无记录',readShape(false));
  const custom=new Option('自定义试调','custom');
  custom.disabled=true;
  $('trialDate').add(custom);
  baseline=snapshots.get($('baselineDate').value);
  $('showOutline').checked=false;
  shapeLab.showModal();
  shapeLab.scrollTop=0;
  labOrientation=orientation;
  loadTrial($('baselineDate').value);
  rotateTo(labOrientation,true);
}
function loadTrial(id){
  $('trialDate').value=id;
  trial={...snapshots.get(id)};
  for(const key of trialFields)$('trial_'+key).value=trial[key]??'';
  renderTrial();
}
// 取基准画布的透明边界画出外轮廓，与试调模型共用中心线、脚底和缩放。
function drawOutline(source){
  const outline=$('outlineCanvas')||document.createElement('canvas');
  if(!outline.id){
    outline.id='outlineCanvas';
    outline.setAttribute('aria-hidden','true');
    $('afterModel').append(outline);
  }
  outline.hidden=false;
  outline.width=source.width;
  outline.height=source.height;
  outline.style.width=source.style.width;
  outline.style.height=source.style.height;
  const context=outline.getContext('2d');
  const offset=Math.round(source.width/parseFloat(source.style.width)*1.35);
  for(let i=0;i<8;i++){
    const theta=i*Math.PI/4;
    context.drawImage(source,Math.round(offset*Math.sin(theta)),Math.round(offset*Math.cos(theta)));
  }
  context.globalCompositeOperation='source-in';
  context.fillStyle=getComputedStyle(shapeLab).getPropertyValue('--orange').trim();
  context.fillRect(0,0,outline.width,outline.height);
  context.globalCompositeOperation='destination-out';
  context.drawImage(source,0,0);
}
$('showOutline').onchange=event=>{
  if(event.target.checked)drawOutline(scenes.get('beforeModel').canvas);
  else $('outlineCanvas').hidden=true;
};
function renderTrial(){
  if(!shapeLab.open)return;
  let message='';
  for(const key of trialFields){
    const input=$('trial_'+key);
    const valid=input.validity.valid;
    if(valid)trial[key]=numeric(input.value);
    else if(!message)message=input.labels[0].textContent.trim()+' 范围 '+input.min+'–'+input.max;
    const baseValue=baseline[key];
    $('base_'+key).textContent=baseValue??'—';
    const delta=$('diff_'+key);
    delta.textContent=valid?changeText(trial[key],baseValue):'—';
    delta.classList.toggle('delta',delta.textContent!=='—' && delta.textContent!=='0');
  }
  $('trialStatus').textContent=message;
  $('beforeRatio').textContent='肩腰比 '+shoulderRatio(baseline);
  const ratioValid=$('trial_shoulder_cm').validity.valid && $('trial_waist_navel_cm').validity.valid;
  $('afterRatio').textContent='肩腰比 '+(ratioValid?shoulderRatio(trial):'—');
  // 两侧共用一把尺，即使其中一个人物过宽，也同步缩小二者。
  const width=Math.min($('beforeModel').clientWidth,$('afterModel').clientWidth);
  const height=$('beforeModel').clientHeight;
  const fits=[baseline,trial].map(v=>{
    const extent=shapeDimensions(v,v.height).handX+4;
    return width*.94/(2*extent*v.height);
  });
  const scale=Math.min((height-14)/(170*Math.max(baseline.height,trial.height)),...fits);
  setScene('beforeModel',baseline,baseline.height,true,scale*baseline.height);
  setScene('afterModel',trial,trial.height,true,scale*trial.height);
}
$('baselineDate').onchange=event=>{
  baseline=snapshots.get(event.target.value);
  renderTrial();
};
$('trialDate').onchange=event=>loadTrial(event.target.value);
$('resetTrial').onclick=()=>loadTrial($('baselineDate').value);
$('trialInputs').oninput=()=>{
  $('trialDate').value='custom';
  renderTrial();
};
shapeLab.onclose=()=>{
  if(shapeLab.open)return;
  snapshots=baseline=trial=null;
  $('trialInputs').replaceChildren();
  for(const id of ['beforeModel','afterModel']){
    scenes.delete(id);
    $(id).replaceChildren();
  }
};
for(const button of document.querySelectorAll('[data-lab]'))button.onclick=openLab;
for(const button of document.querySelectorAll('[data-view]'))button.onclick=()=>rotateTo(angles[button.dataset.view],false);
for(const button of document.querySelectorAll('[data-lab-view]'))button.onclick=()=>rotateTo(angles[button.dataset.labView],true);


const teal='var(--teal)', orange='var(--orange)', blue='var(--blue)', violet='var(--violet)';
const massSeries=[
  {field:'weight_kg',label:'晨重',unit:'kg',color:teal},
  {field:'bodyfat_pct',label:'体脂率',unit:'%',color:orange},
  {field:'average',label:'7 日均重',unit:'kg',color:'var(--blue)'}
];
const girthSeries=sites.filter(site=>MEASURE_FIELDS.includes(site.field)).map((site,i)=>({field:site.field,label:site.name,unit:'cm',color:[blue,teal,orange,violet,'#c85b93'][i]}));
let rangeDays=30;
let activePage='overview';
let rows=[];
function numeric(value) {
  if(value==null || String(value).trim()==='') return null;
  const n=Number(value);
  return Number.isFinite(n)?n:null;
}
function latest(field) {
  return rows.findLast(r=>numeric(r[field])!==null);
}
function mean(data,field) {
  const values=data.map(r=>numeric(r[field])).filter(v=>v!==null);
  return {value:values.length?values.reduce((a,b)=>a+b,0)/values.length:null,n:values.length};
}
const daysBetween=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
const md=date=>date.slice(5).replace('-','/');
const dec=v=>v===null?'—':v.toFixed(1);
const comma=v=>v===null?'—':Math.round(v).toLocaleString('en-US');
function pointsPath(points,field,coords) {
  // 按自然日断线，避免把出差等缺测时段画成实测趋势。
  let previous;
  const paths=[];
  for(const row of points){
    if(numeric(row[field])===null) continue;
    if(!previous || daysBetween(previous,row.date)!==1) paths.push([]);
    paths.at(-1).push(coords(row));
    previous=row.date;
  }
  return paths;
}
function sparkline(field){
  const data=rows.filter(r=>numeric(r[field])!==null).slice(-12);
  if(data.length<2) return '';
  const values=data.map(r=>+r[field]);
  const low=Math.min(...values), span=Math.max(...values)-low;
  const coords=r=>[3+daysBetween(data[0].date,r.date)*104/daysBetween(data[0].date,data.at(-1).date),span?40-32*(+r[field]-low)/span:24];
  const paths=pointsPath(data,field,coords);
  const shape=paths.map(p=>p.length===1?'<circle cx="'+p[0][0]+'" cy="'+p[0][1]+'" r="2" fill="currentColor"/>':
    `<path d="M${p.join(' L')} V51 H${p[0][0]}Z" fill="url(#spark${field})"/><path d="M${p.join(' L')}" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round"/>`).join('');
  return `<svg class="viz" viewBox="0 0 112 52" aria-hidden="true"><defs><linearGradient id="spark${field}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>${shape}</svg>`;
}
function ring(value,goal,coverage=false){
  if(value===null) return '';
  const pct=100*value/goal;
  if(coverage){
    return `<svg viewBox="0 0 88 82" class="viz ring" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round">
        <path d="M14 61 A35 35 0 1 1 74 61" opacity=".2"/>
        ${pct>0?`<path d="M14 61 A35 35 0 1 1 74 61" pathLength="100" stroke-dasharray="${pct} 100"/>`:''}
      </g>
      <text x="44" y="46" text-anchor="middle" font-size="17" font-weight="700" fill="currentColor">${Math.round(pct)}%</text>
      <text x="44" y="73" text-anchor="middle" font-size="12" fill="#d3e3d8">覆盖率</text>
    </svg>`;
  }
  return `<svg viewBox="0 0 80 80" class="viz ring" aria-hidden="true">
    <g fill="none" stroke="currentColor" stroke-width="6.4"><circle opacity=".12" cx="40" cy="40" r="33"/>
    <circle cx="40" cy="40" r="33" pathLength="100" stroke-dasharray="${Math.min(100,pct)} 100" transform="rotate(-90 40 40)" stroke-linecap="round"/></g>
    <text x="40" y="45" text-anchor="middle" font-size="15" font-weight="650" fill="currentColor">${Math.round(pct)}%</text></svg>`;
}