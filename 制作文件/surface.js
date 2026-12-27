// The Windows port of WebKit can stop compositing a WebGL canvas after
// its drawing buffer changes size. Its actual pixels remain readable.
// Only this port needs a 2D presentation surface. Keep the other engines
// (including Apple devices) on the direct WebGL path.
const separate=navigator.platform==='Win32'&&navigator.vendor==='Apple Computer, Inc.'&&!!window.safari
const buffers=new WeakMap()
export function renderCanvas(view){
 if(!separate)return view
 if(!buffers.has(view))buffers.set(view,document.createElement('canvas'))
 return buffers.get(view)
}

export function present(view,source){
 if(view===source)return
 if(view.width!==source.width)view.width=source.width
 if(view.height!==source.height)view.height=source.height
 const ctx=view.getContext('2d')
 ctx.globalCompositeOperation='copy'
 ctx.drawImage(source,0,0)
}
