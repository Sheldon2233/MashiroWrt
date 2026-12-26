<a href="docs/gallery.md"><img align="right" src="docs/assets/mashiro.svg" width="100" height="100" alt="MashiroWrt 界面图集"></a>

# MashiroWrt

为 [ImmortalWrt](https://github.com/immortalwrt/immortalwrt) 设计的中文网络仪表盘，基于 [LuCI](https://github.com/openwrt/luci) 和 [Argon](https://github.com/jerrykuku/luci-theme-argon)。同屏查看流量曲线、终端拓扑与 OpenClash 状态。

<p>
  <a href="https://github.com/Sheldon2233/MashiroWrt/releases/tag/v1.3.0"><img src="docs/assets/release.svg" height="36" alt="下载 1.3"></a>&nbsp;
  <a href="https://sheldon2233.github.io/MashiroWrt/"><img src="docs/assets/preview.svg" height="36" alt="在线体验"></a>&nbsp;
  <a href="docs/install.md"><img src="docs/assets/install.svg" height="36" alt="安装指南"></a>&nbsp;
  <a href="docs/gallery.md"><img src="docs/assets/gallery.svg" height="36" alt="界面图集"></a>&nbsp;
  <a href="docs/extensions.md"><img src="docs/assets/extensions.svg" height="36" alt="可选扩展"></a>&nbsp;
  <a href="https://github.com/Sheldon2233/MashiroWrt/issues"><img src="docs/assets/issues.svg" height="36" alt="问题反馈"></a>
</p>

<a href="https://sheldon2233.github.io/MashiroWrt/" title="打开 MashiroWrt 在线演示">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/day-night.png">
    <img src="docs/theme-reveal.png" width="100%" alt="MashiroWrt 状态仪表盘。以右上角主题按钮为圆心，日间樱花与夜间星空依次展开。">
  </picture>
</a>

<p align="center">
  <a href="docs/day.png">日间</a> · <a href="docs/dashboard.png">夜间</a> · <a href="docs/day-night.png">静态对比</a> · <a href="docs/gallery.md#完整页面">全页</a> · <a href="docs/mobile.png">手机</a>
</p>

**[打开在线演示 ↗](https://sheldon2233.github.io/MashiroWrt/)**　无需下载或登录。点击右上角的月亮，看花瓣变成流星。也可以在「设备拓扑」拖动终端，或长按顶部的 OpenClash 卡片试用游戏模式。

宽屏下，左侧测速，右侧查看设备拓扑。手机上先显示测速，再显示拓扑。下滚时，四张状态卡会在原位缩小，关键数值始终可见。

演示中的设备、地址、节点、订阅用量和日志均为虚构数据。测速和设置变更只在当前页面模拟，不会连接你的路由器或访问订阅服务。刷新页面即可重置。需要离线使用时，可[下载单文件 HTML](https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.3.0/MashiroWrt-1.3-preview.html)。

## 下载与安装

**龙物 S20 系列已实机验证，测试机型为 CLX S20P（ARM64）。** 测试环境为 ImmortalWrt 25.12 Snapshot、ucode LuCI 和 Argon。其他 S20 变体及 x86_64 设备仍需核对兼容性。

这是安装到现有系统上的 LuCI 界面包。请通过 SSH 安装，**不要将压缩包刷入固件分区**。

| 设备架构 | `uname -m` | 版本 1.3.0 |
| --- | --- | --- |
| ARM64 · CLX S20P | `aarch64` 或 `arm64` | [下载 ARM64 安装包](https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.3.0/MashiroWrt-linux-arm64.tar.gz) |
| AMD64 · 交叉编译 | `x86_64` | [下载 AMD64 安装包](https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.3.0/MashiroWrt-linux-amd64.tar.gz) |

1. 备份路由器配置，按[安装指南](docs/install.md)核对依赖，并用 [SHA256SUMS](https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.3.0/SHA256SUMS) 校验安装包。
2. 解压后运行 `sh install.sh`。从 1.1 升级也请执行完整安装，以同步游戏模式后台和 RPC 权限。
3. 登录 LuCI，打开 `/cgi-bin/luci/admin/status/glass`。侧栏底部的「全部 LuCI 功能」可返回原生界面。

[版本说明](https://github.com/Sheldon2233/MashiroWrt/releases/tag/v1.3.0) · [升级与卸载](docs/install.md) · [OpenClash 扩展与 Windows 回环入口](docs/extensions.md)

## 在仪表盘上排查网络

[日间完整长图](docs/full-day.png) · [夜间完整长图](docs/full-night.png) · [手机首屏](docs/mobile.png)

### 卡顿时，先对齐时间

把鼠标放在曲线上，竖线和圆点会标出那一刻的读数。可以把 WAN 切到历史区间，查看下行跌落的时刻，另外三张图继续显示实时数据。向下滚动时，顶部四张卡片沿原列收起，与侧栏保留相同的上边距。

| 日间 · 展开与收起 | 夜间 · 展开与收起 |
| :---: | :---: |
| [![日间卡片滚动动画](docs/fold-day.gif)](docs/fold-day.gif) | [![夜间卡片滚动动画](docs/fold.gif)](docs/fold.gif) |

### 接入设备后，点选网口

查看协商速率，按接口筛选终端，一键复制 IP 或 MAC。拓扑中的设备可以拖动，点击即可查看详情。

<a href="docs/gallery.md#端口与拓扑">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/network-night.png">
    <img src="docs/network-day.png" width="100%" alt="接口、协商速率、终端地址和上下游拓扑">
  </picture>
</a>

[查看端口切换动图](docs/port-selection.gif) · [无线与常用配置](docs/settings.png) · [存储空间及物理分区](docs/storage.png)

### OpenClash · 按策略组测速

选中策略组后，一键测量组内节点，点击列名按延迟排序。示例中的「云杉」有 16 条线路，13 条通过 IPv6 HTTPS 探测。当前选中的「新加坡 · 晨光 02」延迟为 46 ms。节点表下方并排显示订阅用量和运行日志，手机上按顺序展开。

<a href="docs/gallery.md#openclash-控制台">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/openclash-night.png">
    <img src="docs/openclash-day.png" width="100%" alt="虚构订阅的节点、IPv6 TCP 状态、延迟、用量和运行日志">
  </picture>
</a>

**订阅与隐私**　首页读取本地记录。安装[订阅扩展](docs/extensions.md)后，手动点击「刷新订阅」或「查询用量」才会访问订阅链接。每个订阅独立计算滚动 24 小时内的 50 次请求上限，重定向逐跳计数。总量未知时不显示虚构百分比。实际管理页包含设备和线路信息，分享截图前请检查这些字段。

### 游戏模式 · 实验功能

右键或长按顶部 OpenClash 卡片，或直接在控制台切换「游戏模式」。开启后暂停 OpenClash，检查代理规则、默认路由和 DNS。退出时恢复原有策略、UDP 和接管设置，并回读运行状态。

**开关影响整台路由器，现有代理连接可能中断。** 路由、NAT 和防火墙保留。双向切换和失败回退已通过隔离模拟，游戏中的时延与丢包改善尚未实测。[工作方式与恢复步骤](docs/install.md#游戏模式)

<p align="center"><a href="docs/install.md#游戏模式"><img src="docs/game-mode.gif" width="334" alt="游戏模式从规则和 TUN 切到直连、关闭接管，再恢复原模式"></a></p>

## 一次采样，多处查看

| 路由器负责 | 浏览器负责 |
| --- | --- |
| 一个采样器读取系统和接口计数器，原子替换内存快照。多个标签页共享数据。 | 曲线绘制、卡片动画和拓扑交互。滚动过程中无需逐帧访问路由器。 |
| 默认约每 3 秒采样一次。低内存时延长间隔。独立挂载的可写 `/opt` 可保存约 24 小时历史。 | 蕨园由实例化叶片和多层景深组成。浏览器支持时使用独立 Worker 和 OffscreenCanvas 绘制。 |

<details>
<summary>展开首屏加载与 CPU 使用率测试记录</summary>

同一台四核 ARM64 路由器，桌面 Chrome 模拟 390 × 844 视口，登录后各测两次。表中记录从导航到首屏读数出现的耗时和打开阶段最高一秒的整机 CPU 使用率。测试机启用了可选的 LuCI 功能缓存。

| 开发版本 | 首屏读数 | 整机 CPU 峰值 |
| --- | ---: | ---: |
| 优化前 | 1.63–1.64 秒 | 24.8–26.7% |
| 优化后 | 0.52–0.61 秒 | 5.5% |

这些数字来自开发环境，当前发布包经过通用化处理。无线延迟、插件版本、浏览器和设备都会影响实际表现。

</details>

## 从源码构建

使用 Python 3.10+、Go 1.24+，在仓库根目录执行以下命令。生成物和 SHA-256 校验文件位于 `dist/`。

```sh
python3 tools/build.py all
```

<details>
<summary>项目目录与演示渲染</summary>

| 目录 | 内容 |
| --- | --- |
| [root](root/) | LuCI 视图、主题、RPC 适配器、权限和采样器 |
| [measure](measure/) | Go 测量程序、历史聚合、节点延迟与 IPv6 探测 |
| [shaders](shaders/) | 叶片、天空、玻璃采样及 WebGPU / WebGL 着色器模板 |
| [subguard](subguard/) | 可选 OpenClash 源码适配、限额和本地用量读取 |
| [loopback](loopback/) | 可选 Windows 回环入口，支持 WebSocket 升级 |
| [tools](tools/) | 构建、扩展适配、着色器编译及演示渲染工具 |

在 Linux 上可分别进入 `measure/` 和 `subguard/` 执行 `go test ./...`。生成预览需要 Playwright 和 Pillow。可指定环境变量 `CHROME_PATH` 使用已安装的 Chrome。

```sh
python3 -m pip install playwright pillow
python3 -m playwright install chromium
python3 tools/preview.py
python3 tools/preview.py --pages
python3 tools/render_demo.py
```

`preview.py` 在仓库上一级生成可离线使用的 HTML，`render_demo.py` 在 `docs/` 中更新截图和动图。两者使用同一份演示数据。

加上 `--pages` 可将[在线演示](https://sheldon2233.github.io/MashiroWrt/)生成到 `dist/pages/`。公开站点从 `gh-pages` 分支发布，仅包含 `index.html` 和 `.nojekyll`。生成器从本仓库打包前端、字体和场景素材，所有管理操作使用[模拟接口](tools/demo.js)。

只需重建首页的昼夜动画时，运行 `python3 tools/render_demo.py --reveal-only`。[合成脚本](tools/theme-reveal.js)直接读取现有的日间和夜间原图，以主题按钮为圆心生成无损 APNG，无需启动仪表盘。

</details>

## 项目链接

[问题反馈](https://github.com/Sheldon2233/MashiroWrt/issues) · [提交记录](https://github.com/Sheldon2233/MashiroWrt/commits/main/) · [演示数据](tools/demo.js) · [GPL-3.0](LICENSE) · [字体与第三方说明](NOTICE.md)
