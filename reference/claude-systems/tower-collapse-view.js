import * as THREE from 'three';
import {createTowerCollapse,collapseStep} from './tower-collapse-sim.js';
import {collapseFx} from './structural-collapse-view.js';
import {towerBase,bandHeight,towerStride} from './tower-damage.js';

// Draws each collapsed tower's debris simulation: two instanced meshes per
// tower (concrete and furniture, facade panels). Impacts feed the shared dust
// and debris pools. The settled field stays as the ruin.
export function towerCollapseView(scene,buildings){
  const towers=new Map(buildings.filter(b=>b.towerId!=null).map(b=>[b.towerId,b]));
  const live=new Map(),cube=new THREE.BoxGeometry(),matrix=new THREE.Matrix4();
  const position=new THREE.Vector3(),quaternion=new THREE.Quaternion(),scale=new THREE.Vector3(),color=new THREE.Color();
  const solid=new THREE.MeshLambertMaterial();
  const panel=new THREE.MeshPhongMaterial({shininess:30,specular:0x354246});
  panel.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 panelLocal;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n panelLocal=position;');
    shader.fragmentShader='varying vec3 panelLocal;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 uv=vec2(abs(panelLocal.x)>abs(panelLocal.z)?panelLocal.x:panelLocal.z,panelLocal.y)+.5;
      float frame=max(step(.93,fract(uv.x*2.)),max(step(.9,uv.y),step(uv.y,.06)));
      if(diffuseColor.b>diffuseColor.r)diffuseColor.rgb=mix(diffuseColor.rgb*(.8+.25*uv.y),vec3(.29,.31,.30),frame);
      else diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.18,.22,.24),(1.-frame)*step(.2,uv.y)*step(uv.y,.8)*step(.18,fract(uv.x*2.))*step(fract(uv.x*2.),.82));`);
  };
  const tints={slab:[0x8d867b,0xa49c8e,0x6f6a62],column:[0x8d867b,0x6f6a62,0x5b5e60],glass:[0x5f7479,0x9fb4b8,0xc9dadd],
    furniture:[0x8e6a55,0xdacaba,0x6c6a67]};

  function create(b,event,live){
    const sim=createTowerCollapse(b,event);
    const capacity=760;
    const meshes={solid:new THREE.InstancedMesh(cube,solid,capacity),panel:new THREE.InstancedMesh(cube,panel,capacity)};
    for(const [name,mesh] of Object.entries(meshes)){
      mesh.count=0;mesh.frustumCulled=false;mesh.receiveShadow=true;mesh.name='Tower collapse '+b.towerId+' · '+name;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(mesh);
    }
    const v={b,sim,meshes,clock:0,age:-1,budget:{dust:7,chunks:90,glass:70},nextDust:0,frozen:false,started:false};
    // A tower that was already down when we arrived goes straight to its ruin.
    if(!live){while(!sim.settled)sim.step();sim.impacts.length=0;}
    return v;
  }
  function draw(v){
    const counts={solid:0,panel:0};
    v.sim.each((p,x,y,z,q)=>{
      const which=p.kind==='panel'?'panel':'solid',mesh=v.meshes[which];
      if(counts[which]>=mesh.instanceMatrix.count)return;
      position.set(x,y,z);quaternion.set(q[0],q[1],q[2],q[3]);scale.set(p.w,p.h,p.d);
      matrix.compose(position,quaternion,scale);
      mesh.setMatrixAt(counts[which],matrix);mesh.setColorAt(counts[which]++,color.setHex(p.color));
    });
    for(const [name,mesh] of Object.entries(v.meshes)){
      mesh.count=counts[name];mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
  }
  function effects(v){
    const {b,sim,budget}=v,list=sim.impacts;
    if(!list.length)return;
    let n=0,sx=0,sz=0,sy=Infinity;
    for(const hit of list){
      n++;sx+=hit.x;sz+=hit.z;sy=Math.min(sy,hit.y);
      if(!collapseFx.chunk)continue;
      const glassy=hit.kind==='panel' && (hit.color&0xff)>((hit.color>>16)&0xff);
      const pool=glassy?'glass':'chunks';
      if(budget[pool]<=0 || hit.speed<(glassy?5:8))continue;
      const shards=glassy?4:2,palette=tints[glassy?'glass':hit.kind]??tints.slab;
      for(let k=0;k<shards && budget[pool]>0;k++,budget[pool]--){
        const a=Math.random()*Math.PI*2,speed=1.5+Math.random()*(glassy?5:3.5);
        const size=glassy?.05+Math.random()*.12:.14+Math.random()*.3;
        collapseFx.chunk(new THREE.Vector3(hit.x,hit.y+.3,hit.z),
          new THREE.Vector3(Math.cos(a)*speed,1+Math.random()*(glassy?4:3),Math.sin(a)*speed),
          new THREE.Vector3(size,glassy?size*.15:size*(.45+Math.random()*.5),size*(.7+Math.random()*.6)),
          palette[k%palette.length],glassy?1.6+Math.random():3+Math.random()*2.5,sim.groundAt(hit.x,hit.z)+size*.2);
      }
    }
    list.length=0;
    if(!collapseFx.dust || budget.dust<=0 || sim.time<v.nextDust)return;
    budget.dust--;v.nextDust=sim.time+.9;
    // The first wave of impacts sends a surge out from the base; later ones
    // keep the cloud fed where the debris is coming down.
    const radius=Math.max(4,Math.min(16,Math.max(b.w,b.d)*.6+n*.02));
    collapseFx.dust(sx/n,Math.max(b.base,sy-.4),sz/n,radius,Math.min(1.9,.9+n/40));
  }
  return (doors,dt)=>{
    const collapsed=doors?.collapsedTowers??[],events=doors?.structureFalls??[];
    for(const [id,v] of live)if(!collapsed.includes(id)){
      for(const mesh of Object.values(v.meshes)){scene.remove(mesh);mesh.dispose();}
      live.delete(id);
    }
    for(const id of collapsed){
      const b=towers.get(id);
      if(!b)continue;
      const event=events.find(e=>e.tower===id);
      let v=live.get(id);
      if(!v){
        // Without the original event (it has ended), rebuild from the recorded direction.
        const record=doors?.towerDirections?.[id];
        v=create(b,event??{key:'tower-'+id,tower:id,missing:(record?.lost??[]).map(cell=>id*towerStride+cell),direction:record,lean:record?.lean},!!event);
        live.set(id,v);
      }
      if(v.frozen)continue;
      let target;
      if(event){
        if(v.age!==event.age){v.age=event.age;v.clock=Math.max(v.clock,event.age/30);}
        else v.clock=Math.min((event.age+2)/30,v.clock+dt);
        target=v.clock;
      }else target=v.sim.time+dt;
      if(!v.started && event){
        v.started=true;
        // The lost storey blows out first.
        if(event.age<20)collapseFx.dust?.(b.x,towerBase+v.sim.failRow*bandHeight+1.5,b.z,Math.max(b.w,b.d)*.55,1.3);
      }
      // Far behind (a late join or a hidden tab): catch up silently.
      const behind=target-v.sim.time;
      if(behind>.5){while(v.sim.time<target-collapseStep && !v.sim.settled)v.sim.step();v.sim.impacts.length=0;}
      let steps=0;
      while(v.sim.time<target-collapseStep*.5 && !v.sim.settled && steps++<6)v.sim.step();
      effects(v);
      draw(v);
      if(v.sim.settled)v.frozen=true;
    }
  };
}
