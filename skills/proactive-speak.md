# LX04 音箱主动播报与拉起表情球技能（proactive-speak）

用于定时提醒、事件播报、后台任务完成通知等**后端主动说话**场景。

## 唯一公开入口：音箱 APK :8876

- 公开协议定义在音箱端 APK（`io.github.gundamff.lx04onebot` / **老爱桌面**），局域网默认地址为 `http://<音箱IP>:8876`。
- 纯 DSH 或其他后端应**直接请求音箱 :8876**，不要把宿主机 `lx04-onebot` 的 `:8875` 当作对外主动播报入口。

## 端点速查

| 端点 | 用途 |
| :--- | :--- |
| `GET /v1/health` | 健康检查与播报 / orb 状态 |
| `POST /v1/show-orb` | 拉起并保持 `laoai-orb` |
| `POST /v1/speak` | 主动播报（`text` 与 `audio_url` 至少其一） |
| `POST /v1/stop` | 停止播报并释放 `keep_orb` |

## 红线

- 主动播报走 APK 内置 `:8876`；不要引导用户更改系统默认 HOME 桌面。
