"""Apache M230 chain gun (weapons/chain-1 and weapons/chain-tail-1) from the owner-supplied "apache_m230.mp3".
The 9.1 s mp3 is a real M230 30 mm burst at about 10.2 rounds/s. Its first ~3 s is a dense unstructured wash (no
round-by-round structure) and is skipped; rounds run from 3.08 s to 7.8 s and the gun's tail rings out to 9.1 s.
Nothing but the gun is audible (checked on the spectrogram: no formant or tonal content, so no voice or music).

  chain-1       the burst's start (3.06 s ...) followed by a steady stretch that loops: the game plays it once from the
                top and wraps inside [LOOP_START, LOOP_END) for as long as the gun fires. The seam is placed on a round
                boundary a whole number of rounds apart and crossfaded with the audio just before the loop start, so
                the cadence never slips.
  chain-tail-1  the last round's ring-out, played when the gun stops.

Run from the folder holding raw/ with raw/apache_m230.wav (ffmpeg -i apache_m230.mp3 -ac 1 -ar 48000 raw/apache_m230.wav).
Prints LOOP_START / LOOP_END (seconds into chain-1): copy them to packages/client/src/audio/aircraft-guns.ts."""
import os, subprocess
import numpy as np, soundfile as sf, scipy.signal as ss

SR = 48000
OUT = 'out/weapons'
os.makedirs(OUT, exist_ok=True)
x, sr = sf.read('raw/apache_m230.wav')
assert sr == SR
x = x.mean(1) if x.ndim > 1 else x
x = ss.sosfilt(ss.butter(2, 60, 'hp', fs=SR, output='sos'), x)

# Round onsets from the high-passed envelope.
h = ss.sosfilt(ss.butter(4, 1500, 'hp', fs=SR, output='sos'), x)
env = np.convolve(np.abs(ss.hilbert(h)), np.ones(SR // 400) / (SR // 400), 'same')
lo, hi = int(3.0 * SR), int(7.9 * SR)
pk, _ = ss.find_peaks(env[lo:hi], height=env[lo:hi].max() * 0.4, distance=int(0.07 * SR))
pk = pk + lo
period = float(np.mean(np.diff(pk))) / SR
print('rounds', len(pk), 'period', round(period, 4), 'rate', round(1 / period, 2))

START = int(3.06 * SR)
ROUNDS = 20
span = int(round(ROUNDS * period * SR))
XF = int(0.03 * SR)
# Best seam: loop start a near 4.2 s, end b = a + span; the blend a-XF..a must continue b-XF..b like the signal does.
best = None
for a in range(int(4.1 * SR), int(4.5 * SR)):
    b = a + span
    d = np.sum((x[b - XF:b] - x[a - XF:a]) ** 2)
    if best is None or d < best[0]:
        best = (d, a, b)
_, a, b = best
body = x[START:b].copy()
ramp = np.linspace(0, 1, XF)
body[-XF:] = x[b - XF:b] * (1 - ramp) + x[a - XF:a] * ramp
body[:int(0.004 * SR)] *= np.linspace(0, 1, int(0.004 * SR))
peak = np.abs(body).max()
body = body / peak * 0.8
print('LOOP_START', round((a - START) / SR, 4), 'LOOP_END', round((b - START) / SR, 4), 'length', round(len(body) / SR, 3))

t0 = int(pk[-1] + 0.03 * SR)
tail = x[t0:int(9.1 * SR)].copy()
tail[:int(0.01 * SR)] *= np.linspace(0, 1, int(0.01 * SR))
tail[-int(0.15 * SR):] *= np.linspace(1, 0, int(0.15 * SR))
tail = tail / peak * 0.8


def write(c, name):
    sf.write(f'{OUT}/{name}.wav', c, SR, subtype='PCM_16')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{OUT}/{name}.wav', '-ac', '1', '-c:a', 'libopus', '-b:a', '56k', f'{OUT}/{name}.ogg'], check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{OUT}/{name}.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '56k', '-movflags', '+faststart', f'{OUT}/{name}.m4a'], check=True)
    os.remove(f'{OUT}/{name}.wav')


write(body, 'chain-1')
write(tail, 'chain-tail-1')
