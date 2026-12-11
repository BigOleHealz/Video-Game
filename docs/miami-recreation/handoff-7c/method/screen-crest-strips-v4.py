#!/usr/bin/env python3
"""Recover the original 6c class 1/2 and orthophoto candidate screen."""
import argparse
import sys
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT / "handoff-5c" / "method"))
import json, collections
import numpy as np
import laspy, rasterio, shapefile
from PIL import Image,ImageDraw
from rasterio.windows import from_bounds
from pyproj import Transformer
from shapely.geometry import shape
from seawall_crests import px_values, FlippedTransform

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--tile-index', required=True, type=Path)
parser.add_argument('--lidar', required=True, action='append', type=Path)
parser.add_argument('--ortho', required=True, nargs=5, type=Path,
                    metavar='TIFF', help='NOAA 579000e2850000n, 579000e2853000n, 585000e2853000n, NAIP, NOAA 576000e2853000n, in order')
parser.add_argument('--out', required=True, type=Path, help='Empty scratch directory or one without these crop names')
args = parser.parse_args()
args.out.mkdir(parents=True, exist_ok=True)
f5=PROJECT/'handoff-5c'
base=json.load((f5/'water/seawall-crests-additions-v3.geojson').open())
out=args.out
order=('brickell-key','south-beach-bay','venetian')
hard={'vertical_seawall','bulkhead','quay'}
def relevant(f):
 p=f['properties']; h=p.get('crest_m_navd88'); a=p['area']
 return (h is not None and h<.6 or p.get('crest_method')=='estimated' or
         p['type'] in hard and h is None or a=='brickell-key')
fs=sorted([f for f in base['features'] if relevant(f)],key=lambda f: order.index(f['properties']['area']) if f['properties']['area'] in order else 3)
origin=np.array([587042.3982486561,2851015.7623790684])
assets=[
 ('','https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/579000e2850000n.tif','2023-10-21'),
 ('','https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/579000e2853000n.tif','2023-10-21'),
 ('','https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/585000e2853000n.tif','2023-10-21'),
 ('','https://naipeuwest.blob.core.windows.net/naip/v002/fl/2025/fl_030cm_2025/25080/m_2508015_se_17_030_20251117.tif','2025-11-17'),
 ('','https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/576000e2853000n.tif','2023-10-21'),
]
rasters=[]
for file,(_,url,date) in zip(args.ortho,assets):
 src=rasterio.open(file); tf=Transformer.from_crs(26917,src.crs,always_xy=True)
 rasters.append((src,url,date,tf))
lines=[shape(f['geometry']) for f in fs]
centres=np.array([l.interpolate(.5, normalized=True).coords[0] for l in lines])
global_xy=centres*[1,-1]+origin
tile_index=str(args.tile_index)
files={}
for root in args.lidar:
 files.update({p.name:p for p in root.glob('*.copc.laz') if p.is_file()})
groups=[[] for _ in fs]
padding=17
for sr in shapefile.Reader(tile_index).iterShapeRecords():
 name=sr.record[0]; path=files.get(name)
 if path is None: continue
 e0,n0,e1,n1=sr.shape.bbox
 inds=np.flatnonzero(np.all((global_xy>=[e0-padding,n0-padding]) & (global_xy<=[e1+padding,n1+padding]),axis=1))
 if not len(inds): continue
 xy=global_xy[inds]; lo=xy.min(axis=0)-padding; hi=xy.max(axis=0)+padding
 with laspy.CopcReader.open(path) as lidar:
  pts=lidar.query(laspy.copc.Bounds(lo,hi))
 keep=np.isin(pts.classification,[1,2]) & ~np.asarray(pts.withheld,dtype=bool)
 xyz=np.column_stack((pts.x,pts.y,pts.z))[keep]; xyz[:,:2]=(xyz[:,:2]-origin)*[1,-1]
 for i in inds:
  within=np.all(abs(xyz[:,:2]-centres[i])<=padding,axis=1)
  if np.any(within): groups[i].append((name,xyz[within]))
print('pooled',sum(bool(g) for g in groups),'of',len(fs),flush=True)
offsets=np.arange(-8,8.001,.125)
def scene(line):
 at=np.linspace(1,line.length-1,max(3,int(line.length/2)+1))
 if line.length<3: return
 axes=[]
 for s in at:
  p=np.array(line.interpolate(s).coords[0])
  p0=np.array(line.interpolate(max(s-1,0)).coords[0])
  p1=np.array(line.interpolate(min(s+1,line.length)).coords[0])
  v=p1-p0
  if np.linalg.norm(v)<.2: continue
  v=v/np.linalg.norm(v); normal=np.array([-v[1],v[0]])
  axes.append((s,p,v,normal))
 if len(axes)<3:return
 positions=np.array([p+normal*offsets[:,None] for _,p,_,normal in axes])
 for ir,(src,_,_,tf) in enumerate(rasters):
  pix=px_values(src,positions+origin*[1,-1],FlippedTransform(tf))
  if pix is not None and not np.any(np.all(pix[:,[0,-1],:3]<2,axis=-1)):
   return at, axes, pix, ir
def peaks(profile, side, allow_ridge):
 gray=np.mean(profile[:,:3],axis=1); nir=profile[:,3]; chroma=np.ptp(profile[:,:3],axis=1)
 results=[]
 for i in range(13,len(gray)-13):
  inside=np.median(gray[i+2:i+6]); outside=np.median(gray[i-7:i-3])
  n_in=np.median(nir[i+2:i+7]); n_out=np.median(nir[i-10:i-4])
  direct=np.median(gray[i+1:i+4])-np.median(gray[i-4:i-1])
  if n_out<94 and n_in-n_out>=18 and inside-outside>=14 and direct>=12 and np.median(chroma[i+2:i+5])<52:
   results.append((i+2, direct*.9+(n_in-n_out)*.35, 'rim'))
  if allow_ridge:
   crest=np.mean(gray[i-1:i+2]); prominence=crest-max(np.median(gray[i-6:i-3]),np.median(gray[i+3:i+6]))
   if prominence>10 and crest>65 and chroma[i]<44 and n_out<110:
    results.append((i,prominence*2+crest*.25,'ridge'))
 return [((offsets[i]*side),score,kind) for i,score,kind in results]
def fit(line, data, group, brick):
 at, axes, profiles, ir=data
 points=np.concatenate([p for _,p in group]); labels=np.concatenate([np.repeat(t,len(p)) for t,p in group])
 candidates=[]
 for side in (1,-1):
  possible=[]
  for (s,p,v,normal), raw in zip(axes,profiles):
   d=points[:,:2]-p
   valid=abs(d@v)<=1.25; cross=d@normal
   row=[]
   for offset,score,kind in peaks(raw[::side],side,brick):
    if kind=='ridge' and abs(offset)<.4: continue
    selected=valid & (abs(cross-offset)<=.25)
    if selected.sum()<5:continue
    zz=points[selected,2]; a,h,b=np.percentile(zz,[5,50,95])
    if h<.25 or h>3.2 or b-a>.18:continue
    position=p+normal*offset
    row.append(dict(s=round(float(s),3),x=round(float(position[0]),3),z=round(float(position[1]),3),
                    offset=round(float(offset),3),height=round(float(h),3),p05=round(float(a),3),p95=round(float(b),3),
                    n=len(zz),sample_indices=np.flatnonzero(selected),score=round(float(score)-abs(offset)*2,2),
                    kind=kind,tiles=np.unique(labels[selected]).tolist()))
   possible.append(row)
  for ref in [p for row in possible for p in row]:
   observations=[]
   for row in possible:
    match=[r for r in row if abs(r['offset']-ref['offset'])<=1.0 and abs(r['height']-ref['height'])<=.11 and r['kind']==ref['kind']]
    if match:
     observations.append(max(match,key=lambda r:r['score']-abs(r['offset']-ref['offset'])*7))
   if len(observations)<3: continue
   samples=points[np.unique(np.concatenate([obs['sample_indices'] for obs in observations])),2]; q=np.percentile(samples,[5,50,95])
   if q[2]-q[0]>.18: continue
   span=observations[-1]['s']-observations[0]['s']
   maxgap=np.max(np.diff([o['s'] for o in observations]))
   if span<min(7,line.length*.55) or maxgap>5.3 or len(samples)<18:
    continue
   score=span*2+len(observations)*6+np.mean([o['score'] for o in observations])-(maxgap-2)*5
   candidates.append((score,side,observations,q,len(samples),ir))
 if not candidates:return
 _,side,samples,q,support_n,ir=max(candidates,key=lambda c:c[0])
 for r in samples:r.pop('sample_indices');r.pop('score')
 return dict(side=side,observations=samples,quantiles=[round(float(y),3) for y in q],support_n=support_n,imagery=ir)

def face(f, line, data, result, size=232):
 src,url,date,tf=rasters[data[-1]]
 p0=line.interpolate(.5,normalized=True)
 cx,cy=tf.transform(p0.x+origin[0],origin[1]-p0.y)
 span=14.; west,north=cx-span,cy+span
 w=from_bounds(west,cy-span,cx+span,north,src.transform)
 a=src.read([1,2,3],window=w,out_shape=(3,size,size),boundless=True)
 im=Image.fromarray(a.transpose(1,2,0)); dr=ImageDraw.Draw(im)
 def xy(x,z):
  e,n=tf.transform(x+origin[0],origin[1]-z)
  return ((e-west)*size/(span*2),(north-n)*size/(span*2))
 dr.line([xy(x,z) for x,z in line.coords],fill='#FFCF00',width=1)
 if result:
  for o in result['observations']:
   x,y=xy(o['x'],o['z']);dr.ellipse((x-3,y-3,x+3,y+3),outline='#FF4030')
 props=f['properties'];title=f['id'].replace('5c-','')
 dr.rectangle((0,0,size,31),fill='black')
 msg=f'{props["crest_m_navd88"]} -> {result["quantiles"][1]} ({result["observations"][0]["kind"]})' if result else 'No lidar fit'
 dr.text((3,2),title,fill='white');dr.text((3,16),msg,fill='white')
 return im

start='brickell-key'
end='all'
results={}; sheets=collections.defaultdict(list)
for f,line,group in zip(fs,lines,groups):
 area=f['properties']['area']; rank=order.index(area) if area in order else 3
 if rank<(order.index(start) if start in order else 0) or rank>(order.index(end) if end in order else 3):continue
 d=scene(line)
 result=fit(line,d,group,area=='brickell-key') if d and group else None
 state='candidate' if result else 'no_usable_ortho' if not d else 'no_cached_class_1_or_2_returns' if not group else 'no_coherent_imagery_aligned_cap_strip'
 results[f['id']]=dict(state=state,result=result)
 if d and (result or (f['properties'].get('crest_m_navd88') is not None and f['properties']['crest_m_navd88']<.6)):
  sheets[area].append(face(f,line,d,result))
for area,items in sheets.items():
 print(area,'rendered',len(items),flush=True)
 for i in range(0,len(items),20):
  sheet=Image.new('RGB',(5*232,4*232),'black')
  for k,im in enumerate(items[i:i+20]):sheet.paste(im,((k%5)*232,(k//5)*232))
  sheet.save(out/(f'{area}-{i//20+1:02}.jpg'),quality=92)
with (out/f'candidates-{start}-{end}.json').open('x') as dst:
 json.dump(results,dst)
print(collections.Counter(r['state'] for r in results.values()),flush=True)
