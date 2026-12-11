#!/usr/bin/env python3
"""Replay 6c orthophoto cap widths with the original screen and visual exclusions."""
import argparse
import sys
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT / "handoff-5c" / "method"))
import csv
import json
import statistics
import numpy as np
from shapely.geometry import shape
from pyproj import Transformer
import rasterio
from rasterio.windows import Window
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--crests', required=True, type=Path, help='Replayed or checked-in 6c crest GeoJSON')
parser.add_argument('--ortho', required=True, nargs=4, type=Path, metavar='TIFF',
                    help='NOAA 579000e2850000n, 579000e2853000n, 585000e2853000n, NAIP, in order')
parser.add_argument('--out', required=True, type=Path, help='New cap-width CSV in scratch')
args = parser.parse_args()
p = args.crests
select={
'brickell-key-010':'002 004 005 007 014 017 020 035 037','brickell-key-034':'040',
'south-beach-bay-037':'019 024','south-beach-bay-055':'003 004 005',
'venetian-014':'002 005 009 010','venetian-031':'002','venetian-039':'026 035 036 046 050 062 104 112 114',
'venetian-045':'006 018 022 030','venetian-051':'006','venetian-057':'013 022',
'venetian-059':'013 014 015 025 044','brickell-bay-drive-012':'007 008 009 010 011 020','brickell-bay-drive-018':'004 005',
'miami-river-north-084':'016 042 080','miami-river-north-088':'046 117 129 131 132','fisher-072':'066 156',
'hibiscus-071':'009 011 013 072 073','palm-070':'144','south-pointe-096':'020','star-069':'032'}
ids={f'6c-{a}-{i}-cap' for a,ls in select.items() for i in ls.split()}
paths=args.ortho
tile_names=("579000e2850000n.tif", "579000e2853000n.tif", "585000e2853000n.tif", "port-naip-20251117.tif")
ds=[rasterio.open(p) for p in paths]
tf=[Transformer.from_crs(26917,s.crs,always_xy=True) for s in ds]
off=np.round(np.arange(-2.4,2.405,.04),4)
off2=np.arange(-.46,.465,.08)
kernel=np.array([1,4,6,4,1])/16
detail=[]
for f in json.loads(p.read_text())['features']:
 if f['id'] not in ids: continue
 line=shape(f['geometry']); S=line.length; a=min(2,S*.25)
 v=np.array(line.interpolate(S/2+a).coords[0])-np.array(line.interpolate(S/2-a).coords[0]); v/=np.linalg.norm(v)
 n=np.array([-v[1],v[0]])
 for D,T,tile in zip(ds,tf,tile_names):
  found=[]
  for dy in (-2,0,2):
   c=np.array(line.interpolate(S/2+dy).coords[0])
   coords=c+off[:,None,None]*n+off2[None,:,None]*v
   e,no=T.transform(coords[:,:,0]+587042.3982486561,2851015.7623790684-coords[:,:,1]); q,w=(~D.transform)*(e,no)
   q=np.floor(q).astype(int); w=np.floor(w).astype(int)
   if not(0<=q.min()<=q.max()<D.width and 0<=w.min()<=w.max()<D.height):break
   a=D.read([1,2,3],window=Window(q.min(),w.min(),q.max()-q.min()+1,w.max()-w.min()+1))
   px=a[:,w-w.min(),q-q.min()].mean(axis=(0,2))
   fz=np.convolve(np.pad(px,(2,2),mode='edge'),kernel,mode='valid')
   grad=np.gradient(fz,.04)
   opts=[]
   for i in range(18,72):
    if grad[i]<35 or grad[i]<grad[i-1] or grad[i]<grad[i+1]:continue
    for j in range(i+15,min(i+39,104)):
     if grad[j]>-35 or grad[j]>grad[j-1] or grad[j]>grad[j+1]:continue
     if not(off[i]<.48 and off[j]>-.48):continue
     middle=np.median(fz[i+3:j-2])
     low=min(middle-np.median(fz[i-9:i-2]),middle-np.median(fz[j+3:j+10]))
     if low<16:continue
     width=off[j]-off[i]
     score=(abs(grad[i])+abs(grad[j]))*.3+low-10*abs((off[i]+off[j])*.5)-3*width
     opts.append((score,off[i],off[j],width))
   if opts:
    _,start,end,width=max(opts); found.append([dy,round(float(c[0]),2),round(float(c[1]),2),round(float(start),2),round(float(end),2),round(float(width),2)])
  if found:
   detail.append([f['id'],tile,round(float(n[0]),5),round(float(n[1]),5),found])
   break

for dataset in ds:
 dataset.close()
base={f['id']:f for f in json.loads((PROJECT/'handoff-5c/water/seawall-crests-additions-v3.geojson').read_text())['features']}
new={f['id']:f for f in json.loads(p.read_text())['features']}
def save(path,cols,rows):
 with path.open('x',newline='') as fp:
  z=csv.writer(fp,lineterminator='\n')
  z.writerow(cols.split(','))
  z.writerows(sorted(rows))
widths=[]
excluded={'6c-'+x+'-cap' for x in 'venetian-039-036 hibiscus-071-013 miami-river-north-088-046 venetian-014-009 venetian-039-046 venetian-059-025 miami-river-north-084-016 palm-070-144'.split()}
for k,tile,nx,nz,s in detail:
 if k in excluded or len(s)!=3:continue
 a=[x[-1] for x in s]
 mids=[(x[3]+x[4])*.5 for x in s]
 if max(a)-min(a)>.31 or max(mids)-min(mids)>.42:continue
 p=new[k]['properties']
 parent=p['related_5c_edge_id']
 if base[parent]['properties']['cap_width_m'] is not None:continue
 naip=tile=='port-naip-20251117.tif'
 asset='https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117' if naip else 'https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/'+tile
 widths.append([k,parent,p['area'],f'{statistics.median(a):.2f}','0.40' if naip else '0.35','|'.join(f'{x:.2f}' for x in a),nx,nz,json.dumps(s,separators=(',',':')),'2025-11-17' if naip else '2023-10-21','.30' if naip else '.25',tile,asset,'local_three_transects'])
save(args.out,'trace_6c_id,related_5c_edge_id,area,visible_cap_width_m,working_uncertainty_m,sample_widths_m,profile_normal_local_x,profile_normal_local_z,transect_samples_json,imagery_date,source_pixel_m,source_tile,source_url,scope',widths)
