#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

DRY_RUN="${DEPLOY_DRY_RUN:-0}"
SKIP_TESTS="${DEPLOY_SKIP_TESTS:-0}"
ALLOW_DIRTY="${DEPLOY_ALLOW_DIRTY:-0}"

require_cmd git
require_cmd docker

log_info "Pre-flight: repo=${REPO_ROOT} ref=${DEPLOY_GIT_REF}"

branch="$(git -C "${REPO_ROOT}" rev-parse --abbrev-ref HEAD)"
if [[ "${branch}" != "${DEPLOY_GIT_REF}" ]]; then
  die "Debe desplegarse desde la rama ${DEPLOY_GIT_REF} (actual: ${branch}). Exportá DEPLOY_GIT_REF si el entorno usa otro nombre."
fi

if [[ "${ALLOW_DIRTY}" != "1" ]]; then
  if [[ -n "$(git -C "${REPO_ROOT}" status --porcelain)" ]]; then
    die "Working tree con cambios sin commitear. Commit/stash o DEPLOY_ALLOW_DIRTY=1 con aprobación explícita."
  fi
fi

sha="$(git_deploy_sha)"
log_info "Git SHA: ${sha} ($(git_deploy_short_sha))"

if [[ "${SKIP_TESTS}" != "1" && "${DRY_RUN}" != "1" ]]; then
  if [[ -f "${REPO_ROOT}/whatsapp-bot/package.json" ]]; then
    log_info "Ejecutando tests backend (npm test)..."
    (cd "${REPO_ROOT}/whatsapp-bot" && npm test)
  fi
else
  log_warn "Tests omitidos (DEPLOY_SKIP_TESTS=1 o DEPLOY_DRY_RUN=1)."
fi

if [[ -f "${REPO_ROOT}/whatsapp-bot/package.json" ]]; then
  log_info "Estado de migraciones (db:migrate:status)..."
  (cd "${REPO_ROOT}/whatsapp-bot" && npm run db:migrate:status) || log_warn "db:migrate:status falló — revisar conectividad SQL antes de migrar."
fi

if [[ ! -f "${REPO_ROOT}/whatsapp-bot/.env" ]]; then
  log_warn "Falta whatsapp-bot/.env — el deploy de Compose lo requiere."
fi

if [[ "${DRY_RUN}" == "1" ]]; then
  log_info "Pre-flight OK (modo dry-run; sin build/migrate/up)."
fi