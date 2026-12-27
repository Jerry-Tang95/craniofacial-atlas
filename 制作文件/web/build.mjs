import {build} from 'esbuild'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {deflateRawSync,gzipSync} from 'node:zlib'
import {unpack} from '../assets.mjs'
import {encodeModels} from './encode.mjs'
import {modelBytes,restoreModels} from './codec.mjs'
import {makeTexture} from './texture.mjs'
import {anatomy,groupFor} from './groups.mjs'

// The committed, tested single file is the release input. Do not compile a
// second copy of the 3D engine or regenerate models in the deployment job.
const out=resolve(process.argv[2]||'site')
const read=file=>readFileSync(file,'utf8').replaceAll('\r\n','\n')
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const original=read(process.argv[3]==='--preview'?'颌面图谱.html':'../颌面图谱.html')
let html=original
const raw=Object.create(null)
const files=Object.create(null)
const paths=[]
function replace(pattern,text){
 const hit=html.match(pattern)
 if(!hit||html.indexOf(hit[0])!==html.lastIndexOf(hit[0]))throw Error('交付页结构不匹配 '+pattern)
 html=html.replace(pattern,()=>text)
 return hit[1]
}
function asset(key,bytes){
 const hash=sha(bytes)
 const path='assets/'+key+'.'+hash.slice(0,24)+'.bin'
 raw[path]=bytes
 paths.push(path)
 return {path,hash,size:bytes.byteLength}
}
const worker=replace(/<script id="ctWorker" type="text\/plain">([\s\S]*?)<\/script>/,'<script id="ctWorker" type="text/plain"></script>')
const payload=replace(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/,'')
const {data,texture,anchors}=JSON.parse(payload)
if(!html.includes('atlasWeb')||!html.includes('atlasRead'))throw Error('请先构建、验证并复制新版离线交付页')
const groups={}
for(const [id,row] of Object.entries(data))(groups[groupFor(id)]??={})[id]=row
const types=[Float32Array,Float32Array,Uint16Array,null,Float32Array,Uint8Array]
for(const [key,group] of Object.entries(groups)){
 const models=Object.fromEntries(Object.entries(group).map(([id,row])=>[
  id,row.map((field,i)=>typeof field==='string'?unpack(field,types[i]):field)
 ]))
 const packed=encodeModels(models)
 const bytes=modelBytes(models)
 files[key]={...asset(key,packed),decoded:sha(bytes),
  original:asset(key+'-original',deflateRawSync(JSON.stringify(group),{level:9}))}
 if(anatomy.includes(key)){
  if(!Buffer.from(modelBytes(restoreModels(bytes))).equals(bytes))throw Error('首屏模型缓存校验失败')
  // Stored by the browser, never uploaded as a second set of downloads.
  const hash=files[key].decoded,path='prepared/'+hash.slice(0,24)+'.bin'
  files[key].prepared={path,hash,size:bytes.length}
  paths.push(path)
 }
}
const tile=unpack(texture)
const procedural=Buffer.from(tile).equals(makeTexture())
files.texture={...asset('texture',tile),procedural}
files.ct=asset('ct',deflateRawSync(worker,{level:9}))

async function bundle(entry,define={}){
 const result=await build({bundle:true,minify:true,format:'iife',target:'es2020',
  legalComments:'inline',entryPoints:['web/'+entry],define,write:false})
 const text=result.outputFiles[0].text
 if(/<\/script/i.test(text))throw Error('脚本标签冲突 '+entry)
 return text
}
const textureScript=await bundle('texture-worker.js')
const client=await bundle('client.js',{TEXTURE_SOURCE:JSON.stringify(textureScript)})
const source=sha(original)
const manifest={source,files}
const progress=read('web/start.html')
const css=read('web/start.css')
const release=sha([JSON.stringify(manifest),progress,css,client,read('web/sw.js')].join('\n')).slice(0,24)
const dataBlock=(id,obj)=>'<script id="'+id+'" type="application/json">'+
 JSON.stringify(obj).replaceAll('<','\\u003c')+'</script>'
// Begin cache reads or downloads in the first part of the document. The
// inline font, styles and plate placement tables can arrive in parallel.
const boot=dataBlock('atlasManifest',{...manifest,release})+'<script id="atlasWeb">'+client+'</script>'
replace(/<\/title>/,'</title>'+boot)
replace(/<div id="startup"[^>]*>[\s\S]*?<\/div>/,progress+dataBlock('atlasAnchors',anchors))
replace(/<\/head>/,'<meta name="atlas-release" content="'+release+'"><style>'+css+'</style></head>')
const beforeModels=gzipSync(html.slice(0,html.indexOf(boot)+boot.length)).length
if(beforeModels>12288)throw Error('模型加载前的脚本超过 12 KiB，请推迟非必要数据的解析')
const core=anatomy.map(k=>files[k]).map(({path,hash,size})=>({path,hash,size}))
const sw=await bundle('sw.js',{ATLAS_MANIFEST:JSON.stringify({release,shell:sha(html),core,paths})})
const initial=core.reduce((sum,file)=>sum+file.size,0)+gzipSync(html).length
if(initial>1600000)throw Error('首页超过 1.6 MB 传输预算，请检查是否引入了额外模型')
mkdirSync(resolve(out,'assets'),{recursive:true})
for(const [path,bytes] of Object.entries(raw))writeFileSync(resolve(out,path),bytes)
writeFileSync(resolve(out,'sw.js'),sw)
writeFileSync(resolve(out,'index.html'),html)
console.log({source,release,web:sha(html),models:Object.keys(data).length,procedural,
 htmlGzip:gzipSync(html).length,beforeModels,initial,serviceWorker:Buffer.byteLength(sw)})
