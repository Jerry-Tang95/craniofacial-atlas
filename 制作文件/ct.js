
import {localFiles} from './ct-io.js'
import {delivery} from './assets.mjs'
import {createScene} from './ct-scene.js'
import {chinAmounts} from './ct-cut.js'

const $=id=>document.getElementById(id)
const fmt=v=>Number(v.toFixed(2))
const modes={
 cheek:{title:'颧骨颧弓',methods:[['contour','宽度调整'],['malar','L 型截骨']],controls:[['lateral','颧部宽度',-4]]},
 angle:{title:'下颌角',methods:[['contour','后下缘截骨'],['curve','长曲线截骨']],controls:[['arc','截骨量',8,0],['lateral','下颌宽度',-5]]},
 jaw:{title:'正颌',controls:[['upper','上颌前后',3],['lower','下颌前后',-3]]},
 chin:{title:'颏成形',controls:[['cut','截骨量',8,0],['forward','下巴前后',4],['length','下巴长度',0]]}
}
function newPlan(mode){
 const settings={mode}
 if(modes[mode].methods)settings.method='contour'
 if(mode==='cheek')settings.inset=4
 for(const [name,,value] of modes[mode].controls)settings[name]=value
 return {settings,progress:50,included:false}
}
const slider=(id,label,min,max,value,step=1,unit=' mm')=>
 '<label class="ctSlider">'+label+'<input type="range" id="'+id+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"><output>'+value+unit+'</output></label>'
export function createCT(rendering){
 const dialog=$('ct')
 let worker,scene,volume,quality,qualityStep,request=0,frame,skin,plans,settings,mode,playing,brush=false
 let available
 let initialFailure='',workerUrl,source
 function releaseUrl(){
  if(workerUrl)URL.revokeObjectURL(workerUrl)
  workerUrl=null
 }
 function releaseSource(){
  source?.close()
  source=null
 }
 const choices=dialog.querySelectorAll('[data-ct-mode]')
 const status=(text,error=false)=>{
  $('ctStatus').textContent=text
  $('ctStatus').classList.toggle('ctError',error)
 }
 function lock(on){
  dialog.setAttribute('aria-busy',on)
  $('ctReplace').disabled=on
  $('ctReset').textContent=on?'取消并清空':'清空病例'
  for(const id of ['ctImport','ctWork'])$(id).inert=on
 }

 const cutting=()=>$('ctBone').getAttribute('aria-pressed')==='true'&&
  (mode==='angle'&&settings?.arc>0||mode==='chin'&&settings?.cut>0||settings?.method==='malar'&&settings.inset>0)
 function stop(){
  const wasPlaying=playing!=null
  cancelAnimationFrame(playing)
  playing=null
  if($('ctCutPreview').getAttribute('aria-pressed')==='true'){
   $('ctCutPreview').setAttribute('aria-pressed','false')
   $('ctCutPreview').textContent='显示分离骨块'
   scene.update(plans[mode].progress)
  }
  if(wasPlaying&&scene&&frame){
   if(settings)adjust(plans[mode].progress)
   else scene.update(100)
  }
  $('ctPlay').textContent=mode==='summary'?'播放综合变化':cutting()?'播放截骨演示':'播放当前场景变化'
 }
 function expand(on){
  $('ctWork').classList.toggle('expanded',on)
  $('ctExpand').textContent=on?'返回调整':'放大对比'
  $('ctExpand').setAttribute('aria-pressed',on)
 }
 $('ctExpand').onclick=()=>expand(!$('ctWork').classList.contains('expanded'))
 function dismissAction(event){
  if(!$('ctImport').hidden&&scene&&!drop.inert&&$('ctOptions').firstElementChild){
   $('ctOptions').firstElementChild.click()
  }else if($('ctWork').classList.contains('expanded')&&!$('ctWork').hidden){
   expand(false)
  }else if(brush&&!$('ctWork').hidden){
   setBrush(false)
  }else if((playing!=null||$('ctCutPreview').getAttribute('aria-pressed')==='true')&&!$('ctWork').hidden){
   stop()
  }else return
  event.preventDefault()
 }
 // Native dialog cancellation also covers the platform's back gesture.
 dialog.addEventListener('cancel',dismissAction)
 function reset(){
  expand(false)
  stop()
  request++
  worker?.terminate()
  releaseUrl()
  releaseSource()
  worker=null
  scene?.dispose()
  scene=volume=frame=skin=plans=settings=mode=null
  initialFailure=''
  $('ctCanvas').hidden=$('ctCompare').hidden=$('ctViews').hidden=$('ctExpand').hidden=false
  $('ctBuildError').hidden=true
  brush=false
  $('ctOptions').replaceChildren()
  $('ctAvailability').textContent=''
  $('ctTitle').textContent=''
  $('ctCombinedHint').textContent=''
  $('ctHigh').hidden=true
  $('ctAngleText').textContent=''
  $('ctChinGuide').textContent=''
  for(const item of choices)item.removeAttribute('aria-pressed')
  $('ctMeta').textContent=''
  $('ctThreshold').replaceChildren()
  available=null
  $('ctMethods').replaceChildren()
  $('ctDirections').replaceChildren()
  $('ctMotion').replaceChildren()
  $('ctCombined').replaceChildren()
  $('ctBrushOptions').hidden=true
  $('ctBrush').textContent='局部擦除'
  $('ctBrush').setAttribute('aria-pressed','false')
  $('ctHint').textContent='在术后模型上涂抹，局部减弱形变。'
  $('ctIncluded').checked=false
  $('ctAmount').value=50
  $('ctPercent').textContent='50%'
  for(const button of dialog.querySelectorAll('[data-progress]'))button.removeAttribute('aria-pressed')
  $('ctSkin').disabled=$('ctBone').disabled=true
  $('ctSkin').removeAttribute('aria-pressed')
  $('ctBone').removeAttribute('aria-pressed')
  $('ctImport').hidden=false
  $('ctReplace').hidden=true
  $('ctReset').hidden=false
  $('ctWork').hidden=true
  $('ctPlan').hidden=true
  $('ctUnavailable').hidden=true
  $('ctScan').open=false
  $('ctPanels').scrollTop=$('ctCases').scrollTop=$('ctControls').scrollTop=0
  $('ctDir').value=$('ctInput').value=''
  $('ctQuality').value='.8'
  $('ctFilter').checked=true
  $('ctRadius').value=18
  $('ctSize').textContent='18 mm'
  lock(false)
  status('请选择一个完整的影像序列')
 }
 function openImporter(){reset();dialog.showModal()}
 $('ctOpen').onclick=()=>delivery?delivery.ct(openImporter):openImporter()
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
   if(initialFailure)status(initialFailure,true)
   else describe()
  }
  $('ctOptions').append(back)
  status('请选择新的完整 DICOM 序列')
 }
 $('ctExit').onclick=()=>dialog.close()
 dialog.onclose=reset
 $('ctFolder').hidden=!('webkitdirectory' in $('ctDir'))
 $('ctFolder').onclick=()=>$('ctDir').click()
 $('ctFiles').onclick=()=>$('ctInput').click()
 function send(type,data,done){
  const id=++request
  lock(true)
  worker.onmessage=({data:message})=>{
   if(id!==request)return
   // WebKit may still be resolving a Blob URL after new Worker() returns.
   if(workerUrl)releaseUrl()
   if(message.type==='progress'){status(message.text);return}
   if(message.id!==id)return
   lock(false)
   if(message.error){
    if(type==='build'&&mode){
     // Keep the last successfully loaded scene usable, including scans
     // with insufficient anatomy for simulation.
     $('ctPlan').hidden=false
     $('ctTitle').textContent=mode==='summary'?'综合模拟':modes[mode].title+'模拟'
     $('ctSkin').disabled=!skin
     $('ctBone').disabled=false
     for(const item of choices)item.disabled=false
     $('ctAvailability').textContent='重建失败，继续显示上一次结果。'
     $('ctScan').open=true
    }else if(type==='build'){
     initialFailure=message.error
     $('ctScan').open=true
     $('ctTitle').textContent='暂未生成模型'
     $('ctAvailability').textContent='请检查下方的重建设置，或更换影像。'
     $('ctCanvas').hidden=$('ctCompare').hidden=$('ctViews').hidden=$('ctExpand').hidden=true
     $('ctBuildError').hidden=false
     $('ctBuildError').firstElementChild.textContent=message.error
    }
    status(message.error,true)
    return
   }
   try{done(message)}catch{
    reset()
    status('无法显示影像，请检查 WebGL 2 支持或可用内存。',true)
   }
  }
  try{worker.postMessage({id,type,...data},data.port?[data.port]:[])}
  catch{reset();status('无法读取文件，请重新选择本地影像。',true)}
 }
 function index(fileList){
  const files=Array.from(fileList)
  if(!files.length)return
  const selectedMode=mode
  reset()
  workerUrl=URL.createObjectURL(new Blob([$('ctWorker').textContent],{type:'text/javascript'}))
  try{worker=new Worker(workerUrl)}
  catch{
   releaseUrl()
   status('浏览器不允许后台处理。请在支持 Worker 的浏览器中打开原始 HTML 文件。',true)
   return
  }
  const owner=worker
  worker.onerror=()=>{
   if(owner!==worker)return
   reset()
   status('影像处理已中止，请检查浏览器支持和可用内存',true)
  }
  source=localFiles(files)
  send('index',{sizes:source.sizes,port:source.port},({options,skipped})=>{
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
   const valid=options.filter(option=>option.info&&!option.error)
   if(!valid.length){
    releaseSource()
    const reason=options.length===1?options[0].error:options.length?'请查看各序列的错误提示。':'请检查 DICOM 文件。'
    status('未识别到可用序列。'+reason,true)
    return
   }
   status('可用序列 '+valid.length+' / '+options.length+'，跳过 '+skipped+' 个文件。请选择骨骼影像。')
   if(options.length===1)$('ctOptions').firstChild.click()
  })
 }
 $('ctDir').onchange=$('ctInput').onchange=e=>index(e.target.files)
 const drop=$('ctImport')
 dialog.addEventListener('dragover',e=>{
  e.preventDefault()
  const allowed=drop.contains(e.target)&&!drop.inert&&!drop.hidden
  e.dataTransfer.dropEffect=allowed?'copy':'none'
  drop.classList.toggle('dragging',allowed)
 })
 drop.addEventListener('dragleave',e=>{
  if(!drop.contains(e.relatedTarget))drop.classList.remove('dragging')
 })
 dialog.addEventListener('drop',e=>{
  e.preventDefault()
  drop.classList.remove('dragging')
  if(!drop.contains(e.target)||drop.inert||drop.hidden)return
  if([...e.dataTransfer.items].some(item=>item.webkitGetAsEntry?.()?.isDirectory)){
   status('拖入文件夹时请改用「选择文件夹」，或拖入整组文件。',true)
   return
  }
  index(e.dataTransfer.files)
 })

 function open(result,selectedMode){
  releaseSource()
  volume=result.volume
  $('ctOptions').replaceChildren()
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
  scene=createScene(rendering,brushButtons,restored=>{
   if(restored){
    if(mode)describe()
   }else{
    stop()
    status('三维显示中断，正在等待浏览器恢复。',true)
   }
  })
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
  status('正在重建影像…')
  $('ctBuildError').hidden=true
  $('ctAvailability').textContent=''
  send('build',{refresh,quality:target,threshold:+$('ctLevel').value,filter:$('ctFilter').checked},data=>{
   quality=target
   initialFailure=''
   $('ctCanvas').hidden=$('ctCompare').hidden=$('ctViews').hidden=$('ctExpand').hidden=false
   qualityStep=fmt(data.step)
   frame=data.frame
   skin=!!data.skin
   available=scene.load(data)
   for(const plan of Object.values(plans)){
    const method=plan.settings.method
    if(frame&&method&&method!=='contour'&&!available[method]){
     plan.included=false
     plan.settings.method='contour'
    }
   }
   $('ctSkin').disabled=!skin
   $('ctBone').disabled=false
   for(const item of choices)item.disabled=false
   $('ctPlan').hidden=false
   $('ctPlan').disabled=!frame
   $('ctUnavailable').hidden=!!frame
   $('ctCompare').lastElementChild.textContent=frame?'术后 · 模拟示意':'原始骨骼 · 同步视图'
   mode=null
   selectLayer('bone')
   selectMode(selectedMode||'chin')
   describe()
  })
 }
 $('ctRebuild').onclick=()=>rebuild()
 // Explicitly distinguish the selected settings from the current mesh.
 for(const id of ['ctQuality','ctFilter']){
  $(id)?.addEventListener('change',()=>status('设置已更改，点击「重新生成」后生效。'))
 }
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
 // On phones the cases and settings share one scroll area. Only explicit
 // selections should jump to the settings, never loading or replacing a scan.
 function openControls(key){
  selectMode(key)
  if(!$('ctBack').offsetWidth)return
  const panels=$('ctPanels')
  panels.scrollTop+=$('ctControls').getBoundingClientRect().top-panels.getBoundingClientRect().top
  $('ctTitle').focus({preventScroll:true})
 }
 $('ctBack').onclick=()=>{
  $('ctPanels').scrollTop=0
  $('ctScenarios').querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
 }
 for(const el of choices)el.onclick=()=>openControls(el.dataset.ctMode)
 for(const el of dialog.querySelectorAll('[data-ct-view]'))el.onclick=()=>{
  const focus=el.closest('#ctAngleGuide')?mode:false
  scene.view(el.dataset.ctView,focus)
 }
 $('ctOverview').onclick=()=>scene.view('oblique')
 $('ctZoomIn').onclick=()=>scene.zoom(1.2)
 $('ctZoomOut').onclick=()=>scene.zoom(1/1.2)
 // Disabling the last undo button can move focus to the document body.
 // Handle Escape synchronously, before the browser closes the whole case.
 document.addEventListener('keydown',e=>{
  if(!dialog.open||e.defaultPrevented||e.isComposing||e.altKey)return
  if(e.key==='Escape'){
   if(e.repeat)e.preventDefault()
   else dismissAction(e)
   return
  }
  if(!scene||!mode||$('ctWork').hidden||$('ctWork').inert)return
  const key=e.key.toLowerCase()
  if(e.ctrlKey||e.metaKey){
   if(key!=='z'||e.shiftKey||!settings||$('ctUndo').disabled)return
   $('ctUndo').click()
  }else if(e.target.matches('input,select,textarea'))return
  else if(e.target===$('ctCanvas')&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))scene.rotate(e.key)
  else if(key==='+'||key==='=')$('ctZoomIn').click()
  else if(key==='-')$('ctZoomOut').click()
  else if(key==='r')$('ctOverview').click()
  else if(/^[1-4]$/.test(key))scene.view(['front','left','right','oblique'][+key-1])
  else return
  e.preventDefault()
 })
 function selectMode(key){
  stop()
  setBrush(false)
  mode=key
  settings=plans[mode]?.settings
  $('ctPlay').textContent=settings?'播放当前场景变化':'播放综合变化'
  for(const el of choices)el.setAttribute('aria-pressed',el.dataset.ctMode===key)
  $('ctSingle').hidden=!settings
  $('ctSummary').hidden=!!settings
  $('ctRestore').hidden=!settings
  $('ctControls').scrollTop=0
  $('ctTitle').textContent=settings?modes[mode].title+'模拟':'综合模拟'
  if(!settings){
   summary()
   render()
   return
  }
  methods()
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
 function methods(){
  const list=modes[mode].methods
  const group=$('ctMethods'),hint=$('ctMethodHint')
  group.replaceChildren()
  group.hidden=!list
  hint.hidden=true
  $('ctAngleGuide').hidden=mode!=='angle'&&settings.method!=='malar'
  const side=$('ctAngleGuide').querySelector('[data-ct-view]:first-child')
  side.dataset.ctView=mode==='cheek'?'oblique':'left'
  side.textContent=mode==='cheek'?'斜侧看截骨':'侧面看弧度'
  if(!list)return
  for(const [key,label] of list){
   const button=document.createElement('button')
   button.textContent=label
   button.dataset.ctMethod=key
   button.setAttribute('aria-pressed',settings.method===key)
   button.disabled=key!=='contour'&&!available?.[key]
   if(frame&&button.disabled){
    hint.hidden=false
    hint.textContent=key==='malar'?'未识别到两侧连续的颧骨体和颧弓，暂无法演示 L 型截骨。':'下颌下缘覆盖不足，暂无法演示长曲线截骨。'
   }
   button.onclick=()=>{
    if(settings.method===key)return
    stop()
    setBrush(false)
    settings.method=key
    $('ctPlay').textContent=cutting()?'播放截骨演示':'播放当前场景变化'
    const plan=plans[mode]
    plan.included=plan.progress>0
    methods()
    controls()
    render()
    brushButtons()
   }
   group.append(button)
  }
 }
 function summary(){
  const rows=$('ctCombined')
  rows.replaceChildren()
  for(const [key,plan] of Object.entries(plans)){
   const row=document.createElement('div')
   const method=modes[key].methods?.find(([id])=>id===plan.settings.method)
   const name=method&&plan.settings.method!=='contour'?method[1]:modes[key].title
   row.innerHTML='<label><input type="checkbox">'+name+'<output>'+plan.progress+'%</output></label><button>调整</button>'
   const box=row.querySelector('input')
   box.checked=plan.included
   box.disabled=plan.progress===0
   box.onchange=()=>{
    stop()
    plan.included=box.checked
    render()
   }
   row.querySelector('button').onclick=()=>openControls(key)
   rows.append(row)
  }
 }
 function rangeHint(){
  $('ctHigh').hidden=!frame||!Object.values(plans).some(plan=>plan.included&&plan.progress>100)
 }
 function render(){
  rangeHint()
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
  const checked=$('ctIncluded').checked
  stop()
  const plan=plans[mode]
  plan.included=checked
  if(plan.included&&!plan.progress)plan.progress=50
  adjust(plan.progress)
 }
 function sliders(){
  return settings.method==='malar'?[['inset','颧骨内推',4,0,5]]:modes[mode].controls
 }
 function controls(){
  $('ctMotion').innerHTML=sliders().map(([name,label,,min=-10,max=10])=>slider('ct-'+name,label,min,max,settings[name],.5)).join('')
  for(const [name] of sliders()){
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
  const index=settings.length&&settings.forward?-1:settings.length?settings.length>0?3:2:settings.forward?settings.forward>0?0:1:-1
  for(const button of $('ctDirections').children)button.setAttribute('aria-pressed',+button.dataset.ctDirection===index)
 }
 function adjust(value){
  rangeHint()
  const included=plans[mode].included&&plans[mode].progress>0
  $('ctIncluded').checked=included
  $('ctPlay').disabled=!included
  $('ctAmount').value=value
  $('ctPercent').textContent=value+'%'
  for(const button of dialog.querySelectorAll('[data-progress]')){
   button.setAttribute('aria-pressed',+button.dataset.progress===value)
  }
  for(const [name] of sliders()){
   $('ct-'+name).nextElementSibling.textContent=fmt(settings[name]*value/100)+' mm'
  }
  if(mode==='angle'||settings.method==='malar'){
   const bone=$('ctBone').getAttribute('aria-pressed')==='true'
   $('ctCutTools').hidden=false
   $('ctCutPreview').disabled=!value||!cutting()
   const text=settings.method==='malar'?'青线标出颧骨体的 L 形切缘和颧弓后部切缘。播放时橙色骨段先分离，再向内移动。':
    settings.method==='curve'?'青线从下颌角沿下颌体下缘向前延伸。截骨量和下颌宽度可独立调整。':
    '截骨量控制后下缘的弧形修整，宽度可独立调整。青线标出示意切缘。'
   $('ctAngleText').textContent=bone?text:'外观层显示连续轮廓。切换到骨骼层查看切面和骨块。'
   if(settings.method==='malar'&&!settings.inset)$('ctPlay').disabled=true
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
   if(!included)$(mode==='chin'?'ctChinGuide':'ctAngleText').textContent='当前为参考值。拖动滑块或播放演示即可加入当前场景。'
  }
  scene.update(included?value:0)
  $('ctBrush').disabled=!included||!value||settings.method==='malar'&&!settings.inset||mode==='chin'&&$('ctBone').getAttribute('aria-pressed')==='true'&&!settings.cut
  if($('ctBrush').disabled&&brush)setBrush(false)
 }
 $('ctAmount').oninput=()=>{
  const value=+$('ctAmount').value
  stop()
  change(value)
 }
 for(const button of dialog.querySelectorAll('[data-progress]')){
  button.onclick=()=>{stop();change(+button.dataset.progress)}
 }
 $('ctCutPreview').onclick=()=>{
  const show=$('ctCutPreview').getAttribute('aria-pressed')!=='true'
  stop()
  if(!show)return
  if(!plans[mode].included)change(plans[mode].progress)
  setBrush(false)
  $('ctCutPreview').setAttribute('aria-pressed','true')
  $('ctCutPreview').textContent='隐藏分离骨块'
  scene.update(plans[mode].progress,mode==='cheek'?.42:.7)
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
   scene.view(mode==='angle'?'left':'oblique',mode)
   if(innerWidth<=900)$('ctStage').scrollIntoView({block:'start'})
  }
  const start=performance.now()
  $('ctPlay').textContent='结束播放'
  function tick(now){
   const t=Math.max(0,Math.min(1,(now-start)/3000))
   if(demo)scene.animate(t)
   else if(settings){adjust(Math.round(t*end));$('ctPlay').disabled=false}
   else scene.update(100*t)
   if(t===1)stop()
   else{
    $('ctPlay').textContent='结束播放'
    playing=requestAnimationFrame(tick)
   }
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
  $('ctUndo').disabled=!scene.history()
  $('ctClearBrush').disabled=!scene.edited()
 }
 $('ctBrush').onclick=()=>{
  stop()
  setBrush(!brush)
 }
 $('ctUndo').onclick=()=>{scene.undo();brushButtons()}
 $('ctClearBrush').onclick=()=>{scene.clearBrush(mode);brushButtons()}
 $('ctRadius').oninput=()=>{
  $('ctSize').textContent=$('ctRadius').value+' mm'
  scene.setBrush(brush,+$('ctRadius').value)
 }
 dialog.addEventListener('input',event=>{
  if(event.target.id==='ctLevel'){
   event.target.nextElementSibling.textContent=event.target.value+(volume.hu?' HU':'')
   status('设置已更改，点击「重新生成」后生效。')
  }
 })
}
