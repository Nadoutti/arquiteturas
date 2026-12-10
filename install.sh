#!/usr/bin/env bash
# Instala: comando `arquiteturas` em ~/.local/bin, atalho no menu de apps
# e (opcional) serviço systemd de usuário pro servidor iniciar com o login.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"

mkdir -p ~/.local/bin ~/.local/share/applications ~/.local/share/icons/hicolor/scalable/apps
ln -sf "$DIR/arquiteturas" ~/.local/bin/arquiteturas
cp "$DIR/static/icon.svg" ~/.local/share/icons/hicolor/scalable/apps/arquiteturas.svg
sed "s|@DIR@|$DIR|g" "$DIR/extras/arquiteturas.desktop" > ~/.local/share/applications/arquiteturas.desktop
echo "✓ comando ~/.local/bin/arquiteturas e atalho no menu instalados"

if [[ "${1:-}" == "--service" ]]; then
  mkdir -p ~/.config/systemd/user
  sed "s|@DIR@|$DIR|g" "$DIR/extras/arquiteturas.service" > ~/.config/systemd/user/arquiteturas.service
  systemctl --user daemon-reload
  systemctl --user enable --now arquiteturas.service
  echo "✓ serviço systemd de usuário ativado (arquiteturas.service)"
fi
