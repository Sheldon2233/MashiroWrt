# 可选扩展

[首页](../README.md) · [基础安装](install.md)

## OpenClash 订阅操作

基础包通过本机 Mihomo 控制接口读取策略组、切换已有节点和进行延迟测试。未安装订阅扩展时，MashiroWrt 只显示本地可取得的用量，远程订阅按钮禁用。独立运行的原生 OpenClash 页面和其他设备各自遵循自己的更新设置。

订阅扩展适配开发时使用的 OpenClash 0.48.015 代码布局。不同构建的脚本即使版本号相同也可能有差异。适配器从设备读取指定的上游程序源文件，在电脑内存中生成变更，并核对安装前的哈希。匹配失败会中止。它不会上传这些文件到 GitHub。

1. 在原生 OpenClash 中关闭全局及各订阅自动更新，保存并应用。确认当前没有订阅下载或未提交的 OpenClash 设置。
2. 在装有 SSH、Python 和 Go 的电脑上进入本项目源码目录。把下面的 `router` 换成你在 SSH 中使用的路由器主机名或别名。先运行检查，匹配后再安装。

```sh
python3 tools/extensions.py subscriptions root@router
python3 tools/extensions.py subscriptions root@router --apply
```

3. 重新加载管理页。点击「查询用量」会读取 OpenClash 登记的用量来源，优先处理标准响应头，随后尝试同一响应的 YAML 备注。点击「刷新订阅」会走原生下载、校验和配置应用流程，更新正在运行的配置可能触发核心重启。普通保存仅登记信息。原生「刷新全部订阅」会逐项执行。

每个订阅名称有独立的滚动 24 小时 50 次预算，失败和每次跳转都占一次。配置下载 15 分钟内去重，用量查询 60 秒内去重。服务商返回 429 时至少暂停 24 小时，并遵守更长的 Retry-After。只保存用量字段、时间和请求类别，地址以摘要区分。状态可在路由器上通过 `/usr/libexec/mashiro-subguard status` 查看。限制范围为本机接入扩展的 OpenClash HTTP(S) 订阅路径，独立客户机、其他工具和外部订阅转换服务的请求由它们自己管理。

**本地映射**　默认不附带任何套餐或订阅。仅当服务商只报告余量且你明确知道套餐容量时，可在路由器上自行创建 `/etc/mashiro-glass/quota-plans.json`。格式为以订阅别名为键、容量为数值的 JSON 对象，单位按 1024 进位。服务端返回的总量优先。多个本地文件型代理集可在对应的原生 `config_subscribe` 节添加 `option mashiro_provider '示例组'`，填写实际的本地代理集及同名选择组。只允许重读已核实为 File 类型的代理集。

## LuCI 软件能力缓存

这项扩展会修改系统的 LuCI RPC 程序，可以单独安装。它按可执行文件和包数据库的元数据缓存编译能力，动态检查仍在请求时执行。安装会重载 rpcd。

```sh
python3 tools/extensions.py features root@router
python3 tools/extensions.py features root@router --apply
```

### 单独回滚

在路由器上对已安装的扩展执行相应命令。升级 OpenClash、LuCI 或固件前先回滚并重新检查适配性。

```sh
sh /etc/mashiro-glass/remove-extension.sh subscriptions
sh /etc/mashiro-glass/remove-extension.sh features
```

## Windows 本机回环入口

在受支持的安全上下文中，浏览器可以使用 WebGPU。普通局域网 HTTP 入口可使用 WebGL 2 或静态背景。在 Windows 的 PowerShell 中进入 `loopback`，执行以下命令，按提示输入路由器的私有 IPv4 地址。该程序只监听本机回环，向路由器转发 HTTP 和 WebSocket，闲置后自动退出。浏览器里的认证仍由 LuCI 完成。

```powershell
$env:MASHIRO_ROUTER = Read-Host 'Router IPv4'
go run .
```

## 资源与隐私

网络测速、节点延迟和 IPv6 检查会访问外部测试端点。国内测速和境外测速的目标及选择逻辑见 [servers.go](../measure/servers.go) 和 [locations.go](../measure/locations.go)。IPv6 标签表示该节点的 HTTPS 探测结果，UDP 的支持情况需要单独确认。管理页只应提供给受信任的管理员。提交问题时，请隐藏节点、订阅链接、设备名称、地址和认证信息。
