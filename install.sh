#!/usr/bin/env bash
# Instalador autónomo de DeepSeek Code CLI para macOS y Linux.
# Copia los archivos a ~/.local/share/deepseek-cli/app y crea los comandos
# globales `deepseek`, `deepseek-cli` y `ds` en ~/.local/bin.

set -euo pipefail

echo ""
echo "=== Instalador de DeepSeek Code CLI ==="

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js >= 20 no está instalado. Instálalo desde https://nodejs.org"
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Error: Se requiere Node.js >= 20 (encontrado: $(node -v))."
  exit 1
fi
echo "[OK] Node.js $(node -v)"

SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${HOME}/.local/share/deepseek-cli/app"
BIN_DIR="${HOME}/.local/bin"

mkdir -p "$APP_DIR" "$BIN_DIR"

for item in bin src .agents AGENTS.md package.json README.md .env.example; do
  if [ -e "${SOURCE_DIR}/${item}" ]; then
    rm -rf "${APP_DIR}/${item}"
    cp -R "${SOURCE_DIR}/${item}" "${APP_DIR}/${item}"
  fi
done

ENTRY="${APP_DIR}/bin/ds.mjs"
for cmd in deepseek deepseek-cli ds; do
  cat > "${BIN_DIR}/${cmd}" <<EOF
#!/usr/bin/env bash
exec node "${ENTRY}" "\$@"
EOF
  chmod +x "${BIN_DIR}/${cmd}"
done

echo ""
echo "Instalación completada en ${APP_DIR}."
if [[ ":${PATH}:" != *":${BIN_DIR}:"* ]]; then
  echo "Agrega esto a tu ~/.bashrc o ~/.zshrc:"
  echo "  export PATH=\"\$HOME/.local/bin:\$PATH\""
fi
echo "Abre una nueva terminal y ejecuta: deepseek cli"
