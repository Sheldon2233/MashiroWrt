#!/bin/sh
set -eu
umask 077
kind=$1
base=/etc/mashiro-glass
backup="$base/extension-$kind"
test -f "$base/original/head.ut"
test ! -e "$backup"
exec 8>/var/lock/mashiro-extensions.lock
flock -n 8
test ! -e "$backup"
if [ "$kind" = subscriptions ]; then
    test -x /usr/bin/curl
    test -f /usr/lib/lua/luci/model/mashiro_quota_notes.lua
    test -z "$(uci -q changes openclash)"
    exec 9>/var/lock/openclash_subs.lock
    flock -n 9
    # Leave preexisting schedules to the operator. Never silently override one.
    if uci -q show openclash | grep -qE "\.auto_update='(1|true|on|yes)'"; then
        echo "Disable subscription schedules before installing this extension." >&2
        exit 1
    fi
fi
while read -r id mode old digest target; do
    test "$(sha256sum "$id" | cut -d' ' -f1)" = "$digest"
    if [ "$old" = absent ]; then test ! -e "$target"
    else test "$(sha256sum "$target" | cut -d' ' -f1)" = "$old"; fi
    case "$target" in
        *.lua) lua -e "assert(loadfile('$id'))" ;;
        *.sh|/etc/init.d/*) sh -n "$id" ;;
        /usr/share/rpcd/ucode/luci) ucode -c -o check.ucb "$id" ;;
    esac
done < manifest
mkdir "$backup"
restore() {
    rc=$?
    trap - EXIT
    if [ "$rc" != 0 ]; then
        while read -r id mode old digest target; do
            if [ -f "$backup/$id" ]; then
                cp -p "$backup/$id" "$target.restore" && mv -f "$target.restore" "$target"
            elif [ "$old" = absent ]; then rm -f "$target"; fi
            rm -f "$target.mashiro-next"
        done < manifest
        [ "$kind" != subscriptions ] || rm -f /etc/mashiro-subguard/installed
        /etc/init.d/rpcd reload
        mv "$backup" "$backup.failed.$$"
    fi
    exit "$rc"
}
trap restore EXIT
cp manifest "$backup/"
while read -r id mode old digest target; do
    if [ "$old" != absent ]; then cp -p "$target" "$backup/$id"; fi
    cp "$id" "$target.mashiro-next"
    chmod "$mode" "$target.mashiro-next"
done < manifest
if [ "$kind" = subscriptions ]; then
    state=/etc/mashiro-subguard
    mkdir -p "$state/schedule"
    if [ ! -e "$state/ledger.json" ]; then /usr/libexec/mashiro-subguard.mashiro-next init; fi
    /usr/libexec/mashiro-subguard.mashiro-next status >/dev/null
fi
while read -r id mode old digest target; do
    mv -f "$target.mashiro-next" "$target"
done < manifest
if [ "$kind" = subscriptions ]; then
    /etc/init.d/openclash reload cron
    test -z "$(grep -F /usr/share/openclash/openclash.sh /etc/crontabs/root || :)"
    awk '{print $4 "  " $5}' manifest > "$state/installed"
else
    /etc/init.d/rpcd reload
    sleep 2
    ubus -t 5 call luci getFeatures >/dev/null
fi
echo "Installed $kind. Restore data: $backup"
