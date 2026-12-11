#!/usr/bin/env python3
"""Replay the recovered 6c historical berth-cap station and status tables."""
import argparse
import sys
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT / "handoff-5c" / "method"))
import csv,json,statistics
import rasterio
import shapefile
from pyproj import Transformer
from shapely.geometry import LineString
from port_waterfront import ORIGIN_E, ORIGIN_N, query_points
import numpy as np
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--tile-index', required=True, type=Path)
parser.add_argument('--lidar', required=True, action='append', type=Path)
parser.add_argument('--ortho', required=True, type=Path, help='NOAA 2023 tile 582000e2853000n.tif')
parser.add_argument('--out', required=True, type=Path, help='Scratch directory')
args = parser.parse_args()
dest = args.out
dest.mkdir(parents=True, exist_ok=True)
index = list(shapefile.Reader(str(args.tile_index)).iterShapeRecords())

def sample_orthophoto(src, xy, u, n):
 length=np.linalg.norm(xy[-1]-xy[0])
 dist=np.arange(0,length,.25)
 across=np.arange(-3,15,.12)
 x,z=(xy[0][None,None,:]+dist[None,:,None]*u+across[:,None,None]*n).transpose(2,0,1)
 east,north=Transformer.from_crs(26917,src.crs,always_xy=True).transform(ORIGIN_E+x,ORIGIN_N-z)
 c,r=(~src.transform)*(east,north)
 c=c.astype(int);r=r.astype(int)
 c0=c.min();r0=r.min()
 pixels=src.read((1,2,3),window=((r0,r.max()+1),(c0,c.max()+1)))
 return pixels[:,r-r0,c-c0].mean(axis=0)

fx={f['id']:np.array(f['geometry']['coordinates']) for f in json.loads((PROJECT/'handoff-5c/islands/dodge-island-portmiami/features-additions-v3.geojson').read_text())['features'] if f['geometry']['type']=='LineString'}
headers=['observation_id','parent_5c_id','berth','station_m','local_x_m','local_z_m','edge_offset_from_chord_m','strip_inner_offset_m','strip_outer_offset_m','along_strip_length_m','class_2_returns','p10_m_navd88','p50_m_navd88','p90_m_navd88','working_vertical_uncertainty_m','status','lidar_tile_candidates','survey_year','imagery_source_url']
base='https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/582000e2853000n.tif'
with rasterio.open(args.ortho) as src, (dest/'berth-cap-observations-v4.csv').open('x',newline='') as fd:
 w=csv.writer(fd); w.writerow(headers)
 for b,last in ((4,345),(5,300),(6,225)):
  ident=f'5c-port-cruise-berth-{b}'; s,*_,t=fx[ident]; u=t-s; u/=np.linalg.norm(u); n=np.array([-u[1],u[0]])
  cloud,tiles=query_points(LineString(fx[ident]).buffer(26),index,args.lidar)
  pts=cloud[cloud[:,3]==2]; a=(pts[:,:2]-s)@u; o=(pts[:,:2]-s)@n; hh=pts[:,2]
  v=sample_orthophoto(src,fx[ident],u,n); retained=[]
  for d in range(15,last+1,15):
   e=np.median(v[:,d*4-4:d*4+4],axis=1); idx=np.nonzero(e[55:]>100)[0]
   if len(idx)==0: continue
   edge=-3+(idx[0]+55)*.12; inner=edge+.18; outer=edge+1.08; at=s+d*u+(inner+outer)/2*n
   selected=hh[(abs(a-d)<=1.5)&(o>=inner)&(o<=outer)]; q=np.percentile(selected,[10,50,90]) if len(selected) else None
   obstruction=b==4 and d==300
   good=not obstruction and len(selected)>=6 and q[2]-q[0]<=.35
   status='historical-cap-area' if good else ('visibly-obscured' if obstruction else ('sparse-class-2' if len(selected)<6 else 'heterogeneous-returns'))
   if good and float(f'{q[1]:.3f}')<1.2:
    status='below-quay-surface'; good=False
   if good: retained.append(q[1]); qs=[f'{x:.3f}' for x in q]
   else: qs=['','','']
   w.writerow([f'6c-berth-{b}-cap-{d:03}',ident,b,d,f'{at[0]:.3f}',f'{at[1]:.3f}',f'{edge:.2f}',f'{inner:.2f}',f'{outer:.2f}',3,len(selected),*qs,.35 if good else '',status,' '.join(tiles),2021,base])
  print(b,len(retained),[round(float(y),3) for y in (min(retained),np.median(retained),max(retained))])

with (dest/'berth-cap-observations-v4.csv').open(newline='') as source:
 rows=list(csv.DictReader(source))
old=[1.84,1.81,1.82,2.21,2.53,2.87]
with (dest/'berth-cap-status-v4.csv').open('x',newline='') as f:
 w=csv.writer(f); w.writerow(['parent_5c_id','berth','historical_5c_proxy_m_navd88','historical_5c_proxy_kind','historical_edge_stations','historical_station_median_min_m_navd88','historical_station_median_p50_m_navd88','historical_station_median_max_m_navd88','historical_edge_working_uncertainty_m','dec_2026_physical_cap_m_navd88','status','project_source_url'])
 for berth,proxy in zip((4,5,6,8,9,10),old):
  s=[float(x['p50_m_navd88']) for x in rows if x['berth']==str(berth) and x['status']=='historical-cap-area']; print(berth,len(s), (min(s),statistics.median(s),max(s)) if s else None)
  if s:
   w.writerow([f'5c-port-cruise-berth-{berth}',berth,proxy,'2021 inland apron median',len(s),f'{min(s):.3f}',f'{statistics.median(s):.3f}',f'{max(s):.3f}',.35,'','2021 cap-area stations; modern as-built unverified','https://www.miamidade.gov/apps/BOCC/GovAction/legislativeitem/262112'])
  else:
   project='https://www.exp.com/experience/portmiami-msc-terminal-terminal-aa/' if berth<10 else 'https://documents.miamidade.gov/opba/2026/2026-10-20-bcc-agenda-notes.pdf#page=29'
   status='2021 cloud predates replacement bulkhead; installed cap unverified' if berth<10 else '2021 cloud predates planned berth; design and early works observed'
   w.writerow([f'5c-port-cruise-berth-{berth}',berth,proxy,'2021 pre-project historical ground',0,'','','','','',status,project])
