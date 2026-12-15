<div align="center">

# 🌿 MashiroWrt

**在一张屏幕上，看见家里的网络如何运转。**

ImmortalWrt · LuCI / Argon · WebGPU / WebGL 2 · 简体中文

**龙物 S20 系列已实机验证**　·　测试机型 CLX S20P（ARM64）

[**下载安装包**](https://github.com/Sheldon2233/MashiroWrt/releases/tag/v0.1.0)　·　[安装与卸载](docs/install.md)　·　[性能与架构](#一次采样多处查看)　·　[可选扩展](docs/extensions.md)

<img src="docs/day-night.png" alt="同一时刻的 MashiroWrt 仪表盘，斜线左侧为白天，右侧为夜晚" width="100%">

<sub>左侧日景，右侧夜景。两边显示同一组采样。</sub>

[日间全页长图](docs/full-day.png)　·　[夜间全页长图](docs/full-night.png)　·　[手机视图](docs/mobile.png)　·　[界面图集](docs/gallery.md)

</div>

直播偶尔停顿时，先看看 WAN 下行是否突然跌落，再看 LAN 发送和 CPU 是否在同一秒发生变化。把指针移到曲线上，虚线、圆点和时间戳会标出那一刻的读数。想追溯昨晚的波动，可以把单张图切到历史区间，让另外三张继续走实时数据。

## 往下滚，四张卡片还在原处

CPU、内存、存储和 OpenClash 各自沿原列收起。图标让出空间，次要说明淡出，数字和单位一起缩放。滚回顶部，分项占比重新展开。点击 CPU 或内存可直接定位到曲线。

| 日间 · 展开与收起 | 夜间 · 展开与收起 |
| :---: | :---: |
| [![日间卡片滚动动画](docs/fold-day.gif)](docs/fold-day.gif) | [![夜间卡片滚动动画](docs/fold.gif)](docs/fold.gif) |

## 从网口一直看到应用

新设备接入后，先看哪个网口亮起、协商到了多少速率。再看右侧拓扑，找到对应终端，点击地址旁的图标就能复制 IP 或 MAC。

![各端口连接状态、终端地址和上下游拓扑](docs/network-day.png)

### OpenClash · 一个策略组的一次测速

下面是虚构的「云杉」订阅。16 条线路已按延迟排序，其中 13 条通过 IPv6 HTTPS 探测。示例里「新加坡 · 晨光 02」以 46 ms 处于选中状态。右侧显示该订阅剩余的 73.5 GB 流量和运行日志。切换策略组后，可以再按国家、协议或延迟查找线路。

![OpenClash 演示，含虚构节点、IPv6 TCP 状态、延迟、订阅用量与示例日志](docs/openclash-night.png)

<sub>图中的节点、订阅、地址、测速和日志均为演示数据。[查看日间控制台](docs/openclash-day.png)</sub>

### 完整仪表盘 · 从页头到页尾

点击任一长图可放大。两张图均展开了设备详情和初始状态对照，包含测速、接口、拓扑、无线控制与订阅面板。

| 日间 | 夜间 |
| :---: | :---: |
| [![日间完整仪表盘](docs/full-day.png)](docs/full-day.png) | [![夜间完整仪表盘](docs/full-night.png)](docs/full-night.png) |

### 常用配置与轻量总览

| 统一管理无线、DHCP 和采样设置 | 在小屏上常开四组曲线 |
| :---: | :---: |
| [![常用配置](docs/settings.png)](docs/settings.png) | [![夜间轻量总览](docs/lite-dark.png)](docs/lite-dark.png) |

[存储与分区详情](docs/storage.png)　·　[日间轻量总览](docs/lite-light.png)　·　[夜间接口与拓扑](docs/network-night.png)

## 读图指南

| 想看什么 | 从哪里开始 |
| --- | --- |
| 新接的开发板分到了哪个地址 | 打开接口面板，查看链路速率、IP 和 MAC。点击复制图标，或在拓扑图中拖动设备查看详情。 |
| 内存为什么看起来占满了 | 分开看已用、可回收估算与空闲内存，再对照进程 RSS 和历史曲线。 |
| 家里的 Wi-Fi 是否在工作 | 在无线控制条查看各频段状态，也可从常用配置页提交更改。保存和应用通过 LuCI 完成。 |
| 哪条线路响应更快 | 在 OpenClash 面板选中策略组，按延迟排序，查看并发探测结果及 IPv6 HTTPS 标签。 |
| 只想把状态页常开在小屏幕上 | 选择轻量总览。它显示四个读数和最近一分钟的曲线，隐藏标签页后暂停轮询。 |

## 快速上手

**龙物 S20 系列**的实机验证环境为 CLX S20P、ImmortalWrt 25.12 Snapshot、ucode LuCI 与 Argon。已在该设备上检查完整仪表盘、轻量总览、实时采样和页面交互。其他 S20 变体及 x86_64 设备请先核对架构、主题模板与依赖。[完整安装指南](docs/install.md)

| `uname -m` | 下载 |
| --- | --- |
| `aarch64` 或 `arm64` | [ARM64 安装包](https://github.com/Sheldon2233/MashiroWrt/releases/download/v0.1.0/MashiroWrt-linux-arm64.tar.gz) |
| `x86_64` | [AMD64 安装包](https://github.com/Sheldon2233/MashiroWrt/releases/download/v0.1.0/MashiroWrt-linux-amd64.tar.gz) |

安装后，登录 LuCI 并打开 `/cgi-bin/luci/admin/status/glass`。侧栏的「全部 LuCI 功能」通往原生界面。轻量页可以单独收藏，路径是 `/cgi-bin/luci/admin/status/glass/lite`。

## 一次采样，多处查看

| 路由器负责 | 浏览器负责 |
| --- | --- |
| 一个采样器读取系统和接口计数器，原子替换内存快照。多个标签页共享数据。 | 曲线绘制、卡片动画和拓扑交互。滚动过程中无需逐帧访问路由器。 |
| 默认约每 3 秒采样一次。低内存时延长间隔。独立挂载的可写 `/opt` 可保存约 24 小时历史。 | 蕨园由实例化叶片和多层景深组成。浏览器支持时使用独立 Worker 和 OffscreenCanvas 绘制。 |
| 轻量页启动时预压缩到 tmpfs，沿用 LuCI 登录和访问权限。 | 轻量页每 5 秒读取一次快照，复用已有采样，绕开完整的 3D 渲染链。 |

**一次开发实测**　同一台四核 ARM64 路由器，桌面 Chrome 模拟 390 × 844 视口，登录后各测两次。表中记录从导航到首屏读数出现的耗时和打开阶段最高一秒的整机 CPU 使用率。测试机启用了可选的 LuCI 功能缓存。

| 开发版本 | 首屏读数 | 整机 CPU 峰值 |
| --- | ---: | ---: |
| 优化前 | 1.63–1.64 秒 | 24.8–26.7% |
| 优化后 | 0.52–0.61 秒 | 5.5% |
| 轻量总览 | 0.13–0.16 秒 | 2.0–4.5% |

这些数字来自开发环境，当前发布包经过通用化处理。无线延迟、插件版本、浏览器和设备都会影响实际表现。

## 订阅和隐私

首页读取本地状态。启用可选的 OpenClash 扩展后，「刷新订阅」和「查询用量」才发出手动请求。每个订阅独立计算滚动 24 小时内的 50 次上限，重定向逐跳计数。用量取自服务端响应头或订阅备注，总量未知时界面不猜测百分比。[扩展兼容性与数据流](docs/extensions.md)

截图和动图由[离线演示脚本](tools/demo.js)生成。示例使用虚构线路、文档专用地址和本地管理的示例 MAC。实际部署后，管理页会展示你自己的终端和线路信息，分享截图前请检查这些字段。

## 从源码构建

使用 Python 3.10+、Go 1.24+，在仓库根目录执行以下命令。生成物和 SHA-256 校验文件位于 `dist/`。

```sh
python3 tools/build.py all
```

| 目录 | 内容 |
| --- | --- |
| [root](root/) | LuCI 视图、主题、RPC 适配器、权限、采样器和轻量页 |
| [measure](measure/) | Go 测量程序、历史聚合、节点延迟与 IPv6 探测 |
| [shaders](shaders/) | 叶片、天空、玻璃采样及 WebGPU / WebGL 着色器模板 |
| [subguard](subguard/) | 可选 OpenClash 源码适配、限额和本地用量读取 |
| [loopback](loopback/) | 可选 Windows 回环入口，支持 WebSocket 升级 |
| [tools](tools/) | 构建、扩展适配、着色器编译及演示渲染工具 |

在 Linux 上可分别进入 `measure/` 和 `subguard/` 执行 `go test ./...`。生成界面预览使用 `python3 -m pip install playwright pillow`、`python3 -m playwright install chromium` 和 `python3 tools/render_demo.py`。

本项目采用 [GPL-3.0](LICENSE)。字体及第三方组件说明见 [NOTICE](NOTICE.md)。
