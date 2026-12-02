"""
Builds the mortar's two sounds from Freesound recordings fetched through the LAION Freesound mirror (see CREDITS.md):

- weapons/mortar-1: "M224 Mortar Firing Close 03" by Nanashi (CC BY 4.0), a 60 mm M224 fired about 5 m away. Trimmed to
  the report and its tail, high-passed at 30 Hz and normalised.
- weapons/mortar-incoming-1: a shell coming down, 2.4 s ending at the impact. The first shell of "R18-04-Artillery
  Shells Fly Overhead" by craigsmith (CC0) played backwards (a tearing rush that swells rather than fades), with a
  synthesized descending whistle under it (a slightly wavering sine falling from 1,500 to 650 Hz, its harmonics
  rolled off). Deterministic (seeded).

  python3 tools/audio/mortar-sounds.py m224.wav overhead.wav out-dir
  then for each out-dir/*.wav: ffmpeg -i x.wav -c:a libopus -b:a 64k x.ogg ; ffmpeg -i x.wav -ar 44100 -c:a aac -b:a 96k x.m4a
"""
import sys, wave
import numpy as np

sr = 48000


def read(path):
    with wave.open(path) as w:
        assert w.getframerate() == sr, w.getframerate()
        n = w.getnframes()
        raw = w.readframes(n)
        width = w.getsampwidth()
        ch = w.getnchannels()
    if width == 2:
        x = np.frombuffer(raw, '<i2').astype(np.float64) / 32768
    elif width == 3:
        b = np.frombuffer(raw, np.uint8).reshape(-1, 3)
        v = (b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16))
        v = np.where(v & 0x800000, v - 0x1000000, v)
        x = v.astype(np.float64) / 8388608
    else:
        x = np.frombuffer(raw, '<i4').astype(np.float64) / 2147483648
    return x.reshape(-1, ch).mean(axis=1)


def write(path, x):
    x = np.clip(x, -1, 1)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((x * 32767).astype('<i2').tobytes())


def onepole_lp(x, fc):
    a = np.exp(-2 * np.pi * fc / sr)
    y = np.empty_like(x)
    s = 0.0
    for i in range(len(x)):
        s = (1 - a) * x[i] + a * s
        y[i] = s
    return y


def highpass(x, fc):
    return x - onepole_lp(x, fc)


def fade(x, a, b):
    x = x.copy()
    na, nb = int(a * sr), int(b * sr)
    if na: x[:na] *= np.linspace(0, 1, na)
    if nb: x[-nb:] *= np.linspace(1, 0, nb) ** 2
    return x


m224, overhead, out = sys.argv[1], sys.argv[2], sys.argv[3]

# The report: from just before the blast (0.06 s) to 2.1 s, faded out at the end.
x = read(m224)
x = x[int(0.04 * sr): int(2.15 * sr)]
x = highpass(x, 30)
x = fade(x, 0.002, 0.4)
write(f'{out}/mortar-1.wav', x / np.abs(x).max() * 0.95)

# The incoming rush: the first shell's pass (0.15 to 2.4 s), reversed so it swells into the impact.
rng = np.random.default_rng(11)
o = read(overhead)
rush = o[int(0.15 * sr): int(2.4 * sr)][::-1]
rush = highpass(rush, 120)
L = int(2.4 * sr)
rush = np.concatenate([np.zeros(L - len(rush)), rush])
rush = rush / np.abs(rush).max()
t = np.arange(L) / sr
# The whistle: falling from 1,500 Hz to 650 Hz over its last 2.2 s, wavering a little, swelling toward the end.
f = 650 + 850 * (1 - t / t[-1]) ** 1.4
f *= 1 + 0.012 * np.sin(2 * np.pi * 5.3 * t + rng.random() * 6)
phase = 2 * np.pi * np.cumsum(f) / sr
tone = np.sin(phase) + 0.18 * np.sin(2 * phase) + 0.05 * np.sin(3 * phase)
air = onepole_lp(rng.standard_normal(L), 3000)
air = highpass(air, 600)
tone = tone * (1 + 0.15 * air / np.abs(air).max())
swell = np.clip(t / 2.4, 0, 1) ** 2.2
whistle = tone * swell
whistle = onepole_lp(whistle, 5000)
mix = 0.75 * rush + 0.32 * whistle / np.abs(whistle).max()
mix = fade(mix, 0.25, 0.015)
write(f'{out}/mortar-incoming-1.wav', mix / np.abs(mix).max() * 0.9)
