# Docker prerequisites for setup.sh. Never run a downloaded script as root.
confirm() {
  local answer
  [[ -t 0 ]] || return 1
  printf '%s [y/N] ' "$1" >&2
  read -r answer && [[ "$answer" == y || "$answer" == Y || "$answer" == yes ]]
}

as_root() {
  if [[ $EUID == 0 ]]; then
    "$@"
  else
    command -v sudo >/dev/null || die "An administrator must install Docker first. $docker_help"
    sudo "$@"
  fi
}

install_docker() {
  local system=$1 distro suite keyring
  if [[ "$system" == Darwin ]]; then
    if command -v brew >/dev/null && confirm "Install Docker Desktop using Homebrew?"; then
      brew install --cask docker-desktop || die "Homebrew could not install Docker Desktop. $docker_help"
      return
    fi
    die "Install and start Docker Desktop, then rerun ./setup.sh. $docker_help"
  fi
  [[ "$system" == Linux && -r /etc/os-release ]] || die "$docker_help"
  # /etc/os-release is supplied by the OS. Never source the project's .env.
  distro=$(. /etc/os-release; printf '%s' "$ID")
  suite=$(. /etc/os-release; printf '%s' "${VERSION_CODENAME:-}")
  [[ "$distro" =~ ^(ubuntu|debian)$ && "$suite" =~ ^[a-z0-9-]+$ ]] || die "$docker_help"
  confirm "Add Docker's signed APT repository and install Docker Engine, Buildx and Compose with administrator privileges?" ||
    die "Docker is required. $docker_help"
  stage="Installing Docker on $distro ($suite). Check APT, network access and administrator permissions."
  as_root apt-get update
  as_root apt-get install -y --no-remove ca-certificates curl
  keyring=/etc/apt/keyrings/docker.asc
  as_root install -m 0755 -d /etc/apt/keyrings
  if [[ ! -e "$keyring" ]]; then
    local key
    key=$(mktemp)
    curl -fsSL "https://download.docker.com/linux/$distro/gpg" -o "$key" || { rm -f "$key"; die "Could not download Docker's signing key."; }
    as_root install -m 0644 "$key" "$keyring"
    rm -f "$key"
  fi
  if [[ ! -e /etc/apt/sources.list.d/docker.sources && ! -e /etc/apt/sources.list.d/docker.list ]]; then
    printf 'Types: deb\nURIs: https://download.docker.com/linux/%s\nSuites: %s\nComponents: stable\nArchitectures: %s\nSigned-By: %s\n' \
      "$distro" "$suite" "$(dpkg --print-architecture)" "$keyring" |
      as_root tee /etc/apt/sources.list.d/docker.sources >/dev/null
  fi
  as_root apt-get update
  as_root apt-get install -y --no-remove docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin ||
    die "Docker installation failed. Check the APT errors above. No conflicting packages were removed. $docker_help"
}

ensure_docker() {
  local system attempt
  system=$(uname -s)
  docker_cli=(docker)
  if ! command -v docker >/dev/null && [[ "$system" == Darwin && -x /Applications/Docker.app/Contents/Resources/bin/docker ]]; then
    export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
  fi
  docker_help="See https://docs.docker.com/engine/install/ and install Docker with Compose v2."
  if ! command -v docker >/dev/null; then
    [[ "$action" == install ]] || die "Docker is missing. Run ./setup.sh first."
    install_docker "$system"
  fi
  if ! "${docker_cli[@]}" info >/dev/null 2>&1; then
    if [[ "$system" == Darwin && "$action" == install ]]; then
      echo "Starting Docker Desktop. Complete any first-run prompts in Docker Desktop."
      open -a Docker || die "Start Docker Desktop, then retry."
    elif [[ "$system" == Linux && "$action" == install ]] && command -v systemctl >/dev/null &&
         ! systemctl is-active --quiet docker && confirm "Start the Docker service with systemctl?"; then
      as_root systemctl start docker || die "Docker failed to start. Check systemctl status docker."
    fi
    if [[ "$system" == Linux && -S /var/run/docker.sock && ! -w /var/run/docker.sock ]]; then
      if command -v sudo >/dev/null && confirm "Docker requires administrator access. Use sudo for Docker commands this time?"; then
        docker_cli=(sudo docker)
      else
        die "This user cannot access Docker. Ask your administrator for Docker access or use rootless Docker."
      fi
    fi
    for ((attempt=0; attempt<45; attempt++)); do
      "${docker_cli[@]}" info >/dev/null 2>&1 && break
      [[ "$system" == Darwin && "$action" == install ]] || break
      sleep 2
    done
    "${docker_cli[@]}" info >/dev/null || die "Cannot reach Docker. Check that the daemon is running and your account can use docker info."
  fi
  if ! "${docker_cli[@]}" compose version >/dev/null 2>&1; then
    if [[ "$action" == install && "$system" == Linux ]] && command -v apt-get >/dev/null &&
       confirm "Install the Docker Compose plugin from your configured APT repositories?"; then
      as_root apt-get install -y --no-remove docker-compose-plugin || die "$docker_help"
    fi
    "${docker_cli[@]}" compose version >/dev/null 2>&1 || die "Docker Compose is missing. $docker_help"
  fi
  [[ "$("${docker_cli[@]}" compose up --help)" == *--wait-timeout* ]] || die "Update Docker Compose to a version supporting up --wait-timeout."
}
