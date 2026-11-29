from proc import *
import scipy.signal as ss
M='melee/'; I='impacts/'; V='vehicles/'
def pitch(x,f): return ss.resample(x,int(len(x)/f))
def mix(a,b,gb=1.,off=0.):
    o=int(off*SR); n=max(len(a),len(b)+o); y=np.zeros(n); y[:len(a)]+=a; y[o:o+len(b)]+=gb*b; return y
swings=[oneshot(i,maxlen=.35,floor=-40,fade=.08) for i in [485274,485275,485270,485259]]
for n,x in enumerate(swings):
    write(norm(x,-3),M+f'bat-swing-{n+1}',48); write(norm(pitch(x,1.3),-3),M+f'sword-swing-{n+1}',48)
punch=[oneshot(i,maxlen=.35,floor=-40,fade=.06) for i in [483985,483978,483984,483980]]
bat=[oneshot(i,maxlen=.3,floor=-40,fade=.08) for i in [162883,162886,162885,162867]]
for n,(p,b) in enumerate(zip(punch,bat)): write(norm(mix(p,b,.35)),M+f'bat-hit-{n+1}',48)
for n,i in enumerate([522315,522313,522501,522503]): write(norm(oneshot(i,maxlen=.4,floor=-44,fade=.08)),M+f'sword-hit-{n+1}',48)
# molotov: bottle smash plus a whoosh of fire
fire=hp(load(563138)); burst=fire[int(2*SR):int(3.2*SR)].copy(); burst*=np.minimum(1,np.arange(len(burst))/(.08*SR))*np.exp(-np.arange(len(burst))/(.45*SR))
for n,i in enumerate([163051,163137,163056]):
    s=oneshot(i,maxlen=1.0,floor=-44,fade=.2); write(norm(mix(s,norm(burst,-6),.9,.05)),I+f'molotov-{n+1}',56)
for n,i in enumerate([264483,151278]): write(norm(oneshot(i,skip=0,maxlen=.8,floor=-40,fade=.2),-2),I+f'water-pop-{n+1}',48)
for n,i in enumerate([442773,436792]): write(norm(oneshot(i,maxlen=1.8,floor=-44,fade=.4)),I+f'splash-{n+1}',56)
write(norm(oneshot(151624,maxlen=.55,floor=-40,fade=.12)),V+'crash-1',56)
write(norm(oneshot(332057,maxlen=.8,floor=-36,fade=.3)),V+'crash-2',56)
write(norm(oneshot(332058,maxlen=.9,floor=-40,fade=.3)),V+'crash-3',56)
for n,i in enumerate([522275,522278,522279,522280,522281]): write(norm(oneshot(i,maxlen=.55,floor=-40,fade=.1),-2),I+f'bullet-flyby-{n+1}',48)
write(norm(oneshot(505238,skip=.3,maxlen=.8,floor=-42,fade=.2),-2),I+'bullet-flyby-6',48)
