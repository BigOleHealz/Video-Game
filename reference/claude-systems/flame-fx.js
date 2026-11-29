import * as THREE from 'three';

// Client-only fire rendering kit. Nothing here touches the simulation; every
// pool has a fixed size so a crowded fight cannot grow draw calls or memory.
//
//   const fx=flameFx(scene,{random,puff});   // puff = missileCloud(...).puff
//   const layer=fx.tongues(36);              // a camera-facing flame batch
//   each frame:
//     fx.update(dt);                         // first: advances streams, embers, patches
//     layer.begin(); fx.blaze(layer,x,y,z,{width,height,heat}); layer.finish();
//     fx.finish(focus);                      // last: picks the flicker light near focus
//   events:
//     fx.stream(key,from,to,seed)            // refresh a liquid-fire jet (hold to keep it alive)
//     fx.ground(x,y,z,{radius,life})         // a short-lived burning fuel puddle + scorch
//     fx.embers(at,count,{spread,lift,speed})// a spray of glowing sparks
//     fx.glow(x,y,z,strength)                // ask for the shared flicker light this frame
//     fx.pilot(at)                           // a small igniter flame at a nozzle
const SHARED=`
  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float noise(vec2 p){
    vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
  }
  float fbm(vec2 p){return .55*noise(p)+.30*noise(p*2.03+3.1)+.15*noise(p*4.11+7.7);}
  // Soot red through orange and yellow to a near-white core.
  vec3 heatRamp(float t){
    vec3 c=mix(vec3(.22,.02,.004),vec3(.80,.15,.018),smoothstep(0.,.3,t));
    c=mix(c,vec3(1.,.44,.06),smoothstep(.25,.55,t));
    c=mix(c,vec3(1.,.77,.30),smoothstep(.52,.82,t));
    return mix(c,vec3(1.,.96,.84),smoothstep(.84,1.,t));
  }`;
// Premultiplied output lets one pass both glow (rgb without coverage) and
// occlude (dark soot with coverage) without a second additive layer.
function premultiplied(material){
  material.transparent=true;material.depthWrite=false;
  material.blending=THREE.CustomBlending;
  material.blendSrc=THREE.OneFactor;material.blendDst=THREE.OneMinusSrcAlphaFactor;
  return material;
}

function tongueLayer(scene,clock,capacity){
  const material=premultiplied(new THREE.ShaderMaterial({
    uniforms:{time:clock},
    vertexShader:`
      uniform float time;
      varying vec2 cell;
      varying float phase,heat;
      void main(){
        vec3 center=instanceMatrix[3].xyz;
        vec4 eye=modelViewMatrix*vec4(center,1.);
        eye.x+=position.x*instanceMatrix[0].x;
        eye.y+=(position.y+.5)*instanceMatrix[1].y;
        cell=uv;heat=instanceMatrix[2].z;
        phase=time+dot(center,vec3(.79,.43,1.28));
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:SHARED+`
      varying vec2 cell;
      varying float phase,heat;
      void main(){
        float y=cell.y,x=cell.x*2.-1.;
        vec2 q=vec2(x*1.3,y*1.9-phase*1.7);
        float n=fbm(q);
        float warp=fbm(q*1.8+vec2(n*1.4,-phase*.9));
        float sway=(noise(vec2(phase*.85,y*1.6))-.5)*(.35+y*1.1)*y;
        float xs=x-sway-(warp-.5)*.75*y;
        float width=mix(.88,.10,pow(y,1.35))*(.82+.36*smoothstep(0.,.25,y));
        float body=width-abs(xs)+(n-.5)*(.35+.45*y);
        // The upper third tears into separate licks that detach and vanish.
        body-=smoothstep(.30,1.,y)*(1.-warp)*.75;
        float cover=smoothstep(0.,.16,body)*smoothstep(0.,.07,y);
        float temp=clamp((body*1.25+(1.-y)*.30+(warp-.5)*.35)*heat,0.,1.);
        vec3 color=heatRamp(temp);
        float halo=exp(-abs(x)*2.6)*(1.-y)*(1.-y)*.16*heat*smoothstep(0.,.1,y);
        if(cover<.01 && halo<.004)discard;
        gl_FragColor=vec4(color*cover*1.12+vec3(1.,.36,.07)*halo,cover*.86);
        #include <colorspace_fragment>
      }`}));
  const mesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),material,capacity),pose=new THREE.Object3D();
  mesh.name='Flame tongues';mesh.visible=false;mesh.count=0;mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.renderOrder=2;scene.add(mesh);
  let write=0;
  return {
    begin(){write=0;},
    // heat 0..1.3 scales how much of the flame reaches the yellow-white core.
    add(x,y,z,width,height,heat=1){
      if(write>=capacity)return false;
      pose.position.set(x,y,z);pose.scale.set(width,height,Math.max(.05,heat));pose.updateMatrix();
      mesh.setMatrixAt(write++,pose.matrix);return true;
    },
    finish(){mesh.count=write;mesh.visible=write>0;if(write)mesh.instanceMatrix.needsUpdate=true;},
    get count(){return write;},
  };
}

function streamMesh(scene,clock,limit){
  const geometry=new THREE.InstancedBufferGeometry(),ribbon=new THREE.PlaneGeometry(1,1,36,1);
  geometry.index=ribbon.index;
  geometry.setAttribute('position',ribbon.attributes.position);
  geometry.setAttribute('uv',ribbon.attributes.uv);
  const starts=new THREE.InstancedBufferAttribute(new Float32Array(limit*3),3);
  const ends=new THREE.InstancedBufferAttribute(new Float32Array(limit*3),3);
  const timing=new THREE.InstancedBufferAttribute(new Float32Array(limit*3),3);
  for(const [name,attr] of [['startAt',starts],['endAt',ends],['timing',timing]])geometry.setAttribute(name,attr.setUsage(THREE.DynamicDrawUsage));
  const material=premultiplied(new THREE.ShaderMaterial({
    side:THREE.DoubleSide,uniforms:{clock},
    vertexShader:SHARED+`
      attribute vec3 startAt,endAt,timing;
      uniform float clock;
      varying float along,across,span,seed,reach,tail;
      void main(){
        float u=uv.x,v=uv.y*2.-1.;
        span=max(.1,length(endAt-startAt));seed=timing.z;
        // Fuel leaves the nozzle slightly above the aim line and drops onto
        // the contact, so the jet reads as a heavy liquid rather than a beam.
        vec3 lift=vec3(0.,min(span*.075,.7),0.),c=(startAt+endAt)*.5+lift;
        vec3 p=mix(mix(startAt,c,u),mix(c,endAt,u),u);
        vec3 tangent=mix(c-startAt,endAt-c,u);
        float t=clock,wob=u*u*min(span,8.)/8.;
        p+=vec3(sin(u*9.-t*13.+seed),.8*sin(u*7.3-t*11.+seed*1.7),cos(u*8.1-t*12.+seed*.6))*.11*wob;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        vec3 tv=mat3(modelViewMatrix)*tangent;
        vec2 side=length(tv.xy)>.0001?normalize(vec2(-tv.y,tv.x)):vec2(1.,0.);
        float radius=min(.035+.78*pow(u,1.5),.05+span*.16)*(.7+.6*noise(vec2(u*span*.9-clock*15.,seed)));
        eye.xy+=side*v*radius*1.4;
        along=u;across=v*1.4;
        reach=(clock-timing.x)*34./span;
        tail=(clock-timing.y-.24)*34./span;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:SHARED+`
      uniform float clock;
      varying float along,across,span,seed,reach,tail;
      void main(){
        float u=along,ar=abs(across);
        if(u>reach || u<tail)discard;
        float d=u*span-clock*17.;
        float n=fbm(vec2(d*1.05,across*1.5+seed));
        float n2=noise(vec2(d*2.6+seed,across*3.4-clock*4.));
        float edge=ar+(n-.5)*(.45+1.2*u)+(n2-.5)*(.2+.4*u);
        float cover=1.-smoothstep(.45,.95,edge);
        float core=exp(-across*across*(6.+30.*(1.-u)))*(1.-smoothstep(.0,.65,u))*smoothstep(.2,.65,n2+.25*(1.-u));
        // The first few centimetres are fuel still catching on the igniter.
        float lit=mix(.4,1.,smoothstep(0.,.28,u*span));
        float temp=clamp(.18+core*.85+(1.-edge)*.42+(n-.5)*.55-u*.18,0.,1.)*lit;
        vec3 color=heatRamp(temp);
        // Unburnt fuel at the rolling far end turns to heavy black soot.
        float soot=smoothstep(.45,1.,u)*smoothstep(.35,.95,edge+(.6-n)*.5);
        color=mix(color,vec3(.045,.040,.036),soot*.85);
        cover*=mix(smoothstep(.05,.45,temp),1.,soot);
        float front=1.-smoothstep(reach-.09,reach,u),fade=front*mix(1.,smoothstep(tail,tail+.25,u),step(0.,tail));
        float halo=exp(-ar*3.2)*.13*(1.-.6*u)*lit;
        if(cover<.01 && halo<.004)discard;
        gl_FragColor=vec4((color*cover*1.15+vec3(1.,.38,.08)*halo)*fade,cover*(1.-soot*.2)*.93*fade);
        #include <colorspace_fragment>
      }`}));
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='Liquid fire stream';mesh.frustumCulled=false;mesh.visible=false;mesh.renderOrder=2;scene.add(mesh);
  return {
    write(list){
      let i=0;
      for(const s of list){
        starts.setXYZ(i,s.from.x,s.from.y,s.from.z);ends.setXYZ(i,s.to.x,s.to.y,s.to.z);
        timing.setXYZ(i++,s.start,s.last,s.seed);
      }
      starts.needsUpdate=ends.needsUpdate=timing.needsUpdate=true;
      geometry.instanceCount=i;mesh.visible=i>0;
    }
  };
}

function emberPoints(scene,capacity){
  const pos=new Float32Array(capacity*3),vel=new Float32Array(capacity*3);
  const age=new Float32Array(capacity),life=new Float32Array(capacity),size=new Float32Array(capacity);
  const drawPos=new Float32Array(capacity*3),drawHeat=new Float32Array(capacity),drawSize=new Float32Array(capacity);
  const geometry=new THREE.BufferGeometry();
  const aPos=new THREE.BufferAttribute(drawPos,3).setUsage(THREE.DynamicDrawUsage);
  const aHeat=new THREE.BufferAttribute(drawHeat,1).setUsage(THREE.DynamicDrawUsage);
  const aSize=new THREE.BufferAttribute(drawSize,1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position',aPos);geometry.setAttribute('heat',aHeat);geometry.setAttribute('size',aSize);
  geometry.setDrawRange(0,0);
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`
      attribute float heat,size;
      varying float glow;
      void main(){
        glow=heat;
        vec4 eye=modelViewMatrix*vec4(position,1.);
        gl_PointSize=clamp(size*430./max(.2,-eye.z),1.,28.);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying float glow;
      void main(){
        float r=length(gl_PointCoord-.5)*2.;
        float a=(1.-smoothstep(.15,1.,r))*glow;
        if(a<.01)discard;
        vec3 c=mix(vec3(.75,.12,.01),vec3(1.,.62,.18),glow);
        c=mix(c,vec3(1.,.93,.7),smoothstep(.8,1.,glow)*(1.-r));
        gl_FragColor=vec4(c*a,a);
        #include <colorspace_fragment>
      }`});
  const points=new THREE.Points(geometry,material);
  points.name='Fire embers';points.frustumCulled=false;points.visible=false;points.renderOrder=3;scene.add(points);
  let count=0;
  return {
    spawn(x,y,z,vx,vy,vz,lifetime,radius){
      let i=count;
      if(count<capacity)count++;
      else{i=0;for(let k=1;k<capacity;k++)if(age[k]/life[k]>age[i]/life[i])i=k;}
      pos[i*3]=x;pos[i*3+1]=y;pos[i*3+2]=z;vel[i*3]=vx;vel[i*3+1]=vy;vel[i*3+2]=vz;
      age[i]=0;life[i]=lifetime;size[i]=radius;
    },
    update(dt,time,random){
      const drag=Math.exp(-dt*1.6);
      for(let i=0;i<count;){
        age[i]+=dt;
        if(age[i]>=life[i]){
          count--;
          pos.copyWithin(i*3,count*3,count*3+3);vel.copyWithin(i*3,count*3,count*3+3);
          age[i]=age[count];life[i]=life[count];size[i]=size[count];continue;
        }
        // Hot sparks ride the plume, then cool and sink.
        const k=i*3,hot=1-age[i]/life[i];
        vel[k]=vel[k]*drag+(random()-.5)*dt*4.2;
        vel[k+1]=vel[k+1]*drag+(hot*2.4-1.3)*dt;
        vel[k+2]=vel[k+2]*drag+(random()-.5)*dt*4.2;
        pos[k]+=vel[k]*dt;pos[k+1]+=vel[k+1]*dt;pos[k+2]+=vel[k+2]*dt;
        drawPos[k]=pos[k];drawPos[k+1]=pos[k+1];drawPos[k+2]=pos[k+2];
        drawHeat[i]=hot*(.78+.22*Math.sin(time*31+i*2.3));drawSize[i]=size[i]*(.45+.55*hot);
        i++;
      }
      geometry.setDrawRange(0,count);points.visible=count>0;
      if(count)aPos.needsUpdate=aHeat.needsUpdate=aSize.needsUpdate=true;
    },
    get count(){return count;},
  };
}

function scorchMarks(scene,capacity){
  const geometry=new THREE.PlaneGeometry(2,2);geometry.rotateX(-Math.PI/2);
  const material=premultiplied(new THREE.ShaderMaterial({
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,uniforms:{time:{value:0}},
    vertexShader:`
      varying vec2 coord;varying float fade,burn;varying vec2 seed;
      void main(){
        coord=uv*2.-1.;float s=instanceMatrix[1].y;burn=floor(s)/15.;fade=fract(s);
        seed=instanceMatrix[3].xz;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:SHARED+`
      uniform float time;
      varying vec2 coord;varying float fade,burn;varying vec2 seed;
      void main(){
        float g=fbm(coord*2.6+seed),r=length(coord)+(g-.5)*.55;
        float cover=(1.-smoothstep(.55,1.,r))*(.55+.4*g)*fade;
        if(cover<.01)discard;
        vec3 color=mix(vec3(.018,.014,.011),vec3(.09,.06,.04),g);
        // Live coals in the soaked centre while the fuel still burns.
        float coal=smoothstep(.55,.85,fbm(coord*6.+seed*1.7+vec2(0.,time*.3)))*(1.-smoothstep(.2,.8,r))*burn;
        gl_FragColor=vec4(color*cover+vec3(1.,.32,.04)*coal*(.7+.3*sin(time*9.+g*12.)),cover*.85);
        #include <colorspace_fragment>
      }`}));
  const mesh=new THREE.InstancedMesh(geometry,material,capacity),pose=new THREE.Object3D();
  mesh.name='Fuel scorch';mesh.count=0;mesh.visible=false;mesh.frustumCulled=false;mesh.renderOrder=1;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(mesh);
  return {
    write(list,time){
      material.uniforms.time.value=time;
      let i=0;
      for(const p of list){
        if(i>=capacity)break;
        const fade=Math.min(.999,p.scorch),burn=Math.round(Math.min(1,p.burn)*15);
        pose.position.set(p.x,p.y+.025,p.z);pose.rotation.set(0,p.spin,0);
        pose.scale.set(p.radius*1.15,burn+fade,p.radius*1.15);pose.updateMatrix();
        mesh.setMatrixAt(i++,pose.matrix);
      }
      mesh.count=i;mesh.visible=i>0;if(i)mesh.instanceMatrix.needsUpdate=true;
    }
  };
}

export function flameFx(scene,{random=Math.random,puff=null}={}){
  const clock={value:0};
  const own=tongueLayer(scene,clock,160),jets=streamMesh(scene,clock,16),sparks=emberPoints(scene,260),scorch=scorchMarks(scene,14);
  const light=new THREE.PointLight(0xff8a3c,0,15,2);light.name='Fire flicker';scene.add(light);
  const streams=new Map(),patches=[],glows=[];
  const at=new THREE.Vector3(),dir=new THREE.Vector3(),scratch=new THREE.Vector3();
  let time=0,frame=1/60,lightLevel=0;
  function chance(rate){return random()<rate*frame;}
  function smoke(x,y,z,vx,vy,vz,start,end,life,tint,opacity){
    if(!puff)return;
    at.set(x,y,z);puff(at,new THREE.Vector3(vx,vy,vz),start,end,life,tint,opacity);
  }
  function embers(point,count,{spread=.3,lift=1.6,speed=1.2,life=.9,size=.035}={}){
    for(let i=0;i<count;i++){
      sparks.spawn(point.x+(random()-.5)*spread,point.y+(random()-.5)*spread*.5,point.z+(random()-.5)*spread,
        (random()-.5)*speed*2,lift*(.5+random()),(random()-.5)*speed*2,life*(.55+.9*random()),size*(.6+.8*random()));
    }
  }
  function glow(x,y,z,strength=1){if(glows.length<48)glows.push({x,y,z,strength});}
  // A self-contained burning source for buildings, props and people.
  function blaze(layer,x,y,z,{width=.8,height=1.2,heat=1,smoke:smoky=1,sparks:sparky=1,light=1}={}){
    const sway=time*1.7+x*.37+z*.61;
    for(let k=0;k<3;k++){
      const off=(k-1)*width*.32,lick=.78+.22*Math.sin(sway*(1.3+k*.4)+k*2.1);
      layer.add(x+off*Math.cos(sway*.2),y,z+off*Math.sin(sway*.2),width*(k===1?.78:.52),height*(k===1?1:.7)*lick,heat*(k===1?1:.85));
    }
    if(sparky>0 && chance(5*sparky*heat))embers(scratch.set(x,y+height*.6,z),1,{spread:width*.6,lift:1.4+height*.6});
    if(smoky>0 && chance(2.2*smoky)){
      smoke(x+(random()-.5)*width*.5,y+height*.95,z+(random()-.5)*width*.5,(random()-.5)*.4+.15,1.1+random()*.7,(random()-.5)*.4,
        .25+width*.3,.9+width*.9,1.3+random()*.7,random()<.5?0x3d3a37:0x524c45,.55);
    }
    if(light>0)glow(x,y+height*.5,z,light*heat*Math.min(1.6,.5+width*.5));
  }
  function stream(key,from,to,seed=0){
    const prior=streams.get(key);
    if(!prior && streams.size>=16)streams.delete(streams.keys().next().value);
    const fresh=!prior || time-prior.last>.3;
    const s=prior??{from:new THREE.Vector3(),to:new THREE.Vector3(),seed:seed%31};
    s.from.copy(from);s.to.copy(to);s.last=time;if(fresh)s.start=time;
    streams.delete(key);streams.set(key,s);
    return s;
  }
  function streamPoint(s,u,out){
    const span=s.from.distanceTo(s.to),lift=Math.min(span*.075,.7);
    const cx=(s.from.x+s.to.x)/2,cy=(s.from.y+s.to.y)/2+lift,cz=(s.from.z+s.to.z)/2,w=1-u;
    return out.set(w*w*s.from.x+2*w*u*cx+u*u*s.to.x,w*w*s.from.y+2*w*u*cy+u*u*s.to.y,w*w*s.from.z+2*w*u*cz+u*u*s.to.z);
  }
  function ground(x,y,z,{radius=.55,life=4.5}={}){
    let near=null;
    for(const p of patches)if(Math.hypot(p.x-x,p.z-z)<p.radius+.4){near=p;break;}
    if(near){
      near.x+=(x-near.x)*.25;near.z+=(z-near.z)*.25;near.y=Math.max(near.y,y);
      near.radius=Math.min(1.7,near.radius+.07);near.fuel=Math.max(near.fuel,life);near.life=life;return near;
    }
    if(patches.length>=14){
      let oldest=0;for(let i=1;i<patches.length;i++)if(patches[i].fuel<patches[oldest].fuel)oldest=i;
      patches.splice(oldest,1);
    }
    const p={x,y,z,radius,fuel:life,life,burn:1,scorch:.999,spin:random()*Math.PI*2,seed:random()*10};
    patches.push(p);return p;
  }
  function pilot(point){
    const flick=.85+.15*Math.sin(time*37+point.x*3);
    own.add(point.x,point.y-.012,point.z,.045,.085*flick,.75);
  }
  function update(dt){
    frame=Math.min(.1,Math.max(0,dt));time=(time+frame)%720;clock.value=time;
    glows.length=0;own.begin();
    sparks.update(frame,time,random);
    const live=[];
    for(const [key,s] of streams){
      const span=Math.max(.1,s.from.distanceTo(s.to));
      const tail=(time-s.last-.24)*34/span;
      if(tail>1.05){streams.delete(key);continue;}
      live.push(s);
      const reach=(time-s.start)*34/span,firing=tail<0;
      if(reach<.35)continue;
      const far=Math.min(1,reach);
      streamPoint(s,far*.6,scratch);glow(scratch.x,scratch.y,scratch.z,firing?1.35:.6);
      // Sparks shed from the turbulent outer half of the jet.
      if(chance(firing?55:15)){
        const u=Math.max(Math.max(0,tail),.3+.7*random())*far;streamPoint(s,u,scratch);
        dir.subVectors(s.to,s.from).normalize();
        sparks.spawn(scratch.x,scratch.y,scratch.z,dir.x*3+(random()-.5)*1.6,dir.y*3+.8+random()*1.2,dir.z*3+(random()-.5)*1.6,.45+.5*random(),.03+.02*random());
      }
      // Burning fuel rolls upward off the slowing, outer part of the jet.
      for(let k=0;k<3;k++){
        const u=(.5+k*.17)*far;if(u<Math.max(0,tail))continue;
        streamPoint(s,u,scratch);
        const grow=Math.min(1,span/6)*(firing?1:.6);
        own.add(scratch.x,scratch.y-.12-u*.15,scratch.z,(.32+u*.55)*grow,(.45+u*.75)*grow*(.8+.2*Math.sin(time*11+k*1.7+s.seed)),.9);
      }
      if(reach>=1 && firing){
        // The splash where fuel lands keeps burning around the contact.
        dir.subVectors(s.from,s.to).normalize();
        const back=Math.min(.25,span*.04);
        for(let k=0;k<2;k++)own.add(s.to.x+dir.x*back+(k-.5)*.28,s.to.y-.18,s.to.z+dir.z*back,.62+.2*k,.95+.35*Math.sin(time*9+k*2),1.05);
        if(chance(30))sparks.spawn(s.to.x,s.to.y,s.to.z,(random()-.5)*4+dir.x*1.5,1+random()*2.5,(random()-.5)*4+dir.z*1.5,.4+.5*random(),.035);
        if(chance(6))smoke(s.to.x,s.to.y+.5,s.to.z,(random()-.5)*.6,1.3+random()*.8,(random()-.5)*.6,.45,1.8+random(),1.6+random()*.8,random()<.6?0x2a2826:0x3e3a36,.62);
      }
    }
    jets.write(live);
    for(let i=patches.length-1;i>=0;i--){
      const p=patches[i];
      p.fuel-=frame;p.burn=Math.max(0,Math.min(1,p.fuel/1.2));
      if(p.fuel<-12){patches.splice(i,1);continue;}
      p.scorch=p.fuel>0?.999:Math.max(0,.999+p.fuel/12);
      if(p.fuel<=0)continue;
      const strength=Math.min(1,p.fuel/p.life*1.6),n=p.radius>1.1?4:p.radius>.75?3:2;
      for(let k=0;k<n;k++){
        const a=p.spin+k*2.4,r=p.radius*(k?.55:.1);
        const lick=.75+.25*Math.sin(time*(5.1+k)+p.seed+k);
        own.add(p.x+Math.cos(a)*r,p.y,p.z+Math.sin(a)*r,(.45+p.radius*.35)*strength,(.55+p.radius*.6)*strength*lick,.75+.35*strength);
      }
      if(chance(6*strength))sparks.spawn(p.x+(random()-.5)*p.radius,p.y+.2,p.z+(random()-.5)*p.radius,(random()-.5)*.7,1.4+random()*1.4,(random()-.5)*.7,.6+.6*random(),.03);
      if(chance(2.6*strength))smoke(p.x,p.y+.7+p.radius*.4,p.z,.12+(random()-.5)*.3,1.2+random()*.6,(random()-.5)*.3,.3+p.radius*.25,1.2+p.radius,1.4+random()*.6,0x2f2c2a,.6);
      glow(p.x,p.y+.4,p.z,.7*strength+p.radius*.3);
    }
    scorch.write(patches,time);
  }
  function finish(focus){
    own.finish();
    let best=null,score=0;
    for(const g of glows){
      const d2=focus?(g.x-focus.x)**2+(g.y-(focus.y??g.y))**2+(g.z-focus.z)**2:0;
      const s=g.strength/(1+d2/120);
      if(s>score){score=s;best=g;}
    }
    const target=best?Math.min(1.8,best.strength):0;
    lightLevel+=(target-lightLevel)*Math.min(1,frame*(target>lightLevel?14:5));
    if(best){
      if(light.intensity<.05)light.position.set(best.x,best.y,best.z);
      else light.position.lerp(scratch.set(best.x,best.y,best.z),Math.min(1,frame*10));
    }
    const flick=.70+.18*Math.sin(time*23.1)*Math.sin(time*7.7+1.3)+.12*Math.sin(time*41.3+random()*.8);
    light.intensity=lightLevel<.01?0:lightLevel*14*flick;
  }
  return {tongues:capacity=>tongueLayer(scene,clock,capacity),stream,ground,embers,glow,blaze,pilot,update,finish,
    get time(){return time;},get streamCount(){return streams.size;},get patchCount(){return patches.length;},get emberCount(){return sparks.count;},light};
}
