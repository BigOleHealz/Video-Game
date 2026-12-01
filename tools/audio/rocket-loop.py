"""
Synthesizes the rocket motor's seamless 2 s loop (assets/audio/sfx/weapons/rocket-1): a roar of pink and brown noise,
the crackle of a solid motor and a slow flutter, crossfaded end to start. Deterministic (seeded).

  python3 tools/audio/rocket-loop.py out.wav
  ffmpeg -i out.wav -c:a libopus -b:a 48k rocket-1.ogg
  ffmpeg -i out.wav -ar 44100 -c:a aac -b:a 64k rocket-1.m4a
"""
import sys
import numpy as np, wave
sr = 48000
rng = np.random.default_rng(7)
L = int(2.5 * sr)
w = rng.standard_normal(L)
def onepole_lp(x, fc):
    a = np.exp(-2 * np.pi * fc / sr); y = np.empty_like(x); s = 0.0
    for i in range(len(x)):
        s = (1 - a) * x[i] + a * s; y[i] = s
    return y
# Pink-ish: sum of low-passed whites at octave spacing.
pink = sum(onepole_lp(rng.standard_normal(L), f) * (f ** 0.5) for f in [60, 180, 500, 1400, 4000, 9000])
pink /= np.abs(pink).max()
brown = onepole_lp(w, 40); brown /= np.abs(brown).max()
roar = 0.65 * pink + 0.5 * brown
roar = roar - onepole_lp(roar, 70)          # high-pass the DC rumble
roar = onepole_lp(roar, 7000)
# Crackle: sparse sharp bursts, high-passed.
crack = np.zeros(L)
n = int(2.5 * 380)
for t in rng.integers(0, L - 200, n):
    ln = rng.integers(40, 160); amp = rng.random() ** 2
    crack[t:t + ln] += amp * rng.standard_normal(ln) * np.exp(-np.arange(ln) / (ln / 4))
crack = crack - onepole_lp(crack, 1500)
crack /= np.abs(crack).max()
flutter = 1 + 0.18 * onepole_lp(rng.standard_normal(L), 9) / 0.05
flutter = np.clip(flutter, 0.6, 1.4)
x = (roar / np.abs(roar).max() * 0.8 + crack * 0.35) * flutter
# Seamless loop: crossfade the last half second onto the first.
F = int(0.5 * sr); body = x[:L - F].copy()
t = np.linspace(0, 1, F)
body[:F] = x[L - F:] * np.cos(t * np.pi / 2) + x[:F] * np.sin(t * np.pi / 2)
body /= np.abs(body).max() * 1.12
with wave.open(sys.argv[1], 'wb') as f:
    f.setnchannels(1); f.setsampwidth(2); f.setframerate(sr)
    f.writeframes((body * 32767).astype(np.int16).tobytes())
print(len(body) / sr)
