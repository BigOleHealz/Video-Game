import {Vector3,Quaternion} from 'three';
import {club,clubPoint,stageTop,lucero,cabaretMove,BPM} from './club-lucero.js';

// Poses for the Club Lucero cast. A move fills a pose record: hips and spine
// angles, leg angles, and hand targets in the torso frame (or a grip on the
// nearest pole). Consecutive moves cross-fade, and both arms are solved with
// the same two-bone reach so hands land on the pole, the hips or the hair.
const TAU=Math.PI*2,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const ease=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
const bell=x=>x<=0||x>=1?0:Math.sin(Math.PI*x);
const upperLength=.275,lowerLength=.265;
const down=new Vector3(0,-1,0),reach=new Vector3(),bend=new Vector3(),elbow=new Vector3(),segment=new Vector3();
const inverse=new Quaternion(),grip=new Vector3(),hint=new Vector3(),target=new Vector3();

function blank(){
  return {bx:0,by:0,bz:0,brx:0,brz:0,sx:0,sy:0,sz:0,hx:0,hy:0,hz:0,lift:0,
    legs:[0,1].map(()=>({x:0,y:0,z:0,k:0,a:0})),
    hands:[0,1].map(()=>({x:0,y:1,z:0,ex:0,ey:-1,ez:.6,pole:0,h:1.8}))};
}
const scratch=[blank(),blank()];
function hand(P,side,x,y,z,ex,ey,ez){
  const h=P.hands[side<0?0:1];
  Object.assign(h,{x:side*x,y,z,ex:side*ex,ey,ez,pole:0});
}
function poleHand(P,side,height){
  const h=P.hands[side<0?0:1];
  h.pole=1;h.h=height;h.ex=side;h.ey=.25;h.ez=.3;
  h.x=side*.24;h.y=height;h.z=-.1;
}
function leg(P,side,x,z,k,a=0,y=0){Object.assign(P.legs[side<0?0:1],{x,y,z:side*z,k,a});}
const onHip=(P,s)=>hand(P,s,.205,1.0,.01,1,-.05,.45);
const inHair=(P,s,lift=0)=>hand(P,s,.07,1.71+lift,.05,1,.65,-.15);
const onThigh=(P,s,y=.82)=>hand(P,s,.14,y,-.11,.7,-.4,.75);

// Catwalk legs: each foot lands in front of the other, toe first.
function strideLegs(P,c,size=1){
  for(const s of [-1,1]){
    const ph=c+(s>0?Math.PI:0),swing=Math.sin(ph),lift=Math.max(0,Math.cos(ph));
    leg(P,s,(.34*swing+.05)*size,-.07,-(.12+.62*lift)*size,-.18*lift-.06,0);
  }
  P.bx=.055*Math.sin(c);P.brz=-.09*Math.sin(c);P.sz=.12*Math.sin(c);P.sy=-.10*Math.sin(c);
  P.by=-.018*Math.abs(Math.cos(c));
}

const moves={
  sway(P,tau,b){
    const w=Math.sin(b/2),roll=Math.sin(b/4);
    P.bx=.075*w;P.by=-.035*Math.abs(w)-.02;P.brz=-.13*w;P.sz=.19*w;P.sy=.14*roll;P.sx=.07;
    P.hz=-.08*w;P.hx=.06;P.hy=-.1*roll;
    for(const s of [-1,1]){
      const bendLeg=Math.max(0,-s*w);
      leg(P,s,.16*bendLeg+.02,-.05*bendLeg+.03,-.42*bendLeg-.04,-.25*bendLeg);
    }
    const which=Math.sin(b/16)>0?1:-1;
    inHair(P,which,.04*Math.sin(b/2));onHip(P,-which);
  },
  bodyroll(P,tau,b){
    const r=b/2;
    P.sx=.22*Math.sin(r);P.brx=-.10*Math.sin(r+1.2);P.bz=.06*Math.sin(r+1.2);P.by=-.06-.04*Math.cos(r);
    P.hx=-.25*Math.sin(r-.9);P.sz=.06*Math.sin(r/2);P.bx=.04*Math.sin(r/2);
    for(const s of [-1,1])leg(P,s,.14+.08*Math.sin(r+1.2),.02,-.32-.14*Math.sin(r+1.2),-.1);
    // Both hands trace down the body as the wave travels through it.
    const slide=.5+.5*Math.sin(r/2);
    for(const s of [-1,1])hand(P,s,.11+.07*slide,1.42-.5*slide,-.15+.04*slide,1,-.3,.5);
  },
  hairflip(P,tau){
    const x=tau/2.2,forward=ease(x/.45)*(1-ease((x-.45)/.18)),whip=bell((x-.5)/.5);
    P.sx=-.75*forward+.28*whip;P.hx=-.55*forward+.6*whip;P.by=-.10*forward-.03;
    P.bz=.10*forward;
    for(const s of [-1,1]){
      leg(P,s,.22*forward+.04,.06,-.30*forward-.05,-.1);
      if(forward>.3)onThigh(P,s,.8);else inHair(P,s,.08*whip);
    }
  },
  lookback(P,tau,b){
    const pop=Math.sin(b/2),s=Math.sin(b/8)>0?1:-1;
    P.bx=.09*pop;P.brz=-.15*pop;P.sz=.2*pop;P.sy=.42*s;P.hy=.85*s;P.hx=.12;P.sx=.12;P.bz=-.04;
    for(const side of [-1,1]){
      const bendLeg=Math.max(0,-side*pop);
      leg(P,side,.12*bendLeg+.02,.04,-.38*bendLeg-.05,-.2*bendLeg);
    }
    onHip(P,-s);inHair(P,s,.03*pop);
  },
  kneel(P,tau,b){
    const x=tau,down=ease(x/1.2)*(1-ease((x-5.2)/1.2)),arch=Math.sin(b/2);
    P.by=-.5*down;P.bz=.04*down;
    P.sx=down*(.16+.22*arch);P.brx=-down*(.06+.08*arch);P.hx=down*(.32+.22*arch);P.hz=.08*Math.sin(b/4);
    P.bx=.04*Math.sin(b/4)*down;P.sz=-.07*Math.sin(b/4)*down;
    for(const s of [-1,1])leg(P,s,.06*(1-down),.08*down,-1.62*down-.05,-.55*down,0);
    inHair(P,1,.05*arch);
    if(down>.5)hand(P,-1,.16,.86-.25*down,-.04,.8,-.2,.6);else onHip(P,-1);
  },
  strut(P,tau,b,seg){
    const c=tau*TAU*1.05;
    strideLegs(P,c);P.sx=.06;P.hx=.04;P.hy=-.06*Math.sin(c);
    onHip(P,1);hand(P,-1,.22+.03*Math.sin(c),1.02+.03*Math.sin(c),-.06-.12*Math.sin(c+Math.PI),.4,-1,.4);
  },
  walkaround(P,tau,b,seg){
    const s=Math.sign(seg.orbit?.w||1),c=tau*TAU*.9;
    strideLegs(P,c,.85);P.sx=.12;P.hx=.12;P.hy=s*.28;P.sy=s*.12;
    poleHand(P,s,1.86+.04*Math.sin(c));
    hand(P,-s,.58,1.28+.05*Math.sin(b/2),-.2,.2,-1,.3);
  },
  spin(P,tau,b,seg,m){
    const s=Math.sign(seg.orbit?.w||1),x=tau/seg.dur,tuck=bell(Math.min(1,x*1.15));
    P.lift=m.lift;P.sx=.24*tuck;P.hx=.4*tuck;P.brz=-s*.18*tuck;P.bx=-s*.05*tuck;P.sz=s*.08*tuck;
    // Chair spin: knees drawn up together, toes pointed, both hands high.
    leg(P,s,1.25*tuck,-.03,-1.45*tuck-.05,-.7*tuck);
    leg(P,-s,.95*tuck,-.08,-1.85*tuck-.05,-.7*tuck);
    poleHand(P,s,2.05+m.lift*.2);poleHand(P,-s,1.62+m.lift*.2);
    if(tuck<.35){hand(P,-s,.58,1.32,-.18,.2,-1,.3);P.hands[s<0?1:0].pole=0;}
  },
  backslide(P,tau,b){
    const x=tau/4.4,sq=ease(x/.45)*(1-ease((x-.62)/.3)),roll=bell((x-.6)/.4);
    P.by=-.46*sq;P.bz=.14*sq;P.sx=-.22*sq+.24*roll;P.brx=.04*sq-.1*roll;P.hx=-.1*sq+.3*roll;P.hy=.18*Math.sin(b/4);
    for(const s of [-1,1])leg(P,s,1.25*sq+.04,.1*sq,-2.0*sq-.06,-.35*sq);
    for(const s of [-1,1]){
      const h=P.hands[s<0?0:1];poleHand(P,s,1.86-.44*sq);h.ex=s;h.ey=.4;h.ez=-.5;
    }
  },
  host(P,tau,b,seg,m){
    // Daniel minds the VIP rope: weight on one leg, arms folded, scanning the room.
    P.sx=-.02;P.hy=.45*Math.sin(m.t*.21)+.2*Math.sin(m.t*.53);P.hx=-.03;P.bx=.02;P.brz=-.03;
    leg(P,1,.03,.05,-.06);leg(P,-1,.01,.08,-.02);
    for(const s of [-1,1])hand(P,s,-.10,1.25+(s>0?.03:0),-.17,1,-.6,.3);
  },
};

function evaluate(P,m,seg,tau){
  Object.assign(P,{bx:0,by:0,bz:0,brx:0,brz:0,sx:0,sy:0,sz:0,hx:0,hy:0,hz:0,lift:0});
  for(const l of P.legs)Object.assign(l,{x:0,y:0,z:0,k:0,a:0});
  const b=(m.t??0)*TAU*BPM/60;
  (moves[seg.kind]??moves.sway)(P,tau,b,seg,m);
}
function blend(a,b,w){
  for(const k of ['bx','by','bz','brx','brz','sx','sy','sz','hx','hy','hz','lift'])a[k]+=(b[k]-a[k])*w;
  for(let i=0;i<2;i++){
    for(const k of ['x','y','z','k','a'])a.legs[i][k]+=(b.legs[i][k]-a.legs[i][k])*w;
    const h=a.hands[i],g=b.hands[i];
    for(const k of ['x','y','z','ex','ey','ez','pole','h'])h[k]+=(g[k]-h[k])*w;
  }
}
function solveArm(arm,forearm,goal,elbowHint){
  reach.copy(goal).sub(arm.position);
  const distance=clamp(reach.length(),.05,upperLength+lowerLength-.0005);
  reach.normalize();
  bend.copy(elbowHint).addScaledVector(reach,-bend.copy(elbowHint).dot(reach));
  if(bend.lengthSq()<1e-6)bend.set(0,0,1);
  bend.normalize();
  const along=(distance*distance+upperLength*upperLength-lowerLength*lowerLength)/(2*distance);
  elbow.copy(reach).multiplyScalar(along).addScaledVector(bend,Math.sqrt(Math.max(0,upperLength*upperLength-along*along)));
  arm.quaternion.setFromUnitVectors(down,segment.copy(elbow).normalize());
  segment.copy(reach).multiplyScalar(distance).sub(elbow).normalize();
  inverse.copy(arm.quaternion).invert();
  forearm.quaternion.setFromUnitVectors(down,segment.applyQuaternion(inverse));
}
function poleFor(m,performer){
  if(performer===3)return lucero.vipPole;
  let best=lucero.mainPole,d=Infinity;
  for(const p of [lucero.mainPole,...lucero.stagePoles]){
    const e=Math.hypot(p.u-m.u,p.v-m.v);if(e<d){d=e;best=p;}
  }
  return best;
}

export function poseCabaret(actor,state,t){
  for(const kit of actor.tools)kit.visible=false;
  if(state.clubSince!=null){
    actor.body.position.y=-.38;actor.spine.rotation.x=.06;
    for(const {leg,knee,arm,forearm,side} of actor.limbs){
      leg.rotation.set(1.39,0,side*.07);knee.rotation.set(-1.52,0,0);
      arm.rotation.set(.18,0,side*.09);forearm.rotation.set(.76,0,0);
    }
    return;
  }
  const performer=state.performer;
  const m=performer===2?{seg:{kind:'host'},tau:t,t}:cabaretMove(performer,t,state.danceSince!=null?state.danceSince/30:null);
  if(!m)return;
  m.t=t;
  const [P,Q]=scratch;
  evaluate(P,m,m.seg,m.tau);
  if(m.prev && m.tau<.55){
    evaluate(Q,m,m.prev,m.prevTau);
    blend(Q,P,ease(m.tau/.55));
    for(const k in Q)if(k!=='legs' && k!=='hands')P[k]=Q[k];
    for(let i=0;i<2;i++){Object.assign(P.legs[i],Q.legs[i]);Object.assign(P.hands[i],Q.hands[i]);}
  }
  const root=actor.root;
  if(performer!==2){
    const at=clubPoint(m.u,m.v);
    root.position.set(at.x,club.floor+(performer===1?stageTop:0),at.z);
    root.rotation.y=-m.face;
  }
  actor.body.position.set(P.bx,P.by+P.lift,P.bz);
  actor.body.rotation.x=P.brx;actor.body.rotation.z=P.brz;
  actor.spine.rotation.set(P.sx,P.sy,P.sz,'YXZ');
  actor.head.rotation.set(P.hx,P.hy,P.hz,'YXZ');
  for(const limb of actor.limbs){
    const l=P.legs[limb.side<0?0:1];
    limb.leg.rotation.set(l.x,l.y,l.z);limb.knee.rotation.set(l.k,0,0);limb.ankle.rotation.set(l.a,0,0);
  }
  root.updateMatrixWorld(true);
  const pole=poleFor(m,performer),polePoint=clubPoint(pole.u,pole.v);
  for(const limb of actor.limbs){
    const h=P.hands[limb.side<0?0:1];
    target.set(h.x,h.y,h.z);
    if(h.pole>.01){
      grip.set(polePoint.x,root.position.y+h.h*root.scale.y,polePoint.z);
      actor.upper.worldToLocal(grip);
      // The hand wraps the far side of the pole rather than its centre.
      target.lerp(grip,h.pole);
    }
    solveArm(limb.arm,limb.forearm,target,hint.set(h.ex,h.ey,h.ez));
  }
}
