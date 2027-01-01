import {showLesson} from './reader.js'
import {details,procedures} from './content.js'
import {teachingImage} from './capture.js'
const $=id=>document.getElementById(id)
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\s·()_-]+/g,'')
const aliases={teeth:'牙齿 门牙',chin:'下巴',joint:'关节',angle:'下颔角',face:'颧弓 鼻梁',nerve:'神经透视'}
let timer
export function notify(text){
 const toast=$('toast')
 clearTimeout(timer)
 toast.textContent=text
 timer=setTimeout(()=>toast.textContent='',2700)
}

function createFinder({parts,locate,setMode,openPhotos,scenarios,openScenario}){
 const dialog=$('finder'),input=$('query'),list=$('hits')
 // Some mobile keyboards shrink only the visual viewport. Keep both the
 // search field and the results in its visible portion without disabling zoom.
 const viewport=window.visualViewport
 function fitFinder(){
  const keyboard=viewport.scale===1&&viewport.height<innerHeight-50
  dialog.style.setProperty('--visible-height',keyboard?viewport.height+'px':'100dvh')
  dialog.style.top=keyboard?viewport.offsetTop+'px':''
  dialog.style.bottom=keyboard?(innerHeight-viewport.offsetTop-viewport.height)+'px':''
 }
 if(viewport)dialog.addEventListener('close',()=>{
  viewport.removeEventListener('resize',fitFinder)
  viewport.removeEventListener('scroll',fitFinder)
 })
 function close(){
  dialog.close()
  // WebKit can keep keyboard focus on the closed search input for a frame.
  if(dialog.contains(document.activeElement)){
   const target=$('find').getClientRects().length?$('find'):$('toggleTools')
   target.focus({preventScroll:true})
  }
 }
 const catalog=[]
 function add(title,category,keywords,run){
  const text=[title,category,keywords].join(' ')
  const words=text.toLowerCase().match(/[a-z0-9]+/g)||[]
  catalog.push({title,category,query:normalize(text),words,run})
 }
 for(const [key,[name,en]] of Object.entries(details)){
  add(name,'解剖 · '+en,aliases[key],()=>locate(key))
 }
 const operations=['下颌角手术','正颌手术 上颌手术','正颌手术 下颌手术 BSSO','正颌手术 双颌前移',
  '颧骨颧弓手术 颧骨手术','下巴手术 颏成形 植骨','正颌手术 双颌手术','正颌手术 根尖下截骨',
  '下颌角手术 长弧线截骨','颧骨颧弓手术 颧骨L形截骨 颧弓内推']
 for(const [i,p] of procedures.entries()){
  add(p.title,'手术演示',p.en+' '+operations[i],()=>setMode([1,2,2,2,3,5,2,2,1,3][i],i))
 }
 add('外观模拟','参考模型','术前 术后 自定义',()=>setMode(4))
 for(const [i,[name]] of scenarios.entries()){
  add(name,'外观模拟',i===7?'下巴':'',()=>openScenario(i))
 }
 add('三视图模拟','本地照片','图片 照片 导入 校准',openPhotos)
 add('导入 CT','本地影像','DICOM 重建 CT导入 CT重建 CT模拟',()=>$('ctOpen').click())
 add('文字讲义','解剖与手术','离线 阅读 打印 资料 全文',()=>showLesson())
 add('使用说明','帮助','键盘 快捷键',()=>$('help').click())
 add('模型与医学资料','帮助','来源 署名 参考',()=>$('sources').click())
 for(const {title,key,id} of parts){
  if(title!==details[key][0])add(title,'单独查看 · '+details[key][0],key==='teeth'?'牙齿':'',()=>locate(key,id))
 }
 let buttons=[],active=0
 function highlight(i,scroll=true){
  if(!buttons.length)return
  buttons[active]?.classList.remove('current')
  buttons[active]?.setAttribute('aria-selected','false')
  active=(i+buttons.length)%buttons.length
  buttons[active].classList.add('current')
  buttons[active].setAttribute('aria-selected','true')
  input.setAttribute('aria-activedescendant',buttons[active].id)
  if(scroll)buttons[active].scrollIntoView({block:'nearest'})
 }
 function render(){
  const terms=input.value.trim().split(/\s+/).map(normalize)
  // Short English tokens must start a word. In particular, "CT" should
  // open the scan importer instead of matching two surgery names in "reduction".
  const results=catalog.filter(item=>terms.every(term=>/^[a-z]{1,2}$/.test(term)
   ?item.words.some(word=>word.startsWith(term)):item.query.includes(term)))
  const exact=normalize(input.value)
  if(exact)results.sort((a,b)=>Number(normalize(b.title)===exact)-Number(normalize(a.title)===exact))
  list.replaceChildren()
  input.removeAttribute('aria-activedescendant')
  buttons=results.map(({title,category,run},i)=>{
   const button=document.createElement('button')
   button.id='hit-'+i
   button.tabIndex=-1
   button.setAttribute('role','option')
   button.setAttribute('aria-selected','false')
   button.textContent=title
   const sub=document.createElement('small')
   sub.textContent=category
   button.append(sub)
   button.onfocus=()=>highlight(i,false)
   button.onclick=()=>{close();run()}
   list.append(button)
   return button
  })
  if(!buttons.length)list.textContent='没有找到匹配项。试试“下巴”“颧骨”或“CT”。'
  $('hitCount').textContent=results.length+' 项'
  list.scrollTop=0
  highlight(0,false)
 }
 input.oninput=render
 dialog.onkeydown=e=>{
  if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key==='Escape'){
   e.preventDefault()
   close()
  }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault()
   input.focus()
   highlight(active+(e.key==='ArrowDown'?1:-1))
  }else if(e.key==='Enter'&&e.target===input){
   e.preventDefault()
   buttons[active]?.click()
  }
 }
 $('find').onclick=()=>{
  input.value=''
  render()
  if(viewport){
   fitFinder()
   viewport.addEventListener('resize',fitFinder)
   viewport.addEventListener('scroll',fitFinder)
  }
  dialog.showModal()
  input.focus()
 }
}

function createLibrary({canvas,capture,restore,title}){
 const dialog=$('library'),saved=[],list=$('savedViews')
 function refresh(){
  list.replaceChildren()
  $('savedCount').textContent=saved.length
  $('savedCount').hidden=!saved.length
  $('saveView').disabled=saved.length>=6
  $('saveView').textContent=saved.length>=6?'已收藏 6 个视图，请先移除一个':'收藏当前视图'
  if(!saved.length)list.textContent='收藏后可恢复观察角度、分层、手术步骤或参考头部调整。'
  for(const [i,entry] of saved.entries()){
   const row=document.createElement('div')
   const open=document.createElement('button')
   open.append(entry.thumb,entry.title)
   open.onclick=()=>{
    dialog.close()
    restore(entry.state)
    notify('已恢复 · '+entry.title)
   }
   const remove=document.createElement('button')
   remove.textContent='移除'
   remove.setAttribute('aria-label','移除 '+entry.title)
   remove.onclick=()=>{saved.splice(i,1);refresh();$('saveView').focus()}
   row.append(open,remove)
   list.append(row)
  }
 }
 $('saveView').onclick=()=>{
  if(saved.length>=6)return
  const thumb=document.createElement('canvas')
  thumb.width=128
  thumb.height=96
  const scale=Math.min(128/canvas.width,96/canvas.height)
  const w=canvas.width*scale,h=canvas.height*scale
  thumb.getContext('2d').drawImage(canvas,(128-w)/2,(96-h)/2,w,h)
  saved.unshift({title:title(),thumb,state:capture()})
  refresh()
  dialog.close()
  notify('已收藏当前视图 · '+saved.length+' / 6')
 }
 $('bookmarks').onclick=()=>{refresh();dialog.showModal()}
 $('snapshot').onclick=()=>teachingImage(canvas,title(),notify)
}

function setupToolbars({closePanels,dimensions}){
 const toggle=$('toggleTools')
 const preference='craniofacial-atlas:hide-toolbars'
 // Storage may be blocked for a local file or a private browser window.
 let hidden=false
 try{hidden=localStorage.getItem(preference)==='1'}catch{}
 function update(){
  document.body.classList.toggle('toolsHidden',hidden)
  const action=hidden?'显示工具栏':'隐藏工具栏'
  toggle.querySelector('span').textContent=action
  toggle.title=action+'（H）'
  toggle.setAttribute('aria-label',action)
  toggle.setAttribute('aria-expanded',String(!hidden))
 }
 update()
 toggle.onclick=()=>{
  hidden=!hidden
  if(hidden&&document.activeElement?.closest('#tools,#dock'))toggle.focus({preventScroll:true})
  if(!hidden)closePanels()
  update()
  dimensions()
  try{
   if(hidden)localStorage.setItem(preference,'1')
   else localStorage.removeItem(preference)
  }catch{}
 }
}

export function createTools(options){
 setupToolbars(options)
 createFinder(options)
 createLibrary(options)
 for(const el of document.querySelectorAll('[data-dismiss]'))el.onclick=()=>el.closest('dialog').close()
 for(const el of document.querySelectorAll('dialog.sheet,#reading')){
  el.addEventListener('click',e=>{
   if(e.target!==el)return
   const r=el.getBoundingClientRect()
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)el.close()
  })
 }
 const focus=$('focusView')
 focus.onclick=()=>{
  options.closePanels()
  const active=document.body.classList.toggle('focused')
  focus.setAttribute('aria-pressed',active)
  focus.querySelector('span').textContent=active?'退出专注':'专注'
  options.dimensions()
 }
 $('zoomIn').onclick=()=>options.zoom(1.2)
 $('zoomOut').onclick=()=>options.zoom(1/1.2)
 document.addEventListener('keydown',e=>{
  if(document.body.classList.contains('inLesson')||e.defaultPrevented||e.isComposing||e.altKey||document.querySelector('dialog[open]'))return
  if(e.ctrlKey||e.metaKey){
   if(e.key.toLowerCase()==='z'&&!e.shiftKey&&$('brush')&&!$('brush').disabled&&!$('undo').disabled){
    e.preventDefault()
    $('undo').click()
   }
   return
  }
  if(e.key==='Escape'&&$('brush')?.classList.contains('on')){
   e.preventDefault()
   $('brush').click()
   return
  }
  // WebKit may deliver the next key to the search field of a dialog it
  // has already closed. Keep native editing shortcuts in visible controls.
  if(e.target.matches('input,textarea,select,[contenteditable]')&&!e.target.closest('dialog:not([open])')&&e.target.getClientRects().length)return
  const key=e.key.toLowerCase()
  const shortcut={'/':'find','f':'focusView','h':'toggleTools','r':'reset','?':'help','+':'zoomIn','=':'zoomIn','-':'zoomOut','[':'prev',']':'next'}[key]
  if(key==='escape'){
   if(document.querySelector('.panel.open'))options.closePanels()
   else if(document.body.classList.contains('focused'))focus.click()
   else return
  }else if(/^[1-4]$/.test(key)){
   document.querySelector('[data-view="'+(Number(key)-1)+'"]').click()
  }else if(shortcut&&$(shortcut)&&(!['prev','next'].includes(shortcut)||!document.body.classList.contains('sim'))){
   if(!e.repeat||shortcut.startsWith('zoom'))$(shortcut).click()
  }else if(e.target===options.canvas&&key.startsWith('arrow')){
   options.rotate(key)
  }else return
  e.preventDefault()
 })
}
