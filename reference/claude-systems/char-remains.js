import * as THREE from 'three';

// Burned-down wood leaves a blackened, ashy patch on whatever it stood on:
// sand, a deck, a pier. Freshly burned patches still glow with embers and
// fade to cold char over twenty seconds. One instanced mesh, nearest first.
const COOL_TICKS=600;
export function charRemains(scene,limit=32){
  const geometry=new THREE.PlaneGeometry().rotateX(-Math.PI/2),material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
    vertexShader:`varying vec2 vUv;varying vec3 tint;varying vec2 vSize;
      void main(){vUv=uv;tint=instanceColor;
        vSize=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[2].xyz));
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 vUv;varying vec3 tint;varying vec2 vSize;
      float hash(vec2 p){return fract(sin(dot(p,vec2(23.9,67.1)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}
      void main(){vec2 m=vUv*vSize;float grain=noise(m*3.1+tint.g*17.)*.65+noise(m*11.)*.35;
        vec2 edge=min(vUv,1.-vUv)*vSize;float inside=min(edge.x,edge.y);
        float alpha=smoothstep(0.,.55,inside+.35*(grain-.5))*(.78+.2*grain);
        vec3 color=mix(vec3(.018,.014,.012),vec3(.16,.15,.14),smoothstep(.62,.9,grain));
        float ember=smoothstep(.72,.95,noise(m*6.+3.))*tint.r;
        gl_FragColor=vec4(color+ember*vec3(1.,.28,.04),alpha);
        #include <colorspace_fragment>
      }`});
  const mesh=new THREE.InstancedMesh(geometry,material,limit),pose=new THREE.Object3D(),color=new THREE.Color();
  mesh.visible=false;mesh.frustumCulled=false;mesh.renderOrder=1;mesh.name='Charred remains';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(mesh);
  return {
    // patches: [{x,y,z,w,d,heat,seed}] sorted nearest first.
    draw(patches){
      let count=0;
      for(const p of patches){
        if(count>=limit)break;
        pose.position.set(p.x,p.y+.015,p.z);pose.scale.set(p.w,1,p.d);pose.updateMatrix();
        mesh.setMatrixAt(count,pose.matrix);mesh.setColorAt(count++,color.setRGB(p.heat,p.seed,0));
      }
      mesh.count=count;mesh.visible=!!count;
      if(count){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;}
    },
    heat:(tick,end)=>end==null||tick==null?0:Math.max(0,1-(tick-end)/COOL_TICKS),
  };
}
