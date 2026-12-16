# 在 ImmortalWrt 上安装 MashiroWrt

[返回首页](../README.md) · [发布与校验文件](https://github.com/Sheldon2233/MashiroWrt/releases/tag/v1.1.0) · [可选扩展](extensions.md)

这是通过 SSH 安装的 LuCI 界面包。请使用已有的 ImmortalWrt 系统。首次安装会备份 Argon 的页头和 LuCI 菜单，将仪表盘设为默认入口，安装 RPC 权限及采样服务。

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

- 主题应输出 `/luci-static/argon`，两个文件可读，菜单中能找到默认 overview。主题缺失时，从当前固件对应的软件源安装 Argon 并在 LuCI 中启用。仅有 Lua 版 `head.htm` 的旧主题需要先迁移。
- 建议为下载及解压预留至少 32 MiB 的 `/tmp` 和 20 MiB 的可写空间。历史记录可使用另行挂载的 `/opt`，识别 ext2/3/4、F2FS、Btrfs 或 XFS 块设备。未挂载时仍可看实时图。安装器不会分区或格式化磁盘。
- 接口归属识别用到支持 JSON 的 `ip`、`bridge` 和 Linux 网桥转发表。可选节点详情和境外测速需要 OpenClash、Mihomo、Ruby 及 YAML 支持。测速会实际消耗流量。

## 2 · 下载并核对校验值

可在电脑上下载对应的压缩包和 SHA-256 清单，用 SCP 上传到路由器的 `/tmp`。也可以在路由器上直接运行以下脚本，需要具备 HTTPS 和有效的 CA 证书。[SHA256SUMS](https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.1.0/SHA256SUMS)

```sh
set -e
case "$(uname -m)" in
    aarch64|arm64) arch=arm64 ;;
    x86_64) arch=amd64 ;;
    *) echo "当前架构没有预编译包"; exit 1 ;;
esac
cd /tmp
pkg="MashiroWrt-linux-$arch.tar.gz"
base=https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.1.0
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
```

首次安装会重载 rpcd。若浏览器会话失效，重新登录 LuCI。打开仪表盘，检查时间和曲线是否随采样刷新。临时安装目录和下载包位于 RAM 文件系统，重启时清理。

| 入口 | 路径 |
| --- | --- |
| 完整仪表盘 | `/cgi-bin/luci/admin/status/glass` |
| 原生总览 | `/cgi-bin/luci/admin/status/overview?mashiro_native=1` |

## 4 · 升级与卸载

已有 MashiroWrt 时，可以在完成第 2 节的校验后，仅更新 1.1 的界面文件。这个方式沿用已安装的 RPC、采样器及 OpenClash 扩展，并移除旧版轻量总览入口。脚本保留首次安装前的主题备份。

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
