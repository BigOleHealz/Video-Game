import * as THREE from 'three';
import {skyDarkness} from './road-lighting.js';
import {upperSole,cabinTop,mainSole} from './solana-interior.js';
import {yachtHalfBeam,yachtSections,yachtDeckY} from './yacht-layout.js';

// Visual-only dressing for the Solana. Nothing here feeds collision: the deck,
// cabin and rail shapes stay in yacht-layout.js and solana-interior.js.
// Everything merges into a handful of batches so the yacht costs a few extra
// draw calls, and small props drop out beyond detailRange.
const white=0xf4f2ea,shadowGap=0x1d262a,navy=0x14283a,champagne=0xc8a96b,chrome=0xc9d2d6,
  cushion=0xefe8d8,sand=0xd9cdb4,teakDark=0x8a5f3c,aqua=0x3fb3c2,olive=0x56703f,pot=0x2b2f30;
const detailRange=150;

function lettering(lines,{width=1024,height=192,color='#d9bd7c',shadow='rgba(0,0,0,.35)'}={}){
  const c=document.createElement('canvas');c.width=width;c.height=height;const g=c.getContext('2d');
  g.textAlign='center';g.textBaseline='middle';
  for(const [text,font,y] of lines){
    g.font=font;g.fillStyle=shadow;g.fillText(text,width/2+2,y+3);
    g.fillStyle=color;g.fillText(text,width/2,y);
  }
  const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
  return new THREE.MeshStandardMaterial({map,transparent:true,depthWrite:false,roughness:.45,metalness:.15,emissive:0x2a2010,
    polygonOffset:true,polygonOffsetFactor:-2});
}

export function dressSolana(root,Batch,wood){
  const box=new THREE.BoxGeometry(),ball=new THREE.SphereGeometry(1,14,9);
  const can=new THREE.CylinderGeometry(1,1,1,20),cone=new THREE.ConeGeometry(1,1,16);
  const trim=new Batch(),detail=new Batch(),shine=new Batch(),glow=new Batch(),screen=new Batch();
  const slab=(b,c,x,y,z,w,h,d,rx=0,ry=0,rz=0)=>b.add(box,c,x,y,z,w,h,d,rx,ry,rz);

  // Deep eyebrow overhangs give the boxy decks a swept, shaded profile. Each
  // is a white slab with a dark shadow gap and a raked forward visor.
  // inner is the existing roof slab {half,fore,aft}; only the ring outside
  // it is added, so cabin ceilings and their lights stay as they were.
  function eyebrow(half,fore,aft,top,depth,inner){
    const y=top-depth/2,mid=(fore+aft)/2,side=half-inner.half;
    for(const s of [-1,1]){
      slab(trim,white,s*(inner.half+side/2),y,mid,side,depth,aft-fore);
      slab(trim,shadowGap,s*(half-.1),top-depth-.012,mid,.12,.025,aft-fore-.16);
      slab(trim,white,s*(half-.04),top-depth-.07,mid,.08,.14,aft-fore);
      glow.add(box,0xffe2b0,s*(half-.22),top-depth-.004,mid,.04,.012,aft-fore-.5);
    }
    slab(trim,white,0,y,(fore+inner.fore)/2,2*inner.half,depth,inner.fore-fore);
    slab(trim,white,0,y,(aft+inner.aft)/2,2*inner.half,depth,aft-inner.aft);
    // Raked visor: a forward-leaning prow that sweeps past the glass.
    slab(trim,white,0,top-depth*.6,fore-.42,2*half-.5,depth*1.1,.9,-.34);
    slab(trim,shadowGap,0,top-depth*1.25,fore-.18,2*half-.6,.03,.5,-.34);
    glow.add(box,0xffe2b0,0,top-depth-.004,aft-.12,2*half-.4,.012,.04);
  }
  eyebrow(4.72,-12.55,1.85,upperSole-.02,.22,{half:4.2,fore:-12,aft:1});
  eyebrow(4.0,-10.75,.05,cabinTop-.02,.2,{half:3.57,fore:-10.2,aft:-.7});

  // Dark structural mullions read as a continuous smoked glass band.
  for(const s of [-1,1]){
    slab(trim,shadowGap,s*4.05,mainSole+.73,-5.5,.05,.06,12.6);
    slab(trim,shadowGap,s*3.45,upperSole+.73,-5.45,.05,.06,9.1);
  }

  // Sun deck: teak sole, glass bulwark, spa pool forward and sun pads aft.
  const sunTop=cabinTop+.006;
  const sun=new THREE.Mesh(new THREE.PlaneGeometry(6.9,9.3).rotateX(-Math.PI/2),wood);
  {const uv=sun.geometry.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*6.9/2.8,uv.getY(i)*9.3/5.8);}
  sun.position.set(0,sunTop,-5.45);sun.receiveShadow=true;root.add(sun);
  for(const s of [-1,1]){
    slab(screen,0x2f4a52,s*3.62,cabinTop+.5,-5.45,.035,.82,9.0);
    shine.beam(chrome,[s*3.62,cabinTop+.93,-9.95],[s*3.62,cabinTop+.93,-.95],.05);
    for(let z=-9.9;z<=-.9;z+=1.5)shine.beam(chrome,[s*3.62,cabinTop,z],[s*3.62,cabinTop+.93,z],.035);
  }
  detail.add(can,teakDark,0,cabinTop+.27,-8.75,1.32,.52,1.32);
  detail.add(can,white,0,cabinTop+.545,-8.75,1.28,.03,1.28);
  detail.add(can,aqua,0,cabinTop+.5,-8.75,1.06,.03,1.06);
  glow.add(can,0x5fe4ff,0,cabinTop+.518,-8.75,1.0,.01,1.0);
  for(const x of [-1.55,1.55]){
    slab(detail,teakDark,x,cabinTop+.09,-2.0,1.75,.16,2.0);
    slab(detail,cushion,x,cabinTop+.24,-2.0,1.7,.15,1.95);
    slab(detail,sand,x,cabinTop+.32,-2.9,1.7,.14,.3,-.5);
    for(const dx of [-.42,.42])detail.add(ball,x>0?navy:champagne,x+dx,cabinTop+.42,-2.72,.26,.13,.12,-.4);
  }

  // Hull: a champagne cove line with night cove lights, long smoked hull
  // windows over the guest suite and polished anchors in their pockets.
  const stations=[...new Set([...yachtSections.map(([z])=>z),-16,-12,-6,0,6])].filter(z=>z>=-18 && z<=18.5).sort((a,b)=>a-b);
  for(const s of [-1,1]){
    for(let i=1;i<stations.length;i++){
      const a=stations[i-1],b=stations[i];
      shine.beam(champagne,[s*(yachtHalfBeam(a)*1.003+.012),1.76,a],[s*(yachtHalfBeam(b)*1.003+.012),1.76,b],.05,.05);
      glow.beam(0xffe8c4,[s*(yachtHalfBeam(a)*1.003+.03),1.70,a],[s*(yachtHalfBeam(b)*1.003+.03),1.70,b],.02,.02);
    }
    for(const [a,b] of [[-8.6,-4.4],[-3.2,.9]]){
      const pts=[a,(a+b)/2,b];
      for(let i=1;i<3;i++){
        const z0=pts[i-1],z1=pts[i];
        trim.beam(0x0b151b,[s*(yachtHalfBeam(z0)*.985+.03),.98,z0],[s*(yachtHalfBeam(z1)*.985+.03),.98,z1],.30,.03);
        shine.beam(chrome,[s*(yachtHalfBeam(z0)*.985+.05),1.14,z0],[s*(yachtHalfBeam(z1)*.985+.05),1.14,z1],.018,.018);
      }
    }
    const w=yachtHalfBeam(-15.8)*.99;
    shine.beam(chrome,[s*(w+.06),1.70,-15.95],[s*(w+.08),1.30,-15.75],.06);
    shine.beam(chrome,[s*(w+.08),1.30,-16.05],[s*(w+.08),1.33,-15.45],.07);
  }

  // Foredeck: twin windlasses, chain pipes and polished cleats along the sheer.
  for(const s of [-1,1]){
    detail.add(can,0x2a3438,s*1.05,yachtDeckY+.06,-18.2,.42,.12,.42);
    shine.add(can,chrome,s*1.05,yachtDeckY+.22,-18.2,.2,.24,.2);
    shine.add(can,chrome,s*1.05,yachtDeckY+.35,-18.2,.26,.04,.26);
    for(const z of [-16.5,-8,2,13.8]){
      const x=s*(yachtHalfBeam(z)-.42);
      shine.add(box,chrome,x,yachtDeckY+.06,z,.07,.06,.34);
      shine.add(box,chrome,x,yachtDeckY+.11,z,.09,.035,.46);
    }
  }

  // Aft terraces: chaise loungers and a parasol either side of the stair.
  for(const s of [-1,1]){
    for(const x of [3.0,4.2]){
      const X=s*x,z=16.85;
      slab(detail,teakDark,X,yachtDeckY+.17,z,.72,.08,1.9);
      for(const dz of [-.8,.8])for(const dx of [-.3,.3])slab(detail,teakDark,X+dx,yachtDeckY+.07,z+dz,.05,.14,.05);
      slab(detail,cushion,X,yachtDeckY+.27,z+.18,.68,.11,1.5);
      slab(detail,cushion,X,yachtDeckY+.45,z-.72,.68,.1,.6,-.75);
      detail.add(ball,s>0?navy:champagne,X,yachtDeckY+.58,z-.82,.22,.09,.12,-.75);
    }
    const px=s*3.6,pz=18.15;
    detail.add(can,0x31393b,px,yachtDeckY+.03,pz,.28,.06,.28);
    shine.beam(chrome,[px,yachtDeckY,pz],[px,yachtDeckY+2.3,pz],.045);
    detail.add(cone,0xf1ead9,px,yachtDeckY+2.42,pz,1.35,.42,1.35);
    detail.add(can,white,s*3.6,yachtDeckY+.33,15.7,.24,.6,.24);
  }
  // Swim platform: teak steps get a stainless grab bar and underwater lights.
  for(const s of [-1,1]){
    shine.beam(chrome,[s*3.7,.30,20.85],[s*3.7,.95,20.85],.04);
    shine.beam(chrome,[s*3.7,.95,20.85],[s*3.7,.95,20.2],.04);
  }

  // Salon dressing: a walnut dining table for six, potted olive trees and a
  // flower bowl. These are props only, set clear of the doors and stairs.
  const walnut=0x5a3b26,linen=0xe9e1cf;
  slab(detail,walnut,2.62,mainSole+.76,-9.3,1.0,.06,2.1);
  detail.add(can,0x8f7650,2.62,mainSole+.37,-9.3,.16,.74,.16);
  slab(detail,0x8f7650,2.62,mainSole+.02,-9.3,.7,.04,1.2);
  for(const x of [1.86,3.38])for(const z of [-10.0,-9.3,-8.6]){
    const s=x<2.62?-1:1;
    slab(detail,linen,x,mainSole+.46,z,.46,.08,.46);
    slab(detail,linen,x+s*.21,mainSole+.75,z,.07,.56,.44);
    slab(detail,walnut,x,mainSole+.21,z,.36,.42,.36);
  }
  for(const z of [-9.65,-8.95])detail.add(can,0xf6efe0,2.62,mainSole+.8,z,.12,.015,.12);
  detail.add(ball,0xe7e4dc,2.62,mainSole+.86,-9.3,.13,.09,.13);
  for(const [dx,dz,c] of [[0,0,0xe9b8c2],[.07,.05,0xf3efe6],[-.06,.05,0xd98aa0],[.03,-.07,0xf3efe6]])
    detail.add(ball,c,2.62+dx,mainSole+.97,-9.3+dz,.06,.05,.06);
  for(const [x,floor,z] of [[3.52,mainSole,.42],[-3.5,mainSole,.42],[2.95,upperSole,-1.38]]){
    detail.add(can,pot,x,floor+.24,z,.26,.48,.26);
    shine.add(can,champagne,x,floor+.49,z,.27,.02,.27);
    detail.add(can,0x6b5640,x,floor+.85,z,.025,.75,.025);
    for(const [dx,dy,dz,r] of [[0,1.32,0,.36],[.18,1.18,.1,.26],[-.16,1.22,-.08,.27],[.04,1.5,-.12,.22]])
      detail.add(ball,olive,x+dx,floor+dy,z+dz,r,r*.8,r);
  }
  detail.add(can,0xece6da,-2.08,mainSole+.92,-2.98,.11,.1,.11);
  for(const [dx,dz,c] of [[0,0,0xf3efe6],[.05,.04,0xe9b8c2],[-.05,.03,0xf3efe6]])
    detail.add(ball,c,-2.08+dx,mainSole+1.0,-2.98+dz,.05,.04,.05);

  // Transom and bow names in gold leaf on the navy and white panels.
  const nameMat=lettering([['S O L A N A','bold 120px Georgia',100]]);
  const portMat=lettering([['M I A M I','bold 96px Georgia',96]]);
  const bowMat=lettering([['S O L A N A','bold 118px Georgia',96]],{color:'#1a2f45',shadow:'rgba(200,169,107,.55)'});
  const plane=new THREE.PlaneGeometry(1,1);
  const label=(mat,x,y,z,w,h,ry=0)=>{const m=new THREE.Mesh(plane,mat);m.position.set(x,y,z);m.scale.set(w,h,1);m.rotation.y=ry;root.add(m);};
  label(nameMat,-3.5,1.15,19.04,2.55,.48);
  label(portMat,3.5,1.15,19.04,2.2,.41);
  for(const s of [-1,1]){
    const z=-12.0,w=yachtHalfBeam(z)*1.008+.025,slope=(6.0-4.6)/5;
    label(bowMat,s*w,2.17,z,3.0,.56,s*(Math.PI/2+Math.atan(slope)));
  }

  // Waterline glow: a soft cyan halo around the hull, shown only after dark.
  const halo=[],haloColor=[],haloIndex=[];
  const ring=[...yachtSections.map(([z,w])=>[w,z]),[4.35,21],[0,21.4]];
  const outline=[...ring.map(([w,z])=>[w,z]),...ring.slice().reverse().map(([w,z])=>[-w,z])];
  const cx=0,cz=0;
  outline.forEach(([x,z])=>{
    const dx=x-cx,dz=z-cz,len=Math.hypot(dx,dz)||1;
    halo.push(x*.98,.04,z,x+dx/len*1.4,.04,z+dz/len*1.4);
    haloColor.push(.18,.75,.95,0,0,0);
  });
  for(let i=0;i<outline.length;i++){const a=i*2,b=((i+1)%outline.length)*2;haloIndex.push(a,b,a+1,a+1,b,b+1);}
  const haloGeo=new THREE.BufferGeometry();
  haloGeo.setAttribute('position',new THREE.Float32BufferAttribute(halo,3));
  haloGeo.setAttribute('color',new THREE.Float32BufferAttribute(haloColor,3));haloGeo.setIndex(haloIndex);
  const haloMat=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,blending:THREE.AdditiveBlending,
    depthWrite:false,side:THREE.DoubleSide,opacity:0});
  const haloMesh=new THREE.Mesh(haloGeo,haloMat);haloMesh.renderOrder=2;root.add(haloMesh);

  const bodyMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.38,metalness:.06});
  trim.mesh(root,bodyMat,true);
  const props=detail.mesh(root,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.6}),false);
  const polished=shine.mesh(root,new THREE.MeshPhongMaterial({vertexColors:true,shininess:110,specular:0xe2e8ec}),false);
  screen.mesh(root,new THREE.MeshPhongMaterial({vertexColors:true,transparent:true,opacity:.38,shininess:96,
    specular:0xb7cbd3,depthWrite:false}),false);
  const glowMat=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:0,depthWrite:false});
  const lights=glow.mesh(root,glowMat,false);
  for(const g of [box,ball,can,cone])g.dispose();

  // The sun-deck teak renders whenever the yacht does; it records the camera so
  // props can drop out by view distance rather than by the player's position.
  const eye=new THREE.Vector3(Infinity,0,0);
  sun.onBeforeRender=(r,s,camera)=>eye.setFromMatrixPosition(camera.matrixWorld);
  return ()=>{
    const night=skyDarkness.value;
    glowMat.opacity=Math.min(1,.15+night);lights.visible=night>.05;
    haloMat.opacity=night*.5;haloMesh.visible=night>.05;
    const near=!Number.isFinite(eye.x) || Math.hypot(eye.x-root.position.x,eye.z-root.position.z)<detailRange;
    props.visible=near;polished.visible=near;
  };
}
