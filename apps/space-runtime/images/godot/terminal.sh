#!/bin/sh
dir=${1:-$HOME}
[ -d "$dir" ] || dir=$HOME
pkill -x xterm
exec xterm -title Terminal -fa Monospace -fs 12 -geometry 110x32 -bg '#1d1f21' -fg '#e0e0e0' -e tmux new-session -A -s main -c "$dir"
