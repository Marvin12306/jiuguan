# 王冠争夺战第一批成就

已接入日常和赛事结算、网页、小程序与管理后台。V45 默认关闭。所有结算实例升级完毕后，管理员在赛季管理中启用，之后切季自动延续开关，王冠与进度重新开始。启用前的成绩不回填。

## 一局的输入与输出

以日常车队的一局或赛事的一桌一局为单位。只采纳已确认、八个不同用户、个人名次恰为 1 至 8 的成绩。团队赛看个人名次。按实际出场者统计，提前下车但保留有效成绩的选手也参与。人数不足、未确认、缺席占位均跳过新规则，原有计分不变。上线前的局不补算。

调用 CrownRules.settle 时传入数据库结算时间、赛季王冠、用户 ID 到名次的映射、这八人的当前进度。返回王冠状态、过期标志、变更类型、八份新进度。调用方只覆盖返回的八人。空进度代表本季首次参赛。以用户 ID 关联，修改战网 ID 不重置。

| 标识 | 名称 | 结算方式 | 展示 |
|---|---|---|---|
| crown | 酒馆之王 | 无主时首局第一领取。有主时仅持有人在桌才争夺 | 独立身份 |
| kingSlayer | 弑王者 | 从在场王者手中夺冠 1、5、15 次 | 主成就 |
| throne | 不败王座 | 单次持冠期间卫冕最高 1、3、5 次 | 主成就 |
| comeback | 绝境翻盘 | 个人相邻两局第八后第一，累计 1、5、10 次 | 主成就 |
| topFour | 四强常客 | 最长连续前四 5、10、20 局 | 主成就 |
| runnerUp | 万年老二 | 最长连续第二 2、3、5 局 | 其他 |
| rollerCoaster | 大起大落 | 个人相邻两局第一后第八。解锁前只给线索 | 隐藏 |
| allRanks | 酒馆全家福 | 名次 n 对应第 n−1 位，八位全亮时解锁 | 收藏 |

所有进度按赛季隔离。个人相邻局可跨日常和赛事，不跨赛季。新档位使用 0 至 3 表示锁定及三个等级，既有连冠和连八的接口值保持原样。

## 存储与并发

使用独立 MySQL 表，通过 JdbcTemplate 参与现有 Spring 事务。

| 表 | 唯一键 | 核心字段 |
|---|---|---|
| crown_season | season_id | enabled_at、last_seq、holder_id 可空、last_played_at、defenses |
| crown_game | (season_id, seq)，另设全局唯一 (source_kind, source_id) | settled_at、revision、voided、rules_version |
| crown_game_place | (season_id, seq, revision, user_id)，同一版本名次唯一 | rank_no，保留修正前快照 |
| crown_progress | (season_id, user_id) | state_json 保存 Progress 快照 |
| crown_change | (season_id, seq, step) | 类型、前后持有人、发生时间、连续卫冕数 |

1. 接入 PlayerAchievementService.confirmCar 和 confirmEvent。保留现有锁顺序，在 requireConfirmed 成功且旧逻辑完成后，同一事务内调用新服务。赛事使用 confirmResults 前已读取的 placements，避免状态变更后查不到 submitted 行。
2. 共享锁读取 community_season_clock 当前赛季，再按主键 FOR UPDATE 锁定这一季的 crown_season。所有写入方统一按这个顺序，不在拿到王冠锁后重新锁业务表。切季沿用 CommunitySeasonService.switchSeason 的时钟排他锁，同事务创建新季空状态。
3. 持锁后用当前读检查来源，日常取 car_rounds.id，赛事取单桌 game ID。已存在则不推进。取数据库 UTC 时间和下一个序号，用当前读取得参与者进度，按序计算并写快照、进度及王冠。唯一键冲突或写入异常回滚，禁止忽略部分写入。序号解决同微秒跨桌结算排序。只在提交后推送失效通知。
4. 守擂、易主、首次领取分别记录 DEFEND、TRANSFER、CLAIM。其他桌不刷新持有人的活跃时间。连续 168 小时未参加有效局即失效，查询时也按同一截止点隐藏身份。下一次有效结算按 step 先写 EXPIRE，再写 CLAIM。过期时间取实际截止点。过期后原王者再赢也只算领取。
5. 首次发布采用两阶段开关。先部署所有写入实例并验证版本，再独占赛季时钟创建启用行。启用前已进入确认触发器的事务会先结束。启用后禁止旧写入实例接流量，回滚前停写。现有按玩家合并的补算队列不能恢复全局顺序，不能用于王冠重放。

## 更正与回放

管理员更正应校验原成绩版本、权限并审计操作者和原因。在原赛季锁内增加快照版本，保持原 seq 和 settled_at，作废则标记 voided。以该赛季首次启用时的空状态起算，按 seq 跳过作废局，逐局按规则版本重放。重建整季进度和王冠变更，清除不再出现的玩家和奖励。事务提交后统一刷新，期间不发历史通知。首版低频更正采用整季事务，压测超出锁等待预算时再引入检查点。历史季更正不可覆盖当前季。

## 客户端契约

- 玩家通过 GET `/api/v1/me/crown?season=0&page=1` 查看当前季，指定赛季 ID 可查看历史。PUT `/api/v1/me/crown/display` 保存当前季展示选择。
- 管理员通过 GET `/api/v1/admin/crown` 查看启用记录，POST `/api/v1/admin/crown/{season}` 启用当前季。重复启用不会清空进度。

- 个人成就响应增加可选的赛季进度、档位、收集名次和王冠有效期。公开名单只批量读取已佩戴徽章，不返回未解锁隐藏条件。王冠隐藏时，公开名单、找王入口及王冠殿堂均不暴露身份。
- 新版独立保存主成就、王冠显示开关和最多三个其他成就。服务端检查解锁状态。V35、V36 的 CHECK 限制旧键值，新增选择使用独立设置表 crown_display。旧客户端只更新其支持的字段，不清除其他偏好。历史季成就只在成就中心展示。
- 王冠殿堂按赛季和序号倒序分页，展示当前持有人、登基时间、卫冕次数和交接记录。长整型 ID 在 JSON 中使用字符串。列表查询不得回扫对局历史。

## 验证

在仓库根目录运行：

```sh
classes=$(mktemp -d)
javac -d "$classes" backend/src/main/java/cn/jiuguan/achievement/CrownRules.java backend/scripts/CrownRulesSmoke.java
java -cp "$classes" CrownRulesSmoke
```

数据库回归仅使用本地独立测试库。season_smoke.py 覆盖启用、隐藏、并发确认、跨来源进度、切季归档和纠错重放。operations_smoke.py 覆盖账号合并后的快照和进度迁移。双实例同秒抢首冠与数据库故障注入仍需专项验证。
