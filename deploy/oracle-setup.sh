#!/usr/bin/env bash
# One-command install / update of the bot on an Oracle Cloud (Always Free) Ubuntu VM.
#
#   First time (from your PC):
#     scp -i KEY .env ubuntu@IP:~/bot.env
#     ssh -i KEY ubuntu@IP 'curl -fsSL https://raw.githubusercontent.com/DakshDAVE77/whatsapp_bot/main/deploy/oracle-setup.sh | bash'
#   Update after a git push: run the same ssh line again.
#
# Result: the bot runs as a systemd service (restarts on crash/reboot) behind Caddy,
# which gets a free HTTPS certificate for https://<ip-with-dashes>.sslip.io (or $DOMAIN).
# Webhook URL for Meta: https://<that domain>/webhook
set -euo pipefail

REPO=${REPO:-https://github.com/DakshDAVE77/whatsapp_bot.git}
DIR=/opt/genre-bot
ME=$(id -un)

need() { command -v "$1" >/dev/null 2>&1; }

# --- packages: git, Node 22, Caddy ---
if ! need node || [[ $(node -v) != v22* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs git
fi
if ! need caddy; then
  sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update && sudo apt-get install -y caddy
fi

# --- code ---
if [[ -d $DIR/.git ]]; then
  git -C "$DIR" pull --ff-only
else
  sudo mkdir -p "$DIR" && sudo chown "$ME" "$DIR"
  git clone "$REPO" "$DIR"
fi
cd "$DIR"
npm ci --omit=dev
if [[ -f ~/bot.env ]]; then mv ~/bot.env "$DIR/.env"; fi
[[ -f $DIR/.env ]] || { echo "No $DIR/.env: copy your .env to ~/bot.env first (see top of this script)." >&2; exit 1; }
chmod 600 "$DIR/.env"

# --- firewall: Oracle's Ubuntu image rejects everything except SSH ---
for p in 80 443; do
  if ! sudo iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null; then
    n=$(sudo iptables -L INPUT --line-numbers | awk '/REJECT/{print $1; exit}')
    sudo iptables -I INPUT "${n:-1}" -p tcp --dport $p -j ACCEPT
  fi
done
if need netfilter-persistent; then sudo netfilter-persistent save >/dev/null; fi

# --- HTTPS reverse proxy ---
IP=$(curl -fsS https://api.ipify.org)
DOMAIN=${DOMAIN:-${IP//./-}.sslip.io}
echo "$DOMAIN {
  reverse_proxy localhost:3000
}" | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl reload caddy || sudo systemctl restart caddy

# --- service ---
sudo tee /etc/systemd/system/genre-bot.service >/dev/null <<EOF
[Unit]
Description=GEN-RE WhatsApp bot
After=network-online.target
Wants=network-online.target

[Service]
User=$ME
WorkingDirectory=$DIR
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable genre-bot >/dev/null
sudo systemctl restart genre-bot

sleep 5
curl -fsS localhost:3000/health && echo
echo "Bot running. Webhook URL: https://$DOMAIN/webhook   Logs: journalctl -u genre-bot -f"
