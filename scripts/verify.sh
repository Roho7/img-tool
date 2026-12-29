#!/bin/sh
set -u
photo=${1:?usage: scripts/verify.sh PHOTO [IMG_BINARY]}
img=${2:-build/img}
out=out/verify
rm -rf "$out"
mkdir -p "$out"
failures=0

expect() {
    name=$1 want=$2
    shift 2
    json=$("$img" "$photo" -o "$out/$name" "$@")
    status=$?
    if [ "$want" = refuse ]; then
        code=$(printf '%s' "$json" | sed -n 's/.*"code":"\([a-z_]*\)".*/\1/p')
        if [ "$status" -ne 0 ] && [ ! -e "$out/$name" ]; then
            echo "ok   $name refused: $code (exit $status)"
        else
            echo "FAIL $name should have been refused: $json"
            failures=$((failures + 1))
        fi
        return
    fi
    seen=$(magick identify -format '%wx%h' "$out/$name[0]" 2>/dev/null || "$img" info "$out/$name" | sed -n 's/.*"width":\([0-9]*\),"height":\([0-9]*\).*/\1x\2/p')
    ms=$(printf '%s' "$json" | sed -n 's/.*"ms":\([0-9]*\).*/\1/p')
    if [ "$status" -eq 0 ] && [ "$seen" = "$want" ]; then
        echo "ok   $name $seen ${ms}ms"
    else
        echo "FAIL $name wanted $want, file is '$seen': $json"
        failures=$((failures + 1))
    fi
}

full=$("$img" info "$photo" | sed -n 's/.*"width":\([0-9]*\),"height":\([0-9]*\).*/\1x\2/p')
echo "photo is $full"

expect cut.png "$full" --remove-bg
expect cut.webp "$full" --remove-bg
expect plain.jpg "$full"
expect plain.tiff "$full"
expect plain.bmp "$full"
expect plain.qoi "$full"
expect plain.tga "$full"
expect plain.ppm "$full"
expect plain.webp "$full"
expect plain.heic "$full"
expect plain.avif "$full"
expect plain.gif refuse
expect w800.png 800x600 --width 800
expect cover.png 512x512 --width 512 --height 512 --fit cover
expect contain.png 512x384 --width 512 --height 512
expect stretch.png 512x512 --width 512 --height 512 --fit stretch
expect crop.png 4601x3205 --crop-top 100 --crop-bottom 10% --crop-left 5% --crop-right 50
expect chain.webp 600x600 --crop-top 100 --crop-bottom 10% --crop-left 5% --crop-right 50 --remove-bg --width 600 --height 600 --fit cover
expect chain.jpg 640x446 --crop-top 100 --crop-bottom 10% --crop-left 5% --crop-right 50 --remove-bg --width 640 --quality 80 --background 202040
expect overcrop.png refuse --crop-left 60% --crop-right 60%

[ "$failures" -eq 0 ] && echo "all runs passed" || echo "$failures run(s) failed"
exit "$failures"
