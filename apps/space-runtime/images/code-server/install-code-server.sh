set -euo pipefail
command -v code-server >/dev/null 2>&1 && exit 0
[ "$(uname -m)" = x86_64 ] || { echo "code-server needs an x86_64 machine, this one is $(uname -m)"; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 5 --retry-all-errors --retry-delay 2 -o "$tmp/code-server.tar.gz" "https://github.com/coder/code-server/releases/download/v$CODE_SERVER_VERSION/code-server-$CODE_SERVER_VERSION-linux-amd64.tar.gz"
echo "$CODE_SERVER_SHA256  $tmp/code-server.tar.gz" | sha256sum -c --quiet -
mkdir -p "$tmp/code-server"
tar -xzf "$tmp/code-server.tar.gz" -C "$tmp/code-server" --strip-components 1
rm -rf /usr/lib/code-server
mv "$tmp/code-server" /usr/lib/code-server
ln -sf /usr/lib/code-server/bin/code-server /usr/bin/code-server
