from proc import *
import sys
F='footsteps/'
def take(ids,limit,name,rel=-24,gap=.25,maxlen=.4,db=-20,single=False):
    out=[]
    for i in ids:
        ev=[oneshot(i,maxlen=maxlen,floor=-44,fade=.05)] if single else events(i,rel,gap,maxlen=maxlen)
        out+= [e for e in ev if len(e)>SR*.06]
        if len(out)>=limit: break
    out=out[:limit]
    for n,x in enumerate(out): write(rmsnorm(x,db),F+f'{name}-{n+1}',48)
    print(name,len(out))
take([475864,475859,475860,475855,475866,475852,475854,475857,475856,475851],8,'concrete',single=True)
take([571945,571950,571951,571948],8,'sand',rel=-16,gap=.6,maxlen=.32)
take([571936,571941,571932,571939],8,'grass',rel=-16,gap=.6,maxlen=.32)
take([504332,504374,504305,504378,504327,504329,504309],8,'gravel',single=True)
take([504019,503999,504015,504012,504016,504013,504011,504018],8,'wood',maxlen=.26,single=True)
take([483935,483933,483934,483940,483936],8,'tile')
take([370968],6,'water',rel=-8,gap=.35,maxlen=.35)
take([421134,421133,421132,421137,421136],5,'metal',single=True)
