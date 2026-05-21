#!/usr/bin/env bash
set -Eeuo pipefail

APP_NAME="${APP_NAME:-airbubbles-bot}"
APP_DIR="${APP_DIR:-/opt/${APP_NAME}}"
REPO_URL="${REPO_URL:-https://github.com/wtfqman/-.git}"
BRANCH="${BRANCH:-main}"
SERVICE_USER="${SERVICE_USER:-airbubbles}"
NODE_MAJOR="${NODE_MAJOR:-20}"
ENV_SOURCE="${ENV_SOURCE:-/root/${APP_NAME}.env}"
RUN_SEED="${RUN_SEED:-1}"
VERIFY_TELEGRAM_FILES="${VERIFY_TELEGRAM_FILES:-1}"
BACKUP_DIR="${BACKUP_DIR:-/root/${APP_NAME}-backups/$(date +%Y%m%d-%H%M%S)}"

if [ "$(id -u)" -ne 0 ]; then
  echo "Run this script as root." >&2
  exit 1
fi

log() {
  printf '\n[%s] %s\n' "$(date -Is)" "$*"
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1
}

backup_existing_state() {
  if [ ! -d "$APP_DIR" ]; then
    return 0
  fi

  mkdir -p "$BACKUP_DIR"
  if [ -f "$APP_DIR/.env" ]; then
    cp -a "$APP_DIR/.env" "$BACKUP_DIR/.env"
  fi
  if [ -f "$APP_DIR/prisma/dev.db" ]; then
    cp -a "$APP_DIR/prisma/dev.db" "$BACKUP_DIR/dev.db"
  fi
  if [ -f "$APP_DIR/prisma/dev.db-journal" ]; then
    cp -a "$APP_DIR/prisma/dev.db-journal" "$BACKUP_DIR/dev.db-journal"
  fi

  log "Existing .env/database backup saved to $BACKUP_DIR"
}

install_system_packages() {
  log "Installing system packages"
  apt-get update
  apt-get install -y ca-certificates curl gnupg git build-essential
}

install_node_if_needed() {
  local current_major="0"
  if need_cmd node; then
    current_major="$(node -p "Number(process.versions.node.split('.')[0])" 2>/dev/null || echo 0)"
  fi

  if [ "$current_major" -ge "$NODE_MAJOR" ]; then
    log "Node $(node -v) is already installed"
    return 0
  fi

  log "Installing Node.js ${NODE_MAJOR}.x"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
  node -v
  npm -v
}

prepare_user() {
  if id "$SERVICE_USER" >/dev/null 2>&1; then
    return 0
  fi

  log "Creating service user $SERVICE_USER"
  useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
}

deploy_code() {
  log "Stopping service if it already exists"
  systemctl stop "$APP_NAME" 2>/dev/null || true

  backup_existing_state

  if [ -d "$APP_DIR/.git" ]; then
    log "Updating existing repository"
    git -C "$APP_DIR" fetch origin "$BRANCH"
    git -C "$APP_DIR" reset --hard "origin/${BRANCH}"
  else
    if [ -e "$APP_DIR" ]; then
      mkdir -p "$BACKUP_DIR"
      mv "$APP_DIR" "$BACKUP_DIR/app-dir-before-git-clone"
    fi
    log "Cloning repository"
    git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
  fi
}

install_env_file() {
  if [ -f "$ENV_SOURCE" ]; then
    log "Installing env file from $ENV_SOURCE"
    cp -a "$ENV_SOURCE" "$APP_DIR/.env"
  elif [ -f "$APP_DIR/.env" ]; then
    log "Keeping existing $APP_DIR/.env"
  else
    echo "Missing env file. Put it at $ENV_SOURCE or $APP_DIR/.env and rerun." >&2
    exit 1
  fi

  chmod 600 "$APP_DIR/.env"
}

validate_env() {
  log "Validating required env values"
  node - "$APP_DIR/.env" <<'NODE'
const fs = require('node:fs');
const envPath = process.argv[2];
const env = {};
const text = fs.readFileSync(envPath, 'utf8');
for (const line of text.split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const index = trimmed.indexOf('=');
  if (index === -1) continue;
  const key = trimmed.slice(0, index).trim();
  let value = trimmed.slice(index + 1).trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  env[key] = value;
}
const required = ['BOT_TOKEN', 'DATABASE_URL', 'YOO_KASSA_SHOP_ID', 'YOO_KASSA_SECRET_KEY'];
const missing = required.filter((name) => !env[name]);
if (missing.length) {
  console.error(`Missing required env values: ${missing.join(', ')}`);
  process.exit(1);
}
console.log('Required env values are present');
NODE
}

install_app() {
  log "Installing npm dependencies"
  cd "$APP_DIR"
  npm ci

  log "Generating Prisma client"
  npx prisma generate

  log "Applying Prisma migrations"
  npx prisma migrate deploy

  if [ "$RUN_SEED" = "1" ]; then
    log "Seeding catalog"
    npm run seed
  fi

  log "Validating catalog"
  npm run validate:catalog

  if [ "$VERIFY_TELEGRAM_FILES" = "1" ]; then
    log "Verifying Telegram file ids"
    npm run verify:telegram-files
  fi
}

install_systemd_service() {
  log "Installing systemd service"
  cat >"/etc/systemd/system/${APP_NAME}.service" <<EOF
[Unit]
Description=AirBubbles Telegram bot
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${SERVICE_USER}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${APP_DIR}/.env
Environment=NODE_ENV=production
ExecStart=/usr/bin/node src/main.js
Restart=always
RestartSec=10
KillSignal=SIGTERM
SyslogIdentifier=${APP_NAME}
NoNewPrivileges=true
ProtectSystem=full
ReadWritePaths=${APP_DIR}

[Install]
WantedBy=multi-user.target
EOF

  chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR"
  systemctl daemon-reload
  systemctl enable "$APP_NAME"
  systemctl restart "$APP_NAME"
}

show_status() {
  log "Service status"
  systemctl --no-pager --full status "$APP_NAME" || true

  log "Recent logs"
  journalctl -u "$APP_NAME" -n 80 --no-pager || true
}

install_system_packages
install_node_if_needed
prepare_user
deploy_code
install_env_file
validate_env
install_app
install_systemd_service
show_status
