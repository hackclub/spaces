#!/bin/sh
DROP=/config
SINCE=/tmp/renpy-uploads-since
touch "$SINCE"
while true; do
  sleep 3
  project=$(cat /tmp/renpy-active-project 2>/dev/null)
  case "$project" in /config/?*) ;; *) continue ;; esac
  [ -d "$project/game" ] || continue
  for file in "$DROP"/*; do
    [ -f "$file" ] && [ "$file" -nt "$SINCE" ] || continue
    [ $(( $(date +%s) - $(stat -c %Y "$file") )) -ge 3 ] || continue
    name=$(basename "$file")
    case "$name" in *.*) base=${name%.*}; ext=.${name##*.} ;; *) continue ;; esac
    case "$(printf '%s' "$ext" | tr 'A-Z' 'a-z')" in
      .png|.jpg|.jpeg|.webp|.avif|.gif|.svg|.bmp) dir="$project/game/images" ;;
      .ogg|.opus|.mp3|.wav|.flac|.m4a) dir="$project/game/audio" ;;
      .webm|.mkv|.mp4|.ogv|.avi|.ttf|.otf|.rpy) dir="$project/game" ;;
      *) continue ;;
    esac
    mkdir -p "$dir" || continue
    dest="$dir/$name"
    n=1
    while [ -e "$dest" ]; do dest="$dir/$base-$n$ext"; n=$((n + 1)); done
    mv "$file" "$dest"
  done
done
