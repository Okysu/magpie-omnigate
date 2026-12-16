# OmniGate for Magpie

在 [Magpie](https://usemagpie.ai/) 中使用一个 [OmniGate](https://gate.oky.su) API Key 为多个 Agent 选模型，查看钱包余额和套餐剩余额度。

## 安装

在终端执行以下命令。首次使用插件时，Magpie 可能需要下载 Bun。登录时在提示框输入 OmniGate API Key。

```sh
magpie plugin add github:Okysu/magpie-omnigate
magpie plugin login omnigate
magpie sync
magpie quota omnigate
```

在 Agents 中为 Codex、Claude Code 等选择 `omnigate/<模型 ID>`。插件将 Key 交给 Magpie 管理，默认连接 `https://gate.oky.su/v1`。

## 节点与请求压缩

在 OmniGate 的「插件选项」中打开「使用上海 Edge」即可切到上海，关闭时使用东京主站。也可以执行以下命令，插件名以 `magpie plugin list` 中的安装来源为准。

```sh
magpie plugin options github:Okysu/magpie-omnigate '{"shanghai":true,"gzip":true}'
magpie sync
magpie quota omnigate
```

模型发现和请求使用所选节点。额度从东京读取，套餐名称旁显示两地 API 的在线状态和往返毫秒数，实心圆标出所选节点。测速匿名访问 `/v1/models`，包含上海转发到主站的时间。节点离线时请手动切换，插件不会自动重发。

「Gzip 请求压缩」默认开启。经 Magpie 插件 fetch 发送的 Chat、Responses、Messages JSON 请求达到 1 KiB 且压缩后更小时才会压缩。此设置仅影响客户端到 OmniGate 的请求。

## 模型与额度

- **模型**　同步时读取当前 Key 的 `GET /v1/models`，按名称过滤常见图像生成、语音、嵌入和重排模型。内置预设来自 [DSH 插件](https://github.com/Okysu/dsh-omnigate)，提供上下文、最大输出、图像输入和推理等级。预设以外的新模型按 ID 列出。
- **协议**　Claude 默认使用 Anthropic Messages，其他模型默认使用 OpenAI Responses。Magpie 也可以直接转发客户端原有的 Messages、Responses 和 Chat Completions 请求。
- **额度**　在用量页面或通过 `magpie quota omnigate --json` 查看当前 Key 所属工作区的可用钱包余额、各有效套餐的额度窗口、Key 消费限额和用户组限制。数据来自 `GET /v1/account`，刷新由 Magpie 管理。
- **多个套餐**　每条规则独立显示用量、上限、百分比和接口返回的重置时间。窗口仅供查看，当前模型能否使用其他套餐或钱包由 OmniGate 判断。
