"""Carbine (M16/M4) and pistol (9 mm / M9) shots from CC0 recordings of real military and range fire.
Run from the folder holding raw/ (see README.md). Writes out/weapons/{carbine,sidearm}[-own|-far|-room]-N as Opus + AAC.

Layers, per gun:
  near   a close take with the weight of a real report (low body under the crack), a natural tail
  own    the same crack with the close reflections of the shooter's own surroundings (what you hear from your own gun)
  far    recorded or air-absorbed distant takes with the outdoor tail left on
  room   the reverberant tail of a real indoor range, played over the near take when the listener is indoors
"""
import os, subprocess
import numpy as np, soundfile as sf, scipy.signal as ss

SR = 48000
OUT = 'out/weapons'
os.makedirs(OUT, exist_ok=True)


def load(i):
    import glob
    x, sr = sf.read(glob.glob(f'raw/{i}.*')[0])
    x = x.mean(1) if x.ndim > 1 else x
    if sr != SR:
        x = ss.resample_poly(x, SR, sr)
    return x.astype(np.float64)


def hp(x, f=40):
    return ss.sosfilt(ss.butter(2, f, 'hp', fs=SR, output='sos'), x)


def lp(x, f, order=2):
    return ss.sosfilt(ss.butter(order, f, 'lp', fs=SR, output='sos'), x)


def fade(x, a, b):
    x = x.copy()
    a, b = min(a, len(x) // 2), min(b, len(x) // 2)
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= np.linspace(1, 0, b) ** 2
    return x


def onset(x, t, win=0.03):
    """The sample of the crack's rise, from the loudest sample near t."""
    a = int(max(0, t - win) * SR)
    b = int((t + win) * SR)
    seg = np.abs(x[a:b])
    pk = a + int(np.argmax(seg))
    # walk back to where the envelope is 30 dB under the peak
    thr = np.abs(x[pk]) * 0.03
    k = pk
    while k > a and np.abs(x[k]) > thr:
        k -= 1
    return max(0, k - int(0.002 * SR))


def shot(i, t, dur, hpz=40, tailfade=0.25, lowpass=None):
    x = hp(load(i), hpz)
    a = onset(x, t)
    s = x[a:a + int(dur * SR)].copy()
    if lowpass:
        s = lp(s, lowpass)
    return fade(s, 24, int(tailfade * SR))


def weight(x, amount=0.55):
    """The body of a report: a slowed, low-passed copy underneath the crack, then soft saturation."""
    slow = lp(ss.resample_poly(x, 3, 2)[:len(x)], 420)
    slow = np.concatenate([slow, np.zeros(len(x) - len(slow))])
    y = x + amount * slow * (np.abs(x).max() / (np.abs(slow).max() + 1e-9))
    y = np.tanh(1.5 * y / (np.abs(y).max() + 1e-9)) / np.tanh(1.5)
    return y


def level(x, rms_db=-13.0, ceiling=0.92):
    n = int(0.1 * SR)
    r = np.sqrt(np.mean(x[:n] ** 2)) + 1e-9
    y = x * 10 ** (rms_db / 20) / r
    m = np.abs(y).max()
    return y if m <= ceiling else y * ceiling / m


def early_reflections(x, seed):
    """Close reflections: the ground and a wall or two a few metres off, 4 to 40 ms behind the crack."""
    rng = np.random.default_rng(seed)
    y = np.concatenate([x, np.zeros(int(0.08 * SR))])
    out = y.copy()
    for ms, g in [(4.5, 0.32), (9.5, 0.22), (17, 0.16), (29, 0.1), (41, 0.07)]:
        k = int((ms + rng.uniform(-1, 1)) * SR / 1000)
        out[k:] += lp(y[:len(y) - k], 3800) * g
    return out[:len(x)]


def write(x, name, peak=0.95):
    m = np.abs(x).max()
    if m > peak:  # levels are matched upstream; only guard against clipping
        x = x * peak / m
    p = f'{OUT}/{name}'
    sf.write(p + '.wav', x, SR, subtype='PCM_16')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', p + '.wav', '-ac', '1', '-c:a', 'libopus', '-b:a', '64k', '-application', 'audio', p + '.ogg'], check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', p + '.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '56k', '-movflags', '+faststart', p + '.m4a'], check=True)
    os.remove(p + '.wav')


def distant(x, seed):
    """Air-absorbed highs and a long, diffuse outdoor tail, for a take with no real far recording."""
    rng = np.random.default_rng(seed)
    d = lp(lp(x, 2400), 5200)
    n = int(2.4 * SR)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-t * 2.5) * np.minimum(1, t * 25)
    ir = lp(ir, 1500)
    for tt, g in [(0.11, 0.5), (0.27, 0.35), (0.52, 0.25), (0.9, 0.15)]:
        k = int(tt * SR)
        ir[k:k + 400] += g * rng.standard_normal(400) * np.exp(-np.arange(400) / 120)
    w = ss.fftconvolve(d, ir)[:len(d) + n]
    dry = np.concatenate([d, np.zeros(len(w) - len(d))])
    return fade(0.35 * dry + w / np.abs(w).max() * np.abs(d).max() * 0.2, 24, int(0.5 * SR))


def room_tail(i, t, dur, lo=25, hi=7000):
    """A real indoor range's reverb: everything after the crack (from 18 ms on), so it adds the room, not a second bang."""
    x = hp(load(i), lo)
    a = onset(x, t) + int(0.018 * SR)
    s = lp(x[a:a + int(dur * SR)], hi)
    s[:int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR))
    return fade(s, 1, int(0.5 * SR))


# ---- Carbine: M16 / M4 live fire from US military training footage (qubodup, CC0), single shots with long gaps ----
near = [(172397, t, 0.95) for t in (2.03, 3.02, 4.02, 5.02, 6.03)] + [(187677, t, 1.3) for t in (1.77, 3.24, 5.09)]
carbine = [shot(i, t, d) for i, t, d in near]
# The two sources differ in level and tail: bring each shot's crack to the same loudness.
for k, c in enumerate(carbine, 1):
    c = level(weight(c, 0.5))
    write(c, f'carbine-{k}')

# Your own carbine: the AR-15 recording the project owner supplied (source unknown, see CREDITS.md). It has no single
# shots, only bursts, so each take is the last loud round of a burst with its tail. Needs raw/user_ar15.wav (the
# supplied MP3 decoded to 48 kHz mono); without it the CC0 shots above get close reflections instead.
OWN_AT = (3.71, 10.22, 16.11, 21.22, 23.36, 28.25, 31.26, 35.92)
if os.path.exists('raw/user_ar15.wav'):
    ux, usr = sf.read('raw/user_ar15.wav')
    ux = hp(ux, 40)
    for k, t in enumerate(OWN_AT, 1):
        a = onset(ux, t)
        write(level(fade(ux[a:a + int(1.1 * SR)], 24, int(0.3 * SR)), -13.5), f'carbine-own-{k}')
else:
    for k in range(1, len(carbine) + 1):
        write(level(weight(early_reflections(shot(*near[k - 1]), k), 0.6), -13.5), f'carbine-own-{k}')
# Far: the training footage's own long takes (the 187677 shots keep their field tail), the rest air-absorbed with a long tail.
fars = [lp(shot(187677, 1.77, 2.6, tailfade=0.8), 2600), lp(shot(187677, 3.24, 2.6, tailfade=0.8), 2600), distant(shot(172397, 2.03, 0.9), 11), distant(shot(172397, 4.02, 0.9), 12)]
for k, f in enumerate(fars, 1):
    write(level(f, -15.0), f'carbine-far-{k}')
for k, (i, t) in enumerate([(505357, 0.56), (505357, 11.8), (91734, 8.36)], 1):
    write(level(room_tail(i, t, 1.6), -22.0), f'carbine-room-{k}')

# ---- Sidearm: 9 mm at 5 m, 15 m and 25 m off axis on a range (johanwestling, CC0) and a Beretta M9 (vabadus, CC0) ----
close = [(377787, t) for t in (0.52, 6.23, 11.69, 16.25, 20.72)]
# The range's baffles slap the report back at about 70, 150 and 230 ms; a close pistol shot is the crack and a short decay,
# so the near takes stop before the echoes (the far takes keep them, which is what distance sounds like).
pistol = [shot(i, t, 0.22, tailfade=0.13) for i, t in close] + [shot(151066, 0.09, 0.3, tailfade=0.16), shot(151065, 0.23, 0.3, tailfade=0.16)]
for k, c in enumerate(pistol, 1):
    write(level(weight(c, 0.45), -14.0), f'sidearm-{k}')
for k, c in enumerate(pistol, 1):
    write(level(weight(early_reflections(c, 40 + k), 0.55), -14.5), f'sidearm-own-{k}')
fars = [shot(377789, t, 2.6, tailfade=0.8) for t in (0.63, 6.87)] + [shot(377788, t, 3.0, tailfade=0.9) for t in (1.32, 8.32)]
for k, f in enumerate(fars, 1):
    write(level(f, -15.5), f'sidearm-far-{k}')
for k, (i, t) in enumerate([(91734, 8.36), (505357, 4.6), (505357, 15.22)], 1):
    write(level(room_tail(i, t, 1.4), -22.0), f'sidearm-room-{k}')
