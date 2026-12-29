BLOOD ?= $(HOME)/.blood/bin/blood
BIN := build/img
PREFIX ?= $(HOME)/.local

.PHONY: build test check install clean

build:
	mkdir -p build
	$(BLOOD) build -o $(BIN)

test:
	$(BLOOD) test

check:
	$(BLOOD) check
	$(BLOOD) lint

install: build
	mkdir -p $(PREFIX)/bin
	install -m 755 $(BIN) $(PREFIX)/bin/img

clean:
	rm -rf build out
