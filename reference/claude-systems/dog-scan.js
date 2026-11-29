import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';

// Scanned-style dog: "Animated Dog, Shiba Inu" by quander (CC-BY 4.0), baked by
// tools/bake-dog-scan.mjs to one 8k-triangle skinned mesh with 43 body joints.
// dog-view.js keeps animating the same invisible joint groups as the old
// procedural dog; poseScanDog() turns those joint rotations into bone poses.
const coats={
  // Base is the shiba's red-gold, under is its cream. Retriever keeps the scan's own colours.
  spaniel:{base:0x8e482b,under:0xe6dcc6,scale:[1,.94,1.03]},
  retriever:{scale:[1.08,1.01,1.07]},
  shepherd:{base:0x2d2925,under:0xc0925f,scale:[.99,1.05,1.03]},
};
const LENGTH=1.12,CENTER_Z=-.1;
let templatePromise,template=null,failed=false;

function recolor(source,coat){
  const c=coats[coat];
  if(!c.base)return source;
  const material=source.clone(),base=new THREE.Color(c.base),under=new THREE.Color(c.under);
  material.onBeforeCompile=shader=>{
    shader.uniforms.coatBase={value:base};shader.uniforms.coatUnder={value:under};
    shader.fragmentShader='uniform vec3 coatBase;uniform vec3 coatUnder;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      // The scan is red-gold on top and cream below. Saturation separates the
      // two; brightness relative to each tone keeps the painted fur detail.
      vec3 fur=diffuseColor.rgb;
      float hi=max(fur.r,max(fur.g,fur.b)),lo=min(fur.r,min(fur.g,fur.b));
      float sat=(hi-lo)/max(hi,.001),light=dot(fur,vec3(.2126,.7152,.0722));
      float gold=smoothstep(.30,.62,sat);
      vec3 tone=mix(coatUnder*light/.62,coatBase*light/.34,gold);
      diffuseColor.rgb=mix(fur,tone,smoothstep(.04,.14,light));
    `);
  };
  material.customProgramCacheKey=()=>'dog-scan-coat-'+coat;
  return material;
}

export function loadDogScan(url='./dog-scan.glb'){
  return templatePromise??=new GLTFLoader().loadAsync(url).then(gltf=>{
    let mesh;
    gltf.scene.traverse(node=>{if(node.isSkinnedMesh)mesh=node;});
    if(!mesh)throw new Error('Missing dog skin');
    mesh.geometry.userData.sharedFieldKit=true;
    gltf.scene.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(gltf.scene,true),size=bounds.getSize(new THREE.Vector3());
    const materials=Object.fromEntries(Object.keys(coats).map(coat=>[coat,recolor(mesh.material,coat)]));
    template={scene:gltf.scene,bounds,scale:LENGTH/size.z,materials};
    return template;
  }).catch(error=>{failed=true;console.warn('Dog scan unavailable; showing the procedural dog.',error);});
}
export const dogScanReady=()=>template;
export const dogScanFailed=()=>failed;

const joint=(parent,x,y,z)=>{const o=new THREE.Group();o.position.set(x,y,z);parent.add(o);return o;};
const base=name=>name.replace(/(_jnt)[.\d].*$/,'$1');
const ident=new THREE.Quaternion(),q=new THREE.Quaternion(),v=new THREE.Vector3(),m=new THREE.Matrix4();

// A bone driven in body-frame axes: local = P⁻¹·E·P·rest, where P is the bone
// parent's rest orientation in the body frame.
function driven(bone,body){
  bone.parent.updateWorldMatrix(true,false);body.updateWorldMatrix(true,false);
  const parentInBody=new THREE.Matrix4().copy(body.matrixWorld).invert().multiply(bone.parent.matrixWorld);
  const p=new THREE.Quaternion();parentInBody.decompose(v,p,new THREE.Vector3());
  return {bone,p,pInv:p.clone().invert(),rest:bone.quaternion.clone(),restPosition:bone.position.clone(),
    restInBody:bone.position.clone().applyMatrix4(parentInBody),parentInverse:parentInBody.clone().invert()};
}
function turn(d,rotation,amount=1){
  q.copy(rotation);if(amount!==1)q.copy(ident).slerp(rotation,amount);
  d.bone.quaternion.copy(d.pInv).multiply(q).multiply(d.p).multiply(d.rest);
}
const euler=new THREE.Euler(),eq=new THREE.Quaternion();
const rot=(x,y=0,z=0)=>eq.setFromEuler(euler.set(x,y,z));

export function buildScanDog(scene,dog){
  const t=template,c=coats[dog.coat]??coats.retriever;
  const root=new THREE.Group();root.name='Dog · '+dog.name;root.scale.setScalar(dog.size);scene.add(root);
  const body=joint(root,0,0,0);body.scale.set(...c.scale);
  const model=cloneSkeleton(t.scene),fit=new THREE.Group();
  const center=t.bounds.getCenter(new THREE.Vector3());
  fit.rotation.y=Math.PI;fit.scale.setScalar(t.scale);
  fit.position.set(center.x*t.scale,-t.bounds.min.y*t.scale,center.z*t.scale+CENTER_Z);
  fit.add(model);body.add(fit);
  const bones={};let skin;
  model.traverse(node=>{
    if(node.isBone)bones[base(node.name)]=node;
    if(node.isSkinnedMesh){
      skin=node;node.material=t.materials[dog.coat]??t.materials.retriever;node.castShadow=true;node.receiveShadow=true;
      node.frustumCulled=false;
    }
  });
  root.updateMatrixWorld(true);
  // Invisible joints in the procedural dog's layout, so dog-view.js and the
  // leash, carry and kick code keep working unchanged.
  const neck=joint(body,0,.55,-.272),tail=joint(body,0,.515,.335),jaw=joint(neck,0,.135,-.112);
  const ears=[-1,1].map(side=>joint(neck,side*.103,.294,.001));
  const legs=[];
  for(const side of [-1,1])for(const rear of [false,true]){
    const hip=joint(body,side*(rear?.108:.117),.433,rear?.273:-.207);
    legs.push({hip,knee:joint(hip,0,-.193,rear?-.055:.022),side,rear});
  }
  const d=name=>driven(bones[name],body);
  const sideOf=name=>{bones[name].getWorldPosition(v);body.worldToLocal(v);return Math.sign(v.x);};
  const chain=(names)=>names.map(d);
  const scan={skin,bones,
    neck:chain(['neck_base_jnt','neck_mid_jnt','head_jnt']),head:bones.head_jnt,
    jaw:d('jaw_jnt'),tail:chain([1,2,3,4,5,6,7].map(i=>`tail_${i}_jnt`)),
    ears:[],legs:[]};
  for(const s of ['L','R']){
    const side=sideOf(`${s}_ear_base_jnt`);
    scan.ears[side<0?0:1]=d(`${s}_ear_base_jnt`);
    const front=sideOf(`${s}_shoulder_jnt`),back=sideOf(`${s}_hip_jnt`);
    scan.legs.push({side:front,rear:false,upper:d(`${s}_shoulder_jnt`),mid:d(`${s}_elbow_jnt`),low:d(`${s}_wrist_jnt`),paw:d(`${s}_hand_jnt`)});
    scan.legs.push({side:back,rear:true,upper:d(`${s}_hip_jnt`),mid:d(`${s}_knee_jnt`),low:d(`${s}_ankle_jnt`),paw:d(`${s}_foot_jnt`)});
  }
  const neckRest=neck.position.clone();
  return {root,body,neck,tail,legs,jaw,ears,scan,neckRest};
}

const neckShare=[.45,.3,.25],tailShare=[.26,.22,.18,.14,.12,.1,.08];
export function poseScanDog(rig){
  const {scan,neck,tail,jaw,ears,legs,neckRest}=rig;
  // Neck bend spreads down the neck to the head; a lunge or flinch slides the neck root.
  scan.neck.forEach((d,i)=>turn(d,neck.quaternion,neckShare[i]));
  const n0=scan.neck[0];
  v.copy(neck.position).sub(neckRest).add(n0.restInBody).applyMatrix4(n0.parentInverse);n0.bone.position.copy(v);
  scan.head.scale.setScalar(neck.visible?1:.001);
  turn(scan.jaw,rot(jaw.rotation.x*.75));
  scan.ears.forEach((d,i)=>turn(d,rot(ears[i].rotation.x*.35,ears[i].rotation.y*.35,ears[i].rotation.z*.35)));
  // The wag travels: later tail joints trail the base and swing wider.
  const wag=tail.rotation.y,lift=tail.rotation.x;
  scan.tail.forEach((d,i)=>turn(d,rot(lift*tailShare[i]*1.4,wag*tailShare[i]*(1.15+.08*i)*Math.cos(i*.32))));
  for(const leg of legs){
    const s=scan.legs.find(l=>l.side===leg.side && l.rear===leg.rear);
    const h=leg.hip.rotation,k=leg.knee.rotation.x;
    turn(s.upper,rot(h.x,h.y,h.z));
    if(leg.rear){
      // Stifle, hock and paw share the procedural knee bend so the hock flexes back.
      turn(s.mid,rot(-Math.abs(k)*.55));turn(s.low,rot(Math.abs(k)*1.25));turn(s.paw,rot(-Math.abs(k)*.55));
    }else{
      // Front: the elbow folds and the wrist curls the paw up behind it.
      turn(s.mid,rot(k*.45));turn(s.low,rot(k*1.35));turn(s.paw,rot(-k*.25));
    }
  }
}
