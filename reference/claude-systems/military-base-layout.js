// Buildings and fixtures of the West Harbor military base. Collision, the
// rendered scenery and any future damage state all read this one list, so
// each structure keeps a stable id and a solid footprint (#480 can key off it).
// Heights are metres above the island's ground. Everything stays clear of the
// runway, taxiways, hangars, helipads, Humvee pads, guard routes and the
// carrier gangway that crosses the west perimeter.
export const militaryStructures=[
  // Checkpoint at the causeway entrance. The road itself stays open.
  {id:'gatehouse',kind:'gatehouse',x:-142,z:-239.6,w:3.4,d:2.6,h:3},
  {id:'gate-pier-north',kind:'pier',x:-137.7,z:-237.7,w:.9,d:.9,h:6.6},
  {id:'gate-pier-south',kind:'pier',x:-137.7,z:-222.3,w:.9,d:.9,h:6.6},
  {id:'gate-sign',kind:'gantry',x:-137.7,z:-230,w:.7,d:15.4,bottom:5.6,h:6.6},
  {id:'gate-sandbags',kind:'sandbags',x:-142.5,z:-220.4,w:3.4,d:2.2,h:1.15},
  // Accommodation east of the helipads.
  {id:'barracks-north',kind:'barracks',x:-148,z:-206,w:10,d:20,h:7.2},
  {id:'barracks-south',kind:'barracks',x:-148,z:-178,w:10,d:20,h:7.2},
  // Headquarters with the flag on the parade ground in front.
  {id:'headquarters',kind:'headquarters',x:-197,z:-171.5,w:19,d:9,h:5.4},
  {id:'flagpole',kind:'pole',x:-197,z:-181,w:.35,d:.35,h:10},
  // Air traffic control beside the runway's midpoint.
  {id:'control-tower',kind:'tower',x:-206,z:-188,w:5,d:5,h:12.6},
  {id:'windsock',kind:'pole',x:-212.6,z:-200,w:.3,d:.3,h:5.4},
  // Motor pool: an open carport over both Humvee pads, entered from either end.
  ...[-213.6,-204,-194.4].flatMap((x,i)=>[-214.6,-205.4].map((z,j)=>
    ({id:`carport-post-${i}-${j}`,kind:'post',x,z,w:.35,d:.35,h:4.2}))),
  {id:'carport-roof',kind:'carport',x:-204,z:-210,w:20.4,d:10.4,bottom:4.1,h:4.45},
  {id:'container-a',kind:'container',x:-188.9,z:-213,w:2.44,d:6.06,h:2.59,tint:0x55613f},
  {id:'container-b',kind:'container',x:-188.9,z:-205.6,w:2.44,d:6.06,h:2.59,tint:0x7a5a3a},
  {id:'container-c',kind:'container',x:-188.9,z:-213,w:2.44,d:6.06,bottom:2.59,h:5.18,tint:0x4f5d63},
  // Fuel farm north of the dock entrance, inside a low bund wall.
  {id:'fuel-tank-west',kind:'tank',x:-151,z:-264,w:5.2,d:5.2,h:4.6},
  {id:'fuel-tank-east',kind:'tank',x:-144,z:-264,w:5.2,d:5.2,h:4.6},
  // Communications compound in the north-east corner.
  {id:'radome',kind:'radome',x:-152,z:-283,w:6.4,d:6.4,h:8.2},
  {id:'comms-shed',kind:'shed',x:-143,z:-283,w:5,d:4,h:3.1},
  {id:'radio-mast',kind:'mast',x:-146,z:-294,w:1.6,d:1.6,h:26},
  // Guard towers. The north-west corner is left to the carrier gangway foot.
  ...[[-140.6,-297.4],[-140.6,-162.6],[-241.8,-163],[-201,-297.6]].map(([x,z],i)=>
    ({id:`watchtower-${i}`,kind:'watchtower',x,z,w:3,d:3,h:8.6})),
  // Floodlight masts on the aprons, motor pool, barracks and gate.
  ...[[-194,-237],[-194,-265],[-194,-297.5],[-191.8,-199],[-157,-192],[-212,-168],[-149.5,-221]].map(([x,z],i)=>
    ({id:`floodlight-${i}`,kind:'floodlight',x,z,w:.3,d:.3,h:9})),
];
// Low concrete bund around the fuel tanks (walls only, so people can step in).
export const militaryFuelBund={west:-155.6,east:-139.4,north:-268.6,south:-259.4,h:.7};
export const militaryStructureBarriers=[
  ...militaryStructures.map(({id,x,z,w,d,h,bottom})=>
    ({structureId:id,x,z,w,d,h,...(bottom===undefined?{}:{bottom})})),
  ...(({west,east,north,south,h})=>[
    {structureId:'fuel-bund',x:(west+east)/2,z:north,w:east-west,d:.3,h},
    {structureId:'fuel-bund',x:(west+east)/2,z:south,w:east-west,d:.3,h},
    {structureId:'fuel-bund',x:west,z:(north+south)/2,w:.3,d:south-north,h},
    {structureId:'fuel-bund',x:east,z:(north+south)/2,w:.3,d:south-north,h},
  ])(militaryFuelBund),
];
// Paved zones laid over the turf. Taxiways, runway and pads sit on top.
export const militaryAprons=[
  {west:-193,east:-155.5,north:-299,south:-235.5,tint:0x8b8c86},
  {west:-216,east:-186,north:-223,south:-198,tint:0x86877f},
  {west:-158.5,east:-138.5,north:-219,south:-164,tint:0x8a8a82},
];
// An internal road from the main gate road down past the helipads to HQ.
export const militaryServiceRoad={west:-186,east:-180,north:-225,south:-165};
