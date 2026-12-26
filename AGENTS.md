# 去旅行吧 · AI 与开发者交接

这是一款面向结伴出游者的中文手机网页。产品目标是让同行人能核对同一趟旅行里每一笔垫付、每人实际花费和剩余转账。日常使用无需账号，支持首次加载并缓存后的离线记账。

## 第一次接手

1. 从 [README](README.md) 了解入口。对照 [PRODUCT.md](PRODUCT.md) 的三笔账和 [DESIGN.md](DESIGN.md) 的手机验收清单，弄清相关功能现在怎样工作。截图与模拟演示在 [docs](docs/README.md)。
2. 对比 [src/release.json](src/release.json)、根目录 [release.json](release.json) 和[更新记录](CHANGELOG.md)。如要核对线上版本，查看[网站的版本文件](https://lee-0327.github.io/qulvxingba/release.json)。先看 `git status`，保留别人尚未提交的修改。
3. 在仓库根运行 `npm test` 建立基线。需要试点操作时，用 `npm run demo` 生成带虚构旅行的本地体验版。测试只用隔离浏览器和模拟数据。
4. 修改对应源码，运行 `npm run build`、`npm test`。涉及界面、账本存储、AI、凭证或导出时，按[测试说明](tests/README.md)运行 `npm run test:browser`，补充相关用例。汇报通过和未覆盖的检查。

## 代码从哪里读

使用原生 HTML、CSS 与 JavaScript。构建器按顺序合并模块，浏览器端常通过 `globalThis` 暴露接口。新增模块或样式时要在 [src/build.cjs](src/build.cjs) 里安排加载顺序。无需后端服务。

| 要改什么 | 从哪里开始 |
| --- | --- |
| 应用骨架、导航、编辑表单 | [src/index.html](src/index.html) 是模板，入口逻辑见 [app.js](src/app.js)。首页、账本卡片、下一站和本地快捷问答见 [field/experience.js](src/field/experience.js)。 |
| 视觉样式 | [styles.css](src/styles.css) 定义基础样式。功能样式分散在同名文件和 [field/](src/field/) 内。正式版最后加载 [production.css](src/field/production.css)。 |
| 行程、餐馆、封面、分享 | [itinerary.js](src/itinerary.js)、[restaurants.js](src/restaurants.js)、[cover.js](src/cover.js)、[field/postcard.js](src/field/postcard.js) |
| 账目、预算与结算 | [ledger.js](src/ledger.js) 的 `splitEven`、`summarize` 是计算入口。展示见 [settlement-view.js](src/settlement-view.js)、[spending-stats.js](src/spending-stats.js) 以及 field 里的 person、budget、payments、settlement-card。 |
| 凭证、核对和导出 | [receipts.js](src/receipts.js)、receipt 系列、[重复检测](src/field/duplicates.js)、[核对页](src/field/review.js)、[xlsx.js](src/xlsx.js)、[xlsx-receipts.js](src/xlsx-receipts.js) |
| 数据与设置 | [ledger-storage.js](src/ledger-storage.js)、[backup.js](src/backup.js)、[settings.js](src/settings.js)、app.js 中的 `validateLedgerState` |
| AI 对话、图片与语音 | [ai-chat.js](src/ai-chat.js)、[ai-client.js](src/ai-client.js)、[ai-images.js](src/ai-images.js)、[ai-settings.js](src/ai-settings.js)、[ai-history.js](src/ai-history.js)。本机账目问答见 [field/answers.js](src/field/answers.js) 和 field/experience.js。 |
| 离线与更新 | [register-offline.js](register-offline.js) 注册 [sw.js](sw.js)。[updates.js](src/updates.js) 负责版本提示。资源清单的摘要与缓存版本由构建器更新。 |

## 必须保持的行为

- **账本兼容。** 使用原网址与 `qingji-trip-ledger-v1`。兼容旧版 localStorage、迁移标记及同名 IndexedDB 中 `state` 仓库的 `ledger` 记录。经 `TravelLedgerStorage.update` 同步修改数据，等待事务成功再表示已保存。读取或升级失败时保留数据，不能用空账本覆盖。
- **金额与历史。** 金额以整数分表示。参与人去重后按 ID 排序分配余分。区分垫付、消费、已转和未转。已转记录单独保留，影响结算净额，不进入旅行消费、预算或分类统计。改动后核对个人页、结算建议、分享图和 Excel。
- **隐私。** 旅行数据由原浏览器保存。不能把个人备份、聊天、真实票据、接口密钥、环境文件或私有配置放入仓库。模型识别走用户选择且确认的接口，本机查询不得额外发送账本。不要用真实付费接口跑测试。
- **演示隔离。** `src/field/experience.js` 和对应样式也用于正式版。`sample.js`、`workshop.js`、`showcase.html` 只服务于模拟演示。生产构建使用真实存储，模拟演示的操作不能写入正式账本。
- **手机优先。** 保留固定实色顶栏及「行程、吃什么、AI记、记账、设置」五个入口。核对 320 和 390 像素宽度下的数字、时间线、键盘、弹窗和底栏。

## 改动与发布

- **源码在 `src/`。** 根目录 `index.html`、`release.json`、带内容摘要的 `assets/` 图片由构建生成。直接改合并后的页面会在下次构建时被覆盖。保留 `.gitattributes` 的换行规则以确保离线校验稳定。
- **发布产品更新时** 先递增 `src/release.json` 的整数版本，填写实际发布日期和用户可读的变化，同步更新 CHANGELOG，按需要更新文档和截图。只改资料或测试且运行文件未变时，沿用现有产品版本。
- **发布前** 执行 `npm run build`、`npm test` 和相关浏览器测试，检查 `git diff`。一起提交模块源码、版本信息与生成的网页、离线脚本和资源。构建不会自动上传。
- **发布位置** 为 [lee-0327/qulvxingba](https://github.com/lee-0327/qulvxingba) 的 `main` 分支根目录。取得项目所有者的发布授权后再推送。沿用 [https://lee-0327.github.io/qulvxingba/](https://lee-0327.github.io/qulvxingba/)，保留 `.nojekyll`、相对路径和 Service Worker 的作用域。
- **发布后** 等 GitHub Pages 部署成功，在原网址核对首页、版本、离线脚本和资源。用隔离环境测试从旧版升级、保留账本及离线重开。不要清理使用者的浏览器存储。
