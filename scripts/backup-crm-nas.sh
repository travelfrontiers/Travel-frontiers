#!/usr/bin/env bash
# Run locally on the NAS during a quiet period. No services are stopped.
# Archives include private customer data and the shared Supabase database.
set -euo pipefail
umask 077
root=${1:?Indica uma pasta privada de backups existente no NAS}
[[ -d $root && -w $root ]] || exit 1
root=$(realpath "$root")
mount_path() {
  local path
  path=$(docker inspect --format "{{range .Mounts}}{{if eq .Destination \"$2\"}}{{.Source}}{{end}}{{end}}" "$1")
  [[ -n $path && -d $path && $path != / ]] || return 1
  realpath "$path"
}
storage=$(mount_path supabase-storage /var/lib/storage)
documents=$(mount_path tf-crm-files /data)
for source in "$storage" "$documents"; do
  [[ "$root/" != "$source/"* ]] || { echo "A pasta de destino está dentro da origem." >&2; exit 1; }
done
dest=$(mktemp -d "$root/crm-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
cd "$dest"
touch INCOMPLETE
docker exec supabase-db pg_dump -U postgres -d postgres --format=custom >postgres.dump
docker exec -i supabase-db pg_restore --list <postgres.dump >catalog.txt
grep -q 'TABLE DATA public crm_trips ' catalog.txt
docker exec -i supabase-db pg_restore --file=- <postgres.dump >/dev/null
tar -C "$storage" -cf storage.tar .
tar -C "$documents" -cf documents.tar .
tar -tf storage.tar >/dev/null
tar -tf documents.tar >/dev/null
sha256sum postgres.dump storage.tar documents.tar catalog.txt >SHA256SUMS
sha256sum -c SHA256SUMS
mv INCOMPLETE VERIFIED_ARCHIVES
printf 'Arquivos verificados em %s. Testa o restauro numa instância isolada.\n' "$dest"
