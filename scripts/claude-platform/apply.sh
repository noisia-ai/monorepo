#!/usr/bin/env bash
set -euo pipefail
# Al reaplicar Redactor sube también la versión de Estudio. Actualizar juntas
# NOISIA_AGENT_REDACTOR_VERSION y NOISIA_AGENT_ESTUDIO_VERSION desde el lock.
cd "$(dirname "$0")/../../infrastructure/claude-platform"
case "$#:${1:-}" in
  0:) mode=--dry-run ;;
  1:--yes) mode=--yes ;;
  *) echo "Uso: apply.sh [--yes]" >&2; exit 64 ;;
esac
exec ant apply "$mode" environments/sandbox.yaml \
  skills/noisia-{brief,consultas,estudio-xl,metodo-tb,redaccion} \
  agents/{alta,fuentes,analista,redactor,estudio,cliente}.md
