# 去旅行吧 · 演示资料

[正式网站](https://lee-0327.github.io/qulvxingba/) · [产品说明](../PRODUCT.md) · [开发交接](../AGENTS.md) · [v28 下载页](https://github.com/lee-0327/qulvxingba/releases/tag/v28)

## 一分钟走完一趟旅行

[下载独立体验版](https://github.com/lee-0327/qulvxingba/releases/download/v28/travel-demo.html)，用浏览器打开下载的 HTML。也可在仓库根目录运行 `npm run demo` 自行生成。示例账本「大理慢游记」只在当前页面中保存改动，重开即可还原。正式记账请使用上方的原网站。

1. 在「行程」看下一站。从「吃什么」点米线铺，确认它已排在午餐时间。
2. 切到「AI记」，试问「小陈花了多少？」。他承担 ¥300 住宿费和 ¥180 手镯费用，没参加打车。
3. 在「记账 → 查看结算」找到小陈给小李的 ¥300，在示例里登记收到 ¥100。检查剩余两笔，共 ¥440。旅行总支出依然是 ¥1,200。
4. 打开结算图，核对图片只包含待转金额。回到核对账单，给缺图的消费补上一张示例凭证。

## 手机界面

以下是正式版在 390 × 844 手机布局下的十个操作状态。账本、图片和人物均为演示数据。图片识别使用模拟结果。不同截图中的凭证数量随操作变化。

| 环节 | 查看原图 |
| --- | --- |
| 安排出行 | [01 当天行程](screens/01-itinerary.png) · [02 收藏餐馆](screens/02-food.png) |
| 核对打车费 | [03 AI 支出草稿](screens/03-draft.png) · [04 选择垫付人和两位乘客](screens/04-review.png) |
| 查账 | [05 三人账本](screens/05-ledger3.png) · [06 复核凭证](screens/06-audit3.png) · [07 分类和每日统计](screens/07-stats.png) |
| 结算 | [08 个人消费](screens/08-person.png) · [09 转账建议](screens/09-settle3.png) · [10 分次登记](screens/10-partial-logged.png) |

## 宣传片

四支竖屏视频均为 1080 × 1920 的 MP4。点击链接下载，视频保存在同一 GitHub 仓库的 Releases 中，克隆代码无需下载视频。

| 主题 | 32 秒 | 15 秒 | 配套图片 |
| --- | --- | --- | --- |
| 大理篇 | [三个人去大理，这账怎么算？](https://github.com/lee-0327/qulvxingba/releases/download/v28/dali-32s.mp4) | [三人同行，三种分法](https://github.com/lee-0327/qulvxingba/releases/download/v28/aa-15s.mp4) | [大理篇封面](https://github.com/lee-0327/qulvxingba/releases/download/v28/dali-cover.png) |
| 星海篇 | [如果洱海流进了银河](https://github.com/lee-0327/qulvxingba/releases/download/v28/star-32s.mp4) | [星海短版](https://github.com/lee-0327/qulvxingba/releases/download/v28/star-15s.mp4) | [星海篇封面](https://github.com/lee-0327/qulvxingba/releases/download/v28/star-cover.png) |

视频用虚构旅行展示产品流程。配乐取自巴赫《C 大调前奏曲》BWV 846 开头选段，依据 [1866 年 Franz Kroll 校订版第 3 页](https://s9.imslp.org/files/imglnks/usimg/9/96/IMSLP02206-BWV0846.pdf#page=3) 在本地合成演奏。
