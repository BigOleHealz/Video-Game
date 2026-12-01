"""Jet ski sounds from two CC0 Freesound recordings (fetch with fetch.py 36169 264483):
36169 jetski by sagetyrtle (steady engine, a harmonic stack on ~107 Hz) -> run, hard and idle loops;
264483 Water Splash 01 by aglinder -> four splash one-shots. Output goes to out/ (copy to assets/audio/sfx)."""
import numpy as np, soundfile as sf, subprocess, os
from scipy.signal import butter, sosfilt, resample_poly

os.makedirs('out/vehicles', exist_ok=True); os.makedirs('out/water', exist_ok=True)

def hp(x, sr, f): return sosfilt(butter(4, f, 'hp', fs=sr, output='sos'), x)
def lp(x, sr, f): return sosfilt(butter(4, f, 'lp', fs=sr, output='sos'), x)
def level(x, lufs_rms_db):  # RMS level, dBFS
    r = np.sqrt((x ** 2).mean()); return x * 10 ** (lufs_rms_db / 20) / r

def loop(x, sr, fade):
    """Seamless loop: the last `fade` seconds crossfade (equal power) into the start."""
    n = int(fade * sr); t = np.linspace(0, np.pi / 2, n)
    head, tail = x[:n], x[-n:]
    body = x[n:-n] if len(x) > 2 * n else x[:0]
    mix = tail * np.cos(t) + head * np.sin(t)
    # play order: [mix][rest...] so the loop point sits where tail meets its own continuation
    return np.concatenate([mix, x[n:-n]])

def write(x, sr, path, peak=0.9):
    x = x / max(1e-9, np.abs(x).max()) * peak if np.abs(x).max() > peak else x
    sf.write('tmp.wav', x.astype(np.float32), sr)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', 'tmp.wav', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '56k', path + '.ogg'], check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', 'tmp.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '56k', '-movflags', '+faststart', path + '.m4a'], check=True)

x, sr = sf.read('raw/36169.flac')
cut = lambda a, b: x[int(a * sr):int(b * sr)]
run = hp(cut(13.5, 29.0), sr, 30)
hard = hp(cut(77.4, 89.6), sr, 30)
write(level(loop(run, sr, 1.0), -17), sr, 'out/vehicles/jetski-run')
write(level(loop(hard, sr, 1.0), -17), sr, 'out/vehicles/jetski-hard')
# Idle: the same engine slowed to about half speed (a lazy burble near 55 Hz) and rolled off.
idle = resample_poly(run, 2, 1)  # half speed, an octave down
idle = lp(hp(idle, sr, 25), sr, 1400)
write(level(loop(idle[: int(14 * sr)], sr, 1.0), -17), sr, 'out/vehicles/jetski-idle')

s, sr2 = sf.read('raw/264483.flac')
# Each splash starts at an onset; take 1.6 s from just before it, fading the tail out.
for i, (start, length) in enumerate([(4.0, 1.6), (9.0, 1.4), (13.0, 1.8), (16.0, 1.5)], 1):
    seg = s[int((start - 0.02) * sr2):int((start - 0.02 + length) * sr2)]
    seg = hp(seg, sr2, 90)
    seg = seg / np.abs(seg).max() * 0.85
    f = int(0.25 * sr2); seg[-f:] *= np.linspace(1, 0, f)
    write(seg, sr2, f'out/water/splash-{i}')
print('built')
