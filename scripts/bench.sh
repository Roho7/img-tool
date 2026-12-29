#!/bin/sh
set -eu
photo=${1:?usage: scripts/bench.sh PHOTO [IMG_BINARY]}
img=${2:-build/img}
out=out/bench
mkdir -p "$out"

best() {
    name=$1
    shift
    for _ in 1 2 3; do
        start=$(python3 -c 'import time; print(time.time())')
        json=$("$img" "$photo" -o "$out/$name" --timings "$@")
        end=$(python3 -c 'import time; print(time.time())')
        printf '%s\t%s\t%s\n' "$start" "$end" "$json"
    done | python3 -c '
import json, sys
runs = []
for line in sys.stdin:
    start, end, body = line.rstrip("\n").split("\t")
    runs.append((float(end) - float(start), json.loads(body)))
wall, report = min(runs, key=lambda r: r[0])
stages = " ".join(f"{k}={v}" for k, v in report["timings"].items() if v)
inside = report["ms"]
print(f"{sys.argv[1]:<14} wall {wall * 1000:5.0f} ms  in-process {inside:4d} ms  {stages}")
' "$name"
}

best copy.png
best remove-bg.png --remove-bg
best remove-bg.webp --remove-bg
best to.jpg
best to.webp
best to.tiff
best to.bmp
best to.qoi
best to.heic
best to.avif
best w800.png --width 800
best cover512.png --width 512 --height 512 --fit cover
best crop.png --crop-top 100 --crop-bottom 10% --crop-left 5% --crop-right 50
best chain.webp --crop-top 100 --crop-bottom 10% --crop-left 5% --crop-right 50 --remove-bg --width 600 --height 600 --fit cover
