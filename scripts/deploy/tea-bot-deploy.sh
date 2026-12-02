#!/usr/bin/env bash
# Orquestador: deploy seguro desde rama main (DIN-438).
# No ejecuta deploy productivo ni cambia TWILIO_SIGNATURE_MODE sin aprobación explícita.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

usage() {
  cat <<EOF
Uso: $(basename "$0") [opciones]

Opciones:
  --dry-run          Pre-flight + backup + migrate dry-run (sin compose up)
  --skip-backup      Omite backup (no recomendado)
  --skip-tests       Omite npm test en pre-flight
  --rollback [DIR]   Rollback desde backup (requiere DEPLOY_ROLLBACK_CONFIRM=yes)

Variables: ver scripts/deploy/env.deploy.example y docs/deploy-from-main.md
EOF
}

DRY_RUN=0
SKIP_BACKUP=0
SKIP_TESTS=0
DO_ROLLBACK=0
ROLLBACK_DIR=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --skip-backup) SKIP_BACKUP=1 ;;
    --skip-tests) SKIP_TESTS=1 ;;
    --rollback)
      DO_ROLLBACK=1
      shift
      if [[ $# -gt 0 && "$1" != --* ]]; then
        ROLLBACK_DIR="$1"
        shift
        continue
      fi
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      die "Opción desconocida: $1"
      ;;
  esac
  shift
done

if [[ "${DO_ROLLBACK}" == "1" ]]; then
  exec bash "${SCRIPT_DIR}/rollback.sh" ${ROLLBACK_DIR:+"${ROLLBACK_DIR}"}
fi

export DEPLOY_DRY_RUN="${DRY_RUN}"
export DEPLOY_SKIP_BACKUP="${SKIP_BACKUP}"
export DEPLOY_SKIP_TESTS="${SKIP_TESTS}"

log_info "=== Tea Bot deploy (main) ==="

bash "${SCRIPT_DIR}/preflight.sh"
bash "${SCRIPT_DIR}/backup.sh"
if [[ -f "${DEPLOY_BACKUP_ROOT}/LATEST" ]]; then
  export DEPLOY_BACKUP_DIR="${DEPLOY_BACKUP_ROOT}/$(cat "${DEPLOY_BACKUP_ROOT}/LATEST")"
else
  export DEPLOY_BACKUP_DIR=""
fi
export DEPLOY_EVIDENCE_DIR="${DEPLOY_BACKUP_DIR}"

if [[ "${DRY_RUN}" == "1" ]]; then
  bash "${SCRIPT_DIR}/migrate.sh"
  log_info "Dry-run finalizado. Sin docker compose up."
  exit 0
fi

bash "${SCRIPT_DIR}/migrate.sh"

log_info "Build imágenes Docker..."
(
  cd "${REPO_ROOT}"
  docker compose build
  docker compose up -d
)

bash "${SCRIPT_DIR}/healthcheck.sh"
bash "${SCRIPT_DIR}/postdeploy.sh"

log_info "Deploy completado. Backup/evidencia: ${DEPLOY_BACKUP_DIR:-n/a}"