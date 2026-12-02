#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

require_cmd curl

API_BASE="$(deploy_api_base)"
FRONT_BASE="$(deploy_frontend_base)"
MAX_ATTEMPTS="${DEPLOY_HEALTH_RETRIES:-30}"
SLEEP_SEC="${DEPLOY_HEALTH_SLEEP_SEC:-5}"

log_info "Health: API ${API_BASE}"

attempt=1
while [[ "${attempt}" -le "${MAX_ATTEMPTS}" ]]; do
  if http_expect_ok_json "${API_BASE}/health" ok; then
    log_info "GET /health OK (intento ${attempt})"
    break
  fi
  if [[ "${attempt}" -eq "${MAX_ATTEMPTS}" ]]; then
    die "GET /health no respondió OK tras ${MAX_ATTEMPTS} intentos"
  fi
  log_warn "Esperando backend... (${attempt}/${MAX_ATTEMPTS})"
  sleep "${SLEEP_SEC}"
  attempt=$((attempt + 1))
done

if ! http_expect_ok_json "${API_BASE}/healthz" ok; then
  die "GET /healthz falló o ok!=true"
fi
log_info "GET /healthz OK"

if [[ "${DEPLOY_CHECK_FRONTEND:-1}" == "1" ]]; then
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "${FRONT_BASE}/" || echo "000")"
  if [[ "${code}" =~ ^[23] ]]; then
    log_info "Frontend ${FRONT_BASE}/ HTTP ${code}"
  else
    log_warn "Frontend ${FRONT_BASE}/ HTTP ${code} (no bloqueante)"
  fi
fi