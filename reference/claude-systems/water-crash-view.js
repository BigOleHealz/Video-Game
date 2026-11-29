import * as THREE from 'three';
import {helicopterKinds,jetKinds} from './aircraft-fleet.js';

// Client-only water effects for vehicles that crash into water and for hulls
// going down: an impact crown and drops, a foam ring with ripples, then a
// boil of bubbles over the sinking wreck, floating debris and an oil sheen.
// Everything is pooled: 4 crown curtains, 10 surface decals, and the shared
// particle and puff pools the scene already caps.

const decalShader={
  vertexShader:`varying vec2 q;void main(){q=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`uniform float age,life,seed,mode,strength;varying vec2 q;
    float hash(vec2 p){return fract(sin(dot(p,vec2(37.13,21.79)))*32137.42);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
    void main(){
      float t=age/life,r=length(q),n=noise(q*5.+seed)*.65+noise(q*13.-seed+age*.6)*.35;
      float fade=(1.-smoothstep(.55,1.,t))*smoothstep(0.,.04,age);
      vec3 col=vec3(.86,.94,.92);float a=0.;
      if(mode<.5){
        float crest=.18+.62*(1.-exp(-2.6*age));
        float ring=(1.-smoothstep(.0,.14+.1*t,abs(r+.12*(n-.5)-crest)))*smoothstep(.3,.75,n+.2);
        float stain=(1.-smoothstep(.0,crest,r))*smoothstep(.45,.85,n)*.6*(1.-t);
        float ripple=(.5+.5*sin((r-age*.42)*46.))*smoothstep(crest,crest+.08,r)*(1.-smoothstep(crest+.1,1.,r));
        a=1.3*max(ring,stain)+.3*ripple*(1.-t);
      }else if(mode<1.5){
        float churn=noise(q*7.+vec2(age*1.7,-age*1.3)+seed)*.6+noise(q*17.-age*2.3)*.4;
        float pulse=.75+.25*sin(age*9.+seed);
        a=(1.-smoothstep(.25,.95,r+.25*(churn-.5)))*smoothstep(.38,.72,churn)*pulse;
        float pop=step(.93,hash(floor(q*22.)+floor(age*6.)))*(1.-smoothstep(.2,.8,r));
        a=max(a,pop);
      }else{
        float edge=1.-smoothstep(.55,1.,r+.35*(n-.5));
        vec3 sheen=.5+.5*cos(6.2831*(n*1.6+r*.8+vec3(0.,.33,.67)));
        col=mix(vec3(.05,.06,.06),sheen*.35,.55);
        a=edge*(.5+.25*n);
      }
      gl_FragColor=vec4(col,clamp(a*fade*strength,0.,.95));
      #include <colorspace_fragment>
    }`,
};
const crownShader={
  vertexShader:`uniform float age,size,height;varying vec2 v;
    void main(){v=uv;float t=age/1.35;
      float rise=height*sin(min(1.,t*3.)*1.5708)*(1.-.85*smoothstep(.45,1.,t));
      vec3 p=position;float h=p.y+.5;
      float spread=size*(.42+.55*(1.-exp(-3.*t)))*(1.+.55*h*h);
      p.xz*=spread;p.y=h*rise;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
  fragmentShader:`uniform float age,seed;varying vec2 v;
    float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
    void main(){float t=age/1.35;
      float fingers=noise(vec2(v.x*38.+seed,v.y*1.6))*.7+noise(vec2(v.x*90.,v.y*4.-age*2.))*.3;
      float reach=1.05-.45*t;fingers=.5+.5*fingers;
      float a=1.-smoothstep(reach*fingers-.06,reach*fingers+.02,v.y);
      a*=.75+.25*noise(vec2(v.x*120.,v.y*30.+seed));
      a*=1.-smoothstep(.6,1.,t);
      vec3 col=mix(vec3(.56,.74,.74),vec3(.94,.98,.97),smoothstep(0.,.7,v.y));
      gl_FragColor=vec4(col,clamp(a,0.,1.)*.92);
      #include <colorspace_fragment>
    }`,
};

export function waterCrashView(scene,{puff,particle,random,waterY}){
  const plane=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  const decals=Array.from({length:10},()=>{
    const uniforms={age:{value:0},life:{value:1},seed:{value:0},mode:{value:0},strength:{value:1}};
    const mesh=new THREE.Mesh(plane,new THREE.ShaderMaterial({uniforms,...decalShader,
      transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3}));
    mesh.visible=false;mesh.renderOrder=1;mesh.name='Water crash decal';scene.add(mesh);
    return {mesh,uniforms,active:false,follow:null};
  });
  const tube=new THREE.CylinderGeometry(1,1,1,30,6,true);
  const crowns=Array.from({length:4},()=>{
    const uniforms={age:{value:0},size:{value:1},height:{value:1},seed:{value:0}};
    const mesh=new THREE.Mesh(tube,new THREE.ShaderMaterial({uniforms,...crownShader,
      transparent:true,depthWrite:false,side:THREE.DoubleSide}));
    mesh.visible=false;mesh.renderOrder=2;mesh.frustumCulled=false;mesh.name='Water crash crown';scene.add(mesh);
    return {mesh,uniforms,active:false};
  });
  function decal(x,y,z,size,mode,life,strength=1){
    const d=decals.find(d=>!d.active)??decals.reduce((a,b)=>a.uniforms.age.value/a.uniforms.life.value>b.uniforms.age.value/b.uniforms.life.value?a:b);
    Object.assign(d,{active:true,follow:null});
    d.mesh.position.set(x,y+.03+mode*.004,z);d.mesh.scale.set(size,1,size);d.mesh.visible=true;
    const u=d.uniforms;u.age.value=0;u.life.value=life;u.seed.value=random()*40;u.mode.value=mode;u.strength.value=strength;
    return d;
  }

  // Impact: crown curtain, a central jet, flying drops and a foam ring with ripples.
  function enter({to,power=.5,id=0}){
    const size=.9+1.6*power;
    const crown=crowns.find(c=>!c.active)??crowns[0];
    crown.active=true;crown.mesh.visible=true;crown.mesh.position.set(to.x,to.y,to.z);
    Object.assign(crown.uniforms,{});crown.uniforms.age.value=0;crown.uniforms.size.value=size;
    crown.uniforms.height.value=1.1+2.8*power;crown.uniforms.seed.value=id*1.7%40;
    decal(to.x,to.y,to.z,7*size,0,4.5);
    const drops=Math.round(24+36*power);
    for(let i=0;i<drops;i++){
      const a=random()*Math.PI*2,out=(1.4+2.6*random())*size,up=(2.2+4.2*random())*(.6+power);
      const r=(.4+.5*random())*size,w=(.025+.035*random())*size;
      particle(new THREE.Vector3(to.x+Math.cos(a)*r,to.y+.1,to.z+Math.sin(a)*r),
        new THREE.Vector3(Math.cos(a)*out,up,Math.sin(a)*out),new THREE.Vector3(w,w*1.8,w),
        i%3?0xdcf3ef:0xa9d2d0,.7+.6*random(),{gravity:9.8,settleY:to.y-.05});
    }
    for(let i=0;i<2+Math.round(2*power);i++){
      const a=random()*Math.PI*2,r=random()*.4*size;
      puff(new THREE.Vector3(to.x+Math.cos(a)*r,to.y+.3,to.z+Math.sin(a)*r),
        new THREE.Vector3(Math.cos(a)*.4,(3.5+3*random())*power+1.5,Math.sin(a)*.4),
        .25*size,.8*size,.8+.4*random(),0xe2f1ee,.5);
    }
    for(let i=0;i<10;i++){
      const a=i/10*Math.PI*2+random()*.4;
      puff(new THREE.Vector3(to.x+Math.cos(a)*size,to.y+.15,to.z+Math.sin(a)*size),
        new THREE.Vector3(Math.cos(a)*2.4*size,.5+random(),Math.sin(a)*2.4*size),.4*size,1.3*size,.7+.4*random(),0xd6ece8,.6);
    }
  }

  // Sinking: a boil decal that follows the wreck, bubble pops, glugs of spray,
  // and for boats an oil sheen, floating debris and smoke from a burning hull.
  const sinking=new Map();
  function track(vehicle,key,local,{radius=1.4,boat=false,ended=false}){
    if(!vehicle || Math.hypot(vehicle.x-local.x,vehicle.z-local.z)>140)return;
    let s=sinking.get(key);
    if(s?.ended && !ended){sinking.delete(key);s=null;}
    if(!s){
      if(ended)return;
      s={age:0,clock:0,boil:decal(vehicle.x,waterY,vehicle.z,radius*3.4,1,9,1),oil:null,seen:true,boat,radius};
      s.boil.follow=vehicle;
      if(boat){
        s.oil=decal(vehicle.x,waterY,vehicle.z,radius*2.5,2,22,.9);
        for(let i=0;i<Math.round(6+radius*2);i++){
          const a=random()*Math.PI*2,r=radius*(.6+.9*random()),w=.08+.18*random();
          particle(new THREE.Vector3(vehicle.x+Math.cos(a)*r,waterY+.3,vehicle.z+Math.sin(a)*r),
            new THREE.Vector3(Math.cos(a)*(1+2*random()),1.5+2*random(),Math.sin(a)*(1+2*random())),
            new THREE.Vector3(w*2.2,w*.35,w),[0x6d5b47,0x3c4142,0xc9c4b4,0x8a6d4c][i%4],9+5*random(),
            {gravity:9.8,settleY:waterY+.02,spin:3+4*random()});
        }
      }
      sinking.set(key,s);
    }
    s.seen=true;s.ended=ended;
    if(s.boil.follow===vehicle && !ended)s.boil.mesh.position.set(vehicle.x,waterY+.034,vehicle.z);
    if(s.oil){const k=Math.min(1,s.age/10);s.oil.mesh.scale.setScalar(radius*(2.5+4*k));s.oil.mesh.scale.y=1;}
  }
  function emit(s,x,z,dt){
    s.age+=dt;s.clock-=dt;s.smoke=(s.smoke??0)-dt;
    const r=s.radius;
    if(s.boat && !s.ended && s.age<5 && s.smoke<=0){
      s.smoke=.16;
      puff(new THREE.Vector3(x+(random()-.5)*r,waterY+.6,z+(random()-.5)*r),
        new THREE.Vector3((random()-.5)*.4,1.4+random(),(random()-.5)*.4),.5*r,2.2*r,2.4+random(),0x2c2b29,.55);
    }
    if(s.ended || s.age>9 || s.clock>0)return;
    const vigor=Math.max(.15,1-s.age/8);s.clock=.05/vigor;
    for(let i=0;i<2;i++){
      const a=random()*Math.PI*2,d=random()*r,w=.04+.06*random();
      particle(new THREE.Vector3(x+Math.cos(a)*d,waterY+.02,z+Math.sin(a)*d),
        new THREE.Vector3((random()-.5)*.6,.9+1.6*random()*vigor,(random()-.5)*.6),new THREE.Vector3(w,w,w),
        0xe6f6f3,.25+.25*random(),{gravity:6,settleY:waterY});
    }
    if(random()<.12*vigor)puff(new THREE.Vector3(x+(random()-.5)*r,waterY+.1,z+(random()-.5)*r),
      new THREE.Vector3(0,1.2+2*vigor,0),.3*r,.9*r,.6,0xdcefeb,.55);
  }
  function watch(world,dt,local){
    if(!world)return;
    for(const s of sinking.values())s.seen=false;
    for(const kind of ['rover','rover2','rover3','supercar','tank','humvee'])
      if(world[kind]?.sinking)track(world[kind],kind,local,{radius:kind==='tank'?2.4:1.4});
    (world.traffic??[]).forEach((car,i)=>{if(car?.sinking)track(car,'traffic:'+(car.id??i),local,{radius:1.3});});
    (world.patrolCars??[]).forEach((car,i)=>{if(car?.sinking)track(car,'patrol:'+(car.id??i),local,{radius:1.3});});
    for(const key of [...helicopterKinds,...jetKinds])if(world[key]?.sinking)track(world[key],key,local,{radius:2.2});
    for(const b of world.boats??[])if(b.wrecked)track(b,'boat:'+b.id,local,{radius:Math.max(1.2,(b.partyYacht?5.5:b.boatModel?3:2.2)*.5),boat:true});
    for(const [key,s] of sinking){
      if(!s.seen)s.ended=true;
      const p=s.boil.mesh.position;emit(s,p.x,p.z,dt);
      if(s.ended && s.age>(s.boat?22:9))sinking.delete(key);
    }
  }
  function update(dt){
    for(const c of crowns)if(c.active){
      c.uniforms.age.value+=dt;
      if(c.uniforms.age.value>1.35){c.active=false;c.mesh.visible=false;}
    }
    for(const d of decals)if(d.active){
      d.uniforms.age.value+=dt;
      if(d.uniforms.age.value>d.uniforms.life.value){d.active=false;d.mesh.visible=false;d.follow=null;}
    }
  }
  return {enter,watch,update};
}
