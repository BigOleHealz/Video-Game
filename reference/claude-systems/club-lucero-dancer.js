import * as THREE from 'three';
import {sections,faceGeometry} from './civilian-view.js';

// Club Lucero's dancers are modelled separately from street civilians: an
// adult hourglass figure on the shared rig, a two-piece stage set, long hair,
// and heels. Skin and fabric take a club key light and a coloured rim that
// follows the room's wash, so the performers read clearly on a dark stage.
export const clubClock={value:0};
const oval=new THREE.SphereGeometry(1,14,10);
const hoop=new THREE.TorusGeometry(1,.13,5,14);
const lit=`
  float facing=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
  float rim=pow(1.-facing,2.4);
  vec3 wash=mix(vec3(1.,.2,.6),vec3(.36,.42,1.),.5+.5*sin(clubTime*.55));
  vec3 key=vec3(1.,.84,.78)*max(0.,dot(normal,normalize(vec3(.25,.6,.8))));
  outgoingLight+=diffuseColor.rgb*(key*clubKey+wash*rim*.6)+wash*rim*.05;`;
function stageMaterial(options,key,sparkle=0){
  const m=new THREE.MeshPhongMaterial({vertexColors:true,...options});
  m.onBeforeCompile=shader=>{
    shader.uniforms.clubTime=clubClock;
    shader.vertexShader='varying vec3 vSequin;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvSequin=position;');
    shader.fragmentShader=`uniform float clubTime;varying vec3 vSequin;\n`+shader.fragmentShader.replace('#include <opaque_fragment>',
      `float clubKey=${key.toFixed(3)};${lit}
      ${sparkle?`vec3 cell=floor(vSequin*150.);
      float glint=fract(sin(dot(cell,vec3(12.99,78.23,37.72))+floor(clubTime*6.)*1.7)*43758.55);
      outgoingLight+=step(.962,glint)*pow(facing,1.5)*vec3(1.,.92,.96)*${sparkle.toFixed(2)};`:''}
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey=()=>'lucero-'+key+'-'+sparkle;
  return m;
}
let materials;
function dancerMaterials(){
  return materials??={
    skin:stageMaterial({shininess:26,specular:0x2b211d},.5),
    sequin:stageMaterial({shininess:90,specular:0x8a8088},.32,1.4),
    patent:stageMaterial({shininess:120,specular:0x9a9aa6},.25),
    hair:stageMaterial({shininess:38,specular:0x3a302a},.32),
  };
}

// Torso (upper bone): waist, ribcage and bust measured from the floor.
const torso=sections([[.955,.150,.104,.004],[1.0,.137,.097,.002],[1.06,.121,.089,0],[1.13,.128,.093,-.004],
  [1.21,.145,.099,-.008],[1.28,.155,.102,-.011],[1.35,.162,.100,-.009],[1.41,.168,.092,-.002],
  [1.452,.152,.078,.004],[1.478,.090,.060,.008],[1.50,.05,.046,.006]],22);
const band=sections([[1.262,.152,.103,-.012],[1.284,.154,.104,-.012]],22);
const pelvis=sections([[.80,.118,.094,.012],[.845,.158,.111,.014],[.90,.180,.121,.016],[.95,.170,.114,.009],[.995,.150,.104,.004],[1.02,.141,.100,.002]],22);
const brief=sections([[.818,.130,.100,.012],[.85,.162,.114,.014],[.885,.177,.121,.016],[.905,.180,.122,.016]],22);
const chain=sections([[.986,.152,.106,.003],[.992,.152,.106,.003]],22);
const thigh=sections([[.05,.088,.092],[-.02,.097,.100,.004],[-.12,.091,.094,.004],[-.22,.079,.082],[-.31,.066,.069,-.004],[-.405,.052,.056,-.004]],16);
const bootTop=sections([[-.17,.088,.091],[-.19,.087,.090],[-.31,.070,.073,-.004],[-.41,.056,.060,-.004]],16);
const calf=sections([[.03,.052,.056],[-.06,.056,.062,.008],[-.16,.050,.056,.010],[-.27,.038,.043,.004],[-.36,.031,.035],[-.40,.032,.036,-.004]],14);
const bootCalf=sections([[.035,.057,.061],[-.06,.060,.066,.008],[-.16,.054,.060,.010],[-.27,.042,.047,.004],[-.36,.036,.040],[-.405,.038,.043,-.006]],14);
const upperArm=sections([[-.285,.044,.045],[-.19,.050,.052],[-.08,.058,.060],[-.02,.058,.058],[.035,.036,.038]],12);
const forearm=sections([[-.236,.031,.030],[-.15,.037,.037],[-.06,.047,.045],[.015,.041,.040]],12);
const glove=sections([[-.240,.034,.033],[-.15,.040,.040],[-.06,.050,.048],[.0,.046,.045]],12);

function part(joint,material,draw){
  const b=new BatchRef();draw(b);const mesh=b.mesh(joint,material,false);
  if(mesh)mesh.userData.dancer=true;return mesh;
}
let BatchRef;

export function dressDancer(rig,p,Batch,material,textiles){
  BatchRef=Batch;
  const M=dancerMaterials();
  const add=(b,c,x,y,z,w,h,d,rx=0,ry=0,rz=0)=>b.add(oval,c,x,y,z,w,h,d,rx,ry,rz);
  // Torso, shoulders and bust.
  part(rig.upper,M.skin,b=>{
    b.add(torso,p.skin,0,0,0);
    add(b,p.skin,0,1.505,.008,.045,.075,.045);
    for(const s of [-1,1]){
      add(b,p.skin,s*.162,1.428,.002,.066,.044,.062,0,0,-s*.24);
      add(b,p.skin,s*.061,1.336,-.07,.071,.069,.064);
      add(b,p.skin,s*.075,1.16,.072,.06,.08,.035);
    }
  });
  part(rig.upper,M.sequin,b=>{
    for(const s of [-1,1]){
      add(b,p.top,s*.064,1.321,-.076,.075,.062,.064,.08,0,s*.05);
      b.beam(p.top,[s*.045,1.372,-.128],[s*.03,1.492,-.03],.011,.006);
      b.beam(p.top,[s*.12,1.30,-.10],[s*.155,1.285,.02],.012,.006);
      add(b,p.trim,s*.012,1.318,-.132,.009,.009,.009);
    }
    b.add(band,p.top,0,0,0,1.01,1,1.01);
    b.add(chain,p.trim,0,0,0,1.0,1,1.0);
    add(b,p.trim,0,1.036,-.092,.007,.007,.006);
    add(b,p.trim,0,1.30,-.135,.012,.016,.008);
    // Fine chain draped from the belly to the hips.
    for(let i=0;i<9;i++){
      const a=(i/8-.5)*2.2,x=Math.sin(a)*.14,z=-Math.cos(a)*.10-.002,y=.975-.03*Math.cos(a*1.4);
      add(b,p.trim,x,y,z,.006,.006,.006);
    }
  });
  // Hips and the brief.
  part(rig.body,M.skin,b=>{
    b.add(pelvis,p.skin,0,0,0);
    for(const s of [-1,1])add(b,p.skin,s*.071,.878,.058,.088,.097,.08);
  });
  part(rig.body,M.sequin,b=>{
    b.add(brief,p.top,0,0,0,1.02,1,1.02);
    for(const s of [-1,1]){
      add(b,p.top,s*.073,.86,.071,.086,.072,.074,-.1);
      b.beam(p.top,[s*.168,.90,-.02],[s*.165,.968,.0],.012,.006);
      add(b,p.trim,s*.17,.94,-.005,.016,.016,.008);
    }
    if(p.fringe){
      for(let i=0;i<34;i++){
        const a=i/34*Math.PI*2,x=Math.sin(a)*.188,z=-Math.cos(a)*.129+.016;
        const len=.10+.03*Math.cos(a*2);
        b.beam(p.trim,[x,.905,z],[x*1.05,.905-len,z*1.04],.0045,.0045);
      }
    }
  });
  const face=new THREE.Mesh(faceGeometry({face:p.face}),textiles.faces);
  face.position.y=.003;rig.head.add(face);
  part(rig.head,M.hair,b=>hair(b,p));
  part(rig.head,M.sequin,b=>{for(const s of [-1,1])b.add(hoop,p.trim,s*.104,.07,.008,.024);});
  for(const limb of rig.limbs){
    const {side,leg,knee,ankle,arm,forearm:elbow}=limb;
    part(leg,M.skin,b=>b.add(thigh,p.skin,0,0,0));
    if(p.boots){
      part(leg,M.patent,b=>b.add(bootTop,p.boot,0,0,0));
      part(knee,M.patent,b=>b.add(bootCalf,p.boot,0,0,0));
    }else part(knee,M.skin,b=>b.add(calf,p.skin,0,0,0));
    if(!p.boots)part(ankle,M.skin,b=>{
      b.beam(p.skin,[0,.0,.004],[0,-.118,-.092],.052,.042);
      add(b,p.skin,0,-.128,-.118,.03,.022,.045);
    });
    part(ankle,M.patent,b=>shoe(b,p,add));
    part(arm,M.skin,b=>b.add(upperArm,p.skin,0,0,0));
    if(!p.gloves)part(elbow,M.skin,b=>{b.add(forearm,p.skin,0,0,0);handShape(b,p.skin,side,add);});
    part(elbow,M.sequin,b=>{
      if(p.gloves)return;
      for(const y of [-.205,-.188])b.add(hoop,p.trim,0,y,0,.036,.036,.04,Math.PI/2);
    });
    if(p.gloves)part(elbow,M.patent,b=>{b.add(glove,p.boot,0,0,0);handShape(b,p.boot,side,add);});
  }
  rig.civilian=p;rig.tools=[];
}

function handShape(b,c,side,add){
  add(b,c,0,-.252,.002,.031,.043,.022);
  for(let i=0;i<4;i++){
    const x=side*(i-1.5)*.0125;
    add(b,c,x,-.291+.006*Math.abs(i-1),-.004,.0085,.031-.003*Math.abs(i-1),.011,-.2);
  }
  add(b,c,-side*.026,-.248,-.017,.011,.029,.012,-.36);
}

function shoe(b,p,add){
  const sole=p.boots?p.boot:p.sole,heel=p.boots?p.boot:p.sole;
  if(p.boots){
    b.beam(p.boot,[0,.01,.006],[0,-.118,-.094],.058,.048);
    add(b,p.boot,0,-.13,-.12,.034,.026,.05);
    add(b,p.boot,0,-.04,.032,.036,.04,.036);
  }else{
    for(const y of [-.006,-.09])b.beam(p.top,[-.034,y,-.01+y*.9],[.034,y,-.01+y*.9],.006,.006);
    b.beam(p.top,[0,-.02,.03],[0,-.02,-.03],.005,.072);
    add(b,p.sole,0,-.05,.035,.03,.012,.03);
  }
  // Platform under the ball of the foot and a slim heel under the arch.
  add(b,sole,0,-.157,-.118,.038,.017,.062);
  b.beam(heel,[0,-.05,.042],[0,-.168,.05],.018,.016);
  add(b,heel,0,-.172,.05,.014,.005,.014);
}

function hair(b,p){
  const add=(c,x,y,z,w,h,d,rx=0,rz=0)=>b.add(oval,c,x,y,z,w,h,d,rx,0,rz);
  const a=p.hair,c=p.hair2??p.hair;
  add(a,0,.205,.018,.109,.08,.107,-.15);
  add(c,-.022,.238,-.022,.09,.036,.086,0,-.12);
  for(const s of [-1,1])add(a,s*.095,.168,.018,.027,.065,.074);
  // Long fall down the back, widening over the shoulder blades.
  const n=12;
  for(let i=0;i<n;i++){
    const f=i/(n-1),y=.16-.47*f,z=.082+.055*f+.02*Math.sin(f*Math.PI);
    const w=.102+.04*Math.sin(f*Math.PI)-.03*f,wave=p.waves?.016*Math.sin(f*10):.004*Math.sin(f*6);
    add(i%2?c:a,wave,y,z,w,.052,.046);
    if(p.waves)for(const s of [-1,1])add(i%2?a:c,s*(w*.86)+wave,y-.02,z-.01,.032,.05,.034,0,s*.3);
  }
  // Front strands frame the face and fall forward over one or both shoulders.
  for(const s of [-1,1]){
    const front=p.waves || s>0;
    for(let i=0;i<7;i++){
      const f=i/6,wave=p.waves?.012*Math.sin(f*9+s):0;
      const x=s*(.093+.055*f)+wave,y=.13-.30*f,z=front ? -.004-.052*f : .04+.07*f;
      add(i%2?c:a,x,y,z,.03,.058,.036,0,s*(.12-.2*f));
    }
  }
}
