# 去旅行吧 · 更新记录

点击版本号可查看对应提交。版本与日期取自各次发布的 `release.json`。最早两次提交尚未编号。

## v31 · 2026-12-29（候选版）

- 个人支出和多人 AA 统一在「＋ 记一笔」填写，移除行程页和记账页的独立公共开销入口。旧账保留归属，未关联行程的支出仍可在记账明细中查看和编辑。

## v30 · 2026-12-28

- 一句话记账用本地词典预填金额和分类。手动改选并保存后，本机记住最近 100 个同名项目。
- 行程和记账页可查看公共开销袋。归属与分摊独立，原账本无需迁移。
- 行程卡新增锯齿小票角标与原地展开（默认展示前 3 笔）、餐厅排期贴纸与滑出式和纸便利贴速记。
- 设置可导出当前旅行的轻量 JSON（采用 `schemaVersion: 2` 分享门禁，旧版明确拒绝不丢数据），每份最多 1,500,000 字节。默认无图，可选择已遮挡的凭证缩略图。完整备份仍包含所有旅行和原有凭证。
- 导入预览按记录编号区分新增、相同和冲突。确认后只合并新增记录，本机已有记录优先。

## 29 · 2026-12-28

- 全站换上手账风外观：暖米白点阵纸底、炭墨描边贴纸卡片、和纸胶带装饰，标题改用系统楷体（无外部字体）。
- 记账页体验优化：账目卡片改为手账贴纸样式，数字摘要改为格子化展示，结算/核对/统计三入口升级为描边按钮卡片，成员列表加圆形首字徽章与炭墨描边。
- 空账本新增猫咪坐行李箱引导插图（自绘 SVG）与「记第一笔」引导文案。
- 触压反馈与小屏（320px）布局适配同步更新；离线清单与缓存版本随构建刷新。

## 2026-12-14 · [v28](https://github.com/lee-0327/qulvxingba/commit/c1aa9727a8a586bb8c9a453b07c2a66b941a6f60)

- **行程**显示下一站。每个安排都能直接记账，还能把单日或全程行程存成图片分享。
- **记账**支持全团预算和个人明细。核对账单时可以找出缺凭证和疑似重复的支出。
- **结算**支持分次登记已转金额、撤销记录和保存剩余转账清单。登记转账只改变待结算金额，旅行总花费保持不变。
- **AI记**可在本机查询个人花费、预算和分摊情况。原有账本、凭证和 AI 设置可继续使用。

## 2026-12-07 · 个人花费与 Excel 凭证

| 版本 | 更新 |
| --- | --- |
| [v27](https://github.com/lee-0327/qulvxingba/commit/118360950cfde707477df3a9618329ebbf96bf0f) | Excel 在每笔支出右侧并排显示凭证照片，点击凭证编号可跳转查看大图。 |
| [v26](https://github.com/lee-0327/qulvxingba/commit/b94ae2084da8a0292626333e1d22a87d6b161489) | 结算页列出每人实际花费，展开可核对共同分摊、单独承担及每一笔的个人份额。 |
| [v25](https://github.com/lee-0327/qulvxingba/commit/e9a0ed8632a1e750c978b17cc7d821870800ae7e) | 结算和 Excel 增加按分摊人数划分的合计与明细。Excel 新增可跳转的凭证照片工作表。 |

## 2026-12-04 · 保存与迁移

| 版本 | 更新 |
| --- | --- |
| [v24](https://github.com/lee-0327/qulvxingba/commit/0877d47bb239767d66cbb5e482851263d692225c) | 账本和凭证改用 IndexedDB，自动迁移原有浏览器记录，缓解带图支出的存储容量问题。 |
| [v23](https://github.com/lee-0327/qulvxingba/commit/ce711234d6298e76a84a5024fc8c1555afc330b1) | AI 草稿保存时定位缺失字段，失败原因显示在保存按钮旁，保留草稿和照片供修改。 |

## 2026-12-03 · 逐笔保存和补传凭证

| 版本 | 更新 |
| --- | --- |
| [v22](https://github.com/lee-0327/qulvxingba/commit/24cbd1d2eb537a064695515b9641ccb2e316cc36) | 批量识别凭证时，若 AI 接口地址发生变化，需重新确认后才能继续。 |
| [v21](https://github.com/lee-0327/qulvxingba/commit/3f0c91080069fe3ca8b2b90a64c95b00316bdbbb) | 支持批量选图补到历史支出，可手动匹配或由 AI 建议，核对后保存。 |
| [v20](https://github.com/lee-0327/qulvxingba/commit/e362338a449a232bbea4f1c757608b82a0b28dcb) | 支出明细可查看、放大和补传凭证。AI 识别的付款截图随支出保存，JSON 备份包含凭证照片。 |

## 2026-11-24 · 移动端布局与启动速度

| 版本 | 更新 |
| --- | --- |
| [v19](https://github.com/lee-0327/qulvxingba/commit/7840743ff233c278ae0179fbe3d1355454b1d71c) | 再次打开时优先使用本机缓存。首次打开时单独加载装饰图片，减少首页下载量。 |
| [v18](https://github.com/lee-0327/qulvxingba/commit/f221fd46acb4b2c53ea2db86cf085947541c8765) | 行程时间线的红色竖线调细至 1 像素。 |
| [v17](https://github.com/lee-0327/qulvxingba/commit/a42780a3a4879d8952ab508db48b4ad15ce98ba3) | 恢复同一天各个行程红点之间的竖线。 |
| [v16](https://github.com/lee-0327/qulvxingba/commit/bf213613c703df2f1fda9c05a83241b6ab3834fb) | 时间与红点分列，避免窄屏或放大字号时重叠。 |
| [v15](https://github.com/lee-0327/qulvxingba/commit/ae16705133c68525da65493a6edb870c279f86f4) | 记账首页改为三项金额、参与成员和支出明细。通过「查看结算」核对转账与个人明细，通过「消费统计」查看分类占比和每日花费。 |
| [v14](https://github.com/lee-0327/qulvxingba/commit/c1113a43aa163c8d307033682831fbc716183244) | 行程和吃什么共用封面。麦克风默认直接识别语音，也可选用已配置的转写接口。 |
| [v13](https://github.com/lee-0327/qulvxingba/commit/f011507d4b09a4a81f8636d54b243dd788c379c2) | AI 对话与配置分开。行程新增日期切换、彩色分类时间线和自定义封面，记账页集中显示四项汇总。 |
| [v12](https://github.com/lee-0327/qulvxingba/commit/c32f5d129847b87c2dbbaabf30dc700658cb701d) | 固定顶栏，滚动时仍可查看更新、新建旅行或切换账本。 |

## 2026-11-23 · 首次发布、AI 识别与导航

| 版本 | 更新 |
| --- | --- |
| [v11](https://github.com/lee-0327/qulvxingba/commit/5f26e5c58e3aa1701a35a6582b06922c83e04383) | 每天的行程可单独折叠，收起后保留日期和安排数量。 |
| [v10](https://github.com/lee-0327/qulvxingba/commit/929e8aed374c7850edae3192eb0ab434103fdf87) | 底部中间入口定名为「AI记」。 |
| [v9](https://github.com/lee-0327/qulvxingba/commit/137107aa414e2cddd82017e4f714f7099e30ec33) | 「行程」和「吃什么」独立为前两栏，流水和统计合并到「记账」。 |
| [v8](https://github.com/lee-0327/qulvxingba/commit/99d4e245e6d55712381fbb6a7569c8680776f7bd) | 改进长图分段和跨段日期识别。接口可用设备生成的图片测试视觉能力，识别失败保留原图。 |
| [v7](https://github.com/lee-0327/qulvxingba/commit/50cf57f861f3a4f7f33dbc9e080a636fa5044545) | 采用轻记风格的五栏导航和独立统计页。AI 逐图显示识别结果，单人旅行支持自动记入完整支出和撤销。 |
| [v6](https://github.com/lee-0327/qulvxingba/commit/0610121a573fec0610c54d23affb0f02cc4971b0) | 长截图分段读取，行程草稿按日期分组。新图可独立识别，酒店入住、退房和付款分别核对。 |
| [v5](https://github.com/lee-0327/qulvxingba/commit/62d7f5961b8d12b32f3e8259fe9635ff78d552c8) | 修复 iPhone 键盘弹出时对话被推离屏幕的问题。 |
| [v4](https://github.com/lee-0327/qulvxingba/commit/9da1e21292078219e5cae81e16b15ca7dcfea07c) | AI 设置支持选择服务商、获取模型和测试接口。对话增加历史记录、新对话及示例。 |
| [v3](https://github.com/lee-0327/qulvxingba/commit/0d6cedf362b833d0126b39527a196cf92d87b93a) | 新增底部 AI 入口，可从截图整理行程、餐厅或支出草稿。设置集中管理导出、复制、备份恢复、离线状态与接口。 |
| [v2](https://github.com/lee-0327/qulvxingba/commit/bed1b13753a0fd2490707e804cf5a439ac2ed1e0) | 导航和操作栏改为实色底。行程、吃什么和记账加入 AI 助手，支持文字、图片和听写。 |
| [v1](https://github.com/lee-0327/qulvxingba/commit/b1d00fb791461cb58d631bf6c55ba74635c11132) | 引入版本记录和顶部更新提示，发布说明包含旅行日期与天数。 |
| [日期功能](https://github.com/lee-0327/qulvxingba/commit/479d3cbb14b21a9d88351c8923556a03eedc0445) | 旅行设置增加出发和到达日期，封面显示日期区间与天数。 |
| [首次发布](https://github.com/lee-0327/qulvxingba/commit/360a229fc8b32313d3583331b0b754b1a5172527) | 发布旅行规划与 AA 账本，支持收藏餐厅、登记垫付款、查看结算和导出 Excel。 |
