import json,sys,os,pickle,collections,concurrent.futures as cf,time
from rr import open_pq
base="https://huggingface.co/datasets/benjamin-paine/freesound-laion-640k/resolve/main/"
idx={}
for l in open('meta.jsonl'):
    r=json.loads(l); idx[r['freesound_id']]=r
ids=[int(x) for x in sys.argv[1:]]
os.makedirs('raw',exist_ok=True)
groups=collections.defaultdict(list)
for i in ids:
    if any(f.startswith(f"{i}.") for f in os.listdir('raw')): continue
    r=idx[i]; groups[(r['file'],r['rg'])].append((i,r['ri']))
def one(k):
    (path,rg),items=k
    for a in range(3):
        try:
            p=open_pq(base+path); col=p.read_row_group(rg,columns=['audio']).column('audio').to_pylist()
            for i,ri in items:
                d=col[ri]; ext=os.path.splitext(d['path'] or '')[1] or '.bin'
                open(f"raw/{i}{ext}",'wb').write(d['bytes'])
            return len(items)
        except Exception as e: err=e
    print('fail',path,rg,err,flush=True)
t=time.time()
with cf.ThreadPoolExecutor(16) as ex: print(sum(x or 0 for x in ex.map(one,groups.items())),'in',time.time()-t)
