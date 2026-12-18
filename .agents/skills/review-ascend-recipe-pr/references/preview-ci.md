# CI、派发、预览与发布专项

普通复查先核实相关部署、检查与门禁。只有 workflow 变更或需要定位异常时才深入分段 checklist。

## 部署与门禁快查

### 预览究竟部署了什么

1. 从实际 PR、部署和 receiver 找出预览地址及最终重定向。Ascend 来源预览若由 `scripts/preview-prs.mjs` 生成，取线上 `/preview.json`，比对 repo、pr、sha、tree_sha 与目标 PR、`git rev-parse <HEAD>:recipes`。查对应 preview branch、renderer 部署提交及锁里的其他来源。直接改 recipes 的 PR 查它自身的 deployment SHA，不套用来源 PR 的 marker。
2. 分别记录“精确 head”“配方树相同、全仓 SHA 不同”“内容不同”“无法核实”。同树时检查 receiver 是否按 tree 跳过重建，另核 renderer 和 owner 变化。域名别名可能仍指向旧构建，必要时对照不可变部署链接。marker 匹配也要访问这次实际改变的配置。
3. 把原始 query 放在扩展名后，抽查 `/<org>/<model>.json?hardware=…`、`.md?hardware=…` 与页面。检查响应内容、选中的硬件/变体/preset、关键命令或 Guide 锚点。裸 `.json`、`/hw/<id>.json`、`/presets/<key>.json` 是其他出口。保护页、404、422、静默调整与构建失败分别描述。无法访问页面时只报告已核实的部署层级。
4. 正式站独立查主线 lock、内容 provenance 和同入口结果。若 PR 已合入或 preview 已清理，检查合入提交或后继树是否包含目标改动。PR 评论、页面部署、正式发布和 NPU 推理分别给结论。

### CI 失败与合入条件

- 把当前 head、合成 merge 的父提交、run ID、attempt、job ID 和触发事件对齐。重跑只覆盖失败 job 时保留原先通过的证据，不混用旧 head 的失败、审批或日志。先看 [两层校验](validation.md#在独立环境复现两层校验)，再看 `ci-gate` 和实际分支规则。
- 从第一个失败步骤读日志。区分 select-tests 内部 rebase 冲突、CODEOWNERS 路径检查、审批缺口、GitHub API 503/限流、lint/DCO 与真实用例失败。汇总 bot 的“缺少审批”可能来自判断前的 API 失败，GitHub 显示 MERGEABLE 也不保证 CI 的重放成功。给出匹配的处置建议，不在只读检视中触发重跑。
- 核对目标分支规则和实际 gate 实现。逐文件检查 owner 覆盖、有效批准与反对、审批是否跨提交保留、是否要求关闭全部讨论。检查通过、冲突状态、reviewDecision、未解决线程和最终是否可合入独立记录。已反证的 bot 意见可能仍需按规则关闭讨论，说明证据与流程待办，避免要求无效改码。
- NPU 作业失败时按主机、角色、rank 和时间线查最早异常，区分镜像、设备分配、缓存共享、内存与下游连锁超时。用入参、日志和有控制变量的对照判断因果。镜像不同、最后一个 traceback 或一条告警都不能单独定位根因。

## 分段核验 checklist

- [ ] CI01 读取实际 YAML 解析后的 on/paths/branches/types/if/permissions/concurrency；区分 PR 事件、workflow_run、repository_dispatch、schedule 和 workflow_dispatch，不把标签条件假定为所有路径共用。
- [ ] CI02 sender 构造的 event_type、source、PR 编号、head/仓库等字段与 receiver 的实际消费一致；不同 source 的同编号 PR 不串线。
- [ ] CI03 检查启用开关的读取层级、job/container/runtime、工具版本和网络边界。代理、Node/action HTTP、apt、gh 不是同一条路径，不沿用旧修复猜测新错误。
- [ ] CI04 gh/API 请求体和类型与安装版本兼容；容器内 gh 版本由实际镜像/包源决定，不假定 host 工具可用或总是最新版。payload 可用离线 stub 检验，不调用真实 dispatch。
- [ ] CI05 特权 pull_request_target/workflow_run 路径不检出并执行未信任 PR 代码；若会消费 artifact/内容，追踪来源校验和执行边界。PR 数据进入 shell 前不得成为命令插值。
- [ ] CI06 token 权限、仓库安装范围、branch 更新/删除范围及 secret 使用满足所需最小能力；不输出 token，无法访问管理员配置时写不可确认，不能凭 job 文案断言配置正确。
- [ ] CI07 receiver 选择正确 source，并把 PR head/内容身份写入 preview 来源；检查 assembly 真正消费该来源，branch 存在不是构建证明。
- [ ] CI08 build、Vercel deployment、实际页面/preview metadata 分别确认。HTTP 200 可能是登录、保护或错误页；页面链接和 dispatch 204 都不是部署成功证明。
- [ ] CI09 preview 是否陈旧优先比较相关 recipes tree 和 renderer/owner 依赖；旧全仓 SHA、无关 rebase 或 unchanged no-op 不自动意味着旧配方。主线 renderer/依赖变化若会改变输出则另核对。
- [ ] CI10 评论的资格、bot 所有权/hidden marker、内容一致性、分页、幂等与 per-PR 并发有效；工作流只成功维护链接时，不描述为已确认部署完成。
- [ ] CI11 对短暂网络/5xx/限流的重试有上限并尊重 Retry-After；创建评论等写请求避免不确定成功后的重复提交。永久权限/语法错误不靠无限重试解决。
- [ ] CI12 schedule 调查列出 cron 时区、default branch、启停状态与最新真实 event 时间；区分事件未出现、queued、failed、skipped 与成功 no-op。没有 run 不能仅凭 YAML 正确就断言 GitHub 内部调度根因。
- [ ] CI13 按变更范围核对 open/synchronize/label change/close/reopen/merge 以及无配方变化更新；条件不一致时解释实际行为，不把评论生命周期等同于 branch 生命周期。
- [ ] CI14 source bump 与生产发布核对官方 source/lock、recipes 子树、部署 metadata 和关键导出；预览成功、依赖 merged、source-lock 更新和正式发布是不同阶段。

## 结论形式

按实际工作流记录 sender → receiver → branch/source lock → build → deployment → 页面内容身份。评论维护和主线 source bump/production 各自核实，二者可独立发生。

每段填“成功/失败/未触发/运行中/未核实/不适用”，附 run/部署链接与时间。找到最早的失败边界后再分析日志根因，不将后续缺产物重复报成独立 bug。

正常 model PR 可只报告相关验证结果和可用预览链接；不能声称“预览可用”仅因拼出了确定性 URL。

## 操作边界

读取 run、部署和页面属只读；rerun、dispatch、加标签、改开关、创建/更新评论都产生外部影响，须属于用户已授权范围。不要为检视顺手触发一个真实部署。已获明确恢复授权时，完成最小诊断后使用已存在的恢复入口，并观察结果，不额外发明调度系统。
