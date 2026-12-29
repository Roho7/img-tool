# img

`img` crops an image, cuts out its subject, resizes it and converts its format, in one call that prints one JSON object. It is written in [Blood](https://github.com/anomalyco/blood) and runs on macOS 15+ (arm64) only, because background removal and HEIC/AVIF use Apple Vision and ImageIO.

## Install

```sh
export PATH="$HOME/.blood/bin:$PATH"   # Blood 0.0.26
make install                            # builds build/img and copies it to ~/.local/bin/img
```

Put `~/.local/bin` on your `PATH`, or call `~/.local/bin/img` directly.

## Commands

```sh
img info <input>
img <input> -o <output> [flags]
```

Both print exactly one JSON object and a newline on stdout. Nothing else is printed, except by `--help`. To read a file literally named `info`, write `img ./info -o out.png`.

### `img info <input>`

```json
{"ok":true,"path":"photo.png","format":"png","width":4896,"height":3672,"has_alpha":false,"bytes":17790358}
```

`width` and `height` are what the pipeline will see, so they are swapped for a photo whose EXIF orientation turns it sideways.

### `img <input> -o <output> [flags]`

```json
{"ok":true,"input":"photo.png","output":"out/cut.webp","format":"webp","width":600,"height":600,"ops":["crop","remove_bg","resize"],"ms":249}
```

`width` and `height` are the written image's size. `ops` lists the requested operations in the order they ran. `ms` is the time inside the process. Missing directories in the output path are created.

| Flag | Value | Effect |
|---|---|---|
| `-o`, `--output` | path | Required. The extension picks the format unless `--format` is given. |
| `--crop-top`, `--crop-bottom`, `--crop-left`, `--crop-right` | `120` or `10%` | Remove that many pixels from that edge. A percent is of that edge's own dimension (height for top and bottom, width for left and right), up to `100%`, with at most two decimals. The crop must leave at least 1 px in each dimension. |
| `--remove-bg` | none | Keep the foreground subject and make everything else transparent. Soft edge pixels take the subject's color, so no halo of the old background shows. |
| `--width`, `--height` | `1` to `65535` | Output size in pixels. With only one, the other follows the aspect ratio. |
| `--fit` | `stretch`, `contain`, `cover` | Only with both `--width` and `--height`. `contain` (default) fits inside the box with the aspect ratio kept, so one side can come out smaller than asked. `cover` fills the box exactly and crops the overflow evenly from both sides. `stretch` gives exactly the box and distorts. All three can upscale. |
| `--format` | a name or extension from the table below | Output format, overriding the `-o` extension. |
| `--quality` | `1` to `100` | For `jpeg`, `heic` and `avif`. Default `90`. Other formats are lossless and ignore it. |
| `--background` | `RRGGBB` | Color put behind transparent pixels when the output format has no alpha (`jpeg`, `ppm`). Default `ffffff`. |
| `--timings` | none | Adds `"timings":{"read":..,"decode":..,"crop":..,"remove_bg":..,"resize":..,"encode":..,"write":..}` in milliseconds. |

### The order is fixed

Flag order does not matter. Every run does these steps in this order, skipping the ones not asked for:

1. Decode the input.
2. Crop.
3. Remove the background.
4. Resize.
5. Flatten onto `--background`, only when the output format has no alpha.
6. Encode and write.

So crop amounts are measured on the input, the subject is found in the cropped image, and `--width`/`--height` are the final size.

## Failures

A failure prints this shape and exits non-zero. Exit `2` is a bad command line (`usage`). Exit `1` is everything else. The message names the bad value and what to do about it.

```json
{"ok":false,"error":{"code":"crop_out_of_bounds","message":"--crop-left (2938 px) plus --crop-right (2938 px) leaves nothing of the 4896 px width. Crop less than 4896 px in total across the two."}}
```

| Code | Meaning |
|---|---|
| `usage` | Unknown flag, missing `-o`, a value that does not parse, or an output format that cannot be told. |
| `read_failed` | The input path is missing or unreadable. |
| `unsupported_format` | The input is not an image `img` can read. |
| `decode_failed` | The input is damaged, cut short, or over 67,108,864 pixels. |
| `crop_out_of_bounds` | The crop leaves less than 1 px. |
| `no_subject` | `--remove-bg` found no foreground subject. |
| `remove_bg_failed` | Apple Vision returned an error. |
| `resize_failed` | The requested size is over 67,108,864 pixels. |
| `encode_failed` | The format cannot hold the image, for example `gif` with more than 256 colors or partial transparency. |
| `write_failed` | The output path cannot be written. |

## Formats

| Name | Extensions | Read | Write | Alpha | Notes |
|---|---|---|---|---|---|
| `png` | `.png` | yes | yes | yes | |
| `jpeg` | `.jpg` `.jpeg` `.jpe` | yes | yes | no | Written as baseline 4:4:4. |
| `webp` | `.webp` | yes | yes | yes | Written lossless, at most 16384 px per side. |
| `gif` | `.gif` | yes | yes | yes | Reads the first frame. Writing refuses more than 256 colors or partial transparency. There is no quantizer, so photos must go to `png` or `webp`. |
| `bmp` | `.bmp` | yes | yes | yes | |
| `tiff` | `.tif` `.tiff` | yes | yes | yes | Written 8-bit with Deflate. |
| `tga` | `.tga` | yes | yes | yes | |
| `qoi` | `.qoi` | yes | yes | yes | |
| `ppm` | `.ppm` | yes | yes | no | Written as binary P6. |
| `heic` | `.heic` `.heif` | yes | yes | yes | Through ImageIO. |
| `avif` | `.avif` | yes | yes | yes | Through ImageIO. |
| `jp2`, `psd`, `icns`, `jxl` | | yes | no | | Through ImageIO. |

Blood's own decoders read the first nine formats. Anything they report as unsupported goes to macOS ImageIO, which may open more types than the four listed (camera raw, OpenEXR and others). Only the ones in this table were round-tripped. A photo with an EXIF orientation other than upright is also decoded by ImageIO, which applies the rotation. Color profiles are not converted by the Blood decoders.

## Examples

```sh
# Cut the subject out of a photo and keep the transparency.
img photo.jpg -o cut.png --remove-bg

# A 512x512 thumbnail that fills the square, as a JPEG at quality 80.
img photo.png -o thumb.jpg --width 512 --height 512 --fit cover --quality 80

# Trim 100 px off the top and 10% off the bottom, cut out the subject, then shrink to 600 px wide.
img photo.heic -o out/hero.webp --crop-top 100 --crop-bottom 10% --remove-bg --width 600
```

## Speed

Best of three on an M5 Mac with a 4896x3672 PNG photo, in-process milliseconds from `scripts/bench.sh`:

| Run | Total | Where it goes |
|---|---|---|
| `--width 800` to PNG | 109 | decode 50, resize 40 |
| `--remove-bg` to WebP | 347 | decode 50, mask 158, encode 121 |
| `--remove-bg` to PNG | 584 | decode 50, mask 160, encode 356 |
| to JPEG | 115 | decode 49, encode 54 |
| crop, `--remove-bg`, cover 600x600 to WebP | 249 | decode 51, mask 155, resize 29 |

Full-size PNG encoding is the slowest step. Blood 0.0.26's `image.png_encode` has no compression setting, so write `webp` when a full-size lossless file is needed fast.
