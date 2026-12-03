# Sound-effect build

Reproduces `public/audio/sfx/` from CC0 Freesound recordings. Run the scripts from an empty working folder with `tools/sfx-build` on `PYTHONPATH` (Python 3, `numpy scipy soundfile pyarrow requests`, and `ffmpeg` with libopus).

1. `scan.py` reads the title, tags, licence and id columns of the LAION Freesound mirror on Hugging Face (range requests, no audio) into `meta.jsonl`.
2. `fetch.py <freesound ids…>` downloads just those recordings into `raw/`.
3. `build_weapons.py`, `build_military_small_arms.py` (carbine and sidearm), `build_tank.py`, `build_impacts.py`, `build_steps.py`, `build_loops.py` and `build_volley.py` (beach volleyball's touches, sand, whistles and crowd) trim, split, loop, level and encode each take into `out/<category>/`.
4. Copy `out/*` to `public/audio/sfx/`, then run `manifest.py` from the repository root to rewrite `public/sound-manifest.js`.

Only CC0 recordings are used. List any new source in `public/audio/sfx/CREDITS.md`.

Safari fallback: after encoding, write an AAC copy next to every Opus file (the sound bank switches to these when Opus fails to decode):

    for f in $(find public/audio/sfx -name '*.ogg'); do ffmpeg -y -i "$f" -ac 1 -ar 44100 -c:a aac -b:a 56k -movflags +faststart "${f%.ogg}.m4a"; done
