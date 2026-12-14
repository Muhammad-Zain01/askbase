# Shared by the installer and local development. Never evaluate .env as shell code.
ensure_database_password() {
  if [[ -n "${ASKBASE_DB_PASSWORD:-}" ]] || grep -q '^ASKBASE_DB_PASSWORD=.' .env; then
    return
  fi
  # After "compose down" the container may be gone while the initialized volume remains.
  local password project volume
  project=$("$@" compose -f compose.yaml config | awk '/^name: / {print $2}')
  volume=$("$@" volume ls -q --filter "label=com.docker.compose.project=$project" \
    --filter label=com.docker.compose.volume=postgres_data)
  if [[ -n "$volume" ]]; then
    echo "PostgreSQL data already exists. Restore ASKBASE_DB_PASSWORD in .env." >&2
    return 1
  fi
  password=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  [[ ${#password} == 64 ]] || { echo "Could not generate a database password." >&2; return 1; }
  chmod 600 .env
  printf '\nASKBASE_DB_PASSWORD=%s\n' "$password" >>.env
}
