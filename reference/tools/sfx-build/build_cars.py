"""Car sounds for issue 1075: per-model engine idles and on-load runs, horns, and the crash, scrape, glass and gravel
layers. Every source is CC0 from the LAION Freesound mirror (fetch with fetch.py and the ids below). Output goes to
out/ (copy to assets/audio/sfx). See assets/audio/sfx/CREDITS.md for what each file is and where it came from.

    fetch.py 386793 113201 119449 113205 162509 481726 331542 450821 66585 251662 340607 575283 173576 346301 438335
"""
import numpy as np, soundfile as sf, subprocess, os
from scipy.signal import butter, sosfilt

os.makedirs('out/vehicles', exist_ok=True); os.makedirs('out/impacts', exist_ok=True)

def hp(x, sr, f): return sosfilt(butter(4, f, 'hp', fs=sr, output='sos'), x)
def lp(x, sr, f): return sosfilt(butter(4, f, 'lp', fs=sr, output='sos'), x)
def level(x, db):  # RMS level, dBFS
    r = np.sqrt((x ** 2).mean()); return x * 10 ** (db / 20) / r

def loop(x, sr, fade):
    """Seamless loop: the last `fade` seconds crossfade (equal power) into the start."""
    n = int(fade * sr); t = np.linspace(0, np.pi / 2, n)
    mix = x[-n:] * np.cos(t) + x[:n] * np.sin(t)
    return np.concatenate([mix, x[n:-n]])

def shot(x, sr, fade_in=0.004, fade_out=0.15):
    """A one-shot: a click-free start and a faded tail."""
    x = x.copy(); a = int(fade_in * sr); b = int(fade_out * sr)
    x[:a] *= np.linspace(0, 1, a); x[-b:] *= np.linspace(1, 0, b) ** 2
    return x

def write(x, sr, path, peak=0.9, kbps=56):
    x = x / max(1e-9, np.abs(x).max()) * peak if np.abs(x).max() > peak else x
    sf.write('tmp.wav', x.astype(np.float32), sr)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', 'tmp.wav', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', f'{kbps}k', path + '.ogg'], check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', 'tmp.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', f'{kbps}k', '-movflags', '+faststart', path + '.m4a'], check=True)

def read(fid, a=None, b=None):
    x, sr = sf.read(f'raw/{fid}.flac')
    if x.ndim > 1: x = x.mean(1)
    if a is not None: x = x[int(a * sr):int(b * sr)]
    return x, sr

# Engine idles, one per engine family; each a steady stretch of a real idle, high-passed under the firing note and looped.
# The firing note each was recorded at (Hz) is in client/src/audio/car-voices.ts, which pitches them by the revs.
for name, fid, a, b, hpf in [
    ('engine-idle-four', 386793, 0.3, 7.3, 22),    # a small four-cylinder at about 850 rpm (sedan, SUV)
    ('engine-idle-v8', 113201, 2.0, 9.0, 25),      # Jaguar XK's 4.0 V8: a smooth burble (police, taxi, supercar)
    ('engine-idle-muscle', 119449, 2.0, 9.0, 18),  # 1985 Mustang 5.0: a lumpy V8 (pickup)
    ('engine-idle-sport', 113205, 32.0, 39.0, 22), # Lotus Elise: a light, tight four (sport coupe)
]:
    x, sr = read(fid, a, b)
    write(level(loop(hp(x, sr, hpf), sr, 0.8), -17), sr, f'out/vehicles/{name}')

# On-load runs: an engine holding revs against a load (a dynamometer, and a car at a steady fast pace), so pressing the
# throttle sounds like work, not a free rev.
x, sr = read(162509, 0.2, 4.6)   # Mercedes-Benz six on a chassis dyno, steady load
write(level(loop(hp(x, sr, 30), sr, 0.6), -17), sr, 'out/vehicles/engine-run-six')
x, sr = read(481726, 10.5, 17.5)  # a fast car's engine held constant (V8), band-limited optical source: lift the top a little
x = hp(x, sr, 35); x = x + 0.6 * hp(x, sr, 1500)
write(level(loop(x, sr, 0.8), -17), sr, 'out/vehicles/engine-run-v8')

# Horns: the steady note of each, looped; the client starts and stops it like a horn relay.
for name, fid, a, b in [('horn-car', 331542, 4.40, 4.95), ('horn-truck', 450821, 1.00, 1.85), ('horn-compact', 66585, 0.10, 0.32)]:
    x, sr = read(fid, a, b)
    write(level(loop(hp(x, sr, 120), sr, 0.06), -15), sr, f'out/vehicles/{name}', kbps=48)

# Tyres on gravel or dirt: a steady 8 s of a car rolling down a gravel road, looped.
x, sr = read(251662, 4.0, 12.0)
write(level(loop(hp(x, sr, 60), sr, 1.0), -18), sr, 'out/vehicles/tyre-gravel', kbps=48)

# A side-swipe: a steel disc scraped along concrete, a one-shot.
x, sr = read(340607, 0.42, 2.6)
write(shot(hp(x, sr, 150), sr, 0.01, 0.4), sr, 'out/impacts/car-scrape-1', kbps=48)
x, sr = read(340499, 0.10, 1.10)
write(shot(hp(x, sr, 150), sr, 0.005, 0.3), sr, 'out/impacts/car-scrape-2', kbps=48)

# A car's windows going in a hard hit: window panes smashed (TRP's takes and gevaroy's).
for i, (fid, a, b) in enumerate([(575283, 0.05, 0.75), (575283, 2.55, 3.55), (575283, 8.15, 9.35), (173576, 0.0, 1.4)], 1):
    x, sr = read(fid, a, b)
    write(shot(hp(x, sr, 300), sr, 0.002, 0.25), sr, f'out/impacts/car-glass-{i}', kbps=48)

# Heavier crashes to sit beside the three qubodup takes: a real car crash, and a truck into a car.
for i, (fid, a, b) in enumerate([(346301, 3.55, 6.0), (438335, 1.08, 2.9)], 4):
    x, sr = read(fid, a, b)
    write(shot(hp(x, sr, 40), sr, 0.002, 0.4), sr, f'out/vehicles/crash-{i}')
print('built')
