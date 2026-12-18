#!/bin/sh
set -eu
base=/etc/mashiro-glass
if [ -s "$base/game.state" ]; then
    echo 'Exit game mode before removing its restore control.' >&2
    exit 1
fi
head=/usr/share/ucode/luci/template/themes/argon/head.ut
nav=/usr/share/luci/menu.d/luci-base.json
[ -s "$base/original/head.ut" ] && [ -s "$base/original/luci-base.json" ] || { echo 'No original LuCI backup found.' >&2; exit 1; }
rm -f /usr/libexec/rpcd/mashiro.game /etc/hotplug.d/iface/97-mashiro-game
restore() {
    target=$1; original=$2; sum=$3; mode=$4
    if [ ! -f "$sum" ] || [ "$(sha256sum "$target" | cut -d' ' -f1)" = "$(cat "$sum")" ]; then
        cp -p "$original" "$target.mashiro-restore"
    elif [ "$mode" = head ]; then
        sed -E '/<!-- mashiro-glass asset -->/d; s/(luci\.js\?v=\{\{ version\.luciversion \}\})-mashiro-[0-9a-f]+/\1/' "$target" > "$target.mashiro-restore"
    else
        sed 's/"preferred": "glass"/"preferred": "overview"/' "$target" > "$target.mashiro-restore"
    fi
    mv -f "$target.mashiro-restore" "$target"
}
for kind in subscriptions features; do
    if [ -s "$base/extension-$kind/manifest" ]; then
        sh "$base/remove-extension.sh" "$kind"
    fi
done
[ ! -x /usr/libexec/mashiro-measure ] || /usr/libexec/mashiro-measure uninstall
rm -f /www/luci-static/resources/mashiro/selectUi.js /www/luci-static/resources/mashiro/selectUi.js.mashiro-new
rm -f /usr/libexec/mashiro-node-check /usr/libexec/mashiro-node-check.mashiro-new
if [ -x /etc/init.d/mashiro-recorder ]; then /etc/init.d/mashiro-recorder stop; /etc/init.d/mashiro-recorder disable; fi
rm -f /tmp/mashiro-telemetry/snapshot.json /tmp/mashiro-telemetry/snapshot.next
for asset in canopy.css fern-shadow.svg garden.js garden-render.js garden-plants.js garden-faces.js garden-engine.js garden.wgsl garden.glsl garden-light.webp garden-dark.webp garden-light-hd.webp garden-dark-hd.webp garden-cupola.webp garden-orbit-light.webp garden-orbit-dark.webp garden-foliage.webp garden-relief.png; do
    rm -f "/www/luci-static/resources/mashiro/$asset" "/www/luci-static/resources/mashiro/$asset.mashiro-new"
done
rm -f /usr/lib/lua/luci/model/mashiro_quota_notes.lua /www/luci-static/resources/mashiro/sky-light.webp /www/luci-static/resources/mashiro/sky-dark.webp
restore "$head" "$base/original/head.ut" "$base/head.hash" head
if [ -x /etc/init.d/mashiro-lite ]; then /etc/init.d/mashiro-lite disable; fi
rm -f /etc/init.d/mashiro-lite /usr/share/ucode/mashiro/lite.uc /usr/share/mashiro-glass/lite.html
if [ -d /tmp/mashiro-lite ] && [ ! -L /tmp/mashiro-lite ] && [ "$(ls -ldn /tmp/mashiro-lite | awk '{print $3}')" = 0 ]; then
    rm -f /tmp/mashiro-lite/*.html /tmp/mashiro-lite/*.gz /tmp/mashiro-lite/version /tmp/mashiro-lite/.lock
    rmdir /tmp/mashiro-lite 2>/dev/null || :
fi
rm -f "$base/lite-menu.hash"
restore "$nav" "$base/original/luci-base.json" "$base/nav.hash" nav
menu=/www/luci-static/resources/menu-argon.js
if [ -f "$base/original/menu-argon.js" ] && [ -f "$base/menu.hash" ]; then
    if [ "$(sha256sum "$menu" | cut -d' ' -f1)" = "$(cat "$base/menu.hash")" ]; then
        cp -p "$base/original/menu-argon.js" "$menu.mashiro-restore" && mv -f "$menu.mashiro-restore" "$menu"
    elif grep -Fq '/* mashiro dashboard navigation */' "$menu"; then
        awk '/^\/\* mashiro dashboard navigation \*\// { skip=1; print "ui.menu.load().then(L.bind(this.render,this));"; next }
             /^\/\* end mashiro dashboard navigation \*\// { skip=0; next } !skip { print }' "$menu" > "$menu.mashiro-restore"
        chmod 644 "$menu.mashiro-restore" && mv -f "$menu.mashiro-restore" "$menu"
    fi
    rm -f "$base/original/menu-argon.js" "$base/menu.hash"
fi
for file in /www/luci-static/resources/mashiro/designV2.js /usr/libexec/rpcd/mashiro.measure /usr/libexec/mashiro-measure /www/luci-static/resources/mashiro/measurements.js /www/luci-static/resources/mashiro/fonts/inter-variable.woff2 /www/luci-static/resources/mashiro/fonts/han-core.woff2 /www/luci-static/resources/mashiro/fonts/han-extra.woff2 /www/luci-static/resources/mashiro/fonts/inter-OFL.txt /www/luci-static/resources/mashiro/fonts/noto-OFL.txt /www/luci-static/resources/mashiro/sharedUi.js /www/luci-static/resources/mashiro/nodeCatalog.js /www/luci-static/resources/mashiro/subDefaults.js /usr/share/mashiro-glass/node-info.rb /tmp/mashiro-telemetry/node-info.tsv /var/lock/mashiro-node-info.lock /www/luci-static/resources/mashiro/clipboard.svg /www/luci-static/resources/mashiro/ethernet.svg /www/luci-static/resources/mashiro/hardware.js /etc/init.d/mashiro-recorder /usr/libexec/rpcd/mashiro.ports /usr/libexec/rpcd/mashiro.proxy /usr/share/ucode/mashiro/archive.uc /www/luci-static/resources/mashiro/telemetry.js /www/luci-static/resources/mashiro/proxyDesk.js /tmp/mashiro-telemetry/live.json /tmp/mashiro-telemetry/live.next /www/luci-static/resources/mashiro/duskChart.js /www/luci-static/resources/mashiro/duskLayout.js /www/luci-static/resources/view/mashiro/dusk.js /www/luci-static/resources/mashiro/glass.css /www/luci-static/resources/mashiro/dusk.webp /www/luci-static/resources/mashiro/plot.js /www/luci-static/resources/mashiro/skin.js /www/luci-static/resources/view/mashiro/overview.js /usr/share/rpcd/acl.d/luci-app-mashiro-glass.json /usr/share/luci/menu.d/luci-app-mashiro-glass.json /usr/libexec/rpcd/mashiro.dashboard /usr/share/mashiro-glass/baseline.json; do
    rm -f "$file" "$file.mashiro-new"
done
if [ -r "$base/previous-mode" ] && [ "$(uci -q get 'argon.@global[0].mode')" = light ] && [ -z "$(uci -q changes argon)" ]; then
    previous=$(cat "$base/previous-mode")
    case "$previous" in
        __unset__) uci -q delete 'argon.@global[0].mode';;
        light|dark|normal) uci set "argon.@global[0].mode=$previous";;
    esac
    uci commit argon
fi
rm -f "$base/previous-mode" "$base/remove-extension.sh"
features=/usr/share/rpcd/ucode/luci
if [ -f "$base/features.hash" ] && [ -f "$base/original/luci-rpc.uc" ] &&
   [ "$(sha256sum "$features" | cut -d' ' -f1)" = "$(cat "$base/features.hash")" ]; then
    cp -p "$base/original/luci-rpc.uc" "$features.mashiro-restore" && mv -f "$features.mashiro-restore" "$features"
    rm -f "$base/original/luci-rpc.uc" "$base/features.hash" "$base/luci-software-capabilities.json" "$base/luci-software-capabilities.json.lock"
fi
rm -f "$base/original/head.ut" "$base/original/luci-base.json" "$base/head.hash" "$base/nav.hash" "$base/uninstall.sh"
rmdir "$base/original" "$base" /www/luci-static/resources/mashiro/fonts /www/luci-static/resources/mashiro /www/luci-static/resources/view/mashiro /usr/share/mashiro-glass 2>/dev/null || true
rm -f /tmp/luci-indexcache.*.json
/etc/init.d/rpcd reload
echo 'Native LuCI overview and theme restored.'

