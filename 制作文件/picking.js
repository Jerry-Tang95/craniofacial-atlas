import {MeshBVH,acceleratedRaycast} from 'three-mesh-bvh'

// Index only the rigid reference meshes. Indirect indices keep their original
// face order and UVs intact. CT, edited faces and nerves use live geometry.
export function indexRigid(mesh){
 if(mesh.geometry.index.count<3000)return
 mesh.geometry.boundsTree=new MeshBVH(mesh.geometry,{indirect:true})
 mesh.raycast=acceleratedRaycast
}

export const pinSpacing=35

// Compact landscape keeps the panel buttons in the lower right even when
// the other tools are hidden. Keep the projected points fixed and lift only
// the ends of their leaders, preserving the order and spacing of labels.
export function avoidMobileMenu(pins,menu){
 let limit=menu.top-22 // half a mobile label plus a gap for its focus ring
 for(const pin of pins.filter(p=>!p.left).sort((a,b)=>b.y-a.y)){
  if(pin.y<=limit)break
  pin.rise=pin.y-limit
  // Finish the diagonal before the menu, then run horizontally to the text.
  pin.run=Math.max(1,Math.min(pin.len,Math.floor(menu.left-pin.x-10),Math.ceil(pin.rise*2)))
  limit-=pinSpacing
 }
}

// Reproject existing DOM nodes while orbiting so that focus and pointer
// targets survive camera movement. Hidden and occluded pins are detached.
export function labelPool(box){
 const nodes=new Map()
 let used
 return {
  begin(){used=new Set()},
  place({key,title,x,y,left,len,classes,rise=0,run=0},interactive){
   const id=key+'-'+title
   let el=nodes.get(id)
   if(!el){
    el=document.createElement('div')
    const line=document.createElement('span'),text=document.createElement('button')
    text.textContent=title
    el.append(line,text)
    nodes.set(id,el)
   }
   used.add(id)
   const button=el.lastElementChild
   if(interactive&&button.dataset.pick!==key){
    button.dataset.pick=key
    button.removeAttribute('tabindex')
   }else if(!interactive&&button.tabIndex!==-1){
    delete button.dataset.pick
    button.tabIndex=-1
   }
   // Keep each label in the flat overlay. Forcing a 3D transform per
   // moving label slowed the transparent view on the integrated GPU.
   const name='pin '+classes+(rise?' lifted':'')
   if(el.className!==name){
    el.className=name
    el.style.transform=left?'translate(-100%,-50%)':'translateY(-50%)'
   }
   el.style.left=x+'px'
   el.style.top=y+'px'
   const line=el.firstElementChild
   if(rise){
    el.style.setProperty('--lift',-rise+'px')
    el.style.setProperty('--run',run+'px')
    el.style.setProperty('--slope',-rise/run)
   }
   const width=(len-run)+'px'
   if(line.style.width!==width)line.style.width=width
   if(!el.parentNode)box.append(el)
  },
  end(){for(const [id,el] of nodes)if(!used.has(id)&&el.parentNode)el.remove()}
 }
}
