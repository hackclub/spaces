#!/bin/sh
new=""
IFS=:
for lib in $LD_PRELOAD; do case "$lib" in *libudev*) ;; *) new="${new:+$new:}$lib" ;; esac; done
unset IFS
export LD_PRELOAD="$new"
mkdir -p "$HOME/.wakatime"
ln -sf /opt/wakatime/wakatime-cli-linux-amd64 "$HOME/.wakatime/wakatime-cli-linux-amd64"
/opt/godot/move-uploads &
/opt/godot/add-plugins &
while true; do
  if [ -f /tmp/godot-reopen ]; then
    dir=$(cat /tmp/godot-reopen)
    rm -f /tmp/godot-reopen
    /opt/godot/godot --rendering-driver opengl3 --accessibility disabled --single-window --path "$dir" --editor
  else
    /opt/godot/godot --rendering-driver opengl3 --accessibility disabled --single-window --project-manager
  fi
  while pgrep -f "^/opt/godot/godot" >/dev/null; do sleep 2; done
done
