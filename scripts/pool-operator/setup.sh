#!/bin/bash
set -euo pipefail
umask 022

readonly REPOSITORY=https://github.com/openbot-hub/openbot.git
readonly NODE_VERSION=24.24.0
readonly NODE_SHA256=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
readonly BUN_VERSION=1.4.2
readonly BUN_SHA256=c678040f14fe0440eb839d37cbd0ce4c051a32da72806ac97de6a6aab6bf728f
readonly STATE=/var/lib/openbot-pool-operator
readonly TOOLS=/opt/openbot-pool-operator
readonly UNITS=/etc/systemd/system
readonly KEY_LIST=/root/.ssh/pool-operator-keys
readonly PUBLIC_KEY_PATTERN='^(ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43})( [A-Za-z0-9@._-]+)?$'

as_operator() {
  runuser -u pool-operator -- env HOME="$STATE" PATH="$TOOLS/bin:/usr/bin:/bin" "$@"
}

check_machine() {
  local program
  for program in curl git jq runuser sha256sum ssh ssh-keygen unzip xz; do
    command -v "$program" >/dev/null || { echo "$program is not on this machine. Install it first." >&2; exit 1; }
  done
  if ! grep -qE '^authorizedkeysfile .*\.ssh/authorized_keys2( |$)' <<<"$(sshd -T)"; then
    echo "The SSH service does not read .ssh/authorized_keys2, so the pool operator cannot read the operator keys." >&2
    exit 1
  fi
}

keep_moves_during_updates() {
  install -d /etc/needrestart/conf.d
  cat >/etc/needrestart/conf.d/50-openbot-pool-operator.conf <<'CONF'
$nrconf{override_rc}{qr(^openbot-pool-moves)} = 0;
CONF
}

install_tools() {
  local work
  work=$(mktemp -d)
  install -d "$TOOLS/bin"
  curl -fsSL -o "$work/node.tar.xz" "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz"
  echo "$NODE_SHA256  $work/node.tar.xz" | sha256sum --check --quiet
  tar -xJf "$work/node.tar.xz" -C "$work" --no-same-owner
  install -m 0755 "$work/node-v$NODE_VERSION-linux-x64/bin/node" "$TOOLS/bin/node"
  curl -fsSL -o "$work/bun.zip" \
    "https://github.com/oven-sh/bun/releases/download/bun-v$BUN_VERSION/bun-linux-x64-baseline.zip"
  echo "$BUN_SHA256  $work/bun.zip" | sha256sum --check --quiet
  unzip -q "$work/bun.zip" -d "$work"
  install -m 0755 "$work/bun-linux-x64-baseline/bun" "$TOOLS/bin/bun"
  ln -sfn bun "$TOOLS/bin/bunx"
  rm -rf "$work"
}

install_operator() {
  id pool-operator >/dev/null 2>&1 ||
    useradd --system --user-group --home-dir "$STATE" --shell /usr/sbin/nologin pool-operator
  install -d -m 0700 -o pool-operator -g pool-operator "$STATE"
  as_operator mkdir -p -m 0700 "$STATE/.ssh"
  as_operator test -f "$STATE/.ssh/id_ed25519" ||
    as_operator ssh-keygen -q -t ed25519 -N "" -C pool-operator -f "$STATE/.ssh/id_ed25519"
  as_operator test -d "$STATE/checkout/.git" || as_operator git clone --quiet --depth 1 "$REPOSITORY" "$STATE/checkout"
}

read_public_key() {
  local line
  line=$(as_operator cat "$STATE/.ssh/id_ed25519.pub")
  if ! [[ "$line" =~ $PUBLIC_KEY_PATTERN ]]; then
    echo "$STATE/.ssh/id_ed25519.pub is not one ssh-ed25519 public key." >&2
    exit 1
  fi
  echo "${BASH_REMATCH[1]}"
}

allow_key_list() {
  local key host_key lines
  key=$(read_public_key)
  echo "$key pool-operator" >"$KEY_LIST"
  chmod 0600 "$KEY_LIST"
  lines=$(grep -v ' pool-operator$' /root/.ssh/authorized_keys2 2>/dev/null || true)
  (
    umask 077
    printf '%s%s\n' "${lines:+$lines
}" "restrict,command=\"cat /root/.ssh/authorized_keys $KEY_LIST\" $key pool-operator" >/root/.ssh/authorized_keys2.new
  )
  mv -f /root/.ssh/authorized_keys2.new /root/.ssh/authorized_keys2
  host_key="localhost $(cut -d ' ' -f 1,2 /etc/ssh/ssh_host_ed25519_key.pub)"
  as_operator grep -qsxF "$host_key" "$STATE/.ssh/known_hosts" ||
    echo "$host_key" | as_operator tee -a "$STATE/.ssh/known_hosts" >/dev/null
}

install_units() {
  local unit work
  work=$(mktemp -d)
  git clone --quiet --depth 1 --filter=blob:none --no-checkout "$REPOSITORY" "$work/source"
  for unit in openbot-pool-moves.service openbot-pool-moves.timer; do
    git -C "$work/source" show "HEAD:scripts/pool-operator/$unit" >"$work/$unit"
    install -m 0644 "$work/$unit" "$UNITS/$unit"
  done
  rm -rf "$work"
  systemctl daemon-reload
}

main() {
  [ "$(id -u)" = 0 ] || { echo "Run this script as root." >&2; exit 1; }
  check_machine
  keep_moves_during_updates
  install_tools
  install_operator
  allow_key_list
  install_units
  echo "The public key of the pool operator:"
  cat "$KEY_LIST"
}

main
