import requests, io, pyarrow.parquet as pq
S=requests.Session()
class RangeFile(io.RawIOBase):
    def __init__(s,url):
        r=S.get(url,headers={'Range':'bytes=0-0'},allow_redirects=True,timeout=60)
        s.url=r.url; s.size=int(r.headers['Content-Range'].split('/')[1]); s.pos=0; s.cache={}
    def seekable(s): return True
    def readable(s): return True
    def tell(s): return s.pos
    def seek(s,o,w=0):
        s.pos={0:o,1:s.pos+o,2:s.size+o}[w]; return s.pos
    def readinto(s,b):
        n=min(len(b),s.size-s.pos)
        if n<=0: return 0
        r=S.get(s.url,headers={'Range':f'bytes={s.pos}-{s.pos+n-1}'},timeout=120)
        d=r.content; b[:len(d)]=d; s.pos+=len(d); return len(d)
def open_pq(url): return pq.ParquetFile(io.BufferedReader(RangeFile(url),buffer_size=1<<20))
