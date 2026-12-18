#!/bin/sh
set -eu
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo 'Run as root.' >&2; exit 1; }
case "$(uname -m):$(cat ARCH)" in
    aarch64:arm64|arm64:arm64|x86_64:amd64) ;;
    *) echo 'Architecture mismatch. Choose the matching release archive.' >&2; exit 1 ;;
esac
test -x root/usr/libexec/mashiro-measure || { echo 'Build a release archive first.' >&2; exit 1; }
for dep in ucode ubus lua flock sha256sum gzip jsonfilter; do
    command -v "$dep" >/dev/null || { echo "Missing $dep" >&2; exit 1; }
done
lua -e 'require("nixio");require("luci.jsonc");require("luci.model.uci")'
test -s /usr/share/ucode/luci/template/themes/argon/head.ut

base=/etc/mashiro-glass
head=/usr/share/ucode/luci/template/themes/argon/head.ut
nav=/usr/share/luci/menu.d/luci-base.json
menu=/www/luci-static/resources/menu-argon.js
assets=/www/luci-static/resources/mashiro
baseline=/usr/share/mashiro-glass/baseline.json
new=0
assets_only=0
[ "${1:-}" != "--assets-only" ] || assets_only=1
if [ "$assets_only" = 1 ] && [ ! -f "$base/original/head.ut" ]; then echo "A full first installation is required." >&2; exit 1; fi
if [ -s "$base/game.state" ]; then
    echo 'Exit game mode before upgrading its restore controls.' >&2
    exit 1
fi
tmp=$(mktemp -d /tmp/mashiro-glass.XXXXXX)
trap 'rm -f "$tmp"/hook "$tmp"/a "$tmp"/b "$tmp"/head "$tmp"/nav "$tmp"/baseline; rmdir "$tmp" 2>/dev/null || true' EXIT
[ "$(uci -q get luci.main.mediaurlbase)" = /luci-static/argon ] || { echo 'The active theme must be Argon.' >&2; exit 1; }
[ -s "$head" ] && [ -s "$nav" ]
[ ! -e "$base" ] || [ -f "$base/original/head.ut" ] || exit 1
if [ ! -e "$base" ]; then
    for entry in $(find root -type f); do
        dst="/${entry#root/}"
        [ ! -e "$dst" ] || { echo "Existing file: $dst" >&2; exit 1; }
    done
fi
if [ ! -f "$base/original/head.ut" ]; then
    [ ! -e "$base" ] || { echo 'Existing rollback state needs inspection.' >&2; exit 1; }
    for dst in "$assets/duskChart.js" "$assets/duskLayout.js" /www/luci-static/resources/view/mashiro/dusk.js "$assets/glass.css" "$assets/plot.js" "$assets/skin.js" "$assets/dusk.webp" /www/luci-static/resources/view/mashiro/overview.js /usr/libexec/rpcd/mashiro.dashboard /usr/share/luci/menu.d/luci-app-mashiro-glass.json /usr/share/rpcd/acl.d/luci-app-mashiro-glass.json "$baseline"; do
        [ ! -e "$dst" ] || { echo "Existing file: $dst" >&2; exit 1; }
    done
    [ "$(grep -Fc '</head>' "$head")" = 1 ]
    [ "$(grep -Fc '"preferred": "overview"' "$nav")" = 1 ]
    new=1
fi
# Capture the initial table before modifying LuCI. Only aggregate values survive.
if [ ! -f "$baseline" ]; then
    ucode -L "$PWD/root/usr/share/ucode" root/usr/libexec/rpcd/mashiro.dashboard call snapshot > "$tmp/a"
    sleep 2
    ucode -L "$PWD/root/usr/share/ucode" root/usr/libexec/rpcd/mashiro.dashboard call snapshot > "$tmp/b"
    ucode capture.uc "$tmp/a" "$tmp/b" > "$tmp/baseline"
fi
if [ "$new" = 1 ]; then
    mkdir -p "$base/original"; chmod 700 "$base"
    cp -p "$head" "$base/original/head.ut"
    cp -p "$nav" "$base/original/luci-base.json"
fi
cp uninstall.sh "$base/uninstall.sh"; chmod 700 "$base/uninstall.sh"
cp remove-extension.sh "$base/remove-extension.sh"; chmod 700 "$base/remove-extension.sh"
# Atomically replace individual files; on a failed first install restore native files.
rollback_on_error() {
    code=$?
    if [ "$code" -ne 0 ] && [ "$new" = 1 ]; then sh "$base/uninstall.sh" || true; fi
    rm -f "$tmp"/hook "$tmp"/a "$tmp"/b "$tmp"/head "$tmp"/nav "$tmp"/menu "$tmp"/baseline
    rmdir "$tmp" 2>/dev/null || true
    exit "$code"
}
trap rollback_on_error EXIT
put() {
    mkdir -p "$(dirname "$2")"
    cp "$1" "$2.mashiro-new"
    chmod "$3" "$2.mashiro-new"
    mv -f "$2.mashiro-new" "$2"
}
recorder_changed=0
page_menu=/usr/share/luci/menu.d/luci-app-mashiro-glass.json
page_menu_changed=0
cmp -s "root$page_menu" "$page_menu" || page_menu_changed=1
# Keep Argon's drawer bindings; only its unused full-tree fetch is deferred on
# Mashiro's own route. Other routes and embedded native tabs use the stock tree.
if [ -f "$menu" ] && ! grep -Fq '/* mashiro dashboard navigation */' "$menu"; then
    awk -v hook=menu-hook.js -v call='ui.menu.load().then(L.bind(this.render,this));' '
        { p=index($0,call); if (!p) { print; next }
          print substr($0,1,p-1); while ((getline s < hook)>0) print s; close(hook);
          print substr($0,p+length(call)); n++ }
        END { if(n!=1) exit 1 }
    ' "$menu" > "$tmp/menu" && {
        cp -p "$menu" "$base/original/menu-argon.js"
        put "$tmp/menu" "$menu" 644
        sha256sum "$menu" | cut -d' ' -f1 > "$base/menu.hash"
    }
fi
if [ "$assets_only" = 0 ]; then
    for unit in /etc/init.d/mashiro-recorder /usr/libexec/rpcd/mashiro.dashboard /usr/share/ucode/mashiro/archive.uc; do
        cmp -s "root$unit" "$unit" || recorder_changed=1
    done
fi
for f in $(find root -type f); do
    target=/"$(echo "$f" | cut -c6-)"
    if [ "$assets_only" = 1 ]; then
        case "$target" in /www/luci-static/resources/*|"$page_menu") ;; *) continue ;; esac
        if cmp -s "$f" "$target"; then continue; fi
    fi
    perm=644
    case "$target" in /usr/libexec/rpcd/*|/usr/libexec/mashiro-measure|/usr/libexec/mashiro-node-check|/etc/init.d/mashiro-recorder) perm=755;; esac
    if ! cmp -s "$f" "$target"; then put "$f" "$target" "$perm"; fi
done
# Retire the legacy secondary dashboard after updating its LuCI route.
if [ -x /etc/init.d/mashiro-lite ]; then /etc/init.d/mashiro-lite disable; fi
rm -f /etc/init.d/mashiro-lite /usr/share/ucode/mashiro/lite.uc /usr/share/mashiro-glass/lite.html "$base/lite-menu.hash"
if [ -d /tmp/mashiro-lite ] && [ ! -L /tmp/mashiro-lite ] && [ "$(ls -ldn /tmp/mashiro-lite | awk '{print $3}')" = 0 ]; then
    rm -f /tmp/mashiro-lite/*.html /tmp/mashiro-lite/*.gz /tmp/mashiro-lite/version /tmp/mashiro-lite/.lock
    rmdir /tmp/mashiro-lite 2>/dev/null || :
fi
if [ "$page_menu_changed" = 1 ]; then rm -f /tmp/luci-indexcache.*.json; fi
# Retire the first garden prototype's 2-D foliage plate after installing the
# instanced model generator. Current releases serve actual botanical geometry.
if [ -f "$assets/garden-engine.js" ]; then rm -f "$assets/garden-foliage.webp" "$assets/garden-relief.png"; fi
[ ! -e "$tmp/baseline" ] || put "$tmp/baseline" "$baseline" 644
version=$(sha256sum "$assets/glass.css" "$assets/canopy.css" "$assets/fern-shadow.svg" "$assets/"*.js "$assets/garden.wgsl" "$assets/garden.glsl" "$assets/garden-"*.webp "$assets/sky-"*.webp /www/luci-static/resources/view/mashiro/dusk.js | sha256sum | cut -c1-10)
# Retain native templates including authentication, CSRF, notices and plugin hooks.
sed "s/@@VERSION@@/$version/g" head-hook.ut > "$tmp/hook"
awk -v hook="$tmp/hook" -v version="$version" '
    /<!-- mashiro-glass asset -->/{next}
    /luci\.js\?v=/{sub(/luci\.js\?v=\{\{ version\.luciversion \}\}(-mashiro-[0-9a-f]+)?/, "luci.js?v={{ version.luciversion }}-mashiro-" version)}
    /<\/head>/{while ((getline line < hook) > 0) print line; close(hook)}
    {print}
' "$head" > "$tmp/head"
[ "$(grep -Fc 'mashiro-glass asset' "$tmp/head")" = 1 ]
put "$tmp/head" "$head" 644
if [ "$assets_only" = 1 ]; then
    sha256sum "$head" | cut -d' ' -f1 > "$base/head.hash"
    echo "LuCI display assets published."
    exit 0
fi
if [ "$new" = 1 ]; then
    sed 's/"preferred": "overview"/"preferred": "glass"/' "$nav" > "$tmp/nav"
    put "$tmp/nav" "$nav" 644
fi
sha256sum "$head" | cut -d' ' -f1 > "$base/head.hash"
sha256sum "$nav" | cut -d' ' -f1 > "$base/nav.hash"
rm -f /tmp/luci-indexcache.*.json
/etc/init.d/rpcd reload
i=0
until ubus -t 3 call mashiro.dashboard settings >/dev/null 2>&1; do
    i=$((i+1)); [ "$i" -lt 10 ] || exit 1; sleep 1
done
ubus -t 5 call mashiro.dashboard snapshot >/dev/null
/etc/init.d/mashiro-recorder enable
if [ "$recorder_changed" = 1 ] || ! /etc/init.d/mashiro-recorder running >/dev/null 2>&1; then
    /etc/init.d/mashiro-recorder restart
fi
ubus -t 6 call mashiro.ports list >/dev/null
ubus -v list mashiro.proxy | grep -q '"choose"'
ubus -v list mashiro.game | grep -q '"set_game"'
echo 'LuCI dashboard and snapshot service installed.'

