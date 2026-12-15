<div align="center">

# 🌿 MashiroWrt

**在一张屏幕上，看见家里的网络如何运转。**

ImmortalWrt · LuCI / Argon · WebGPU / WebGL 2 · 简体中文

[**下载安装包**](https://github.com/Sheldon2233/MashiroWrt/releases/tag/v0.1.0)　·　[安装与卸载](docs/install.md)　·　[性能与架构](#一次采样多处查看)　·　[可选扩展](docs/extensions.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/dashboard.png">
  <img src="docs/day.png" alt="MashiroWrt 总览，左侧导航、四张状态卡和四组实时曲线" width="100%">
</picture>

<sub>预览随 GitHub 外观切换。<a href="docs/day.png">看日景</a>　·　<a href="docs/dashboard.png">看夜景</a></sub>

</div>

直播偶尔停顿时，先看看 WAN 下行是否突然跌落，再看 LAN 发送和 CPU 是否在同一秒发生变化。把指针移到曲线上，虚线、圆点和时间戳会标出那一刻的读数。想追溯昨晚的波动，可以把单张图切到历史区间，让另外三张继续走实时数据。

## 往下滚，四张卡片还在原处

![滚动时原有四张卡片收缩，数字与单位同步移动，向上滚动时展开](docs/fold.gif)

CPU、内存、存储和 OpenClash 各自沿原列收起。图标让出空间，次要说明淡出，数字和单位一起缩放。滚回顶部，分项占比重新展开。点击 CPU 或内存可直接定位到曲线。

| 想看什么 | 从哪里开始 |
| --- | --- |
| 新接的开发板分到了哪个地址 | 打开接口面板，查看链路速率、IP 和 MAC。点击复制图标，或在拓扑图中拖动设备查看详情。 |
| 内存为什么看起来占满了 | 分开看已用、可回收估算与空闲内存，再对照进程 RSS 和历史曲线。 |
| 家里的 Wi-Fi 是否在工作 | 在无线控制条查看各频段状态，也可从常用配置页提交更改。保存和应用通过 LuCI 完成。 |
| 哪条线路响应更快 | 在 OpenClash 面板选中策略组，按延迟排序，查看并发探测结果及 IPv6 HTTPS 标签。 |
| 只想把状态页常开在小屏幕上 | 选择轻量总览。它显示四个读数和最近一分钟的曲线，隐藏标签页后暂停轮询。 |

## 快速上手

适合使用 **ucode 版 LuCI 和 Argon 主题** 的 ImmortalWrt。发布包提供 ARM64 和 x86_64 两种构建。先在路由器上执行 `uname -m`，再按架构下载对应文件。安装前请核对主题模板、依赖、空间与校验值。[完整安装指南](docs/install.md)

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

截图和动图通过 [演示数据](tools/demo.js) 在隔离页面生成，订阅与节点使用遮蔽字符。实际部署后，管理页会展示你自己的终端和线路信息，分享截图前请检查这些字段。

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
