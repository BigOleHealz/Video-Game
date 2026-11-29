import * as THREE from 'three';
import {resortLevels} from './grand-resort-layout.js';
import {pool,poolTerrace} from './palma-site.js';

// Penthouse finishes for L22–L24 (salon, owner's bedroom, sky terrace). The
// layout keeps all collision; this only dresses it. No lights: the glow is
// emissive, and the group is drawn only when the viewer is up on the crown.
const gold=0xd8b25a,paleGold=0xf0d58e,ivory=0xf3ede2,lacquer=0x101a24,blackMarble=0x1b1a1c;
const room=[-88.5,32,-74,51.7]; // x0,z0,x1,z1 of the private floors

function parquetMap(){
  // Herringbone oak, 0.6 m x 0.1 m boards, honey tones with a fine gilded fillet every 2.4 m.
  const s=1024,canvas=document.createElement('canvas');canvas.width=canvas.height=s;
  const g=canvas.getContext('2d');g.fillStyle='#9b6e48';g.fillRect(0,0,s,s);
  let seed=11;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  const L=256,W=42.7;
  for(let row=-2;row<s/W+4;row++)for(let col=-2;col<s/L*2+4;col++){
    const flip=(row+col)%2,x=col*L/2,y=row*W*2+(flip?W:0);
    g.save();g.translate(x,y);g.rotate(flip?Math.PI/4:-Math.PI/4);
    const tone=168+rnd()*34;g.fillStyle=`rgb(${tone},${tone*.76|0},${tone*.55|0})`;g.fillRect(0,0,L*.72,W*.98);
    for(let k=0;k<5;k++){g.fillStyle=`rgba(70,40,20,${.05+rnd()*.07})`;g.fillRect(0,rnd()*W,L*.72,1+rnd()*2);}
    g.strokeStyle='rgba(50,28,12,.55)';g.lineWidth=1.5;g.strokeRect(0,0,L*.72,W*.98);g.restore();
  }
  
  const map=new THREE.CanvasTexture(canvas);map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;return map;
}

export function palmaPenthouse({group,Batch,stoneMat,metalMat,litMat}){
  const suite=new THREE.Group();suite.name='Palma de Sal penthouse';group.add(suite);
  const solid=new Batch(),metal=new Batch(),glow=new Batch();
  const cube=new THREE.BoxGeometry(),disc=new THREE.CylinderGeometry(.5,.5,1,16),ball=new THREE.SphereGeometry(.5,8,6);
  const ring=new THREE.TorusGeometry(.5,.03,4,32).rotateX(Math.PI/2),drop=new THREE.OctahedronGeometry(.5);
  const box=(b,c,x,y,z,w,h,d,rx=0,ry=0,rz=0)=>b.add(cube,c,x,y,z,w,h,d,rx,ry,rz);
  const [x0,z0,x1,z1]=room,cx=(x0+x1)/2,cz=(z0+z1)/2,W=x1-x0,D=z1-z0;

  // Herringbone parquet over both private floors.
  const fp=[],fu=[],fi=[];
  for(const n of [21,22])for(const r of resortLevels[n].decks){
    if(r.z-r.d/2>=z1)continue;
    const y=resortLevels[n].y+.006,k=fp.length/3,a=r.x-r.w/2,b=r.x+r.w/2,c=r.z-r.d/2,d=Math.min(z1,r.z+r.d/2);
    for(const [x,z] of [[a,c],[b,c],[b,d],[a,d]]){fp.push(x,y,z);fu.push(x/1.7,z/1.7);}
    fi.push(k,k+2,k+1,k,k+3,k+2);
  }
  const fg=new THREE.BufferGeometry();fg.setAttribute('position',new THREE.Float32BufferAttribute(fp,3));
  fg.setAttribute('uv',new THREE.Float32BufferAttribute(fu,2));fg.setIndex(fi);fg.computeVertexNormals();
  const parquet=new THREE.Mesh(fg,new THREE.MeshStandardMaterial({map:parquetMap(),roughness:.32,metalness:.02}));
  parquet.receiveShadow=true;parquet.name='Penthouse parquet';suite.add(parquet);

  // Tray ceilings: an ivory soffit ring, a lit cove, and a recessed gold-leaf field.
  for(const top of [91.78,96.18]){
    const band=1.15,inner=[W-2*band,D-2*band];
    for(const [x,z,w,d] of [[cx,z0+band/2,W,band],[cx,z1-band/2,W,band],[x0+band/2,cz,band,D-2*band],[x1-band/2,cz,band,D-2*band]])
      box(solid,ivory,x,top-.16,z,w,.32,d);
    box(solid,0xe6cd94,cx,top-.015,cz,inner[0],.03,inner[1]);
    for(const s of [-1,1]){
      box(glow,0xffd9a0,cx,top-.29,cz+s*(inner[1]/2-.06),inner[0]-.1,.03,.1);
      box(glow,0xffd9a0,cx+s*(inner[0]/2-.06),top-.29,cz,.1,.03,inner[1]-.1);
      box(metal,gold,cx,top-.33,cz+s*inner[1]/2,inner[0]+.06,.05,.05);
      box(metal,gold,cx+s*inner[0]/2,top-.33,cz,.05,.05,inner[1]+.06);
    }
    // Gilded lattice across the gold field.
    for(let i=1;i<6;i++)box(metal,paleGold,cx-inner[0]/2+i*inner[0]/6,top-.05,cz,.04,.04,inner[1]);
    for(let j=1;j<8;j++)box(metal,paleGold,cx,top-.05,cz-inner[1]/2+j*inner[1]/8,inner[0],.04,.04);
  }
  function chandelier(x,top,z,tiers,scale,drop0=.6){
    const y0=top-drop0;metal.beam(gold,[x,top,z],[x,y0-(tiers.length-1)*.55*scale,z],.03);
    tiers.forEach((r,t)=>{
      const y=y0-t*.55*scale,R=r*scale,n=Math.round(R*16);
      metal.add(ring,gold,x,y,z,R*2,1.2,R*2);
      for(let k=0;k<n;k++){
        const a=k/n*Math.PI*2,len=(.2+.14*((k+t)%3))*scale;
        glow.add(drop,k%3?0xfff7e8:0xffe2a8,x+Math.cos(a)*R,y-.05-len/2,z+Math.sin(a)*R,.055*scale,len,.055*scale);
        if(k%2)glow.add(ball,0xfffaf0,x+Math.cos(a)*R*.86,y+.05,z+Math.sin(a)*R*.86,.07*scale,.09*scale,.07*scale);
      }
    });
    glow.add(drop,0xfff8ea,x,y0-(tiers.length-1)*.55*scale-.35*scale,z,.22*scale,.5*scale,.22*scale);
  }
  chandelier(-83.5,91.48,38,[.55,.95,1.25,.8],1);       // over the dining banquette
  chandelier(-78.8,91.48,41.3,[.8,1.15],1,.5);          // over the grand piano
  chandelier(-86,95.88,43.4,[.45,.8,.55],1);            // over the bed

  // Salon: black-marble fireplace with a gilded mirror on the entrance wall.
  {
    const y=87.6,z=51.55,x=-76.4;
    box(solid,blackMarble,x,y+.62,z-.12,3.0,1.24,.3);box(solid,blackMarble,x,y+1.3,z-.2,3.3,.1,.46);
    box(metal,gold,x,y+1.24,z-.28,3.32,.03,.03);
    box(solid,0x0b0b0c,x,y+.55,z-.28,2.3,.62,.04);
    for(let i=0;i<14;i++){const u=(i/13-.5)*2.1,h=.16+.12*Math.abs(Math.sin(i*1.7));
      glow.add(drop,i%2?0xff8a2a:0xffc15a,x+u,y+.36+h/2,z-.31,.12,h,.05);}
    box(glow,0xff6a1c,x,y+.31,z-.31,2.2,.05,.06);
    box(metal,gold,x,y+2.45,z-.06,2.4,1.9,.06);box(metal,0xe9eef0,x,y+2.45,z-.1,2.2,1.7,.02);
    for(const s of [-1,1]){metal.beam(gold,[x+s*1.45,y+2.0,z-.1],[x+s*1.45,y+2.2,z-.36],.035);glow.add(ball,0xffe2ad,x+s*1.45,y+2.32,z-.38,.13,.2,.13);}
  }
  // Salon: white lacquer concert grand at the windows (collision lives in the layout part).
  const piano=resortLevels[21].parts.find(p=>p.kind==='piano');
  if(piano){
    const {x,z,base}=piano,shape=new THREE.Shape();
    shape.moveTo(0,0);shape.lineTo(1.42,0);shape.lineTo(1.42,.62);
    shape.bezierCurveTo(1.42,1.3,.62,1.0,.55,1.75);shape.bezierCurveTo(.46,2.05,0,1.98,0,1.6);shape.closePath();
    const body=new THREE.ExtrudeGeometry(shape,{depth:.3,bevelEnabled:true,bevelSegments:1,bevelSize:.02,bevelThickness:.02,curveSegments:10})
      .rotateX(-Math.PI/2).translate(-.71,0,.98);
    solid.add(body,0xf6f3ec,x,base+.62,z);
    const lid=body.clone().scale(1,.08,1);solid.add(lid,0xf6f3ec,x,base+1.22,z+.2,1,1,1,-.0,0,.33);lid.dispose();
    metal.beam(gold,[x+.66,base+.93,z+.6],[x+.6,base+1.5,z+.6],.02);
    for(const [u,v] of [[-.6,.8],[.6,.8],[.1,-.85]]){solid.add(disc,0xf6f3ec,x+u,base+.31,z+v,.11,.62,.11);metal.add(disc,gold,x+u,base+.03,z+v,.13,.06,.13);}
    for(let i=0;i<36;i++){box(solid,0xfdfbf4,x-.63+i*.036,base+.94,z+1.06,.032,.03,.16);
      if(![2,6].includes(i%7))box(solid,0x111111,x-.615+i*.036,base+.965,z+1.02,.02,.02,.1);}
    box(solid,0xf6f3ec,x,base+.9,z+1.06,1.42,.06,.22);
    box(solid,0x231a17,x,base+.48,z+1.55,1.0,.08,.38);box(solid,0x231a17,x,base+.24,z+1.55,.92,.48,.3);
    body.dispose();
  }
  // Paneled walls: gilded mouldings on every partition on the private floors.
  for(const n of [21,22]){
    const l=resortLevels[n],top=l.y+(n===21?4.18:4.18);
    for(const p of l.parts){
      if(p.kind!=='wall')continue;
      const along=p.w>=p.d,len=along?p.w:p.d;if(len<.8)continue;
      for(const s of [-1,1]){
        const off=s*((along?p.d:p.w)/2+.006),px=p.x+(along?0:off),pz=p.z+(along?off:0);
        const strip=(y,h,c)=>box(metal,c,px,y,pz,along?len:.012,h,along?.012:len);
        strip(l.y+.07,.14,blackMarble);strip(l.y+.95,.04,gold);strip(Math.min(top,p.base+p.h)-.12,.06,gold);
        const panels=Math.max(1,Math.round(len/1.4)),pw=len/panels;
        for(let k=0;k<panels;k++){
          const u=(k+.5)*pw-len/2,qx=px+(along?u:0),qz=pz+(along?0:u),ph=Math.min(top,p.base+p.h)-l.y-1.55;
          if(ph<.4)continue;
          for(const v of [-1,1]){
            box(metal,gold,qx+(along?v*(pw*.4):0),l.y+1.2+ph/2,qz+(along?0:v*(pw*.4)),.025,ph,.025);
            box(metal,gold,qx,l.y+1.2+(v>0?ph:0),qz,along?pw*.8:.025,.025,along?.025:pw*.8);
          }
        }
      }
    }
  }
  // Bedroom: gilded four-poster canopy with sheer drapes.
  const bed=resortLevels[22].parts.find(p=>p.kind==='bed');
  if(bed){
    const {x,z,w,d,base}=bed,top=base+2.55;
    for(const u of [-1,1])for(const v of [-1,1]){
      metal.add(disc,gold,x+u*(w/2+.04),(base+top)/2,z+v*(d/2+.04),.07,top-base,.07);
      metal.add(ball,paleGold,x+u*(w/2+.04),top+.06,z+v*(d/2+.04),.12,.12,.12);
      solid.add(cube,0xf4ece0,x+u*(w/2+.13),(base+.3+top)/2,z+v*(d/2-.15),.04,top-base-.4,.42,0,0,u*.03);
    }
    for(const v of [-1,1])box(metal,gold,x,top,z+v*(d/2+.04),w+.14,.06,.06);
    for(const u of [-1,1])box(metal,gold,x+u*(w/2+.04),top,z,.06,.06,d+.14);
    box(solid,0xf7f0e4,x,top+.04,z,w+.1,.02,d+.1);
  }
  // Sky terrace: lit pool walls, fire bowls, lanterns and two market umbrellas.
  {
    const y=resortLevels[23].y,p=pool;
    for(const s of [-1,1]){
      box(glow,0x6ff2ea,p.x+s*(p.w/2-.02),y-.32,p.z,.02,.06,p.d-.2);
      box(glow,0x6ff2ea,p.x,y-.32,p.z+s*(p.d/2-.02),p.w-.2,.06,.02);
    }
    const t=poolTerrace;
    for(const [x,z] of [[t.x+t.w/2-.6,t.z-t.d/2+.6],[t.x+t.w/2-.6,t.z+t.d/2-.6]]){
      solid.add(disc,0x2a2624,x,y+.35,z,.5,.7,.5);metal.add(disc,gold,x,y+.72,z,.62,.05,.62);
      for(let k=0;k<7;k++){const a=k*.9;glow.add(drop,k%2?0xff7a22:0xffc35a,x+Math.cos(a)*.13,y+.92,z+Math.sin(a)*.13,.13,.36+.1*(k%3),.13);}
    }
    for(const [x,z] of [[-73.6,31.0],[-73.6,44.6],[-65.2,37.8]]){
      metal.add(disc,0x2d2a26,x,y+.6,z,.05,1.2,.05);box(metal,gold,x,y+1.32,z,.3,.42,.3);
      glow.add(ball,0xffd590,x,y+1.32,z,.24,.34,.24);metal.add(disc,gold,x,y+1.58,z,.38,.06,.38);
    }
    for(const x of [-71.3,-68.5]){
      const z=43.3-.2;metal.add(disc,gold,x+.95,y+1.2,z,.05,2.4,.05);
      const cone=new THREE.ConeGeometry(1.5,.55,12,1,true);solid.add(cone,0xf7f1e6,x+.95,y+2.55,z);cone.dispose();
      metal.add(ball,gold,x+.95,y+2.85,z,.1,.1,.1);
    }
  }

  solid.mesh(suite,stoneMat);metal.mesh(suite,metalMat);glow.mesh(suite,litMat,false);
  for(const g of [cube,disc,ball,ring,drop])g.dispose();
  return {
    handles:p=>p.kind==='piano',
    update(local){suite.visible=local.y>80 && Math.hypot(local.x+78,local.z-42)<60;},
  };
}
