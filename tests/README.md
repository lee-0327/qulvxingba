# 回归测试

所有命令从仓库根目录执行。建议使用 Node.js 24，最低版本为 20。只检查源码和发布文件时无需安装依赖。

## 基础检查

`npm test` 依次运行以下用例。

| 文件 | 覆盖内容 |
| --- | --- |
| [check-ledger.cjs](check-ledger.cjs) | 金额精度与余分、个人花费、按人数分组、分次转账、撤销与重算 |
| [check-field-answers.cjs](check-field-answers.cjs) | 按姓名、分类和时间查账，模糊问题的处理，本机问答不访问网络 |
| [check-build.cjs](check-build.cjs) | 在临时目录重建网页，比对发布文件、离线资源摘要及版本，区分正式存储和演示存储 |

如果构建一致性检查失败，先查 `git diff`。确认过源码后运行 `npm run build`，再运行 `npm test`。如要本机预览正式版，可在独立浏览器环境使用 `python -m http.server 8000 --bind 127.0.0.1` 并访问 `http://127.0.0.1:8000/`。预览完成后关闭本地服务。

[check-exchange.cjs](check-exchange.cjs) 用虚构数据验证分类、公共归属、导入校验、冲突处理、11,000 笔分卷合并与旧版 v29 拒绝 v30 分享包路径。浏览器账本用例同时覆盖分类记忆、公共开销、分享缩略图、取消和重复导入。

[check-itinerary-badge.cjs](check-itinerary-badge.cjs) 验证行程锯齿小票角标、前 3 笔默认展示、公共开销过滤、餐厅排期贴纸与和纸便利贴离线解析。

## 浏览器与导出检查

首次准备环境需要联网安装 Playwright 测试依赖及浏览器，并为 Python 3 安装 Pillow 和 openpyxl。建议使用独立的 Python 虚拟环境。以下示例假定激活后可以运行 `python`。

```sh
npm ci
npx playwright-core install chromium webkit
python -m pip install Pillow openpyxl
npm run test:browser
```

也可以用环境变量指定现有的可执行文件。`TRIP_QA_CHROME` 指向 Chrome 或 Chromium，`TRIP_QA_WEBKIT` 指向 Playwright 兼容的 WebKit，`TRIP_QA_PYTHON` 指向装有上述依赖的 Python。默认使用 Playwright 的 Chromium，检测到 WebKit 时会同时运行。Python 默认在 Windows 使用 `python`，其他系统使用 `python3`。看日志确认实际覆盖的引擎。

- [check-release-ai.cjs](check-release-ai.cjs) 检查本机问答、断网草稿、模拟接口的文字及图片请求。测试不会向真实模型发送信息。
- [check-release-ledger.cjs](check-release-ledger.cjs) 在 390px Chromium 和可选的 320px WebKit 中检查旧账本迁移、预算、带图凭证、重复提醒、登记和撤销部分转账、JSON 备份与 Excel。用 Python 读取实际导出的工作簿，检查图片、锚点、关联和金额。

测试使用虚构资料与独立浏览器上下文，拦截网络请求。模拟接口用于核对请求与页面行为，无法衡量真实模型的识别准确率。浏览器用例禁用 Service Worker，正式站离线重开、手机键盘、麦克风权限和主屏幕启动需另行验证。参见[手机验收清单](../DESIGN.md)。
