#!/usr/bin/env bash
set -euo pipefail
# Redactor permanece versionado e inactivo. Estudio escribe sin delegar.
cd "$(dirname "$0")/../../infrastructure/claude-platform"
case "$#:${1:-}" in
  0:) mode=--dry-run ;;
  1:--yes) mode=--yes ;;
  *) echo "Uso: apply.sh [--yes]" >&2; exit 64 ;;
esac
exec ant apply "$mode" environments/sandbox.yaml \
  skills/noisia-{brief,consultas,estudio-xl,metodo-tb,redaccion} \
  agents/{alta,brief,fuentes,analista,redactor,estudio,cliente}.md
