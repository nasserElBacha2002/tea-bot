#!/usr/bin/env bash
# Shared helpers for Tea Bot deploy scripts (DIN-438).
set -euo pipefail

_LIB_SH_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export REPO_ROOT="$(cd "${_LIB_SH_DIR}/../.." && pwd)"
export DEPLOY_BACKUP_ROOT="${REPO_ROOT}/backups/deploy"
export DEPLOY_GIT_REF="${DEPLOY_GIT_REF:-main}"

log_info() {
  echo "[deploy][INFO] $*"
}

log_warn() {
  echo "[deploy][WARN] $*" >&2
}

log_err() {
  echo "[deploy][ERROR] $*" >&2
}

die() {
  log_err "$@"
  exit 1
}

require_cmd() {
  local c="$1"
  command -v "${c}" >/dev/null 2>&1 || die "Comando requerido no encontrado: ${c}"
}

deploy_api_base() {
  local port="${WHATSAPP_BOT_PORT:-3000}"
  if [[ -n "${DEPLOY_API_URL:-}" ]]; then
    echo "${DEPLOY_API_URL%/}"
    return
  fi
  echo "http://127.0.0.1:${port}"
}

deploy_frontend_base() {
  local port="${FRONTEND_PORT:-8080}"
  if [[ -n "${DEPLOY_FRONTEND_URL:-}" ]]; then
    echo "${DEPLOY_FRONTEND_URL%/}"
    return
  fi
  echo "http://127.0.0.1:${port}"
}

git_deploy_sha() {
  git -C "${REPO_ROOT}" rev-parse HEAD
}

git_deploy_short_sha() {
  git -C "${REPO_ROOT}" rev-parse --short HEAD
}

http_expect_ok_json() {
  local url="$1"
  local field="${2:-ok}"
  local body
  body="$(curl -fsS --max-time "${DEPLOY_CURL_TIMEOUT:-30}" "${url}")" || return 1
  if command -v python3 >/dev/null 2>&1; then
    python3 -c "import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get('${field}') else 1)" <<<"${body}"
  else
    echo "${body}" | grep -q "\"${field}\":true" || return 1
  fi
}

ensure_backup_dir() {
  local id="${1:-}"
  if [[ -z "${id}" ]]; then
    id="$(date -u +%Y%m%dT%H%M%SZ)"
  fi
  local dir="${DEPLOY_BACKUP_ROOT}/${id}"
  mkdir -p "${dir}"
  echo "${dir}"
}

write_json_manifest() {
  local path="$1"
  shift
  if command -v python3 >/dev/null 2>&1; then
    python3 - "${path}" "$@" <<'PY'
import json, sys
path = sys.argv[1]
payload = json.loads(sys.argv[2])
with open(path, "w", encoding="utf-8") as f:
    json.dump(payload, f, indent=2, sort_keys=True)
    f.write("\n")
PY
  else
    die "python3 requerido para escribir manifest JSON"
  fi
}