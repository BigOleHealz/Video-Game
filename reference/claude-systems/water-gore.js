import * as THREE from 'three';
import {bloodCloudBatch,fragmentGeometry} from './aquatic-impact-view.js';

// Blood in open water: billowing clouds (seen through the surface from above),
// torn flesh that floats, bobs and slowly sinks, and red spray that falls back
// into the water. Client-only, fed by events the server already sends. Each
// layer is one instanced draw with a fixed capacity; the oldest entry recycles.
export const WATER_GORE_LIMITS=Object.freeze({clouds:72,chunks:56,drops:180,viewRange:70});
const BLOOD=[0x7c0709,0x5e0406,0x941012];
const {smoothstep}=THREE.MathUtils;

export function waterGore(scene,waterline,{random=Math.random}={}){
  const L=WATER_GORE_LIMITS;
  const clouds=[],chunks=[],drops=[];
  const pose=new THREE.Object3D(),shade=new THREE.Color(),spin=new THREE.Quaternion(),axis=new THREE.Vector3();
  let time=0,batch=null,flesh=null,spray=null;
  function ensure(){
    if(batch)return;
    batch=bloodCloudBatch(scene,waterline,L.clouds);batch.mist.name='Churned blood';
    flesh=new THREE.InstancedMesh(fragmentGeometry(),new THREE.MeshStandardMaterial({roughness:.36,vertexColors:true}),L.chunks);
    flesh.name='Torn flesh';flesh.count=0;flesh.frustumCulled=false;flesh.renderOrder=3;
    flesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(flesh);
    spray=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),new THREE.MeshStandardMaterial({roughness:.3}),L.drops);
    spray.name='Bloody spray';spray.count=0;spray.frustumCulled=false;spray.renderOrder=6;
    spray.instanceMatrix.setUsage(THREE.DynamicDrawUsage);spray.setColorAt(0,shade.setHex(BLOOD[0]));scene.add(spray);
  }
  const push=(list,cap,entry)=>{if(list.length>=cap)list.shift();list.push(entry);};

  // A billow of blood under the surface. Big, long clouds read as a slick from above.
  function cloud(x,y,z,size,life=9){
    ensure();
    push(clouds,L.clouds,{x,y:Math.min(y,waterline-.14),z,size,life,born:time,phase:random()*31,
      dx:(random()-.5)*.35,dz:(random()-.5)*.35});
  }
  function chunk(x,y,z,vx,vy,vz,size,life=14){
    ensure();
    push(chunks,L.chunks,{x,y,z,vx,vy,vz,size,life,born:time,bob:random()*6.28,
      q:new THREE.Quaternion().setFromEuler(new THREE.Euler(random()*6,random()*6,random()*6)),
      axis:new THREE.Vector3(random()-.5,random()-.5,random()-.5).normalize(),
      stretch:new THREE.Vector3(1.2+.8*random(),.45+.3*random(),.8+.5*random())});
  }
  function drop(x,y,z,vx,vy,vz,size){
    ensure();
    push(drops,L.drops,{x,y,z,vx,vy,vz,size,color:BLOOD[Math.floor(random()*BLOOD.length)],born:time});
  }
  // One violent bite at the surface: red spray up, flesh thrown out, blood billowing.
  function bite(x,z,{strength=1,yaw=0,flesh:pieces=3,spray:count=12,cloudSize=1.4}={}){
    for(let i=0;i<count;i++){
      const a=yaw+(random()-.5)*2.6,s=(1.2+2.6*random())*strength;
      drop(x,waterline+.05,z,Math.sin(a)*s,(2.4+3.2*random())*strength,-Math.cos(a)*s,.014+.022*random());
    }
    for(let i=0;i<pieces;i++){
      const a=random()*6.28,s=(.8+2.2*random())*strength;
      chunk(x,waterline+.05,z,Math.sin(a)*s,(1.6+2.8*random())*strength,-Math.cos(a)*s,.05+.07*random());
    }
    cloud(x,waterline-.3,z,cloudSize*(.8+.5*random()),8+4*random());
    cloud(x+(random()-.5)*.8,waterline-.7,z+(random()-.5)*.8,cloudSize*(.6+.4*random()),7+3*random());
  }

  function update(dt,local){
    time+=dt;
    if(!batch)return;
    const near=(x,z)=>!local || Math.hypot(x-local.x,z-local.z)<L.viewRange;
    let n=0;
    for(let i=clouds.length-1;i>=0;i--)if(time-clouds[i].born>clouds[i].life)clouds.splice(i,1);
    for(const c of clouds){
      if(!near(c.x,c.z))continue;
      const t=time-c.born,spread=1-Math.exp(-.7*t),diam=c.size*(.45+1.25*Math.sqrt(spread));
      pose.position.set(c.x+c.dx*t,Math.min(waterline-.14,c.y+.03*t),c.z+c.dz*t);
      pose.scale.set(diam,diam*.7,1);pose.updateMatrix();batch.mist.setMatrixAt(n,pose.matrix);
      const opacity=.86*smoothstep(t,0,.25)*(1-smoothstep(t,c.life*.45,c.life));
      batch.density.setXY(n++,opacity,c.phase+.05*t);
    }
    batch.mist.count=n;batch.mist.visible=n>0;
    if(n){batch.mist.instanceMatrix.needsUpdate=true;batch.density.needsUpdate=true;}

    n=0;
    for(let i=chunks.length-1;i>=0;i--)if(time-chunks[i].born>chunks[i].life)chunks.splice(i,1);
    for(const p of chunks){
      const t=time-p.born;
      if(p.y>waterline){p.vy-=9.8*dt;p.q.multiply(spin.setFromAxisAngle(p.axis,dt*8));}
      else{
        // Afloat: drag, a slow drift, and a gentle bob; late in life it sinks away.
        p.vx*=Math.exp(-2.4*dt);p.vz*=Math.exp(-2.4*dt);
        const sinking=smoothstep(t,p.life*.55,p.life);
        p.vy=-.35*sinking+(waterline-.03-p.y)*(1-sinking)*3;
        p.q.multiply(spin.setFromAxisAngle(p.axis,dt*.6));
      }
      p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;
      if(!near(p.x,p.z))continue;
      const shrink=1-smoothstep(t,p.life-.8,p.life);
      pose.position.set(p.x,p.y+(p.y<=waterline?.012*Math.sin(t*2.3+p.bob):0),p.z);
      pose.quaternion.copy(p.q);pose.scale.copy(p.stretch).multiplyScalar(p.size*shrink);
      pose.updateMatrix();flesh.setMatrixAt(n++,pose.matrix);
    }
    pose.quaternion.identity();
    flesh.count=n;if(n)flesh.instanceMatrix.needsUpdate=true;

    n=0;
    let write=0;
    for(const d of drops){
      d.vy-=9.8*dt;d.x+=d.vx*dt;d.y+=d.vy*dt;d.z+=d.vz*dt;
      if(d.y<waterline || time-d.born>2.5)continue;
      drops[write++]=d;
      if(!near(d.x,d.z))continue;
      const speed=Math.hypot(d.vx,d.vy,d.vz);
      pose.position.set(d.x,d.y,d.z);
      pose.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP,axis.set(d.vx,d.vy,d.vz).divideScalar(speed||1));
      pose.scale.set(d.size,d.size*(1+Math.min(3,speed*.25)),d.size);pose.updateMatrix();
      spray.setMatrixAt(n,pose.matrix);spray.setColorAt(n++,shade.setHex(d.color));
    }
    drops.length=write;pose.quaternion.identity();
    spray.count=n;if(n){spray.instanceMatrix.needsUpdate=true;spray.instanceColor.needsUpdate=true;}
  }
  function clear(){clouds.length=chunks.length=drops.length=0;}
  return {cloud,chunk,drop,bite,update,clear,stats:()=>({clouds:clouds.length,chunks:chunks.length,drops:drops.length}),
    meshes:()=>batch && {clouds:batch.mist,flesh,spray}};
}
