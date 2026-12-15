#!/bin/sh
set -eu
case "${1:-}" in subscriptions|features) kind=$1 ;; *) exit 2 ;; esac
backup="/etc/mashiro-glass/extension-$kind"
exec 8>/var/lock/mashiro-extensions.lock
flock -n 8
if [ "$kind" = subscriptions ]; then
    exec 9>/var/lock/openclash_subs.lock
    flock -n 9
fi
test -s "$backup/manifest"
while read -r id mode old digest target; do
    if [ "$old" != absent ]; then
        test "$(sha256sum "$backup/$id" | cut -d' ' -f1)" = "$old"
    fi
    current=absent
    [ ! -f "$target" ] || current=$(sha256sum "$target" | cut -d' ' -f1)
    if [ "$current" != "$digest" ] && [ "$current" != "$old" ]; then
        echo "Changed since installation: $target. Check the backup in $backup." >&2
        exit 1
    fi
done < "$backup/manifest"
while read -r id mode old digest target; do
    if [ "$old" = absent ]; then
        rm -f "$target"
    else
        cp -p "$backup/$id" "$target.mashiro-restore"
        mv -f "$target.mashiro-restore" "$target"
    fi
done < "$backup/manifest"
if [ "$kind" = subscriptions ]; then
    rm -f /etc/mashiro-subguard/installed
    /etc/init.d/openclash reload cron
else
    rm -f /etc/mashiro-glass/luci-software-capabilities.json /etc/mashiro-glass/luci-software-capabilities.json.lock
    /etc/init.d/rpcd reload
fi
while read -r id mode old digest target; do rm -f "$backup/$id"; done < "$backup/manifest"
rm -f "$backup/manifest"
rmdir "$backup"
