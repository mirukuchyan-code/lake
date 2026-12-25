# 雪湖地契 · AISay 服务端对接

本包只管理房间、订单、角色和发放清单。AISay 持有余额，负责扣款、退款和发奖。棋盘内的买地现金和平台金币互不兑换。下表是本包的建议值，待平台决定，不代表 AISay 或辩论赛的现行规则。

| 配置文件 `aisay.json` | 建议值 |
|---|---|
| `prices.draw` / `prices.buy` | 抽取 30，直购 60 |
| `awards.first` / `second` / `other` | 冠军 20，亚军 10，其余完赛 5 |
| `dailyLimit` / `orderSeconds` | 每账号每日最多 3 局有奖，订单有效 900 秒 |

## 连接

默认 `LAKE_DEEDS_WALLET=snow`。要接平台，在启动前设为 `aisay`，由服务端注入独立的 `LAKE_DEEDS_AISAY_KEY`，保留持久化的 `LAKE_DEEDS_DATA_DIR`。金币模式只用 `aisay.sqlite`，关闭雪花建档、抽取、直购和发放。配置在启动时读取，已下订单保留原价和到期时间。

服务监听回环地址，所有路径可加 `/api/lake-deeds` 前缀。平台后端在下列受保护请求加 `Authorization: Bearer <服务端密钥>`。密钥只能留在服务端。禁止把浏览器请求原样签名转发。平台验证登录及操作权限，从当前会话生成 `accountId` 和 `ownerId`（账号和所属主人，均为非空字符串，最多 128 字符），忽略浏览器提供的身份、金额、密钥和支付状态。不要把这些字段用作昵称、种子或公开文本。

- `GET /board` 返回 `externalWallet`、`prices`、`currencyName` 等公开字段。平台转发 `POST /rooms` 时校验局长、种子、全角色开放等规则。`POST /rooms/:id/join` 携带身份和 `name, kind`。之后按 [房间协议](ROOM_API.md) 使用座位凭证。
- `POST /collection` 携带身份，返回 `owned`。平台可在转给客户端时补充自己的 `balance`。浏览器不直接调用 `/aisay/*`。平台接管页面发来的 `/draw`、`/buy`，完成下述流程后才给页面返回 `role, owned`。直连本地体验请保留雪花模式。
- 以下订单和发放接口仅供平台服务端使用。例子里的变量均来自平台，`requestId` 是一次购买意图的固定编号。

## 先报价，再确认

1. `POST /aisay/orders` 传 `{accountId,ownerId,kind,requestId}`。`kind` 为 `draw` 或 `buy`，直购另传 `role`。返回 `{orderId,amount,expiresAt,status}`，到期时间为 Unix 毫秒。同账号同请求号重复下单返回原单，改商品返回 409。只有 `pending` 可扣费。已拥有、已集齐在下单时拒绝。
2. AISay 用 `orderId` 作为唯一扣款编号，按报价原子扣款。失败不确认，订单自动过期。结果不明时先查平台账本。请勿对同一单二次扣款。
3. 扣款成功后 `POST /aisay/confirm` 传 `{accountId,ownerId,orderId,amount,paid:true}`。只在此时等概率抽未拥有角色。成功返回 `{orderId,role,owned}`。超时或断线重发同一确认，即使已过期也可取回原成功回执。`confirmed` 的订单同理，禁止重新扣币。后续收藏以 `/collection` 为准。
4. 身份不符 403、金额不符 409、订单未知 404 时先核对扣款和原订单，勿猜测改号。已扣但首次确认过期 410、角色已由别单解锁或已集齐 409 时返回 `refundRequired:true`。平台按原 `orderId` 唯一退款，重复通知也只退一次。5xx 或超时先重查，避免既退款又解锁。

## 结算

平台收到 `finished` 回调中的 `batchId` 后，带密钥调用 `GET /aisay/settlements/:batchId`，重启后仍能按批号查询。回调丢失时可轮询 `GET /rooms/:id/settlement`，带密钥会附同一份 `payout`，请保存批号。公开回放和页面不含账号清单。若出现 `rewardError`，请停发核对。

每批 `{batchId,grants}` 中每项含 `playerId, accountId, day, grantId, amount, reason`。平台只处理正数，按 `grantId` 唯一入账。重复读取、重复通知或发送超时均沿用该编号。以 UTC+8 结算日计算，只有正额清单占用名额，实际到账由平台核对。

- `first / second / other` 按最终名次发放。混合桌带 `_half` 后缀，减半向下取整。
- `bot / afk / same_owner / daily_limit` 分别指机器人、终局托管、非机器人席位不足两个不同主人、当日已满。均为零，机器人账号为 null。单个主人对机器人也为零。取消局不生成清单。
- 从包根目录运行 `node --test games/lake-deeds/aisay.test.mjs`，可复现模拟账本从开局、发奖、扣币、抽取到下一局选用角色的过程，无需平台连接。
