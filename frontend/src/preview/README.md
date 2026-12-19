# 首页与「帮我选」操作说明

启动方式见[前端说明](../../README.md)。

- **首页**。游客可搜索商家和菜品、按分类浏览、切换排序并查看商家详情。
- **候选与记录**。登录后可把菜品加入当前分组，在候选页比较平台方案。选定菜品会保存一条用餐选择记录，可在记录页查看和编辑。
- **个性化**。可调整饮食偏好、数据授权、候选上限、提醒时长和每批推荐数量。账号入口在右上角，点开可退出登录。
- **「帮我选」**。登录后点击首页左下角入口打开抽屉，可按预算、送达时间和饮食偏好筛选。已授权的自定义偏好和近期建议可用于本次筛选；一个短选项直接展示，多个或较长选项收在「更多」中。开启历史记录授权后，符合条件的批次会标注「熟店尝新」或「高分店尝新」。修改条件或每批数量时回到第一批，点击「换一批」继续按排序浏览。符合提醒条件时，首页显示可关闭的气泡。
- **操作方式**。可点击、轻划或按 Escape 收起推荐抽屉。候选浮窗从分组袋子展开，可在其中调整份数、清空本组或前往候选页。

首页和商家详情使用后端返回的目录与报价；请求失败时显示重试入口。

## 图片来源

图片来自 Unsplash，下载后以本地文件提供，避免预览时依赖外部图片服务；图片仅作食物氛围展示，不代表具体商品实拍。原图链接：

| 文件 | 来源 |
| --- | --- |
| coffee.jpg | [Unsplash](https://images.unsplash.com/photo-1495474472287-4d71bcdd2085) |
| rice.jpg | [Unsplash](https://images.unsplash.com/photo-1512058564366-18510be2db19) |
| noodles.jpg | [Unsplash](https://images.unsplash.com/photo-1569718212165-3a8278d5f624) |
| salad.jpg | [Unsplash](https://images.unsplash.com/photo-1512621776951-a57141f2eefd) |
| burger.jpg | [Unsplash](https://images.unsplash.com/photo-1568901346375-23c9450c58cd) |
| pizza.jpg | [Unsplash](https://images.unsplash.com/photo-1513104890138-7c749659a591) |
| dessert.jpg | [Unsplash](https://images.unsplash.com/photo-1488477181946-6428a0291777) |
| chicken.jpg | [Unsplash](https://images.unsplash.com/photo-1547592180-85f173990554) |
| sandwich.jpg | [Unsplash](https://images.unsplash.com/photo-1528735602780-2552fd46c7af) |

`fallback.svg` 是本项目绘制的备用插画，图片加载失败时显示。
