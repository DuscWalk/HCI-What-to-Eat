# 首页与「帮我选」操作说明

启动方式见[前端说明](../../README.md)。

- **首页**。游客可搜索商家和菜品、按分类浏览、切换排序并查看商家详情。
- **候选与记录**。登录后可把菜品加入当前分组，在候选页比较平台方案。选定菜品会保存一条用餐选择记录，可在记录页查看和编辑。
- **个性化**。可调整饮食偏好、数据授权、候选上限、提醒时长和每批推荐数量。“我的饮食画像”以词云展示综合偏好：推荐强度越高，字号越大、金色越深。点词可查看来源。滑动条只调整手动强度。账号入口在右上角，点开可退出登录。
- **「帮我选」**。登录后点击首页左下角入口打开抽屉，可按预算、送达时间和饮食偏好筛选。「偏好」支持多选，优先推荐符合全部偏好的菜品；若没有，则仅显示符合偏好最多的菜品并标明匹配项。预算和送达时间始终生效。「自定义」中可勾选已授权的个人偏好与近期建议，也可临时输入偏好，点击「确定」一起生效。再次点击预设或移除结果上方的标签可取消单项，点击「不限」清除本次偏好筛选，不会修改个人设置。开启历史记录授权后，符合条件的批次会标注「熟店尝新」或「高分店尝新」。修改条件或每批数量时回到第一批，点击「换一批」继续按排序浏览。符合提醒条件时，首页显示可关闭的气泡。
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
