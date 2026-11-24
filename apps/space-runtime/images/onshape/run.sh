#!/bin/sh
mkdir -p "$HOME/Downloads"
while true; do
  rm -f "$HOME/.config/chromium/SingletonLock" "$HOME/.config/chromium/SingletonSocket" "$HOME/.config/chromium/SingletonCookie"
  chromium --no-sandbox --test-type --no-first-run --no-default-browser-check --password-store=basic --start-maximized --ignore-gpu-blocklist --enable-unsafe-swiftshader https://cad.onshape.com
  sleep 1
done
