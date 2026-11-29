import * as THREE from 'three';

// Client-only vehicle explosion on top of explosion-fx: a rising fuel
// fireball, delayed secondary pops, body panels and wheels thrown clear under
// real gravity, and a wreck that keeps burning and smoking. Two instanced
// meshes and one flame layer, all fixed-size pools.
const GRAVITY=9.81,PART_LIFE=14,BURN_TIME=22;
const panelTints=[0x2b2826,0x3b3632,0x4a4440,0x1e1c1b];

export function vehicleBlastFx(scene,{boom,puff,fx,random,groundAt=()=>0,detail=()=>'medium'}){
  const panelMesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshLambertMaterial({color:0xffffff}),24);
  const wheel=new THREE.CylinderGeometry(.33,.33,.22,14).rotateZ(Math.PI/2);
  const wheelMesh=new THREE.InstancedMesh(wheel,new THREE.MeshLambertMaterial({color:0x1b1a19}),12);
  for(const mesh of [panelMesh,wheelMesh]){
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.count=0;mesh.frustumCulled=false;mesh.castShadow=false;scene.add(mesh);
  }
  panelMesh.setColorAt(0,new THREE.Color(1,1,1));
  panelMesh.name='Vehicle blast panels';wheelMesh.name='Vehicle blast wheels';
  const flames=fx?.tongues(24);
  const parts=[],pops=[],fires=[],dummy=new THREE.Object3D(),tint=new THREE.Color(),step=new THREE.Quaternion();
  const many=()=>detail()==='low'?.6:1;

  function throwPart(kind,at,ground,scale,spread){
    const pool=kind==='wheel'?12:24;
    if(parts.filter(p=>p.kind===kind).length>=pool){
      const oldest=parts.findIndex(p=>p.kind===kind);parts.splice(oldest,1);
    }
    const a=random()*Math.PI*2,out=(3+random()*5)*spread;
    parts.push({kind,scale,ground,age:0,tint:panelTints[Math.floor(random()*panelTints.length)],
      pos:new THREE.Vector3(at.x+Math.cos(a)*.6,at.y+.3,at.z+Math.sin(a)*.6),
      vel:new THREE.Vector3(Math.cos(a)*out,(5+random()*7)*spread,Math.sin(a)*out),
      rot:new THREE.Quaternion().setFromEuler(new THREE.Euler(random()*6,random()*6,random()*6)),
      axis:new THREE.Vector3(random()-.5,random()-.5,random()-.5).normalize(),spin:4+random()*9,resting:false});
  }

  // event: the vehicleWreck shot (to, source, surface). camera for shake.
  function wreck(event,{camera=null,water=false,ground}={}){
    const at=new THREE.Vector3().copy(event.to),floor=ground??at.y-.85,big=event.source==='tank'||event.source==='superyacht'?1.5:1;
    boom.blast(at,{scale:1.35*big,surface:'metal',water,ground:floor,camera});
    // Fuel fireball: a tall rolling ball that climbs and turns to black smoke.
    const n=Math.round(10*many());
    for(let i=0;i<n;i++){
      const r=random()*1.2,a=random()*Math.PI*2;
      puff(new THREE.Vector3(at.x+Math.cos(a)*r,at.y+.4+random()*.6,at.z+Math.sin(a)*r),
        new THREE.Vector3(Math.cos(a)*1.4,2.5+random()*2.5,Math.sin(a)*1.4).multiplyScalar(big),
        1.8*big,(4.2+random()*2.4)*big,1.3+random()*.9,i%2?0xff8a2e:0xffc25a,.95,0x1c1916,(1.6+random()*1.2)*big);
    }
    if(water)return;
    // Doors, hood, trunk lid and bumper fly; one or two wheels come off.
    const panels=Math.round((4+random()*2)*many());
    for(let i=0;i<panels;i++){
      const shape=i%4;
      const scale=shape===0?new THREE.Vector3(.07,.85,1.0):shape===1?new THREE.Vector3(1.25,.06,1.0):shape===2?new THREE.Vector3(1.5,.22,.18):new THREE.Vector3(.55,.04,.4);
      throwPart('panel',at,floor,scale.multiplyScalar(big),1);
    }
    for(let i=0,w=1+Math.round(random());i<w;i++)throwPart('wheel',at,floor,new THREE.Vector3(big,big,big),.8);
    // Secondary pops as tanks, tyres and the fuel line go.
    for(let i=0,p=2+Math.round(random());i<p;i++)
      pops.push({at:at.clone().add(new THREE.Vector3((random()-.5)*2,random()*.5,(random()-.5)*2)),delay:.35+i*.45+random()*.4,floor,camera});
    fires.push({source:event.source,at:at.clone(),floor,age:0,big});
    if(fires.length>6)fires.shift();
  }

  function locate(world,id){
    if(!world || id==null)return null;
    const direct=world[id];
    if(direct && typeof direct==='object' && 'x' in direct)return direct;
    for(const list of [world.traffic,world.patrolCars,world.boats,world.helicopters,world.jets])
      if(Array.isArray(list)){const found=list.find(v=>v?.id===id);if(found)return found;}
    return null;
  }

  function update(dt,world){
    for(const p of pops){
      p.delay-=dt;
      if(p.delay<=0){boom.blast(p.at,{scale:.45,surface:'metal',ground:p.floor,camera:p.camera});p.done=true;}
    }
    for(let i=pops.length-1;i>=0;i--)if(pops[i].done)pops.splice(i,1);

    flames?.begin();
    for(const f of fires){
      f.age+=dt;
      const car=locate(world,f.source);
      if(car && !car.wrecked && f.age>1)f.age=Math.max(f.age,BURN_TIME); // repaired or respawned
      if(car && car.wrecked){f.at.set(car.x,car.y+.55,car.z);f.floor=groundAt(car.x,car.z,car.y+.5);}
      const fade=Math.max(0,Math.min(1,(BURN_TIME-f.age)/6));
      if(fade<=0)continue;
      const heat=fade*(f.age<3?1.2:1);
      if(flames){
        fx.blaze(flames,f.at.x,f.at.y,f.at.z,{width:1.3*f.big,height:1.5*f.big*heat,heat});
        fx.blaze(flames,f.at.x+.7,f.at.y-.2,f.at.z-.4,{width:.7*f.big,height:.9*f.big*heat,heat:heat*.9,light:0});
      }
      // A thick column of oily smoke, thinning as the fire dies.
      f.smoke=(f.smoke??0)-dt;
      if(f.smoke<=0){
        f.smoke=.22/Math.max(.3,fade);
        puff(new THREE.Vector3(f.at.x+(random()-.5)*.8,f.at.y+1.2,f.at.z+(random()-.5)*.8),
          new THREE.Vector3(.3+(random()-.5)*.5,1.3+random(),(random()-.5)*.5),1.1*f.big,(3.4+random()*2)*f.big,4+random()*2,
          random()<.6?0x262321:0x3a3633,.6*fade+.15,0x6f6a64,.6);
      }
    }
    for(let i=fires.length-1;i>=0;i--)if(fires[i].age>BURN_TIME)fires.splice(i,1);
    flames?.finish();

    let panels=0,wheels=0;
    for(const p of parts){
      p.age+=dt;
      if(!p.resting){
        p.vel.y-=GRAVITY*dt;p.pos.addScaledVector(p.vel,dt);
        p.rot.premultiply(step.setFromAxisAngle(p.axis,p.spin*dt));
        const rest=p.ground+(p.kind==='wheel'?.33*p.scale.y:Math.min(p.scale.x,p.scale.y,p.scale.z)*.5);
        if(p.pos.y<=rest){
          p.pos.y=rest;
          if(p.vel.y<-2.2){p.vel.set(p.vel.x*.5,-p.vel.y*.3,p.vel.z*.5);p.spin*=.55;}
          else{
            p.resting=true;p.vel.set(0,0,0);
            // Settle flat: panels lie on their broad face, wheels on their side.
            const e=new THREE.Euler().setFromQuaternion(p.rot);
            p.rot.setFromEuler(p.kind==='wheel'?new THREE.Euler(0,e.y,Math.PI/2):new THREE.Euler(0,e.y,0));
          }
        }
      }
      const shrink=Math.min(1,(PART_LIFE-p.age)/1.5);
      if(shrink<=0)continue;
      dummy.position.copy(p.pos);dummy.quaternion.copy(p.rot);dummy.scale.copy(p.scale).multiplyScalar(shrink);dummy.updateMatrix();
      if(p.kind==='wheel'){wheelMesh.setMatrixAt(wheels++,dummy.matrix);}
      else{panelMesh.setMatrixAt(panels,dummy.matrix);panelMesh.setColorAt(panels++,tint.setHex(p.tint));}
    }
    for(let i=parts.length-1;i>=0;i--)if(parts[i].age>=PART_LIFE)parts.splice(i,1);
    panelMesh.count=panels;wheelMesh.count=wheels;
    if(panels){panelMesh.instanceMatrix.needsUpdate=true;if(panelMesh.instanceColor)panelMesh.instanceColor.needsUpdate=true;}
    if(wheels)wheelMesh.instanceMatrix.needsUpdate=true;
  }

  return {wreck,update,get active(){return parts.length+fires.length+pops.length;}};
}
