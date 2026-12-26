# 去旅行吧

**三个人住一间客栈，两个人打车，一个人买了手镯。回家时，谁还要转给谁？**

「去旅行吧」把行程、餐馆、垫付和分摊放在同一本手机账本里。每笔只勾选实际参与的人，结算时能查到每个人花了多少、钱由谁垫付，以及还差哪几笔转账。

**[打开去旅行吧](https://lee-0327.github.io/qulvxingba/)**　·　[演示与视频](docs/README.md)　·　[产品说明](PRODUCT.md)　·　[设计规范](DESIGN.md)　·　[更新记录](CHANGELOG.md)　·　[AI 开发交接](AGENTS.md)

<p>
  <a href="docs/screens/01-itinerary.png"><img src="docs/screens/01-itinerary.png" width="30%" alt="大理慢游记，查看下一站与当天时间线"></a>
  <a href="docs/screens/05-ledger3.png"><img src="docs/screens/05-ledger3.png" width="30%" alt="旅行账本，三人实际花费和预算"></a>
  <a href="docs/screens/09-settle3.png"><img src="docs/screens/09-settle3.png" width="30%" alt="查看结算，按人数核对与登记已转金额"></a>
</p>

## 第一次用

1. 用手机打开网站，点「＋ 新建」，填写旅行日期和同行人。iPhone 可用 Safari 的「分享 → 添加到主屏幕」，之后从图标打开。
2. 在「行程」按天安排行程，也可以把「吃什么」里收藏的店排进去。把一天或全程存成图片发给朋友。
3. 付完钱，从对应安排记一笔，选谁垫付、谁分摊，附上凭证。也可以用「AI记」整理截图后核对。
4. 在「记账」看个人花费、预算和消费统计。离开前找出缺图或疑似重复支出，到「查看结算」登记已经转过的钱，导出带凭证的 Excel。

**免登录，账本保存在当前浏览器。** 发网址给朋友不会共享私人账本。换设备或清理浏览器前，先在「设置」导出 JSON 备份。出发前用常用入口联网打开，检查离线状态。手动记账和部分本机查账无需 AI 接口，识别图片需自行配置支持图片的模型，服务方可能收费。

## 接手开发

先读 [AGENTS.md](AGENTS.md)，再看[三笔账的验算例子](PRODUCT.md#用三笔账验算)。[src/](src/) 保存模块化源码，根目录的 `index.html` 是生成的发布页。当前版本以 [release.json](release.json) 为准。

在仓库根目录使用 Node.js 20 或以上版本，推荐 Node.js 24。以下命令无需安装第三方依赖。

```sh
npm test
npm run demo
npm run build
```

第一条检查账目、本机问答和构建一致性。第二条在 `outputs/` 生成带虚构数据的独立体验版。第三条重建原站点文件，仅写入本地。改完源码后先构建再测试。浏览器与 Excel 检查见[测试说明](tests/README.md)。
