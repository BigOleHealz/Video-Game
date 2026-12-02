import soundfile as sf, numpy as np
from scipy.signal import butter, sosfilt, resample_poly
R='raw/'
SR=48000
def load(i):
    a,sr=sf.read(R+f'{i}.flac'); a=a.mean(1) if a.ndim>1 else a
    assert sr==SR; return a
def onset(a,center,win=0.25):
    # first sample within +-win of center where the envelope reaches 30% of the local peak, minus 8 ms
    s=max(0,int((center-win)*SR)); e=int((center+win)*SR)
    seg=np.abs(a[s:e]); pk=seg.max()
    k=np.argmax(seg>0.3*pk)
    return max(0,s+k-int(0.008*SR))
def cut(i,center,dur,fade=0.12,pitch=1.0,gain=1.0,hp=60,lp=None):
    a=load(i); o=onset(a,center); x=a[o:o+int(dur*SR/pitch)+SR//10].copy()
    if pitch!=1.0:
        up,down=int(round(100/pitch)),100
        x=resample_poly(x,up,down)
    x=x[:int(dur*SR)]
    sos=butter(2,hp,'hp',fs=SR,output='sos'); x=sosfilt(sos,x)
    if lp: x=sosfilt(butter(2,lp,'lp',fs=SR,output='sos'),x)
    n=int(fade*SR); x[-n:]*=np.linspace(1,0,n)**2
    x[:int(0.002*SR)]*=np.linspace(0,1,int(0.002*SR))
    return x/np.abs(x).max()*gain
def mix(parts,dur):
    out=np.zeros(int(dur*SR))
    for x,at in parts:
        s=int(at*SR); n=min(len(x),len(out)-s); out[s:s+n]+=x[:n]
    # soft clip and normalise to -1 dBFS peak
    out=np.tanh(out*1.2)
    return out/np.abs(out).max()*0.89
thud=cut(144015,0.46,0.55,pitch=0.8,gain=1.0,lp=3000)
v=[
  mix([(thud,0),(cut(124971,1.96,1.1,gain=0.9),0.015),(cut(414296,1.36,0.9,gain=0.6),0.06)],1.3),
  mix([(thud,0),(cut(474003,15.64,1.0,gain=0.9),0.01),(cut(414296,0.04,0.7,gain=0.55),0.05)],1.3),
  mix([(thud,0),(cut(573051,0.52,0.9,gain=0.9),0.01),(cut(474002,12.16,0.9,gain=0.7),0.12),(cut(414296,1.36,0.8,gain=0.5),0.04)],1.3),
]
for k,x in enumerate(v,1): sf.write(f'out/impacts/body-crush-{k}.wav',x.astype(np.float32),SR)
print('ok')
