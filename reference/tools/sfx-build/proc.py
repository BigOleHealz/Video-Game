import numpy as np, soundfile as sf, glob, subprocess, os, scipy.signal as ss
SR=48000
def load(i):
    f=glob.glob(f'raw/{i}.*')[0]; x,sr=sf.read(f,always_2d=True); x=x.mean(1)
    if sr!=SR: x=ss.resample_poly(x,SR,sr)
    return x.astype(np.float64)
def hp(x,hz=28):
    b,a=ss.butter(2,hz/(SR/2),'high'); return ss.lfilter(b,a,x)
def lp(x,hz,order=2):
    b,a=ss.butter(order,hz/(SR/2)); return ss.lfilter(b,a,x)
def envdb(x,win=.005):
    n=int(SR*win); m=len(x)//n; e=np.abs(x[:m*n]).reshape(m,n).max(1); return 20*np.log10(e+1e-9)
def onset(x,rel=-20,start=0.):
    s=int(start*SR); db=envdb(x[s:]); pk=db.max()
    i=int(np.argmax(db>pk+rel)); return start+max(0,i*.005-.004)
def seg(x,start,dur=None):
    a=int(start*SR); b=len(x) if dur is None else a+int(dur*SR); return x[a:b].copy()
def tail_trim(x,floor=-50,maxlen=3.,fade=.06):
    x=x[:int(maxlen*SR)]; db=envdb(x,.01); pk=db.max()
    loud=np.where(db>pk+floor)[0]; end=min(len(x),int((loud[-1]+1)*.01*SR)) if len(loud) else len(x)
    x=x[:end]; f=min(int(fade*SR),len(x)//2)
    x[-f:]*=np.linspace(1,0,f)**2; x[:48]*=np.linspace(0,1,48)
    return x
def oneshot(i,skip=0.,dur=4,floor=-50,maxlen=3.,fade=.06,rel=-20,x=None):
    x=hp(load(i)) if x is None else x; s=onset(x,rel,skip)
    return tail_trim(seg(x,s,dur),floor,maxlen,fade)
def events(i,rel=-24,gap=.18,pre=.01,maxlen=.5,floor=-40):
    x=hp(load(i),60); db=envdb(x); pk=db.max(); out=[]; quiet=True; last=-9
    for k,v in enumerate(db):
        t=k*.005
        if quiet and v>pk+rel and t-last>gap:
            out.append(tail_trim(seg(x,max(0,t-pre),maxlen),floor,maxlen,.03)); quiet=False; last=t
        elif not quiet and v<pk+rel-12: quiet=True
    return out
def loop(i,start,dur,xf=.25,hpz=25):
    x=hp(load(i),hpz); a=int(start*SR); n=int(dur*SR); f=int(xf*SR)
    body=x[a:a+n].copy(); tail=x[a+n:a+n+f]
    w=np.sin(np.linspace(0,np.pi/2,f))**2
    body[:f]=body[:f]*w+tail*(1-w)
    return body
def norm(x,peak=-1.):
    return x/ (np.abs(x).max()+1e-9)*10**(peak/20)
def rmsnorm(x,db=-18.):
    r=np.sqrt((x**2).mean()); y=x*10**(db/20)/(r+1e-9); m=np.abs(y).max()
    return y/m*0.95 if m>0.95 else y
def far(x,seed=3):
    # Distant version: air-absorbed highs, softened transient, long diffuse outdoor tail.
    rng=np.random.default_rng(seed); d=lp(x,2300,2); d=lp(d,5000,2)
    n=int(2.6*SR); t=np.arange(n)/SR
    ir=rng.standard_normal(n)*np.exp(-t*2.4)*np.minimum(1,t*25); ir=lp(ir,1500,2)
    for tt,g in [(.11,.5),(.27,.35),(.52,.25),(.9,.15)]:
        k=int(tt*SR); ir[k:k+400]+=g*rng.standard_normal(400)*np.exp(-np.arange(400)/120)
    w=ss.fftconvolve(d,ir)[:len(d)+n]; dry=np.concatenate([d,np.zeros(len(w)-len(d))])
    y=.35*dry+w/np.abs(w).max()*np.abs(d).max()*.9
    return tail_trim(norm(y,-3),-46,3.5,.4)
def write(x,path,kbps=64):
    path=f'out/{path}.ogg'; os.makedirs(os.path.dirname(path),exist_ok=True)
    sf.write('/tmp/claude-0/t.wav' if os.path.isdir('/tmp/claude-0') else 'tmp.wav',x.astype(np.float32),SR)
    src='/tmp/claude-0/t.wav' if os.path.isdir('/tmp/claude-0') else 'tmp.wav'
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',src,'-ac','1','-c:a','libopus','-b:a',f'{kbps}k','-application','audio',path],check=True)
    return path
