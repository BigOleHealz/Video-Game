"""Sawgrass Island's daytime marsh loop (ambience/marsh-day) from kvgarlic's CC0 swamp soundscape (Freesound 348570).

Run from the sfx-build working folder after `fetch.py 348570`: high-passes the wind and distant rumble out, takes 50 s,
folds the last 4 s over the first with an equal-power crossfade so it loops without a seam, levels it, and encodes it.
"""
import subprocess
import numpy as np
import soundfile as sf
from scipy import signal

x, sr = sf.read('raw/348570.flac')
b, a = signal.butter(4, 140 / (sr / 2), 'high')
x = signal.filtfilt(b, a, x)[int(20 * sr):int(70 * sr)]
fade = int(4 * sr)
head, body = x[:fade], x[fade:].copy()
w = np.linspace(0, 1, fade)
body[-fade:] = body[-fade:] * np.sqrt(1 - w) + head * np.sqrt(w)
y = np.clip(body / np.sqrt(np.mean(body ** 2)) * 10 ** (-26 / 20), -0.98, 0.98)
sf.write('marsh-day.wav', y, sr)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', 'marsh-day.wav', '-ac', '1', '-c:a', 'libopus', '-b:a', '32k', 'out/ambience/marsh-day.ogg'], check=True)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', 'marsh-day.wav', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '40k', '-movflags', '+faststart', 'out/ambience/marsh-day.m4a'], check=True)
