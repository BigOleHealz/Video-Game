// Bake the CC-BY "Animated Dog, Shiba Inu" (quander) into public/dog-scan.glb:
// keep 43 body joints, fold face/toe weights into their kept ancestors,
// simplify to ~8k triangles, drop clips, recompress the colour map as WebP.
// See public/dog-credits.txt. The tools' dependencies are not game
// dependencies, so install them in a scratch folder and run from there:
//   npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
//   curl -LO https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-088/9abfce885a834399b2c3ccaed51cd474.glb
//   node bake-dog-scan.mjs 9abfce885a834399b2c3ccaed51cd474.glb public/dog-scan.glb 0.24
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {weld, simplify, prune, dedup, textureCompress} from '@gltf-transform/functions';
import {MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp';
const [,,input,output,ratio='0.24']=process.argv;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc=await io.read(input);const root=doc.getRoot();
const keep=new Set(['_rootJoint','root','COG_jnt','pelvis_jnt',...[1,2,3,4,5,6,7].map(i=>`tail_${i}_jnt`),
  ...['R','L'].flatMap(s=>[`${s}_hip_jnt`,`${s}_knee_jnt`,`${s}_ankle_jnt`,`${s}_foot_jnt`,`${s}_ear_base_jnt`,`${s}_ear_tip_jnt`,
    `${s}_clavicle_jnt`,`${s}_shoulder_jnt`,`${s}_elbow_jnt`,`${s}_wrist_jnt`,`${s}_hand_jnt`]),
  'spine_1_jnt','spine_2_jnt','chest_jnt','neck_base_jnt','neck_mid_jnt','head_jnt','jaw_jnt']);
const base=n=>n.getName().replace(/\.\d+.*$/,'');
for(const a of root.listAnimations()){for(const s of a.listSamplers()){s.getInput()?.dispose();s.getOutput()?.dispose();s.dispose();}for(const c of a.listChannels())c.dispose();a.dispose();}
for(const n of root.listNodes())if(['Light','Camera'].includes(n.getName()))n.dispose();
const skin=root.listSkins()[0],joints=skin.listJoints();
const parentOf=new Map();for(const n of root.listNodes())for(const c of n.listChildren())parentOf.set(c,n);
const kept=joints.filter(j=>keep.has(base(j)));
console.log('kept',kept.length,'of',joints.length);
const newIndex=new Map(kept.map((j,i)=>[j,i]));
const remap=joints.map(j=>{let n=j;while(n && !newIndex.has(n))n=parentOf.get(n);if(!n)throw new Error('orphan '+j.getName());return newIndex.get(n);});
const ibm=skin.getInverseBindMatrices(),oldIbm=ibm.getArray(),nextIbm=new Float32Array(kept.length*16);
kept.forEach((j,i)=>nextIbm.set(oldIbm.subarray(joints.indexOf(j)*16,joints.indexOf(j)*16+16),i*16));
ibm.setArray(nextIbm);
for(const j of joints)skin.removeJoint(j);for(const j of kept)skin.addJoint(j);
for(const mesh of root.listMeshes())for(const p of mesh.listPrimitives()){
  const J=p.getAttribute('JOINTS_0'),W=p.getAttribute('WEIGHTS_0'),n=J.getCount();
  const nj=new Uint8Array(n*4),nw=new Float32Array(n*4),a=[0,0,0,0],w=[0,0,0,0];
  for(let v=0;v<n;v++){
    J.getElement(v,a);W.getElement(v,w);const acc=new Map();
    for(let k=0;k<4;k++)if(w[k]>0){const t=remap[a[k]];acc.set(t,(acc.get(t)??0)+w[k]);}
    const top=[...acc].sort((x,y)=>y[1]-x[1]).slice(0,4),sum=top.reduce((s,x)=>s+x[1],0)||1;
    top.forEach(([t,x],k)=>{nj[v*4+k]=t;nw[v*4+k]=x/sum;});
  }
  J.setArray(nj);W.setArray(nw);
}
// Remove pruned joint nodes (keep children of kept nodes that are kept).
for(const j of joints)if(!newIndex.has(j))j.dispose();
const mat=root.listMaterials()[0];mat.setMetallicRoughnessTexture(null);mat.setMetallicFactor(0);mat.setRoughnessFactor(.86);
await MeshoptSimplifier.ready;
await doc.transform(weld(),simplify({simplifier:MeshoptSimplifier,ratio:+ratio,error:.004,lockBorder:false}),dedup(),prune(),
  textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:82}));
for(const m of root.listMeshes())for(const p of m.listPrimitives())console.log('tris',p.getIndices().getCount()/3,'verts',p.getAttribute('POSITION').getCount());
await io.write(output,doc);
