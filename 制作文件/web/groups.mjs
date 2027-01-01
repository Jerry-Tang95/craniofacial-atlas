// Assignment is intentionally shared by the packer and the mode switcher.
// Keep the profile separate: the advanced jaw lessons and the simulator use it.
export function groupFor(id){
 if(id==='2810')return 'profile'
 if(['2812','2813','2814','1289','1297','1340','1348','1317','1368'].includes(id))return 'skin'
 if(/^\d+$/.test(id)){
  if(['3199','3394','3395','3281','3386'].includes(id))return 'base'
  if(['3200','3274','3380','3309'].includes(id))return 'vault'
  return 'face'
 }
 if(id.startsWith('simangle_'))return 'simulation'
 if(id.startsWith('angle_')||id.startsWith('angleCurve_'))return 'angle'
 if(id.startsWith('chin'))return 'chin'
 if(id.startsWith('front'))return 'front'
 if(id.startsWith('lift'))return 'lift'
 if(/^(fixed|L[0-9]+[cdg]$|\d+[cd]$)/.test(id))return 'cheek'
 if(/^\d+[ab]$/.test(id))return 'upper'
 if(/^(body|ramus|post)/.test(id))return 'lower'
 throw Error('缺少模型分组 '+id)
}

export const anatomy=['vault','base','face']
const procedures=[
 ['angle'],['upper'],['lower'],['upper','lower'],['cheek'],['chin'],
 ['upper','lift','profile'],['front','profile'],['angle'],['cheek']
]
export function modeAssets(mode,procedure){
 if(!mode)return []
 if(mode===4)return ['profile','skin','simulation']
 return procedures[procedure]
}
