# A tower giving way before it topples (docs/DESTRUCTION.md): the frame groaning as it starts to lean, the structure
# cracking apart through it, and the ground rumbling under it. Mixed from CC0 Freesound takes (see CREDITS.md):
#   556714 NachtmahrTV "Bending Metal"           -> the steel frame's groan, pitched down
#   489903 / 489905 falcospizaetus "RockCrack"   -> the cracking, pitched down
#   222521 uagadugu "Cracking Earthquake"        -> the deep rumble and crackle under it
# Run from a folder holding raw/<id>.flac (fetch.py): writes out/impacts/topple-creak-{1,2}.ogg.
import numpy as np
from scipy.signal import butter, sosfilt, resample_poly
from proc import load, write, SR

def take(i, start, dur, pitch=1.0, hp=35, lp=None, fade_in=0.02, fade_out=0.6):
    x = load(i)[int(start * SR):]
    if pitch != 1.0:
        x = resample_poly(x, int(round(100 / pitch)), 100)
    x = x[:int(dur * SR)].copy()
    x = sosfilt(butter(2, hp, 'hp', fs=SR, output='sos'), x)
    if lp:
        x = sosfilt(butter(2, lp, 'lp', fs=SR, output='sos'), x)
    a = int(fade_in * SR); b = int(fade_out * SR)
    x[:a] *= np.linspace(0, 1, a); x[-b:] *= np.linspace(1, 0, b) ** 2
    return x / (np.abs(x).max() + 1e-9)

def mix(parts, dur):
    out = np.zeros(int(dur * SR))
    for x, at, g in parts:
        s = int(at * SR); n = min(len(x), len(out) - s); out[s:s + n] += x[:n] * g
    out = np.tanh(out * 1.1)
    return out / np.abs(out).max() * 10 ** (-1.5 / 20)

for k, crack in ((1, 489903), (2, 489905)):
    groan = take(556714, 0.28, 5.2, pitch=0.68, lp=2500, fade_out=1.2)
    cracks = take(crack, 0.75, 4.0, pitch=0.72, hp=60, fade_out=0.5)
    snap = take(crack, 0.80, 0.5, pitch=0.5, hp=40, lp=4000, fade_out=0.25)
    rumble = take(222521, 1.3 + k, 5.0, pitch=0.85, lp=1400, fade_in=0.6, fade_out=1.5)
    y = mix([(snap, 0.0, 0.9), (groan, 0.05, 0.85), (cracks, 0.35, 0.55), (rumble, 0.2, 0.6)], 5.4)
    write(y, f'impacts/topple-creak-{k}')
    print('topple-creak', k, len(y) / SR)
