from proc import *
W='weapons/'
# sidearm: Glock 21 field test (_Linus_Sebastian, CC0)
for n,i in enumerate([493628,493627,493626,493625,493632,493631]): write(norm(oneshot(i,maxlen=.9,floor=-54,fade=.2)),W+f'sidearm-{n+1}')
# carbine: M16A1 / AR-15 field test
for n,i in enumerate([492312,492311,492310,492309,492316,492315]): write(norm(oneshot(i,maxlen=.8,floor=-54,fade=.2)),W+f'carbine-{n+1}')
# scoped rifle: FilmmakersManual sniper rifle
for n,i in enumerate([522429,522259,522260,522359]): write(norm(oneshot(i,maxlen=1.7,floor=-44,fade=.4)),W+f'rifle-{n+1}')
# turret / bow gun: heavy machine gun single reports
k=0
for i,starts in [(522464,[0,.4]),(522465,[0,.5]),(522441,[.85])]:
    x=hp(load(i))
    for st in starts:
        k+=1; write(norm(oneshot(i,skip=st,maxlen=.42,floor=-40,fade=.1,x=x)),W+f'turret-{k}')
# minigun loop for helicopter chain gun
write(norm(loop(153492,.6,1.5,.2),-2),W+'chain-gun',72)
# launcher: RPG launch (klangfabrik), TOW launch (qubodup)
x=hp(load(249298)); write(norm(oneshot(249298,maxlen=1.6,fade=.5,x=x)),W+'launch-1')
write(norm(oneshot(67542,maxlen=1.6,fade=.4)),W+'launch-2')
write(norm(oneshot(162361,maxlen=1.2,fade=.4)),W+'launch-3')
# far reports derived from the near takes
for name in ['carbine-1','carbine-3','sidearm-2','sidearm-4','rifle-1','turret-1','turret-3']:
    import soundfile as sf2,subprocess
for nm,i,ml in [('carbine-far-1',492312,.8),('carbine-far-2',492310,.8),('sidearm-far-1',493627,.9),('sidearm-far-2',493625,.9),('rifle-far-1',522429,1.7),('turret-far-1',522464,.42)]:
    write(far(norm(oneshot(i,maxlen=ml,floor=-42,fade=.1))),W+nm)
