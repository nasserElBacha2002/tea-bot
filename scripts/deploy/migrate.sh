#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

DRY_RUN="${DEPLOY_DRY_RUN:-0}"

require_cmd npm

log_info "Migraciones SQL (host, antes de levantar tráfico nuevo)..."

(
  cd "${REPO_ROOT}/whatsapp-bot"
  if ! npm run db:migrate:status; then
    log_warn "db:migrate:status no disponible (¿SQL caído o .env?)"
    if [[ "${DRY_RUN}" == "1" ]]; then
      log_warn "Dry-run: migraciones omitidas por falta de DB."
      exit 0
    fi
    die "No se puede migrar sin conectividad SQL."
  fi
  if [[ "${DRY_RUN}" == "1" ]]; then
    npm run db:migrate:dry-run
    log_info "Dry-run de migraciones completado."
  else
    npm run db:migrate
    log_info "Migraciones aplicadas."
  fi
)