#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

SKIP="${DEPLOY_SKIP_BACKUP:-0}"
BACKUP_ID="${DEPLOY_BACKUP_ID:-$(date -u +%Y%m%dT%H%M%SZ)}"

if [[ "${SKIP}" == "1" ]]; then
  log_warn "Backup omitido (DEPLOY_SKIP_BACKUP=1)."
  exit 0
fi

require_cmd docker
require_cmd tar

BACKUP_DIR="$(ensure_backup_dir "${BACKUP_ID}")"
export DEPLOY_BACKUP_DIR="${BACKUP_DIR}"
log_info "Backup en ${BACKUP_DIR}"

for svc in tea-whatsapp-bot tea-frontend; do
  if docker image inspect "${svc}:local" >/dev/null 2>&1; then
    rollback_tag="${svc}:predeploy-${BACKUP_ID}"
    docker tag "${svc}:local" "${rollback_tag}"
    log_info "Etiqueta rollback: ${rollback_tag}"
  fi
done

DATA_DIR="${REPO_ROOT}/whatsapp-bot/data"
DATA_ARCHIVE=""
if [[ -d "${DATA_DIR}" ]]; then
  DATA_ARCHIVE="${BACKUP_DIR}/whatsapp-bot-data.tar.gz"
  tar -czf "${DATA_ARCHIVE}" -C "${REPO_ROOT}/whatsapp-bot" data
  log_info "Archivo data: ${DATA_ARCHIVE}"
fi

COMPOSE_HASH=""
if command -v shasum >/dev/null 2>&1; then
  COMPOSE_HASH="$(shasum -a 256 "${REPO_ROOT}/docker-compose.yml" | awk '{print $1}')"
fi

MANIFEST="${BACKUP_DIR}/manifest.json"
python3 - "${MANIFEST}" "${BACKUP_ID}" "${DATA_ARCHIVE}" "${COMPOSE_HASH}" <<'PY'
import json, os, subprocess, sys

manifest_path, backup_id, data_archive, compose_hash = sys.argv[1:5]
repo = os.environ["REPO_ROOT"]
git_sha = subprocess.check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip()
git_short = subprocess.check_output(["git", "-C", repo, "rev-parse", "--short", "HEAD"], text=True).strip()
branch = subprocess.check_output(["git", "-C", repo, "rev-parse", "--abbrev-ref", "HEAD"], text=True).strip()

images = {}
for line in os.popen("docker images --format '{{.Repository}}:{{.Tag}}' 2>/dev/null").read().splitlines():
    if ":predeploy-" + backup_id in line:
        repo_tag = line.strip()
        images[repo_tag.split(":")[0]] = repo_tag

payload = {
    "schemaVersion": 1,
    "backupId": backup_id,
    "createdAt": subprocess.check_output(["date", "-u", "+%Y-%m-%dT%H:%M:%SZ"], text=True).strip(),
    "git": {"sha": git_sha, "shortSha": git_short, "branch": branch},
    "compose": {"file": "docker-compose.yml", "sha256": compose_hash or None},
    "rollbackImages": images,
    "dataArchive": os.path.basename(data_archive) if data_archive and os.path.isfile(data_archive) else None,
}

with open(manifest_path, "w", encoding="utf-8") as f:
    json.dump(payload, f, indent=2, sort_keys=True)
    f.write("\n")
PY

log_info "Manifest: ${MANIFEST}"
echo "${BACKUP_DIR}" > "${BACKUP_DIR}/.deploy-backup-path"
printf '%s\n' "${BACKUP_ID}" > "${DEPLOY_BACKUP_ROOT}/LATEST"