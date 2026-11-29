// Graphics quality tiers. Medium matches the renderer cost the game shipped
// with before tiers existed; Low trims it for weak devices and High spends
// more on sharper shadows and resolution for strong ones.
export const GRAPHICS_KEY='goy-theft-auto-graphics';
export const qualityTiers={
  low:{pixelRatio:1,shadowSize:1024,antialias:false},
  medium:{pixelRatio:1.5,shadowSize:1024,antialias:true},
  high:{pixelRatio:2,shadowSize:2048,antialias:true},
};
export const graphicsChoices=['auto','low','medium','high'];

// Physically motivated exposure: a filmic curve with the sun as the key light
// and much less flat sky fill, so surfaces facing away from the sun read darker.
export const filmicExposure=1.3;

export function storedGraphicsChoice(storage=globalThis.localStorage){
  try{const value=storage?.getItem(GRAPHICS_KEY);return graphicsChoices.includes(value)?value:'auto';}catch{return 'auto';}
}
export function storeGraphicsChoice(value,storage=globalThis.localStorage){
  try{storage?.setItem(GRAPHICS_KEY,value);}catch{}
}

// Auto-detect from what the browser exposes. Software renderers and phones get
// Low; only clearly strong desktops get High; everything else stays Medium.
export function detectTier({cores=globalThis.navigator?.hardwareConcurrency??4,memory=globalThis.navigator?.deviceMemory??8,
  coarse=!!globalThis.matchMedia?.('(pointer: coarse)')?.matches,gpu=''}={}){
  const name=String(gpu).toLowerCase();
  if(/swiftshader|llvmpipe|software|basic render/.test(name))return 'low';
  if(coarse || cores<=4 || memory<=4)return 'low';
  const strongGpu=/nvidia|geforce|rtx|gtx|radeon rx|radeon pro|apple m[1-9]|apple gpu/.test(name);
  return strongGpu && cores>=8 ? 'high' : 'medium';
}

export function gpuName(gl){
  try{
    const info=gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)||'';
  }catch{return '';}
}

export function resolveTier(choice,detect){
  return Object.hasOwn(qualityTiers,choice) ? choice : detect();
}
