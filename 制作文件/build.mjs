import {build} from 'esbuild'
import {readFileSync,writeFileSync} from 'node:fs'
const read=p=>readFileSync(p,'utf8')
const options={bundle:true,write:false,minify:true,legalComments:'inline',format:'iife'}
const worker=await build({...options,entryPoints:['ct-worker.js'],external:['fs','path'],loader:{'.wasm':'binary'}})
const js=await build({...options,entryPoints:['app.js'],define:{CT_WORKER:JSON.stringify(worker.outputFiles[0].text)}})
const font=readFileSync('node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2').toString('base64')
const style=read('style.css').replace('/*FONT*/',font)
const data=JSON.parse(read('geometry.json'))
const anchors=JSON.parse(read('anchors.json'))
import {existsSync} from 'node:fs'
if(existsSync('baked.json')){
 const baked=JSON.parse(read('baked.json'))
 for(const id of Object.keys(data))if(baked[id]?.[5])data[id][5]=baked[id][5]
}
const credits=['three/LICENSE','lucide/LICENSE','postprocessing/LICENSE.md','@fontsource-variable/manrope/LICENSE','dicom-parser/LICENSE','jpeg-lossless-decoder-js/LICENSE','@cornerstonejs/codec-charls/LICENSE'].map(f=>read('node_modules/'+f)).join('\n\n')
const texture=readFileSync("texture.bin").toString("base64")
const html=read('page.html').replace('/*CT*/',()=>read('ct.html')).replace('/*STYLE*/',()=>style+'\n'+read('ct.css')).replace('/*DATA*/',()=>JSON.stringify({data,anchors,texture})).replace('/*APP*/',()=>js.outputFiles[0].text).replace('</body>','<pre hidden>'+credits+'</pre></body>')
const logo=html.match(/<div class="brand">(<svg[^>]*>.*?<\/svg>)/)[1]
const icon=logo.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace('currentColor','#14887c')
const favicon='<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,'+encodeURIComponent(icon)+'">'
writeFileSync('颌面图谱.html',html.replace('</head>',favicon+'</head>'))
