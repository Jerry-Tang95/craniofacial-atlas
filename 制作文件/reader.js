const $=id=>document.getElementById(id)
const root=$('lesson'),query=$('lessonSearch'),type=$('lessonType')
let previous,blocked=false
function filter(){
 const tokens=query.value.trim().toLowerCase().split(/\s+/)
 let count=0
 for(const group of root.querySelectorAll('[data-chapter]')){
  let visible=0
  for(const row of group.querySelectorAll('section')){
   const text=row.textContent.toLowerCase()
   row.hidden=!!type.value&&type.value!==group.dataset.chapter||!tokens.every(t=>text.includes(t))
   if(!row.hidden)visible++
  }
  group.hidden=!visible
  count+=visible
 }
 $('lessonCount').textContent=count+' 条'
 $('lessonEmpty').hidden=!!count
 $('lessonPrint').disabled=!count
 root.scrollTop=0
}
export function showLesson(reason=''){
 previous=document.activeElement
 blocked=!!reason
 $('lessonBack').textContent=blocked?'重新加载':'返回三维'
 $('lessonReason').textContent=reason
 $('lessonReason').hidden=!blocked
 document.body.classList.add('inLesson')
 query.value=type.value=''
 filter()
 root.focus()
}
$('lessonBack').onclick=()=>{
 if(blocked){location.reload();return}
 document.body.classList.remove('inLesson')
 if(previous?.isConnected)previous.focus({preventScroll:true})
}
$('lessonPrint').onclick=()=>window.print()
query.oninput=type.onchange=filter
root.addEventListener('keydown',e=>{
 e.stopPropagation()
 if(e.isComposing)return
 if(e.key==='Escape'&&!blocked&&!(e.target===query&&query.value))$('lessonBack').click()
 if(e.key==='/'&&e.target!==query){e.preventDefault();query.focus()}
})
