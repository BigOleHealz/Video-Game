import requests,json,sys,concurrent.futures as cf, pyarrow as pa, pyarrow.parquet as pq
from rr import open_pq
base="https://huggingface.co/datasets/benjamin-paine/freesound-laion-640k"
files=[f['path'] for f in requests.get(base.replace('/datasets/','/api/datasets/')+"/tree/main/data",timeout=60).json()]
# paginate
import re
r=requests.get(base.replace('/datasets/','/api/datasets/')+"/tree/main/data",timeout=60)
while 'next' in r.links:
    r=requests.get(r.links['next']['url'],timeout=60); files+=[f['path'] for f in r.json()]
print(len(files),flush=True)
def one(path):
    for attempt in range(4):
        try:
            p=open_pq(base+"/resolve/main/"+path)
            out=[]; 
            for g in range(p.metadata.num_row_groups):
                t=p.read_row_group(g,columns=["title","tags","license","freesound_id","username"]).to_pylist()
                for i,row in enumerate(t): row.update(file=path,rg=g,ri=i); out.append(row)
            return out
        except Exception as e: err=e
    print("FAIL",path,err,flush=True); return []
rows=[]
with cf.ThreadPoolExecutor(24) as ex:
    for n,res in enumerate(ex.map(one,files)):
        rows+=res
        if n%100==0: print(n,len(rows),flush=True)
with open("meta.jsonl","w") as f:
    for r in rows: f.write(json.dumps(r)+"\n")
print("done",len(rows))
