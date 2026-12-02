"""Gun handling sounds: reloads, dry-fire clicks, weapon draws, shell casings by surface, wood bullet hits.
All sources are CC0 Freesound recordings (see assets/audio/sfx/CREDITS.md). Run from the sfx working folder after fetch.py."""
from proc import *
import scipy.signal as ss
W='weapons/'; I='impacts/'

def cut(i,a,b,fade=.08,hpz=40):
    x=hp(load(i),hpz); seg_=x[int(a*SR):int(b*SR)].copy(); f=min(int(fade*SR),len(seg_)//2)
    seg_[-f:]*=np.linspace(1,0,f)**2; seg_[:48]*=np.linspace(0,1,48); return seg_
def lvl(x,db): return norm(x,db)

# Reloads: one take plays at reload start, the whole sequence (magazine out, in, the charge) over the weapon's reload time.
for n,x in enumerate([cut(363167,0,2.45),cut(326042,.95,3.7)]): write(lvl(x,-3),W+f'reload-carbine-{n+1}',56)
write(lvl(cut(276959,0,2.2),-3),W+'reload-sidearm-1',56)
write(lvl(cut(317659,2.6,5.0),-3),W+'reload-sidearm-2',56)
for n,x in enumerate([cut(522286,.4,3.1),cut(522283,0,2.5)]): write(lvl(x,-3),W+f'reload-shotgun-{n+1}',56)
for n,x in enumerate([cut(508747,1.1,4.6),cut(263459,0,3.6)]): write(lvl(x,-3),W+f'reload-rifle-{n+1}',56)

# Dry fire: the hammer or striker falling on an empty chamber.
write(lvl(oneshot(151068,maxlen=.2,floor=-40,fade=.04),-4),W+'dry-sidearm-1',48)
write(lvl(oneshot(528708,maxlen=.2,floor=-40,fade=.04),-4),W+'dry-carbine-1',48)
write(lvl(oneshot(500295,maxlen=.5,floor=-40,fade=.08),-4),W+'dry-shotgun-1',48)
write(lvl(cut(460852,.28,.6,.05),-4),W+'dry-rifle-1',48)

# Drawing or switching to a weapon: holster leather and metal.
for n,(i,a,b) in enumerate([(377145,0,.8),(171617,0,.5),(239959,.55,1.5),(415304,0,1.1)]): write(lvl(cut(i,a,b,.1),-4),W+f'draw-{n+1}',48)

# Shell casings landing, by surface. Pitched and filtered variants of single clinks keep the set small.
def ev(i,k,maxlen=.45,rel=-18): return events(i,rel=rel,gap=.12,maxlen=maxlen)[k]
hard=[ev(252137,0),ev(516549,0),ev(205126,1),ev(205126,3)]
metal=[ev(522265,1),ev(522265,2),ev(347599,0,.5),ev(507049,0,.5)]
wood=[lp(ev(69830,0,.35),4500),lp(ev(69851,0,.35),4500),lp(ev(69828,0,.35),4500),lp(ev(406274,0,.3),4500)]
soft=[lp(ev(252137,1,.3),2000,3)*.7,lp(ev(205126,2,.3),2000,3)*.7,lp(ev(516549,1,.3),1800,3)*.7,lp(ev(205126,4,.3),2200,3)*.7]
for name,s in (('hard',hard),('metal',metal),('wood',wood),('soft',soft)):
    for n,x in enumerate(s): write(lvl(tail_trim(x,-44,.5,.1),-8),W+f'casing-{name}-{n+1}',40)

# A bullet into wood: a dull knock and splinter.
for n,x in enumerate([oneshot(325272,maxlen=.35,floor=-40,fade=.08),oneshot(568426,maxlen=.35,floor=-40,fade=.08),oneshot(569723,maxlen=.3,floor=-40,fade=.06),oneshot(406274,maxlen=.3,floor=-40,fade=.06)]): write(lvl(x,-3),I+f'bullet-wood-{n+1}',48)
