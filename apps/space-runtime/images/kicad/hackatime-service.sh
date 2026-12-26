#!/usr/bin/with-contenv bash
RUNTIME="${XDG_RUNTIME_DIR:-/config/.XDG}"
until [ -S "$RUNTIME/wayland-0" ]; do sleep 2; done
exec s6-setuidgid abc env HOME=/config XDG_RUNTIME_DIR="$RUNTIME" WAYLAND_DISPLAY=wayland-0 python3 -u /opt/kicad-hackatime/kicad_hackatime.py
