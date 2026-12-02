#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

EVIDENCE_DIR="${DEPLOY_EVIDENCE_DIR:-}"
if [[ -z "${EVIDENCE_DIR}" && -n "${DEPLOY_BACKUP_DIR:-}" ]]; then
  EVIDENCE_DIR="${DEPLOY_BACKUP_DIR}"
elif [[ -z "${EVIDENCE_DIR}" ]]; then
  EVIDENCE_DIR="$(ensure_backup_dir "evidence-$(date -u +%Y%m%dT%H%M%SZ)")"
fi
mkdir -p "${EVIDENCE_DIR}"

API_BASE="$(deploy_api_base)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
EVIDENCE_FILE="${EVIDENCE_DIR}/postdeploy-${STAMP}.log"

{
  echo "=== Post-deploy Tea Bot ${STAMP} ==="
  echo "git_sha=$(git_deploy_sha)"
  echo "api_base=${API_BASE}"
  echo ""
  echo "--- curl /health ---"
  curl -fsS "${API_BASE}/health" || true
  echo ""
  echo "--- curl /healthz ---"
  curl -fsS "${API_BASE}/healthz" || true
  echo ""
  docker compose -f "${REPO_ROOT}/docker-compose.yml" ps 2>/dev/null || true
} | tee "${EVIDENCE_FILE}"

log_info "Evidencia guardada: ${EVIDENCE_FILE}"

if [[ "${DEPLOY_RUN_DB_VERIFY:-0}" == "1" ]]; then
  log_warn "DEPLOY_RUN_DB_VERIFY=1 — verify DoD puede exigir seed SIM-* (solo dev/staging)."
  (cd "${REPO_ROOT}/whatsapp-bot" && npm run db:verify) | tee -a "${EVIDENCE_FILE}" || die "db:verify falló"
fi

if [[ "${DEPLOY_POSTDEPLOY_STRICT:-0}" == "1" ]]; then
  if ! http_expect_ok_json "${API_BASE}/healthz" ok; then
    die "Validación estricta: healthz no OK"
  fi
  healthz="$(curl -fsS "${API_BASE}/healthz")"
  if command -v python3 >/dev/null 2>&1; then
    python3 -c "import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get('activePublishedFlow') else 1)" <<<"${healthz}" \
      || log_warn "healthz.activePublishedFlow=false — revisar flujos publicados"
  fi
fi

log_info "Post-deploy completado."