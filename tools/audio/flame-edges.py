"""
Builds the flamethrower's ignition and its tail (assets/audio/sfx/weapons/flame-ignite-1, flame-tail-1) around the
roar the game loops while it sprays (ambience/flamethrower, Nox_Sound, CC0). The thump, the swell, the pops and the
dying hiss are synthesized (seeded, deterministic); the body of both is a slice of the real roar.

  ffmpeg -i assets/audio/sfx/ambience/flamethrower.ogg -ac 1 -ar 48000 roar.wav
  python3 tools/audio/flame-edges.py roar.wav ignite.wav tail.wav
  for n in ignite tail; do
    ffmpeg -i $n.wav -c:a libopus -b:a 64k assets/audio/sfx/weapons/flame-$n-1.ogg
    ffmpeg -i $n.wav -ar 44100 -c:a aac -b:a 64k assets/audio/sfx/weapons/flame-$n-1.m4a
  done
"""
import sys, wave
import numpy as np

sr = 48000
rng = np.random.default_rng(11)


def read(path):
    with wave.open(path) as f:
        return np.frombuffer(f.readframes(f.getnframes()), dtype=np.int16).astype(np.float64) / 32768


def write(path, x):
    x = x / (np.abs(x).max() * 1.1)
    with wave.open(path, 'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(sr)
        f.writeframes((x * 32767).astype(np.int16).tobytes())


def lp(x, fc):
    a = np.exp(-2 * np.pi * fc / sr); y = np.empty_like(x); s = 0.0
    for i in range(len(x)):
        s = (1 - a) * x[i] + a * s; y[i] = s
    return y


def sweep_lp(x, f0, f1):
    """A low-pass whose cutoff glides f0 -> f1 across the clip."""
    y = np.empty_like(x); s = 0.0
    fc = np.geomspace(f0, f1, len(x))
    for i in range(len(x)):
        a = np.exp(-2 * np.pi * fc[i] / sr)
        s = (1 - a) * x[i] + a * s; y[i] = s
    return y


def pops(n, count, hi):
    out = np.zeros(n)
    for t in rng.integers(0, n - 800, count):
        ln = int(rng.integers(120, 500)); amp = rng.random() ** 1.5
        out[t:t + ln] += amp * rng.standard_normal(ln) * np.exp(-np.arange(ln) / (ln / 5))
    return out - lp(out, hi)


roar = read(sys.argv[1])
roar /= np.abs(roar).max()

# Ignition: the pilot catching (a soft thump and a swelling whoomp) handing over to the roar within a second.
n = int(1.3 * sr)
t = np.arange(n) / sr
thump = np.sin(2 * np.pi * np.cumsum(95 * np.exp(-t * 7) + 38) / sr) * np.exp(-t * 9) * (1 - np.exp(-t * 400))
swell = sweep_lp(rng.standard_normal(n), 250, 5200)
swell = (swell - lp(swell, 60)) * (1 - np.exp(-t * 22)) * np.exp(-t * 2.6)
body = roar[sr: sr + n] * np.clip(t / 0.22, 0, 1) ** 1.5 * np.clip((1.3 - t) / 0.5, 0, 1)
ignite = 1.0 * thump / np.abs(thump).max() + 0.95 * swell / np.abs(swell).max() + 0.8 * body + 0.15 * pops(n, 8, 1800) * np.clip(t / 0.3, 0, 1)
write(sys.argv[2], ignite)

# Tail: the roar chokes off, the hiss falls and darkens, and the last of the fuel sputters.
n = int(1.7 * sr)
t = np.arange(n) / sr
tail_body = sweep_lp(roar[2 * sr: 2 * sr + n], 7000, 380) * np.exp(-t * 3.2)
puffs = pops(n, 14, 1400) * np.exp(-t * 2.4) * (t > 0.08)
hiss = (sweep_lp(rng.standard_normal(n), 3500, 500) - lp(rng.standard_normal(n), 3000)) * 0
thud = np.sin(2 * np.pi * 52 * t) * np.exp(-t * 11) * 0.5
tail = 0.9 * tail_body + 0.35 * puffs / np.abs(puffs).max() + thud
tail *= np.clip((1.7 - t) / 0.25, 0, 1)
write(sys.argv[3], tail)
