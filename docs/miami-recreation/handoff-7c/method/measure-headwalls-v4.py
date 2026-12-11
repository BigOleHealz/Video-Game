#!/usr/bin/env python3
"""Replay the recovered 6c PortMiami headwall and ramp patches from NOAA COPC tiles."""
import argparse
import sys
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT / "handoff-5c" / "method"))
import csv
import shapefile
from shapely.geometry import box
from port_waterfront import query_points
import numpy as np

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--tile-index', required=True, type=Path)
parser.add_argument('--lidar', required=True, action='append', type=Path)
parser.add_argument('--out', required=True, type=Path, help='Scratch directory')
args = parser.parse_args()
out = args.out
out.mkdir(parents=True, exist_ok=True)
index = list(shapefile.Reader(str(args.tile_index)).iterShapeRecords())
query_centres = {'watson': (-4420, -1198), 'dodge': (-4115, -52)}
lidar='https://www.fisheries.noaa.gov/inport/item/76028'
orthophoto='https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117'
architect='https://arquitectonica.com/architecture/project/portmiami-tunnel/'
configs={
 'watson':{
   'origin':(-4416.5,-1195), 'u':(.90,-.435),'s':(-.435,-.90),
   'southwest':{'face_s_m':3.0,'cap':(-16,-9,.5,3.5),'grade':(-37,-32,-.5,6.5),'ramp':(-16,-10,4.5,8.),'fit':(-16,-10,4,25)},
   'northeast':{'face_s_m':5.0,'cap':(0,8,3.4,4.4),'grade':(19.5,25,1.5,8.5),'ramp':(2,8,6.5,10),'fit':(2,8,6,25)},
   'support':(-13,-7,-24,-17)},
 'dodge':{
   'origin':(-4115.5,-52.5), 'u':(.486,-.874),'s':(.874,.486),
   'southwest':{'face_s_m':-.2,'cap':(-14,-7,-2.1,-1.2),'grade':(-41,-36,-3.7,3.3),'ramp':(-13,-7,1,4.5),'fit':(-13,-7,1,22)},
   'northeast':{'face_s_m':.3,'cap':(2,10,-1.9,.25),'grade':(31,37,-3.2,3.8),'ramp':(2,8,1,4.5),'fit':(2,8,1,22)},
   'support':(-12,-6,-49,-44)}
}
sample_rows=[]
height_rows=[]
for island,config in configs.items():
 x,z=query_centres[island]
 cloud,tiles=query_points(box(x-90,z-90,x+90,z+90),index,args.lidar)
 source_tiles='|'.join(sorted(tiles))
 origin=np.array(config['origin'])
 axis_u=np.array(config['u'])
 axis_s=np.array(config['s'])
 coordinates=cloud[:,:2]-origin
 coordinates_u=coordinates@axis_u
 coordinates_s=coordinates@axis_s
 related_id='5c-port-portal-'+island
 patches=[]
 for side in ('southwest','northeast'):
  sector=config[side]
  for surface,cls in (('cap',6),('grade',2),('ramp',2),('fit',2)):
   patches.append((side,surface,cls,sector[surface]))
 patches.append(('separate','support',6,config['support']))
 results={}
 for side,surface,cls,region in patches:
  u0,u1,s0,s1=region
  mask=(cloud[:,3]==cls)&(coordinates_u>=u0)&(coordinates_u<u1)&(coordinates_s>=s0)&(coordinates_s<s1)
  pointlist=np.unique(cloud[mask,:3],axis=0)
  assert len(pointlist)>300
  p05,median,p95=np.percentile(pointlist[:,2],[5,50,95])
  u_center=(u0+u1)/2
  s_center=(s0+s1)/2
  center=origin+(axis_u*u_center+axis_s*s_center)/(axis_s@axis_s)
  patch_id=f'6c-{island}-{side}-{surface}'
  scope={'cap':'headwall top plateau','grade':'flanking through carriageway at same nominal portal station','ramp':'exposed depressed approach paving just outside front face','fit':'exterior ramp plane regression support','support':'lower detached-from-cap roof patch'}[surface]
  sample_rows.append([patch_id,related_id,island,side,scope,cls,u0,u1,s0,s1,round(center[0],3),round(center[1],3),
    len(pointlist),*(round(x,3) for x in (p05,median,p95)),source_tiles,'2021-04-10',lidar,orthophoto])
  results[(side,surface)]=(patch_id,median,pointlist,region)
 for side in ('southwest','northeast'):
  cap_id,cap,_,_=results[(side,'cap')]
  grade_id,grade,_,_=results[(side,'grade')]
  mouth_id,mouth,_,_=results[(side,'ramp')]
  fit_id,_,ramp_points,region=results[(side,'fit')]
  support_id,support,_,_=results[('separate','support')]
  uc=(region[0]+region[1])/2
  relative=ramp_points[:,:2]-origin
  us=relative@axis_u
  ss=relative@axis_s
  regressors=np.column_stack((np.ones(len(ss)),us-uc,ss))
  fitted=np.linalg.lstsq(regressors,ramp_points[:,2],rcond=None)[0]
  resid=np.quantile(np.abs(ramp_points[:,2]-regressors@fitted),.95)
  station=config[side]['face_s_m']
  est=fitted[0]+station*fitted[2]
  assert resid<.07 and abs(grade-cap)<25 and abs(est-mouth)<.4
  height_rows.append([f'6c-port-portal-{island}-{side}',related_id,island,side,cap_id,grade_id,mouth_id,fit_id,support_id,station,
    *(round(x,3) for x in (cap,grade,cap-grade,mouth,est,cap-est,support,resid)),
    round(fitted[2]*100,2),.35,.35,'',4.572,'vertical geometry measured 2021 or inferred where stated',
    '161932691|161932692',architect,'https://www.miamidade.gov/portmiami/port-tunnel.page'])

headers_a=['sample_id','related_5c_feature_id','island','sector','surface','las_class','across_min_m','across_max_m','outward_min_m','outward_max_m','center_local_x_m','center_local_z_m','distinct_xyz_count','p05_m_navd88','p50_m_navd88','p95_m_navd88','portal_query_tile_filenames','minimum_collection_tile_date','lidar_source_url','position_imagery_url']
headers_b=['control_id','related_5c_feature_id','island','cap_sector','cap_sample_id','at_grade_reference_sample_id','exposed_ramp_sample_id','ramp_plane_fit_sample_id','lower_support_roof_sample_id','estimated_face_station_outward_m','headwall_top_p50_m_navd88','flanking_at_grade_p50_m_navd88','headwall_top_above_flanking_grade_m','exposed_ramp_p50_m_navd88','ramp_plane_inferred_at_face_m_navd88','headwall_top_above_inferred_ramp_at_face_m','lower_support_roof_p50_m_navd88','ramp_plane_residual_p95_abs_m','ramp_longitudinal_grade_percent','working_grade_relative_uncertainty_m','working_threshold_elevation_uncertainty_m','opening_header_underside_m_navd88','operating_vehicle_height_limit_m','measurement_scope','inherited_osm_reference_way_ids','architect_source_url','vehicle_limit_source_url']
for file,header,rows in [('tunnel-portal-surface-controls-v4.csv',headers_a,sample_rows),('tunnel-portal-headwalls-v4.csv',headers_b,height_rows)]:
 with (out/file).open('x',newline='') as fp:
  w=csv.writer(fp,lineterminator='\n')
  w.writerow(header)
  w.writerows(rows)
  assert all(len(row)==len(header) for row in rows)
for row in height_rows:
 print(row[0],row[9:21])
