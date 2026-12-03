"""Beach volleyball sounds from CC0 Freesound recordings (fetch with
fetch.py 497963 497968 379337 543699 538422 218318 400590 484513):
497963 "08 Volleyball ball-3" and 497968 "09 Volleyball outdoor hit-2" by 16HPanskaResatko_Matej, 379337 "Volleyball" by
13FPanska_Marval_Lukas -> ball touches; 543699 "Heavy sand impacts" by 200221-WeanBekker -> the ball into the sand;
538422 "Referee whistle sound" by Rosa-Orenes256 and 218318 "Referee whistle blow, gymnasium" by SpliceSound -> whistles;
400590 "Small crowd cheering" by misjoc and 484513 "small group applauding" by neilraouf -> the crowd.
Output goes to out/volley (copy to assets/audio/sfx/volley)."""
import numpy as np, soundfile as sf, subprocess, os
from scipy.signal import butter, sosfilt

os.makedirs('out/volley', exist_ok=True)

def hp(x, sr, f): return sosfilt(butter(4, f, 'hp', fs=sr, output='sos'), x)
def mono(x): return x.mean(1) if x.ndim > 1 else x

def write(x, sr, path, peak=0.9):
    x = x / max(1e-9, np.abs(x).max()) * peak
    sf.write('tmp.wav', x.astype(np.float32), sr)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', 'tmp.wav', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '56k', path + '.ogg'], check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', 'tmp.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '56k', '-movflags', '+faststart', path + '.m4a'], check=True)

def take(file, at, length, low=80, lead=0.01, fade=0.06, fade_in=0.0):
    x, sr = sf.read(f'raw/{file}.flac'); x = mono(x)
    seg = hp(x[int((at - lead) * sr):int((at - lead + length) * sr)], sr, low)
    f = int(fade * sr); seg[-f:] *= np.linspace(1, 0, f) ** 2
    if fade_in: n = int(fade_in * sr); seg[:n] *= np.linspace(0, 1, n)
    return seg, sr

# Touches, each from just before its onset: soft and dark for the bump, a slap for the set, bright and hard for the
# serve and the spike, a flat smack for the block.
touches = {
    'bump-1': ('497963', 2.59), 'bump-2': ('497968', 4.15),
    'set-1': ('379337', 3.13), 'set-2': ('379337', 1.31),
    'serve-1': ('497968', 1.94), 'serve-2': ('379337', 2.87),
    'spike-1': ('497963', 9.64), 'spike-2': ('497963', 2.20),
    'block-1': ('379337', 4.00),
}
for name, (file, at) in touches.items(): write(*take(file, at, 0.32), f'out/volley/{name}')
# The ball into the sand: three heavy thuds.
for i, at in enumerate([6.08, 9.68, 17.81], 1): write(*take('543699', at, 0.45, low=40), f'out/volley/sand-{i}', peak=0.8)
# The referee: a short blast at each point; the long gymnasium blast for the end of a game.
write(*take('538422', 0.0, 0.54, low=300, lead=0.0, fade=0.05), 'out/volley/whistle-1', peak=0.7)
write(*take('218318', 0.0, 3.3, low=300, lead=0.0, fade=0.4), 'out/volley/whistle-long-1', peak=0.7)
# The crowd: a cheer for a big point, applause for the rest.
write(*take('400590', 0.9, 3.6, low=120, lead=0.0, fade=0.9, fade_in=0.08), 'out/volley/cheer-1', peak=0.8)
write(*take('484513', 2.0, 4.0, low=150, lead=0.0, fade=1.0, fade_in=0.1), 'out/volley/clap-1', peak=0.8)
print('built')
