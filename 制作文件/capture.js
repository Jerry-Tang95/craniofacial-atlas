// Export only the explicitly supplied canvas. Never inspect or capture the
// document, which can also contain hidden local photos or an active CT.
export function savePNG(canvas,name,onError){
 canvas.toBlob(blob=>{
  if(!blob){onError('无法保存图片，请检查设备剩余内存。');return}
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.download=name+'.png'
  link.href=url
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
 },'image/png')
}

export function teachingImage(canvas,title,notify){
 const rect=canvas.getBoundingClientRect()
 const scale=canvas.width/rect.width
 const image=document.createElement('canvas')
 image.width=canvas.width
 image.height=canvas.height+Math.ceil(112*scale)
 const ctx=image.getContext('2d')
 const w=rect.width,h=rect.height
 ctx.scale(scale,scale)
 ctx.fillStyle='#101c28'
 ctx.fillRect(0,0,w,h+113)
 ctx.fillStyle='#72ead0'
 ctx.font='bold 16px "Microsoft YaHei", sans-serif'
 ctx.fillText('颌面图谱  /  '+title,14,29,w-28)
 ctx.save()
 ctx.translate(0,44)
 ctx.beginPath()
 ctx.rect(0,0,w,h)
 ctx.clip()
 const bg=ctx.createRadialGradient(w*.5,h*.45,0,w*.5,h*.45,Math.max(w,h)*.76)
 bg.addColorStop(0,'#344957')
 bg.addColorStop(1,'#101b28')
 ctx.fillStyle=bg
 ctx.fillRect(0,0,w,h)
 ctx.drawImage(canvas,0,0,w,h)
 ctx.font='13px "Microsoft YaHei",sans-serif'
 ctx.textAlign='center'
 ctx.textBaseline='middle'
 for(const el of document.querySelectorAll('#pins button,#compareLabels:not([hidden]) b')){
  const box=el.getBoundingClientRect()
  const x=box.left-rect.left,y=box.top-rect.top
  const pin=el.closest('.pin')
  ctx.fillStyle=pin?.classList.contains('gold')?'#ffc956':'#62e6ce'
  if(pin){
   const line=pin.firstElementChild.getBoundingClientRect()
   const a=line.left-rect.left,b=line.top-rect.top
   ctx.fillRect(a,b,line.width,1)
   let ax=a+(pin.classList.contains('flip')?line.width:0),ay=b
   if(pin.classList.contains('lifted')){
    const anchor=pin.getBoundingClientRect()
    ax=anchor.left-rect.left
    ay=anchor.top+anchor.height/2-rect.top
    ctx.strokeStyle=ctx.fillStyle
    ctx.beginPath()
    ctx.moveTo(ax,ay)
    ctx.lineTo(a,b+.5)
    ctx.stroke()
   }
   ctx.beginPath()
   ctx.arc(ax,ay,3,0,Math.PI*2)
   ctx.fill()
  }
  ctx.fillStyle='#102230'
  ctx.fillRect(x,y,box.width,box.height)
  ctx.fillStyle=getComputedStyle(el).color
  ctx.fillText(el.textContent,x+box.width/2,y+box.height/2,box.width-6)
 }
 ctx.restore()
 ctx.fillStyle='#cee0ea'
 ctx.font='13px "Microsoft YaHei", sans-serif'
 ctx.fillText('教学示意 · 个体有差异，不能预测手术结果',14,h+69,w-28)
 ctx.fillStyle='#9eb4c6'
 ctx.font='12px sans-serif'
 ctx.fillText('BodyParts3D © DBCLS · OMF Atlas · 改编 / CC BY 4.0',14,h+93,w-28)
 savePNG(image,'颌面图谱-'+title.replace(/[\\/:*?"<>|]/g,'-'),notify)
}
