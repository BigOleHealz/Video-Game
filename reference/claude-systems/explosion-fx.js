import * as THREE from 'three';

// Client-only explosion kit built on the shared smoke (missile-cloud puff),
// debris (fieldEffects particle) and fire (flame-fx) pools, so a blast adds
// no draw calls. Detail scales with the graphics tier.
//
//   const boom=explosionFx({puff,particle,random,fx,detail:()=>tier});
//   boom.blast(point,{normal,scale,surface,ground,water,camera});
//   boom.dust(x,y,z,radius,strength);   // billowing ground dust, e.g. a collapse
//   each frame: boom.update(dt); then around renderer.render:
//     const undo=boom.shakeCamera(camera); render; boom.unshake(camera,undo);
const UP=new THREE.Vector3(0,1,0);
const dustTints={wood:[0x8a7760,0xb9a88c],asphalt:[0x6f6b65,0xa29d94],metal:[0x6e6a66,0x9d978e],
  sand:[0xc2ab84,0xe0cfae],grass:[0x7a7357,0xaaa284]};
const debrisTints={wood:[0x6d5338,0x9a7a52],metal:[0x2f2e2d,0x6b6863],asphalt:[0x2b2a28,0x4d4a46]};
const density={low:.5,medium:1,high:1.35};

export function explosionFx({puff,particle,random,fx=null,detail=()=>'medium'}){
  const flashes=[],v=new THREE.Vector3(),offset=new THREE.Vector3();
  let shake=0,time=0;
  const count=base=>Math.max(1,Math.round(base*(density[detail()]??1)));
  const hemisphere=(normal,bias)=>{
    const d=new THREE.Vector3(random()*2-1,random()*2-1,random()*2-1);
    if(d.lengthSq()<1e-4)d.copy(normal);
    d.normalize().addScaledVector(normal,bias);
    if(d.dot(normal)<0)d.addScaledVector(normal,-2*d.dot(normal));
    return d.normalize();
  };

  function blast(at,{normal=UP,scale=1,surface,ground=at.y,water=false,camera=null}={}){
    const s=scale,point=new THREE.Vector3().copy(at),low=point.y-ground<2.6;
    const [dark,light]=dustTints[surface]??[0x7d776f,0xaba59b];
    // A white-hot core that is gone within a few frames.
    puff(point.clone().addScaledVector(normal,.8*s),new THREE.Vector3(),1.4*s,5.2*s,.2,0xfff4dc,1);
    // Fireball: hot lobes thrown outward that cool through orange to soot.
    for(let i=0,n=count(11);i<n;i++){
      const dir=hemisphere(normal,.55),speed=(2.8+random()*3.4)*s;
      puff(point.clone().addScaledVector(normal,.6*s).addScaledVector(dir,.5*s),dir.multiplyScalar(speed),1.6*s,(3.6+random()*2.2)*s,
        .8+random()*.5,i%3?0xffa23e:0xffd47a,.96,0x231e1b,.4*s);
    }
    // Smoke column: dark, buoyant, slow to clear.
    for(let i=0,n=count(9);i<n;i++){
      const jx=random()-.5,jz=random()-.5;
      puff(point.clone().add(v.set(jx*1.2*s,.4*s,jz*1.2*s)),new THREE.Vector3(jx*1.4*s,(1.1+random()*1.6)*s,jz*1.4*s),
        1.8*s,(4.8+random()*3.2)*s,4+random()*3.5,i%2?0x2f2c2a:0x4a4642,.72,0x8b867e,(.45+random()*.5)*s);
    }
    if(water){
      // A white spray column and a low ring of mist.
      for(let i=0,n=count(12);i<n;i++){
        const a=random()*Math.PI*2,r=random()*.8*s;
        puff(new THREE.Vector3(point.x+Math.cos(a)*r,ground+.2,point.z+Math.sin(a)*r),
          new THREE.Vector3(Math.cos(a)*1.2,(5+random()*6)*s,Math.sin(a)*1.2),.6*s,(1.6+random())*s,.9+random()*.6,0xe6f1ef,.85,0xb8cfcc,-2.5);
      }
    }else if(low){
      // Shockwave: a fast skirt of dust racing out along the ground.
      for(let i=0,n=count(16);i<n;i++){
        const a=(i+random()*.6)/n*Math.PI*2,dx=Math.cos(a),dz=Math.sin(a),speed=(6+random()*4)*s;
        puff(new THREE.Vector3(point.x+dx*.5*s,ground+.25,point.z+dz*.5*s),new THREE.Vector3(dx*speed,.25+random()*.5,dz*speed),
          .5*s,(1.9+random()*1.2)*s,1.3+random()*1.1,i%2?dark:light,.66,light,.15);
      }
      fx?.ground(point.x,ground,point.z,{radius:1.2*s,life:3.5});
    }
    // Heavy debris that arcs under real gravity, bounces once and settles.
    const [chunkDark,chunkLight]=debrisTints[surface]??[0x55524d,0x8a857c];
    for(let i=0,n=count(15);i<n;i++){
      const dir=hemisphere(normal,.35),size=(.04+random()*.12)*s;
      particle(point.clone().addScaledVector(dir,.2),dir.multiplyScalar((4+random()*8)*s),
        new THREE.Vector3(size,size*(.5+random()*.7),size*(.8+random()*.6)),i%3?chunkDark:chunkLight,2.6+random()*2.2,
        {gravity:9.81,settleY:ground+size*.4,bounce:.32,spin:6+random()*10});
    }
    fx?.embers(point,count(10),{spread:1.3*s,lift:3,speed:6*s});
    flashes.push({x:point.x,y:point.y+.6,z:point.z,age:0,strength:3.2*s});
    if(camera){
      const distance=camera.position.distanceTo(point);
      shake=Math.min(1,Math.max(shake,s*12/(distance*distance*.06+distance+4)));
    }
  }

  // Ground dust that billows outward and up, for collapses and heavy impacts.
  function dust(x,y,z,radius=4,strength=1){
    const k=Math.max(.2,strength),n=count(10+radius*2);
    for(let i=0;i<n;i++){
      const a=(i+random())/n*Math.PI*2,dx=Math.cos(a),dz=Math.sin(a),r=radius*(.6+random()*.5);
      puff(new THREE.Vector3(x+dx*r,y+.4+random()*.6,z+dz*r),
        new THREE.Vector3(dx*(1.6+random()*2.4)*k,(.5+random()*1.4)*k,dz*(1.6+random()*2.4)*k),
        1.2+radius*.15,(3+radius*.45+random()*2)*k,4+random()*4,i%3?0x8f887c:0xb3ab9d,.7,0xc9c2b4,.25);
    }
  }

  function update(dt){
    time+=dt;
    let n=0;
    for(const f of flashes){
      f.age+=dt;
      if(f.age>.5)continue;
      const fade=1-f.age/.5;
      fx?.glow(f.x,f.y,f.z,f.strength*fade*fade);
      flashes[n++]=f;
    }
    flashes.length=n;
    shake*=Math.exp(-dt*5.5);
    if(shake<.003)shake=0;
  }

  // Offsets the camera for this frame only; unshake puts it back after render.
  function shakeCamera(camera){
    if(!shake)return null;
    const k=shake*.22;
    offset.set(Math.sin(time*67.3)+.5*Math.sin(time*131),Math.sin(time*59.1+1.7)+.5*Math.sin(time*113+.4),Math.sin(time*71.9+3.1))
      .multiplyScalar(k);
    camera.position.add(offset);
    return offset;
  }
  function unshake(camera,applied){if(applied)camera.position.sub(applied);}

  return {blast,dust,update,shakeCamera,unshake,get shake(){return shake;}};
}
