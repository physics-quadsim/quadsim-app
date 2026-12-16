#!/usr/bin/env bash
# Запуск от root на сервере с quadsim.service и Caddy.
set -euo pipefail
umask 077
if [[ $EUID != 0 ]]; then
    echo 'Запустите от root на сервере QuadSim.' >&2
    exit 1
fi

service=quadsim.service
env_file=/etc/quadsim-admin.env
drop_dir=/etc/systemd/system/$service.d
drop_file=$drop_dir/admin.conf
if [[ -f $env_file && ${1:-} != --rotate ]]; then
    echo 'Панель уже настроена. Для замены ссылки запустите скрипт с --rotate.' >&2
    exit 1
fi
if [[ -e $drop_file ]] && ! grep -Fxq '# QuadSim session admin' "$drop_file"; then
    echo "Проверьте существующий файл $drop_file. Он оставлен без изменений." >&2
    exit 1
fi
systemctl cat "$service" >/dev/null
read -rp 'Домен QuadSim без https:// и пути (например, sim.example.org) — ' domain
if [[ ! $domain =~ ^[a-zA-Z0-9.-]+(:[0-9]+)?$ ]]; then
    echo 'Укажите только домен и, при необходимости, порт.' >&2
    exit 1
fi

# В окружение сервиса попадает только хеш ключа.
link=$(python3 - "$env_file" <<'PY'
import hashlib, os, secrets, sys, tempfile, uuid
panel = uuid.uuid4()
key = secrets.token_urlsafe(32)
with tempfile.NamedTemporaryFile(mode="w", dir="/etc", delete=False) as f:
    print(f"QUADSIM_ADMIN_ID={panel}", file=f)
    print(f"QUADSIM_ADMIN_HASH={hashlib.sha256(key.encode()).hexdigest()}", file=f)
os.replace(f.name, sys.argv[1])
print(f"/admin/{panel}#{key}")
PY
)
mkdir -p "$drop_dir"
cat > "$drop_file" <<EOF
# QuadSim session admin
[Service]
StateDirectory=quadsim-sessions
StateDirectoryMode=0700
Environment="QUADSIM_STATE_DIR=/var/lib/quadsim-sessions"
EnvironmentFile=$env_file
EOF
printf 'Сохраните полную ссылку в менеджере паролей. Она выводится один раз.\nhttps://%s%s\n' "$domain" "$link"
systemctl daemon-reload
systemctl restart "$service"
systemctl is-active "$service"
