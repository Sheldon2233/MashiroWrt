# MashiroWrt 界面图集

[返回首页](../README.md) · [安装与卸载](install.md) · [演示数据](../tools/demo.js)

所有预览使用同一份虚构网络数据。下方展示 MashiroWrt 自带的页面，原生 LuCI 和插件管理页由各设备已安装的组件提供。下载[离线演示](https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.2.0/MashiroWrt-1.2-preview.html)即可在本地体验昼夜切换、滚动和快捷菜单。

## 状态仪表盘

[![从右上角的主题按钮展开，先切到夜间，再回到日间](theme-reveal.png)](theme-reveal.png)

[逐帧动画](theme-reveal.png) · [静态斜分对比](day-night.png) · [日间全页](full-day.png) · [夜间全页](full-night.png)

动图由两张主题已稳定的离线画面合成。每一帧只替换圆形边界扫过的像素，保留对应主题的原色。实际的花瓣和流星动画可以在[离线演示](https://github.com/Sheldon2233/MashiroWrt/releases/download/v1.2.0/MashiroWrt-1.2-preview.html)中体验。

| 日间首屏 | 夜间首屏 |
| :---: | :---: |
| [![日间首屏](day.png)](day.png) | [![夜间首屏](dashboard.png)](dashboard.png) |

**日间滚动**

![日间收起和展开](fold-day.gif)

**夜间滚动**

![夜间收起和展开](fold.gif)

## 端口与拓扑

![日间接口与终端](network-day.png)

![夜间接口与终端](network-night.png)

![选中的端口和呼吸灯](port-selection.gif)

## OpenClash 控制台

点击「延迟」可以按毫秒数排序。表格中的 TCP 标签表示该节点通过 IPv6 HTTPS 探测。通过探测的节点仍需单独验证 UDP。示例用量条展示剩余占比，73.5 ÷ 120 约为 61.3%。

![日间虚拟订阅](openclash-day.png)

![夜间虚拟订阅](openclash-night.png)

### 游戏模式

长按或右键点击顶部 OpenClash 卡片即可打开这个菜单。下图使用模拟状态，展示「规则 + TUN」进入游戏直连，再恢复为原先选择的过程。

![游戏模式开关及状态同步](game-mode.gif)

## 常用配置

![网络、无线、OpenClash 和内存水位配置](settings.png)

![夜间常用配置](settings-night.png)

## 存储与系统

![文件系统、物理分区与设备信息](storage.png)

夜间的物理分区、系统信息和初始状态对照可在[夜间全页长图](full-night.png)底部查看。

## 手机视图

<img src="mobile.png" width="390" alt="手机上的仪表盘首屏">

## 完整页面

**日间**

![展开所有详情的日间全页](full-day.png)

**夜间**

![展开所有详情的夜间全页](full-night.png)
