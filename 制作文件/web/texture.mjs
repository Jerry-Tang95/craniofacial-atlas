// Reproduce texture.py's seeded tile with 16-bit limbs for exact PCG64 arithmetic.
// State and stream come from np.random.default_rng(835).bit_generator.state.
// Multiplier 0x2360ed051fc65da44385df649fccf645 is split little-endian.
// Standard normal samples use 256 equal-area strips and a tail beyond R.
function normalNoise(){
 const initial=[46879,6140,14041,46823,1297,35358,54517,1409]
 const increment=[4375,34444,58190,44865,33038,42063,6486,48921]
 const multiplier=[63045,40908,57188,17285,23972,8134,60677,9056]
 let current=initial,temp=new Array(8).fill(0)
 let high,low
 function next(){
  let carry=0
  for(let i=0;i<8;i++){
   let a=increment[i]+carry
   for(let j=0;j<=i;j++)a+=current[j]*multiplier[i-j]
   temp[i]=a&65535
   carry=Math.floor(a/65536)
  }
  const old=current
  current=temp
  temp=old
  let a=(current[4]^current[0])|((current[5]^current[1])<<16)
  let b=(current[6]^current[2])|((current[7]^current[3])<<16)
  const rot=current[7]>>>10
  if(rot>=32){const swap=a;a=b;b=swap}
  const shift=rot&31
  low=shift?(a>>>shift)|(b<<(32-shift)):a
  high=shift?(b>>>shift)|(a<<(32-shift)):b
 }
 const uniform=()=>{
  next()
  return ((high>>>0)*2097152+(low>>>11))/9007199254740992
 }
 const radius=3.654152885361009,area=.004928673233974655
 const widths=new Float64Array(256),density=new Float64Array(256),limits=new Float64Array(256)
 widths[255]=radius
 density[255]=Math.exp(-radius*radius/2)
 widths[0]=area/density[255]
 density[0]=1
 for(let i=254;i>0;i--){
  density[i]=density[i+1]+area/widths[i+1]
  widths[i]=Math.sqrt(-2*Math.log(density[i]))
 }
 limits[0]=radius/widths[0]
 for(let i=2;i<256;i++)limits[i]=widths[i-1]/widths[i]
 return ()=>{
  for(;;){
   next()
   const k=low&255
   const u=((high&0x1fffffff)*8388608+(low>>>9))/4503599627370496
   const x=(low&256?-u:u)*widths[k]
   if(u<limits[k])return x
   if(k){
    if(density[k]+(density[k-1]-density[k])*uniform()<Math.exp(-x*x/2))return x
   }else{
    const sign=low&0x20000?-1:1
    let t
    do{t=-Math.log1p(-uniform())/radius}while(-2*Math.log1p(-uniform())<=t*t)
    return sign*(radius+t)
   }
  }
 }
}
export function makeTexture(){
 const normal=normalNoise()
 const side=96,size=side**3
 let a=new Float64Array(size),b=new Float64Array(size)
 function layer(sigma){
  const r=Math.round(4*sigma)
  const weights=Float64Array.from({length:r+1},(_,i)=>Math.exp(-i*i/(2*sigma*sigma)))
  const sum=2*weights.reduce((v,w)=>v+w,0)-1
  for(let i=0;i<weights.length;i++)weights[i]/=sum
  for(let i=0;i<size;i++)a[i]=normal()
  const line=new Float64Array(side*2)
  // Transpose each pass so the next axis is contiguous.
  for(let axis=0;axis<3;axis++){
   for(let i=0;i<size/side;i++){
    for(let j=0;j<side;j++)line[j]=line[j+side]=a[i+j*side*side]
    for(let j=0;j<side;j++){
     const center=j<r?j+side:j
     let v=line[center]*weights[0]
     for(let d=1;d<=r;d++)v+=weights[d]*(line[center+d]+line[center-d])
     b[i*side+j]=v
    }
   }
   const tmp=a
   a=b
   b=tmp
  }
  let mean=0,variance=0
  for(let i=0;i<size;i++)mean+=a[i]
  mean/=size
  for(let i=0;i<size;i++)variance+=(a[i]-mean)**2
  const scale=1/Math.sqrt(variance/size)
  const values=new Float64Array(size)
  for(let i=0;i<size;i++)values[i]=a[i]*scale
  return values
 }
 const fine=layer(.45),coarse=layer(2.8),marble=layer(9)
 const bytes=new Uint8ClampedArray(size)
 for(let i=0;i<size;i++){
  const pore=Math.max(0,-fine[i]-1.25)
  bytes[i]=Math.floor(255*(.48+.095*fine[i]+.12*coarse[i]+.08*marble[i]-.26*pore*pore))
 }
 return new Uint8Array(bytes.buffer)
}
