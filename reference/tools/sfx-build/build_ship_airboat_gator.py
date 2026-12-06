"""Warship, airboat and alligator sounds from CC0 recordings in raw/ (fetch with fetch.py, see README.md):

  67518 67506 161341 402318 (qubodup, Danjocross-era howitzer/cannon shots) -> weapons/naval-gun-1..3, naval-gun-far-1 (164666)
  239596 mikewest Gatling Gun Close -> weapons/phalanx (spin-up then a looping steady stretch), phalanx-tail
  162379 qubodup Tomahawk launch, 67544 hawk launch -> weapons/vls-launch
  420716 tierrafilm ship horn very close -> vehicles/ship-horn (attack, steady stretch to loop, release)
  456083 FillSoko slowboat diesel -> vehicles/ship-engine (low-passed and slowed: a big ship's deep drone)
  425269 77Pacer airplane engine + 440163 Mozfoo prop plane -> vehicles/airboat-run (propeller drone over a big engine)
  437933 craigsmith alligator growl -> animals/gator-growl-1..3, gator-hiss-1
Run from the folder holding raw/. Writes out/<category>/*.{ogg,m4a}.
"""
import glob, os, subprocess
import numpy as np, soundfile as sf, scipy.signal as ss

SR = 48000


def load(i):
    x, sr = sf.read(glob.glob(f'raw/{i}.*')[0])
    x = x.mean(1) if x.ndim > 1 else x
    if sr != SR:
        x = ss.resample_poly(x, SR, sr)
    return x.astype(np.float64)


def filt(x, f, kind, order=2):
    return ss.sosfilt(ss.butter(order, f, kind, fs=SR, output='sos'), x)


def cut(x, a, b):
    return x[int(a * SR):int(b * SR)].copy()


def fade(x, fin=0.005, fout=0.05):
    x = x.copy()
    a, b = int(fin * SR), int(fout * SR)
    if a: x[:a] *= np.linspace(0, 1, a)
    if b: x[-b:] *= np.linspace(1, 0, b)
    return x


def resample(x, rate):
    """Plays x `rate` times faster (pitch up when > 1)."""
    return ss.resample_poly(x, 1000, int(round(1000 * rate))) if rate != 1 else x


def loop(x, start, dur, xf=0.5):
    a, n, f = int(start * SR), int(dur * SR), int(xf * SR)
    body = x[a:a + n].copy()
    tail = x[a + n:a + n + f]
    t = np.linspace(0, np.pi / 2, f)
    body[:f] = body[:f] * np.sin(t) + tail * np.cos(t)
    return body


def level(x, db, peak=0.95):
    y = x * 10 ** (db / 20) / (np.sqrt(np.mean(x ** 2)) + 1e-9)
    m = np.abs(y).max()
    return y if m < peak else y * peak / m


def peak_to(x, p=0.9):
    return x * p / (np.abs(x).max() + 1e-9)


def write(x, cat, name):
    d = f'out/{cat}'
    os.makedirs(d, exist_ok=True)
    p = f'{d}/{name}'
    sf.write(p + '.wav', x, SR, subtype='PCM_16')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', p + '.wav', '-ac', '1', '-c:a', 'libopus', '-b:a', '56k', p + '.ogg'], check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', p + '.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '56k', '-movflags', '+faststart', p + '.m4a'], check=True)
    os.remove(p + '.wav')
    print(cat, name, f'{len(x) / SR:.2f}s')


# ---- Mk 45 5-inch gun: a howitzer's report with a slowed copy underneath for the weight of a 5-inch round ----
for n, (i, a, b, slow) in enumerate([(67518, 0, 0.8, 0.8), (161341, 0, 1.4, 0.75), (67506, 0, 0.6, 0.8)], 1):
    x = filt(cut(load(i), a, b), 30, 'hp')
    under = filt(resample(x, slow), 400, 'lp')
    m = max(len(x), len(under))
    mix = np.zeros(m); mix[:len(x)] += x; mix[:len(under)] += 0.8 * under
    write(fade(peak_to(mix, 0.9), 0.002, 0.15), 'weapons', f'naval-gun-{n}')
write(fade(peak_to(filt(cut(load(164666), 0, 5.0), 30, 'hp'), 0.8), 0.002, 0.6), 'weapons', 'naval-gun-far-1')

# ---- Phalanx: spin-up then steady buzz that loops; the tail is the last of the burst ringing out ----
g = filt(load(239596), 60, 'hp')
body = fade(cut(g, 0.0, 4.6), 0.002, 0.0)
# The loop is the steady stretch 2.0-4.0 s (file seconds, played from 0 in the burst voice: see PHALANX_LOOP).
write(level(body, -17), 'weapons', 'phalanx')
write(level(fade(cut(g, 5.6, 6.5), 0.001, 0.5), -18), 'weapons', 'phalanx-tail')

# ---- Vertical-launch missile: a Tomahawk's booster ignition and climb-out ----
t = filt(load(162379), 35, 'hp')
write(level(fade(cut(t, 0.0, 5.5), 0.003, 1.6), -16), 'weapons', 'vls-launch')

# ---- Ship's horn: onset, a long steady note to loop (LOOP in game: 1.2-4.2 s), release ----
h = filt(load(420716), 70, 'hp')
write(level(fade(cut(h, 0.0, 5.6), 0.01, 0.6), -17), 'vehicles', 'ship-horn')

# ---- Destroyer engines: a diesel's drone slowed and low-passed for a big ship; seamless 8 s loop ----
d = load(456083)
slow = filt(resample(cut(d, 20, 52), 0.8), 700, 'lp', 3)
write(level(loop(filt(slow, 35, 'hp'), 1.0, 8.0, 0.8), -18), 'vehicles', 'ship-engine')

# ---- Airboat: aircraft propeller drone over an unmuffled big engine; seamless 8 s loop ----
a1 = filt(load(425269), 80, 'hp')
a2 = filt(load(440163), 80, 'hp')
prop = loop(a1, 0.3, 7.5, 0.7)
n = len(prop)
p2 = loop(a2, 10.0, 7.5, 0.7)[:n]
write(level(0.6 * level(prop, -18) + 0.5 * level(p2, -18), -16), 'vehicles', 'airboat-run')

# ---- Alligators: bellows and hissing growls ----
gr = filt(load(437933), 50, 'hp')
for k, (a, b) in enumerate([(2.2, 3.4), (8.4, 10.8), (15.2, 17.8)], 1):
    write(level(fade(cut(gr, a, b), 0.02, 0.2), -20), 'animals', f'gator-growl-{k}')
hiss = filt(cut(gr, 15.2, 17.4), 1400, 'hp', 3) * 2.0 + 0.4 * cut(gr, 15.2, 17.4)
write(level(fade(hiss, 0.05, 0.3), -22), 'animals', 'gator-hiss-1')
