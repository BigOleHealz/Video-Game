#!/usr/bin/env bash
# Encodes the frames render-flight.cjs wrote into the home screen's looping backdrop and its still.
# The frames are one full turn round the islands, so the clip loops as it is, graded cold and stormy.
# The cloud renders about a frame every 7 s, so the frames are 12 a second and are interpolated up to 24.
# Usage: tools/menu/encode-flight.sh <frames dir>   (writes assets/video/menu-flight.webm, .mp4 and .jpg)
set -euo pipefail
frames=$1
out=$(cd "$(dirname "$0")/../.." && pwd)/assets/video
seq=$(mktemp -d)
trap 'rm -rf "$seq"' EXIT
mapfile -t list < <(ls "$frames"/f*.png | sort)
n=0
for f in "${list[@]}"; do ln -s "$f" "$seq/$(printf %05d $n).png"; n=$((n + 1)); done
grade="eq=saturation=0.45:contrast=1.18:brightness=-0.13:gamma=0.82,colorbalance=bs=0.10:bm=0.06:rs=-0.05:rm=-0.03"
mkdir -p "$out"
ffmpeg -hide_banner -loglevel error -y -framerate 12 -i "$seq/%05d.png" -vf "minterpolate=fps=24:mi_mode=mci:mc_mode=aobmc:vsbmc=1,$grade,scale=1280:720:flags=lanczos,format=yuv420p" \
  -c:v libx264 -preset veryslow -crf 29 -profile:v high -level 4.0 -tune film -movflags +faststart -an "$out/menu-flight.mp4"
ffmpeg -hide_banner -loglevel error -y -framerate 12 -i "$seq/%05d.png" -vf "minterpolate=fps=24:mi_mode=mci:mc_mode=aobmc:vsbmc=1,$grade,scale=1280:720:flags=lanczos,format=yuv420p" \
  -c:v libvpx-vp9 -b:v 0 -crf 44 -row-mt 1 -deadline good -cpu-used 2 -an "$out/menu-flight.webm"
ffmpeg -hide_banner -loglevel error -y -i "${list[0]}" -vf "$grade,scale=1280:720:flags=lanczos" -q:v 5 "$out/menu-flight.jpg"
ls -la "$out"
