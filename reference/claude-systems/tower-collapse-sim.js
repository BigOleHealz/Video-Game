// Client-side tower collapse: the tower is rebuilt from its real parts (floor
// slabs, columns, facade panels and furniture) and brought down as rigid
// bodies that tumble, break on impact and pile up. It runs at a fixed step
// from a seeded start, so every client that steps it to the same age sees the
// same collapse and the same final debris field, including late joiners.
//
// How it falls depends on the damage. Bays struck on one side tip the upper
// block over a hinge at the lost storey, and it breaks up as it leans. Even
// damage drops the upper block straight down, crushing one storey at a time.
import {bandHeight,baysAcross,baysPerFloor,towerBase,towerStride,towerCellBounds} from './tower-damage.js';
import {damageBias} from './collapse-direction.js';
export {damageBias};

export const collapseStep=1/60;
const G=9.81;
const glass=0x799297,stucco=0xd8cfbf,concrete=[0xb1aba0,0xa39a8b,0x8f897f,0xbdb5a6],steel=0x5b5e60;
const furniture=[0x8e6a55,0x6c6a67,0xdacaba,0x3e6561,0x73595b,0xe8e5de,0x5e4535];

function rotate(q,x,y,z,out){
  // v' = v + 2w(q×v) + 2 q×(q×v)
  const tx=2*(q[1]*z-q[2]*y),ty=2*(q[2]*x-q[0]*z),tz=2*(q[0]*y-q[1]*x);
  out[0]=x+q[3]*tx+(q[1]*tz-q[2]*ty);
  out[1]=y+q[3]*ty+(q[2]*tx-q[0]*tz);
  out[2]=z+q[3]*tz+(q[0]*ty-q[1]*tx);
  return out;
}
function axisAngle(ax,ay,az,angle){
  const s=Math.sin(angle/2);
  return [ax*s,ay*s,az*s,Math.cos(angle/2)];
}
function multiply(a,b){
  return [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],
    a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
    a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],
    a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
}

export function createTowerCollapse(b,event,{maxBodies=700}={}){
  let seed=b.towerId*7919+17;
  for(const c of event.key)seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const missing=event.missing??[];
  const dirLength=Math.hypot(event.direction?.x??0,event.direction?.z??0);
  const dx=dirLength?event.direction.x/dirLength:1,dz=dirLength?event.direction.z/dirLength:0;
  // The storey that gave way is the lowest one with every bay lost.
  const perRow=new Map();
  for(const id of missing){const r=Math.floor(id%towerStride/baysPerFloor);perRow.set(r,(perRow.get(r)??0)+1);}
  const full=[...perRow].filter(([,n])=>n>=baysPerFloor).map(([r])=>r);
  const failRow=full.length?Math.min(...full):perRow.size?Math.min(...perRow.keys()):0;
  // The server records how one-sided the struck bays were (lean). Without it,
  // the fully lost storey pulls evenly and the other lost bays show the side.
  const bias=event.lean??damageBias(missing.filter(id=>Math.floor(id%towerStride/baysPerFloor)!==failRow));
  const mode=bias>.3?'topple':'crush';
  const rows=Math.ceil(b.eave/bandHeight),ground=b.base,roof=b.base+b.eave;
  const bodies=[],impacts=[];
  const lost=new Set(missing);

  // Debris lands on a coarse height field so later pieces stack on earlier ones.
  const reach=rows*bandHeight+14,cell=1,size=Math.ceil(2*reach/cell);
  const heights=new Float32Array(size*size).fill(ground);
  const cellAt=(x,z)=>{
    const i=Math.floor((x-b.x+reach)/cell),j=Math.floor((z-b.z+reach)/cell);
    return i<0||j<0||i>=size||j>=size?-1:j*size+i;
  };
  const groundAt=(x,z)=>{const c=cellAt(x,z);return c<0?ground:heights[c];};

  function add(kind,x,y,z,w,h,d,color,row,yaw=0){
    bodies.push({kind,x,y,z,w,h,d,color,row,q:axisAngle(0,1,0,yaw),vx:0,vy:0,vz:0,wx:0,wy:0,wz:0,
      free:false,asleep:false,rest:0,lx:0,ly:0,lz:0,lq:null});
  }
  const facade=b.facade===1?glass:stucco;
  for(let row=0;row<rows;row++){
    const y0=towerBase+row*bandHeight,y1=Math.min(roof,y0+bandHeight);
    if(y1<=ground+.3)continue;
    const floor=Math.max(ground,y0);
    for(let line=0;line<baysAcross;line++)for(let col=0;col<baysAcross;col++){
      const id=b.towerId*towerStride+row*baysPerFloor+line*baysAcross+col;
      const r=towerCellBounds(b,id);
      const west=Math.max(b.x-b.w/2,r.x0),east=Math.min(b.x+b.w/2,r.x1);
      const north=Math.max(b.z-b.d/2,r.z0),south=Math.min(b.z+b.d/2,r.z1);
      const w=east-west,d=south-north,x=(west+east)/2,z=(north+south)/2;
      // A struck bay is already gone; its slab is rubble, not a falling slab.
      if(!lost.has(id))add('slab',x,y1-.18,z,w-.04,.34,d-.04,concrete[(row+line+col)%4],row);
      const wall=y1-floor-.42;
      if(wall>.4 && !lost.has(id)){
        if(col===0 || col===baysAcross-1)add('panel',col===0?west+.07:east-.07,floor+.05+wall/2,z,.14,wall,d-.06,facade,row);
        if(line===0 || line===baysAcross-1)add('panel',x,floor+.05+wall/2,line===0?north+.07:south-.07,w-.06,wall,.14,facade,row);
      }
      if(rand()<.55 && wall>.4){
        const fw=.5+rand()*1.3,fd=.4+rand()*.8,fh=.35+rand()*.6;
        add('furniture',x+(rand()-.5)*(w-fw-.4),floor+fh/2+.02,z+(rand()-.5)*(d-fd-.4),fw,fh,fd,furniture[Math.floor(rand()*furniture.length)],row,rand()*3);
      }
    }
    // Interior columns stand at the inner grid nodes.
    for(let i=1;i<baysAcross;i++)for(let j=1;j<baysAcross;j++){
      const x=b.x-b.w/2+b.w*i/baysAcross,z=b.z-b.d/2+b.d*j/baysAcross,h=y1-floor-.36;
      if(h>.5)add('column',x,floor+h/2,z,.48,h,.48,concrete[2],row);
    }
  }

  // The moving upper block: everything above the lost storey.
  const block={angle:0,spin:mode==='topple'?.12+rand()*.06:0,sink:0,drop:0,
    pivot:[b.x+dx*(Math.abs(dx)*b.w/2+Math.abs(dz)*b.d/2),towerBase+failRow*bandHeight,b.z+dz*(Math.abs(dx)*b.w/2+Math.abs(dz)*b.d/2)],
    axis:[dz,0,-dx],lean:(rand()-.5)*.04};
  const blockHeight=Math.max(4,roof-block.pivot[1]);
  // The frame holds the block together while it leans; it comes apart late,
  // mostly where it strikes the ground.
  const breakAngle=.5+rand()*.1;
  for(const p of bodies){
    if(p.row>failRow){p.lx=p.x-block.pivot[0];p.ly=p.y-block.pivot[1];p.lz=p.z-block.pivot[2];p.lq=p.q.slice();}
  }
  const tmp=[0,0,0],tmp2=[0,0,0];
  let time=0,front=towerBase+failRow*bandHeight,stumpTop=failRow-1,settled=false;

  function release(p,vx,vy,vz,wx=0,wy=0,wz=0){
    p.free=true;p.vx=vx;p.vy=vy;p.vz=vz;
    p.wx=wx+(rand()-.5)*.4;p.wy=wy+(rand()-.5)*.3;p.wz=wz+(rand()-.5)*.4;
  }
  function blockPose(p,out){
    const q=axisAngle(block.axis[0],0,block.axis[2],block.angle);
    rotate(q,p.lx,p.ly,p.lz,tmp);
    out.x=block.pivot[0]+tmp[0];out.y=block.pivot[1]+tmp[1]-block.sink-block.drop;out.z=block.pivot[2]+tmp[2];
    out.q=multiply(q,p.lq);
    return q;
  }
  // Velocity of a block point: the hinge sinks and the block turns about it.
  function blockVelocity(p){
    const q=axisAngle(block.axis[0],0,block.axis[2],block.angle);
    rotate(q,p.lx,p.ly,p.lz,tmp);
    // ω×r with ω=(ax,0,az).
    const w=block.spin,ax=block.axis[0]*w,az=block.axis[2]*w;
    return [-az*tmp[1],az*tmp[0]-ax*tmp[2],ax*tmp[1],ax,az];
  }
  const pose={};
  function freeBlockBody(p,scatter){
    blockPose(p,pose);
    const v=blockVelocity(p),fall=block.sinkSpeed??0;
    p.x=pose.x;p.y=pose.y;p.z=pose.z;p.q=pose.q;
    // Floors and frame drag on each other, so pieces leave slower than the block's tip.
    const h=Math.hypot(v[0],v[2]),cap=h>6?6/h:1;
    release(p,v[0]*.7*cap+(rand()-.5)*scatter,v[1]-fall,v[2]*.7*cap+(rand()-.5)*scatter,v[3],0,v[4]);
  }

  function stepBlock(dt){
    if(mode==='topple'){
      // A rigid block tipping about its base edge: θ'' = 3g sin θ / 2L.
      block.spin+=(3*G/(2*blockHeight))*Math.sin(block.angle+.02)*dt;
      block.angle+=block.spin*dt;
      // The lost storey crushes under the hinge as the block starts to lean.
      if(block.sink<bandHeight*.8){block.sinkSpeed=(block.sinkSpeed??0)+G*.55*dt;block.sink+=block.sinkSpeed*dt;}
      else block.sinkSpeed=0;
      for(const p of bodies){
        if(p.free || p.row<=failRow)continue;
        const k=p.row-failRow-1;
        blockPose(p,pose);
        // The lowest storeys of the block break first; any part that reaches the ground breaks off.
        if(block.angle>breakAngle+k*.03 || pose.y-p.h<groundAt(pose.x,pose.z)+.2)freeBlockBody(p,.5);
      }
      // The stump below the hinge crumbles from the top once the block has gone.
      if(time>.6)for(const p of bodies)if(!p.free && p.row<failRow && time>.6+(failRow-p.row)*.32+rand()*.05)
        release(p,(rand()-.5)*2.5+dx*1.2,-.5,(rand()-.5)*2.5+dz*1.2);
    }else{
      // Crush-down: the block falls against resistance and each storey it
      // meets, below it or its own lowest one, is pulverised and thrown out.
      block.sinkSpeed=(block.sinkSpeed??0)+G*.72*dt;
      block.drop+=block.sinkSpeed*dt;
      block.angle+=block.lean*dt;
      const bottom=towerBase+(failRow+1)*bandHeight-block.drop;
      while(stumpTop>=0 && bottom<=towerBase+(stumpTop+1)*bandHeight){
        for(const p of bodies)if(!p.free && p.row===stumpTop){
          const ox=p.x-b.x,oz=p.z-b.z,l=Math.hypot(ox,oz)||1;
          release(p,ox/l*(2+rand()*4),-1-rand()*2,oz/l*(2+rand()*4));
        }
        stumpTop--;block.sinkSpeed*=.9;
      }
      front=stumpTop>=0?towerBase+(stumpTop+1)*bandHeight:groundAt(b.x,b.z)+1.5;
      for(const p of bodies){
        if(p.free || p.row<=failRow)continue;
        const rowBottom=towerBase+p.row*bandHeight-block.drop;
        if(rowBottom<=front+.15){
          blockPose(p,pose);
          const ox=pose.x-b.x,oz=pose.z-b.z,l=Math.hypot(ox,oz)||1;
          p.x=pose.x;p.y=pose.y;p.z=pose.z;p.q=pose.q;
          release(p,ox/l*(2.5+rand()*4.5),-block.sinkSpeed*.35,oz/l*(2.5+rand()*4.5));
          if(p.kind==='slab')block.sinkSpeed*=.995;
        }
      }
    }
  }

  function split(p,impact){
    if(bodies.length>=maxBodies || p.kind==='furniture')return false;
    const dims=[p.w,p.h,p.d],axis=dims.indexOf(Math.max(...dims));
    if(dims[axis]<1.3)return false;
    const half=dims[axis]/2,offset=[0,0,0];offset[axis]=half/2;
    rotate(p.q,offset[0],offset[1],offset[2],tmp2);
    const childDims=dims.slice();childDims[axis]=half*(.85+rand()*.1);
    for(const s of [-1,1]){
      const c={...p,q:p.q.slice(),x:p.x+s*tmp2[0],y:p.y+s*tmp2[1]+.05,z:p.z+s*tmp2[2],
        w:childDims[0],h:childDims[1],d:childDims[2],rest:0,asleep:false};
      c.vx=p.vx*.4+s*tmp2[0]*1.6+(rand()-.5)*2;c.vy=Math.abs(impact)*(.18+rand()*.15);c.vz=p.vz*.4+s*tmp2[2]*1.6+(rand()-.5)*2;
      c.wx=(rand()-.5)*5;c.wy=(rand()-.5)*3;c.wz=(rand()-.5)*5;
      if(s<0)Object.assign(p,c);else bodies.push(c);
    }
    return true;
  }

  const corner=[0,0,0];
  function stepBody(p,dt){
    p.vy-=G*dt;
    p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;
    const wl=Math.hypot(p.wx,p.wy,p.wz);
    if(wl>1e-6){
      const dq=axisAngle(p.wx/wl,p.wy/wl,p.wz/wl,wl*dt);
      p.q=multiply(dq,p.q);
      const n=Math.hypot(...p.q);p.q=p.q.map(v=>v/n);
    }
    // Deepest corner against the ground and the pile under it.
    let deepest=0,cx=0,cy=0,cz=0;
    for(let i=0;i<8;i++){
      rotate(p.q,(i&1?.5:-.5)*p.w,(i&2?.5:-.5)*p.h,(i&4?.5:-.5)*p.d,corner);
      const x=p.x+corner[0],y=p.y+corner[1],z=p.z+corner[2],pen=groundAt(x,z)-y;
      if(pen>deepest){deepest=pen;cx=corner[0];cy=corner[1];cz=corner[2];}
    }
    let touching=false;
    if(deepest>0){
      touching=true;p.y+=deepest;
      // Contact point velocity v + w×r.
      const vcx=p.vx+(p.wy*cz-p.wz*cy),vcy=p.vy+(p.wz*cx-p.wx*cz),vcz=p.vz+(p.wx*cy-p.wy*cx);
      if(vcy<0){
        if(vcy<-7.5 && split(p,vcy)){
          impacts.push({x:p.x,y:p.y,z:p.z,speed:-vcy,kind:p.kind,size:Math.max(p.w,p.h,p.d),color:p.color,time});
          return;
        }
        if(vcy<-4)impacts.push({x:p.x,y:p.y,z:p.z,speed:-vcy,kind:p.kind,size:Math.max(p.w,p.h,p.d),color:p.color,time});
        const inertia=(p.w*p.w+p.h*p.h+p.d*p.d)/12;
        // r×n with n=(0,1,0) is (-rz,0,rx).
        const rnx=-cz,rnz=cx,denominator=1+(rnx*rnx+rnz*rnz)/inertia;
        const j=-(1+.12)*vcy/denominator;
        p.vy+=j;p.wx+=rnx*j/inertia;p.wz+=rnz*j/inertia;
        // Friction against the sliding direction, capped by Coulomb.
        const vt=Math.hypot(vcx,vcz);
        if(vt>1e-4){
          const jt=Math.min(.6*j,vt/(1+(cy*cy+cx*cx+cz*cz)/inertia));
          const tx=-vcx/vt,tz=-vcz/vt;
          p.vx+=tx*jt;p.vz+=tz*jt;
          // r×t for t=(tx,0,tz): (cy*tz, cz*tx-cx*tz, -cy*tx)
          p.wx+=cy*tz*jt/inertia;p.wy+=(cz*tx-cx*tz)*jt/inertia;p.wz+=-cy*tx*jt/inertia;
        }
      }
      p.wx*=.95;p.wy*=.95;p.wz*=.95;p.vx*=.985;p.vz*=.985;
    }
    if(touching && Math.hypot(p.vx,p.vy,p.vz)<.7 && Math.hypot(p.wx,p.wy,p.wz)<1.1)p.rest+=dt;
    else p.rest=0;
    if(p.rest>.3)sleep(p);
  }
  function sleep(p){
    p.asleep=true;p.vx=p.vy=p.vz=p.wx=p.wy=p.wz=0;
    // Stamp the piece's top onto the pile so later debris rests on it.
    let top=-Infinity,minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(let i=0;i<8;i++){
      rotate(p.q,(i&1?.5:-.5)*p.w,(i&2?.5:-.5)*p.h,(i&4?.5:-.5)*p.d,corner);
      top=Math.max(top,p.y+corner[1]);
      minX=Math.min(minX,p.x+corner[0]);maxX=Math.max(maxX,p.x+corner[0]);
      minZ=Math.min(minZ,p.z+corner[2]);maxZ=Math.max(maxZ,p.z+corner[2]);
    }
    // The pile grows by the piece's volume, loosely packed, spread over the
    // ground it covers, so it builds a heap rather than stacking columns.
    const cells=[];
    for(let x=minX+.25;x<maxX;x+=cell)for(let z=minZ+.25;z<maxZ;z+=cell){const c=cellAt(x,z);if(c>=0)cells.push(c);}
    if(!cells.length){const c=cellAt(p.x,p.z);if(c>=0)cells.push(c);}
    const rise=p.w*p.h*p.d*1.6/(cells.length*cell*cell);
    for(const c of cells)heights[c]=Math.min(top,heights[c]+rise);
  }

  function step(){
    const dt=collapseStep;
    time+=dt;
    if(time<dt*1.5){
      // The lost storey's remaining parts burst out first.
      for(const p of bodies)if(p.row===failRow)release(p,(p.x-b.x)*.35+(rand()-.5)*2,-.5,(p.z-b.z)*.35+(rand()-.5)*2);
    }
    stepBlock(dt);
    let awake=0;
    for(const p of bodies){
      if(!p.free || p.asleep)continue;
      awake++;stepBody(p,dt);
    }
    // A long tail would only jiggle; freeze whatever is still moving.
    if(time>24){for(const p of bodies)if(!p.asleep){p.free=true;sleep(p);}}
    settled=bodies.every(p=>p.asleep);
    return awake;
  }

  // Poses for rendering: attached block parts follow the block.
  function each(fn){
    for(const p of bodies){
      if(!p.free && p.row>failRow){blockPose(p,pose);fn(p,pose.x,pose.y,pose.z,pose.q);}
      else fn(p,p.x,p.y,p.z,p.q);
    }
  }
  return {bodies,impacts,step,each,mode,failRow,groundAt,
    get time(){return time;},get settled(){return settled;}};
}
