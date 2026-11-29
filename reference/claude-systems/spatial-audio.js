// Distance, direction and room cues shared by every positional sound.
// Pure math lives here so it can be tested without an AudioContext.

export const SPEED_OF_SOUND=343;

// How far a sound carries (ref: distance at which it falls to half level),
// how much outdoor echo it excites and whether its arrival is delayed by the
// speed of sound. Everything not listed uses the default.
const profiles={
  default:{ref:12,echo:.28,room:.6,delay:true},
  gun:{ref:30,echo:1,room:1,delay:true},
  heavyGun:{ref:42,echo:1.15,room:1,delay:true},
  blast:{ref:60,echo:1.3,room:1,delay:true},
  impact:{ref:11,echo:.35,room:.8,delay:true},
  step:{ref:3.6,echo:.08,room:.7,delay:false},
  voice:{ref:10,echo:.18,room:.7,delay:false},
  engine:{ref:13,echo:.22,room:.5,delay:false},
  aircraft:{ref:40,echo:.5,room:.4,delay:false},
  bed:{ref:Infinity,echo:0,room:0,delay:false},
};
const named={
  carbine:'gun',sidearm:'gun',rifle:'heavyGun',turret:'heavyGun',launch:'gun',chainGun:'heavyGun',
  explosion:'blast',wreck:'blast',collapse:'blast','tank-car-crush':'impact',
  impact:'impact',metal:'impact',glass:'impact',masonry:'impact',settling:'impact',wood:'impact',
  'wood-02':'impact','wood-03':'impact','wood-06':'impact','tree-crack':'impact','vehicle-person-hit':'impact',
  headPop:'impact',ricochet:'impact','bullet-body':'impact','bullet-ground':'impact','bullet-glass':'impact',
  'crowd-reactions':'voice','bank-robbery':'voice',
  rotor:'aircraft',jetFan:'aircraft',jetExhaust:'aircraft',
  engine:'engine','supercar-engine':'engine',outboard:'engine','tank-engine':'engine','patrol-siren':'aircraft',horn:'engine',
};
export function soundProfile(name=''){
  name=name.replace(/-(far|high)$/,'');
  if(name.startsWith('step/'))return profiles.step;
  if(name.startsWith('amb/'))return profiles.bed;
  if(name.startsWith('civilian/'))return profiles.engine;
  return profiles[named[name]] ?? profiles.default;
}

// Gain falls off smoothly with distance; the stereo position comes from the
// listener's right-hand axis; high frequencies are absorbed by air with range
// and shadowed by the head when the source is behind the listener.
export function placement(listener,yaw,point,profile=profiles.default){
  const x=point.x-listener.x,z=point.z-listener.z,y=(point.y??listener.y)-listener.y;
  const distance=Math.hypot(x,z,y),flat=Math.max(3,Math.hypot(x,z,y));
  const right=(x*Math.cos(yaw)+z*Math.sin(yaw))/flat;
  const ahead=(x*Math.sin(yaw)-z*Math.cos(yaw))/flat;
  const gain=profile.ref===Infinity ? 1 : 1/(1+(distance/profile.ref)**1.5);
  const behind=distance<2 ? 0 : Math.max(0,-ahead);
  const air=Math.max(1400,Math.min(20000,21000*Math.exp(-distance/150)))*(1-.38*behind);
  // Distant sources sound more reverberant: their direct sound fades faster than the room.
  const wet=Math.min(1,.22+.78*distance/(profile.ref===Infinity ? 1 : profile.ref*3));
  const delay=profile.delay && distance>9 ? Math.min(.8,distance/SPEED_OF_SOUND) : 0;
  return {gain,pan:Math.max(-.93,Math.min(.93,right)),distance,air,behind,wet,delay};
}

// Pitch factor for a source closing on (positive) or receding from the listener.
export function dopplerFactor(closingSpeed){
  if(!Number.isFinite(closingSpeed))return 1;
  const v=Math.max(-90,Math.min(90,closingSpeed));
  return Math.max(.8,Math.min(1.25,SPEED_OF_SOUND/(SPEED_OF_SOUND-v)));
}

// Near and far recordings of the same report crossfade with range.
export function distantBlend(distance,near=35,far=150){
  const t=Math.max(0,Math.min(1,(distance-near)/(far-near)));
  return t*t*(3-2*t);
}

// Small random variation keeps repeated one-shots from sounding cloned.
export function variation(seed,spread=.045){
  const h=Math.sin((seed+1)*12.9898)*43758.5453;
  const r=h-Math.floor(h);
  return {rate:1+spread*(2*r-1),gain:.86+.14*((h*7)%1+1)%1};
}

function noiseFill(data,seed){
  let s=seed>>>0;
  for(let i=0;i<data.length;i++){s=(Math.imul(s,1664525)+1013904223)>>>0;data[i]=s/2147483648-1;}
  return data;
}

// A dense, darkening tail like a hard-walled room.
export function roomImpulse(context,seconds=1.15){
  const rate=context.sampleRate,length=Math.round(rate*seconds),buffer=context.createBuffer(2,length,rate);
  for(let c=0;c<2;c++){
    const out=noiseFill(buffer.getChannelData(c),811+c*97);
    let low=0;
    for(let i=0;i<length;i++){
      const t=i/rate,k=1-Math.exp(-2*Math.PI*(9000*Math.exp(-t*2.6)+600)/rate);
      low+=k*(out[i]-low);
      out[i]=low*Math.exp(-6.9*t/seconds)*Math.min(1,t*400)*.55;
    }
  }
  return buffer;
}

// Outdoors: discrete slaps off facades (city) or the far valley walls
// (forest), followed by a faint, low diffuse tail.
export function outdoorImpulse(context,city=true){
  const rate=context.sampleRate,seconds=city?2.1:2.8,length=Math.round(rate*seconds);
  const buffer=context.createBuffer(2,length,rate);
  const taps=city ? [[.048,.42],[.093,.33],[.151,.27],[.214,.22],[.297,.16],[.41,.12],[.56,.08],[.78,.05]]
    : [[.21,.22],[.48,.17],[.86,.12],[1.37,.08],[1.9,.05]];
  for(let c=0;c<2;c++){
    const out=buffer.getChannelData(c),noise=noiseFill(new Float32Array(length),5281+c*131);
    let low=0;
    for(let i=0;i<length;i++){
      const t=i/rate,k=1-Math.exp(-2*Math.PI*(city?2600:1700)*Math.exp(-t*.8)/rate);
      low+=k*(noise[i]-low);
      out[i]=low*.06*Math.exp(-3.2*t)*Math.min(1,t*30);
    }
    for(const [time,gain] of taps){
      // Each reflection is a short smeared burst; channels differ slightly for width.
      const at=Math.round((time*(1+(c?.06:-.04)))*rate),spread=Math.round(rate*(.004+time*.012));
      for(let j=0;j<spread && at+j<length;j++)
        out[at+j]+=gain*(c?.9:1)*noise[(j*7+c*13)%length]*Math.exp(-j/(spread*.35));
    }
  }
  return buffer;
}
