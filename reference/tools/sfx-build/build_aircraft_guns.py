"""Per-round clips for the Apache's M230 chain gun and the F-35B's cannon, from CC0 recordings in raw/.
Run from the folder holding raw/ (see README.md). Writes out/weapons/{chain,cannon}-N and -far-N as Opus + AAC."""
import os, subprocess
import numpy as np, soundfile as sf, scipy.signal as ss

SR = 48000
OUT = 'out/weapons'
os.makedirs(OUT, exist_ok=True)


def load(i):
    x, sr = sf.read(f'raw/{i}.flac')
    x = x.mean(1) if x.ndim > 1 else x
    assert sr == SR
    return x


def onsets(x, thr=0.3, gap=0.06):
    e = np.abs(ss.hilbert(x))
    k = int(SR * 0.002)
    e = np.convolve(e, np.ones(k) / k, 'same')
    pk, _ = ss.find_peaks(e, height=e.max() * thr, distance=int(SR * gap))
    return pk


def hp(x, f=45):
    return ss.sosfilt(ss.butter(2, f, 'hp', fs=SR, output='sos'), x)


def fade(x, a, b):
    x = x.copy()
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= np.linspace(1, 0, b)
    return x


def write(x, name, peak=0.7):
    x = x / (np.abs(x).max() + 1e-9) * peak
    sf.write(f'{OUT}/{name}.wav', x, SR, subtype='PCM_16')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{OUT}/{name}.wav', '-ac', '1', '-c:a', 'libopus', '-b:a', '56k', f'{OUT}/{name}.ogg'], check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{OUT}/{name}.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '56k', '-movflags', '+faststart', f'{OUT}/{name}.m4a'], check=True)
    os.remove(f'{OUT}/{name}.wav')


def lp(x, f):
    return ss.sosfilt(ss.butter(2, f, 'lp', fs=SR, output='sos'), x)


# M230: one clip per round, from each recorded round's onset to just before the next (about 100 ms at 600 rpm).
chain = []
for src in (67560, 67561, 67562, 67563):
    x = hp(load(src))
    on = onsets(x)
    for a, b in zip(on[2:-2], on[3:-1]):  # leave out the first and last rounds (spin-up, trailing tail)
        c = x[a - int(SR * 0.004):b - int(SR * 0.002)]
        chain.append(fade(c, int(SR * 0.002), int(SR * 0.004)))
# Keep 8 rounds of different character: spread by loudness rank so none is an outlier.
rms = np.array([np.sqrt(np.mean(c ** 2)) for c in chain])
order = np.argsort(rms)
pick = [chain[i] for i in order[len(order) // 8:: len(order) // 10][:8]]
ref = np.median([np.abs(c).max() for c in pick])
for k, c in enumerate(pick, 1):
    write(c / np.abs(c).max() * min(1, np.abs(c).max() / ref), f'chain-{k}', 0.75)

# Far takes: a recorded 30 mm Mk 46 shot and a 25 mm LAV burst, each with its natural outdoor tail, dulled by distance.
x = hp(load(162258))
write(fade(lp(x, 2200), int(SR * 0.002), int(SR * 0.4)), 'chain-far-1', 0.75)
x = hp(load(162262))
on = onsets(x, 0.5, 0.3)
a = on[int(np.argmax([np.abs(x[i:i + 200]).max() for i in on]))] - int(SR * 0.004)
write(fade(lp(x[a:a + int(SR * 1.4)], 2200), int(SR * 0.002), int(SR * 0.5)), 'chain-far-2', 0.75)

# F-35B cannon: slices of the steady M61A2 burst, 100 ms, overlapping fades so the 66 ms cadence stays a continuous brrrt.
x = hp(load(611449), 60)
seg = x[int(SR * 0.9):int(SR * 3.0)]
n = int(SR * 0.1)
rng = np.random.default_rng(7)
for k in range(1, 9):
    s = int(rng.integers(0, len(seg) - n))
    write(fade(seg[s:s + n], int(SR * 0.012), int(SR * 0.02)), f'cannon-{k}', 0.75)
tail = hp(load(611449), 60)[int(SR * 3.0):int(SR * 4.5)]
write(fade(lp(tail, 2500), int(SR * 0.002), int(SR * 0.5)), 'cannon-far-1', 0.75)
