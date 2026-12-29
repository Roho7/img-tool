# img-tool

`img` is a macOS image CLI for agents, written in Blood 0.0.26. `README.md` is the user contract: flags, JSON shapes, error codes and the format table. Change it in the same commit as the behavior.

## Commands

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test                       # inner loop
blood check && blood lint        # finish gate, both must be clean
make install                     # release build to build/img, copied to ~/.local/bin/img
scripts/verify.sh PHOTO          # real runs on a photo, sizes checked with `magick identify`
scripts/bench.sh PHOTO           # best-of-three timings per operation
blood pkg lock                   # after editing deps in package.blood
```

Write run outputs under `out/` (gitignored), never into the repo.

## Layout

- `job.blood` holds the CLI structs and `Job.parse`, the one place argv is validated.
- `format.blood` holds `Format` and `Format.row`, one row per format. Names, extensions and alpha support are read from it and nowhere else. A new format is a variant, a row, an entry in `FORMATS`, and an arm in `encode`.
- `geometry.blood` holds the pure crop and fit math.
- `pipeline.blood` holds `inspect`, `decode`, `crop`, `remove_background`, `resize`, `encode` and `transform`.
- `main.blood` holds file IO, JSON printing and exit codes.
- `native.blood` and `mac/native.m` hold the Vision and ImageIO bridge. Every C symbol must be listed in `package.blood` under `ffi.symbols`.

## Blood is not Rust

Read `~/.blood/toolchains/v0.0.26/share/skill/SKILL.md` first. These cost time here:

- `region` is a keyword. So are other plain words. A field or function with such a name fails with `syntax_error`.
- A package has one namespace of helpers, test files included. Two `priv fn refusal` in different `*_tests.blood` files fail with `duplicate_definition`.
- `fn(..)` field types cannot carry `fails` or `needs`, so a table of encoder functions does not compile. `encode` is an exhaustive `match` on `Format` instead.
- `main` lists the services it uses: `needs { std.sys.Fs, std.sys.Stdio, std.sys.Env }`. `std.sys.Host` demands every capability in `caps`.
- `try { .. } catch` only catches failures raised with `?` or `fail`. A bare call that can fail inside `try` is `unhandled_failure`.
- `catch { _ => default }` trips `lint[silent_catch]`. Turn the failure into an `Option` with `(try f()).ok()` and use `?` or `match`.
- `image.crop` and `image.resample_region` are in the upstream README on Blood's main branch but not in 0.0.26. `image.png_encode` takes no options. Check with `blood show --sig image.NAME` before using anything from the upstream README.
- ImageIO decodes a truncated file as far as it got. `inspect` and `decode` only fall back to it when Blood answers `Unsupported`, so damaged files still fail.
- zsh does not split `$var` into words. A loop that runs `img $args` passes one argument.
