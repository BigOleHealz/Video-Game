import * as THREE from 'three';
import {resortLevels} from './grand-resort-layout.js';
import {fanDecks,atriumVoid,inside,rect} from './palma-site.js';
import {estateCollection} from './estate-collection.js';

// Palma de Sal lobby (Fan Hall, ground storey) and the resort's grand stairs.
// Collision is unchanged: this only dresses the layout parts. No lights are
// added; the glow comes from emissive batches and one additive floor sheen.
const gold=0xd8b25a,paleGold=0xf0d58e,ivory=0xf2ebdf,cream=0xe8dcc4,crimson=0x6e1726,blackMarble=0x1d1c1e;
const hall=1.8,ceiling=6.58;

function canvasMap(size,draw,repeat=false){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  draw(canvas.getContext('2d'),size);
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
  if(repeat)map.wrapS=map.wrapT=THREE.RepeatWrapping;return map;
}
// Calacatta slabs: four 2 m slabs per tile with wrapped grey and gold veining.
const marbleMap=()=>canvasMap(1024,(g,s)=>{
  g.fillStyle='#eee8de';g.fillRect(0,0,s,s);
  let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  for(let i=0;i<2600;i++){g.fillStyle=rnd()<.5?'#f7f3ec':'#e2dbcf';g.globalAlpha=.35;g.fillRect(rnd()*s,rnd()*s,2+rnd()*5,2+rnd()*5);}
  g.globalAlpha=1;
  const vein=(color,width,alpha,blur)=>{
    const x0=rnd()*s,y0=rnd()*s,dx=(rnd()-.5)*s*1.2,dy=(rnd()-.5)*s*1.2;
    for(const ox of [-s,0,s])for(const oy of [-s,0,s]){
      g.strokeStyle=color;g.lineWidth=width;g.globalAlpha=alpha;g.shadowColor=color;g.shadowBlur=blur;
      g.beginPath();g.moveTo(x0+ox,y0+oy);
      g.bezierCurveTo(x0+ox+dx*.3+(rnd()-.5)*90,y0+oy+dy*.2,x0+ox+dx*.7,y0+oy+dy*.8+(rnd()-.5)*90,x0+ox+dx,y0+oy+dy);g.stroke();
    }
  };
  for(let i=0;i<14;i++)vein('#8f877c',1.5+rnd()*3,.2,10);
  for(let i=0;i<7;i++)vein('#b48c46',1+rnd()*1.6,.4,5);
  g.shadowBlur=0;g.globalAlpha=1;g.strokeStyle='#c9b9a0';g.lineWidth=2;
  for(const p of [1,s/2])g.strokeRect(p,p,s-2*p+1,s-2*p+1);
},true);
// An inlaid compass rose: black and jade marble, gilded star and rings.
const medallionMap=()=>canvasMap(1024,(g,s)=>{
  const c=s/2;g.fillStyle='#eee8de';g.fillRect(0,0,s,s);
  const ring=(r,color,w)=>{g.strokeStyle=color;g.lineWidth=w;g.beginPath();g.arc(c,c,r,0,7);g.stroke();};
  g.fillStyle='#1b1a1c';g.beginPath();g.arc(c,c,500,0,7);g.fill();
  g.fillStyle='#e9e2d6';g.beginPath();g.arc(c,c,455,0,7);g.fill();
  g.fillStyle='#21483f';g.beginPath();g.arc(c,c,400,0,7);g.fill();
  for(const [r,w] of [[498,10],[458,6],[402,8],[150,6]])ring(r,'#d6b05a',w);
  for(let k=0;k<64;k++){const a=k/64*Math.PI*2;g.fillStyle=k%2?'#d6b05a':'#efe8dc';
    g.beginPath();g.arc(c+Math.cos(a)*478,c+Math.sin(a)*478,7,0,7);g.fill();}
  const star=(n,outer,inner,colors,rot=0)=>{
    for(let k=0;k<n*2;k++){
      const a0=rot+k*Math.PI/n,a1=rot+(k+1)*Math.PI/n,am=(a0+a1)/2;
      g.fillStyle=colors[k%colors.length];g.beginPath();g.moveTo(c,c);
      g.lineTo(c+Math.cos(a0)*(k%2?inner:outer),c+Math.sin(a0)*(k%2?inner:outer));
      g.lineTo(c+Math.cos(am)*(k%2?outer*.55:inner*.55),c+Math.sin(am)*(k%2?outer*.55:inner*.55));
      g.closePath();g.fill();
    }
  };
  star(16,370,150,['#d8b25a','#9c7a34']);
  star(8,395,120,['#f3ead9','#c9bba3'],Math.PI/16);
  star(4,400,90,['#e7c46c','#a8832f']);
  g.fillStyle='#1b1a1c';g.beginPath();g.arc(c,c,92,0,7);g.fill();ring(92,'#d6b05a',8);
  g.fillStyle='#d8b25a';g.font='bold 74px Georgia,serif';g.textAlign='center';g.textBaseline='middle';g.fillText('P',c,c+4);
});

export function palmaLobby({group,Batch,stoneMat,metalMat,litMat}){
  const lobby=new THREE.Group();lobby.name='Palma de Sal lobby';group.add(lobby);
  const solid=new Batch(),metal=new Batch(),glow=new Batch();
  const cube=new THREE.BoxGeometry(),disc=new THREE.CylinderGeometry(.5,.5,1,14),ball=new THREE.SphereGeometry(.5,6,4);
  const ring=new THREE.TorusGeometry(.5,.03,4,28).rotateX(Math.PI/2),drop=new THREE.OctahedronGeometry(.5);
  const box=(b,c,x,y,z,w,h,d,rx=0,ry=0)=>b.add(cube,c,x,y,z,w,h,d,rx,ry);
  const holes=[rect(-84.1,53.85,-82.1,55.85),rect(-81.3,53.85,-79.3,55.85),rect(-88.45,54,-85.05,62)];

  // Polished marble across the hall, black marble border and a gilded compass at the entry.
  const floor=resortLevels[0].decks.filter(r=>r.role==='hall'),fp=[],fu=[],fi=[];
  for(const r of floor){
    const k=fp.length/3,x0=r.x-r.w/2,x1=r.x+r.w/2,z0=r.z-r.d/2,z1=r.z+r.d/2;
    for(const [x,z] of [[x0,z0],[x1,z0],[x1,z1],[x0,z1]]){fp.push(x,hall+.006,z);fu.push(x/4,z/4);}
    fi.push(k,k+2,k+1,k,k+3,k+2);
  }
  const fg=new THREE.BufferGeometry();fg.setAttribute('position',new THREE.Float32BufferAttribute(fp,3));
  fg.setAttribute('uv',new THREE.Float32BufferAttribute(fu,2));fg.setIndex(fi);fg.computeVertexNormals();
  const marble=new THREE.Mesh(fg,new THREE.MeshStandardMaterial({map:marbleMap(),roughness:.18,metalness:.04}));
  marble.receiveShadow=true;marble.name='Lobby marble';lobby.add(marble);
  const medallion=new THREE.Mesh(new THREE.CircleGeometry(2.05,48).rotateX(-Math.PI/2),
    new THREE.MeshStandardMaterial({map:medallionMap(),roughness:.2,metalness:.12}));
  medallion.position.set(-71.4,hall+.009,44);medallion.receiveShadow=true;lobby.add(medallion);
  for(const r of fanDecks){
    const x0=r.x-r.w/2,x1=r.x+r.w/2,z0=r.z-r.d/2,z1=r.z+r.d/2;
    for(const [x,z,w,d] of [[r.x,z0+.3,r.w-.1,.42],[r.x,z1-.3,r.w-.1,.42],[x0+.3,r.z,.42,r.d-.1],[x1-.3,r.z,.42,r.d-.1]]){
      if(r===fanDecks[1] && x===x0+.3)continue; // vestibule opens into the hall here
      box(solid,blackMarble,x,hall+.012,z,w,.012,d);
    }
  }
  // Gilded runner lines lead from the doors into the aisle.
  for(const z of [43.25,44.75])box(metal,gold,-73.8,hall+.013,z,9.6,.006,.05);
  box(solid,crimson,-73.8,hall+.011,44,9.6,.008,1.45);

  // Coffered plaster ceiling with gilded mouldings and lit centres under every gallery.
  const cell=2.42;
  for(const r of fanDecks){
    const nx=Math.round(r.w/cell),nz=Math.round(r.d/cell),sx=r.w/nx,sz=r.d/nz,x0=r.x-r.w/2,z0=r.z-r.d/2;
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
      const x=x0+(i+.5)*sx,z=z0+(j+.5)*sz;
      if(inside(atriumVoid,x,z,.6) || holes.some(h=>inside(h,x,z,.4)) || (r===fanDecks[1] && x<-72.8 && z>38.1 && z<49.9))continue;
      box(solid,cream,x,ceiling-.06,z,sx,.12,sz);
      for(const s of [-1,1]){
        box(metal,gold,x+s*sx*.36,ceiling-.15,z,.06,.05,sz*.76);
        box(metal,gold,x,ceiling-.15,z+s*sz*.36,sx*.76,.05,.06);
      }
      box(glow,(i+j)%2?0xfff1d6:0xffe7c0,x,ceiling-.13,z,sx*.6,.02,sz*.6);
      metal.add(disc,gold,x,ceiling-.17,z,.24,.05,.24);
    }
  }
  // Gallery fronts: gilded balusters, marble fascia and a warm cove of light around the atrium.
  for(let n=1;n<5;n++){
    const y=resortLevels[n].y,v=atriumVoid;
    for(const s of [-1,1])for(const along of [true,false]){
      const len=along?v.w:v.d,x=along?v.x:v.x+s*v.w/2,z=along?v.z+s*v.d/2:v.z;
      const w=along?len:.1,d=along?.1:len,fx=along?0:-s*.03,fz=along?-s*.03:0;
      // Fascia faces the void; the cove sits just under the slab lip.
      box(solid,ivory,x+fx,y-.11,z+fz,along?len+.12:.05,.25,along?.05:len+.12);
      box(metal,gold,x+fx*2,y-.03,z+fz*2,along?len+.12:.03,.025,along?.03:len+.12);
      box(metal,gold,x+fx*2,y-.2,z+fz*2,along?len+.12:.03,.025,along?.03:len+.12);
      box(glow,0xffd79a,x-fx*3,y-.245,z-fz*3,along?len:.08,.025,along?.08:len);
      const count=Math.round(len/.3);
      for(let k=0;k<=count;k++){
        const u=(k/count-.5)*len,bx=x+(along?u:0),bz=z+(along?0:u);
        box(metal,gold,bx,y+.55,bz,.035,.86,.035);
        if(k%6===0)metal.add(ball,paleGold,bx,y+1.02,bz,.08,.08,.08);
      }
      box(solid,ivory,x,y+.06,z,w+.04,.12,d+.04);
    }
  }
  // Grand cascade chandelier filling the atrium, and a smaller twin over the entry.
  function chandelier(x,top,z,tiers,scale){
    metal.beam(gold,[x,top,z],[x,top-1.1*scale-(tiers.length-1)*1.5*scale,z],.06*scale);
    tiers.forEach((r,t)=>{
      const y=top-1.1*scale-t*1.5*scale,R=r*scale;
      metal.add(ring,gold,x,y,z,R*2,1.4,R*2);metal.add(ring,paleGold,x,y-.12*scale,z,R*2.08,1,R*2.08);
      for(const k of [0,1,2,3,4,5])metal.beam(0xbfa35f,[x+Math.cos(k*Math.PI/3)*R,y,z+Math.sin(k*Math.PI/3)*R],[x,y+1.1*scale,z],.012);
      const n=Math.round(R*13);
      for(let k=0;k<n;k++){
        const a=k/n*Math.PI*2,len=(.28+.22*((k+t)%3))*scale;
        glow.add(drop,k%4?0xfff6e4:0xffe3a8,x+Math.cos(a)*R,y-.08*scale-len/2,z+Math.sin(a)*R,.07*scale,len,.07*scale);
        if(k%2===0)glow.add(ball,0xfffaf0,x+Math.cos(a)*R*.9,y+.07*scale,z+Math.sin(a)*R*.9,.09*scale,.12*scale,.09*scale);
      }
    });
    const bottom=top-1.1*scale-tiers.length*1.5*scale;
    glow.add(drop,0xfff8ea,x,bottom-.2*scale,z,.42*scale,.9*scale,.42*scale);
    metal.add(ball,gold,x,bottom+.35*scale,z,.32*scale,.24*scale,.32*scale);
  }
  chandelier(-76.6,26.45,44,[1.2,2.0,2.7,3.1,2.5,1.6,.8],1);
  chandelier(-71.4,ceiling,44,[.8,1.15],.55); // keeps its lowest crystal above 4 m
  // Additive sheen: the chandeliers reflected in the polish below them.
  const sheen=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:'varying vec2 v;void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 v;void main(){float r=length(v);float a=pow(max(0.,1.-r),2.2);gl_FragColor=vec4(vec3(1.,.82,.55)*a*.34,1.);}'});
  const pools=[[-76.6,44,6.2],[-71.4,44,2.6]].map(([x,z,r])=>new THREE.PlaneGeometry(r*2,r*2).rotateX(-Math.PI/2).translate(x,hall+.03,z));
  const pp=[],pu=[],pi=[];
  for(const g of pools){const k=pp.length/3;pp.push(...g.attributes.position.array);pu.push(...g.attributes.uv.array);pi.push(...g.index.array.map(i=>i+k));g.dispose();}
  const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.Float32BufferAttribute(pp,3));
  pg.setAttribute('uv',new THREE.Float32BufferAttribute(pu,2));pg.setIndex(pi);
  const pool=new THREE.Mesh(pg,sheen);pool.renderOrder=2;pool.name='Chandelier sheen';lobby.add(pool);
  // South wall: marble wainscot, gilded pilasters with sconces, and two large oils.
  const wall=32.16;
  box(solid,0xe6ddcd,-77.95,hall+.6,wall+.03,7.9,1.2,.06);box(metal,gold,-77.95,hall+1.22,wall+.06,7.9,.05,.05);
  box(solid,blackMarble,-77.95,hall+.08,wall+.04,7.9,.16,.08);
  for(const x of [-81.55,-77.95,-74.35]){
    box(solid,ivory,x,(hall+ceiling)/2,wall+.08,.52,ceiling-hall,.16);
    for(let f=-2;f<=2;f++)box(solid,0xd9ccb3,x+f*.085,(hall+ceiling)/2,wall+.165,.03,ceiling-hall-.9,.02);
    box(metal,gold,x,ceiling-.32,wall+.12,.66,.24,.24);box(metal,gold,x,hall+.2,wall+.12,.62,.2,.22);
    metal.beam(gold,[x,3.9,wall+.17],[x,4.15,wall+.42],.04);
    glow.add(ball,0xffe2ad,x,4.32,wall+.44,.16,.24,.16);metal.add(disc,gold,x,4.16,wall+.44,.12,.04,.12);
  }
  const art=estateCollection(lobby,Batch,null,'palma');
  for(const [x,tile] of [[-79.75,art.harbor],[-76.15,art.botanical]])art.picture('palma',x,4.0-.8,wall+.05,2.7,2.0,1,tile);
  art.picture('palma',-86.4,3.7-.8,36.33,2.6,1.75,1,art.shell);
  art.picture('palma',-71.4,4.1-.8,35.63,2.2,1.5,1,art.compass);
  art.picture('palma',-71.4,4.1-.8,51.87,2.2,1.5,-1,art.abstract);
  art.finish();

  solid.mesh(lobby,stoneMat);metal.mesh(lobby,metalMat);glow.mesh(lobby,litMat,false);
  for(const g of [cube,disc,ball,ring,drop])g.dispose();

  // Grand-stair furnishing: a crimson runner with brass rods, gilded nosings and
  // brass balustrades along each flight. Added to the storey's furniture batch.
  function slope(batch,color,x,w,thick,ya,za,yb,zb){
    const pitch=Math.atan2(yb-ya,zb-za);
    batch.add(cube,color,x,(ya+yb)/2,(za+zb)/2,w,thick,Math.hypot(yb-ya,zb-za),-pitch);
  }
  function stairs(level,batch){
    const treads=level.parts.filter(p=>p.kind==='tread');if(!treads.length)return;
    const groups=new Map();
    for(const t of treads){const k=t.x.toFixed(2)+'|'+t.w.toFixed(2);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(t);}
    const widest=Math.max(...treads.map(t=>t.w));
    for(const flight of groups.values()){
      if(flight.length<3)continue; // landings
      flight.sort((a,b)=>a.z-b.z);
      const up=flight.at(-1).base>flight[0].base?1:-1,runner=flight[0].w*.58;
      {
        // A sloped ivory soffit closes the underside so each flight reads as one carved stair.
        const a=flight[0],b=flight.at(-1);
        slope(batch,ivory,a.x,a.w,.2,a.base+a.h-.28,a.z-up*a.d/2,b.base+b.h-.28,b.z+up*b.d/2);
      }
      for(const t of flight){
        const top=t.base+t.h,edge=t.z-up*t.d/2;
        batch.add(cube,crimson,t.x,top+.005,t.z,runner,.01,t.d);
        batch.add(cube,crimson,t.x,top-.09,edge-up*.006,runner,.18,.012);
        batch.add(cube,gold,t.x,top+.012,edge+up*.03,runner+.06,.014,.014);
        batch.add(cube,gold,t.x,top-.008,edge-up*.012,t.w,.024,.03);
      }
      // Balustrade on the open side of each flight (outer edges of the pair and the shared middle).
      const left=flight[0].x-flight[0].w/2,right=flight[0].x+flight[0].w/2;
      for(const ex of [left,right]){
        const a=flight[0],b=flight.at(-1),z0=a.z-up*a.d/2,z1=b.z+up*b.d/2,y0=a.base+a.h,y1=b.base+b.h;
        const inset=ex===left?.05:-.05,X=ex+inset;
        const rail=(y,w)=>slope(batch,gold,X,w,w,y0+y,z0,y1+y,z1);
        rail(.95,.06);rail(.12,.04);
        flight.forEach((t,i)=>{if(i%2)return;const top=t.base+t.h;batch.add(cube,gold,X,top+.53,t.z,.03,.84,.03);});
        if(Math.abs(flight[0].w-widest/2)<.01)batch.add(ball,paleGold,X,y0+1.02,z0,.11,.11,.11);
      }
    }
  }
  return {
    stairs,
    update(local){lobby.visible=Math.hypot(local.x+79,local.z-47)<75 && local.y<30;},
  };
}
