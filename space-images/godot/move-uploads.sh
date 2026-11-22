#!/bin/sh
DROP=/config
open_project() {
  for pid in $(pgrep -f "^/opt/godot/godot.* --path "); do
    dir=$(tr "\000" "\n" < /proc/$pid/cmdline | grep -A1 -x -- --path | tail -n 1)
    [ -f "$dir/project.godot" ] && { echo "$dir"; return; }
  done
}
while true; do
  sleep 3
  for file in "$DROP"/*; do
    [ -f "$file" ] || continue
    [ $(( $(date +%s) - $(stat -c %Y "$file") )) -ge 3 ] || continue
    project=$(open_project)
    [ -n "$project" ] || continue
    name=$(basename "$file")
    case "$name" in *.*) base=${name%.*}; ext=.${name##*.} ;; *) base=$name; ext= ;; esac
    dest="$project/$name"
    n=1
    while [ -e "$dest" ]; do dest="$project/$base-$n$ext"; n=$((n + 1)); done
    mv "$file" "$dest" && touch /tmp/godot-rescan
  done
done
