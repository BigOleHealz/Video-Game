import * as THREE from 'three';

// Lofts hull cross-sections into longitudinal strips. Each strip shares its
// vertices along the length, so the topsides shade as one smooth surface
// instead of a row of flat station panels, while every chine and boot-stripe
// edge keeps a crisp crease. rows[i][j] is point j of station i.
// strips lists [fromPoint, toPoint, tint] pairs.
export function hullStrips(batch,rows,strips,steps=4){
  const curves=rows[0].map((_,j)=>new THREE.CatmullRomCurve3(
    rows.map(row=>new THREE.Vector3(...row[j])),false,'centripetal'));
  const count=(rows.length-1)*steps+1,a=new THREE.Vector3(),b=new THREE.Vector3();
  for(const [from,to,tint] of strips){
    const position=[],index=[];
    for(let i=0;i<count;i++){
      const t=i/(count-1);
      curves[from].getPoint(t,a);curves[to].getPoint(t,b);
      position.push(a.x,a.y,a.z,b.x,b.y,b.z);
      if(i){const p=2*(i-1);index.push(p,p+2,p+3,p,p+3,p+1);}
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
    geometry.setIndex(index);geometry.computeVertexNormals();
    batch.add(geometry,tint,0,0,0);geometry.dispose();
  }
}
