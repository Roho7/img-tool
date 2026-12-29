#!/bin/sh
set -u
doc=${1:?usage: scripts/verify-edit.sh DOC_DIR [IMG_BINARY]}
img=${2:-build/img}
out=$PWD/out/verify-edit
rm -rf "$out"
mkdir -p "$out/editor/js"
cp -R "$doc" "$out/doc.ad"
printf '<!doctype html><title>stub</title>' > "$out/editor/index.html"
printf 'export {}' > "$out/editor/js/app.mjs"
failures=0

check() {
    name=$1 got=$2 want=$3
    if [ "$got" = "$want" ]; then echo "ok   $name: $got"; else echo "FAIL $name: got '$got', wanted '$want'"; failures=$((failures + 1)); fi
}
field() { sed -n "s/.*\"$1\":\"\\{0,1\\}\\([^\",}]*\\).*/\\1/p"; }
header() { curl -s -o /dev/null -D - "$1" | tr -d '\r' | sed -n "s/^$2: //p"; }
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

json=$("$img" render "$out/doc.ad" -o "$out/render.png" --scale 2)
check "render writes the size it reports" "$(magick identify -format '%wx%h' "$out/render.png")" "$(printf '%s' "$json" | field width)x$(printf '%s' "$json" | field height)"
"$img" render "$out/doc.ad" -o "$out/render.jpg" > /dev/null
check "render to jpg" "$(magick identify -format '%m' "$out/render.jpg")" JPEG

IMG_EDITOR_DIR=$out/editor "$img" edit "$out/doc.ad" --no-open --port 0 > "$out/start.json" &
pid=$!
sleep 1
url=$(field url < "$out/start.json")
check "startup line" "$(field ok < "$out/start.json")" true
check "GET /" "$(curl -s "$url")" "<!doctype html><title>stub</title>"
check "GET /editor/js/app.mjs type" "$(header "${url}editor/js/app.mjs" Content-Type)" "text/javascript; charset=utf-8"
check "GET /doc/index.html no-store" "$(header "${url}doc/index.html" Cache-Control)" no-store
font=$(cd "$out/doc.ad" && find . -name '*.ttf' | head -1 | sed 's|^\./||')
[ -n "$font" ] && check "GET /doc/$font type" "$(header "${url}doc/$font" Content-Type)" font/ttf
before=$(header "${url}api/doc" X-Doc-Version)
check "GET /api/doc body" "$(curl -s "${url}api/doc" | cmp -s - "$out/doc.ad/index.html" && echo same)" same
check "GET /api/version matches the header" "$(curl -s "${url}api/version")" "{\"version\":\"$before\"}"
sed 's/<\/main>/<p data-name="verify">verify<\/p><\/main>/' "$out/doc.ad/index.html" > "$out/new.html"
saved=$(curl -s -X PUT --data-binary "@$out/new.html" "${url}api/doc" | field version)
check "PUT /api/doc lands on disk" "$(cmp -s "$out/new.html" "$out/doc.ad/index.html" && echo same)" same
check "PUT changes the version" "$([ "$saved" != "$before" ] && echo changed)" changed
check "PUT version is the served one" "$(header "${url}api/doc" X-Doc-Version)" "$saved"
check "PUT leaves no temp file" "$(ls "$out/doc.ad" | grep -c -v -e '^index.html$' -e '^assets$')" 0
check "path escape refused" "$(status --path-as-is "${url}doc/../../etc/passwd")" 404
check "encoded path escape refused" "$(status --path-as-is "${url}doc/%2e%2e/%2e%2e/etc/passwd")" 404
check "wrong method" "$(status -X DELETE "${url}api/doc")" 405
exported=$(curl -s -X POST -d '{"scale":1,"format":"png"}' "${url}api/export")
check "POST /api/export writes its output" "$([ -s "$(printf '%s' "$exported" | field output)" ] && echo written)" written
check "export size" "$(magick identify -format '%w' "$out/doc.ad/export/doc.png")" "$(printf '%s' "$exported" | field width)"
start=$(date +%s)
while kill -0 $pid 2> /dev/null; do sleep 1; done
idle=$(($(date +%s) - start))
check "exits about 15 s after the last /api/version" "$([ "$idle" -ge 13 ] && [ "$idle" -le 18 ] && echo yes || echo "$idle s")" yes
echo "$failures failure(s)"
[ "$failures" -eq 0 ]
