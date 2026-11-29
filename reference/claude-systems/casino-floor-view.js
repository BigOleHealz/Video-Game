import * as THREE from 'three';
import {resortLevels} from './grand-resort-layout.js';
import {arcadeDecks,cascadeVoid} from './palma-site.js';
import {grandCascade} from './casino-waterfall-view.js';

// Salt Arcade gaming floors. Collision still comes from the layout parts; this
// module only replaces their look. Everything shares a handful of batched meshes
// (one painted atlas, one carpet, three vertex-colour batches) and adds no lights.
const W=2048,H=1024;
const R={
  screens:[0,1,2,3,4,5].map(i=>[i*256,0,256,256]),
  jackpot:[[1536,0,512,96],[1536,96,512,96]],
  blackjack:[0,256,512,128],slots:[512,256,512,128],roulette:[1024,256,512,128],lounge:[1536,256,512,128],
  highLimit:[0,384,512,128],salon:[512,384,512,128],marquee:[1024,384,1024,192],
  roof:[0,512,1024,256],feltJack:[1024,576,512,256],feltWheel:[1536,576,512,256],
  wheel:[0,768,256,256],feltPoker:[256,768,512,256],
};
const gold='#f3d58e',deep='#0f2725';
function paintAtlas(){
  const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
  const g=canvas.getContext('2d');
  const neon=(text,x,y,size,color,glow=color,font='Georgia,serif',weight='bold')=>{
    g.font=`${weight} ${size}px ${font}`;g.textAlign='center';g.textBaseline='middle';
    g.shadowColor=glow;g.shadowBlur=size*.45;g.fillStyle=color;g.fillText(text,x,y);
    g.shadowBlur=0;g.fillStyle='#fffaf0';g.globalAlpha=.55;g.fillText(text,x,y);g.globalAlpha=1;
  };
  const frame=([x,y,w,h],bg,line=gold)=>{
    const wash=g.createLinearGradient(0,y,0,y+h);wash.addColorStop(0,bg[0]);wash.addColorStop(1,bg[1]);
    g.fillStyle=wash;g.fillRect(x,y,w,h);g.strokeStyle=line;g.lineWidth=5;g.strokeRect(x+6,y+6,w-12,h-12);
    g.lineWidth=1.5;g.strokeRect(x+14,y+14,w-28,h-28);
  };
  // Six cabinet themes: a title over three lit reels and a credit strip.
  const themes=[
    ['LUCKY 7s',['#3a0d1c','#12060b'],'#ff5d6c',['7','7','7']],
    ['PALMA GOLD',['#2c2108','#0d0a03'],'#ffcf5a',['♛','◆','♛']],
    ['JADE TIDE',['#06302b','#03120f'],'#4ff0c8',['◆','✦','◆']],
    ['CHERRY BAY',['#33081f','#10030a'],'#ff6fb0',['♥','7','♥']],
    ['MIAMI NIGHTS',['#120d38','#05041a'],'#8f8cff',['★','★','★']],
    ['SALT & SEVENS',['#2a1a0c','#0c0804'],'#ffa64d',['7','◆','7']],
  ];
  themes.forEach(([title,bg,hue,reels],i)=>{
    const [x,y,w,h]=R.screens[i];frame(R.screens[i],bg,hue);
    neon(title,x+w/2,y+44,title.length>10?27:33,hue);
    for(let k=0;k<3;k++){
      const rx=x+28+k*70,ry=y+82;
      const reel=g.createLinearGradient(0,ry,0,ry+104);reel.addColorStop(0,'#bdb6a6');reel.addColorStop(.5,'#fffdf4');reel.addColorStop(1,'#bdb6a6');
      g.fillStyle=reel;g.fillRect(rx,ry,60,104);g.strokeStyle=hue;g.lineWidth=3;g.strokeRect(rx,ry,60,104);
      g.font='bold 50px Georgia,serif';g.textAlign='center';g.textBaseline='middle';g.fillStyle=k===1?'#b01e33':'#1d2a6b';
      g.fillText(reels[k],rx+30,ry+54);
    }
    g.fillStyle=hue;g.globalAlpha=.85;g.fillRect(x+28,y+137,200,3);g.globalAlpha=1;
    g.fillStyle='#000a';g.fillRect(x+24,y+200,208,34);
    g.font='bold 20px monospace';g.fillStyle=hue;g.fillText('CREDIT  '+(1200+i*377),x+w/2,y+218);
  });
  R.jackpot.forEach((r,i)=>{
    frame(r,['#1b0b06','#050202'],i?'#56f2d2':'#ffb84d');
    const [x,y,w,h]=r;
    neon(i?'JADE PROGRESSIVE':'PALMA GOLD JACKPOT',x+w/2,y+30,26,i?'#7af5dc':'#ffd27a');
    neon(i?'$ 486,215.40':'$ 1,284,550.00',x+w/2,y+66,30,'#ff6a4d','#ff3b1f','monospace');
  });
  const plaque=(r,text,color='#ffe2a0',size=58)=>{frame(r,['#163634',deep]);neon(text,r[0]+r[2]/2,r[1]+r[3]/2+3,size,color,'#ffb347');};
  plaque(R.blackjack,'B L A C K J A C K');plaque(R.slots,'S L O T S');plaque(R.roulette,'R O U L E T T E');
  plaque(R.lounge,'S A L T   L O U N G E',undefined,46);plaque(R.highLimit,'H I G H   L I M I T','#ffd0b0');
  plaque(R.salon,'C A R D   S A L O N',undefined,50);
  {
    const [x,y,w,h]=R.marquee;frame(R.marquee,['#0d2523','#041210']);
    for(let i=0;i<52;i++){
      const u=i/51;for(const [bx,by] of [[x+18+u*(w-36),y+11],[x+18+u*(w-36),y+h-11]]){
        g.fillStyle=i%2?'#ffe6a8':'#ffc35c';g.beginPath();g.arc(bx,by,5,0,7);g.fill();
      }
    }
    neon('SALT ARCADE',x+w/2,y+78,92,'#ffd98c','#ff9d2e');
    neon('C A S I N O   ·   P A L M A   D E   S A L',x+w/2,y+150,34,'#7ff0d6','#26d1b0');
  }
  {
    // Rooftop letters: transparent background, cut out by alphaTest.
    const [x,y,w,h]=R.roof;g.font='bold 210px Georgia,serif';g.textAlign='center';g.textBaseline='middle';
    g.lineWidth=18;g.strokeStyle='#6b4a1f';g.strokeText('CASINO',x+w/2,y+h/2+10);
    g.shadowColor='#ffae3c';g.shadowBlur=28;g.fillStyle='#ffd27e';g.fillText('CASINO',x+w/2,y+h/2+10);g.shadowBlur=0;
    g.fillStyle='#fff3d0';g.globalAlpha=.6;g.font='bold 200px Georgia,serif';g.fillText('CASINO',x+w/2,y+h/2+10);g.globalAlpha=1;
  }
  const baize=(r,a='#1f6b55',b='#0e3a30')=>{
    const [x,y,w,h]=r,wash=g.createRadialGradient(x+w/2,y+h*.35,10,x+w/2,y+h/2,w*.62);
    wash.addColorStop(0,a);wash.addColorStop(1,b);g.fillStyle=wash;g.fillRect(x,y,w,h);
    for(let yy=0;yy<h;yy+=3){g.fillStyle=yy%2?'#ffffff06':'#00000010';g.fillRect(x,y+yy,w,1);}
  };
  {
    const [x,y,w,h]=R.feltJack;baize(R.feltJack);g.strokeStyle=gold;g.lineWidth=3;
    g.beginPath();g.moveTo(x+40,y+70);g.bezierCurveTo(x+130,y+215,x+w-130,y+215,x+w-40,y+70);g.stroke();
    neon('BLACKJACK PAYS 3 TO 2',x+w/2,y+58,24,'#f2e2ad','#000',undefined,'bold');
    g.font='14px Georgia,serif';g.fillStyle='#f2e2ad';g.fillText('Dealer must stand on 17 · Insurance pays 2 to 1',x+w/2,y+96);
    for(let i=0;i<5;i++){const a=(i-2)*.36,cx=x+w/2+Math.sin(a)*170,cy=y+120+Math.cos(a)*60;
      g.save();g.translate(cx,cy);g.rotate(-a);g.strokeRect(-17,-22,34,44);g.restore();}
  }
  {
    const [x,y,w,h]=R.feltWheel;baize(R.feltWheel);
    const cols=12,cw=(w-100)/cols,rh=(h-90)/3;
    g.fillStyle='#1f8a4c';g.fillRect(x+20,y+20,40,rh*3);
    g.font='bold 22px Georgia,serif';g.textAlign='center';g.textBaseline='middle';g.fillStyle='#fff';g.fillText('0',x+40,y+20+rh*1.5);
    const reds=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
    for(let c=0;c<cols;c++)for(let r=0;r<3;r++){
      const n=c*3+(3-r),cx=x+60+c*cw,cy=y+20+r*rh;
      g.strokeStyle='#f3e7c0';g.lineWidth=2;g.strokeRect(cx,cy,cw,rh);
      g.fillStyle=reds.has(n)?'#b3232e':'#16191a';g.beginPath();g.ellipse(cx+cw/2,cy+rh/2,cw*.32,rh*.34,0,0,7);g.fill();
      g.fillStyle='#fff';g.font='bold 18px Georgia,serif';g.fillText(String(n),cx+cw/2,cy+rh/2+1);
    }
    g.strokeStyle='#f3e7c0';
    ['1st 12','2nd 12','3rd 12'].forEach((t,i)=>{const cx=x+60+i*4*cw;g.strokeRect(cx,y+20+rh*3,cw*4,44);g.fillStyle='#f3e7c0';g.font='18px Georgia,serif';g.fillText(t,cx+cw*2,y+42+rh*3);});
  }
  {
    const [x,y,w,h]=R.wheel,cx=x+w/2,cy=y+h/2;
    g.fillStyle='#4a2a1c';g.beginPath();g.arc(cx,cy,126,0,7);g.fill();
    for(let i=0;i<37;i++){
      g.fillStyle=i===0?'#1f8a4c':i%2?'#b3232e':'#141414';g.beginPath();g.moveTo(cx,cy);
      g.arc(cx,cy,112,i/37*Math.PI*2,(i+1)/37*Math.PI*2);g.closePath();g.fill();
    }
    g.fillStyle='#6b3d26';g.beginPath();g.arc(cx,cy,78,0,7);g.fill();
    g.strokeStyle='#e8c983';g.lineWidth=4;for(const r of [78,112,124]){g.beginPath();g.arc(cx,cy,r,0,7);g.stroke();}
    for(let i=0;i<8;i++){const a=i*Math.PI/4;g.beginPath();g.moveTo(cx,cy);g.lineTo(cx+Math.cos(a)*70,cy+Math.sin(a)*70);g.stroke();}
    g.fillStyle='#e8c983';g.beginPath();g.arc(cx,cy,16,0,7);g.fill();
  }
  {
    const [x,y,w,h]=R.feltPoker;baize(R.feltPoker,'#7a2230','#3b0d16');
    g.strokeStyle=gold;g.lineWidth=3;g.beginPath();g.ellipse(x+w/2,y+h/2,w*.36,h*.3,0,0,7);g.stroke();
    neon('PALMA  DE  SAL',x+w/2,y+h/2-8,34,'#f6dfa4','#000');
    g.font='16px Georgia,serif';g.fillStyle='#f6dfa4';g.fillText('C A R D   S A L O N',x+w/2,y+h/2+28);
  }
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;return map;
}
function carpetTexture(){
  // A two-metre Art Deco repeat: black-jade ground, gold sunburst fans in scales,
  // an oxblood keystone in every fan and a fine gold lattice.
  const s=512,canvas=document.createElement('canvas');canvas.width=canvas.height=s;
  const g=canvas.getContext('2d');g.fillStyle='#0b1c1b';g.fillRect(0,0,s,s);
  for(let i=0;i<2400;i++){g.fillStyle=i%3?'#10302d':'#081514';g.fillRect((i*197)%s,(i*331)%s,2,2);}
  const fan=(cx,cy,r)=>{
    g.save();g.translate(cx,cy);
    g.fillStyle='#132f2c';g.beginPath();g.moveTo(0,0);g.arc(0,0,r,Math.PI,0);g.closePath();g.fill();
    g.strokeStyle='#d6ab55';g.lineWidth=4;g.beginPath();g.arc(0,0,r,Math.PI,0);g.stroke();
    g.lineWidth=2;g.beginPath();g.arc(0,0,r*.8,Math.PI,0);g.stroke();
    for(let k=1;k<12;k++){const a=Math.PI+k*Math.PI/12;g.strokeStyle=k%2?'#b88a3e':'#e8c27a';g.lineWidth=k%2?1.5:2.5;
      g.beginPath();g.moveTo(Math.cos(a)*r*.28,Math.sin(a)*r*.28);g.lineTo(Math.cos(a)*r*.78,Math.sin(a)*r*.78);g.stroke();}
    g.fillStyle='#6b1a24';g.beginPath();g.arc(0,0,r*.26,Math.PI,0);g.closePath();g.fill();
    g.strokeStyle='#e8c27a';g.lineWidth=2.5;g.stroke();
    g.restore();
  };
  const r=128;
  for(let row=0;row<=4;row++)for(let col=-1;col<=2;col++){
    const cx=col*256+(row%2?128:0),cy=row*128;
    fan(cx,cy,r);
  }
  const map=new THREE.CanvasTexture(canvas);map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;return map;
}
// A unit plane (or any geometry) whose UVs are remapped into one atlas region.
function region(geometry,[x,y,w,h],uvFrom){
  const pos=geometry.attributes.position,uv=new Float32Array(pos.count*2);
  for(let i=0;i<pos.count;i++){
    const [u,v]=uvFrom(i);uv[i*2]=(x+u*w)/W;uv[i*2+1]=1-(y+(1-v)*h)/H;
  }
  geometry.setAttribute('batchUv',new THREE.BufferAttribute(uv,2));return geometry;
}
const planeIn=r=>{const g=new THREE.PlaneGeometry(1,1),uv=g.attributes.uv;return region(g,r,i=>[uv.getX(i),uv.getY(i)]);};
function shapeIn(shape,r,segments=20){
  const g=new THREE.ShapeGeometry(shape,segments);g.computeBoundingBox();
  const {min,max}=g.boundingBox,pos=g.attributes.position;
  return region(g,r,i=>[(pos.getX(i)-min.x)/(max.x-min.x),(pos.getY(i)-min.y)/(max.y-min.y)]).rotateX(-Math.PI/2);
}
function halfMoon(w,d){
  const s=new THREE.Shape(),hw=w/2,hd=d/2;
  // Flat dealer edge at +y, which faces -z once the shape is laid flat.
  s.moveTo(-hw,hd);s.lineTo(hw,hd);s.quadraticCurveTo(hw+.06,hd,hw+.06,hd-.25);
  s.bezierCurveTo(hw,-hd*.6,hw*.55,-hd,0,-hd);s.bezierCurveTo(-hw*.55,-hd,-hw,-hd*.6,-hw-.06,hd-.25);
  s.quadraticCurveTo(-hw-.06,hd,-hw,hd);s.closePath();return s;
}

export function casinoFloor({group,Batch,stoneMat,metalMat,litMat,glow:exteriorGlow,metal:exteriorMetal}){
  const atlas=paintAtlas(),pulse={value:0};
  const screenMat=new THREE.MeshBasicMaterial({map:atlas,alphaTest:.5,side:THREE.DoubleSide});
  screenMat.onBeforeCompile=shader=>{
    shader.uniforms.pulse=pulse;
    shader.fragmentShader='uniform float pulse;\n'+shader.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\n diffuseColor.rgb*=.9+.1*sin(pulse*2.3+vMapUv.x*31.+vMapUv.y*7.);');
  };
  const signMat=new THREE.MeshBasicMaterial({map:atlas,alphaTest:.5,side:THREE.DoubleSide});
  const solid=new Batch(),metal=new Batch(),glow=new Batch(),screens=new Batch(true),outside=new Batch(true);
  // Low segment counts: these props are seen at walking distance and repeat hundreds of times.
  const cube=new THREE.BoxGeometry(),disc=new THREE.CylinderGeometry(.5,.5,1,12),ball=new THREE.SphereGeometry(.5,6,4);
  const ring=new THREE.TorusGeometry(.5,.035,4,16).rotateX(Math.PI/2);
  const circle=new THREE.CircleGeometry(.5,28),cp=circle.attributes.position;
  const wheelDisc=region(circle,R.wheel,i=>[cp.getX(i)+.5,cp.getY(i)+.5]).rotateX(-Math.PI/2);
  const half=new THREE.CylinderGeometry(.5,.5,1,8,1,false,0,Math.PI).rotateZ(Math.PI/2);
  const box=(b,c,x,y,z,w,h,d,rx=0,ry=0)=>b.add(cube,c,x,y,z,w,h,d,rx,ry);
  const planes={};const plane=key=>planes[key]??=planeIn(Array.isArray(key)?key:R[key]);
  const gilt=0xd8b25a,walnut=0x4a2d22,brass=0xc9a062,leather=0x2b1d1b,oxblood=0x5e1f26,jet=0x14191b,velvet=0x1d4a45;
  const hues=[0xff5d6c,0xffcf5a,0x4ff0c8,0xff6fb0,0x8f8cff,0xffa64d];

  function slot(p,i){
    const {x,z,w,d,base}=p,front=z+d/2,hue=hues[i%6];
    box(solid,jet,x,base+.07,z,w,.14,d);box(metal,brass,x,base+.15,front-.01,w*.98,.035,.03);
    box(solid,0x1b2326,x,base+.52,z-.05,w*.94,.76,d*.84);
    box(glow,0x241016,x,base+.52,front-.08,w*.7,.42,.02);
    box(glow,hue,x,base+.38,front-.07,w*.62,.03,.025);
    // Sloped button deck with three lit buttons.
    box(metal,brass,x,base+.95,front-.12,w*.96,.07,.34,-.38);
    for(const u of [-.2,0,.2])box(glow,[0xffe9a8,hue,0xff6060][Math.round(u*5)+1],x+u*w,base+.995,front-.08,.075,.03,.06,-.38);
    // Upright screen body, framed in brass, leaning back a few degrees.
    box(solid,0x10171a,x,base+1.32,z-.12,w*.94,.66,d*.6,-.06);
    box(metal,brass,x,base+1.32,z+.19,w*.86,.6,.03,-.06);
    screens.add(plane(R.screens[i%6]),0,x,base+1.32,z+.216,w*.76,w*.76*.98,1,-.06);
    for(const s of [-1,1])glow.beam(hue,[x+s*w*.47,base+.2,front-.04],[x+s*w*.47,base+1.62,z+.16],.022,.022);
    // Stepped gold crown with a lit fan, in the tower's Deco language.
    box(metal,gilt,x,base+1.67,z-.08,w*.96,.05,d*.54);
    glow.add(half,hue,x,base+1.72,z-.08,w*.84,.26,d*.4);
    box(metal,gilt,x,base+1.86,z-.08,w*.5,.05,d*.3);
    box(metal,gilt,x,base+1.94,z-.08,w*.22,.12,d*.2);
    glow.add(ball,0xfff0c8,x,base+2.03,z-.08,.07,.07,.07);
    // Gilded pilasters and a lacquered kick plate.
    for(const s of [-1,1])box(metal,gilt,x+s*w*.485,base+.85,front-.06,.035,1.6,.1);
    box(metal,gilt,x,base+.03,front-.02,w,.04,.06);
  }
  function bank(row){
    const xs=row.map(p=>p.x),x=(Math.min(...xs)+Math.max(...xs))/2,width=Math.max(...xs)-Math.min(...xs)+row[0].w;
    const {z,base,d}=row[0],y=base+2.32;
    box(metal,brass,x,y,z-.05,width+.1,.5,.18);
    screens.add(plane(R.jackpot[Math.round(x+z)&1]),0,x,y,z+.05,width*.94,.42,1);
    for(const s of [-1,1])metal.beam(0x2a2a2a,[x+s*width*.4,y+.25,z-.05],[x+s*width*.4,ceilingAbove(base),z-.05],.03);
  }
  function stool(x,y,z,yaw,seat=.72,tone=oxblood){
    metal.add(disc,brass,x,y+.015,z,.42,.03,.42);metal.add(disc,0x8a8f93,x,y+seat/2,z,.06,seat,.06);
    solid.add(disc,tone,x,y+seat+.04,z,.44,.09,.44);
    solid.add(cube,tone,x-Math.sin(yaw)*.2,y+seat+.24,z-Math.cos(yaw)*.2,.36,.32,.06,-.12,yaw);
  }
  function blackjack(p){
    const {x,z,w,d,base}=p,shape=halfMoon(w*.92,d*.9);
    const rim=new THREE.ExtrudeGeometry(shape,{depth:.12,bevelEnabled:false,curveSegments:14}).rotateX(-Math.PI/2);
    solid.add(rim,walnut,x,base+.72,z);solid.add(rim,leather,x,base+.80,z,1.04,.6,1.06);
    metal.add(rim,brass,x,base+.79,z,1.045,.08,1.065);
    screens.add(shapeIn(halfMoon(w*.86,d*.82),R.feltJack),0,x,base+.875,z);
    for(const u of [-.55,.55])solid.add(disc,walnut,x+u,base+.38,z-.1,.32,.7,.32);
    box(metal,brass,x,base+.06,z-.1,1.5,.05,.4);
    box(solid,leather,x-.7,base+.89,z-d*.37,.48,.04,.17);
    for(let a=0;a<4;a++)for(let b=0;b<3;b++)solid.add(disc,[0xa74442,0xc1a656,0x3f7f6c,0x5b6fb0][a],x-.88+a*.11,base+.92+b*.012,z-d*.37,.08,.014,.08);
    for(let k=0;k<5;k++){const a=(k-2)*.42;stool(x+Math.sin(a)*(w*.5+.12),base,z+Math.cos(a)*(d*.55+.1)-.18,a+Math.PI);}
    rim.dispose();
  }
  function roulette(p){
    const {x,z,w,d,base}=p;
    box(solid,walnut,x,base+.77,z,w,.16,d);box(solid,leather,x,base+.86,z,w+.08,.06,d+.08);
    box(metal,brass,x,base+.835,z,w+.09,.02,d+.09);
    for(const u of [-.8,.8])box(solid,walnut,x+u,base+.38,z,.3,.72,d*.6);
    screens.add(plane('feltWheel'),0,x+.3,base+.893,z,w*.7,d*.82,1,-Math.PI/2);
    const wx=x-w*.36;
    solid.add(disc,walnut,wx,base+.9,z,.84,.12,.84);metal.add(ring,brass,wx,base+.96,z,.84,1,.84);
    screens.add(wheelDisc,0,wx,base+.967,z,.74,1,.74);
    metal.add(disc,brass,wx,base+1.0,z,.05,.08,.05);metal.add(ball,brass,wx,base+1.05,z,.06,.06,.06);
    for(let k=0;k<4;k++){const u=(k-1.5)*.5;stool(x+u+.3,base,z+d*.5+.42,Math.PI);}
  }
  function poker(p){
    const {x,z,w,d,base}=p;
    solid.add(disc,walnut,x,base+.76,z,w,.14,d);solid.add(ring,leather,x,base+.84,z,w*.96,2.6,d*.96);
    screens.add(shapeIn(new THREE.Shape().absellipse(0,0,w*.43,d*.41,0,Math.PI*2),R.feltPoker,32),0,x,base+.851,z);
    solid.add(disc,walnut,x,base+.38,z,.5,.72,.5);metal.add(disc,brass,x,base+.03,z,.9,.05,.9);
    for(let k=0;k<8;k++){
      const a=k*Math.PI/4+Math.PI/8,cx=x+Math.cos(a)*(w*.5+.38),cz=z+Math.sin(a)*(d*.5+.38);
      const yaw=Math.atan2(x-cx,z-cz);
      stool(cx,base,cz,yaw,.5,velvet);
    }
  }
  const levels=resortLevels.slice(0,3);
  function ceilingAbove(base){return base<1?6.58:base<7?11.58:16.6;}
  const handled=new Set();
  let tableIndex=0;
  for(const l of levels){
    const slots=l.parts.filter(p=>p.kind==='slot').sort((a,b)=>a.z-b.z||a.x-b.x);
    slots.forEach((p,i)=>{slot(p,i+l.n*2);handled.add(p);});
    for(let i=0;i<slots.length;){
      let j=i+1;while(j<slots.length && slots[j].z===slots[i].z && slots[j].x-slots[j-1].x<1.1)j++;
      if(slots[i].z>60)bank(slots.slice(i,j));i=j;
    }
    for(const p of l.parts){
      if(p.kind==='table'){(tableIndex++%2?roulette:blackjack)(p);handled.add(p);}
      if(p.kind==='poker'){poker(p);handled.add(p);}
    }
  }
  // Carpet across every gaming deck, in world-space metres so seams line up.
  const carpet=[];
  for(const l of levels)for(const r of l.decks)if(r.role==='arcade')carpet.push([r,l.n?l.y:.8]);
  const cpos=[],cuv=[],cidx=[];
  for(const [r,y] of carpet){
    const k=cpos.length/3,x0=r.x-r.w/2,x1=r.x+r.w/2,z0=r.z-r.d/2,z1=r.z+r.d/2;
    for(const [x,z] of [[x0,z0],[x1,z0],[x1,z1],[x0,z1]]){cpos.push(x,y+.012,z);cuv.push(x/1.6,z/1.6);}
    cidx.push(k,k+2,k+1,k,k+3,k+2);
  }
  const cg=new THREE.BufferGeometry();cg.setAttribute('position',new THREE.Float32BufferAttribute(cpos,3));
  cg.setAttribute('uv',new THREE.Float32BufferAttribute(cuv,2));cg.setIndex(cidx);cg.computeVertexNormals();
  const carpetMesh=new THREE.Mesh(cg,new THREE.MeshStandardMaterial({map:carpetTexture(),roughness:.96}));
  carpetMesh.receiveShadow=true;carpetMesh.name='Salt Arcade carpet';
  // Coffered ceilings: dark walnut grid with a warm lit panel in every bay, chandeliers over the tables.
  const holes=[[-54.7,71.95,-52.7,73.95],[-52,70,-48.5,75.9]];
  for(const n of [0,1,2]){
    const top=n===0?6.58:n===1?11.58:16.6,y=top-.1;
    for(const r of arcadeDecks){
      const x0=r.x-r.w/2,z0=r.z-r.d/2,nx=Math.round(r.w/3.1),nz=Math.round(r.d/3.1),sx=r.w/nx,sz=r.d/nz;
      // The cascade rises through the two lower ceilings; their grid stops at its void.
      const cut=n<2 && r.x+r.w/2>cascadeVoid.x ? cascadeVoid.x-cascadeVoid.w/2 : r.x+r.w/2;
      for(let i=0;i<=nx;i++)if(x0+i*sx<=cut+.01)box(metal,0xa98440,x0+i*sx,y,r.z,.22,.2,r.d);
      for(let j=0;j<=nz;j++)box(metal,0xa98440,(x0+cut)/2,y,z0+j*sz,cut-x0,.2,.22);
      for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
        const cx=x0+(i+.5)*sx,cz=z0+(j+.5)*sz;
        if(holes.some(([a,b,c,e])=>cx>a-1 && cx<c+1 && cz>b-1 && cz<e+1))continue;
        if(n<2 && cx+sx*.32>cut)continue;
        box(metal,brass,cx,top-.03,cz,sx*.64,.03,sz*.64);
        box(glow,(i+j)%2?0xfff0d2:0xffe6bb,cx,top-.055,cz,sx*.52,.02,sz*.52);
      }
    }
  }
  function chandelier(x,y,z,r){
    // Three tiers of crystal drops under a gilt crown.
    metal.beam(gilt,[x,y+.9,z],[x,y+.12,z],.035);
    metal.add(disc,gilt,x,y+.12,z,r*.5,.08,r*.5);
    glow.add(ball,0xfff1cf,x,y-.18,z,.2,.42,.2);
    [[r,0,18],[r*.72,-.3,14],[r*.42,-.56,9]].forEach(([rr,dy,n],t)=>{
      metal.add(ring,gilt,x,y+dy,z,rr*2,1,rr*2);
      for(let k=0;k<n;k++){
        const a=(k+t*.5)/n*Math.PI*2,drop=.14+.1*(k%3);
        glow.add(ball,k%3?0xfff6e4:0xffe0a8,x+Math.cos(a)*rr,y+dy-drop,z+Math.sin(a)*rr,.06,.15+.05*(k%2),.06);
      }
    });
    glow.add(ball,0xfff6e4,x,y-.82,z,.1,.22,.1);
  }
  for(const l of levels)for(const p of l.parts)
    if(p.kind==='table'||p.kind==='poker')chandelier(p.x,ceilingAbove(p.base)-1.15,p.z,.72);
  chandelier(-68,6.58-1.15,80.2,.72); // the live blackjack table keeps its own mesh
  // High-limit salon on the second floor, overlooking the cascade: an ivory marble
  // field in a black-and-gold border, velvet ropes on gilt stanchions and floor lamps.
  {
    const y=6.8,x0=-48.1,x1=-38.35,z0=76.35,z1=94.65,cx=(x0+x1)/2,cz=(z0+z1)/2;
    box(solid,0x141414,cx,y+.016,cz,x1-x0,.012,z1-z0);
    box(solid,0xe9dcc2,cx,y+.022,cz,x1-x0-.7,.012,z1-z0-.7);
    for(let z=z0+1.5;z<z1-1;z+=3)box(solid,0x1a1a1a,cx,y+.044,z,x1-x0-.9,.004,.05);
    box(metal,gilt,cx,y+.03,cz,x1-x0-.4,.006,z1-z0-.4);
    box(solid,0x141414,cx,y+.034,cz,x1-x0-.48,.006,z1-z0-.48);
    box(solid,0xe9dcc2,cx,y+.038,cz,x1-x0-.7,.006,z1-z0-.7);
    for(const z of [80.2,86.2]){
      for(let k=0;k<16;k++){const a=k*Math.PI/8,len=k%2?1.0:1.55;
        metal.beam(k%4?0xb8893e:gilt,[-44+Math.cos(a)*.3,y+.045,z+Math.sin(a)*.3],[-44+Math.cos(a)*len,y+.045,z+Math.sin(a)*len],k%2?.05:.08,.006);}
      metal.add(ring,gilt,-44,y+.045,z,3.2,.2,3.2);
    }
    const posts=[];
    for(let z=z0+.3;z<=z1-.2;z+=1.65)if(z<83.6 || z>87.2)posts.push(z);
    for(const z of posts){
      metal.add(disc,gilt,x0,y+.02,z,.3,.04,.3);metal.add(disc,gilt,x0,y+.5,z,.05,.96,.05);
      metal.add(ball,gilt,x0,y+1.0,z,.1,.1,.1);
    }
    for(let i=1;i<posts.length;i++){
      if(posts[i]-posts[i-1]>2)continue;
      const a=posts[i-1],b=posts[i],m=(a+b)/2;
      solid.add(cube,oxblood,x0,y+.84,(a+m)/2,.05,.05,(b-a)/2+.04,-.12);
      solid.add(cube,oxblood,x0,y+.84,(m+b)/2,.05,.05,(b-a)/2+.04,.12);
    }
    for(const [x,z] of [[x0+.5,z0+.5],[x0+.5,z1-.5]]){
      metal.add(disc,gilt,x,y+.03,z,.4,.06,.4);metal.add(disc,gilt,x,y+.85,z,.05,1.6,.05);
      glow.add(disc,0xffe2b0,x,y+1.75,z,.5,.4,.5);metal.add(ring,gilt,x,y+1.95,z,.52,1,.52);
    }
  }
  // Back bars on the two lower floors: walnut cabinets, mirrored and lit bottle shelves.
  for(const l of levels){
    const b=l.parts.find(p=>p.kind==='bar' && p.z>88);if(!b || l.n>1)continue;
    const y=b.base,z=b.z+b.d/2+1.05,w=b.w;
    box(solid,walnut,b.x,y+.5,z,w,1,.5);
    box(solid,0xe9dfcc,b.x,y+1.02,z,w+.06,.04,.56);
    box(metal,0x7d8a88,b.x,y+1.9,z+.2,w-.2,1.7,.03);
    for(const h of [1.35,1.85,2.35]){
      box(metal,gilt,b.x,y+h,z+.05,w-.3,.04,.32);
      box(glow,0xffd28a,b.x,y+h-.03,z-.1,w-.35,.02,.02);
      const n=Math.floor((w-.6)/.2);
      for(let k=0;k<n;k++){
        if((k+Math.round(h*10))%7===0)continue;
        const bx=b.x-(w-.6)/2+k*.2,bh=.24+.06*((k*7)%3),tint=[0x2f5d46,0x8a3b1f,0xd8c08a,0x3a2a1e,0x6c7f86,0xa8452e][(k+Math.round(h*3))%6];
        solid.add(disc,tint,bx,y+h+.02+bh/2,z+.05,.075,bh,.075);
        metal.add(disc,gilt,bx,y+h+.02+bh+.03,z+.05,.035,.06,.035);
      }
    }
    for(const u of [-1,-.33,.33,1])box(metal,gilt,b.x+u*(w/2-.05),y+1.75,z+.08,.08,1.5,.42);
    box(metal,gilt,b.x,y+2.66,z,w+.12,.1,.56);
    box(glow,0xffd28a,b.x,y+2.6,z-.29,w,.03,.03);
  }
  // Hanging double-sided zone signs.
  const hang=(key,x,y,z,w,ry=0)=>{
    const nx=Math.sin(ry)*.024,nz=Math.cos(ry)*.024;
    screens.add(plane(key),0,x+nx,y,z+nz,w,w/4,1,0,ry);screens.add(plane(key),0,x-nx,y,z-nz,w,w/4,1,0,ry+Math.PI);
    box(metal,brass,x,y,z,w*1.04+.02,w/4+.06,.03,0,ry);
    const top=ceilingAbove(y-3);for(const s of [-.4,.4])metal.beam(0x2a2a2a,[x+Math.cos(ry)*s*w,y+w/8,z-Math.sin(ry)*s*w],[x+Math.cos(ry)*s*w,top,z-Math.sin(ry)*s*w],.02);
  };
  hang('blackjack',-60,4.75,83.2,3.2);hang('slots',-43.6,4.75,82,2.8);
  hang('lounge',-64.4,4.6,88.4,3.2);hang('highLimit',-44,9.95,83.2,3);
  hang('slots',-62.4,9.95,82,2.8);
  screens.add(plane('salon'),0,-58.18,14.9,83,2,.5,1,0,Math.PI/2);
  // Lounge bar: brass-footed stools along the gaming-floor side.
  for(const l of levels){const b=l.parts.find(p=>p.kind==='bar' && p.z>88);if(!b)continue;
    for(let k=0;k<6;k++)stool(b.x-2.8+k*1.12,b.base,b.z-.95,0,.74,oxblood);}

  // Street face: a lit marquee over the north doors and rooftop letters above the drive.
  // Kept north of z 69.4 so the Falco display bay below stays clear overhead.
  const mx=-67.6;
  outside.add(plane('marquee'),0,mx,4.55,69.44,6.4,1.2,1,0,Math.PI);
  const g=exteriorGlow;
  g.add(cube,0x173734,mx,4.55,69.52,6.7,1.45,.12);
  g.add(cube,0xffd27e,mx,3.78,69.7,6.9,.06,.5);
  for(let k=0;k<26;k++){const u=-3.25+k*.26;g.add(ball,k%2?0xfff0c8:0xffc96a,mx+u,3.72,69.5,.08,.08,.08);}
  for(const x of [mx-3.2,mx+3.2])exteriorMetal.beam(brass,[x,3.75,69.5],[x,5.45,69.92],.06);
  outside.add(plane('roof'),0,-60.5,20.45,70.55,19,4.75,1,0,Math.PI);
  outside.add(plane('roof'),0,-60.5,20.45,70.65,19,4.75,1,0,0);
  for(const x of [-69,-52])exteriorMetal.beam(0x6b5236,[x,16.8,70.9],[x,22.5,70.9],.12);
  exteriorMetal.beam(0x6b5236,[-69.5,18.1,70.9],[-51.5,18.1,70.9],.1);

  const interior=new THREE.Group();interior.name='Salt Arcade gaming floor';group.add(interior);
  interior.add(carpetMesh);
  const cascade=grandCascade({interior,solid,metal,glow,box,disc,ball});
  solid.mesh(interior,stoneMat);metal.mesh(interior,metalMat);glow.mesh(interior,litMat,false);
  const screenMesh=screens.mesh(interior,screenMat,false);if(screenMesh)screenMesh.name='Salt Arcade screens and signs';
  outside.mesh(group,signMat,false);
  for(const geo of [cube,disc,ball,ring,half,circle,wheelDisc,...Object.values(planes)])geo.dispose();
  return {
    handles:p=>handled.has(p)||!!p.cascade,
    update(dt,local){
      pulse.value=(pulse.value+dt)%600;cascade.update(dt);
      interior.visible=Math.hypot(local.x+54,local.z-82)<80 && local.y<24;
    },
  };
}
