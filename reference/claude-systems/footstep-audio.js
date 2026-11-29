import {CITY,MAP,terrainHeight} from './world.js';
import {roadSurfaceAt} from './road-surface.js';

// What a foot lands on, from the walker's room, height above the terrain and
// the road map: hard floors indoors, pavement on roofs and roads.
export function footstepSurface(actor,room){
  if(actor.y<=MAP.waterY+.18 && actor.y>MAP.waterY-.85)return 'water';
  if(room?.id)return room.id==='yacht' ? 'wood' : 'tile';
  const ground=terrainHeight(actor.x,actor.z);
  if(actor.y-ground>.6)return 'concrete';
  const road=roadSurfaceAt(actor.x,actor.z);
  if(road==='asphalt')return 'concrete';
  if(road==='deck')return CITY ? 'concrete' : 'wood';
  if(road==='grass')return CITY ? 'concrete' : 'grass';
  return road;
}

// One footfall per stride for every nearby walker, plus a heavier landing
// after a jump or fall. Seated, swimming, climbing and dead actors are silent.
export function footstepTracker({range=26,limit=8}={}){
  const walkers=new Map();
  function step(actors,listener,seated,emit){
    const near=[];
    for(const actor of actors){
      if(actor?.id==null)continue;
      const d=Math.hypot(actor.x-listener.x,actor.y-listener.y,actor.z-listener.z);
      if(d>range || actor.dead || actor.fall || actor.swimming || actor.climb || seated.has(actor.id)){walkers.delete(actor.id);continue;}
      near.push([d,actor]);
    }
    near.sort((a,b)=>a[0]-b[0]);
    const live=new Set();
    for(const [,actor] of near.slice(0,limit)){
      live.add(actor.id);
      let w=walkers.get(actor.id);
      if(!w){walkers.set(actor.id,{x:actor.x,z:actor.z,travel:0,grounded:actor.grounded,airborne:0,steps:0});continue;}
      const moved=Math.hypot(actor.x-w.x,actor.z-w.z);
      w.x=actor.x;w.z=actor.z;
      if(moved>4){w.travel=0;continue;}
      const crouched=actor.stance==='crouch' || actor.stance==='prone';
      if(!actor.grounded){w.airborne+=moved+.05;w.grounded=false;continue;}
      if(!w.grounded){
        // Landing: both feet at once, louder after a longer flight.
        w.grounded=true;
        if(w.airborne>.6)emit({actor,gain:Math.min(1.5,.8+w.airborne*.12),landing:true,seed:++w.steps});
        w.airborne=0;w.travel=0;continue;
      }
      if(actor.stance==='prone')continue;
      w.travel+=moved;
      const stride=actor.sprint ? 1.2 : crouched ? .62 : .8;
      if(w.travel>=stride){
        w.travel%=stride;
        emit({actor,gain:actor.sprint ? 1.15 : crouched ? .45 : .8,landing:false,seed:++w.steps});
      }
    }
    for(const id of walkers.keys())if(!live.has(id))walkers.delete(id);
  }
  return {step,reset:()=>walkers.clear()};
}
