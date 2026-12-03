import { CITY, walkInPlan } from './src/index';
const b = CITY.buildings.find(x=>x.id==='deco-w1')!; const p = walkInPlan(b, CITY);
console.log(JSON.stringify(p.stairwell), p.furniture.filter(f=>f.storey===0 && !f.kind.startsWith('stair')).map(f=>`${f.kind}@${f.x.toFixed(1)},${f.z.toFixed(1)}`).join(' '));
