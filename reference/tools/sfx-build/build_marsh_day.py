"""Daytime marsh ambience (ambience/marsh-day) from CC0 'SummerMorningSwampSoundscapeJune2016' by kvgarlic (freesound 348570).
Run from the folder holding raw/ (see README.md). A 16 s seamless loop from the steady stretch (30 to 49 s), high-passed at 60 Hz,
level-matched to the night loop it replaces. Writes out/ambience/marsh-day.{ogg,m4a}."""
import glob, os, subprocess
import numpy as np, soundfile as sf, scipy.signal as ss
SR = 48000
x, sr = sf.read(glob.glob('raw/348570.*')[0]); x = x.mean(1) if x.ndim > 1 else x
x = ss.resample_poly(x, SR, sr) if sr != SR else x
x = ss.sosfilt(ss.butter(2, 60, 'hp', fs=SR, output='sos'), x)
a, n, f = 30 * SR, 16 * SR, int(3 * SR)
body = x[a:a + n].copy(); tail = x[a + n:a + n + f]
t = np.linspace(0, np.pi / 2, f)
body[:f] = body[:f] * np.sin(t) + tail * np.cos(t)
ref, rsr = sf.read('NIGHT.wav'); ref = ref.mean(1) if ref.ndim > 1 else ref
y = body * np.sqrt(np.mean(ref ** 2)) / np.sqrt(np.mean(body ** 2))
y *= min(1, 0.95 / np.abs(y).max())
os.makedirs('out/ambience', exist_ok=True)
p = 'out/ambience/marsh-day'
sf.write(p + '.wav', y, SR, subtype='PCM_16')
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', p + '.wav', '-ac', '1', '-c:a', 'libopus', '-b:a', '48k', p + '.ogg'], check=True)
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', p + '.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '48k', '-movflags', '+faststart', p + '.m4a'], check=True)
os.remove(p + '.wav')
