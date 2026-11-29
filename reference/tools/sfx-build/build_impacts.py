from proc import *
W='weapons/'; I='impacts/'
for n,i in enumerate([609587,621001,482992,434428,67474,174281]): write(norm(oneshot(i,maxlen=3.2,floor=-50,fade=.6)),W+f'explosion-{n+1}',72)
write(far(norm(oneshot(609587,maxlen=2.5,fade=.5))),W+'explosion-far-1',64)
write(far(norm(oneshot(621001,maxlen=2.5,fade=.5)),seed=5),W+'explosion-far-2',64)
write(norm(oneshot(591998,maxlen=3.5,floor=-46,fade=.8)),W+'explosion-far-3',64)
write(norm(oneshot(560510,maxlen=2.4,floor=-48,fade=.5)),W+'wreck-1',72)
write(norm(oneshot(482992,maxlen=3.2,floor=-50,fade=.6)),W+'wreck-2',72)
write(norm(oneshot(483292,skip=1.7,maxlen=3.0,floor=-46,fade=.7)),W+'wreck-3',72)
sets={'bullet-ground':[522402,522401,522400,522389,522390,522277],'bullet-metal':[522510,522507,522506,522509],
 'bullet-body':[522316,522308,522505,522502],'bullet-glass':[522310,522268,522269],'ricochet':[522553,522551,522552,478340,478344],
 'metal':[478676,478675,478677,478680,478679]}
for name,ids in sets.items():
    for n,i in enumerate(ids):
        ml=1.1 if name=='ricochet' else .7
        write(norm(oneshot(i,maxlen=ml,floor=-46,fade=.15),-2),I+f'{name}-{n+1}',56)
for n,i in enumerate([173576,173618,173623,173592]): write(norm(oneshot(i,maxlen=1.6,floor=-48,fade=.3)),I+f'glass-{n+1}',56)
