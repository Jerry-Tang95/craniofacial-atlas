import {createSlices} from './ct-slices.js'
import {createScene} from './ct-scene.js'
import {volumeSpace} from './ct-volume.js'
import {procedures} from './content.js'

const $=id=>document.getElementById(id)
const names={angle:['左下颌角','右下颌角'],cheek:['左颧骨颧弓','右颧骨颧弓'],jaw:['上颌','下颌'],chin:['颏部']}
const modes={angle:['左侧','右侧','双侧'],cheek:['左侧','右侧','双侧'],jaw:['上颌','下颌','双颌']}
const steps=['术前','定位','截骨','移动','完成']
const fmt=v=>Number(v.toFixed(2))
const slider=(id,label,min,max,value,step=1,unit=' mm')=>
 '<label class="ctSlider">'+label+'<input type="range" id="'+id+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"><output>'+fmt(value)+unit+'</output></label>'
const button=(id,title,primary=false)=>'<button id="'+id+'"'+(primary?' class="ctPrimary"':'')+'>'+title+'</button>'
function selection(name,center){
 return {name,center:center.slice(),width:40,depth:40,height:40,offset:0,slopeX:0,slopeY:0,above:false,connected:false,edits:[]}
}
export function createCT(rendering){
 const dialog=$('ct')
 let worker,scene,volume,drawSlices,space,cursor,threshold,quality,busy=false,request=0
 let procedure,regions=[],active,stage,counts,gridStep,offsets,anchors,placing,editMode,ghost,timer
 let filter=true,radius=3,lesson,animation,automatic=false,plates=0,blocked=false
 const status=(text,error=false)=>{
  $('ctStatus').textContent=text
  $('ctStatus').classList.toggle('ctError',error)
 }
 function lock(on){
  busy=on
  for(const id of ['ctImport','ctWork'])$(id).inert=on
 }
 function stop(){
  clearInterval(timer)
  cancelAnimationFrame(animation)
  timer=null
  $('ctPlay').textContent='播放'
 }
 function reset(){
  stop()
  request++
  worker?.terminate()
  worker=null
  scene?.dispose()
  scene=volume=drawSlices=space=null
  regions=[]
  offsets=anchors=[]
  cursor=counts=null
  for(const id of ['ctMeta','ctThreshold','ctParts','ctEditor','ctMotion','ctPosition','ctSteps','ctGuide'])$(id).replaceChildren()
  $('ctPlanes').replaceChildren()
  $('ctOptions').replaceChildren()
  $('ctImport').hidden=false
  $('ctReplace').hidden=true
  $('ctReset').hidden=false
  $('ctWork').hidden=true
  $('ctPlan').hidden=true
  $('ctPlayback').hidden=true
  $('ctMotion').hidden=true
  $('ctMeasure').textContent=''
  $('ctLesson').hidden=true
  $('ctDir').value=$('ctInput').value=''
  $('ctQuality').value='.8'
  $('ctFilter').checked=true
  lock(false)
  status('请选择一个完整的影像序列')
 }
 $('ctOpen').onclick=()=>{reset();dialog.showModal()}
 $('ctReset').onclick=reset
 $('ctReplace').onclick=()=>{
  stop()
  $('ctWork').hidden=true
  $('ctImport').hidden=false
  $('ctReplace').hidden=true
  $('ctReset').hidden=true
  $('ctOptions').replaceChildren()
  const back=document.createElement('button')
  back.textContent='返回当前 CT'
  back.onclick=()=>{
   $('ctImport').hidden=true
   $('ctWork').hidden=false
   $('ctReplace').hidden=false
   $('ctReset').hidden=false
   display()
   redraw()
  }
  $('ctOptions').append(back)
  status('请选择新的完整 DICOM 序列')
 }
 $('ctExit').onclick=()=>dialog.close()
 dialog.onclose=reset
 $('ctFolder').onclick=()=>$('ctDir').click()
 $('ctFiles').onclick=()=>$('ctInput').click()
 function send(type,data,done){
  const id=++request
  lock(true)
  worker.onmessage=({data:message})=>{
   if(id!==request)return
   if(message.type==='progress'){status(message.text);return}
   if(message.id!==id)return
   lock(false)
   if(message.error){status(message.error,true);return}
   try{done(message)}catch(e){status(e.message,true)}
  }
  worker.postMessage({id,type,...data})
 }
 function index(event){
  const files=Array.from(event.target.files)
  if(!files.length)return
  reset()
  const url=URL.createObjectURL(new Blob([CT_WORKER],{type:'text/javascript'}))
  worker=new Worker(url)
  URL.revokeObjectURL(url)
  worker.onerror=()=>{
   reset()
   status('影像处理已中止，请检查浏览器支持和可用内存',true)
  }
  send('index',{files},({options,skipped})=>{
   for(const option of options){
    const {info,error,index,number,modality,kernel}=option
    const row=document.createElement(error?'div':'button')
    const title='序列 '+(Number(number)||index+1)+' · '+(modality||'CT')
    if(error){
     row.textContent=title+' · '+error
     row.className='ctError'
    }else{
     row.textContent=[title,info.size.join(' × '),fmt(info.spacing[2])+' mm',kernel,info.loss?'有损编码':''].filter(Boolean).join(' · ')
     row.onclick=()=>send('decode',{index},open)
    }
    $('ctOptions').append(row)
   }
   status(options.length?'识别到 '+options.length+' 个序列，跳过 '+skipped+' 个文件。请选择骨骼影像。':'未识别到可用序列，请检查 DICOM 文件',!options.length)
   if(options.length===1&&options[0].info)$('ctOptions').firstChild.click()
  })
 }
 $('ctDir').onchange=$('ctInput').onchange=index
 function open(result){
  volume=result.volume
  space=volumeSpace(volume)
  cursor=[0,0,0]
  stage=0
  editMode=placing=false
  quality=null
  $('ctImport').hidden=true
  $('ctReplace').hidden=false
  $('ctWork').hidden=false
  $('ctMeta').textContent=volume.size.join(' × ')+' · '+volume.spacing.map(fmt).join(' × ')+' mm'+(volume.loss?' · 有损影像':'')+(volume.spacing[2]>2?' · 层间距较大':'')
  const unit=volume.hu?' HU':''
  const min=Math.floor(volume.low),max=Math.ceil(volume.high)
  threshold=volume.hu?Math.min(max-1,Math.max(min,300)):Math.round(min+(max-min)*.38)
  $('ctThreshold').innerHTML=slider('ctLevel',volume.hu?'骨阈值':'灰度阈值',volume.hu?Math.max(min,-500):min,volume.hu?Math.min(max,2000):max,threshold,1,unit)
  scene=createScene(space.extent,hit,rendering)
  drawSlices=createSlices(volume,locate)
  redraw()
  rebuild()
 }
 function redraw(){
  if(!scene)return
  drawSlices(cursor,threshold,stage===0?[]:regions,active)
  scene.cursor(cursor,stage===1?regions[active]:null)
 }
 const observer=new ResizeObserver(redraw)
 observer.observe($('ctPlanes'))
 $('ctCenter').onclick=()=>locate([0,0,0],false)
 for(const item of dialog.querySelectorAll('[data-ct-view]'))item.onclick=()=>scene.view(item.dataset.ctView)
 $('ctOverview').onclick=()=>{stop();scene.frame(procedure,0,true)}
 function locate(point,clicked){
  if(busy)return
  cursor=point
  if(clicked&&editMode){
   $('ctPlayback').hidden=true
   const region=regions[active]
   if(editMode==='center'){
    region.center=point.slice()
    region.placed=true
    region.edits=[]
    editMode=null
    const pending=regions.find(part=>!part.placed)
    status(pending?'还需定位'+pending.name+'。点击右侧「定位'+pending.name+'」继续。':'定位已完成，请核对橙色选区和截骨面后勾选确认框')
   }
   else region.edits.push({center:point.slice(),radius,add:editMode==='add'})
   editor()
   if(innerWidth>720&&regions.every(part=>part.placed))$('ctCheck').parentElement.scrollIntoView({block:'nearest'})
  }
  redraw()
 }
 function hit(point,index){
  if(!point){
   if(editMode==='center')status('未点中骨面，请点击'+regions[active].name+'的骨面或切片中的青色区域',true)
   return
  }
  if(placing){
   const pair=anchors[active]
   const target=pair.length===0?0:active+1
   if(index!==target){status('请在'+(target?regions[active].name:'保留骨骼')+'表面选择固定点',true);return}
   pair.push(point.map((n,i)=>n-(target?offsets[active][i]:0)))
   if(pair.length===2)placing=false
   motion()
   display()
   if(placing)status('请在移动骨段上点击第二个固定点')
   return
  }
  locate(point.map((n,i)=>n-(index&&stage>=3?offsets[index-1][i]:0)),true)
 }
 function rebuild(){
  stop()
  const target=+$('ctQuality').value
  const refresh=quality!==target
  if(refresh)quality=null
  filter=$('ctFilter').checked
  send('build',{volume:refresh?volume:null,quality:target,threshold,filter,regions:[]},data=>{
   quality=target
   gridStep=data.step
   scene.load(data.meshes)
   $('ctPlan').hidden=false
   setup()
   status('骨面已生成 · 重建网格 '+fmt(gridStep)+' mm。请核对扫描范围与骨面。')
  })
 }
 $('ctRebuild').onclick=rebuild
 $('ctProcedure').onchange=()=>{
  if(regions.length)rebuild()
  else setup()
 }
 function setup(){
  stop()
  procedure=$('ctProcedure').value
  automatic=false
  plates=0
  blocked=false
  stage=0
  regions=[]
  active=0
  editMode=placing=ghost=false
  counts=null
  offsets=[]
  anchors=[]
  $('ctEditor').replaceChildren()
  $('ctEditor').hidden=false
  $('ctGhost').setAttribute('aria-pressed','false')
  $('ctMotion').hidden=true
  $('ctPlayback').hidden=true
  $('ctMeasure').textContent=''
  $('ctLesson').hidden=true
  $('ctGuide').replaceChildren()
  scene.display(0,[],false,[],false)
  const options=modes[procedure]
  $('ctParts').innerHTML=(options?'<div class="ctRow"><select id="ctSide" aria-label="演示范围">'+options.map((name,i)=>'<option value="'+i+'" '+(i===2?'selected':'')+'>'+name+'</option>').join('')+'</select></div>':'')+
   '<div class="ctRow">'+button('ctAuto','自动演示',true)+button('ctStart','手动定位')+'</div>'+
   '<p>按当前 CT 的骨骼轮廓估算教学选区。若骨面相交，演示会停在选区核对步骤。</p>'
  $('ctAuto').onclick=()=>start(true)
  $('ctStart').onclick=()=>start(false)
  function start(auto){
   const side=Number($('ctSide')?.value||0)
   lesson=procedures[procedure==='jaw'?side+1:{angle:0,cheek:4,chin:5}[procedure]]
   const parts=names[procedure].filter((_,i)=>side===2||side===i)
   if(auto){
    status('正在根据当前 CT 生成演示')
    send('build',{auto:{procedure,parts},threshold,quality,filter},data=>{
     regions=data.regions
     offsets=data.offsets
     automatic=true
     prepareParts()
     ghost=false
     $('ctGhost').setAttribute('aria-pressed','false')
     showCut(data)
     $('ctStage').scrollIntoView({block:'start'})
     $('ctPlay').click()
    })
    return
   }
   regions=parts.map(name=>selection(name,cursor))
   offsets=regions.map(()=>[0,0,0])
   prepareParts()
   stage=1
   editMode='center'
   editor()
   redraw()
   status('点击三维骨面或切片，定位'+regions[0].name+'中心')
  }
  function prepareParts(){
   anchors=regions.map(()=>[])
   cursor=regions[0].center.slice()
   $('ctParts').innerHTML='<div class="ctRow">'+regions.map((r,i)=>'<button data-ct-part="'+i+'">'+r.name+'</button>').join('')+'</div>'+
    '<div class="ctRow">'+button('ctBack','重新选择范围')+(automatic?button('ctAdjust','调整选区'):'')+'</div>'
   $('ctBack').onclick=setup
   if(automatic){
    $('ctAdjust').onclick=()=>{automatic=false;go(1);invalidate()}
    highlight()
   }
   $('ctGuide').innerHTML='<details><summary>术式说明与风险</summary><p>'+lesson.intro+'</p><p>'+lesson.risk+'</p></details>'
  }
  redraw()
 }
 function editor(){
  const r=regions[active]
  const limit=Math.max(20,Math.ceil(2*Math.max(...space.extent)))
  const pending=regions.findIndex(part=>!part.placed)
  const ready=pending===-1
  const verified=$('ctCheck')?.checked&&!$('ctPlayback').hidden
  $('ctEditor').innerHTML='<div class="ctRow">'+button('ctPick','定位中心')+button('ctUse','使用十字点')+'</div>'+
   slider('width','左右宽度',2,limit,r.width)+slider('depth','前后深度',2,limit,r.depth)+slider('height','上下高度',2,limit,r.height)+
   slider('offset','截骨高度',-r.height/2,r.height/2,r.offset,.5)+slider('slopeX','左右倾斜',-1.5,1.5,r.slopeX,.05,'')+
   slider('slopeY','前后倾斜',-1.5,1.5,r.slopeY,.05,'')+
   '<label><input type="checkbox" id="ctAbove" '+(r.above?'checked':'')+'>选取截骨面上方</label>'+
   '<label><input type="checkbox" id="ctConnected" '+(r.connected?'checked':'')+'>仅保留中心连通骨块</label>'+
   slider('ctRadius','修正半径',1,15,radius)+
   '<div class="ctRow">'+button('ctRemove','擦除')+button('ctAdd','恢复')+button('ctUndo','撤销 '+r.edits.length)+'</div>'+
   '<p>橙色区域随骨段移动。请逐层核对选区，避开不应移动的牙列及其他结构。</p>'+
   (ready?'':'<p id="ctMissing" role="status">勾选前请先定位'+regions.filter(part=>!part.placed).map(part=>part.name).join('、')+'。</p>'+
    button('ctPending','定位'+regions[pending].name))+
   '<label><input type="checkbox" id="ctCheck">已人工核对所有骨段及截骨范围</label>'+button('ctCut','生成骨段',true)
  $('ctPick').onclick=()=>setEdit('center')
  $('ctUse').onclick=()=>{editMode='center';locate(cursor,true)}
  $('ctRemove').onclick=()=>setEdit('remove')
  $('ctAdd').onclick=()=>setEdit('add')
  $('ctUndo').disabled=!r.edits.length
  $('ctUndo').onclick=()=>{r.edits.pop();editor();redraw()}
  $('ctCheck').disabled=!ready
  if(!ready){
   $('ctCheck').setAttribute('aria-describedby','ctMissing')
   $('ctPending').onclick=()=>{
    if(pending!==active)dialog.querySelector('[data-ct-part="'+pending+'"]').click()
    editMode='center'
    highlight()
    status('请点击三维骨面或切片，定位'+regions[active].name+'中心')
    $('ctParts').scrollIntoView({block:'nearest'})
    if(innerWidth<=720)$('ctStage').scrollIntoView({block:'start'})
   }
  }
  $('ctCheck').checked=ready&&!!verified
  $('ctCut').disabled=!$('ctCheck').checked
  $('ctCheck').onchange=()=>$('ctCut').disabled=!$('ctCheck').checked
  $('ctCut').onclick=cut
  $('ctAbove').onchange=()=>{r.above=$('ctAbove').checked;invalidate()}
  $('ctConnected').onchange=()=>{r.connected=$('ctConnected').checked;invalidate()}
  highlight()
 }
 function setEdit(mode){
  editMode=editMode===mode?null:mode
  highlight()
  status(editMode==='center'?'点击三维骨面或切片，定位'+regions[active].name+'中心':editMode?'点击切片，局部修正选区':'点击切片查看当前位置')
 }
 function highlight(){
  for(const item of dialog.querySelectorAll('[data-ct-part]')){
   const i=+item.dataset.ctPart
   item.setAttribute('aria-pressed',i===active)
   item.textContent=regions[i].name+(automatic?'':regions[i].placed?' ✓':' · 待定位')
   item.style.color=automatic&&stage>0&&stage<4?(i?'#ff9d87':'#ffbd74'):''
   item.onclick=()=>{
    active=i
    placing=false
    editMode=stage===1&&!regions[i].placed?'center':null
    cursor=regions[i].center.slice()
    if(stage===1){
     editor()
     if(editMode)status('请点击三维骨面或切片，定位'+regions[i].name+'中心')
    }
    else{motion();highlight()}
    redraw()
   }
  }
  for(const [id,mode] of [['ctPick','center'],['ctRemove','remove'],['ctAdd','add']])$(id)?.setAttribute('aria-pressed',editMode===mode)
 }
 function invalidate(){
  $('ctCheck').checked=false
  $('ctCut').disabled=true
  $('ctPlayback').hidden=true
  redraw()
 }
 function cut(){
  editMode=null
  send('build',{regions,threshold,quality,filter},showCut)
 }
 function showCut(data){
   counts=data.counts
   scene.load(data.meshes)
   blocked=automatic&&(data.blocked||scene.collision(offsets))
   plates=automatic&&!blocked?scene.fix(regions,offsets):0
   $('ctPlayback').hidden=false
   $('ctSteps').innerHTML=steps.map((name,i)=>'<button data-ct-step="'+i+'" '+(blocked&&i>2?'disabled':'')+'>'+(blocked&&i===2?'核对选区':name)+'</button>').join('')
   for(const el of $('ctSteps').children)el.onclick=()=>go(+el.dataset.ctStep)
   if(!automatic)go(2)
 }
 function motion(){
  const removal=procedure==='angle'
  const cheek=procedure==='cheek'
  const labels=removal?['向外','向后','向下']:cheek?['向内','向前','向上']:['向左','向前','向上']
  const values=offsets[active]
  const side=regions[active].name.startsWith('右')?-1:1
  const factors=removal?[side,1,-1]:[cheek?-side:1,-1,1]
  $('ctMotion').innerHTML='<h3>'+regions[active].name+' · '+(removal?'切除示意':'骨段移动')+'</h3>'+
   labels.map((label,i)=>slider('ctMove'+i,label,removal?0:-30,30,values[i]*factors[i],.5)).join('')+
   (removal?'':'<p>负值表示反向移动。'+(automatic?'':'可在完成步骤中手动选取两处固定点。')+'</p>')+
   '<div class="ctRow">'+button('ctZero','移动复位')+(removal||automatic?'':button('ctPlate',placing?'取消选点':'添加固定示意'))+'</div>'
  function changed(){
   if(automatic)plates=scene.fix(regions,offsets)
   display()
  }
  $('ctZero').onclick=()=>{offsets[active]=[0,0,0];motion();changed()}
  $('ctZero').disabled=stage<3
  for(let i=0;i<3;i++){
   const input=$('ctMove'+i)
   input.disabled=stage<3||placing
   input.oninput=()=>{
    stop()
    offsets[active][i]=+input.value*factors[i]
    changed()
   }
  }
  if(!removal&&!automatic){
   $('ctPlate').disabled=stage!==4
   $('ctPlate').onclick=()=>{
    placing=!placing
    anchors[active]=[]
    motion();display()
    if(placing)status('先点击保留骨面，再点击移动骨段，添加固定示意')
   }
  }
 }
 function go(next,auto=false){
  if(blocked&&next>2)return
  if(!auto)stop()
  stage=next
  placing=false
  editMode=null
  $('ctEditor').hidden=stage!==1||automatic
  $('ctMotion').hidden=stage<3
  $('ctGuide').hidden=stage===1
  $('ctLesson').hidden=!automatic
  if(automatic){
   scene.frame(procedure,stage,auto)
   const titles=['观察术前骨骼','定位演示区域','分离骨段','移动骨段',procedure==='angle'?'观察切除后轮廓':plates?'固定示意':'观察骨段位置']
   const notes=[lesson.intro,'根据骨面轮廓估算演示范围。橙色区域对应当前骨段。','亮色边线标出分离边界。旋转模型可观察截面。',procedure==='angle'?'示意骨块向外移出，原位置可用术前轮廓对照。':'观察骨段相对原位置的移动。青色轮廓可随时开启。',procedure==='angle'?'切除区已隐藏，观察下颌下缘的变化。':plates?'固定件根据可见骨面生成，位置仅供教学。':'观察移动后的骨面与邻近结构。']
   if(blocked&&stage===2){
    titles[stage]='核对选区'
    notes[stage]='检测到骨面重叠。彩色区域为待核对的教学选区，已停止生成移动结果。'
   }
   $('ctLesson').innerHTML='<div class="ctProgress">'+steps.map((_,i)=>'<i class="'+(i<=stage?'lit':'')+'"></i>').join('')+'</div><h3>'+titles[stage]+'</h3><p>'+notes[stage]+'</p>'
   highlight()
  }
  if(stage===1&&!automatic){
   editor()
   status('核对选区，修改后请重新生成骨段')
  }else if(stage>=3)motion()
  $('ctPrev').disabled=stage===0
  $('ctNext').disabled=stage===(blocked?2:4)
  $('ctGhost').disabled=stage<3
  for(const el of $('ctSteps').children)el.setAttribute('aria-pressed',+el.dataset.ctStep===stage)
  if(automatic&&auto&&stage>=3){
   ghost=stage===3
   $('ctGhost').setAttribute('aria-pressed',ghost)
  }
  redraw()
  display()
  if(auto&&stage===3){
   const start=performance.now()
   const move=now=>{
    const fraction=Math.min(1,(now-start)/1650)
    scene.display(3,offsets.map(a=>a.map(v=>fraction*v)),ghost,anchors,procedure==='angle')
    if(fraction<1)animation=requestAnimationFrame(move)
   }
   animation=requestAnimationFrame(move)
  }
 }
 function display(){
  const removal=procedure==='angle'
  scene.display(stage,offsets,ghost,anchors,removal)
  $('ctMeasure').textContent=stage<2?'':regions.map((r,i)=>r.name+' · '+fmt(counts[i]*gridStep**3/1000)+' cm³').join('\n')
  if(stage===1&&!automatic)return
  if(stage===1){status('自动估算的演示区域 · 请查看橙色选区');return}
  const intersect=stage>=3&&!(stage===4&&removal)&&scene.collision()
  const hint=stage===2?'下一步可设置移动方向和距离':stage===3?'调整距离后可播放完整过程':stage===4&&removal?'显示切除后骨骼':stage===4?'固定位置仅作示意':'请对照原始切片核对骨段'
  if(automatic){
   if(blocked&&stage===2){
    status('预计骨段与邻近骨面重叠，已停止移动和完成演示。当前仅显示待核对选区。',true)
   }else status(steps[stage]+' · 自动估算的教学演示'+(intersect?' · 骨面相交，仅展示移动方向':''),intersect)
  }else status(intersect?'骨面相交，请核对移动量和选区':steps[stage]+' · '+hint,intersect)
 }
 $('ctPrev').onclick=()=>go(stage-1)
 $('ctNext').onclick=()=>go(stage+1)
 $('ctGhost').onclick=()=>{
  ghost=!ghost
  $('ctGhost').setAttribute('aria-pressed',ghost)
  display()
 }
 $('ctPlay').onclick=()=>{
  if(timer){stop();display();return}
  go(0)
  $('ctPlay').textContent='暂停'
  timer=setInterval(()=>{go(stage+1,true);if(stage===(blocked?2:4))stop()},2300)
 }
 dialog.addEventListener('input',e=>{
  const input=e.target
  if(input.type!=='range')return
  const output=input.nextElementSibling
  const unit=output.textContent.replace(/^[\d.-]+/,'')
  output.textContent=fmt(+input.value)+unit
  if(input.id==='ctLevel'){
   threshold=+input.value
   $('ctPlan').hidden=true
   $('ctPlayback').hidden=true
   stop()
   stage=0
   editMode=placing=false
   scene.display(0,[],false,[],false)
   status('阈值已变化，请重新生成骨面')
   redraw()
  }else if(input.id==='ctRadius')radius=+input.value
  else if(input.id in (regions[active]||{})){
   const r=regions[active]
   r[input.id]=+input.value
   if(input.id==='height'){
    const offset=$('offset')
    offset.min=-r.height/2
    offset.max=r.height/2
    r.offset=+offset.value
    offset.nextElementSibling.textContent=r.offset+' mm'
   }
   invalidate()
  }
 })
 $('ctFilter').onchange=$('ctQuality').onchange=()=>{
  stop()
  $('ctPlan').hidden=true
  $('ctPlayback').hidden=true
  status('重建设置已变化，请重新生成骨面')
 }
}
