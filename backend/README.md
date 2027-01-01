# 酒馆战棋后端

首批可运行接口使用 Java 21、Spring Boot、MyBatis-Plus、Flyway 和 MySQL 8.4。API 默认监听本机。微信登录、真实附件存储及运营后台其余模块后续实现。当前抽签扫描随 Spring Boot Web 进程启动，独立任务进程后续部署。网页已接入下表接口。

## 本地运行

创建名为 `jiuguan` 的空 MySQL 数据库与供本地开发使用的数据库账号。Flyway 在启动时执行 `V1` 建表基线、`V2` 网页凭据与登录会话、`V3` 可选开打时间和 `V4` 登录端隔离迁移。生产环境需要通过 HTTPS 提供 API，并配置合适的迁移及应用账号和密钥管理。登录限流与过期会话清理已内置，见下方配置项。

```sh
cd backend
export JIUGUAN_DB_URL='jdbc:mysql://127.0.0.1:3306/jiuguan?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true'
export JIUGUAN_DB_USER=jiuguan
export JIUGUAN_DB_PASSWORD='replace-with-local-password'
mvn package
PORT=8081 JIUGUAN_SURFACE=player java -jar target/jiuguan-backend-0.1.0-SNAPSHOT.jar
```

在另一个终端使用相同的数据库环境变量，再启动运营后台：

```sh
cd backend
PORT=8082 JIUGUAN_SURFACE=admin \
  java -jar target/jiuguan-backend-0.1.0-SNAPSHOT.jar
```

玩家端使用 `http://127.0.0.1:8081/`，运营后台使用 `http://127.0.0.1:8082/`。两个进程共享 MySQL，登录会话绑定各自端。后台仅接受管理员登录，抽签定时任务只在玩家进程运行。车队、赛事和反馈的原记录在后台内查看。

`V1__baseline.sql` 是原数据库方案的冻结副本，新改动使用新增迁移。首次启动前请选用空库，已有按方案手动建表的库需要独立核对迁移基线。MySQL 的业务连接使用 UTC 和 READ COMMITTED。车队写操作先锁父记录，随后读取最新名单和当前局。

## 代码分层

接口按 `controller / service / mapper / dto / entity` 分层。Mapper 接口在 `cn.jiuguan.mapper`，SQL 在 `src/main/resources/mapper/*.xml`。

| 层 | 职责 |
|---|---|
| `controller` | 只做参数绑定与委派，不写业务判断 |
| `service` | 业务规则、事务边界和状态流转 |
| `mapper` | 数据访问。单表读写用 MyBatis-Plus 的 `BaseMapper` 和 `LambdaQueryWrapper` |
| `dto` | 请求体与响应体 |
| `entity` | 单表实体 |

加锁、CTE、窗口函数、JSON 字段、生成列、复合主键和保留字相关的语句一律写在 XML 里，对应的 Mapper 不继承 `BaseMapper`。生成列不映射成实体字段，避免被写进 INSERT。跨模块传递的当前登录者放在 `common`。

根包 `cn.jiuguan` 只保留启动类、配置、定时任务和 WebSocket 入口。

## 内置的登录限流与会话清理

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `JIUGUAN_AUTH_RATE_LIMIT_PER_MINUTE` | `10` | 同一来源 IP 每分钟允许的 `/auth/login`、`/auth/register`、`/auth/wechat` 次数，超出返回 429。计数按进程内存保存，多实例部署时各算各的，需要靠 nginx 兜底 |
| `JIUGUAN_AUTH_THROTTLE_SWEEP_MS` | `300000` | 清理过期计数窗口的间隔 |
| `JIUGUAN_SESSION_CLEANUP_INTERVAL_MS` | `600000` | 删除 `user_sessions` 中已过期行的间隔，每次最多删 5000 行。仅在玩家端进程运行，删除条件不区分端 |

限流只信任本机反代转发过来的 `X-Forwarded-For` / `X-Real-IP`，直连请求按实际来源地址计数，所以后端必须继续只监听 `127.0.0.1`。nginx 侧配置见 `deploy/nginx/jiuguan.astocklab.com.conf`。

「低于小毛」成就参照的战网 ID 通过 `JIUGUAN_BELOW_MAO_GAME_ID` 配置，设为空字符串即关闭该成就。

## 网页赛事 WebSocket

网页和小程序从 `/ws/events/{id}/scores` 与 `/ws/cars/{id}/scores` 接收席位和成绩变更信号。小程序服务器域名中的 socket 合法域名需允许 `wss://jiuguan.astocklab.com`。成绩写入及读取使用 HTTP 接口。使用 Nginx 代理玩家端时，在玩家域名的 `server` 中加入以下配置。

```nginx
location ^~ /ws/ {
    proxy_pass http://127.0.0.1:8081;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 90s;
}
```

## 已实现 API

接口统一以 `/api/v1` 开头。登录返回 12 小时有效的 Bearer 令牌。主键在响应中以字符串传输。

| 方法 | 路径 | 功能 |
|---|---|---|
| POST | `/auth/register` | 注册网页账号，需要 `username`、`gameId`、`password`。战网 ID 格式为 `昵称#数字编号`，同步作为显示昵称 |
| POST | `/auth/login` | 使用 `username` 和 `password` 登录 |
| POST | `/auth/logout` | 撤销当前令牌 |
| GET | `/me` | 查看自己的资料 |
| PUT | `/me/game-id` | 更新国服游戏 ID，字段为 `gameId` |
| GET / POST | `/cars` | 浏览招募中车队或创建车队。创建必填 `title`，可选 `startsAt`、`notes` 和 `voicePreference`，开打时间为空表示随时开打 |
| GET | `/cars/mine/locked` | 查看自己已加入且当前锁车的车队 |
| GET | `/cars/{id}` | 查看车队、成员和当前局。开放局名次仅有效成员可查 |
| POST | `/cars/{id}/join` | 加入车队 |
| GET / POST | `/cars/{id}/invitations` | 队长查看已发邀请，或填写 `gameId` 发送定向邀请 |
| GET | `/cars/invitations/mine` | 查看收到的邀请 |
| POST | `/cars/invitations/{inviteId}/accept` | 本人接受邀请并加入车队 |
| POST | `/cars/invitations/{inviteId}/decline` | 本人拒绝邀请 |
| PUT | `/cars/{id}/recruitment` | 队长锁定或重新开放招募，字段为 `locked` |
| DELETE | `/cars/{id}/members/{playerId}` | 成员退出或队长移除，释放招募名额 |
| PUT | `/cars/{id}/rounds/{roundId}/players/{playerId}` | 仅在满 8 人且锁车时为本局任意有效成员登记名次，字段为 `rank` |
| POST | `/cars/{id}/rounds/{roundId}/confirm?snapshot={scorecardVersion}` | 队长确认整局成绩 |
| POST | `/cars/{id}/rounds/{roundId}/next` | 队长开始下一局 |
| POST | `/cars/{id}/rounds/{roundId}/disband?snapshot={scorecardVersion}` | 队长解散并保留名次历史。锁车时不满 8 人的车队无需报分，可直接解散 |
| GET | `/cars/{id}/history` | 查看已确认战绩 |
| GET | `/event-rule-templates` | 读取内置单排赛制模板及当前账号的自定义模板 |

### 赛事接口

同队同桌模板将战队作为随机分桌单位。按团队总分晋级时，每轮同队同桌。按个人成绩晋级时，仅首轮同队同桌。此类模板不能同时使用自由选桌或低于队伍人数的首轮同队上限，创建冲突返回 400。详情中的 `tables` 只包含当前轮已入座的分桌，历史分桌通过 `rounds` 查看。

自由组队赛在报名期有正式名额时需要选队或建队。满员后可向 `/events/{id}/registration` 提交不带战队信息的请求加入候补，补位时继承空出的队伍席位。选队提交时若名额已满，返回 409，由选手明确选择是否加入候补。

定时赛报名截止时，满员按原规则自动分桌，未满员进入 `draw_blocked`。开赛前主办方和管理员可以在详情查看 `cutoffPlan`，选择延长报名或确认当前能凑齐的最大整桌数。每桌 8 人，按报名顺序保留席位，自由组队按满队顺序保留整队。其余人员保留原报名时间转入候补。若不足一桌、原晋级名额或同队上限不兼容，页面说明原因，不能强行分桌。确认时重新比对名单和赛程，冲突返回 409，须重新读取详情。即时赛仍然人满开赛。

本地回归使用 `python3 scripts/event_cutoff_smoke.py`。仅限隔离测试库，需配置指向本机的 `JIUGUAN_API`、`JIUGUAN_ADMIN_API`、`JIUGUAN_TEST_SOCKET` 和 `JIUGUAN_TEST_DB_NAME`。该脚本创建测试账号、授予其中一名测试账号管理权限，并调整测试赛事时间。

| 方法 | 路径 | 功能 |
|---|---|---|
| GET / POST | `/events` | 赛事大厅、创建并发布赛事。`initialFen` 是初始奖金，`initialPrizeSource` 是来源：`organizer`（默认）、`sponsor`（须带 `initialSponsor`）、`pool` |
| GET | `/events/{id}` | 比赛说明、报名状态、截至后抽签结果 |
| GET | `/events/{id}/scores` | 查看当前报分、各轮各桌已确认的单局战绩与累计积分、已结算晋级状态及最终排名 |
| POST | `/events/{id}/registration` | 正式报名期内报名、候补 |
| POST | `/events/{id}/reserve-registration` | 正式报名截止至开赛前，仅加入候补名单。详情中 `reserveSignupOpen` 表示是否处于此时间段 |
| GET | `/events/{id}/reserve-candidates?q=关键词` | 本场主办方、管理员按昵称或战网 ID 搜索可添加的玩家。最多返回 12 个结果，精确匹配优先 |
| POST | `/events/{id}/reserves` | 提交选中结果的 `playerId` 和 `gameId`，直接加入候补名单。后台两条接口均在路径前加 `/admin` |
| POST | `/events/{id}/confirm-reduction?snapshot={cutoffPlan.snapshot}` | 主办方确认整桌方案。后台路径在前面加 `/admin` |
| POST | `/events/{id}/extend-signup` | 等待分桌期间，主办方用 `expectedVersion`（详情的 `editVersion`）和 `signupClosesAt` 延长报名，不改开赛时间 |
| DELETE | `/events/{id}/registration?snapshot={withdrawalVersion}` | 撤回或弃权，使用赛事详情返回的本人退出版本 |
| POST | `/events/{id}/scores/desks/{desk}/games/{number}/confirm?snapshot={scorecardVersion}` | 使用成绩页当前桌的版本。后台路径在前面加 `/admin`，版本取自 `scoreboard.desks` |
| GET / POST | `/events/{id}/sponsors` | 查看可见的赞助记录、登记追加金额 |
| POST | `/events/{id}/sponsors/{sponsorId}/confirm` | 由主办方确认到账 |
| POST | `/events/{id}/cancel` | 主办方取消尚未开始报分的赛事，记录公开原因 |
| POST | `/events/{id}/sponsors/{sponsorId}/refund` | 主办方登记已线下全额退回的追加赞助 |
| GET | `/events/{id}/prize-sources` | 奖金来源拆分：主办方承诺或赞助商、追加赞助、公共池划拨，以及待运营确认的公共池申请 |
| GET | `/prize-pool` | 公共奖金池概览、流水和赞助排行 |
| POST | `/prize-pool/sponsors` | 登记一笔公共池赞助，等待运营确认线下到账 |
| POST | `/admin/prize-pool/sponsors/{id}/confirm` | 运营确认赞助到账 |
| POST | `/admin/prize-pool/sponsors/{id}/allocations` | 运营把已到账赞助划拨到指定赛事 |
| POST | `/admin/prize-pool/requests/{id}/approve`、`/reject` | 运营确认或驳回主办方的公共池划拨申请 |

赛事详情的 `canAddReserve` 控制直接添加入口。正式报名截止后至开赛前，以及原有赛中替补窗口内可操作。提交时再次检查身份、时段、玩家编号、战网 ID 和报名状态。添加不改变座位，选手可取消候补。V49 将管理方直接添加记录为 `added`，覆盖同一选手的待处理邀请，旧版客户端发出的其他邀请仍须本人接受。首轮按候补顺序补位，个人晋级轮优先按成绩顺延淘汰选手，再从管理方添加及已接受邀请的候补中按顺序补位。按团队总分晋级后不可单人补位。

抽签任务默认每 5 秒扫描一次到期赛事，可通过 `JIUGUAN_DRAW_INTERVAL_MS` 调整。名单冻结、随机分桌和结果发布使用同一事务。人数不足时保存名单并显示待处理。本次已接入逐局录分、主办方整局确认、同分晋级、后续轮次抽签和决赛公示。已支持奖金和实物方案、开赛前锁定与赛后发放登记。支持取消尚未开始报分的赛事和登记线下全额退款。已接入平台举报和成绩异议处理。成绩更正、截图上传及其他平台模块待接入。

初始奖金来源有三种：主办方承诺和标注赞助商在发布时直接计入奖池，区别只在是否展示赞助商名称；公共奖金池是社群资金，主办方发布时只记一笔申请，运营确认后才从奖金池扣款并计入赛事，余额不足时确认失败、申请保持待处理。运营自己创建赛事时直接从公共池划拨，余额不足则整个发布回滚。赛事取消时，待处理的申请自动关闭，已划拨的金额退回公共池。系统只做登记，不收款。

### 奖励接口

| 方法 | 路径 | 功能 |
|---|---|---|
| GET / POST | `/events/{id}/rewards` | 查奖励方案及发放清单，或由主办方增设名次奖励 |
| DELETE | `/events/{id}/rewards/{item}` | 移除尚未锁定的奖励 |
| POST | `/events/{id}/rewards/lock` | 开赛前锁定方案与奖金池 |
| PUT | `/events/{id}/rewards/payouts/{payout}` | 登记线下发放状态和备注 |

仅已锁定方案会在决赛公示时生成发放清单。发放备注只对主办方可见。

### 平台反馈接口

| 方法 | 路径 | 功能 |
|---|---|---|
| POST | `/cars/{id}/reports` | 登录玩家举报车队邀约 |
| POST | `/events/{id}/appeals` | 正式参赛者提交成绩异议 |
| GET | `/me/cases` | 查看自己的反馈与处理结论 |
| GET | `/admin/cases` | 平台管理员按类型和状态查看队列 |
| PUT | `/admin/cases/{id}` | 标记核查中、处理结案或驳回结案 |

管理员通过数据库已有的 `app_users.is_platform_admin` 标识授予，普通注册账号无管理权限。由具备权限的运营人员在数据库内按内部玩家 ID 授权，用户重新登录或刷新页面后可见后台入口。结案仅记录处理结论，赛事成绩更正由后续流程处理。

## 验证

启动后，对可写的临时测试数据库运行：

```sh
python3 scripts/smoke.py
python3 scripts/event_smoke.py
```

脚本会创建测试账号和车队，验证并发抢位、代填名次、冲突拦截、队长确认、下一局重试、锁定后补位、解散和历史积分。可通过 `JIUGUAN_API` 指定测试 API 地址。

`scripts/` 下还有这些脚本：`moderation_smoke.py` 验证举报与成绩异议，需要用 `JIUGUAN_ADMIN_API` 指向管理端；`score_socket_smoke.cjs` 验证 WebSocket 推送；`nginx_e2e_smoke.cjs` 验证 nginx 反代行为，需要先用 `nginx_e2e.sh` 起一个用仓库 `deploy/nginx` 配置的反代；`wechat_reminder_smoke.cjs`、`wechat_reminder_failure_smoke.cjs` 与 `wechat_reminder_unsubscribed_smoke.cjs` 分别验证微信订阅提醒的成功路径、失败路径（token 失效、授权保留、失败后可重订）和未订阅者不收到提醒，需要另起一个把 `JIUGUAN_WECHAT_API_ORIGIN` 指向本地 mock 的玩家端实例，并提供 `JIUGUAN_TEST_MYSQL`、`WECHAT_MOCK_PORT`，以及 `JIUGUAN_TEST_SOCKET`（本地）或 `JIUGUAN_TEST_MYSQL_HOST` 等 TCP 参数（CI）。

CI 在 `.github/workflows/event-regression.yml` 里分三个 job 跑：`event-regression` 跑前四个脚本，`nginx-proxy` 跑 nginx 反代验证，`wechat-reminder` 跑三个微信脚本。三个微信脚本都要把 `JIUGUAN_DRAW_INTERVAL_MS` 调小，默认 5s 超过脚本的等待窗口会假失败。

### 操作版本与并发确认

车队详情返回整局的 `scorecardVersion`，赛事按桌返回同名字段。单名次编辑仍使用原来的 `version`。点击确认、解散或退出时，先保存页面当前展示的操作版本，再弹出确认框。提交时将该值作为 `snapshot` 查询参数，禁止在用户确认后临时获取最新版本覆盖旧值。服务端锁定车队或赛事后再次比对。发生 409 时刷新详情，由用户重新核对，禁止自动重放写请求。已完成的幂等操作不重复结算。

发布时需要协调网页、小程序与接口版本。缺少操作版本的旧客户端无法执行受保护的写操作，需更新客户端。定时确认仍在数据库锁内根据最新成绩和截止时间判断。
