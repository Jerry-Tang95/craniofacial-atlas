import {renderCanvas} from './surface.js'
import {showLesson} from './reader.js'

// Keep the static handout usable on devices that cannot start a 3D context.
// esbuild inlines the dynamic import into the same offline IIFE.
async function boot(){
 if(!window.HTMLDialogElement||!HTMLDialogElement.prototype.showModal||!window.ResizeObserver){
  showLesson('当前浏览器缺少三维交互所需的功能。可以阅读和打印讲义，或换用新版浏览器。')
  return
 }
 try{
  const canvas=renderCanvas(document.getElementById('view'))
  // WebGLRenderer reuses this context and its original drawing attributes.
  if(!canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true})){
   showLesson('无法启动 WebGL 2，已进入文字讲义。请开启硬件加速后重新加载，或换用支持 WebGL 2 的浏览器。')
   return
  }
  await import('./app.js')
 }catch(error){
  showLesson('三维模型载入失败。请检查离线文件是否完整，并尝试关闭其他占用显存的页面后重新加载。')
  console.error(error)
 }
}
boot()
