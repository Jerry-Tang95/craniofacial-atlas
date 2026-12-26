
import {createScene} from './ct-scene.js'
import {chinAmounts} from './ct-cut.js'

const $=id=>document.getElementById(id)
const fmt=v=>Number(v.toFixed(2))
const modes={
 cheek:{title:'颧骨颧弓',controls:[['lateral','颧部宽度',-4]]},
 angle:{title:'下颌角',controls:[['arc','截骨量',8,0],['lateral','下颌宽度',-5]]},
 jaw:{title:'正颌',controls:[['upper','上颌前后',3],['lower','下颌前后',-3]]},
 chin:{title:'颏成形',controls:[['cut','截骨量',8,0],['forward','下巴前后',4],['length','下巴长度',0]]}
}
function newPlan(mode){
 const settings={mode}
 for(const [name,,value] of modes[mode].controls)settings[name]=value
 return {settings,progress:50,included:false}
}
const slider=(id,label,min,max,value,step=1,unit=' mm')=>
 '<label class="ctSlider">'+label+'<input type="range" id="'+id+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"><output>'+value+unit+'</output></label>'
export function createCT(rendering){
 const dialog=$('ct')
 let worker,scene,volume,quality,qualityStep,request=0,frame,skin,plans,settings,mode,playing,brush=false
 const choices=dialog.querySelectorAll('[data-ct-mode]')
 const status=(text,error=false)=>{
  $('ctStatus').textContent=text
  $('ctStatus').classList.toggle('ctError',error)
 }
 function lock(on){
  for(const id of ['ctImport','ctWork'])$(id).inert=on
 }

 const cutting=()=>$('ctBone').getAttribute('aria-pressed')==='true'&&
  (mode==='angle'&&settings?.arc>0||mode==='chin'&&settings?.cut>0)
 function stop(){
  cancelAnimationFrame(playing)
  playing=null
  if($('ctCutPreview').getAttribute('aria-pressed')==='true'){
   $('ctCutPreview').setAttribute('aria-pressed','false')
   $('ctCutPreview').textContent='显示分离骨块'
   scene.update(plans.angle.progress)
  }
  if(playing&&cutting())scene.update(plans[mode].progress)
  $('ctPlay').textContent=mode==='summary'?'播放综合变化':cutting()?'播放截骨演示':'播放当前场景变化'
 }
 function reset(){
  stop()
  request++
  worker?.terminate()
  worker=null
  scene?.dispose()
  scene=volume=frame=skin=plans=settings=mode=null
  brush=false
  $('ctOptions').replaceChildren()
  $('ctAvailability').textContent=''
  $('ctTitle').textContent=''
  $('ctMeta').textContent=''
  $('ctThreshold').replaceChildren()
  $('ctDirections').replaceChildren()
  $('ctMotion').replaceChildren()
  $('ctCombined').replaceChildren()
  $('ctBrushOptions').hidden=true
  $('ctBrush').textContent='局部擦除'
  $('ctBrush').setAttribute('aria-pressed','false')
  $('ctHint').textContent='在术后模型上涂抹，局部减弱形变。'
  $('ctAmount').value=50
  $('ctPercent').textContent='50%'
  $('ctSkin').disabled=$('ctBone').disabled=true
  $('ctImport').hidden=false
  $('ctReplace').hidden=true
  $('ctReset').hidden=false
  $('ctWork').hidden=true
  $('ctPlan').hidden=true
  $('ctScan').open=false
  $('ctDir').value=$('ctInput').value=''
  $('ctQuality').value='.8'
  $('ctFilter').checked=true
  $('ctRadius').value=18
  $('ctSize').textContent='18 mm'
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
   describe()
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
   if(message.error){
    if(type==='build'&&frame){
     $('ctPlan').hidden=false
     $('ctTitle').textContent=mode==='summary'?'综合模拟':modes[mode].title+'模拟'
     $('ctSkin').disabled=!skin
     $('ctBone').disabled=false
     for(const item of choices)item.disabled=false
     $('ctAvailability').textContent='重建失败，继续显示上一次结果。'
    }
    status(message.error,true)
    return
   }
   try{done(message)}catch(e){status(e.message,true)}
  }
  worker.postMessage({id,type,...data})
 }
 function index(event){
  const files=Array.from(event.target.files)
  if(!files.length)return
  const selectedMode=mode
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
     row.onclick=()=>send('decode',{index},result=>open(result,selectedMode))
    }
    $('ctOptions').append(row)
   }
   status(options.length?'识别到 '+options.length+' 个序列，跳过 '+skipped+' 个文件。请选择骨骼影像。':'未识别到可用序列，请检查 DICOM 文件',!options.length)
   if(options.length===1&&options[0].info)$('ctOptions').firstChild.click()
  })
 }
 $('ctDir').onchange=$('ctInput').onchange=index

 function open(result,selectedMode){
  volume=result.volume
  quality=null
  $('ctImport').hidden=true
  $('ctReplace').hidden=false
  $('ctWork').hidden=false
  const resolution=volume.factor>1?' · 分块降采样 ×'+volume.factor+' → '+volume.size.join(' × '):''
  $('ctMeta').textContent=volume.sourceSize.join(' × ')+resolution+' · '+volume.spacing.map(fmt).join(' × ')+' mm'+(volume.loss?' · 有损影像':'')
  const unit=volume.hu?' HU':''
  const min=Math.floor(volume.low),max=Math.ceil(volume.high)
  const threshold=volume.hu?Math.min(max-1,Math.max(min,300)):Math.round(min+(max-min)*.38)
  $('ctThreshold').innerHTML=slider('ctLevel',volume.hu?'骨阈值':'灰度阈值',volume.hu?Math.max(min,-500):min,volume.hu?Math.min(max,2000):max,threshold,1,unit)
  plans=Object.fromEntries(Object.keys(modes).map(key=>[key,newPlan(key)]))
  scene=createScene(rendering,brushButtons)
  rebuild(selectedMode)
 }
 function describe(){
  const text=!frame?'未识别到完整颌面范围，仅显示原始骨骼。':!skin?'缺少可用的面部软组织轮廓，已切换为骨骼模拟。':'拖动可同步旋转，点击外观可查看当前 CT 的面部表面。'
  $('ctAvailability').textContent=text
  status(!frame?text:'本机重建 · 网格 '+qualityStep+' mm · '+(skin?'外观与骨骼可切换':'仅骨骼模拟'),!frame)
 }
 function rebuild(selectedMode=mode){
  stop()
  const target=+$('ctQuality').value
  const refresh=quality!==target
  if(refresh)quality=null
  $('ctPlan').hidden=true
  for(const item of choices)item.disabled=true
  $('ctSkin').disabled=$('ctBone').disabled=true
  $('ctTitle').textContent='重建影像'
  $('ctAvailability').textContent=''
  send('build',{refresh,quality:target,threshold:+$('ctLevel').value,filter:$('ctFilter').checked},data=>{
   quality=target
   qualityStep=fmt(data.step)
   frame=data.frame
   skin=!!data.skin
   scene.load(data)
   $('ctSkin').disabled=!skin
   $('ctBone').disabled=false
   for(const item of choices)item.disabled=false
   $('ctPlan').hidden=false
   $('ctPlan').disabled=!frame
   $('ctUnavailable').hidden=!!frame
   $('ctCompare').lastElementChild.textContent=frame?'术后 · 模拟示意':'原始骨骼 · 同步视图'
   selectLayer('bone')
   selectMode(selectedMode||'chin')
   describe()
  })
 }
 $('ctRebuild').onclick=()=>rebuild()
 function selectLayer(key){
  stop()
  setBrush(false)
  scene.select(key)
  $('ctSkin').setAttribute('aria-pressed',key==='skin')
  $('ctBone').setAttribute('aria-pressed',key==='bone')
  if(frame&&mode)render()
  brushButtons()
 }
 $('ctSkin').onclick=()=>selectLayer('skin')
 $('ctBone').onclick=()=>selectLayer('bone')
 for(const el of choices)el.onclick=()=>selectMode(el.dataset.ctMode)
 for(const el of dialog.querySelectorAll('[data-ct-view]'))el.onclick=()=>{
  const focus=!!el.closest('#ctAngleGuide')
  scene.view(el.dataset.ctView,focus)
  if(focus&&innerWidth<=900)$('ctStage').scrollIntoView({block:'start'})
 }
 $('ctOverview').onclick=()=>scene.view('oblique')
 function selectMode(key){
  stop()
  setBrush(false)
  mode=key
  settings=plans[mode]?.settings
  for(const el of choices)el.setAttribute('aria-pressed',el.dataset.ctMode===key)
  $('ctSingle').hidden=!settings
  $('ctSummary').hidden=!!settings
  $('ctRestore').hidden=!settings
  $('ctTitle').textContent=settings?modes[mode].title+'模拟':'综合模拟'
  if(!settings){
   summary()
   render()
   return
  }
  $('ctAngleGuide').hidden=mode!=='angle'
  $('ctChinGuide').hidden=mode!=='chin'
  $('ctJawHint').hidden=mode!=='jaw'
  $('ctDirections').innerHTML=mode==='chin'?['前移','后移','缩短','延长'].map((name,i)=>'<button data-ct-direction="'+i+'">'+name+'</button>').join(''):''
  for(const el of $('ctDirections').children)el.onclick=()=>{
   stop()
   const [forward,length]=[[4,0],[-4,0],[0,-4],[0,4]][+el.dataset.ctDirection]
   settings.forward=forward
   settings.length=length
   controls()
   scene.refresh(settings)
   change(plans[mode].progress||50)
  }
  controls()
  render()
  brushButtons()
 }
 function summary(){
  const rows=$('ctCombined')
  rows.replaceChildren()
  for(const [key,plan] of Object.entries(plans)){
   const row=document.createElement('div')
   row.innerHTML='<label><input type="checkbox">'+modes[key].title+'<output>'+plan.progress+'%</output></label><button>调整</button>'
   const box=row.querySelector('input')
   box.checked=plan.included
   box.disabled=plan.progress===0
   box.onchange=()=>{
    stop()
    plan.included=box.checked
    render()
   }
   row.querySelector('button').onclick=()=>selectMode(key)
   rows.append(row)
  }
 }
 function render(){
  if(!frame){
   $('ctCombinedHint').textContent=''
   $('ctAngleText').textContent='截骨量控制后下缘的弧形修整。'
   $('ctChinGuide').textContent='截骨量控制颏部骨段高度。'
   return
  }
  scene.prepare(plans,settings?.mode)
  if(settings){
   adjust(plans[mode].progress)
  }else{
   const active=Object.values(plans).some(plan=>plan.included&&plan.progress)
   $('ctCombinedHint').textContent=active?'':'勾选场景或点击「调整」设置进度。'
   $('ctPlay').disabled=!active
   scene.update(100)
  }
 }
 function change(value){
  plans[mode].progress=value
  plans[mode].included=value>0
  adjust(value)
 }
 $('ctIncluded').onchange=()=>{
  stop()
  const plan=plans[mode]
  plan.included=$('ctIncluded').checked
  if(plan.included&&!plan.progress)plan.progress=50
  adjust(plan.progress)
 }
 function controls(){
  $('ctMotion').innerHTML=modes[mode].controls.map(([name,label,,min=-10])=>slider('ct-'+name,label,min,10,settings[name],.5)).join('')
  for(const [name] of modes[mode].controls){
   const input=$('ct-'+name)
   input.oninput=()=>{
    stop()
    settings[name]=+input.value
    directions()
    scene.refresh(settings)
    change(plans[mode].progress)
   }
  }
  directions()
 }
 function directions(){
  const index=settings.length?settings.length>0?3:2:settings.forward>0?0:1
  for(const button of $('ctDirections').children)button.setAttribute('aria-pressed',+button.dataset.ctDirection===index)
 }
 function adjust(value){
  const included=plans[mode].included&&plans[mode].progress>0
  $('ctIncluded').checked=included
  $('ctPlay').disabled=!included
  $('ctAmount').value=value
  $('ctPercent').textContent=value+'%'
  for(const [name] of modes[mode].controls){
   $('ct-'+name).nextElementSibling.textContent=fmt(settings[name]*value/100)+' mm'
  }
  if(mode==='angle'){
   const bone=$('ctBone').getAttribute('aria-pressed')==='true'
   $('ctCutTools').hidden=false
   $('ctCutPreview').disabled=!value||!cutting()
   $('ctAngleText').textContent=bone?'截骨量控制后下缘的弧形修整，宽度可独立调整。青线标出示意切缘。':'外观层显示连续轮廓。切换到骨骼层查看切面和骨块。'
   $('ctPlay').textContent=cutting()?'播放截骨演示':'播放当前场景变化'
  }
  if(mode==='chin'){
   const bone=$('ctBone').getAttribute('aria-pressed')==='true'
   $('ct-cut').disabled=!bone
   const {height,trim}=chinAmounts(frame,settings,value/100)
   const limited=height<settings.cut*value/100||trim< -settings.length*value/100
   if(bone){
    $('ct-cut').nextElementSibling.textContent=fmt(height)+' mm'
    if(settings.length<0)$('ct-length').nextElementSibling.textContent=fmt(-trim)+' mm'
   }
   $('ctChinGuide').textContent=!bone?'切换到骨骼层调整截骨量。外观层显示连续轮廓。':
    !height?'截骨量为零时不分离骨段。':limited?'已按当前骨段范围限制截骨量或缩短幅度。':
    '截骨量控制颏部骨段高度。青线标出示意切缘。'
   $('ctPlay').disabled=!included||bone&&!height
   $('ctPlay').textContent=cutting()?'播放截骨演示':'播放当前场景变化'
  }
  if(cutting()&&value>0){
   $('ctPlay').disabled=false
   if(!included)$(mode==='angle'?'ctAngleText':'ctChinGuide').textContent='当前为参考值。拖动截骨量或播放演示即可加入当前场景。'
  }
  scene.update(included?value:0)
  $('ctBrush').disabled=!included||!value||mode==='chin'&&$('ctBone').getAttribute('aria-pressed')==='true'&&!settings.cut
  if($('ctBrush').disabled&&brush)setBrush(false)
 }
 $('ctAmount').oninput=()=>{
  stop()
  change(+$('ctAmount').value)
 }
 $('ctReference').onclick=()=>{stop();change(50)}
 $('ctCutPreview').onclick=()=>{
  const show=$('ctCutPreview').getAttribute('aria-pressed')!=='true'
  stop()
  if(!show)return
  if(!plans.angle.included)change(plans.angle.progress)
  setBrush(false)
  $('ctCutPreview').setAttribute('aria-pressed','true')
  $('ctCutPreview').textContent='隐藏分离骨块'
  scene.update(plans.angle.progress,.7)
  if(innerWidth<=900)$('ctStage').scrollIntoView({block:'start'})
 }
 $('ctRestore').onclick=()=>{
  plans[mode]=newPlan(mode)
  scene.clearBrush(mode,true)
  selectMode(mode)
 }
 $('ctPlay').onclick=()=>{
  if(playing){stop();return}
  stop()
  setBrush(false)
  const end=settings?plans[mode].progress:100
  const demo=cutting()
  if(demo){
   if(!plans[mode].included)change(end)
   scene.view(mode==='chin'?'oblique':'left',true)
   if(innerWidth<=900)$('ctStage').scrollIntoView({block:'start'})
  }
  const start=performance.now()
  $('ctPlay').textContent='暂停播放'
  function tick(now){
   const t=Math.min(1,(now-start)/3000)
   if(demo)scene.animate(t)
   else if(settings)adjust(Math.round(t*end))
   else scene.update(100*t)
   if(t===1)stop()
   else playing=requestAnimationFrame(tick)
  }
  tick(start)
 }
 function setBrush(on){
  brush=on
  scene.setBrush(on,+$('ctRadius').value)
  $('ctBrush').setAttribute('aria-pressed',on)
  $('ctBrush').textContent=on?'结束擦除':'局部擦除'
  $('ctBrushOptions').hidden=!on
  $('ctHint').textContent=on?'按住拖动，局部减弱当前场景的变化。':'在术后模型上涂抹，只影响当前场景。'
 }
 function brushButtons(){
  $('ctUndo').disabled=$('ctClearBrush').disabled=!scene.history()
 }
 $('ctBrush').onclick=()=>{
  stop()
  setBrush(!brush)
  if(brush&&innerWidth<=900)$('ctStage').scrollIntoView({block:'start'})
 }
 $('ctUndo').onclick=()=>{scene.undo();brushButtons()}
 $('ctClearBrush').onclick=()=>{scene.clearBrush(mode);brushButtons()}
 $('ctRadius').oninput=()=>{
  $('ctSize').textContent=$('ctRadius').value+' mm'
  scene.setBrush(brush,+$('ctRadius').value)
 }
 dialog.addEventListener('input',event=>{
  if(event.target.id==='ctLevel')event.target.nextElementSibling.textContent=event.target.value+(volume.hu?' HU':'')
 })
}
