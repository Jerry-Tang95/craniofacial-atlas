// Store only edges that were not paired yet. A directed edge fits in one
// 32-bit word since both endpoint indices are Uint16. Bound the search on
// disconnected surfaces. Eviction affects compression, never the geometry.
export function frontier(vertices){
 const edges=new Int32Array(512)
 const out=new Int32Array(vertices).fill(-1)
 const into=new Int32Array(vertices).fill(-1)
 const counts=new Uint16Array(vertices)
 let size=0
 function find(a,b){
  if(counts[a]){
   const name=a<<16|b
   for(let i=size-1;i>=0;i--)if(edges[i]===name)return i
  }
  return -1
 }
 function edge(a,b){
  const index=find(b,a)
  if(index>=0){
   counts[b]--
   size--
   for(let i=index;i<size;i++)edges[i]=edges[i+1]
   if(out[b]===a)out[b]=-1
   if(into[a]===b)into[a]=-1
  }else{
   if(size===edges.length){
    counts[edges[0]>>>16]--
    edges.copyWithin(0,1)
    size--
   }
   counts[a]++
   edges[size++]=a<<16|b
   out[a]=b
   into[b]=a
  }
 }
 function add(a,b,c){edge(a,b);edge(b,c);edge(c,a)}
 function rank(a,b){
  const i=find(a,b)
  return i<0?Infinity:size-1-i
 }
 function at(rank){
  if(rank>=size)throw Error('模型边索引无效')
  return edges[size-1-rank]
 }
 return {out,into,rank,at,add}
}
