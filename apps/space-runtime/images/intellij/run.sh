#!/bin/sh
new=""
IFS=:
for lib in $LD_PRELOAD; do case "$lib" in *libudev*) ;; *) new="${new:+$new:}$lib" ;; esac; done
unset IFS
export LD_PRELOAD="$new"
APP=/opt/idea/app
DATA=$(sed -n 's/.*"dataDirectoryName": *"\([^"]*\)".*/\1/p' "$APP/product-info.json" | head -n 1)
CONFIG="$HOME/.config/JetBrains/$DATA"
PLUGINS="$HOME/.local/share/JetBrains/$DATA"
DISABLED="$CONFIG/disabled_plugins.txt"
PLUGIN=com.wakatime.intellij.plugin
export WAKATIME_CLI_LOCATION=/opt/idea/wakatime-cli
mkdir -p "$CONFIG/options" "$PLUGINS"
[ -f "$CONFIG/options/security.xml" ] || printf "%s\n" "<application>" "  <component name=\"PasswordSafe\">" "    <option name=\"PROVIDER\" value=\"KEEPASS\" />" "  </component>" "</application>" > "$CONFIG/options/security.xml"
[ -f "$CONFIG/options/ide.general.xml" ] || printf "%s\n" "<application>" "  <component name=\"GeneralSettings\">" "    <option name=\"autoSaveIfInactive\" value=\"true\" />" "    <option name=\"inactiveTimeout\" value=\"5\" />" "  </component>" "</application>" > "$CONFIG/options/ide.general.xml"
CONSENT="$HOME/.local/share/JetBrains/consentOptions/accepted"
[ -f "$CONSENT" ] || { mkdir -p "${CONSENT%/*}"; printf "rsch.send.usage.stat:1.1:0:%s000" "$(date +%s)" > "$CONSENT"; }
cmp -s /opt/idea/plugins/WakaTime.jar "$PLUGINS/WakaTime.jar" || cp /opt/idea/plugins/WakaTime.jar "$PLUGINS/WakaTime.jar"
has_key() { grep -Eq '^[[:space:]]*api_key[[:space:]]*=[[:space:]]*[^[:space:]]' "$HOME/.wakatime.cfg" 2>/dev/null; }
while true; do
  if has_key; then
    [ ! -f "$DISABLED" ] || { grep -vxF "$PLUGIN" "$DISABLED" > "$DISABLED.spaces"; mv "$DISABLED.spaces" "$DISABLED"; }
  else
    grep -qxF "$PLUGIN" "$DISABLED" 2>/dev/null || echo "$PLUGIN" >> "$DISABLED"
  fi
  rm -f "$CONFIG/.lock" "$HOME/.cache/JetBrains/$DATA/.port" "$HOME/.cache/JetBrains/$DATA"/projects/*/external_build_system/project.dat
  "$APP/bin/idea" >/tmp/idea.log 2>&1
  while pgrep -f "^$APP/" >/dev/null; do sleep 2; done
  sleep 1
done
