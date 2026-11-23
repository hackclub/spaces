set -euo pipefail
dir="$HOME/.wakatime"
{ [ -x "$dir/terminal-wakatime" ] || command -v terminal-wakatime >/dev/null 2>&1; } && exit 0
[ "$(uname -m)" = x86_64 ] || { echo "terminal-wakatime needs an x86_64 machine, this one is $(uname -m)"; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fetch() { curl -fsSL --retry 5 --retry-all-errors --retry-delay 2 -o "$1" "$2"; }
fetch "$tmp/terminal-wakatime" "https://github.com/hackclub/terminal-wakatime/releases/download/$TERMINAL_WAKATIME_VERSION/terminal-wakatime-linux-amd64"
echo "$TERMINAL_WAKATIME_SHA256  $tmp/terminal-wakatime" | sha256sum -c --quiet -
fetch "$tmp/wakatime.zip" "https://github.com/wakatime/wakatime-cli/releases/download/$WAKATIME_CLI_VERSION/wakatime-cli-linux-amd64.zip"
echo "$WAKATIME_CLI_SHA256  $tmp/wakatime.zip" | sha256sum -c --quiet -
{ unzip -q -o "$tmp/wakatime.zip" -d "$tmp" 2>/dev/null || python3 -m zipfile -e "$tmp/wakatime.zip" "$tmp"; }
mkdir -p "$dir"
install -m 755 "$tmp/wakatime-cli-linux-amd64" "$dir/wakatime-cli-linux-amd64"
install -m 755 "$tmp/terminal-wakatime" "$dir/terminal-wakatime"
hook() {
  [ -f "$1" ] && grep -qF 'terminal-wakatime init' "$1" && return 0
  printf '\n# terminal-wakatime setup\nexport PATH="$HOME/.wakatime:$PATH"\neval "$(terminal-wakatime init)"\n' >> "$1"
}
if [ -f "$HOME/.bashrc" ] || [ ! -f "$HOME/.bash_profile" ]; then hook "$HOME/.bashrc"; else hook "$HOME/.bash_profile"; fi
if command -v zsh >/dev/null 2>&1; then hook "$HOME/.zshrc"; fi
