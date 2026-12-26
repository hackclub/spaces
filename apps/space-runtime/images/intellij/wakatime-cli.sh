#!/bin/sh
[ "$*" = --version ] && echo "<local-build>" && exit 0
exec /opt/wakatime/wakatime-cli-linux-amd64 "$@"
