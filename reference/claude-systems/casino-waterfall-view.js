import * as THREE from 'three';
import {cascadeVoid as V,cascadeBasin as B} from './palma-site.js';

// The Salt Arcade cascade: a 15 m sheet of water falling through all three gaming
// floors into a black-marble basin. Everything is shader-animated; no lights, and
// five draw calls that hide with the rest of the gaming floor.
const noise=`
  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return s;}`;
const LIP=16.05,WATER=1.24,WALL=V.x+V.w/2-.42,Z0=V.z-V.d/2+.35,Z1=V.z+V.d/2-.35;
const fallX=(t,v)=>WALL-.5-v*t,fallY=t=>LIP-4.9*t*t,T=Math.sqrt((LIP-WATER)/4.9);
const impact=fallX(T,.55);

export function grandCascade({interior,solid,metal,glow,box,disc,ball}){
  const time={value:0};
  const ivory=0xf2e8d4,gold=0xd8b25a,deep=0xb8893e,marble=0x101b19,warm=0xffd894;
  // ── Architecture: a black-marble wall in a gold proscenium, a bronze lip and the basin.
  box(solid,marble,WALL+.07,(.8+16.6)/2,V.z,.1,15.8,V.d+.8);
  for(const z of [V.z-V.d/2-.15,V.z+V.d/2+.15]){
    box(solid,ivory,WALL-.25,(.8+16.6)/2,z,.7,15.8,.5);
    for(const s of [-1,1])box(metal,gold,WALL-.61,(.8+16.6)/2,z+s*.25,.06,15.8,.06);
    box(glow,warm,WALL-.61,(.8+16.6)/2,z,.03,15.2,.1);
  }
  box(metal,deep,WALL-.28,LIP+.12,V.z,.62,.22,V.d-.5);
  box(metal,gold,WALL-.6,LIP+.26,V.z,.08,.1,V.d-.4);
  box(glow,warm,WALL-.56,LIP-.04,V.z,.04,.05,V.d-.6);
  box(solid,ivory,WALL-.2,16.4,V.z,.5,.4,V.d+.6);
  // A gold sunburst inlaid in the marble glints through the falling water.
  for(let i=1;i<24;i++){
    const a=Math.PI*i/24,c=Math.cos(a),sn=Math.sin(a);
    const len=Math.min(14,(V.d/2+.2)/Math.max(.001,Math.abs(c)),(LIP-.5-1.3)/Math.max(.001,sn));
    metal.beam(i%2?deep:gold,[WALL-.01,1.3+sn*1.2,V.z+c*1.2],[WALL-.01,1.3+sn*len,V.z+c*len],i%2?.05:.09,.03);
  }
  for(const r of [1.1,2.2])for(let i=0;i<12;i++){
    const a=Math.PI*i/12,b=Math.PI*(i+1)/12;
    metal.beam(gold,[WALL-.01,1.3+r*Math.sin(a),V.z+r*Math.cos(a)],[WALL-.01,1.3+r*Math.sin(b),V.z+r*Math.cos(b)],.08,.03);
  }
  // Basin: black marble kerb with gold coping, lit underwater strip on the room side.
  const bx0=B.x-B.w/2,bx1=B.x+B.w/2,bz0=B.z-B.d/2,bz1=B.z+B.d/2,top=.8+.5;
  for(const [x,z,w,d] of [[bx0+.15,B.z,.3,B.d],[B.x,bz0+.15,B.w,.3],[B.x,bz1-.15,B.w,.3]]){
    box(solid,marble,x,(.8+top)/2,z,w,.5,d);
    box(metal,gold,x,top+.02,z,w+.04,.04,d+.04);
  }
  box(solid,0x0b2a2a,B.x+.15,.82,B.z,B.w-.3,.02,B.d-.6);
  box(glow,0x9fe8dc,bx0+.31,WATER-.2,B.z,.02,.05,B.d-.7);
  for(let i=0;i<9;i++)glow.add(ball,0xffe2a8,impact+.5,WATER-.08,Z0+(i+.5)*(Z1-Z0)/9,.5,.08,.5);
  // Glass panels and gold posts under the gold top rails of the upper balustrades.
  for(const y of [6.8,11.8]){
    for(let i=0;i<=12;i++)box(metal,gold,V.x-V.w/2-.05,y+.55,V.z-V.d/2+i*V.d/12,.06,1.1,.06);
    box(glow,warm,V.x-V.w/2-.05,y+.04,V.z,.08,.03,V.d);
    box(metal,gold,V.x-V.w/2-.05,y+1.1,V.z,.09,.07,V.d+.1);
    for(const z of [V.z-V.d/2-.05,V.z+V.d/2+.05]){
      box(metal,gold,V.x,y+1.1,z,V.w,.07,.09);
      for(let i=0;i<=3;i++)box(metal,gold,V.x-V.w/2+i*V.w/3,y+.55,z,.06,1.1,.06);
    }
    box(solid,ivory,V.x-V.w/2-.05,y-.12,V.z,.2,.26,V.d+.2);
    box(metal,gold,V.x-V.w/2-.16,y-.24,V.z,.03,.04,V.d+.2);
  }
  const railGlass=new THREE.Mesh(new THREE.BoxGeometry(.02,.95,V.d).translate(0,.5,0),
    new THREE.MeshStandardMaterial({color:0x9ccfc6,transparent:true,opacity:.18,roughness:.05,metalness:.3,depthWrite:false}));
  for(const y of [6.8,11.8]){const g=railGlass.clone();g.position.set(V.x-V.w/2-.05,y,V.z);interior.add(g);}

  // ── Falling water: two layers (dense curtain, faster veil) along a ballistic arc.
  const rows=28,pos=[],uv=[],layer=[],idx=[];
  for(const [l,v,off] of [[0,.55,0],[1,.78,-.05]]){
    const base=pos.length/3;
    for(let k=0;k<=rows;k++){
      const t=T*k/rows,x=fallX(t,v)+off,y=fallY(t)+(k===0?.02:0);
      for(const z of [Z0,Z1]){pos.push(x,y,z);uv.push(z,k/rows);layer.push(l);}
      if(k)idx.push(base+2*k-2,base+2*k-1,base+2*k,base+2*k-1,base+2*k+1,base+2*k);
    }
  }
  const sheet=new THREE.BufferGeometry();
  sheet.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  sheet.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  sheet.setAttribute('layer',new THREE.Float32BufferAttribute(layer,1));
  sheet.setIndex(idx);sheet.computeVertexNormals();
  const sheetMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,uniforms:{time},
    vertexShader:`attribute float layer;varying vec2 vUv;varying float vLayer;varying vec3 vWp,vN;
      void main(){vUv=uv;vLayer=layer;vec4 w=modelMatrix*vec4(position,1.);vWp=w.xyz;vN=normalize(mat3(modelMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader:`uniform float time;varying vec2 vUv;varying float vLayer;varying vec3 vWp,vN;${noise}
      void main(){
        float d=vUv.y,veil=vLayer;
        float fall=sqrt(d)*7.;                 // water accelerates, so the pattern stretches
        float t=time*(1.+.4*veil);
        vec2 q=vec2(vUv.x*(2.4+veil*1.3),fall*2.6-t*2.4);
        float streak=fbm(vec2(q.x*2.2,q.y*.33));
        float fine=noise(vec2(q.x*16.,q.y*1.4-t*1.7));
        float body=smoothstep(.28,.78,streak);
        float gap=fbm(vec2(vUv.x*1.15+7.3*veil,fall*1.3-t*1.9));
        float hold=.62-.32*d-.18*veil;
        float breakup=smoothstep(hold-.2,hold+.12,gap+.25*body);
        float lip=1.-smoothstep(0.,.05,d);
        float a=mix(.22,.78,body)*mix(1.,breakup,smoothstep(.02,.35,d));
        a*=veil>.5?.55*smoothstep(.01,.2,d):1.;
        a=max(a,lip*(veil>.5?0.:.82));
        vec3 deep=vec3(.04,.14,.15),foam=vec3(.95,.98,1.);
        vec3 col=mix(deep,foam,clamp(.04+body*body*.55+fine*.3*d+pow(d,3.)*.5,0.,1.));
        col+=vec3(1.,.70,.32)*(.38*smoothstep(.55,1.,d)+.3*lip);
        vec3 v=normalize(cameraPosition-vWp);
        float f=pow(1.-abs(dot(v,vN)),2.);
        col=mix(col,vec3(1.,.97,.9),f*.25);
        float spark=step(.985,noise(vec2(vUv.x*60.,fall*30.-t*12.)));
        col+=spark*.6;
        gl_FragColor=vec4(col,clamp(a,0.,.96));
        #include <colorspace_fragment>
      }`});
  const curtain=new THREE.Mesh(sheet,sheetMat);curtain.name='Cascade curtain';curtain.renderOrder=2;interior.add(curtain);

  // ── Basin surface: churning white water at the impact line, ripples spreading out.
  const pool=new THREE.Mesh(new THREE.PlaneGeometry(B.w-.6,B.d-.6).rotateX(-Math.PI/2),new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{time},
    vertexShader:'varying vec3 wp;void main(){vec4 p=modelMatrix*vec4(position,1.);wp=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader:`uniform float time;varying vec3 wp;${noise}
      void main(){
        float dx=abs(wp.x-(${impact.toFixed(3)}));
        float churn=fbm(vec2(wp.z*1.6,wp.x*3.-time*1.2)+fbm(wp.xz*2.+time*.7));
        float foam=smoothstep(.25,.9,churn)*exp(-dx*1.7)+exp(-dx*4.)*.6;
        float rings=sin(dx*13.-time*7.+noise(wp.xz*3.)*3.)*.5+.5;
        vec3 v=normalize(cameraPosition-wp);
        float f=pow(1.-abs(v.y),3.);
        vec3 water=mix(vec3(.02,.16,.16),vec3(.07,.36,.34),rings*exp(-dx*.5)*.5);
        water+=vec3(1.,.78,.42)*f*.35;
        vec3 col=mix(water,vec3(.94,.97,.98),clamp(foam,0.,1.));
        gl_FragColor=vec4(col,clamp(.72+.25*foam+.2*f,0.,.97));
        #include <colorspace_fragment>
      }`}));
  pool.position.set(B.x+.15,WATER,B.z);pool.name='Cascade basin';pool.renderOrder=1;interior.add(pool);

  // ── Caustics and running sheen on the wet marble behind the fall.
  const wall=new THREE.Mesh(new THREE.PlaneGeometry(V.d+.6,15.6).rotateY(-Math.PI/2),new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{time},
    vertexShader:'varying vec3 wp;void main(){vec4 p=modelMatrix*vec4(position,1.);wp=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader:`uniform float time;varying vec3 wp;${noise}
      void main(){
        vec2 p=vec2(wp.z,wp.y);
        float c=abs(sin(fbm(p*1.3+vec2(0.,time*.9))*9.+time));
        float caustic=pow(1.-c,6.);
        float run=fbm(vec2(p.x*3.,p.y*.4+time*2.2));
        float base=smoothstep(.0,6.,16.-wp.y)*.4+smoothstep(6.,1.,wp.y)*.8;
        vec3 col=vec3(1.,.74,.38)*caustic*base*.38+vec3(.35,.75,.7)*smoothstep(.55,.8,run)*.12;
        gl_FragColor=vec4(col,1.);
      }`}));
  wall.position.set(WALL+.01,.8+7.9,V.z);wall.name='Cascade caustics';interior.add(wall);

  // ── Mist: soft drifting billows rising from the plunge line.
  const count=520,seed=new Float32Array(count*4),mp=new Float32Array(count*3);
  for(let i=0;i<count;i++)for(let k=0;k<4;k++)seed[i*4+k]=Math.random();
  const mg=new THREE.BufferGeometry();
  mg.setAttribute('position',new THREE.BufferAttribute(mp,3));mg.setAttribute('seed',new THREE.BufferAttribute(seed,4));
  mg.boundingSphere=new THREE.Sphere(new THREE.Vector3(V.x,5,V.z),14);
  const mist=new THREE.Points(mg,new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{time},
    vertexShader:`attribute vec4 seed;uniform float time;varying float alpha;
      void main(){
        float phase=fract(seed.x+time*(.10+.08*seed.w));
        vec3 p=vec3(${impact.toFixed(3)}+(seed.z-.5)*.9-phase*(1.2+2.4*seed.w),
          ${WATER.toFixed(2)}+.1+phase*(2.2+5.*seed.w*seed.w),
          ${Z0.toFixed(2)}+seed.y*${(Z1-Z0).toFixed(2)}+sin(phase*6.+seed.x*20.)*.4);
        alpha=sin(3.1416*phase)*(.10+.12*(1.-seed.w));
        vec4 mv=viewMatrix*vec4(p,1.);
        gl_PointSize=(70.+260.*phase*seed.w+60.*seed.z)/max(1.,-mv.z);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`varying float alpha;
      void main(){vec2 c=gl_PointCoord-.5;float r=dot(c,c)*4.;if(r>1.)discard;
        gl_FragColor=vec4(vec3(.93,.97,.98),alpha*(1.-r)*(1.-r));}`}));
  mist.name='Cascade mist';mist.renderOrder=3;mist.frustumCulled=false;interior.add(mist);

  return {update(dt){time.value=(time.value+dt)%1000;}};
}
