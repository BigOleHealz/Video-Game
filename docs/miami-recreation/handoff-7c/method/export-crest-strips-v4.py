#!/usr/bin/env python3
"""Export the recovered 6c crest audit, trace and coverage tables against the recorded visual review."""
import argparse
import sys
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT / "handoff-5c" / "method"))
import collections, csv, json, math
from shapely.geometry import shape
project=PROJECT
path=project/'handoff-5c/water/seawall-crests-additions-v3.geojson'
d=json.load(path.open()); frame=d['metadata']['coordinate_frame']
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--candidates', required=True, type=Path)
parser.add_argument('--out', required=True, type=Path, help='Scratch directory, never the inherited handoff')
args = parser.parse_args()
if args.out.resolve() == (project/'handoff-6c').resolve():
 parser.error('Supply a scratch output directory')
screen=json.loads(args.candidates.read_text())
out=args.out
(out/'water').mkdir(parents=True, exist_ok=True)
lidar='https://www.fisheries.noaa.gov/inport/item/76028'
imagery=(
 ('https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/579000e2850000n.tif','2023-10-21'),
 ('https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/579000e2853000n.tif','2023-10-21'),
 ('https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/585000e2853000n.tif','2023-10-21'),
 ('https://naipeuwest.blob.core.windows.net/naip/v002/fl/2025/fl_030cm_2025/25080/m_2508015_se_17_030_20251117.tif','2025-11-17'),
 ('https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/576000e2853000n.tif','2023-10-21'),
)
with Path(__file__).with_name('crest-review-controls-v4.csv').open(newline='') as source:
 review = list(csv.DictReader(source))
accepted = {row['edge_id'] for row in review if row['decision'] == 'measured'}
nonwall = {row['edge_id']: (row['nonwall_type'], row['notes']) for row in review if row['decision'] == 'nonwall'}
observed = {row['edge_id']: row['notes'] for row in review if row['decision'] == 'unresolved'}
loc={}
for k,a in screen.items():
 if a['result'] is not None:loc[k]=a['result']
assert accepted <= loc.keys(), sorted(accepted - loc.keys())
assert not accepted & nonwall.keys()
assert nonwall.keys() <= screen.keys()
features=[]; audit=[]
basis_url={True:lidar,False:'https://www.fisheries.noaa.gov/inport/item/71599'}
hard={'vertical_seawall','bulkhead','quay'}
stats=collections.defaultdict(collections.Counter)
for f in d['features']:
 p=f['properties']; pid=f['id']; ptype=p['type']; a=p['area']
 g=shape(f['geometry']); length=g.length
 h=p['crest_m_navd88']; u=p['uncertainty_m']
 low=h is not None and h<.6; proxy=p['crest_method']=='estimated'
 hrd=ptype in hard
 if hrd:
  stats[a].update({'hard_reaches':1,'hard_m':length})
  if h is not None:
   stats[a].update({'baseline_any_reaches':1, 'baseline_any_m':length})
   if u is not None and u<=.20:
    stats[a].update({'baseline_threshold_reaches':1,'baseline_threshold_m':length})
 if pid not in screen:continue
 gather=screen[pid]
 result=gather['result']; crest=None; q0=q1=None; new_id=None; span=None; len_cap=None; matched_image=None; matched_date=None
 notes=observed.get(pid,'')
 category='below_0.60_m' if low else ''
 if proxy:category=category+'|prior_proxy' if category else 'prior_proxy'
 if hrd and h is None:category='open_hard_wall'
 if not category:category='brickell_geometry_crosscheck'
 outcome=gather['state']
 if result is not None:
  matched_image,matched_date=imagery[result['imagery']]
 if pid in accepted:
  q0,crest,q1=result['quantiles']; s=result['observations']
  span=s[-1]['s']-s[0]['s']
  representative=min(s,key=lambda o:abs(o['height']-crest))
  new_id=pid.replace('5c-','6c-',1)+'-cap'
  coords=[[row['x'],row['z']] for row in s]
  len_cap=math.fsum(math.dist(a,b) for a,b in zip(coords,coords[1:]))
  assert len_cap>0 and result['support_n']>=18 and q1-q0<=.181 and span<=length+.01
  tiles=sorted({tile for row in s for tile in row['tiles']})
  attrs={
   'edge_id':new_id, 'area':a,'type':ptype if hrd else 'vertical_seawall',
   'type_basis':'estimated','crest_m_navd88':crest,'crest_p05_m':q0,'crest_p95_m':q1,
   'crest_points':result['support_n'],'crest_method':'lidar_wall_top_strip',
   'crest_sample_x_m':representative['x'],'crest_sample_z_m':representative['z'],
   'lidar_tiles':tiles,'survey_year':2021,'cap_width_m':None,'railing':None,'face_material':None,
   'replaces':pid if hrd else None,'related_5c_edge_id':pid,
   'reference_edge_id':p['reference_edge_id'],
   'source_url':lidar,'geometry_source_url':matched_image,'imagery_source_url':matched_image,
   'imagery_date':matched_date,'uncertainty_m':.20,'basis':'measured','confidence':'med',
   'checked_date':'2026-12-11','length_m':round(len_cap,3),
   'parent_interval_start_m':s[0]['s'],'parent_interval_end_m':s[-1]['s'],
   'replacement_scope':'sampled_parent_interval' if hrd else 'inboard_companion_to_riprap',
   'crest_samples_v4':s,
   'notes':notes or ('2021 crest on a visible narrow cap inside the charted rock toe. Keep the toe as a separate shore treatment.' if not hrd else
       '2021 crest on an imagery-aligned wall-top strip. The line spans the accepted sample centres; the balance of the parent reach is outside this observation.'),
  }
  features.append({'type':'Feature','id':new_id,'geometry':{'type':'LineString','coordinates':coords},'properties':attrs})
  outcome='measured_companion_inboard_cap' if not hrd else 'measured_partial_parent_interval'
  stats[a].update({'new_measured_traces':1,'new_cap_trace_m':len_cap})
  if hrd:
   stats[a].update({'parent_reaches_sampled':1,'sampled_parent_m':span})
   if h is None:stats[a].update({'previously_open_parent_reaches_sampled':1,'new_any_parent_interval_m':span})
   if h is None or u is None or u>.2:stats[a].update({'new_threshold_parent_interval_m':span})
  else:stats[a].update({'inboard_companion_traces':1,'inboard_companion_m':len_cap})
 elif pid in nonwall:
  typ,notes=nonwall[pid]
  matched_image,matched_date=imagery[0 if a=='brickell-bay-drive' else 3]
  outcome='charted_crest_withdrawn_nonwall'
  new_id=pid.replace('5c-','6c-',1)+'-nonwall'
  attrs={**p,'edge_id':new_id,'type':typ,'type_basis':'estimated',
        'crest_m_navd88':None,'crest_p05_m':None,'crest_p95_m':None,'crest_points':None,
        'crest_method':None,'crest_sample_x_m':None,'crest_sample_z_m':None,'lidar_tiles':[],'survey_year':None,
        'replaces':pid,'related_5c_edge_id':pid,'replacement_scope':'parent_alignment_only',
        'imagery_source_url':matched_image or basis_url[False],
        'source_url':matched_image or basis_url[False],
        'uncertainty_m':None,'basis':'estimated','confidence':'med',
        'checked_date':'2026-12-11','length_m':round(length,3), 'notes':notes}
  attrs['imagery_date']=matched_date
  for old_field in list(attrs):
   if old_field.endswith('_5c'):
    del attrs[old_field]
  features.append({'type':'Feature','id':new_id,'geometry':f['geometry'],'properties':attrs})
  if hrd:
   stats[a].update({'removed_nonwall_reaches':1,'removed_nonwall_m':length})
   if h is not None:
    stats[a].update({'removed_nonwall_any_m':length})
    if u is not None and u<=.2: stats[a].update({'removed_nonwall_threshold_m':length})
 elif result is not None:
  outcome='candidate_cap_unconfirmed_in_imagery'
  if not notes:
   notes='The point-cloud surface passed the numerical screen. Its position on the actual wall cap remains unconfirmed, so no height ships.'
 elif not notes:
  if outcome=='no_coherent_imagery_aligned_cap_strip':
   notes='Class 1/2 returns were available, but no coherent set of narrow strips matched a visible image-edge candidate.'
  elif outcome=='no_usable_ortho':
   notes='The sampled image profile intersects an image boundary, gap or no-data area.'
  elif outcome=='no_cached_class_1_or_2_returns':
   notes='No eligible classified return was recovered from the available local tile window.'
 if low and pid not in accepted and pid not in nonwall:
  notes+=' The earlier low value remains flagged for field or image-confirmed remeasurement.'
 row={
  'baseline_edge_id':pid,'area':a,'baseline_type':ptype,'scope_flags':category,'baseline_length_m':round(length,3),
  'baseline_crest_m_navd88':h,'baseline_method':p['crest_method'],'baseline_uncertainty_m':u,
  'outcome':outcome,'new_feature_id':new_id,'crest_m_navd88':crest,
  'working_vertical_uncertainty_m':.20 if crest is not None else None,
  'supported_parent_span_m':round(span,3) if span is not None else None,
  'published_cap_trace_length_m':round(len_cap,3) if len_cap is not None else None,
  'source_url':lidar if crest is not None else p['source_url'],
  'imagery_source_url':matched_image or p.get('imagery_source_url'),'imagery_date':matched_date or p.get('imagery_date'),
  'checked_date':'2026-12-11','notes':notes,
 }
 audit.append(row)
 assert set(row)==set(audit[0])
for a,row in stats.items():
 den=row['hard_m']-row['removed_nonwall_m']
 if not den:continue
 any_m=row['baseline_any_m']+row['new_any_parent_interval_m']-row['removed_nonwall_any_m']
 qual=row['baseline_threshold_m']+row['new_threshold_parent_interval_m']-row['removed_nonwall_threshold_m']
 row.update({'reviewed_hard_denominator_m':den,'combined_any_crest_m':any_m,'combined_threshold_m':qual})
 row['combined_any_percent']=100*any_m/den
 row['combined_threshold_percent']=100*qual/den
total=collections.Counter()
for a,row in stats.items():total.update({k:v for k,v in row.items() if not k.endswith('_percent')})
total['combined_any_percent']=100*total['combined_any_crest_m']/total['reviewed_hard_denominator_m']
total['combined_threshold_percent']=100*total['combined_threshold_m']/total['reviewed_hard_denominator_m']
print('features',len(features),'audit',len(audit))
print('outcomes',dict(collections.Counter(r['outcome'] for r in audit)))
print('lows',dict(collections.Counter(r['outcome'] for r in audit if 'below_0.60_m' in r['scope_flags'])))
print('proxies',dict(collections.Counter(r['outcome'] for r in audit if 'prior_proxy' in r['scope_flags'])))
for a in ('brickell-key','south-beach-bay','venetian'):print(a,dict(stats[a]))
print('network',dict(total))
meta={'coordinate_frame':frame,'not_rfc7946':True,'vertical_datum':'NAVD88 metres',
      'checked_date':'2026-12-11','survey_year':2021,'source_url':lidar,
      'baseline':'handoff-5c/water/seawall-crests-additions-v3.geojson',
      'measurement':'Image-reviewed, multi-station 0.50 m cap strips. Deduplicated P50 of 2021 NOAA class 1/2 returns.',
      'replacement_rule':'Where replaces is present, apply to the sampled parent interval only, except explicit parent_alignment_only non-wall revisions. Inboard companion traces preserve charted toe features.'}
with (out/'water/seawall-crests-additions-v4.geojson').open('x') as f:
 f.write('{"type":"FeatureCollection","metadata":'+json.dumps(meta)+',"features":[\n')
 for i,item in enumerate(features):f.write((',' if i else '')+json.dumps(item,allow_nan=False)+'\n')
 f.write(']}\n')
order={'brickell-key':0,'south-beach-bay':1,'venetian':2}
with (out/'water/seawall-crest-audit-v4.csv').open('x',newline='') as f:
 w=csv.DictWriter(f,fieldnames=list(audit[0]));w.writeheader()
 w.writerows(sorted(audit,key=lambda r:(order.get(r['area'],3),r['area'],r['baseline_edge_id'])))
stats['total']=total
cols=sorted({k for row in stats.values() for k in row})
with (out/'water/seawall-crest-coverage-v4.csv').open('x',newline='') as f:
 w=csv.writer(f);w.writerow(['area',*cols])
 for area in sorted(stats,key=lambda a:(order.get(a,3),a)):
  w.writerow([area,*[round(stats[area][k],3) for k in cols]])
