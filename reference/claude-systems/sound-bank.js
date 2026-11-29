import {soundManifest} from './sound-manifest.js';

// Recorded samples load lazily, one category at a time, the first time any
// sound in that category is asked for. Until a category arrives the caller
// keeps using its synthesized fallback, so nothing waits on the network.
export function createSoundBank(context,manifest=soundManifest,base='./audio/sfx/'){
  const buffers=new Map(),loading=new Map(),recent=new Map();
  const categories=new Map();
  for(const [name,entry] of Object.entries(manifest)){
    if(!categories.has(entry.category))categories.set(entry.category,[]);
    categories.get(entry.category).push(name);
  }
  // Ogg Opus is the main format. Browsers that can't decode it (older Safari)
  // switch to the AAC copies after the first failure.
  let format='.ogg';
  async function fetchDecode(file,ext){
    const response=await fetch(base+file+ext);
    if(!response.ok)throw Error('missing '+file+ext);
    return context.decodeAudioData(await response.arrayBuffer());
  }
  async function decode(file){
    if(format==='.m4a')return fetchDecode(file,'.m4a');
    try{return await fetchDecode(file,'.ogg');}
    catch(error){
      if(String(error?.message).startsWith('missing'))throw error;
      format='.m4a';
      return fetchDecode(file,'.m4a');
    }
  }
  function load(category){
    if(loading.has(category) || !categories.has(category))return loading.get(category);
    const job=Promise.all(categories.get(category).map(async name=>{
      const entry=manifest[name];
      const decoded=await Promise.all(entry.files.map(file=>decode(file).catch(()=>null)));
      const ready=decoded.filter(Boolean);
      if(ready.length)buffers.set(name,ready);
    }));
    loading.set(category,job);
    return job;
  }
  function has(name){
    if(buffers.has(name))return true;
    const entry=manifest[name];
    if(entry)void load(entry.category);
    return false;
  }
  // A seeded pick that never repeats the previous take of the same sound.
  function pick(name,seed=0){
    if(!has(name))return null;
    const takes=buffers.get(name);
    if(takes.length===1)return takes[0];
    let index=Math.abs(Math.floor(seed*2654435761)>>>0)%takes.length;
    if(index===recent.get(name))index=(index+1)%takes.length;
    recent.set(name,index);
    return takes[index];
  }
  const gain=name=>manifest[name]?.gain ?? 1;
  return {has,pick,load,gain,loop:name=>has(name) ? buffers.get(name)[0] : null};
}
