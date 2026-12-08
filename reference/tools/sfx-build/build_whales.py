"""Whale sounds from CC0 recordings in raw/ (fetch with fetch.py, see README.md):

  504772 memnosis "only whales" (a humpback hydrophone recording) -> animals/whale-song-1..3
  361423 taure "Whalesong"                                         -> animals/whale-song-4
  482850 craigsmith "Whales in Water" (blows at the surface)       -> animals/whale-blow-1..2 (a slowed, low-passed copy under each for size)
  530152 tbsounddesigns pool cannonball + 436792 roboroo large splash -> animals/whale-breach-1 (slowed for a 30-tonne body)
  sperm-whale clicks: no CC0 recording, so synthesised (multipulse broadband clicks in slow trains) -> animals/sperm-clicks-1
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



# ---- Humpback song: whole phrases, band-limited to what carries underwater, long fades so they sit in the sea's hush ----
song = load(504772)
for n, (a, b) in enumerate([(2.0, 7.5), (9.6, 16.4), (21.5, 29.0)], 1):
    # Low moans sit at 110-220 Hz: keep them, cut the rumble under them.
    x = filt(filt(cut(song, a, b), 90, 'hp', 4), 4500, 'lp')
    write(level(fade(x, 0.4, 0.8), -18), 'animals', f'whale-song-{n}')
x = filt(filt(cut(load(361423), 11.8, 18.0), 60, 'hp'), 4500, 'lp')
write(level(fade(x, 0.3, 0.8), -18), 'animals', 'whale-song-4')

# ---- Blows: the burst at the surface, with a slowed low copy under it for the lungs of a 14 m animal ----
blow = load(482850)
for n, (a, b) in enumerate([(0.4, 2.3), (5.4, 7.2)], 1):
    x = filt(cut(blow, a, b), 60, 'hp')
    under = filt(resample(x, 0.7), 900, 'lp')
    m = np.zeros(max(len(x), len(under)))
    m[:len(x)] += x
    m[:len(under)] += 0.8 * under
    write(peak_to(fade(m, 0.01, 0.5), 0.9), 'animals', f'whale-blow-{n}')

# ---- Breach: a cannonball's crash and a big splash, both slowed, so the water thunders ----
a = filt(resample(cut(load(530152), 0, 3.2), 0.62), 40, 'hp')
b = filt(resample(cut(load(436792), 0, 1.7), 0.75), 40, 'hp')
m = np.zeros(max(len(a), len(b)))
m[:len(a)] += a
m[:len(b)] += 0.7 * b
write(peak_to(fade(m, 0.002, 1.2), 0.92), 'animals', 'whale-breach-1')

# ---- Sperm-whale clicks: "usual clicks" about a second apart, each a few pulses ~4 ms apart (the spermaceti organ's
# reverberation), broadband and bright, then a creak (clicks speeding up as it closes on prey) ----
rng = np.random.default_rng(7)
dur = 6.0
x = np.zeros(int(dur * SR))
def click(t, amp):
    i = int(t * SR)
    for k, g in enumerate([1, 0.55, 0.3, 0.15]):
        j = i + int(k * 0.0042 * SR)
        n = int(0.0018 * SR)
        if j + n >= len(x): return
        burst = rng.standard_normal(n) * np.hanning(n) * g * amp
        x[j:j + n] += burst
t = 0.15
while t < 4.2:
    click(t, 0.8 + 0.2 * rng.random())
    t += 0.75 + 0.35 * rng.random()
gap = 0.25
while t < dur - 0.2:
    click(t, 0.5)
    t += gap
    gap = max(0.03, gap * 0.82)
x = filt(filt(x, 1500, 'hp'), 12000, 'lp')
# A touch of the sea's own echo: a few faint delayed copies.
for d, g in [(0.031, 0.25), (0.067, 0.15), (0.12, 0.08)]:
    s = int(d * SR)
    x[s:] += g * x[:-s]
write(peak_to(fade(x, 0.002, 0.1), 0.8), 'animals', 'sperm-clicks-1')
