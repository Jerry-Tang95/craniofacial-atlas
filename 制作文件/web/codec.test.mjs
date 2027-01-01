import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {decodeModels,modelBytes,restoreModels} from './codec.mjs'
import {encodeModels} from './encode.mjs'
import {makeTexture} from './texture.mjs'
import {anatomy,groupFor,modeAssets} from './groups.mjs'

test('分组覆盖全部模型，相关手术和参考头部按需取用',()=>{
 const data=JSON.parse(readFileSync(new URL('../geometry.json',import.meta.url)))
 const used=new Set([...anatomy,...modeAssets(4,0)])
 for(let i=0;i<10;i++)for(const key of modeAssets(1,i))used.add(key)
 const existing=new Set(Object.keys(data).map(groupFor))
 assert.deepEqual(existing,used)
 assert.deepEqual(modeAssets(0,0),[])
 assert.ok(modeAssets(1,8).includes(groupFor('angleCurve_6')))
 assert.ok(modeAssets(3,9).includes(groupFor('L3287g')))
 assert.deepEqual(modeAssets(5,5),['chin'])
 assert.deepEqual(modeAssets(2,3),['upper','lower'])
 assert.ok(modeAssets(2,6).includes(groupFor('3269a')))
 assert.ok(modeAssets(2,7).includes(groupFor('2810')))
 for(const id of ['3289','3386','3199','1252','1255','3274'])assert.ok(anatomy.includes(groupFor(id)))
 for(const id of ['2810','simangle_0','angle_4','fixed3287'])assert.ok(!anatomy.includes(groupFor(id)))
 assert.throws(()=>groupFor('unclassified'))
})

test('坐标预测和法线修正保留原始位、三角形绕序、切面线条与顶点阴影',()=>{
 const xyz=new Float32Array([-0,0,-1e-40,-.000001,12.53,-7.29321,100,-123.125,9,1.25,99,101.25])
 const normals=new Float32Array([1,-0,0,-.125,1,0,.4,-.75,1,0,-1,0])
 const tri=new Uint16Array([0,1,2,2,1,3,0,2,3,3,1,0,3,3,3])
 const line=xyz.slice(0,6)
 const models={
  test:[xyz,normals,tri,3,line,new Uint8Array([0,80,160,255])],
  test2:[xyz,normals,tri,0,new Float32Array(),0],
  test3:[xyz,normals,tri,0,new Float32Array()]
 }
 const encoded=encodeModels(models)
 const result=decodeModels(encoded)
 assert.deepEqual(modelBytes(result),modelBytes(models))
 assert.deepEqual(result,models)
 assert.deepEqual(restoreModels(modelBytes(result)),models)
 assert.throws(()=>restoreModels(modelBytes(result).slice(0,-1)))
 assert.throws(()=>decodeModels(encoded.subarray(0,8)))
})

test('边界预测覆盖超过窗口的孤立三角形、反向重用、高位索引与退化面',()=>{
 const count=65536
 const pos=new Float32Array(count*3),norm=new Float32Array(count*3)
 const tri=[]
 for(let i=0;i<600;i++)tri.push(i*3,i*3+1,i*3+2)
 tri.push(1,0,65535,65535,0,1,65535,1,65534,1,65535,65534,1,1,1)
 const mesh={test:[pos,norm,new Uint16Array(tri),0,new Float32Array()]}
 const out=decodeModels(encodeModels(mesh))
 assert.deepEqual(out,mesh)
 assert.deepEqual(restoreModels(modelBytes(out)),mesh)
})

test('在线计算的完整骨面纹理与离线原件逐字节相同',()=>{
 const original=readFileSync(new URL('../texture.bin',import.meta.url))
 assert.deepEqual(Buffer.from(makeTexture()),original)
})
