"""Apache chain gun rounds (weapons/chain-1..8) from the owner-supplied "gau8_vs_m61.mp3".
The mp3 holds three sounds: a GAU-8 burst (0-3.1 s), its long tail (3.1-9.4 s) and a loud M61 burst (9.5-16.8 s).
The third, the M61 burst, is used. Run from the folder holding raw/ with raw/user_gau8_vs_m61.wav
(ffmpeg -i gau8_vs_m61.mp3 -ac 1 -ar 48000 raw/user_gau8_vs_m61.wav). Same recipe as the F-35B cannon in
build_aircraft_guns.py: 100 ms slices of the steady burst, so the 10 rounds/s cadence stays a continuous brrrt."""
import os, subprocess
import numpy as np, soundfile as sf, scipy.signal as ss

SR = 48000
OUT = 'out/weapons'
os.makedirs(OUT, exist_ok=True)
x, sr = sf.read('raw/user_gau8_vs_m61.wav')
assert sr == SR
x = x.mean(1) if x.ndim > 1 else x
x = ss.sosfilt(ss.butter(2, 60, 'hp', fs=SR, output='sos'), x)
seg = x[int(SR * 10.6):int(SR * 16.4)]  # steady part of the third sound
n = int(SR * 0.1)
rng = np.random.default_rng(11)


def fade(c, a, b):
    c = c.copy(); c[:a] *= np.linspace(0, 1, a); c[-b:] *= np.linspace(1, 0, b); return c


for k in range(1, 9):
    s = int(rng.integers(0, len(seg) - n))
    c = fade(seg[s:s + n], int(SR * 0.012), int(SR * 0.02))
    c = c / (np.abs(c).max() + 1e-9) * 0.75
    sf.write(f'{OUT}/chain-{k}.wav', c, SR, subtype='PCM_16')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{OUT}/chain-{k}.wav', '-ac', '1', '-c:a', 'libopus', '-b:a', '56k', f'{OUT}/chain-{k}.ogg'], check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{OUT}/chain-{k}.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '56k', '-movflags', '+faststart', f'{OUT}/chain-{k}.m4a'], check=True)
    os.remove(f'{OUT}/chain-{k}.wav')
