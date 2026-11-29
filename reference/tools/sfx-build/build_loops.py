from proc import *
V='vehicles/'; A='ambience/'
L=lambda i,s,d,xf=.3: rmsnorm(loop(i,s,d,xf),-16)
write(L(401552,.2,2.6,.25),V+'engine',64)          # GiocoSound outside idle
write(L(401551,.1,1.6,.2),V+'engine-high',64)      # GiocoSound outside RPM high
write(L(535038,.1,1.8,.2),V+'supercar-engine',64)  # muscle car idle
write(L(401555,.1,2.4,.25),V+'supercar-engine-high',64)
write(L(522225,2,8,.4),V+'civilian-car',64)        # Nox car idle exterior
write(L(535044,.1,2.7,.25),V+'civilian-truck',64)  # truck idle
write(L(187678,.2,5.2,.3),V+'rotor',72)            # qubodup helicopter loop
write(L(412541,6,7,.5),V+'jet-roar',72)            # Blue Angels jets
write(L(162415,.3,7,.4),V+'jet-whine',64)          # KC-135 engine noise
write(L(564422,3,6,.4),V+'outboard',64)            # 2-stroke outboard
write(L(479322,2,8,.5),V+'wake',56)                # river flow wash
write(L(159754,14.0,6,.4),V+'siren',64)            # police wail
x=hp(load(331542)); write(norm(oneshot(331542,skip=2.6,maxlen=.75,fade=.15,x=x)),V+'horn-1',56)
write(norm(oneshot(331542,skip=4.35,maxlen=.75,fade=.15,x=x)),V+'horn-2',56)
x=hp(load(522219))
for n,s in enumerate([0,1.8,3.3]): write(norm(oneshot(522219,skip=s,maxlen=.6,fade=.1,x=x),-3),V+f'door-open-{n+1}',56)
x=hp(load(522220))
for n,s in enumerate([0,1.2,2.4,4.1]): write(norm(oneshot(522220,skip=s,maxlen=.7,fade=.15,x=x),-2),V+f'door-close-{n+1}',56)
write(L(537775,4,16,1.0),A+'neighborhood',40)      # Nox traffic 100 m
write(L(506911,3,14,1.0),A+'pine-wind',40)
write(L(482118,2,14,1.0),A+'night-woods',40)
write(L(548373,3,12,1.0),A+'stream',40)
write(L(459813,10,20,1.5),A+'tidal-lap',40)
write(L(472591,1,9,.6),A+'fire',48)
write(L(563138,2,6,.4),A+'flamethrower',56)
