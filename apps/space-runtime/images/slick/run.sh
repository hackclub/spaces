#!/bin/sh
mkdir -p "$HOME/Downloads"
if unshare --user --pid --net --fork true 2>/dev/null; then sandbox=; else sandbox='--no-sandbox --test-type'; fi
while true; do
  if [ -e "$HOME/.sign-out-browser" ]; then
    rm -rf "$HOME/.config/chromium" "$HOME/.cache/chromium" && rm -f "$HOME/.sign-out-browser"
  fi
  rm -f "$HOME/.config/chromium/SingletonLock" "$HOME/.config/chromium/SingletonSocket" "$HOME/.config/chromium/SingletonCookie"
  chromium --hide-crash-restore-bubble $sandbox --no-first-run --no-default-browser-check --password-store=basic --start-maximized --ignore-gpu-blocklist --enable-unsafe-swiftshader https://hackclub.slack.com
  sleep 1
done
