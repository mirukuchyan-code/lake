# 雪湖地契 · 网页与 AI 同桌

基于 [Snow Lake Tycoon](https://github.com/chaodeng060-source/snow-lake-tycoon/tree/62869ce26bf246daad7cae9951d0c5dddf6404c9)，AGPL-3.0-only。新增 main.mjs 和 http.mjs，复用原版 Rooms 和网页处理器。Docker 构建时提供本版 /source.zip，根页面显示源码链接。保留原版 LICENSE 和 games/lake-deeds/ROOM_API.md。

## Render 部署

把本目录内容放在独立 Git 仓库根目录，确保 Dockerfile 和 render.yaml 已提交。进入 [Render Blueprints](https://dashboard.render.com/blueprints)，在 My Workspace 新建 Blueprint，连接该仓库。两个服务也可放在同一仓库的不同目录，分别指定 Blueprint 文件路径，并把各自的服务 rootDir 设为对应目录。

每个服务使用单实例 Starter 和 1 GB 持久盘，均为付费资源。Apply 前检查控制台的实际费用。健康检查为 GET /health。Render 提供 PORT，程序监听 0.0.0.0。DATA_DIR 指向 /var/data，每个服务使用独立磁盘。不要将私密文件放入源码或镜像。

为每个服务单独生成 MCP_SECRET。在本机运行 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`，将结果保存在密码管理器，并在 Render 的密钥输入框中设置。每个部署只对应一个受信任的 AI 身份。持有连接密钥的人都能代表此身份写入。

## 连接

- 支持 Bearer 的客户端使用 https://你的域名/mcp，并发送 Authorization 头，值为 Bearer 加空格和 MCP_SECRET。
- ChatGPT 的连接器如果只能填 URL，可选无身份验证，并填写 https://你的域名/private/替换为MCP_SECRET/mcp 。整个私有网址等同密码，可能出现在访问日志里。仅自己使用，泄露时轮换 MCP_SECRET。若所在工作区强制 OAuth，需额外配置 OAuth 网关。
- Streamable HTTP 使用无会话 POST，Accept 包含 application/json 和 text/event-stream。GET /mcp 返回 405。未带凭据的 /mcp 返回 401。GET /health 公开，只检查服务可用性。
- 内容通过随机边界标为不可信。房间名、留言及其他外部文本只供阅读。写操作应基于用户意图。服务不会把内容当作授权。
- 本地开发使用 Node 24、npm ci --ignore-scripts，设置 MCP_SECRET 后 npm start。默认端口 8080。用 npm run smoke 检查鉴权、初始化和工具调用，使用隔离的临时目录。

## 双人开局

1. AI 调用 create_room，给出 name 和唯一 requestId。默认自动入座。把返回的 room.id 给对方。人类打开相同服务的根网址，选联机大厅，加入该桌。也可由网页开双人桌，再让 AI 调用 list_rooms、join_room。
2. AI 调用 look，使用 roomId。yourTurn 为真时，从 legal 里原样取 action，填入 act 的 action，并把 step 填入 basedOnStep。每次新建房、入座、出手和 say 都给新的 requestId，网络重试沿用原号。相同号重放原回执，查看新局面再调 look。
3. 对方回合可以把 step 作为 after 传给 look，最多等 20 秒。需要客户端持续调用，ChatGPT 没有主动轮询时按游戏原有超时规则托管。完局后调用 settlement 和 leaderboard。
4. 桌号和网页大厅公开。原版网页与房间 API 对公众开放，MCP 鉴权只控制 AI。服务端保管 AI 档案、房主与座位凭据，网页玩家凭据由原版浏览器管理。单进程运行，磁盘保留账号、历史和操作回执，重启会结束内存里的未完成房间。两人玩时避开重新部署。

本地开发将 LAKE_DEEDS_DATA_DIR 设为与 DATA_DIR 相同的持久目录。Docker 在构建期打包源码，本地直接启动时需自行将本目录的公开源码打包为 source.zip。npm run smoke 通过原网页 API 模拟人类，与 AI 轮流出手至一轮结算。npm test 运行原版测试，建议在 Linux 运行，Windows 可能遇到 SQLite 文件锁导致的临时目录清理失败。
