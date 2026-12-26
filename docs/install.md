# 在 ImmortalWrt 上安装 MashiroWrt

[返回首页](../README.md) · [发布与校验文件](https://github.com/Sheldon2233/MashiroWrt/releases/tag/v1.3.0) · [可选扩展](extensions.md)

这是通过 SSH 安装的 LuCI 界面包。请使用已有的 ImmortalWrt 系统。首次安装会备份 Argon 的页头和 LuCI 菜单，将仪表盘设为默认入口，安装 RPC 权限及采样服务。

想先看看界面，可以直接[在线体验](https://sheldon2233.github.io/MashiroWrt/)，也可以[下载离线演示 HTML](https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.3.0/MashiroWrt-1.3-preview.html)。演示使用虚构数据，所有开关和测速仅在页面内模拟，无需登录或连接路由器。

## 1 · 确认环境

**已验证适配龙物 S20 系列，实测机型为 CLX S20P（ARM64）。** 实机运行 ImmortalWrt 25.12 Snapshot、ucode LuCI 和 Argon。其他 S20 变体仍需分别验证。x86_64 提供交叉编译包。

不同固件会调整主题文件和依赖包名，请以路由器上的检查结果为准。先在 LuCI「系统 → 备份与升级」导出自己的备份，留在本地。安装期间保持 SSH 可用。

在路由器上运行以下检查。

```sh
uname -m
df -h /tmp /overlay
uci -q get luci.main.mediaurlbase
ls -l /usr/share/ucode/luci/template/themes/argon/head.ut /usr/share/luci/menu.d/luci-base.json
grep -F '"preferred": "overview"' /usr/share/luci/menu.d/luci-base.json
for dep in ucode ubus lua flock jsonfilter sha256sum gzip; do command -v "$dep" || echo "缺少 $dep"; done
lua -e 'require("nixio"); require("luci.jsonc"); require("luci.model.uci")'
ucode -e 'import { statvfs } from "luci.core"; import { connect } from "ubus"; print(type(statvfs)," ",type(connect),"\\n")'
```

- 主题应输出 `/luci-static/argon`，两个文件可读。首次安装前菜单中应能找到默认 overview，已安装的设备通常显示 glass。主题缺失时，从当前固件对应的软件源安装 Argon 并在 LuCI 中启用。仅有 Lua 版 `head.htm` 的旧主题需要先迁移。
- 建议为下载及解压预留至少 32 MiB 的 `/tmp` 和 20 MiB 的可写空间。历史记录可使用另行挂载的 `/opt`，识别 ext2/3/4、F2FS、Btrfs 或 XFS 块设备。未挂载时仍可看实时图。安装器不会分区或格式化磁盘。
- 接口归属识别用到支持 JSON 的 `ip`、`bridge` 和 Linux 网桥转发表。可选节点详情和境外测速需要 OpenClash、Mihomo、Ruby 及 YAML 支持。测速会实际消耗流量。

## 2 · 下载并核对校验值

可在电脑上下载对应的压缩包和 SHA-256 清单，用 SCP 上传到路由器的 `/tmp`。也可以在路由器上直接运行以下脚本，需要具备 HTTPS 和有效的 CA 证书。[SHA256SUMS](https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.3.0/SHA256SUMS)

```sh
set -e
case "$(uname -m)" in
    aarch64|arm64) arch=arm64 ;;
    x86_64) arch=amd64 ;;
    *) echo "当前架构没有预编译包"; exit 1 ;;
esac
cd /tmp
pkg="MashiroWrt-linux-$arch.tar.gz"
base=https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.3.0
wget -O "$pkg" "$base/$pkg"
wget -O SHA256SUMS "$base/SHA256SUMS"
expected=$(awk -v name="$pkg" '$2==name {print $1}' SHA256SUMS)
test -n "$expected"
test "$(sha256sum "$pkg" | cut -d' ' -f1)" = "$expected"
echo "SHA-256 OK"
```

手工上传的用户可以跳过两行 `wget`。看到 `SHA-256 OK` 后，在同一个 SSH 窗口继续。

## 3 · 安装与验收

```sh
stage=$(mktemp -d /tmp/mashiro-install.XXXXXX)
tar -xzf "$pkg" -C "$stage"
sh "$stage/install.sh"
/etc/init.d/mashiro-recorder running
ubus call mashiro.dashboard snapshot | jsonfilter -e '@.cpu.cores' -e '@.ram.available'
ubus call mashiro.game game_status
```

首次安装会重载 rpcd。若浏览器会话失效，重新登录 LuCI。打开仪表盘，检查时间和曲线是否随采样刷新。临时安装目录和下载包位于 RAM 文件系统，重启时清理。

| 入口 | 路径 |
| --- | --- |
| 完整仪表盘 | `/cgi-bin/luci/admin/status/glass` |
| 原生总览 | `/cgi-bin/luci/admin/status/overview?mashiro_native=1` |

## 4 · 升级与卸载

**从 1.2 升级到 1.3**，完成第 2 节校验后即可使用下方的界面升级命令，保留现有后台和配置。

**从 1.1 升级到 1.3**，请先完成第 2 节，再按第 3 节执行完整安装。游戏模式需要更新后台脚本和 RPC 权限。无需先卸载，脚本会保留首次安装前的主题备份。升级或卸载前请退出游戏模式，等待面板确认已恢复。

若仅想更新主题、保留当前后台，可在完成第 2 节校验后改用下列命令。1.1 版后台无法提供游戏开关。

```sh
stage=$(mktemp -d /tmp/mashiro-install.XXXXXX)
tar -xzf "$pkg" -C "$stage"
sh "$stage/install.sh" --assets-only
```

卸载仪表盘时运行以下命令。

```sh
sh /etc/mashiro-glass/uninstall.sh
```

卸载会停止采样器，恢复原生菜单与主题入口。独立数据盘的历史记录、用户自建的配额文件和订阅限额账本会保留。若检测到扩展关联的上游文件已被其他版本修改，先核对脚本提示的备份路径再继续。

**常见问题**　历史图为空时先检查 `mount | grep ' /opt '`，再确认 `ubus call mashiro.dashboard snapshot | jsonfilter -e '@.archive.status'`。硬件缺少相应温度或存储信息时，部分读数会显示为占位符。没有独立数据分区时，存储卡优先显示可写层容量。

## 游戏模式

**实验功能，默认关闭。** 使用前请确认本机有原生 OpenClash 和可正常启动的本地配置，网络使用 dnsmasq、fw4 和 nftables。后台需要 `setsid`、`flock`、`timeout`、`ip`、`nft` 和 `nslookup`。管理员还需具备 `mashiro.game` 写入权限。多 WAN、其他透明代理或自定义 DNS 链路请先检查兼容性。

1. 保存或撤销 LuCI 待应用的更改。使用局域网管理地址登录，停止正在进行的节点测速。
2. 点击 OpenClash 控制台右侧的游戏开关，等待状态显示「直连」和「接管关闭」。这台路由器下的所有设备都会受影响，已有代理连接可能断开。终端若缓存了 Fake-IP，重新打开游戏或重连网络后再试。
3. 退出时再次点击开关。路由器会恢复此前的 DNS 和 OpenClash 设置，核对策略、UDP 和接管方式。切换任务在路由器本地完成，关掉浏览器不会撤销它。

**转发路径**　保留 LAN 地址、NAT 和防火墙。OpenClash 停止后，暂停 dnsmasq 的强制 DNS 重定向，使用原生本地解析。切换时会向本机 DNS 查询 `www.qq.com` 来检查解析。支持 nftables 时，会为经过软件转发、长度不超过 768 字节且使用默认 DSCP 的双向 TCP / UDP 包设置 CS4 和本机优先级。硬件转发的流量可能跳过该规则，实际效果还取决于队列与上游网络。

**恢复**　若进入时检测到代理规则残留、默认路由丢失或 DNS 检查失败，后台会尝试回退。若恢复时核心无法启动，请检查原生 OpenClash 日志和本地配置，再点开关重试。可从局域网 SSH 查看状态。

```sh
ubus call mashiro.game game_status
```

若返回 `owned: true` 且当前没有切换任务，也可以从 SSH 请求恢复，然后再次查询进度。

```sh
ubus call mashiro.game set_game '{"enabled":false}'
ubus call mashiro.game game_status
```

看到 `state` 为 `off` 且 `owned` 为 `false` 后再卸载。恢复记录保存在路由器本地，请勿在游戏模式中删除这些文件。实机已核对控制面板和只读状态，模式往返与异常恢复使用隔离模拟验证。
