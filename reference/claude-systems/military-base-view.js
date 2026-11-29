import * as THREE from 'three';
import {militaryStructures,militaryFuelBund,militaryAprons,militaryServiceRoad} from './military-base-layout.js';
import {militaryRunway,militaryTaxiways,militaryHelipads,militaryAccessRoad,militaryHangars} from './military-island.js';
import {skyDarkness} from './road-lighting.js';

// The base's buildings, paving and night lighting. Everything merges into
// four meshes (solids, glazing, lamp lenses and fake light pools), so the
// whole compound costs four draw calls and adds no dynamic lights.
const G=.8;
const concrete=0x9d998d,stucco=0xb3a688,trim=0x857c69,roofTone=0x4b4e4a,steel=0x666b65,olive=0x58603f;
const lampWarm=0xffe8c2,lampWhite=0xf6f4ea,lampRed=0xff3b2e,lampGreen=0x4fe27a,lampBlue=0x4a86ff,lampAmber=0xffc54a;
const lit=0x56606a,dark=0x2c3338;

export function addMilitaryBase(base,Batch){
  const solids=new Batch(),glass=new Batch(),lamps=new Batch();
  const box=new THREE.BoxGeometry(),cyl=new THREE.CylinderGeometry(.5,.5,1,16),ball=new THREE.SphereGeometry(.5,24,14);
  const cone=new THREE.CylinderGeometry(.36,.5,1,12),oct=new THREE.CylinderGeometry(.5,.5,1,8);
  // Boxes are placed by their bottom face so heights read like the layout.
  const B=(t,x,y,z,w,h,d,ry=0)=>solids.add(box,t,x,G+y+h/2,z,w,h,d,0,ry,0);
  const C=(t,x,y,z,r,h,geo=cyl)=>solids.add(geo,t,x,G+y+h/2,z,r*2,h,r*2);
  const beam=(t,a,b,w)=>solids.beam(t,[a[0],G+a[1],a[2]],[b[0],G+b[1],b[2]],w);
  const pane=(lights,x,y,z,w,h,d)=>glass.add(box,lights?lit:dark,x,G+y+h/2,z,w,h,d);
  const lamp=(t,x,y,z,w=.22,h=.14,d=w)=>lamps.add(box,t,x,G+y+h/2,z,w,h,d);
  const pools=[];
  const pool=(x,z,r)=>pools.push([x,z,r]);
  // A stable pseudo-random pattern decides which rooms are lit at night.
  const roomLit=(x,y,z)=>{const n=Math.sin(x*12.9898+y*78.233+z*37.719)*43758.5453;return n-Math.floor(n)>.38;};

  paving({B,lamp});

  for(const s of militaryStructures){
    const {kind,x,z,w,d,h}=s;
    if(kind==='barracks')barracks(s);
    else if(kind==='headquarters')headquarters(s);
    else if(kind==='tower')controlTower(s);
    else if(kind==='watchtower')watchtower(s);
    else if(kind==='gatehouse')gatehouse(s);
    else if(kind==='pier')B(0x8e8b80,x,0,z,w,h,d);
    else if(kind==='gantry'){
      B(0x39403a,x,s.bottom,z,w,h-s.bottom,d);
      for(const side of [-1,1]){
        B(0x2d4a35,x+side*(w/2+.03),s.bottom+.1,z,.06,.8,d-1.4);
        // A plain white star badge on each face of the sign.
        for(let i=0;i<5;i++){
          const a=i*Math.PI*2/5;
          solids.add(box,0xf1efe6,x+side*(w/2+.07),G+s.bottom+.5,z,.02,.42,.1,a,0,0);
        }
        for(const dz of [-5.2,5.2])B(0xe8e4d6,x+side*(w/2+.07),s.bottom+.32,z+dz,.02,.36,3.4);
      }
      for(const dz of [-6,-2,2,6])lamp(lampWarm,x,s.bottom-.08,z+dz,.5,.06,.24);
    }else if(kind==='sandbags')sandbags(s);
    else if(kind==='pole' && s.id==='flagpole')flagpole(s);
    else if(kind==='pole')windsock(s);
    else if(kind==='post')B(steel,x,0,z,w,h,d);
    else if(kind==='carport')carport(s);
    else if(kind==='container')container(s);
    else if(kind==='tank')fuelTank(s);
    else if(kind==='radome'){
      B(0x96958d,x,0,z,w,2,d);
      C(0xe9e7df,x,1.3,z,3.2,6.4,ball);
      lamp(lampRed,x,h-.12,z,.25,.18);
    }else if(kind==='shed')commsShed(s);
    else if(kind==='mast')radioMast(s);
    else if(kind==='floodlight')floodlight(s);
  }
  fuelBund();
  // Work lights over each hangar mouth spill onto the taxiway apron at night.
  for(const hangar of militaryHangars){
    const mouth=hangar.x-hangar.w/2;
    for(const dz of [-7,0,7]){
      B(0x3d403d,mouth-.35,5.35,hangar.z+dz,.7,.25,.6);
      lamp(lampWhite,mouth-.4,5.27,hangar.z+dz,.5,.06,.44);
    }
    pool(mouth-4,hangar.z,10);
  }
  gateApproach();
  runwayLights();

  function barracks({x,z,w,d,h}){
    const floor=(h-.4)/2;
    B(0x7a776d,x,0,z,w+.5,.35,d+.5);
    B(stucco,x,.35,z,w,h-.35,d);
    B(trim,x,floor+.1,z,w+.14,.2,d+.14);
    B(trim,x,h-.05,z,w+.24,.35,d+.24);
    B(roofTone,x,h+.02,z,w-.3,.1,d-.3);
    for(let n=0;n<3;n++)B(0x9a9c97,x+(n%2?1.6:-1.6),h+.12,z-d/2+4+n*6,1.7,1,1.3);
    for(const side of [-1,1]){
      const fx=x+side*(w/2+.02);
      for(let level=0;level<2;level++)for(let k=0;k<7;k++){
        const wz=z-d/2+1.9+k*2.7,wy=.35+level*floor+1.05;
        if(level===0 && k===3 && side<0)continue;
        pane(roomLit(fx,level,wz),fx,wy,wz,.08,1.35,1.5);
        B(0x7f7666,fx+side*.03,wy-.12,wz,.12,.1,1.75);
      }
      // End-wall stair windows.
      pane(true,x,.35+floor+.9,z+side*(d/2+.02),1.1,1.9,.08);
    }
    // Entrance canopy and door on the west face, facing the helipads.
    B(0x33383a,x-w/2-.03,.35,z,.08,2.3,1.8);
    B(0x6f6a5e,x-w/2-1,2.75,z,2.1,.18,3.2);
    lamp(lampWarm,x-w/2-1,2.6,z,.3,.06,.3);
    pool(x-w/2-1.6,z,4.5);
    B(0x7a776d,x-w/2-.9,0,z,1.8,.2,2.6);
  }
  function headquarters({x,z,w,d,h}){
    B(0x77746a,x,0,z,w+.6,.4,d+.6);
    B(0xc0b597,x,.4,z,w,h-.4,d);
    B(trim,x,h-.1,z,w+.3,.45,d+.3);
    B(roofTone,x,h+.05,z,w-.3,.1,d-.3);
    for(const side of [-1,1]){
      const fz=z+side*(d/2+.02);
      for(let k=0;k<8;k++){
        const wx=x-w/2+1.6+k*2.25;
        if(side<0 && (k===3||k===4))continue;
        pane(roomLit(wx,0,fz),wx,1.5,fz,1.6,1.9,.08);
      }
    }
    // Columned portico facing the parade ground and flag.
    const fz=z-d/2;
    B(0x2e3436,x,.4,fz-.03,2.6,2.5,.08);
    B(0xd7d0bb,x,3.3,fz-1.7,6,.4,3.6);
    for(const dx of [-2.6,-.9,.9,2.6])C(0xd7d0bb,x+dx,.12,fz-3.2,.18,3.18);
    B(0x8d897e,x,0,fz-1.7,6.4,.12,3.8);
    lamp(lampWarm,x,3.15,fz-1.7,.4,.06,.4);
    pool(x,fz-3,6);
    // Painted parade ground in front of the building.
    B(0x8f8f88,x,0,fz-9,16,.03,10);
  }
  function controlTower({x,z,w,d,h}){
    B(0x9c968a,x,0,z,w,3,d);
    B(0xb4ae9f,x,3,z,4,6.2,4);
    for(const y of [4.2,6.6])pane(true,x-2.03,y,z,.06,1.2,.9);
    B(0x8b867a,x,9.2,z,6.6,.4,6.6);
    pane(true,x,9.6,z,6,2.3,6);
    for(const dx of [-3,3])for(const dz of [-3,3])B(0x2f3333,x+dx,9.6,z+dz,.14,2.3,.14);
    B(0x3e4140,x,11.9,z,6.8,.35,6.8);
    B(0x5b5f5c,x+1.4,12.25,z+1,1.1,.6,.9);
    beam(0x2f3333,[x-1.6,12.25,z-1.6],[x-1.6,15,z-1.6],.08);
    lamp(lampRed,x-1.6,15,z-1.6,.24,.2);
    B(0x33383a,x+2.03,0,z,.08,2.3,1.2);
    pool(x+2.8,z,5);
  }
  function watchtower({x,z,h}){
    const deck=5.6,half=1.3;
    for(const sx of [-1,1])for(const sz of [-1,1])
      beam(0x5d5f52,[x+sx*1.5,0,z+sz*1.5],[x+sx*half,deck,z+sz*half],.18);
    for(const [ax,az,bx,bz] of [[-1,-1,1,-1],[1,-1,1,1],[1,1,-1,1],[-1,1,-1,-1]])for(const [y0,y1] of [[.4,3],[3,deck-.2]]){
      const f0=1.5-(1.5-half)*y0/deck,f1=1.5-(1.5-half)*y1/deck;
      beam(0x666a5c,[x+ax*f0,y0,z+az*f0],[x+bx*f1,y1,z+bz*f1],.07);
      beam(0x666a5c,[x+bx*f0,y0,z+bz*f0],[x+ax*f1,y1,z+az*f1],.07);
    }
    for(let y=.4;y<deck;y+=.42)B(0x4c4e45,x+half+.32,y,z,.06,.05,.62);
    for(const dz of [-.32,.32])beam(0x4c4e45,[x+1.72,0,z+dz],[x+half+.3,deck,z+dz],.06);
    B(0x6b6853,x,deck,z,3.4,.25,3.4);
    B(olive,x,deck+.25,z,3,1.1,3);
    pane(true,x,deck+1.35,z,2.9,1.2,2.9);
    for(const sx of [-1,1])for(const sz of [-1,1])B(0x47493d,x+sx*1.42,deck+1.35,z+sz*1.42,.14,1.2,.14);
    B(0x3e403a,x,h-.3,z,3.7,.25,3.7);
    C(0x2d302d,x+1.1,h-.05,z+1.1,.2,.32);
    lamp(lampWhite,x+1.1,h+.27,z+1.1,.3,.08,.3);
    pool(x,z,6);
  }
  function gatehouse({x,z,w,d,h}){
    B(0x7d7a70,x,0,z,w+.3,.2,d+.3);
    B(0xcac2ad,x,.2,z,w,h-.2,d);
    pane(true,x,1.25,z,w+.04,1.05,d+.04);
    B(0x3c403d,x,h,z,w+1.2,.25,d+1.2);
    B(trim,x,h+.25,z,w+1.3,.12,d+1.3);
    lamp(lampWarm,x,h-.08,z+d/2+.35,.4,.06,.3);
    pool(x,z+3,4.5);
  }
  function sandbags({x,z,w,d,h}){
    const bag=0x9b8a63,bag2=0x8a7a56;
    for(let layer=0;layer*.24<h;layer++){
      const y=layer*.24,offset=layer%2?.28:0;
      for(let t=-w/2+.3+offset;t<w/2-.2;t+=.56)for(const side of [-1,1])
        solids.add(box,(layer+Math.round(t*2))%2?bag:bag2,x+t,G+y+.12,z+side*(d/2-.18),.54,.24,.36);
      for(let t=-d/2+.6+offset;t<d/2-.5;t+=.56)
        solids.add(box,(layer+Math.round(t*2))%2?bag2:bag,x+w/2-.18,G+y+.12,z+t,.36,.24,.54);
    }
  }
  function flagpole({x,z,h}){
    B(0x8d8a80,x,0,z,1.4,.3,1.4);
    C(0xe7e5df,x,.3,z,.07,h-.3);
    C(0xc8a24a,x,h,z,.12,.22,ball);
    const fx=x+.95,fy=h-1.1,fw=1.8,fh=1.05,stripe=fh/7;
    for(let i=0;i<7;i++)B(i%2?0xf2f0ea:0xb3262f,fx,fy-fh/2+i*stripe,z,fw,stripe,.02);
    B(0x2b3b6e,fx-fw/4-.01,fy,z,fw/2,fh/2+.01,.03);
  }
  function windsock({x,z,h}){
    C(0xe9e6dd,x,0,z,.06,h);
    // Frustum segments trail west and droop slightly in the sea breeze.
    for(let i=0;i<4;i++){
      const r=.34-.06*i;
      solids.add(cone,i%2?0xf3efe6:0xe86a1f,x-.35-i*.62,G+h-.12-i*.08,z,r*2,.62,r*2,0,0,Math.PI/2-.13);
    }
    lamp(lampRed,x,h+.05,z,.16,.12);
  }
  function carport({x,z,w,d,bottom}){
    B(0x737870,x,bottom,z,w,.14,d);
    for(let t=-w/2+.4;t<w/2;t+=.8)B(0x80857c,x+t,bottom+.14,z,.1,.06,d);
    for(const dz of [-d/2+.2,d/2-.2])B(steel,x,bottom-.32,z+dz,w,.32,.22);
    for(const [dx,cz] of [[-4,-1],[4,-1]]){
      lamp(lampWhite,x+dx,bottom-.1,z+cz,1.2,.06,.2);
      // Oil-stained bays under each Humvee.
      B(0x6a6b65,x+dx,.05,z,3,.006,5.6);
    }
    for(const dx of [-8.4,0,8.4])B(0xd9c25a,x+dx,.05,z,.14,.008,9.6);
    pool(x,z,8);
  }
  function container({x,z,w,d,h,bottom=0,tint}){
    const y=bottom,hh=h-bottom;
    B(tint,x,y,z,w,hh,d);
    const rib=new THREE.Color(tint).multiplyScalar(1.18).getHex();
    for(let t=-d/2+.35;t<d/2-.2;t+=.42)for(const side of [-1,1])B(rib,x+side*(w/2+.02),y+.15,z+t,.05,hh-.3,.16);
    for(const side of [-1,1]){
      B(rib,x,y+.12,z+side*(d/2+.02),w-.1,hh-.24,.04);
      for(const dx of [-.55,-.2,.2,.55])B(0x2f3230,x+dx,y+.2,z+side*(d/2+.05),.05,hh-.4,.05);
    }
  }
  function fuelTank({x,z,w,h}){
    const r=w/2-.15;
    C(0x8f8d86,x,0,z,r+.25,.3);
    C(0xd2d4c9,x,.3,z,r,h-.9);
    C(0xa63b2f,x,h-1.3,z,r+.02,.35);
    solids.add(ball,0xc9cbc0,x,G+h-.6,z,r*2,.9,r*2);
    for(let y=.6;y<h-.6;y+=.4)B(0x5b5e5a,x+r+.12,y,z,.05,.05,.55);
    lamp(lampRed,x,h-.12,z,.18,.12);
  }
  function fuelBund(){
    const {west,east,north,south,h}=militaryFuelBund;
    B(0x9a978c,(west+east)/2,0,north,east-west,h,.3);
    B(0x9a978c,(west+east)/2,0,south,east-west,h,.3);
    B(0x9a978c,west,0,(north+south)/2,.3,h,south-north);
    B(0x9a978c,east,0,(north+south)/2,.3,h,south-north);
    B(0x7b7a72,(west+east)/2,0,(north+south)/2,east-west-.3,.02,south-north-.3);
    for(const y of [1,1.6])beam(0x8d8f88,[-151,y,-264],[-144,y,-264],.16);
    beam(0x8d8f88,[-147.5,0,-264],[-147.5,1.6,-264],.16);
    beam(0x8d8f88,[-147.5,1.6,-264],[-147.5,1.6,-258],.16);
  }
  function commsShed({x,z,w,d,h}){
    B(0x7c796f,x,0,z,w+.3,.2,d+.3);
    B(0xa9a593,x,.2,z,w,h-.2,d);
    B(0x4a4d4a,x,h,z,w+.3,.15,d+.3);
    B(0x33383a,x-w/2-.02,.2,z,.06,2.1,1);
    B(0x9a9c97,x+w/2+.5,0,z,.9,1.1,1.4);
    lamp(lampWarm,x-w/2-.15,2.45,z,.24,.08,.3);
    for(const [dx,dz,tilt] of [[-1,-.8,.7],[1.2,.9,.55]]){
      B(steel,x+dx,h+.15,z+dz,.14,.7,.14);
      solids.add(cyl,0xe4e2da,x+dx,G+h+1.05,z+dz,1.4,.08,1.4,tilt,.6,0);
    }
    // Cable tray across to the mast.
    beam(steel,[x-1,2.6,z-d/2],[x-2.8,2.6,-293],.18);
  }
  function radioMast({x,z,h}){
    const legs=[0,1,2].map(i=>{const a=i*Math.PI*2/3+.3;return [Math.cos(a),Math.sin(a)];});
    B(0x8e8b80,x,0,z,2.4,.45,2.4);
    const at=(y,[cx,sz])=>{const r=1-.62*y/h;return [x+cx*r,y,z+sz*r];};
    for(let y=0;y<h;y+=2){
      const band=Math.floor(y/4)%2?0xf0eee6:0xc9472f,y2=Math.min(h,y+2);
      for(let i=0;i<3;i++){
        const a=legs[i],b=legs[(i+1)%3];
        beam(band,at(y,a),at(y2,a),.09);
        beam(0x9a9d98,at(y2,a),at(y2,b),.045);
        beam(0x9a9d98,at(y,a),at(y2,b),.04);
      }
    }
    beam(0xc9472f,[x,h,z],[x,h+2.2,z],.08);
    lamp(lampRed,x,h+2.2,z,.3,.24);
    lamp(lampRed,x+.6,h*.5,z+.2,.24,.18);
  }
  function floodlight({x,z,h}){
    B(0x8a877d,x,0,z,.8,.35,.8);
    C(0x6d716c,x,.35,z,.13,h-.35);
    B(0x4f534f,x,h,z,1.9,.14,.16);
    for(const dx of [-.7,.7]){
      B(0x3d403d,x+dx,h-.35,z,.5,.35,.42);
      lamp(lampWhite,x+dx,h-.42,z,.42,.06,.34);
    }
    pool(x,z,9.5);
  }
  function gateApproach(){
    const road=militaryAccessRoad,mid=(road.north+road.south)/2;
    // Boom gates stand raised, one per lane, so traffic and players pass freely.
    for(const [pz,dir] of [[road.north-.55,1],[road.south+.55,-1]]){
      const px=-145.5;
      B(0x3b3f3c,px,0,pz,.5,1.1,.5);
      B(0xd8c04a,px,1.1,pz,.42,.2,.42);
      const len=4.4,tilt=.22;
      for(let i=0;i<8;i++){
        const a=i/8*len,b=(i+1)/8*len;
        beam(i%2?0xf2efe6:0xc9312a,[px+Math.sin(tilt)*a,1.25+Math.cos(tilt)*a,pz+dir*.05],[px+Math.sin(tilt)*b,1.25+Math.cos(tilt)*b,pz+dir*.05],.12);
      }
      lamp(lampRed,px,1.35,pz-dir*.3,.16,.16,.08);
    }
    // Stop sign beside the inbound lane.
    C(0x8a8d88,-140,0,road.south+1.1,.04,2.2);
    solids.add(oct,0xc32a24,-139.97,G+2.25,road.south+1.1,.75,.04,.75,0,0,Math.PI/2);
    solids.add(oct,0xf2efe6,-140.01,G+2.25,road.south+1.1,.82,.03,.82,0,0,Math.PI/2);
    // Lane markings along the base road.
    B(0xf2efe6,-146.5,.05,mid+2.5,.4,.006,4.6);
    for(let x=road.west+2;x<road.east-2;x+=6)B(0xd8b648,x,.05,mid,3,.006,.15);
    for(const z of [road.north+.35,road.south-.35])B(0xeeeae0,(road.west+road.east)/2,.05,z,road.east-road.west-1,.006,.12);
  }
  function runwayLights(){
    const r=militaryRunway;
    for(let z=r.north+3;z<=r.south-3;z+=10)for(const x of [r.west-.5,r.east+.5]){
      B(0x2e302e,x,0,z,.14,.16,.14);
      lamp(lampAmber,x,.16,z,.24,.1);
    }
    for(let x=r.west+1;x<r.east;x+=1.6){
      lamp(lampGreen,x,0,r.south+.45,.24,.1);
      lamp(lampRed,x,0,r.north-.45,.24,.1);
    }
    for(const t of militaryTaxiways){
      for(let x=t.west+2;x<t.east;x+=5)for(const z of [t.north-.35,t.south+.35])lamp(lampBlue,x,0,z,.2,.14);
      B(0xd9b648,(t.west+t.east)/2,.051,(t.north+t.south)/2,t.east-t.west,.004,.18);
      for(const dz of [-.35,.35])B(0xd9b648,t.west+1.4,.051,(t.north+t.south)/2+dz*(t.south-t.north)/1.2,.2,.004,(t.south-t.north)*.3);
    }
    for(const pad of militaryHelipads)for(let i=0;i<10;i++){
      const a=i/10*Math.PI*2;
      lamp(lampAmber,pad.x+Math.cos(a)*(pad.r+.35),.06,pad.z+Math.sin(a)*(pad.r+.35),.22,.12);
    }
  }

  const solidMesh=solids.mesh(base,new THREE.MeshLambertMaterial({vertexColors:true}));
  solidMesh.name='Military base structures';solidMesh.userData.impactSurface='solid';
  const glassMaterial=new THREE.MeshLambertMaterial({vertexColors:true,emissive:0xffc77e,emissiveIntensity:0});
  glassMaterial.onBeforeCompile=shader=>{
    // Brighter vertex tint marks a lit room; dark panes stay dark at night.
    shader.fragmentShader=shader.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;',
      'vec3 totalEmissiveRadiance = emissive * step(.05, vColor.r);');
  };
  const glassMesh=glass.mesh(base,glassMaterial,false);glassMesh.name='Military base windows';
  glassMesh.userData.impactSurface='glass';
  const lampMaterial=new THREE.MeshBasicMaterial({vertexColors:true});
  const lampMesh=lamps.mesh(base,lampMaterial,false);lampMesh.name='Military base lamps';

  const positions=[],uvs=[],index=[];
  for(const [x,z,r] of pools){
    const i=positions.length/3;
    positions.push(x-r,G+.09,z-r,x+r,G+.09,z-r,x-r,G+.09,z+r,x+r,G+.09,z+r);
    uvs.push(0,0,1,0,0,1,1,1);index.push(i,i+2,i+1,i+1,i+2,i+3);
  }
  const poolGeometry=new THREE.BufferGeometry();
  poolGeometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  poolGeometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  poolGeometry.setIndex(index);
  const poolMaterial=new THREE.MeshBasicMaterial({map:poolTexture(),color:0xffe2b0,transparent:true,opacity:0,
    blending:THREE.AdditiveBlending,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  const poolMesh=new THREE.Mesh(poolGeometry,poolMaterial);poolMesh.name='Military base light pools';
  poolMesh.renderOrder=2;poolMesh.visible=false;base.add(poolMesh);
  [box,cyl,ball,cone,oct].forEach(g=>g.dispose());

  let last=-1;
  return ()=>{
    const d=skyDarkness.value;
    if(Math.abs(d-last)<.004)return;last=d;
    glassMaterial.emissiveIntensity=1.25*d;
    lampMaterial.color.setScalar(.42+1.9*d);
    poolMaterial.opacity=.42*d;poolMesh.visible=d>.05;
  };
}

function paving({B}){
  for(const a of militaryAprons){
    const w=a.east-a.west,d=a.south-a.north,x=(a.west+a.east)/2,z=(a.north+a.south)/2;
    B(a.tint,x,.005,z,w,.03,d);
    const joint=new THREE.Color(a.tint).multiplyScalar(.82).getHex();
    for(let t=a.west+6;t<a.east-1;t+=6)B(joint,t,.036,z,.07,.003,d);
    for(let t=a.north+6;t<a.south-1;t+=6)B(joint,x,.036,t,w,.003,.07);
  }
  const r=militaryServiceRoad;
  B(0x4c5250,(r.west+r.east)/2,.012,(r.north+r.south)/2,r.east-r.west,.034,r.south-r.north);
  for(let z=r.north+3;z<r.south-2;z+=6)B(0xd8b648,(r.west+r.east)/2,.047,z,.14,.004,2.6);
}

function poolTexture(){
  if(typeof document==='undefined')return null;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
  const ctx=canvas.getContext('2d'),g=ctx.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.45,'rgba(255,255,255,.45)');g.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}
