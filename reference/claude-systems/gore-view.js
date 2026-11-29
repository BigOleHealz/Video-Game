import * as THREE from 'three';
import {MAP,groundHeight,solidTopAt} from './world.js';

// Client-only blood. Every effect is derived from shot events and actor state
// the server already sends, so it adds no network traffic. Each layer is one
// instanced draw with a fixed capacity; the oldest entry is recycled first.
export const GORE_LIMITS=Object.freeze({drops:320,mist:48,decals:220,wounds:160,woundsPerActor:6,viewRange:110});

const UP=new THREE.Vector3(0,1,0);
const BLOOD=[0x7c0709,0x5e0406,0x941012,0x480305];
const TISSUE=[0x7d1f24,0xa4464d,0x5c1418,0x8e2d33];
const BONE=0xd9cbb3;
const BRAIN=[0xd7a19c,0xc3837f,0xe4b8b0,0xa8636a];
const BRAIN_FLAG=10; // added to a decal kind: pink-grey matter flecks through the blood
const LIMBS=new Set(['leftArm','rightArm','leftLeg','rightLeg']);
// Joint segments of the ranger rig in each joint's local space: [key,yStart,yEnd,minRadius,maxRadius].
const SEGMENTS=[['head',.04,.30,.075,.115],['upper',.98,1.47,.10,.19],['body',.80,1.0,.10,.17],
  ['arm',-.275,0,.040,.070],['forearm',-.265,0,.035,.060],['leg',-.405,0,.055,.090],['knee',-.395,0,.045,.075]];
const DECAL_SPLAT=0,DECAL_POOL=1,DECAL_WALL=2;

const fogVertex=`#include <fog_pars_vertex>`;
const decalVertex=`attribute vec4 stamp;uniform float now;varying vec2 vUv;varying vec4 vStamp;varying float vAge;
  ${fogVertex}
  void main(){vUv=uv;vStamp=stamp;vAge=now-stamp.x;
    vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }`;
const decalFragment=`uniform float now;varying vec2 vUv;varying vec4 vStamp;varying float vAge;
  #include <fog_pars_fragment>
  float hash(float n){return fract(sin(n)*43758.5453);}
  // Sine-free hash: large sin() arguments lose precision on some GPUs and stipple.
  float hash2(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
  float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    float a=hash2(i),b=hash2(i+vec2(1,0)),c=hash2(i+vec2(0,1)),d=hash2(i+vec2(1,1));
    return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
  void main(){
    float seed=vStamp.z,brain=step(9.5,vStamp.w),kind=floor(vStamp.w-10.*brain+.5),life=vStamp.y,age=vAge;
    if(age<0. || age>life)discard;
    bool pool=kind>.5 && kind<1.5, wall=kind>1.5;
    vec2 c=vUv*2.-1.;
    if(wall)c=vec2(c.x,(vUv.y-.75)*4.);
    float grow=pool ? .18+.82*smoothstep(0.,1.,clamp(age/9.,0.,1.)) : .72+.28*clamp(age/.1,0.,1.);
    float a=atan(c.y,c.x),r=length(c);
    float wobble=pool ? .07*sin(a*3.+seed*5.)+.05*sin(a*7.-seed*9.)
      : .16*sin(a*5.+seed*6.)+.09*sin(a*11.+seed*13.)+.05*sin(a*3.-seed*4.);
    float edge=(pool ? .78 : .52)*grow*(1.+wobble);
    float body=1.-smoothstep(edge-.05,edge,r);
    if(!pool)for(int i=0;i<6;i++){
      float fi=float(i),ang=hash(seed*7.1+fi)*6.2832,dist=(.62+.33*hash(seed*3.7+fi*1.3))*grow;
      float rad=.035+.06*hash(seed*1.9+fi*2.1);
      body=max(body,1.-smoothstep(rad-.025,rad,length(c-vec2(cos(ang),sin(ang))*dist)));
    }
    if(wall)for(int i=0;i<3;i++){
      float fi=float(i),x=(hash(seed+fi*4.3)-.5)*.9,w=.035+.04*hash(seed*2.+fi);
      float run=(.18+.52*hash(seed*5.+fi))*smoothstep(0.,6.,age);
      float y=.75-vUv.y;
      float line=(1.-smoothstep(w*.6,w,abs(c.x-x)))*step(0.,y)*(1.-smoothstep(run-.02,run,y));
      float bead=1.-smoothstep(w*1.2,w*1.6,length(vec2(c.x-x,(y-run)*4.)));
      body=max(body,max(line,bead*step(.01,run)));
    }
    if(body<.01)discard;
    float depth=pool ? smoothstep(edge,0.,r) : 1.-r/max(edge,.001)*.5;
    vec3 wet=mix(vec3(.20,.007,.010),vec3(.10,.003,.005),clamp(depth,0.,1.));
    vec3 dried=vec3(.065,.012,.008);
    vec3 col=mix(wet,dried,smoothstep(6.,45.,age));
    if(brain>.5){
      // Lumpy brain matter sits in the blood and greys as it dries.
      vec2 q=c*4.+fract(seed*.137)*13.;
      float lump=noise(q)*.65+noise(q*2.3+7.)*.35;
      float matter=smoothstep(.55,.72,lump)*smoothstep(edge,edge*.45,r);
      col=mix(col,mix(vec3(.52,.24,.23),vec3(.30,.20,.19),smoothstep(10.,60.,age)),matter*.85);
    }
    float shine=pool ? pow(max(0.,1.-length(c-vec2(-.2,.25))/max(edge*.55,.001)),3.)*.10*(1.-smoothstep(10.,40.,age)) : 0.;
    col+=vec3(shine,shine*.6,shine*.6);
    float fade=1.-smoothstep(life*.72,life,age);
    gl_FragColor=vec4(col,body*fade*.94);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;
const mistVertex=`attribute float puff;varying vec2 vUv;varying float vPuff;
  ${fogVertex}
  void main(){vUv=uv;vPuff=puff;
    vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }`;
const mistFragment=`varying vec2 vUv;varying float vPuff;
  #include <fog_pars_fragment>
  void main(){
    vec2 c=vUv*2.-1.;float r=length(c);
    float lumps=.78+.22*sin(c.x*7.+vPuff*11.)*sin(c.y*6.-vPuff*5.);
    float alpha=vPuff*(1.-smoothstep(.15,1.,r))*lumps;
    if(alpha<.004)discard;
    gl_FragColor=vec4(vec3(.17,.006,.010),alpha);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

function woundGeometry(){
  // A flattened dome whose pole is the dark wound centre; vertex colours shade
  // it out to a wet stain so one instance reads as hole and bleed together.
  const geo=new THREE.SphereGeometry(1,10,6,0,Math.PI*2,0,Math.PI/2).rotateX(Math.PI/2);
  const colors=[],p=geo.attributes.position,hole=new THREE.Color(0x150102),stain=new THREE.Color(0x6a080b),mixed=new THREE.Color();
  for(let i=0;i<p.count;i++){
    const t=Math.min(1,Math.hypot(p.getX(i),p.getY(i)));
    mixed.copy(hole).lerp(stain,Math.pow(t,.6));colors.push(mixed.r,mixed.g,mixed.b);
  }
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return geo;
}

export function goreView(scene,{random=Math.random,avatars=null}={}){
  const L=GORE_LIMITS;
  let time=0;
  const camPos=new THREE.Vector3(),camQuat=new THREE.Quaternion();
  let haveCamera=false;
  const dummy=new THREE.Object3D(),shade=new THREE.Color(),tmp=new THREE.Vector3(),tmp2=new THREE.Vector3();
  const spinStep=new THREE.Quaternion(),spurtAt=new THREE.Vector3(),spurtDir=new THREE.Vector3();
  const matrix=new THREE.Matrix4(),axisX=new THREE.Vector3(),axisY=new THREE.Vector3(),axisZ=new THREE.Vector3();

  // Droplets and tissue: lit so they sit in the scene's light and shade.
  const drops=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),
    new THREE.MeshStandardMaterial({roughness:.28,metalness:0}),L.drops);
  drops.name='Blood droplets';drops.count=0;drops.frustumCulled=false;
  drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);drops.setColorAt(0,shade.setHex(BLOOD[0]));
  scene.add(drops);
  const particles=[];

  // Mist: camera-facing soft puffs with per-instance opacity.
  const mistGeo=new THREE.PlaneGeometry(1,1);
  const puffAlpha=new THREE.InstancedBufferAttribute(new Float32Array(L.mist),1).setUsage(THREE.DynamicDrawUsage);
  mistGeo.setAttribute('puff',puffAlpha);
  const mist=new THREE.InstancedMesh(mistGeo,new THREE.ShaderMaterial({
    uniforms:THREE.UniformsUtils.clone(THREE.UniformsLib.fog),vertexShader:mistVertex,fragmentShader:mistFragment,
    transparent:true,depthWrite:false,fog:true}),L.mist);
  mist.name='Blood mist';mist.count=0;mist.frustumCulled=false;mist.renderOrder=6;
  mist.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(mist);
  const puffs=[];

  // Decals: splats, pools and wall runs; the shader grows, dries and fades them.
  const decalGeo=new THREE.PlaneGeometry(1,1);
  const stamps=new THREE.InstancedBufferAttribute(new Float32Array(L.decals*4),4).setUsage(THREE.DynamicDrawUsage);
  decalGeo.setAttribute('stamp',stamps);
  const decalMat=new THREE.ShaderMaterial({
    uniforms:{...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),now:{value:0}},
    vertexShader:decalVertex,fragmentShader:decalFragment,transparent:true,depthWrite:false,fog:true,
    polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-4});
  const decals=new THREE.InstancedMesh(decalGeo,decalMat,L.decals);
  decals.name='Blood decals';decals.count=0;decals.frustumCulled=false;decals.renderOrder=2;
  decals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(decals);
  let decalCursor=0;

  // Wounds ride on avatar joints; one instanced draw for every character.
  const woundMesh=new THREE.InstancedMesh(woundGeometry(),
    new THREE.MeshStandardMaterial({vertexColors:true,roughness:.22,metalness:0}),L.wounds);
  woundMesh.name='Character wounds';woundMesh.count=0;woundMesh.frustumCulled=false;
  woundMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(woundMesh);
  const wounds=[];
  const spurts=[];
  const tracked=new WeakMap();

  const near=(p,range=L.viewRange)=>!haveCamera || camPos.distanceToSquared(p)<range*range;
  const detail=p=>!haveCamera ? 1 : Math.max(.35,1-Math.max(0,Math.sqrt(camPos.distanceToSquared(p))-30)/80);
  const pick=list=>list[Math.floor(random()*list.length)];

  function drop(pos,vel,size,color,life,{chunk=false,floor=-Infinity,leave=0,stretch=true,brain=false,flat=false}={}){
    if(particles.length>=L.drops)particles.shift();
    particles.push({pos:pos.clone(),vel:vel.clone(),size,color,life,remaining:life,chunk,floor,leave,stretch,brain,flat,
      spin:chunk?new THREE.Quaternion().setFromEuler(new THREE.Euler(random()*6,random()*6,random()*6)):null,
      axis:chunk?new THREE.Vector3(random()-.5,random()-.5,random()-.5).normalize():null,settled:false});
  }
  function puff(pos,vel,from,to,life,alpha){
    if(puffs.length>=L.mist)puffs.shift();
    puffs.push({pos:pos.clone(),vel:vel.clone(),from,to,life,remaining:life,alpha});
  }
  function stamp(position,normal,yaw,width,length,life,kind){
    axisZ.copy(normal);
    if(Math.abs(normal.y)>.7){
      axisY.set(Math.sin(yaw),0,Math.cos(yaw));axisX.crossVectors(axisY,axisZ).normalize();axisY.crossVectors(axisZ,axisX);
    }else{
      axisY.copy(UP);axisX.crossVectors(axisY,axisZ).normalize();axisY.crossVectors(axisZ,axisX);
    }
    matrix.makeBasis(axisX,axisY,axisZ).scale(tmp2.set(width,length,1)).setPosition(position);
    decals.setMatrixAt(decalCursor,matrix);
    stamps.setXYZW(decalCursor,time,life,random()*97,kind);
    decals.count=Math.min(L.decals,decals.count+1);decalCursor=(decalCursor+1)%L.decals;
    decals.instanceMatrix.needsUpdate=true;stamps.needsUpdate=true;
  }
  function floorAt(x,y,z,world){
    const floor=groundHeight(x,z,y+.35,world?.doors);
    return Number.isFinite(floor) ? floor : -Infinity;
  }
  function groundSplat(x,y,z,size,yaw,stretch,world,life=55,brain=false){
    const floor=floorAt(x,y,z,world);
    if(!(floor>MAP.waterY+.03) || y-floor>2.4)return;
    stamp(tmp.set(x,floor+.022,z),UP,yaw,size,size*stretch,life,DECAL_SPLAT+(brain?BRAIN_FLAG:0));
  }
  // March a short way past the wound; the first solid column becomes the wall.
  // Walls are treated as axis-aligned, which matches most of the map's boxes.
  const wallNormal=new THREE.Vector3(),wallAt=new THREE.Vector3();
  function wallSplat(point,dir,size,world,brain=false){
    const flat=Math.hypot(dir.x,dir.z);
    if(flat<.3)return false;
    const dx=dir.x/flat,dz=dir.z/flat,step=.2,y=point.y;
    let px=point.x,pz=point.z;
    for(let d=step;d<=2.6;d+=step){
      const nx=point.x+dx*d,nz=point.z+dz*d;
      if(solidTopAt(nx,nz,world?.hp,0,y,world?.doors)>y+.03){
        const xWall=solidTopAt(nx,pz,world?.hp,0,y,world?.doors)>y+.03;
        if(xWall)wallNormal.set(-Math.sign(dx),0,0);else wallNormal.set(0,0,-Math.sign(dz));
        // The blob sits in the top quarter of a quad twice as tall as wide.
        wallAt.set((px+nx)/2,y-size*.5,(pz+nz)/2).addScaledVector(wallNormal,.03);
        stamp(wallAt,wallNormal,0,size,size*2,brain?75:60,DECAL_WALL+(brain?BRAIN_FLAG:0));
        return true;
      }
      px=nx;pz=nz;
    }
    return false;
  }
  function spray(point,dir,count,speed,cone,size,floor,leaveEvery){
    for(let i=0;i<count;i++){
      const v=tmp.set(random()-.5,random()-.5,random()-.5).multiplyScalar(cone*2).add(dir).normalize()
        .multiplyScalar(speed*(.45+.75*random()));
      v.y+=.4*random();
      drop(point,v,size*(.55+.9*random()),pick(BLOOD),.55+.6*random(),{floor,leave:leaveEvery&&i%leaveEvery===0?1:0});
    }
  }
  function mistBurst(point,dir,count,scale){
    for(let i=0;i<count;i++){
      const v=tmp.set(random()-.5,random()*.4,random()-.5).multiplyScalar(.8).addScaledVector(dir,.9+1.4*random());
      puff(point,v,.10*scale,(.45+.45*random())*scale,.45+.55*random(),.42+.25*random());
    }
  }
  function gibs(point,count,scale,floor){
    for(let i=0;i<count;i++){
      const a=random()*Math.PI*2,s=(1.2+3.2*random())*scale;
      const v=tmp.set(Math.cos(a)*s,(1.6+3.4*random())*scale,Math.sin(a)*s);
      const bone=i%5===4;
      drop(point,v,(bone ? .015+.018*random() : .024+.04*random())*scale,bone?BONE:pick(TISSUE),14+6*random(),{chunk:true,floor,leave:1});
    }
  }
  // A killing headshot: the skull bursts, brain matter and bone fly out mostly
  // along the shot, and anything they reach is painted with blood and brain.
  function headExplosion(at,dir,floor,world,n){
    const out=new THREE.Vector3();
    for(let i=0;i<n(18);i++){
      out.set(random()-.5,random()*.9,random()-.5).multiplyScalar(1.6).addScaledVector(dir,.9+random()).normalize()
        .multiplyScalar(2.6+4.2*random());
      drop(at,out,.026+.04*random(),pick(BRAIN),16+6*random(),{chunk:true,floor,leave:1,brain:true});
    }
    for(let i=0;i<n(10);i++){
      out.set(random()-.5,random()*.8,random()-.5).multiplyScalar(2).addScaledVector(dir,.6).normalize().multiplyScalar(3+4*random());
      drop(at,out,.02+.025*random(),i%3?BONE:0xc9b49a,16+6*random(),{chunk:true,floor,leave:i%2,flat:true});
    }
    for(let i=0;i<n(26);i++){
      out.set(random()-.5,random()*1.2,random()-.5).multiplyScalar(2.2).addScaledVector(dir,.7).normalize().multiplyScalar(3+5*random());
      drop(at,out,.012+.018*random(),pick(BLOOD),.6+.7*random(),{floor,leave:i%3===0?1:0});
    }
    mistBurst(at,dir,n(4),2.4);
    mistBurst(at,UP,n(3),2);
    // Paint the wall behind the victim and a fan of nearby surfaces.
    wallSplat(at,dir,1.5,world,true);
    const yaw=Math.atan2(dir.x,dir.z);
    for(let i=0;i<4;i++){
      const a=yaw+(i-1.5)*.75+(random()-.5)*.3;
      wallSplat(at,out.set(Math.sin(a),0,Math.cos(a)),.7+.4*random(),world,true);
    }
    for(let i=0;i<4;i++){
      const a=yaw+(random()-.5)*2.2,d=.9+2.2*random();
      groundSplat(at.x+Math.sin(a)*d,at.y,at.z+Math.cos(a)*d,.45+.5*random(),a,1.3+random(),world,75,true);
    }
  }
  function findAvatar(id,point){
    if(!avatars)return null;
    const exact=id!=null && avatars.get(id);
    if(exact?.root)return exact;
    let best=null,bestD=1.1;
    for(const a of avatars.values()){
      if(!a?.root?.visible)continue;
      const p=a.root.position,d=Math.hypot(p.x-point.x,p.z-point.z);
      if(d<bestD && point.y>p.y-.3 && point.y<p.y+2.2){best=a;bestD=d;}
    }
    return best;
  }
  function jointOf(avatar,key,side){
    if(key==='head'||key==='upper'||key==='body')return avatar[key];
    return avatar.limbs?.[side]?.[key];
  }
  function addWound(avatar,point,dir,scale){
    if(!avatar?.limbs || !avatar.upper)return;
    let best=null,bestD=Infinity,local=new THREE.Vector3();
    for(const [key,y0,y1,rMin,rMax] of SEGMENTS)for(const side of key==='head'||key==='upper'||key==='body'?[0]:[0,1]){
      const joint=jointOf(avatar,key,side);
      if(!joint || !joint.visible)continue;
      joint.updateWorldMatrix(true,false);
      const p=tmp.copy(point).applyMatrix4(matrix.copy(joint.matrixWorld).invert());
      const y=THREE.MathUtils.clamp(p.y,y0,y1);
      const d=Math.hypot(p.x,p.y-y,p.z)-rMin;
      if(d<bestD){bestD=d;best={joint,y,rMin,rMax};local.copy(p);}
    }
    if(!best || bestD>.35)return;
    const radial=new THREE.Vector3(local.x,0,local.z);
    if(radial.lengthSq()<1e-6){
      const back=dir.clone().negate().transformDirection(matrix.copy(best.joint.matrixWorld).invert());
      radial.set(back.x,0,back.z);
      if(radial.lengthSq()<1e-6)radial.set(0,0,1);
    }
    radial.normalize();
    const r=THREE.MathUtils.clamp(Math.hypot(local.x,local.z),best.rMin,best.rMax);
    const entry=new THREE.Vector3(radial.x*r,best.y,radial.z*r);
    const own=wounds.filter(w=>w.avatar===avatar && !w.stump);
    if(own.length>=L.woundsPerActor)wounds.splice(wounds.indexOf(own[0]),1);
    if(wounds.length>=L.wounds)wounds.shift();
    const size=.032*scale*(.85+.3*random());
    wounds.push({avatar,joint:best.joint,matrix:new THREE.Matrix4().compose(entry,
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),radial),new THREE.Vector3(size,size,size*.28))});
    // Exit wounds are wider and sit opposite the entry, through the limb axis.
    if(scale>=1 && wounds.length<L.wounds){
      const exitSize=size*1.7;
      wounds.push({avatar,joint:best.joint,matrix:new THREE.Matrix4().compose(new THREE.Vector3(-entry.x,entry.y,-entry.z),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),radial.clone().negate()),new THREE.Vector3(exitSize,exitSize,exitSize*.28))});
    }
  }
  function stumpFor(avatar,part){
    if(!avatar?.limbs)return null;
    if(part==='head')return {parent:avatar.upper,joint:avatar.head,size:.07};
    const side=part.startsWith('left')?0:1,limb=avatar.limbs[side];
    if(!limb)return null;
    return part.endsWith('Arm') ? {parent:avatar.upper,joint:limb.arm,size:.055} : {parent:avatar.body,joint:limb.leg,size:.075};
  }
  function addStump(avatar,part){
    const s=stumpFor(avatar,part);
    if(!s?.parent || !s.joint)return null;
    if(wounds.some(w=>w.avatar===avatar && w.stump===part))return s;
    if(wounds.length>=L.wounds)wounds.shift();
    wounds.push({avatar,joint:s.parent,stump:part,matrix:new THREE.Matrix4().compose(s.joint.position.clone(),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),part==='head'?UP:part.endsWith('Arm')?
        new THREE.Vector3(Math.sign(s.joint.position.x)||1,0,0):new THREE.Vector3(0,-1,0)),
      new THREE.Vector3(s.size,s.size,s.size*.55))});
    return s;
  }

  // Bullet, blade or missile contact on a character. `part` is the server's
  // injury name (headPop, torso, a severed limb, dogHead) or null for a graze.
  function hit({part=null,point,from,targetId=null,headshot=false,world=null}){
    if(!point)return;
    const at=new THREE.Vector3().copy(point);
    if(!near(at))return;
    const dir=from ? at.clone().sub(tmp.copy(from)) : new THREE.Vector3(0,0,1);
    if(dir.lengthSq()<1e-8)dir.set(0,0,1);
    dir.normalize();
    const k=detail(at),floor=floorAt(at.x,at.y,at.z,world);
    const fatalHead=part==='headPop'||part==='dogHead',severed=LIMBS.has(part);
    const heavy=fatalHead ? 1 : severed ? .75 : headshot ? .6 : .4;
    const n=c=>Math.max(1,Math.round(c*k));
    // Exit spray carries along the shot; a little back-spatter returns toward the shooter.
    spray(at,dir,n(10+30*heavy),3.2+3.5*heavy,.28+.25*heavy,.016,floor,3);
    spray(at,dir.clone().negate(),n(3+6*heavy),1.4+1.2*heavy,.45,.012,floor,0);
    mistBurst(at,dir,n(1+4*heavy),.8+1.1*heavy);
    if(part==='headPop')headExplosion(at,dir,floor,world,n);
    else if(fatalHead){
      gibs(at,n(7),1,floor);
      mistBurst(at,UP,n(2),1.6);
    }
    const flat=Math.hypot(dir.x,dir.z),yaw=Math.atan2(dir.x,dir.z);
    // Blood that reaches the floor beyond the victim lands as a directional streak.
    groundSplat(at.x+dir.x*(.5+heavy),at.y,at.z+dir.z*(.5+heavy),.35+.7*heavy,yaw,1.2+1.4*flat,world);
    groundSplat(at.x,at.y,at.z,.22+.35*heavy,yaw,1,world);
    if(heavy>=.4)wallSplat(at,dir,.35+.65*heavy,world);
    const avatar=findAvatar(targetId,at);
    if(avatar && part!=='dogHead'){
      if(severed || part==='headPop'){
        const s=addStump(avatar,part==='headPop'?'head':part);
        if(s)spurts.push({parent:s.parent,offset:s.joint.position.clone(),part,until:time+(part==='headPop'?2.2:3.4),next:time+.12,
          outward:part==='headPop'?UP.clone():part.endsWith('Arm')?new THREE.Vector3(Math.sign(s.joint.position.x)||1,0,0):new THREE.Vector3(0,-1,0)});
      }else addWound(avatar,at,dir,part==='torso'||headshot?1:.8);
    }
  }
  // Explosive death: the server hides the body and sends its blast centre.
  function blast(center,size=1,world=null){
    const at=new THREE.Vector3().copy(center);
    if(!near(at,L.viewRange*1.4))return;
    const k=detail(at),n=c=>Math.max(1,Math.round(c*k));
    const floor=floorAt(at.x,at.y,at.z,world);
    for(let i=0;i<n(46*size);i++){
      const a=random()*Math.PI*2,s=(2+5*random())*size;
      drop(at,tmp2.set(Math.cos(a)*s,(1+4.5*random())*size,Math.sin(a)*s),(.012+.02*random())*size,pick(BLOOD),.7+.7*random(),{floor,leave:i%4===0?1:0});
    }
    gibs(at,n(18*size),size,floor);
    for(let i=0;i<n(7);i++){
      const a=random()*Math.PI*2;
      puff(at,tmp2.set(Math.cos(a)*1.8,.6+random(),Math.sin(a)*1.8).multiplyScalar(size),.3*size,(1.2+1.2*random())*size,.9+.6*random(),.5);
    }
    for(let i=0;i<5;i++){
      const a=i*1.256+random()*.6,d=(.8+1.6*random())*size;
      groundSplat(at.x+Math.cos(a)*d,at.y,at.z+Math.sin(a)*d,(.5+.6*random())*size,Math.atan2(Math.cos(a),Math.sin(a)),1.5+random(),world,70);
    }
    const ground=floorAt(at.x,at.y,at.z,world);
    if(ground>MAP.waterY+.03 && at.y-ground<2.4)stamp(tmp.set(at.x,ground+.024,at.z),UP,random()*6,2.1*size,2.1*size,80,DECAL_POOL);
    for(let i=0;i<4;i++){
      const a=random()*Math.PI*2;
      wallSplat(at,tmp2.set(Math.cos(a),0,Math.sin(a)).clone(),.9*size,world);
    }
  }
  // Pools under bodies and stumps on characters who lost parts before we saw the shot.
  function trackActor(avatar,state,world){
    if(!avatar || !state)return;
    let t=tracked.get(avatar);
    if(!t){t={dead:false,poolAt:0,pooled:false,hp:state.hp};tracked.set(avatar,t);}
    const lost=state.lostParts;
    if(lost)for(const part of Object.keys(lost))if(part!=='torso' && (part!=='head' || state.dead))addStump(avatar,part);
    if(state.dead && !t.dead){t.dead=true;t.poolAt=time+.9;t.poolBy=time+4.5;t.pooled=false;t.still=0;t.last=null;}
    if(!state.dead && t.dead){t.dead=false;forget(avatar,false);}
    // A heal or respawn closes the wounds the previous life collected.
    if(Number.isFinite(state.hp) && Number.isFinite(t.hp) && state.hp>t.hp)clearWounds(avatar);
    t.hp=state.hp;
    if(t.dead && !t.pooled && time>=t.poolAt){
      if(state.swimming || state.deathKind==='blast' || !avatar.root?.visible){t.pooled=true;return;}
      // Wait for a ragdoll to come to rest (thrown bodies travel for a few seconds).
      const hips=(avatar.body??avatar.root).getWorldPosition(new THREE.Vector3());
      const frame=Math.max(1e-3,time-(t.lastTime??time-1/60));
      const speed=t.last ? hips.distanceTo(t.last)/frame : Infinity;
      t.last=hips;t.lastTime=time;
      t.still=speed<.25 ? t.still+frame : 0;
      if(t.still<.35 && time<t.poolBy)return;
      t.pooled=true;
      if(!near(hips))return;
      const ground=floorAt(hips.x,hips.y,hips.z,world);
      if(!(ground>MAP.waterY+.04) || hips.y-ground>1.2)return;
      const extra=lost ? Object.keys(lost).length*.25 : 0;
      stamp(tmp.set(hips.x,ground+.026,hips.z),UP,random()*6,1.25+extra,1.05+extra,75,DECAL_POOL);
    }
  }
  function clearWounds(avatar){
    for(let i=wounds.length-1;i>=0;i--)if(wounds[i].avatar===avatar && !wounds[i].stump)wounds.splice(i,1);
  }
  function forget(avatar,all=true){
    for(let i=wounds.length-1;i>=0;i--)if(wounds[i].avatar===avatar)wounds.splice(i,1);
    for(let i=spurts.length-1;i>=0;i--)if(avatar.upper===spurts[i].parent || avatar.body===spurts[i].parent)spurts.splice(i,1);
    if(all)tracked.delete(avatar);
  }
  function visibleChain(node){
    for(let n=node;n;n=n.parent){if(!n.visible)return false;if(n.parent===null)return n===scene;}
    return false;
  }

  // Call once per frame after characters are posed and the camera is placed.
  function update(dt,camera,world=null){
    time+=dt;decalMat.uniforms.now.value=time;
    if(camera){camera.getWorldPosition(camPos);camera.getWorldQuaternion(camQuat);haveCamera=true;}
    for(let i=spurts.length-1;i>=0;i--){
      const s=spurts[i];
      if(time>=s.until || !visibleChain(s.parent)){spurts.splice(i,1);continue;}
      if(time<s.next)continue;
      // Pulses weaken as the stump bleeds out.
      const left=(s.until-time)/3.4;
      s.next=time+.28+.12*random();
      s.parent.updateWorldMatrix(true,false);
      const origin=s.parent.localToWorld(spurtAt.copy(s.offset));
      const outward=spurtDir.copy(s.outward).transformDirection(s.parent.matrixWorld);
      outward.y+=.35;outward.normalize();
      const floor=floorAt(origin.x,origin.y,origin.z,world);
      spray(origin,outward,Math.max(2,Math.round(6*left+2)),1.4+2.4*left,.18,.014,floor,4);
    }
    let write=0;
    for(const p of particles){
      p.remaining-=dt;
      if(p.remaining<=0)continue;
      if(!p.settled){
        p.vel.y-=9.8*dt;
        p.vel.multiplyScalar(p.chunk ? 1 : Math.max(0,1-.6*dt));
        p.pos.addScaledVector(p.vel,dt);
        if(p.pos.y<=p.floor+p.size*.5){
          if(p.floor<=MAP.waterY+.02){p.remaining=0;continue;}
          if(p.leave){
            const speed=Math.hypot(p.vel.x,p.vel.z);
            groundSplat(p.pos.x,p.floor+.3,p.pos.z,(p.chunk?3.2:5.5)*p.size+.04,Math.atan2(p.vel.x,p.vel.z),1+Math.min(2.2,speed*.35),world,55,p.brain);
            p.leave=0;
          }
          if(p.chunk && Math.abs(p.vel.y)>1.4){
            p.pos.y=p.floor+p.size*.5;p.vel.y*=-.28;p.vel.x*=.55;p.vel.z*=.55;
          }else if(p.chunk){
            p.pos.y=p.floor+p.size*.35;p.vel.set(0,0,0);p.settled=true;
          }else{p.remaining=0;continue;}
        }
      }
      const shrink=Math.min(1,p.remaining/(p.chunk?1.2:.12));
      dummy.position.copy(p.pos);
      if(p.chunk){
        if(!p.settled)p.spin.multiply(spinStep.setFromAxisAngle(p.axis,dt*9));
        dummy.quaternion.copy(p.spin);
        if(p.flat)dummy.scale.set(p.size*1.5,p.size*.22,p.size*1.1).multiplyScalar(shrink);
        else dummy.scale.set(p.size,p.size*.7,p.size*1.2).multiplyScalar(shrink);
      }else{
        const speed=p.vel.length();
        if(speed>.05)dummy.quaternion.setFromUnitVectors(UP,tmp2.copy(p.vel).divideScalar(speed));else dummy.quaternion.identity();
        const stretch=p.stretch ? 1+Math.min(4,speed*.22) : 1;
        dummy.scale.set(p.size,p.size*stretch,p.size).multiplyScalar(shrink);
      }
      dummy.updateMatrix();drops.setMatrixAt(write,dummy.matrix);
      drops.setColorAt(write,shade.setHex(p.color));
      particles[write++]=p;
    }
    particles.length=write;drops.count=write;
    if(write){drops.instanceMatrix.needsUpdate=true;drops.instanceColor.needsUpdate=true;}

    write=0;
    for(const m of puffs){
      m.remaining-=dt;
      if(m.remaining<=0)continue;
      const t=1-m.remaining/m.life;
      m.vel.multiplyScalar(Math.max(0,1-3.2*dt));m.vel.y-=.35*dt;
      m.pos.addScaledVector(m.vel,dt);
      const size=m.from+(m.to-m.from)*(1-(1-t)*(1-t));
      dummy.position.copy(m.pos);dummy.quaternion.copy(camQuat);dummy.scale.set(size,size,size);
      dummy.updateMatrix();mist.setMatrixAt(write,dummy.matrix);
      puffAlpha.setX(write,m.alpha*(1-t)*(1-t));
      puffs[write++]=m;
    }
    puffs.length=write;mist.count=write;
    if(write){mist.instanceMatrix.needsUpdate=true;puffAlpha.needsUpdate=true;}

    write=0;
    for(const w of wounds){
      if(!visibleChain(w.joint) || !w.avatar.root?.visible)continue;
      w.joint.updateWorldMatrix(true,false);
      woundMesh.setMatrixAt(write++,matrix.multiplyMatrices(w.joint.matrixWorld,w.matrix));
    }
    woundMesh.count=write;
    if(write)woundMesh.instanceMatrix.needsUpdate=true;
  }
  function clear(){
    particles.length=0;puffs.length=0;wounds.length=0;spurts.length=0;
    drops.count=mist.count=decals.count=woundMesh.count=0;decalCursor=0;
  }
  return {hit,blast,trackActor,forget,update,clear,
    stats:()=>({drops:particles.length,mist:puffs.length,decals:decals.count,wounds:wounds.length,spurts:spurts.length}),
    meshes:{drops,mist,decals,wounds:woundMesh}};
}
