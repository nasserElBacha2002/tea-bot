#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

TARGET_DIR="${1:-}"
if [[ -z "${TARGET_DIR}" ]]; then
  if [[ -f "${DEPLOY_BACKUP_ROOT}/LATEST" ]]; then
    id="$(cat "${DEPLOY_BACKUP_ROOT}/LATEST")"
    TARGET_DIR="${DEPLOY_BACKUP_ROOT}/${id}"
  fi
fi

if [[ -z "${TARGET_DIR}" || ! -d "${TARGET_DIR}" ]]; then
  die "Uso: $0 <backup-dir>  (o dejar LATEST en backups/deploy/LATEST)"
fi

MANIFEST="${TARGET_DIR}/manifest.json"
[[ -f "${MANIFEST}" ]] || die "Manifest no encontrado: ${MANIFEST}"

CONFIRM="${DEPLOY_ROLLBACK_CONFIRM:-}"
if [[ "${CONFIRM}" != "yes" ]]; then
  die "Rollback destructivo para el volumen data. Exportá DEPLOY_ROLLBACK_CONFIRM=yes para continuar."
fi

require_cmd docker
require_cmd python3

log_info "Rollback desde ${TARGET_DIR}"

python3 - "${MANIFEST}" "${TARGET_DIR}" "${REPO_ROOT}" <<'PY'
import json, os, shutil, subprocess, sys, tarfile

manifest_path, backup_dir, repo = sys.argv[1:4]
with open(manifest_path, encoding="utf-8") as f:
    m = json.load(f)

images = m.get("rollbackImages") or {}
for repo_name, tag in images.items():
    local = f"{repo_name}:local"
    subprocess.run(["docker", "tag", tag, local], check=True)
    print(f"[deploy][INFO] Imagen restaurada: {tag} -> {local}")

data_name = m.get("dataArchive")
if data_name:
    archive = os.path.join(backup_dir, data_name)
    if os.path.isfile(archive):
        data_dir = os.path.join(repo, "whatsapp-bot", "data")
        if os.path.isdir(data_dir):
            shutil.rmtree(data_dir)
        os.makedirs(os.path.join(repo, "whatsapp-bot"), exist_ok=True)
        with tarfile.open(archive, "r:gz") as tf:
            tf.extractall(path=os.path.join(repo, "whatsapp-bot"))
        print(f"[deploy][INFO] Volumen data restaurado desde {archive}")
PY

log_info "Recreando contenedores (sin rebuild)..."
(
  cd "${REPO_ROOT}"
  docker compose down
  docker compose up -d --no-build
)

export DEPLOY_BACKUP_DIR="${TARGET_DIR}"
bash "${SCRIPT_DIR}/healthcheck.sh"
bash "${SCRIPT_DIR}/postdeploy.sh"

git_sha="$(python3 -c "import json; print(json.load(open('${MANIFEST}'))['git']['sha']")"
log_info "Rollback completado. SHA del deploy respaldado: ${git_sha} (checkout manual si hace falta alinear código)."