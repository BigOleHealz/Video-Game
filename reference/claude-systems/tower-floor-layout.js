// Brickell tower storeys: each floor gets its own program (apartment, office
// or hotel) and a seeded arrangement, so floors differ up the tower and every
// room is furnished out to the glass. The simulation and both renderers read
// the same list, so collisions match what is drawn.

export const towerPalettes={
  office:{timber:0x6c6a67,stone:0xe8e5de,cloth:0x4f565d,accent:0x3c5d74,trim:0x9b9a95,rug:0x7c838b,art:'abstract'},
  hotel:{timber:0x5e4535,stone:0xefe7d9,cloth:0xefe9dd,accent:0x6b2f36,trim:0xb89a5e,rug:0x8b705d,art:'harbor'},
};
// Alternative soft furnishings so neighbouring flats do not repeat.
const accents=[
  {cloth:0xe3d6c2,accent:0x547e83,rug:0x8faaa2,art:'compass'},
  {cloth:0xd6d5b4,accent:0x62785c,rug:0x9daa88,art:'botanical'},
  {cloth:0xf1d6c4,accent:0xad654f,rug:0xd4a693,art:'shell'},
  {cloth:0xd8cab5,accent:0x73595b,rug:0xa18b81,art:'abstract'},
  {cloth:0xe6cca8,accent:0xa07343,rug:0xbc9979,art:'harbor'},
];

function random(seed){
  return ()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
}

export function floorProgram(level){
  const {p,n,rooms}=level;
  if(p.name==='Hotel Maravela')return 'hotel';
  if(!p.home && p.b.facade===1 && n<(rooms.length>2?3:2))return 'office';
  return 'apartment';
}

// Rooms come in order: west row 0, west row 1, east row 0, east row 1.
const plans4=[
  ['lounge','dining','bedroom','study'],
  ['dining','lounge','study','bedroom'],
  ['bedroom','study','lounge','dining'],
  ['lounge','dining','bedroom','bedroom'],
  ['study','bedroom','dining','lounge'],
];

export function towerFloorRoles(level,program,rand){
  const count=level.rooms.length;
  if(program==='hotel')return level.rooms.map(()=>'hotel');
  if(program==='office'){
    if(count<=2)return ['office','office'];
    const meeting=Math.floor(rand()*count);
    return level.rooms.map((_,i)=>i===meeting?'meeting':'office');
  }
  if(count<=2)return rand()<.5?['lounge','bedroom']:['bedroom','lounge'];
  return plans4[Math.floor(rand()*plans4.length)];
}

export function towerFloorProfile(base,level,program,rand){
  if(program!=='apartment')return towerPalettes[program];
  const pick=rand();
  if(pick<.35)return base;
  return {...base,...accents[Math.floor(rand()*accents.length)]};
}

// Adds furniture to the parts of a room the core arrangement leaves empty:
// both end walls and the window corners. Each piece is accepted only if it
// fits the room, clears the doorway and does not touch other furniture.
export function fillTowerRoom(level,r,role,objects,fixture,rand){
  const {p,y,height}=level,side=Math.sign(r.x-p.x),rim=r.w/2,half=r.d/2;
  const finishRise=p.b.facade===0?.045:0,ceiling=height-.152;
  const hotel=role==='hotel';
  const exterior=e=>Math.abs(r.z+e*half-p.z)>p.d/2-1.2;
  const solids=()=>objects.filter(o=>o.solid);
  const extent=o=>{
    const across=Math.abs(Math.sin(o.yaw))>.5;
    return {x:o.x,z:o.z,w:across?o.d:o.w,d:across?o.w:o.d};
  };
  const clashes=(a,b,pad=.06)=>Math.abs(a.x-b.x)<(a.w+b.w)/2+pad && Math.abs(a.z-b.z)<(a.d+b.d)/2+pad;
  // back: which wall the piece's back faces ('out' window wall, 'in' corridor
  // wall, or the end wall in +v / -v). ex runs across the room, ez along it.
  const yawFor=back=>back==='out'?-side*Math.PI/2:back==='in'?side*Math.PI/2:back==='+v'?Math.PI:0;
  function make(kind,u,v,ex,h,ez,back,solid,dy){
    const yaw=yawFor(back),along=back==='out'||back==='in';
    return fixture(kind,r.x+side*u,y+dy,r.z+v,along?ez:ex,h,along?ex:ez,yaw,solid);
  }
  function fits(item){
    const e=extent(item);
    if(Math.abs(e.x-r.x)+e.w/2>rim-.1 || Math.abs(e.z-r.z)+e.d/2>half-.1)return false;
    if(!item.solid)return true;
    // Keep the corridor doorway and its approach open.
    const u=(item.x-r.x)*side,v=item.z-r.z;
    if(u-e.w/2<-rim+1.45 && Math.abs(v)-e.d/2<1.15)return false;
    // Hotel balcony doors sit in the window wall two metres off centre.
    if(hotel && u+e.w/2>-.7 && Math.abs(v+2)-e.d/2<.8)return false;
    return !solids().some(o=>clashes(extent(o),e));
  }
  function put(kind,u,v,ex,h,ez,back,solid=true,dy=0){
    const item=make(kind,u,v,ex,h,ez,back,solid,dy);
    if(!fits(item))return false;
    objects.push(item);return true;
  }
  // A group is all-or-nothing, so a lamp never stands without its chair.
  function group(build){
    const start=objects.length,ok=build();
    if(!ok)objects.length=start;
    return ok;
  }
  const lamp=(u,v,width,drop)=>put('pendant',u,v,width,drop,width,'out',false,ceiling-drop);
  const panel=(u,v,ex,ez)=>put('lightPanel',u,v,ex,.03,ez,'out',false,height-.17);
  const rug=(u,v,ex,ez)=>put('rug',u,v,ex,.018,ez,'out',false,finishRise);
  const endBack=e=>e>0?'+v':'-v';
  // Centre of a piece of depth ez standing gap metres off end wall e.
  const flush=(e,ez,gap=0)=>e*(half-.12-gap-ez/2);
  const ends=rand()<.5?[1,-1]:[-1,1];

  function nook(e){
    // Two armchairs, a side table and a floor lamp in the window corner.
    const v=flush(e,.8,.22);
    if(!group(()=>put('armchair',rim-.95,v,.78,.86,.80,endBack(e)) &&
      put('floorLamp',rim-.3,flush(e,.36),.36,1.62,.36,endBack(e))))return false;
    if(group(()=>put('sideTable',rim-1.68,flush(e,.46,.1),.46,.55,.46,endBack(e)) &&
      put('armchair',rim-2.42,v,.78,.86,.80,endBack(e))))rug(rim-1.68,flush(e,1.5,.15),2.5,1.5);
    return true;
  }
  function media(e,u=null,ex=Math.min(2.0,r.w-2.2)){
    u??=-rim+.8+ex/2;
    return group(()=>put('media',u,flush(e,.42),ex,.52,.42,endBack(e)) &&
      put('tv',u,flush(e,.06,.12),Math.min(1.45,ex*.8),.82,.06,endBack(e),false,.66));
  }
  function kitchen(e){
    const run=Math.min(3.4,r.w-2.4),fridge=.82,counter=run-fridge-.08;
    if(counter<.9)return false;
    const start=-rim+.4;
    if(!group(()=>put('counter',start+counter/2,flush(e,.62),counter,.92,.62,endBack(e)) &&
      put('fridge',start+counter+fridge/2+.08,flush(e,.68),fridge,1.98,.68,endBack(e)) &&
      put('cabinets',start+counter/2,flush(e,.36),counter,.72,.36,endBack(e),false,1.48)))return false;
    const ex=Math.min(1.9,r.w-2.8),u=start+run/2,v=flush(e,.82,.62+1.0);
    if(ex>=1.1 && group(()=>put('island',u,v,ex,.92,.82,endBack(e)) && lamp(u,v,.62,.42))){
      for(const s of [-1,1])put('stool',u+s*ex*.28,v-e*.72,.40,.72,.40,endBack(e));
    }
    return true;
  }
  function wardrobe(e){
    const ex=Math.min(2.2,r.w-2.6);
    return group(()=>put('wardrobe',-rim+.35+ex/2,flush(e,.62),ex,2.15,.62,endBack(e)));
  }
  function dresser(e){
    return group(()=>put('dresser',rim-1.55,flush(e,.48),1.25,.84,.48,endBack(e)) &&
      put('mirror',rim-1.55,flush(e,.04),.82,.95,.04,endBack(e),false,1.22));
  }
  const shelf=(e,u)=>put('books',u,flush(e,.36),1.15,1.94,.36,endBack(e));
  const plantAt=(e,u)=>put('plant',u,flush(e,.5,.1),.50,1.30,.50,endBack(e));
  const cabinet=(e,u)=>put('cabinet',u,flush(e,.5),.9,1.05,.5,endBack(e));
  const floorLamp=(e,u)=>put('floorLamp',u,flush(e,.36,.05),.36,1.62,.36,endBack(e));

  if(role==='lounge' && level.rooms.length===2){
    // Studio flats: a kitchenette on one end wall, TV or a reading corner on the other.
    const k=kitchen(ends[0])?ends[0]:kitchen(ends[1])?ends[1]:0;
    for(const e of ends)if(e!==k)media(e)||nook(e)||plantAt(e,rim-.45);
  }else if(role==='lounge'){
    for(const e of ends){
      if(exterior(e))nook(e)||plantAt(e,rim-.45);
      else media(e)||shelf(e,-rim+1.3);
    }
  }else if(role==='dining'){
    const inner=ends.find(e=>!exterior(e))??ends[0];
    kitchen(inner)||shelf(inner,-rim+1.0);
    plantAt(-inner,rim-.45);
    floorLamp(-inner,-rim+.5);
  }else if(role==='bedroom'){
    const inner=ends.find(e=>!exterior(e))??ends[0];
    wardrobe(inner);
    dresser(-inner)||nook(-inner);
    const depth=Math.min(2.16,r.w-1.54);
    put('bench',rim-.44-depth,-.05,.42,.46,Math.min(1.3,r.d*.3),'out');
    floorLamp(-inner,rim-.3);
  }else if(role==='study'){
    for(const e of ends){
      if(exterior(e))nook(e);
      else shelf(e,-rim+1.0)&&shelf(e,-rim+2.2);
    }
  }else if(role==='office'){
    // Bench desks in rows across the room, with screens and task chairs.
    const across=Math.max(1,Math.floor((r.w-1.9)/1.5));
    const u0=rim-.35-across*.75;
    const rows=Math.max(1,Math.floor((r.d-.2)/2.95)),pitch=r.d/rows;
    for(let k=0;k<rows;k++)for(let i=0;i<across;i++){
      const u=u0+(i-(across-1)/2)*1.5,v=-half+pitch*(k+.5);
      group(()=>{
        if(!put('officeDesk',u,v,1.42,.74,1.5,'out'))return false;
        for(const s of [-1,1]){
          put('monitor',u,v+s*.3,.56,.36,.04,s>0?'-v':'+v',false,.76);
          put('officeChair',u,v+s*1.12,.56,.98,.56,s>0?'+v':'-v');
        }
        return true;
      });
    }
    for(const e of ends){
      cabinet(e,-rim+.75)||plantAt(e,-rim+.5);
      if(exterior(e))plantAt(e,rim-.45);
      else put('art',rim-1.4,flush(e,.05),1.3,.7,.05,endBack(e),false,1.3);
    }
    if(!objects.some(o=>o.kind==='art'))put('art',-rim+.13,(half-1.3)*ends[0],.05,.7,1.2,'in',false,1.3);
    for(let k=0;k<rows;k++)panel(rim-.35-across*.75,-half+pitch*(k+.5),Math.min(2.4,across*1.5-.3),.6);
  }else if(role==='meeting'){
    const ex=Math.max(1.0,Math.min(1.2,r.w-3.2)),ez=Math.min(3.4,r.d-3.0),u=rim-1.5-ex/2;
    if(put('meetingTable',u,0,ex,.75,ez,'out')){
      for(let i=0;i<3;i++)for(const s of [-1,1])
        put('officeChair',u+s*(ex/2+.42),(i-1)*ez*.32,.56,.98,.56,s>0?'out':'in');
      lamp(u,-ez*.25,.5,.5);lamp(u,ez*.25,.5,.5);
    }
    for(const e of ends){
      if(!exterior(e))media(e,u,1.8);
      else plantAt(e,rim-.45)&&floorLamp(e,-rim+.5);
    }
  }else if(hotel){
    // A junior suite: king bed on one end wall, a lounge corner at the window,
    // desk and television opposite, wardrobe and luggage rack by the door.
    // The bed takes the +v end so the walk to the balcony door at v=-2 stays open.
    const e=1,bedW=Math.min(1.9,r.w-3.0),bedD=2.12,bu=ends[0]>0?-.25:-.55;
    put('bed',bu,flush(e,bedD),bedW,1.18,bedD,endBack(e));
    for(const s of [-1,1])put('nightstand',bu+s*(bedW/2+.31),flush(e,.44),.48,.62,.44,endBack(e));
    put('art',bu,flush(e,.05),bedW*.9,.62,.05,endBack(e),false,1.35);
    put('bench',bu,flush(e,.42,bedD+.1),Math.min(1.5,bedW),.46,.42,endBack(e));
    rug(bu,flush(e,2.6,.6),bedW+1.3,2.6);
    lamp(bu,flush(e,.6,1.2),.62,.28);
    nook(e);
    const f=-e;
    group(()=>put('desk',-rim+1.35,flush(f,.6),1.35,.76,.6,endBack(f)) &&
      put('chair',-rim+1.35,flush(f,.5,.75),.52,.88,.5,endBack(-f)));
    media(f,.75,1.5);
    put('wardrobe',-rim+.42,flush(f,1.25,1.0),.62,2.15,1.25,'in');
    put('luggage',-rim+.4,e*1.62,.5,.48,.9,'in');
    floorLamp(f,rim-.3);
    lamp(0,flush(f,.5,1.4),.5,.26);
  }
}
