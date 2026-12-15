# Licensing and attribution

MashiroWrt contributors license the original project code and artwork under the GNU General Public License, version 3.0. See [LICENSE](LICENSE). The project is an independent community dashboard.

- [ImmortalWrt](https://github.com/immortalwrt/immortalwrt), [LuCI](https://github.com/openwrt/luci), [Argon](https://github.com/jerrykuku/luci-theme-argon), [OpenClash](https://github.com/vernesong/OpenClash) and [Mihomo](https://github.com/MetaCubeX/mihomo) are separate upstream projects. Their names identify compatible software. Their existing source files on the device retain their upstream notices and licenses.
- LuCI integration targets the Apache-2.0 LuCI RPC module by Jo-Philipp Wich and contributors. The optional source transformers operate on the operator's local installation. Backups and generated device-specific patch archives belong on the operator's machine.
- Inter and Noto CJK font assets, including subsets, are distributed under the SIL Open Font License 1.1. See [Inter](root/www/luci-static/resources/mashiro/fonts/inter-OFL.txt) and [Noto](root/www/luci-static/resources/mashiro/fonts/noto-OFL.txt).
- The README previews are rendered from the dashboard with synthetic fixtures. All example subscriptions, nodes, logs and measurements are fictional. [render_demo.py](tools/render_demo.py) generates the day and night animations, theme comparison and full-page gallery. The compiler for the foliage and glass shaders is [compile_shaders.py](tools/compile_shaders.py).
