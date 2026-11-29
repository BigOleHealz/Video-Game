import {villaWings} from './casa-luma.js';
import {mareBase,mareUpper} from './palazzo-mare.js';
import {estatePiers} from './lantern-buildings-layout.js';
// Exterior trim, garden planting and night glow for the two Lantern Point
// mansions. Everything here merges into the district's existing batches, so it
// adds no draw calls of its own and the shared estate ruin masks hide it with
// the walls it is fixed to. Planting and gate piers stand outside the masks.
const ivory=0xf1e5ca,stone=0xd6c3a0,shadowStone=0xb9a483,bronze=0x4a4134,charcoal=0x2f312d;
const terracotta=0xb0674a,lamp=0xffe2a8;

export function dressEstates({box,masonry,cyl,leaf,glowBox,glowCyl,uplight}){
  dressCasa({box,masonry,cyl,glowBox,glowCyl});
  dressPalazzo({box,masonry,cyl,glowBox,glowCyl});
  for(const p of estatePiers)gatePier(p,{box,masonry,glowBox});
  // Palm uplights: a bronze can at the foot and a faint additive cone.
  for(const [x,z,height] of [[-39,-378,6.4],[-11,-378,6.4],[-39,-412,6.4],[-11,-412,6.4],
    [10.5,-457.4,6.6],[39.4,-456.2,6.6],[40.4,-436.1,6.6],...[16,22,28,34].map(x=>[x,-455.6,6.6])]){
    const dx=.42;
    cyl(bronze,x+dx,.06,z+.3,.2,.12);
    glowCyl(lamp,x+dx,.125,z+.3,.13,.02);
    uplight(x+dx*.6,z+.18,height);
  }
}

// A floating flat roof: the gallery slab gains a cantilevered eave with a thin
// charcoal fascia and a warm cove line. The terrace edges get the same cove.
function dressCasa({box,masonry,cyl,glowBox,glowCyl}){
  const gallery=villaWings[0],top=gallery.h;
  const west=gallery.x-gallery.w/2+.25,east=gallery.x+gallery.w/2-.25;
  const north=gallery.z-gallery.d/2+.15,south=gallery.z+gallery.d/2-.15,out=.55;
  const ring=[
    [(west+east)/2,north-out/2,east-west+2*out,out],[(west+east)/2,south+out/2,east-west+2*out,out],
    [west-out/2,(north+south)/2,out,south-north],[east+out/2,(north+south)/2,out,south-north],
  ];
  for(const [x,z,w,d] of ring)masonry(0xece5d3,x,top-.10,z,w,.20,d);
  const fx=[west-out,east+out],fz=[north-out,south+out];
  for(const z of fz)box(charcoal,(west+east)/2,top-.07,z,east-west+2*out+.06,.30,.06);
  for(const x of fx)box(charcoal,x,top-.07,(north+south)/2,.06,.30,south-north+2*out+.06);
  for(const z of fz)glowBox(lamp,(west+east)/2,top-.215,z+(z<gallery.z?.16:-.16),east-west+2*out-.3,.03,.07);
  for(const x of fx)glowBox(lamp,x+(x<gallery.x?.16:-.16),top-.215,(north+south)/2,.07,.03,south-north+2*out-.3);
  // Wing terraces: a dark fascia band trims each slab edge, with a cove line
  // above the pool-side glass.
  for(const wing of villaWings.slice(1)){
    const w=wing.w+.30,d=wing.d+.30,y=wing.h-.12;
    const z0=wing.z-d/2,z1=wing.z+d/2,x0=wing.x-w/2,x1=wing.x+w/2;
    box(charcoal,wing.x,y,z1+.03,w+.06,.26,.05);
    for(const x of [x0-.03,x1+.03])box(charcoal,x,y,(z0+z1)/2+.25,.05,.26,d-.5);
    const inner=wing.x<gallery.x?x1:x0,side=wing.x<gallery.x?-1:1;
    glowBox(lamp,inner+side*.12,wing.h-.27,wing.z+.4,.06,.03,wing.d-1.3);
  }
  // Low bronze path lights on the lawn in front of the pool deck.
  for(const x of [-31,-27,-23,-19]){
    cyl(bronze,x,.28,-380.4,.13,.56);
    glowCyl(lamp,x,.5,-380.4,.15,.1);
    cyl(bronze,x,.58,-380.4,.2,.04);
  }
}

// Mediterranean detail: moulded cornices with dentils under every slab, a
// rusticated plinth, keystoned arcade, parapet and terracotta chimneys.
function dressPalazzo({box,masonry,cyl,glowBox,glowCyl}){
  const tiers=[mareBase,...mareUpper];
  for(const b of tiers){
    const head=b.h-.24,x0=b.x-b.w/2,x1=b.x+b.w/2,z0=b.z-b.d/2,z1=b.z+b.d/2;
    const sides=[
      {alongX:true,at:z0,dir:-1,from:x0,to:x1},{alongX:true,at:z1,dir:1,from:x0,to:x1},
      {alongX:false,at:x0,dir:-1,from:z0,to:z1},{alongX:false,at:x1,dir:1,from:z0,to:z1},
    ];
    for(const s of sides){
      const length=s.to-s.from,mid=(s.from+s.to)/2;
      const run=(c,y,h,proj,extra,fn=box)=>{
        const off=s.at+s.dir*proj/2,len=length+2*extra;
        if(s.alongX)fn(c,mid,y,off,len,h,proj);else fn(c,off,y,mid,proj,h,len);
      };
      run(ivory,head-.06,.12,.56,.26,masonry);
      run(stone,head-.47,.04,.42,.18);
      const n=Math.floor(length/.34);
      for(let i=0;i<=n;i++){
        const u=s.from+(i+.5)*length/(n+1),p=s.at+s.dir*.22;
        if(s.alongX)box(ivory,u,head-.405,p,.11,.09,.11);else box(ivory,p,head-.405,u,.11,.09,.11);
      }
    }
  }
  // Rusticated plinth around the ground storey, broken at the east doorway.
  const b=mareBase,x0=b.x-b.w/2,x1=b.x+b.w/2,z0=b.z-b.d/2,z1=b.z+b.d/2,y=.33,h=.52;
  masonry(shadowStone,b.x,y,z0-.17,b.w+.42,h,.10);
  box(0x9e8b6d,b.x,y+h/2+.012,z0-.19,b.w+.46,.025,.12);
  masonry(shadowStone,x0-.17,y,(z0+z1)/2,.10,h,b.d);
  box(0x9e8b6d,x0-.19,y+h/2+.012,(z0+z1)/2,.12,.025,b.d);
  for(const [a,c] of [[z0,-442.5],[-439.5,z1]]){
    masonry(shadowStone,x1+.17,y,(a+c)/2,.10,h,c-a);
    box(0x9e8b6d,x1+.19,y+h/2+.012,(a+c)/2,.12,.025,c-a);
  }
  // Keystones and a dentilled cornice on the arcade front.
  for(const u of [-9.6,-3.2,3.2,9.6]){
    masonry(0xe4d5b5,25+u,3.48,-433.8,.46,.50,.78);
    box(0xc9b48f,25+u,3.23,-433.8,.34,.04,.80);
  }
  masonry(ivory,25,3.79,-433.42,27.2,.14,.24);
  for(let x=11.7;x<=38.3;x+=.34)box(ivory,x,3.675,-433.36,.11,.09,.11);
  // Pendant lanterns hang in the loggia between the columns.
  for(const u of [-9.6,-3.2,3.2,9.6]){
    const x=25+u,z=-435.4;
    box(bronze,x,3.6,z,.025,.5,.025);
    box(bronze,x,3.33,z,.36,.04,.36);
    glowBox(lamp,x,3.12,z,.27,.38,.27);
    for(const dx of [-.15,.15])for(const dz of [-.15,.15])box(bronze,x+dx,3.12,z+dz,.03,.42,.03);
    box(bronze,x,2.9,z,.32,.05,.32);
  }
  // Brass wall lanterns flank the street-facing doorways.
  const sconce=(x,y,z,nx,nz)=>{
    box(bronze,x,y,z,nz?.20:.05,.34,nx?.20:.05);
    const lx=x+nx*.17,lz=z+nz*.17;
    box(bronze,lx,y+.26,lz,.24,.04,.24);
    glowBox(lamp,lx,y+.06,lz,.17,.32,.17);
    box(bronze,lx,y-.13,lz,.2,.04,.2);
  };
  for(const x of [30.6,34.6])sconce(x,6.05,-439.35,0,1);
  for(const z of [-446.9,-442.9])sconce(30.2,9.0,z,1,0);
  // Two stuccoed chimneys rise through the tile roof with clay caps.
  const top=mareUpper[1].h;
  for(const x of [15.6,27.6]){
    masonry(0xf2c9a1,x,top+1.3,-449.4,.95,2.6,.95);
    masonry(ivory,x,top+2.65,-449.4,1.12,.12,1.12);
    for(const dx of [-.22,.22])box(terracotta,x+dx,top+2.83,-449.4,.32,.22,1.0,0,0,dx>0?-.55:.55);
    box(0x8f5038,x,top+2.94,-449.4,.12,.08,1.04);
  }
}

// Limestone gate piers with a bronze lantern on top.
function gatePier({x,z,w,d,h},{box,masonry,glowBox}){
  masonry(shadowStone,x,.14,z,w+.12,.28,d+.12);
  masonry(stone,x,h*.45,z,w,h*.9-.2,d);
  masonry(ivory,x,h*.9,z,w+.14,.12,d+.14);
  box(bronze,x,h*.9+.09,z,.36,.06,.36);
  glowBox(lamp,x,h*.9+.33,z,.26,.42,.26);
  for(const dx of [-.14,.14])for(const dz of [-.14,.14])box(bronze,x+dx,h*.9+.33,z+dz,.03,.44,.03);
  box(bronze,x,h*.9+.57,z,.40,.06,.40);
  box(bronze,x,h*.9+.66,z,.16,.12,.16);
}
