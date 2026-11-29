import * as THREE from 'three';
import {levelY} from './palma-site.js';

// Art Deco dress for the Palma de Sal tower and the Salt Arcade roofline.
// Everything here is visual only and shares the resort's stone, metal and glow
// batches, so the whole skyline costs no extra draw calls beyond one name sign.
const ivory=0xf2e8d4,cream=0xe7d6b6,gold=0xd8b25a,deepGold=0xb8893e,warm=0xffd894,hot=0xfff0c8;
const X0=-88.5,X1=-74,Z0=32,Z1=62,CX=-81.25,CZ=47,ROOF=100.8,BASE=26.8;
const terraceZ=45.6; // the pool terrace cantilevers off the east face south of this line

export function palmaTower({group,stone,metal,glow,box,disc,ball}){
  const cone=new THREE.ConeGeometry(.5,1,8),dome=new THREE.SphereGeometry(.5,24,8,0,Math.PI*2,0,Math.PI/2);
  // A face frame: origin on the wall at ground of the motif, u along the wall, n outward.
  const face=(o,u,n)=>(a,v,off=0)=>[o[0]+u[0]*a+n[0]*off,o[1]+v,o[2]+u[2]*a+n[2]*off];
  // Chrysler-style sunburst: stacked gold arches, glowing rays and lit triangular lights.
  function sunburst(at,radii,thick=.15){
    const steps=14;
    radii.forEach((r,k)=>{
      for(let i=0;i<steps;i++){
        const a=Math.PI*i/steps,b=Math.PI*(i+1)/steps;
        metal.beam(k%2?deepGold:gold,at(r*Math.cos(a),r*Math.sin(a),.06+k*.05),at(r*Math.cos(b),r*Math.sin(b),.06+k*.05),thick,thick);
      }
    });
    const inner=radii[0]*.22;
    for(let i=1;i<steps;i++){
      const a=Math.PI*i/steps,c=Math.cos(a),s=Math.sin(a);
      glow.beam(i%2?warm:hot,at(inner*c,inner*s,.05),at(radii[0]*c,radii[0]*s,.05),thick*.45,thick*.45);
      for(let k=1;k<radii.length;k++){
        const r0=radii[k-1]+thick,r1=radii[k]-thick;
        if(i%2===k%2)glow.beam(warm,at(r0*c,r0*s,.07),at(r1*c,r1*s,.07),thick*.9,thick*.5);
      }
    }
    glow.add(ball,hot,...at(0,0,.04),inner*2,inner*2,inner*2);
  }
  // A full-height pier: ivory shaft, gilded arrises, a lit reveal and a stepped cap.
  function pier(x,z,nx,nz,w,depth,y0,y1,cap=true){
    const cx=x+nx*depth/2,cz=z+nz*depth/2,along=nx?[0,1]:[1,0];
    const sx=nx?depth:w,sz=nx?w:depth,h=y1-y0;
    box(stone,ivory,cx,y0+h/2,cz,sx,h,sz);
    for(const s of [-1,1]){
      const ex=x+nx*depth+along[0]*s*w/2,ez=z+nz*depth+along[1]*s*w/2;
      box(metal,gold,ex,y0+h/2,ez,.09,h,.09);
    }
    box(glow,warm,x+nx*(depth+.02),y0+h/2,z+nz*(depth+.02),nx?.04:.12,h-.4,nx?.12:.04);
    if(!cap)return;
    box(stone,ivory,cx,y1+.45,cz,sx*.72,.9,sz*.72);
    box(metal,gold,cx,y1+.03,cz,sx+.08,.1,sz+.08);
    box(metal,gold,cx,y1+.93,cz,sx*.76,.08,sz*.76);
    metal.add(cone,gold,cx,y1+1.75,cz,sx*.42,1.6,sz*.42);
    glow.add(ball,hot,cx,y1+2.62,cz,.22,.22,.22);
  }

  // ── Tower piers. The east piers under the pool deck stop at its belly; the rest
  // carry through the penthouse into the crown parapet.
  const parapet=104.4;
  for(let i=1;i<8;i++){
    const z=Z0+i*3.75;
    pier(X1,z,1,0,.62,.46,BASE,z<terraceZ?96.15:parapet,z>=terraceZ);
  }
  for(const z of [42,52,55.33,58.67])pier(X0,z,-1,0,.62,.34,BASE,parapet);
  for(const zf of [Z0,Z1]){
    const nz=zf===Z0?-1:1;
    for(const x of [-84.9,-81.25,-77.6])pier(x,zf,0,nz,.66,1.08,BASE,parapet);
  }
  // Corner pylons stand clear of the balconies and rise highest.
  for(const [x,z,nx,nz] of [[X0,Z0,-1,-1],[X0,Z1,-1,1],[X1,Z1,1,1],[X1,Z0,1,-1]]){
    const top=x===X1 && z===Z0?96.15:107.2;
    const px=x+nx*.32,pz=z+nz*.5;
    box(stone,ivory,px,(BASE+top)/2,pz,1.12,top-BASE,1.0);
    for(const s of [-1,1]){
      box(metal,gold,px+nx*.58,(BASE+top)/2,pz+s*.5,.08,top-BASE,.08);
      box(metal,gold,px+s*.56,(BASE+top)/2,pz+nz*.52,.08,top-BASE,.08);
    }
    box(glow,warm,px+nx*.59,(BASE+top)/2,pz,.04,top-BASE-.5,.14);
    box(glow,warm,px,(BASE+top)/2,pz+nz*.52,.14,top-BASE-.5,.04);
    if(top<100)continue;
    for(let k=0;k<3;k++){
      const s=.86-k*.2,y=top+k*.9;
      box(stone,ivory,px,y+.45,pz,1.12*s,.9,1.0*s);
      box(metal,gold,px,y+.02,pz,1.12*s+.1,.09,1.0*s+.1);
    }
    metal.add(cone,gold,px,top+4.2,pz,.5,3.0,.5);
    glow.add(ball,hot,px,top+5.8,pz,.3,.3,.3);
  }

  // ── Podium belt at the top of the Fan Hall, where the tower shaft begins.
  const ring=(y,h,out,color,batch=metal,skipTerrace=false)=>{
    box(batch,color,(X0+X1)/2,y,Z0-out/2,X1-X0+out*2,h,out);
    box(batch,color,(X0+X1)/2,y,Z1+out/2,X1-X0+out*2,h,out);
    box(batch,color,X0-out/2,y,CZ,out,h,Z1-Z0);
    if(skipTerrace)box(batch,color,X1+out/2,y,(terraceZ+Z1)/2,out,h,Z1-terraceZ);
    else box(batch,color,X1+out/2,y,CZ,out,h,Z1-Z0);
  };
  ring(BASE+.15,.3,.42,gold);ring(BASE-.06,.06,.44,warm,glow);

  // ── The penthouse: three floors of floor-to-ceiling glass inside a gilded
  // diagrid, between a lit plinth and a deep cornice.
  const P=[levelY[21],levelY[22],levelY[23],ROOF];
  ring(P[0]+.12,.46,.62,gold);ring(P[0]-.16,.07,.66,warm,glow);
  for(const [o,u,n,len,skip] of [
    [[X0,0,Z0],[1,0,0],[0,0,-1],X1-X0],
    [[X0,0,Z1],[1,0,0],[0,0,1],X1-X0],
    [[X0,0,Z0],[0,0,1],[-1,0,0],Z1-Z0],
    [[X1,0,Z0],[0,0,1],[1,0,0],Z1-Z0,terraceZ-Z0],
  ]){
    const at=face(o,u,n),mods=Math.round(len/3.6),s=len/mods,off=.5;
    for(let k=0;k<3;k++)for(let j=0;j<=mods*2;j++){
      if((j+k)%2)continue;
      const a=j*s/2;
      for(const d of [-1,1]){
        const b=a+d*s/2;
        if(b<0 || b>len)continue;
        if(skip && k===2 && Math.min(a,b)<skip)continue;
        metal.beam(gold,at(a,P[k]+.38,off),at(b,P[k+1]-.1,off),.15,.15);
      }
      if(!(skip && k===2 && a<skip))glow.add(ball,hot,...at(a,P[k]+.38,off+.04),.24,.24,.24);
    }
  }
  // The cornice wraps the roof and the parapet rises from it.
  ring(ROOF+.35,.7,.9,ivory,stone);ring(ROOF+.05,.12,.98,gold);ring(ROOF+.72,.06,.96,warm,glow);
  for(const [x,z,w,d] of [[CX,Z0+.16,X1-X0,.32],[CX,Z1-.16,X1-X0,.32],[X0+.16,CZ,.32,Z1-Z0],[X1-.16,CZ,.32,Z1-Z0]]){
    box(stone,ivory,x,(ROOF+parapet)/2,z,w,parapet-ROOF,d);
    box(metal,gold,x,parapet+.05,z,w+.1,.1,d+.1);
  }
  for(const zf of [Z0,Z1])box(glow,warm,CX,parapet-.35,zf+(zf===Z0?-.04:.04),X1-X0-.4,.06,.04);
  for(const xf of [X0,X1])box(glow,warm,xf+(xf===X0?-.04:.04),parapet-.35,CZ,.04,.06,Z1-Z0-.4);

  // ── Stepped crown: two setbacks with sunbursts, a lit lantern and a gold spire.
  const tiers=[{w:10.1,d:21,y0:ROOF,y1:109.6,r:[3.0,3.8,4.6]},{w:7,d:15,y0:109.6,y1:117,r:[2.1,2.7,3.3]}];
  for(const t of tiers){
    const h=t.y1-t.y0,hw=t.w/2,hd=t.d/2;
    box(stone,cream,CX,t.y0+h/2,CZ,t.w,h,t.d);
    box(metal,gold,CX,t.y1+.06,CZ,t.w+.3,.12,t.d+.3);
    box(stone,ivory,CX,t.y1-.3,CZ,t.w+.18,.5,t.d+.18);
    box(glow,warm,CX,t.y1-.62,CZ,t.w+.22,.07,t.d+.22);
    box(glow,warm,CX,t.y0+.12,CZ,t.w+.06,.06,t.d+.06);
    for(const [sx,sz] of [[-1,-1],[-1,1],[1,1],[1,-1]]){
      box(metal,gold,CX+sx*hw,t.y0+h/2,CZ+sz*hd,.22,h,.22);
      box(glow,warm,CX+sx*(hw+.12),t.y0+h/2,CZ+sz*(hd+.12),.06,h-.6,.06);
    }
    const yb=t.y0+(t===tiers[0]?parapet-ROOF+.2:.4);
    for(const sz of [-1,1])sunburst(face([CX,yb,CZ+sz*hd],[1,0,0],[0,0,sz]),t.r);
    const centres=t.d>16?[-5.2,5.2]:[0];
    for(const sx of [-1,1])for(const c of centres)sunburst(face([CX+sx*hw,yb,CZ+c],[0,0,1],[sx,0,0]),t.r);
    for(const sx of [-1,1])for(let i=-2;i<=2;i++)
      if(t.d<16 || Math.abs(i)!==0)box(metal,deepGold,CX+sx*(hw+.05),t.y1-1.1,CZ+i*hd/2.6,.1,1.2,.1);
  }
  // Lantern: a glowing jewel box behind a gold grille.
  const L={w:4.4,d:9,y0:117,y1:123};
  box(glow,0xffe2a8,CX,(L.y0+L.y1)/2,CZ,L.w,L.y1-L.y0,L.d);
  for(const sx of [-1,1])for(let i=0;i<=10;i++){
    const z=CZ-L.d/2+i*L.d/10;
    box(metal,gold,CX+sx*(L.w/2+.06),(L.y0+L.y1)/2,z,.12,L.y1-L.y0,.16);
  }
  for(const sz of [-1,1])for(let i=0;i<=5;i++){
    const x=CX-L.w/2+i*L.w/5;
    box(metal,gold,x,(L.y0+L.y1)/2,CZ+sz*(L.d/2+.06),.16,L.y1-L.y0,.12);
  }
  for(const y of [L.y0+.2,L.y0+2.2,L.y0+4.1,L.y1-.15]){
    box(metal,gold,CX,y,CZ,L.w+.3,.16,L.d+.3);
  }
  box(stone,ivory,CX,L.y1+.4,CZ,L.w+.6,.8,L.d+.6);
  box(metal,gold,CX,L.y1+.86,CZ,L.w+.7,.12,L.d+.7);
  for(const [sx,sz] of [[-1,-1],[-1,1],[1,1],[1,-1],[-1,0],[1,0]]){
    const x=CX+sx*(L.w/2+.15),z=CZ+sz*(L.d/2+.15);
    metal.add(cone,gold,x,L.y1+2.0,z,.34,2.2,.34);
    glow.add(ball,hot,x,L.y1+3.2,z,.2,.2,.2);
  }
  // Spire: stepped gold collars, a fluted needle with lit arrises, and a beacon.
  const S0=L.y1+.92;
  for(const [r,h] of [[2.6,1.2],[2.0,1.2],[1.5,1.4]]){
    const y=S0+[0,1.2,2.4][[2.6,2.0,1.5].indexOf(r)];
    metal.add(disc,gold,CX,y+h/2,CZ,r*2,h,r*2);
    glow.add(disc,warm,CX,y+h-.05,CZ,r*2+.06,.06,r*2+.06);
  }
  const N0=S0+3.8,N1=158;
  metal.add(cone,gold,CX,(N0+N1)/2,CZ,2.4,N1-N0,2.4);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4+Math.PI/8,r=1.12;
    glow.beam(warm,[CX+r*Math.cos(a),N0,CZ+r*Math.sin(a)],[CX,N1-.2,CZ],.05,.05);
  }
  metal.add(ball,gold,CX,N0+9,CZ,1.0,1.0,1.0);
  glow.add(ball,hot,CX,N1+.25,CZ,.5,.5,.5);

  // ── Fan Hall portal: twin pylons frame the lobby doors under a great sunburst.
  for(const z of [35.5,52]){
    const x=-69,top=28.2;
    box(stone,ivory,x+.42,(1.8+top)/2,z,.84,top-1.8,1.1);
    for(const s of [-1,1])box(metal,gold,x+.86,(1.8+top)/2,z+s*.55,.08,top-1.8,.08);
    box(glow,warm,x+.87,(1.8+top)/2,z,.04,top-2.4,.16);
    for(let k=0;k<3;k++){
      const s=.8-k*.2,y=top+k*.8;
      box(stone,ivory,x+.42,y+.4,z,.84*s,.8,1.1*s);
      box(metal,gold,x+.42,y+.02,z,.84*s+.1,.09,1.1*s+.1);
    }
    metal.add(cone,gold,x+.42,top+3.4,z,.4,2.2,.4);
    glow.add(ball,hot,x+.42,top+4.6,z,.24,.24,.24);
  }
  sunburst(face([-69,10.1,44],[0,0,1],[1,0,0]),[3.6,4.6,5.6],.17);
  for(const [x,z,w,d] of [[-68.9,43.75,.3,16.5],[-71.5,35.4,5.2,.3],[-71.5,52.1,5.2,.3]]){
    box(stone,ivory,x,27.15,z,w,.7,d);
    box(metal,gold,x,27.55,z,w+.1,.1,d+.1);
  }
  box(glow,warm,-68.73,26.95,43.75,.04,.06,16.3);

  // ── Salt Arcade: a stepped parapet, corner pylons and a gilded glass dome.
  const arcade=[[-73,70],[-48,70],[-48,76],[-35,76],[-35,95],[-73,95]],AR=16.8,AP=17.75;
  arcade.forEach((a,i)=>{
    const b=arcade[(i+1)%arcade.length],along=a[1]===b[1];
    const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2,len=Math.abs(along?b[0]-a[0]:b[1]-a[1]);
    // Outward normal for a clockwise ring in x/z.
    const nx=along?0:(b[1]>a[1]?1:-1),nz=along?(b[0]>a[0]?-1:1):0;
    const ox=x+nx*.2,oz=z+nz*.2,w=along?len+.4:.4,d=along?.4:len+.4;
    box(stone,ivory,ox,(AR+AP)/2,oz,w,AP-AR,d);
    box(metal,gold,ox,AP+.05,oz,w+.12,.1,d+.12);
    box(glow,warm,ox+nx*.21,AP-.28,oz+nz*.21,along?len:.04,.06,along?.04:len);
    const count=Math.floor(len/3.2);
    for(let j=1;j<count;j++){
      const u=(j/count-.5)*len;
      const px=ox+nx*.24+(along?u:0),pz=oz+nz*.24+(along?0:u);
      box(metal,deepGold,px,AR+.45,pz,along?.12:.08,.9,along?.08:.12);
    }
  });
  for(const [x,z] of arcade){
    const ox=x<-60?x-.2:x+.2,oz=z<80?z-.2:z+.2;
    box(stone,ivory,ox,AR+1.6,oz,1.3,3.2,1.3);
    box(metal,gold,ox,AR+.05,oz,1.42,.1,1.42);
    for(let k=0;k<2;k++){
      const s=.74-k*.22,y=AR+3.2+k*.7;
      box(stone,ivory,ox,y+.35,oz,1.3*s,.7,1.3*s);
      box(metal,gold,ox,y+.02,oz,1.3*s+.1,.09,1.3*s+.1);
    }
    box(glow,warm,ox,AR+1.6,oz,1.34,.06,1.34);
    metal.add(cone,gold,ox,AR+5.5,oz,.4,1.8,.4);
    glow.add(ball,hot,ox,AR+6.5,oz,.22,.22,.22);
  }
  const D={x:-52.5,z:85.5,r:5.4},drum=1.7;
  metal.add(disc,cream,D.x,AR+drum/2,D.z,D.r*2+.6,drum,D.r*2+.6);
  metal.add(disc,gold,D.x,AR+drum+.06,D.z,D.r*2+.8,.12,D.r*2+.8);
  glow.add(disc,warm,D.x,AR+drum-.3,D.z,D.r*2+.64,.08,D.r*2+.64);
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8;
    box(metal,gold,D.x+(D.r+.32)*Math.cos(a),AR+drum/2,D.z+(D.r+.32)*Math.sin(a),.16,drum,.16);
  }
  const DY=AR+drum+.1,DH=4.4;
  metal.add(dome,0x284a4a,D.x,DY,D.z,D.r*2,DH*2,D.r*2);
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8;let prev=null;
    for(let k=0;k<=8;k++){
      const t=k/8*Math.PI/2,p=[D.x+(D.r+.05)*Math.cos(t)*Math.cos(a),DY+(DH+.05)*Math.sin(t),D.z+(D.r+.05)*Math.cos(t)*Math.sin(a)];
      if(prev)metal.beam(gold,prev,p,.13,.13);
      prev=p;
    }
  }
  for(const t of [.42,.85]){
    const r=D.r*Math.cos(t)+.07,y=DY+DH*Math.sin(t);
    for(let i=0;i<24;i++){
      const a=i*Math.PI/12,b=(i+1)*Math.PI/12;
      glow.beam(warm,[D.x+r*Math.cos(a),y,D.z+r*Math.sin(a)],[D.x+r*Math.cos(b),y,D.z+r*Math.sin(b)],.07,.07);
    }
  }
  const top=DY+DH;
  glow.add(disc,0xffe2a8,D.x,top+.55,D.z,1.5,1.1,1.5);
  for(let i=0;i<8;i++){const a=i*Math.PI/4;box(metal,gold,D.x+.78*Math.cos(a),top+.55,D.z+.78*Math.sin(a),.09,1.1,.09);}
  metal.add(disc,gold,D.x,top+1.18,D.z,1.8,.16,1.8);
  metal.add(cone,gold,D.x,top+2.3,D.z,.6,2.1,.6);
  glow.add(ball,hot,D.x,top+3.45,D.z,.26,.26,.26);

  // ── Name in lit gold letters on the crown parapet, one draw call for all four faces.
  const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=512;
  const g=canvas.getContext('2d');
  g.textAlign='center';g.textBaseline='middle';
  for(const [text,cx,cy,size,spacing] of [['PALMA  DE  SAL',1024,128,190,0],['PALMA',512,384,200,0]]){
    g.font=`bold ${size}px Georgia,serif`;
    g.lineWidth=14;g.strokeStyle='#6b4a1f';g.strokeText(text,cx,cy+8);
    g.shadowColor='#ffae3c';g.shadowBlur=26;g.fillStyle='#ffd27e';g.fillText(text,cx,cy+8);g.shadowBlur=0;
    g.globalAlpha=.55;g.fillStyle='#fff3d0';g.fillText(text,cx,cy+8);g.globalAlpha=1;
  }
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=4;
  const pos=[],uv=[],idx=[];
  function letters(cx,cy,cz,w,h,nx,nz,u0,v0,u1,v1){
    // Quad facing (nx,nz); u runs left to right as seen from outside.
    const rx=nz,rz=-nx,b=pos.length/3;
    for(const [s,t] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
      pos.push(cx+rx*s*w/2+nx*.03,cy+t*h/2,cz+rz*s*w/2+nz*.03);
      uv.push(s<0?u0:u1,t<0?v0:v1);
    }
    idx.push(b,b+1,b+2,b,b+2,b+3);
  }
  const yL=(ROOF+parapet)/2+.15;
  letters(X1+.52,yL,53.8,15.6,2.2,1,0,0,.5,1,1);
  letters(X0-.4,yL,CZ,21,2.9,-1,0,0,.5,1,1);
  letters(CX,yL,Z0-1.14,9.6,2.6,0,-1,0,0,.5,.5);
  letters(CX,yL,Z1+1.14,9.6,2.6,0,1,0,0,.5,.5);
  const lg=new THREE.BufferGeometry();
  lg.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  lg.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));lg.setIndex(idx);
  const sign=new THREE.Mesh(lg,new THREE.MeshBasicMaterial({map:tex,transparent:true,alphaTest:.08,side:THREE.DoubleSide,depthWrite:false}));
  sign.name='Palma de Sal crown letters';group.add(sign);
  cone.dispose();dome.dispose();
}
