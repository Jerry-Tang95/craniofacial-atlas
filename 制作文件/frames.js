// Only request a frame while a view changes. Suspend the main viewport while
// an opaque dialog owns the screen, retaining any pending redraw for return.
export function createFrames(draw,shiftTime){
 let scheduled=0,pausedAt=null
 function request(){
  if(!scheduled&&pausedAt===null)scheduled=requestAnimationFrame(tick)
 }
 function tick(time){
  scheduled=0
  if(draw(time))request()
 }
 function visibility(){
  const blocked=document.hidden||document.body.classList.contains('inLesson')||!!document.querySelector('dialog[open]')
  if(blocked){
   if(pausedAt===null)pausedAt=performance.now()
   cancelAnimationFrame(scheduled)
   scheduled=0
  }else if(pausedAt!==null){
   shiftTime(performance.now()-pausedAt,pausedAt)
   pausedAt=null
   request()
  }
 }
 const observer=new MutationObserver(visibility)
 observer.observe(document.body,{attributes:true,attributeFilter:['class']})
 for(const dialog of document.querySelectorAll('dialog'))observer.observe(dialog,{attributes:true,attributeFilter:['open']})
 document.addEventListener('visibilitychange',visibility)
 visibility()
 return request
}

// Collapse high-frequency work (wheel, brush and slider events) into one
// update. Flush explicitly before a synchronous operation that needs it.
export function nextFrame(callback){
 let id=0
 function cancel(){cancelAnimationFrame(id);id=0}
 function flush(){if(id){cancel();callback()}}
 function request(){if(!id)id=requestAnimationFrame(flush)}
 return Object.assign(request,{cancel,flush})
}
