# 酒馆战棋社群系统数据库设计

一期采用 MySQL 8.4 LTS，存储引擎为 InnoDB，字符集为 utf8mb4。手机网页、PC、微信小程序和管理后台共用同一套数据。系统只面向国服，车队与赛事首期均为单排。资金功能记录人民币赞助、到账、发放与退款，钱款由相关方自行处理。

[`schema.sql`](schema.sql) 是空库建表脚本，包含 26 张业务表、2 个查询视图和 3 条单排模板种子数据。示例命令：

```sh
mysql --default-character-set=utf8mb4 -u YOUR_USER -p jiuguan < database/schema.sql
```

先创建空库 `jiuguan`。建表脚本会设置当前会话的字符集和时区，业务连接池也应设置 `time_zone = '+00:00'`。时间字段以 UTC 写入 `DATETIME(6)`，网页和小程序按北京时间展示。MySQL DDL 会隐式提交，失败后应检查已创建对象再修复或重新创建空测试库。

## 表与关系

| 表 | 一行代表什么 | 核心字段或约束 |
|---|---|---|
| `app_users` | 一个站内玩家账号 | 稳定的内部 ID、可修改的国服游戏 ID、账号状态及管理员标记 |
| `auth_identities` | 一种登录身份与玩家的绑定 | `provider + provider_scope + provider_subject` 唯一。小程序身份以 AppID 为作用域 |
| `private_files` | 一个通过私有对象存储管理的附件 | 上传人、用途、对象键。成绩截图、赞助或发放凭证均可选 |
| `car_sessions` | 一次临时车队邀约 | 队长、人数、预约时间、招募及解散状态 |
| `car_invitations` | 一次定向邀请 | 每个邀约对同一玩家最多一条待处理邀请 |
| `car_members` | 一次成员加入记录 | 保留离开与移除历史，同一用户同时只有一条有效成员记录 |
| `car_rounds` | 车队的一局 | 系统生成局号，同一车队最多一个开放局 |
| `car_round_players` | 某一局的玩家和名次 | 局内玩家唯一。保存玩家快照、报分人、可选截图及分数 |
| `event_rule_templates` | 一个来源明确的模板版本 | 黄金公开赛式、宿舍英雄式和社群单桌赛 |
| `events` | 一场玩家自建赛事 | 主办方、人数、报名截止、开赛时间及当前规则版本 |
| `event_rule_versions` | 一次赛事规则发布 | 模板引用、自由说明及生效参数快照 |
| `event_registrations` | 一名玩家的一场赛事报名 | 同场唯一，记录正式、候补、退出或移除状态 |
| `event_stages` | 一轮晋级赛或决赛 | 轮号、规则版本及局数或积分结束条件 |
| `event_draws` | 某轮的一次抽签版本 | 重试幂等键、随机种子、算法版本和发布状态 |
| `event_draw_entries` | 该次抽签的一名选手 | 引用有效报名，保存首轮、晋级或替补来源和游戏 ID 快照 |
| `event_tables` | 抽签结果中的一桌 | 桌号、人数和晋级名额 |
| `event_table_seats` | 选手占用的桌位 | 有效桌位和有效参赛者唯一。替补前后座位分别保留 |
| `event_games` | 某桌某局的一次尝试 | 局号、重赛次数和确认状态，同桌同局最多一场有效对局 |
| `event_game_results` | 一名选手在一局中的成绩 | 名次、状态、积分和选填截图。已确认名次在同局唯一 |
| `event_stage_standings` | 选手的某轮排名快照 | 分数、同分比较依据、晋级标记及结算版本 |
| `event_final_results` | 选手的最终成绩快照 | 名次、积分、特殊结果和公示版本 |
| `event_sponsorships` | 一笔人民币初始奖金或追加赞助 | 金额为分，支持匿名展示，确认后计入奖金池 |
| `event_prize_items` | 一个名次的一项现金或实物奖励 | 现金金额、实物名称及数量 |
| `event_reward_records` | 一项奖励对应的一笔发放记录 | 引用具体成绩版本，记录发放状态、人员及凭证 |
| `moderation_cases` | 一条举报、成绩异议或资金争议 | 目标、处理状态、证据和结论 |
| `audit_events` | 一次重要变更 | 操作者、前后值、原因和请求标识。自动任务可以无操作者 |

```mermaid
erDiagram
    app_users ||--o{ auth_identities : binds
    app_users ||--o{ car_sessions : captains
    car_sessions ||--o{ car_invitations : invites
    car_sessions ||--o{ car_members : includes
    car_sessions ||--o{ car_rounds : plays
    car_rounds ||--o{ car_round_players : records
    car_members ||--o{ car_round_players : participates
    app_users ||--o{ events : organizes
    events ||--o{ event_registrations : accepts
    events ||--o{ event_rule_versions : publishes
    event_rule_templates ||--o{ event_rule_versions : supplies
    event_rule_versions ||--o{ event_stages : governs
    event_stages ||--o{ event_draws : draws
    event_draws ||--o{ event_draw_entries : snapshots
    event_registrations ||--o{ event_draw_entries : enters
    event_draws ||--o{ event_tables : groups
    event_tables ||--o{ event_table_seats : seats
    event_tables ||--o{ event_games : plays
    event_games ||--o{ event_game_results : records
    event_table_seats ||--o{ event_game_results : scores
    event_stages ||--o{ event_stage_standings : ranks
    events ||--o{ event_final_results : publishes
    events ||--o{ event_sponsorships : records
    events ||--o{ event_prize_items : allocates
    event_prize_items ||--o{ event_reward_records : issues
    event_final_results ||--o{ event_reward_records : awards
```

## 车队当前局如何结算

1. **发车与首局。** 创建邀约时在同一事务写入队长成员关系和第 1 局。成员加入后写入当前局名单并保存游戏 ID 快照，页面通过车队 ID 取得当前局。成员选择玩家和名次即可，表单无需填写局号。
2. **共享报分。** 任一有效成员可以修改本局名单中任意玩家的名次。服务端根据当前开放局和目标玩家定位行，并校验客户端提交的局标识，避免旧页面的表单写到下一局。截图可留空。同一玩家覆盖本局草稿时保留变更日志。
3. **移除与补位。** 队长在阵容锁定后仍可移除成员。开放局的离开者标记 `excluded_at`，其草稿保留但排除在确认校验之外。同一玩家在开放局重新加入时，更新现有名单行的成员关系并清空旧草稿，变更前值写入审计。已经确认的局、名单及积分保持可查。
4. **队长确认。** 事务锁定车队和当前局，且名单、报分和确认都使用同一锁顺序。校验在场名单非空、人人有名次、局内名次互异，再一次性确认并冻结该局。冲突可暂存在开放局，确认前必须处理。积分按 `9 - 名次` 计算，首名 8 分。个人历史仅查询 `confirmed_car_history`。
5. **下一局或解散。** 队长从已确认的尾局开下一局时，系统生成下一局号并复制当时的有效成员名单。队长也可以解散并保留历史。没有开始报分的邀约可走取消流程。开始下一局与解散在同一车队行上串行化，用当前尾局 ID 做重试校验。

## 正式赛事如何抽签与晋级

- **规则快照。** 保存来源模板版本、桌位上限、预定轮次数或决赛结束条件、同分规则、人数不足及替补处理方式。积分表在一期统一固定为 `9、7、6、5、4、3、2、1`，可在规则快照中展示；计算以 SQL 生成列的固定映射为准。已发布版本只追加，后续阶段保存所用版本。
- **报名关账。** 报名、候补补升和截止任务均先锁定赛事行。服务器时间到达截止即停止新增报名和转正，即使后台任务稍后运行。截止任务锁定有效名单，保存游戏 ID 快照，使用如 `cutoff:stage:123` 的固定请求键写入抽签记录。抽签服务重试沿用已有记录和种子，确保不会产生两份有效分桌。
- **分桌与替补。** 系统按实际人数和规则分桌，校验各桌名额与席位。无法合法分组时保留截止名单并进入待处理。重抽需说明原因，并在事务中将旧结果标为被替代后发布新版本。开赛前在原桌替补时，写入替补条目、关闭原座位、插入替补座位并记录原因。开赛后的调整保留已经登记的桌位和成绩。
- **录分与晋级。** 按桌次和实际局次登记。参赛者报自己的名次，主办方可核对和代录，截图选填。确认局时校验全部有效参赛者已有成绩或裁定、名次合法且互异。重赛把原尝试标为无效，再新建尝试。结算比较轮次总分降序、从最好到最差排序的单局名次数组升序，再比较最后一局名次升序。仍无法排定时按公示条款裁定，并保存依据。记录完整排名修订后再生成下一轮抽签名单。
- **公示与更正。** 按赛事读取最近一次完整提交的最终结果版本。更正在同一事务发布完整新版本，引用旧版本的奖励记录继续可查。对于已经生成下轮赛程的更正，由主办方先核对后续影响，保留裁定和变更原因。黄金公开赛式决赛按达标当局结算后排名。正式赛比分和日常 8 分表分别保存，跨赛事统一积分榜暂不累计。

## 赞助与奖励

- **资金字段统一以人民币分保存。** 初始奖金和玩家追加赞助共用一张登记表。只汇总 `confirmed`，待确认、驳回和已退款的记录排除。读取 `event_prize_balances` 得到初始金额、追加金额与奖池金额。公开响应按匿名设置过滤姓名并排除凭证。
- **确认与发放幂等。** 追加赞助以赛事、提交人、请求键去重。到账确认使用条件更新 `pending → confirmed`。锁定奖金方案时锁赛事行，校验现金分配之和不超过已确认奖池。比赛结束后按当前公示名次幂等生成奖励记录，并核对奖励名次与最终成绩一致。
- **退款和成绩更正。** 主办方线下处理后登记退款或发放状态。未发放的旧奖励记录可作废并重新生成。已发放记录和凭证保留，存在补发差额或退款导致的预算异常时记录后续处理与审计。系统无需支付订单、收款码、余额账户或代付表。

## 数据库约束与服务端职责

SQL 提供显式表级外键、唯一性、取值范围、积分生成列和幂等索引。条件唯一约束使用可空生成列及唯一索引。以开放局为例，开放时生成车队 ID，已确认或作废时生成 `NULL`，从而允许同一车队保留历史局，同时限制为一个开放局。有效成员、已发布抽签、桌位、已确认名次和奖励发放采用同一机制。规则与排名比较依据以 JSON 保存，奖金池汇总使用条件求和。 [MySQL 8.4 建表与索引说明](https://dev.mysql.com/doc/refman/8.4/en/create-table.html)

跨记录的角色权限、名额容量、截止时间判断、名单完整性、规则版本冻结、阶段结果发布和奖金预算锁定由服务端在事务中校验。后台写审计与业务修改同一事务提交。文件下载须校验实际访问权限并使用短时授权，避免凭证或可选截图进入公开响应。

双打功能留给后续版本，可通过新增队伍、成员与参赛主体关联扩展。现有单排报名、名次、积分和历史记录保持原有解释。
