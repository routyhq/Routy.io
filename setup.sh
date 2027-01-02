#!/usr/bin/env bash
# Sets up and starts Routy with Docker, in one command:
#
#   ./setup.sh                 set up and start Routy
#   ./setup.sh ../my-app       the same, and connect OpenCode in that project
#
# It creates .env, generates your Routy key, asks for an NVIDIA key if no provider is set, starts
# Routy and PostgreSQL, and sends one test request. Safe to run again: it never replaces a key or
# an opencode.json that is already there. Without a terminal, set NVIDIA_NIM_API_KEY first.
set -euo pipefail

say()  { printf '\033[32m✔\033[0m %s\n' "$*"; }
step() { printf '\n\033[1m%s\033[0m\n' "$*"; }
warn() { printf '\033[33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[31m✘\033[0m %s\n' "$*" >&2; exit 1; }

case "${1:-}" in
  -h|--help) sed -n '2,9s/^# \{0,1\}//p' "$0"; exit 0 ;;
  -*) die "Unknown option $1. Usage: ./setup.sh [project folder]" ;;
esac
[ $# -le 1 ] || die "Usage: ./setup.sh [project folder]"

project=""
if [ -n "${1:-}" ]; then
  [ -d "$1" ] || die "$1 is not a folder."
  project=$(cd "$1" && pwd)
fi
cd "$(dirname "$0")"

# Value of a variable in .env, without surrounding quotes.
env_get() { sed -n "s/^$1=//p" .env | tail -n 1 | tr -d '\r' | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"; }
# Sets a variable in .env. The value travels in the environment, so it never shows in `ps`.
env_set() {
  local tmp; tmp=$(mktemp .env.XXXXXX)
  name=$1 value=$2 awk '
    index($0, ENVIRON["name"] "=") == 1 { if (!done) print ENVIRON["name"] "=" ENVIRON["value"]; done = 1; next }
    { print }
    END { if (!done) print ENVIRON["name"] "=" ENVIRON["value"] }' .env > "$tmp"
  mv "$tmp" .env
}
random_hex() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

step "1/4  Checking Docker"
command -v docker >/dev/null || die "Docker is not installed. Get it at https://www.docker.com/products/docker-desktop/"
command -v curl >/dev/null || die "curl is not installed."
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is missing. Update Docker."
docker info >/dev/null 2>&1 || die "Docker is not running. Start Docker, wait until it is ready, then run this again."
say "Docker is running"

step "2/4  Keys"
if [ ! -f .env ]; then
  [ -f .env.example ] || die ".env.example is missing. Restore it with: git restore .env.example"
  (umask 077 && cp .env.example .env)
  say "Created .env"
fi
chmod 600 .env
if [ -z "$(env_get ROUTY_API_KEY)" ]; then
  env_set ROUTY_API_KEY "routy-$(random_hex)"
  say "Generated your Routy key"
else
  say "Using the Routy key in .env"
fi
if [ -n "$(env_get NVIDIA_NIM_API_KEY)$(env_get OPENAI_API_KEY)$(env_get PROVIDERS_CONFIG_PATH)" ]; then
  say "Using the provider set in .env"
else
  key=${NVIDIA_NIM_API_KEY:-}
  if [ -z "$key" ]; then
    [ -t 0 ] || die "No provider key. Set NVIDIA_NIM_API_KEY (free at https://build.nvidia.com) and run this again."
    echo "  Routy needs an NVIDIA API key. Create one for free at https://build.nvidia.com"
    read -rsp "  Paste it here (hidden), then press Enter: " key; echo
  fi
  key=$(printf %s "$key" | tr -d '[:space:]')
  [ -n "$key" ] || die "No key entered."
  env_set NVIDIA_NIM_API_KEY "$key"
  say "Saved your NVIDIA key in .env"
fi

# Compose prefers the shell's variables over .env: an old exported key would win silently.
unset ROUTY_API_KEY NVIDIA_NIM_API_KEY ROUTY_PORT
port=$(env_get ROUTY_PORT); port=${port:-4000}
if [ -z "$(docker compose ps -q --status running routy 2>/dev/null)" ] && port_busy "$port"; then
  busy=$port
  while port_busy "$port"; do port=$((port + 1)); done
  env_set ROUTY_PORT "$port"
  warn "Port $busy is in use, so Routy will use $port (saved in .env)"
fi
url="http://127.0.0.1:$port"

step "3/4  Starting Routy (the first build takes a minute or two)"
log=$(mktemp); trap 'rm -f "$log"' EXIT
if ! docker compose up -d --build --wait >"$log" 2>&1; then
  tail -n 20 "$log" >&2
  die "Routy did not start. See: docker compose logs routy"
fi
say "Routy and PostgreSQL are running"

step "4/4  Checking it works"
curl -fsS -m 10 "$url/health" >/dev/null || die "$url/health does not answer. See: docker compose logs routy"
say "Healthy at $url"
# The key goes to curl on stdin, not on the command line.
reply=$(printf 'header = "Authorization: Bearer %s"\n' "$(env_get ROUTY_API_KEY)" |
  curl -sS -m 90 -K - -D - -o /dev/null -H 'Content-Type: application/json' \
    -d '{"model":"auto","messages":[{"role":"user","content":"Say hello in one word."}]}' \
    "$url/v1/chat/completions" 2>&1 | tr -d '\r') || true
status=$(printf '%s\n' "$reply" | sed -n 's/^HTTP[^ ]* \([0-9]*\).*/\1/p' | tail -n 1)
if [ "$status" = 200 ]; then
  say "Test request answered by $(printf '%s\n' "$reply" | sed -n 's/^x-routy-model: //p')"
else
  warn "Routy is running, but the test request failed (${status:-no answer}). Check your provider key in .env,"
  warn "or wait a few minutes if you hit the free tier's limit. Details: docker compose logs routy"
fi

if [ -n "$project" ]; then
  if [ -e "$project/opencode.json" ]; then
    warn "$project/opencode.json already exists, so it was left alone. See docs/OPENCODE.md"
  else
    example=opencode.example.json
    case "$(opencode --version 2>/dev/null || true)" in
      1.*|v1.*|*" 1."*|*" v1."*) example=opencode.1x.example.json ;;
    esac
    sed -e "s#http://127.0.0.1:4000#$url#" -e 's#"model": "routy/[^"]*"#"model": "routy/auto"#' "$example" > "$project/opencode.json"
    say "OpenCode is connected in $1"
  fi
  command -v opencode >/dev/null || warn "OpenCode is not installed yet: https://opencode.ai"
fi

step "Routy is ready"
echo "  Base URL   $url/v1"
echo "  API key    ROUTY_API_KEY in .env"
echo
echo "  Load the key in your terminal (from this folder):"
echo "    export ROUTY_API_KEY=\$(grep '^ROUTY_API_KEY=' .env | cut -d= -f2)"
[ -z "$project" ] || echo "  Then run opencode in $1"
echo "  Stop Routy:  docker compose stop"
