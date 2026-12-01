"""Tank sound layers from CC0 recordings of real tracked armour in raw/.
Run from the folder holding raw/ (see README.md). Writes out/vehicles/tank-{turbine,tracks,squeal}.{ogg,m4a}.

  turbine  the steady whine of an M1A1's gas turbine (adr1911, CC0), looped
  tracks   the clatter of a tank's tracks on the move (monosfera, CC0), looped
  squeal   the squealing of tracks and idlers on a pass-by of tanks (craigsmith, CC0), with the engine rumble and broadband
           noise taken out so only the tonal squeal is left, looped
"""
import glob, os, subprocess
import numpy as np, soundfile as sf, scipy.signal as ss
from scipy.ndimage import median_filter

SR = 48000
OUT = 'out/vehicles'
os.makedirs(OUT, exist_ok=True)


def load(i):
    x, sr = sf.read(glob.glob(f'raw/{i}.*')[0])
    x = x.mean(1) if x.ndim > 1 else x
    if sr != SR:
        x = ss.resample_poly(x, SR, sr)
    return x.astype(np.float64)


def hp(x, f):
    return ss.sosfilt(ss.butter(2, f, 'hp', fs=SR, output='sos'), x)


def lp(x, f):
    return ss.sosfilt(ss.butter(2, f, 'lp', fs=SR, output='sos'), x)


def loop(x, start, dur, xf=0.6):
    """dur seconds from start with the last xf seconds crossfaded (equal power) into the first, so it repeats without a seam."""
    a, n, f = int(start * SR), int(dur * SR), int(xf * SR)
    body = x[a:a + n].copy()
    tail = x[a + n:a + n + f]
    t = np.linspace(0, np.pi / 2, f)
    body[:f] = body[:f] * np.sin(t) + tail * np.cos(t)
    return body


def rms_to(x, db):
    y = x * 10 ** (db / 20) / (np.sqrt(np.mean(x ** 2)) + 1e-9)
    m = np.abs(y).max()
    return y if m < 0.95 else y * 0.95 / m


def write(x, name):
    p = f'{OUT}/{name}'
    sf.write(p + '.wav', x, SR, subtype='PCM_16')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', p + '.wav', '-ac', '1', '-c:a', 'libopus', '-b:a', '56k', p + '.ogg'], check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', p + '.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '56k', '-movflags', '+faststart', p + '.m4a'], check=True)
    os.remove(p + '.wav')


def tonal(x, lo=1200, hi=6000, rise_db=5.0):
    """Keeps only the narrow-band peaks (squeal) of x between lo and hi Hz: bins that stand rise_db over their neighbours."""
    f, t, Z = ss.stft(x, SR, nperseg=2048, noverlap=1536)
    mag = np.abs(Z)
    db = 20 * np.log10(mag + 1e-9)
    base = median_filter(db, size=(41, 1))
    gain = np.clip((db - base - rise_db) / 8, 0, 1)
    gain[(f < lo) | (f > hi)] = 0
    gain = median_filter(gain, size=(1, 3))
    _, y = ss.istft(Z * gain, SR, nperseg=2048, noverlap=1536)
    return y


# Turbine: the steady stretch after the spool-up.
turbine = hp(load(542582), 40)
write(rms_to(loop(turbine, 16.0, 6.4), -20), 'tank-turbine')

# Tracks: the dense clatter stretch of a tank ride, engine rumble rolled off so the clank carries.
tracks = hp(load(572294), 110)
write(rms_to(loop(tracks, 44.0, 8.8), -19), 'tank-tracks')

# Squeal: find the stretch of the pass-by with the most tonal energy and keep that.
pas = load(438120)
sq = tonal(pas)
win = int(6.4 * SR)
step = int(0.5 * SR)
best, at = -1, 0
for a in range(int(8 * SR), min(len(sq) - win - int(SR), int(70 * SR)), step):
    e = np.sqrt(np.mean(sq[a:a + win] ** 2))
    if e > best:
        best, at = e, a
print('squeal window starts at', round(at / SR, 1), 's')
write(rms_to(loop(sq, at / SR, 5.6), -24), 'tank-squeal')
