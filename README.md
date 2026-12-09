# 酒馆战棋社群系统

| 目录 | 内容 |
| --- | --- |
| [backend](backend/README.md) | Java 后端、数据库迁移和运行方式 |
| [frontend](frontend/README.md) | 玩家网页和管理后台 |
| [database](database/README.md) | 数据库设计资料 |
| `deploy/nginx/` | Nginx 部署配置 |
| `backend/scripts/` | 赛事、车队和实时同步冒烟脚本 |
| `.design-rules/` | 项目设计规范 |

## 分支与发布

`main` 维护网页和后端。`release/personal-miniapp` 维护可上传的微信小程序，发布包从该分支提交中的 `miniapp/` 打包。使用独立检出操作小程序发布分支，可以同时保留主仓库中的本地预览和独立小程序工作区。

服务器部署前先提交并推送对应源码。小程序开发版本从已提交的源码上传，微信审核与正式发布在开发版本上传后单独进行。
