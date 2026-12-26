#!/bin/sh
new=""
IFS=:
for lib in $LD_PRELOAD; do case "$lib" in *libudev*) ;; *) new="${new:+$new:}$lib" ;; esac; done
unset IFS
export LD_PRELOAD="$new"
export RENPY_EDIT_PY=/opt/renpy/codium.edit.py
export RENPY_SKIP_SPLASHSCREEN=1
mkdir -p "$HOME/projects" "$HOME/.wakatime"
ln -sf /opt/wakatime/wakatime-cli-linux-amd64 "$HOME/.wakatime/wakatime-cli-linux-amd64"
/opt/renpy/sdk/renpy.sh /opt/renpy/sdk/launcher spaces_setup "$HOME/projects" >/tmp/renpy-projects.log 2>&1 || true
/opt/renpy/move-uploads &
( for ext in hackatime.hackatime-time-tracker LuqueDaniel.languague-renpy; do codium --list-extensions 2>/dev/null | grep -qix "$ext" || codium --install-extension "$ext" >>/tmp/renpy-extensions.log 2>&1; done ) &
while true; do
  /opt/renpy/sdk/renpy.sh
  sleep 1
done
