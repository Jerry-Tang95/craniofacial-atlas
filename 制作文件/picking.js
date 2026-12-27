import {MeshBVH,acceleratedRaycast} from 'three-mesh-bvh'

// Index only the rigid reference meshes. Indirect indices keep their original
// face order and UVs intact. CT, edited faces and nerves use live geometry.
export function indexRigid(mesh){
 if(mesh.geometry.index.count<3000)return
 mesh.geometry.boundsTree=new MeshBVH(mesh.geometry,{indirect:true})
 mesh.raycast=acceleratedRaycast
}

// Reproject existing DOM nodes while orbiting so that focus and pointer
// targets survive camera movement. Hidden and occluded pins are detached.
export function labelPool(box){
 const nodes=new Map()
 let used
 return {
  begin(){used=new Set()},
  place(key,title,x,y,len,classes,interactive){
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
   const name='pin '+classes
   if(el.className!==name){
    el.className=name
    el.style.transform=classes.startsWith('flip')?'translate(-100%,-50%)':'translateY(-50%)'
   }
   el.style.left=x+'px'
   el.style.top=y+'px'
   const line=el.firstElementChild
   const width=Math.floor(len)+'px'
   if(line.style.width!==width)line.style.width=width
   if(!el.parentNode)box.append(el)
  },
  end(){for(const [id,el] of nodes)if(!used.has(id)&&el.parentNode)el.remove()}
 }
}
