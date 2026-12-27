import {lesson} from './lesson.mjs'
import {pack,packModels} from './pack.mjs'
import {build} from 'esbuild'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
const read=p=>readFileSync(p,'utf8')
const options={bundle:true,write:false,minify:true,target:'es2020',legalComments:'inline',format:'iife'}
const worker=await build({...options,entryPoints:['ct-worker.js'],external:['fs','path'],loader:{'.wasm':'binary'}})
const js=await build({...options,entryPoints:['entry.js']})
const font=readFileSync('node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2').toString('base64')
const style=read('style.css').replace('/*FONT*/',font)
const data=JSON.parse(read('geometry.json'))
const anchors=JSON.parse(read('anchors.json'))
if(existsSync('baked.json')){
 const baked=JSON.parse(read('baked.json'))
 for(const id of Object.keys(data))if(baked[id]?.[5])data[id][5]=baked[id][5]
}
packModels(data)
const credits=['three/LICENSE','three-mesh-bvh/LICENSE','fflate/LICENSE','n8ao/LICENSE','lucide/LICENSE','postprocessing/LICENSE.md','@fontsource-variable/manrope/LICENSE','dicom-parser/LICENSE','jpeg-lossless-decoder-js/LICENSE','@cornerstonejs/codec-charls/LICENSE'].map(f=>read('node_modules/'+f)).join('\n\n')
const texture=pack(readFileSync("texture.bin").toString("base64"))
const workerText=worker.outputFiles[0].text
const appText=js.outputFiles[0].text
if(/<\/script/i.test(workerText)||/<\/script/i.test(appText))throw Error('程序包含无法内嵌的脚本标签')
const sections={
 CT:read('ct.html'),LESSON:lesson(),
 STYLE:[style,read('ct.css'),read('tools.css'),read('lesson.css')].join('\n'),
 DATA:JSON.stringify({data,anchors,texture}).replaceAll('<','\\u003c'),
 WORKER:workerText,APP:appText
}
let html=read('page.html')
for(const [name,text] of Object.entries(sections)){
 const marker='/*'+name+'*/'
 if(html.split(marker).length!==2)throw Error('页面模板标记缺失或重复 '+marker)
 html=html.replace(marker,()=>text)
}
html=html.replace('</body>',()=>'<pre hidden>'+credits.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</pre></body>')
const logo=html.match(/<div class="brand">(<svg[^>]*>.*?<\/svg>)/)[1]
const icon=logo.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace('currentColor','#14887c')
const favicon='<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,'+encodeURIComponent(icon)+'">'
writeFileSync('颌面图谱.html',html.replace('</head>',favicon+'</head>'))
