import * as THREE from 'three';

// A foam collar where the hull meets the water. Moored boats get a thin,
// slowly lapping line; under way the bow throws a wider wave off its shoulders
// and the transom churns. One small mesh per hull, animated in the shader.
const segments=18;
function outline(beam,bow,stern){
  const side=[],length=stern-bow;
  for(let i=0;i<=segments;i++){
    const t=i/segments,z=bow+t*length;
    const fullness=t<.38?Math.pow(Math.sin(t/.38*Math.PI/2),.75):1-.07*(((t-.38)/.62)**2);
    side.push([beam*fullness,z,t]);
  }
  const points=[];
  for(const [x,z,t] of side)points.push([x,z,t,0]);
  for(const u of [.5,0,-.5])points.push([side.at(-1)[0]*u,stern,1,1]);
  for(let i=side.length-1;i>=1;i--){const [x,z,t]=side[i];points.push([-x,z,t,0]);}
  return points;
}

export function hullFoam(scene,{beam,bow,stern,top=8}){
  const points=outline(beam,bow,stern),n=points.length;
  const position=[],normal=[],shape=[],index=[];
  let around=0;
  for(let i=0;i<n;i++){
    const [x,z,t,transom]=points[i],prev=points[(i-1+n)%n],next=points[(i+1)%n];
    if(i)around+=Math.hypot(x-prev[0],z-prev[1]);
    let nx=next[1]-prev[1],nz=-(next[0]-prev[0]);
    const len=Math.hypot(nx,nz)||1;nx/=len;nz/=len;
    if(i===0){nx=0;nz=-1;}
    // Bow wave peaks at the shoulders, a little aft of the stem.
    const shoulder=Math.exp(-(((t-.16)/.14)**2)),wash=transom||t>.93?1:0;
    for(const outer of [0,1]){
      position.push(x-nx*.035,0,z-nz*.035);normal.push(nx,nz);shape.push(outer,around,shoulder,wash);
    }
    const j=2*i,k=2*((i+1)%n);index.push(j,k,j+1,j+1,k,k+1);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute('outward',new THREE.Float32BufferAttribute(normal,2));
  geometry.setAttribute('shape',new THREE.Float32BufferAttribute(shape,4));
  geometry.setIndex(index);
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,0,(bow+stern)/2),(stern-bow)/2+beam+3);
  const uniforms={time:{value:0},speed:{value:0}};
  const material=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-2,
    vertexShader:`attribute vec2 outward;attribute vec4 shape;uniform float speed,time;varying vec2 strip;varying float wave;
      void main(){float outer=shape.x;
        float width=.24+.06*sin(time*1.7+shape.y*1.3)+speed*(.22+1.35*shape.z)+speed*1.6*shape.w;
        vec3 p=position+outer*vec3(outward.x,0.,outward.y)*width;
        p.z+=outer*speed*shape.z*.9;
        strip=vec2(shape.y,outer);wave=shape.z;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
    fragmentShader:`uniform float time,speed;varying vec2 strip;varying float wave;
      float hash(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      void main(){float drift=time*(.35+2.2*speed);
        float lace=noise(vec2(strip.x*3.1-drift*.6,strip.y*4.-drift))*.65+noise(vec2(strip.x*9.,strip.y*11.+drift*1.3))*.35;
        float edge=pow(1.-strip.y,1.4)*smoothstep(0.,.12,strip.y+.02);
        float body=smoothstep(.18-.15*speed,.70,lace+.35*(1.-strip.y));
        float alpha=edge*body*(.85+.3*speed+.25*wave*speed);
        gl_FragColor=vec4(vec3(.80,.90,.87),clamp(alpha,0.,.92));
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new THREE.Mesh(geometry,material);mesh.name='Hull foam';mesh.renderOrder=1;mesh.visible=false;
  scene.add(mesh);
  let smooth=0;
  return (boat,dt,waterY)=>{
    if(!boat || boat.wrecked){mesh.visible=false;return;}
    mesh.visible=true;
    const target=Math.min(1,Math.abs(boat.speed??0)/top);
    smooth+=(target-smooth)*Math.min(1,dt*3);
    uniforms.speed.value=boat.speed<0?smooth*.45:smooth;uniforms.time.value+=dt;
    mesh.position.set(boat.x,waterY+.025,boat.z);mesh.rotation.set(0,-boat.yaw,0);
  };
}
