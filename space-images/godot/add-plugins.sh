#!/bin/sh
add() {
  ENTRY="res://addons/$2/plugin.cfg"
  SRC="/opt/godot/addons/$2"
  if [ ! -f "$1/addons/$2/plugin.cfg" ]; then
    mkdir -p "$1/addons" && cp -r "$SRC" "$1/addons/" || return 1
  elif [ "$2" = spaces_uploads ] && ! { cmp -s "$SRC/plugin.gd" "$1/addons/$2/plugin.gd" && cmp -s "$SRC/plugin.cfg" "$1/addons/$2/plugin.cfg"; }; then
    cp "$SRC/plugin.gd" "$SRC/plugin.cfg" "$1/addons/$2/" || return 1
  fi
  grep -qF "$ENTRY" "$1/project.godot" && return 1
  awk -v entry="\"$ENTRY\"" '
    /^\[/ { if (section && !done) { print "enabled=PackedStringArray(" entry ")"; print ""; done = 1 } section = ($0 == "[editor_plugins]") }
    section && !done && /^enabled=PackedStringArray\(/ { sub(/\)[ \t]*$/, ""); print $0 (/\($/ ? "" : ", ") entry ")"; done = 1; next }
    { print }
    END { if (!done) { if (!section) { print ""; print "[editor_plugins]"; print "" } print "enabled=PackedStringArray(" entry ")" } }
  ' "$1/project.godot" > "$1/.project.godot.spaces" && mv "$1/.project.godot.spaces" "$1/project.godot"
}
has_key() { grep -Eq '^[[:space:]]*api_key[[:space:]]*=[[:space:]]*[^[:space:]]' "$HOME/.wakatime.cfg" 2>/dev/null; }
drop() {
  ENTRY="res://addons/$2/plugin.cfg"
  grep -qF "\"$ENTRY\"" "$1/project.godot" || return 1
  sed -e "s#\"$ENTRY\", ##; s#, \"$ENTRY\"##; s#\"$ENTRY\"##" "$1/project.godot" > "$1/.project.godot.spaces" && mv "$1/.project.godot.spaces" "$1/project.godot"
}
enable() {
  changed=1
  if has_key; then
    add "$1" godot_super-wakatime && changed=0
  else
    drop "$1" godot_super-wakatime && changed=0
  fi
  add "$1" spaces_uploads && changed=0
  return $changed
}
while true; do
  for pid in $(pgrep -f "^/opt/godot/godot.* --path "); do
    dir=$(tr "\000" "\n" < /proc/$pid/cmdline | grep -A1 -x -- --path | tail -n 1)
    [ -f "$dir/project.godot" ] || continue
    if enable "$dir"; then
      age=$(ps -o etimes= -p "$pid" | tr -d " ")
      if [ "${age:-99}" -lt 20 ]; then echo "$dir" > /tmp/godot-reopen; kill "$pid"; fi
    fi
  done
  find "$HOME" -maxdepth 4 -name ".*" -prune -o -name project.godot -print 2>/dev/null | while read -r file; do enable "$(dirname "$file")"; done
  sleep 1
done
