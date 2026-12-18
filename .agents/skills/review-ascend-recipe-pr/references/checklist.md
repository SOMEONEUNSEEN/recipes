# Recipe PR 详细 checklist

按变更选择模块，不为填满表格扩大审查。A–D 是配方审查基础；E–H 依具体行为启用；I 在形成结论前执行。仅 CI PR 中与模型无关的模块可记 N_A。

记录格式：**ID | PASS / FAIL / BLOCKED / NOT_RUN / N_A | 证据/版本 | 影响或下一步**。PASS 有正向证据；FAIL 是检查证实不满足；BLOCKED 是无法完成的具体前置；NOT_RUN 是未执行；N_A 要有范围理由。清单 FAIL 不自动等于 review finding，先做归因。

## A 范围、修订与已有讨论

- [ ] A01 确认目标仓库、PR 状态、目标分支、draft/merged/closed 区别，读取真实 changed files，不按标签推断全部范围。
- [ ] A02 固定 head/base/merge-base；标明本地工作区是否包含无关修改；不切换或清理用户现有分支。
- [ ] A03 完整读取 diff 与受影响文件；遇 API 截断、二进制、重命名或缺失 patch 时改用固定 Git 对象，不把缺失文本当作无改动。
- [ ] A04 读 issue comments、reviews、inline threads；分别记录当前、outdated、resolved 的意见与作者回应。逐项核实成立、已修、部分成立、证据不足或误报；bot/人工意见均不是无需复核的事实。
- [ ] A05 将 check、run attempt 和 job 对齐当前 head 或可证明涵盖它的合成 merge SHA。分别看官方校验、Ascend 配置报告、门禁与跳过的测试，按 [双层校验](validation.md#在独立环境复现两层校验) 核对实际覆盖。
- [ ] A06 标明审查范围、授权动作和证据时间；复查/批量任务保留每个 PR 的独立基线。

## B 来源、所有权和跨仓依赖

- [ ] B01 查实际 CI reusable workflow 和 renderer 版本；@main 不是固定版本，从 run checkout 日志核实历史执行版本。
- [ ] B02 查 sources.yaml、sources.lock.json、manifest 与 assembly provenance；manifest 不授予 source role/scope。
- [ ] B03 模型 ID 大小写、org/repo、任务类型与真正 owner 一致；不修改被 source precedence 遮蔽的 renderer 本地副本。
- [ ] B04 已有共享 base 时最小改 overlay；已有 overlay 时编辑它，不创建重复副本。
- [ ] B05 完整 Ascend-only models 仅在无竞争 owner、当前 renderer 支持、所有硬件及 variant 范围满足 source 合同时成立。
- [ ] B06 区分 base 真缺失、锁内缺失、source 未注册、版本不兼容；不建议复制 base 或放宽校验掩盖原因。
- [ ] B07 逐项列 base/schema/taxonomy/renderer/Ascend runtime/镜像依赖；merged 不等于已被 CI 锁或生产锁消费。
- [ ] B08 迁移 PR 对比原始 base→head 增量和现有 owner/overlay；重复贡献逐 variant/preset/硬件核对，保留来源和作者证据。

## C Overlay 与 schema

- [ ] C01 YAML 解析及重复键检查通过；JSON 字符串本身也须可解析，不能被合法 YAML 掩盖。
- [ ] C02 逐修改路径对照实际 OVERLAY_RULES、resolveScope、applyOverlay；完整 schema 支持的字段不自动允许 overlay 写入。
- [ ] C03 Huawei scope 来自注册配置；brand、npu、arch 和 profile selector 都能在当次 taxonomy 中正确展开。
- [ ] C04 不修改 NVIDIA/AMD 或共享默认；不把已有无限制 variant 收窄到 Huawei；新增 variant 白名单非空且范围正确。
- [ ] C05 区分覆盖 core 的冲突与修改 overlay 自己拥有的值；相同值 no-op 按实际实现判断，不能把 add-only 理解为所有配置永不可改。
- [ ] C06 variant/default_variant/feature/mode/preset 引用都可解析；不存在默认选中缺失、unsupported 或不兼容的模式。
- [ ] C07 新 mode 的 label/default/args 与 mode 内硬件 override 权限分开检查；共享内容缺口与 schema 权限缺口分开归属。
- [ ] C08 支持/不支持矩阵覆盖硬件、策略、精度及继承 variant；新增硬件声明不能无意开放未配置的 BF16/FP8/default 等组合。验证默认和手动入口，修默认 preset 不等于完整禁止不支持组合。
- [ ] C09 依赖顺序与 position 语义正确；插件、核心包、额外依赖、模型准备不会被后续步骤覆盖。
- [ ] C10 Guide marker 的 source/name 匹配，合并后位置与章节不重复；无 marker 时先检查实际追加效果，不机械要求改 base。
- [ ] C11 schema/manifest 版本和文件命名符合当前仓库；不提交生成的 .content/.sources/public 或本地验证记录。
- [ ] C12 逐项区分 overlay 路径许可、合并后 schema 枚举、UI 选项和命令消费。例 `kv_cache_strategy_hardware` 的键由 `kv_store_lb` 策略生成时，不能直接填 KV Offload 选项名。前一层失败时隔离修正后再查下一层。

## D 模型、硬件和验证声明

- [ ] D01 模型 ID、revision、tokenizer、量化 checkpoint 与宣称的架构/精度一致；区分 checkpoint/variant 精度与计算、KV dtype。省略 dtype 时查模型配置及目标版本默认解析，不能直接推断退回 FP16。
- [ ] D02 硬件 ID 对应实际代际、单卡容量、卡数和节点数；区分单卡/整机/总集群容量，不混用 950PR/DT、910B/C、310P 系列。
- [ ] D03 TP/DP/PP/EP、模型维度/专家约束、KV dtype、并行后端对应目标版本；不能只凭总卡数能整除判断可运行。
- [ ] D04 显存需求区分权重、KV cache、激活/临时空间及开销；容量估算不是测量，未经证明不硬改 memory/IPC 参数。
- [ ] D05 镜像内 vLLM、Ascend、CANN/torch_npu 及 connector 兼容；最低版本声明覆盖该硬件配方必需 CLI、adapter、模板与任务接口，不仅是模型首次被收录。main 支持不等于旧镜像支持，推荐升级版本也需证据。
- [ ] D06 supported/verified 与实际执行的 checkpoint、量化、硬件、版本、拓扑、frontend、默认 feature 和 workload 绑定；检查日志是否真的执行目标场景。继承证据与本次实测、兼容性 smoke 与官方支持状态分别陈述。
- [ ] D07 HTTP 200/启动 smoke、准确率、性能各有对应证据；benchmark 的百分数/小数、数据集、baseline、采样与并发条件不混淆。
- [ ] D08 旧教程证据可复用的前提是关键启动合同和版本仍等价；配置变更、硬件替换或新增 PD 不能类推通过。
- [ ] D09 权重未预装或作业跳过应记 skipped/未验证；只要范围如实，不能仅因 reviewer 没有 NPU 就认定为代码缺陷。
- [ ] D10 镜像版本和链接优先采用官方最新稳定 release；核实明确 tag、镜像仓库路径、目标架构及对应 release/镜像链接，检查 Guide、YAML 和最终生成命令一致。使用其他版本须有具体兼容或功能原因；离线无法核实时注明，不把浮动 latest 标签等同于最新 release。

## E 最终命令、配置选择和部署指南

- [ ] E01 从真实 assembled recipe 执行 [入口矩阵](deployment-contract.md#1-先查用户会走到哪些配置)：仅指定 hardware、明确新 variant/preset、继承 default/其他仍可选变体、baseline/显式关闭及改变的策略。核实实际 resolver 的选择，不只测原始 YAML 或指定完整理想参数。
- [ ] E02 核对 PR 实际镜像 tag/digest 的可获取性及目标 platform Entrypoint/Cmd，与镜像后 argv 合成真实执行程序；同时检查 Docker 字符串/argv、挂载、工作目录、权限。容器内手动 serve 成功不证明直接 docker run 正确。
- [ ] E03 args/env 的优先级和重复 flag 行为正确；布尔、省略、空字符串、显式关闭等语义与 CLI 版本一致。对既有意见核实 alias、唯一前缀、类型转换和实际消费者，不凭参数名字或字符串表象判断错误。
- [ ] E04 JSON、shell quoting、续行、空格、列表和 subprocess argv 正确；不将 object/NaN/undefined/零 worker 插入命令。
- [ ] E05 复合 JSON 参数的整体替换与 dot-key 修改按实际 parser 核对；建议的命令不得悄悄丢掉另一已有字段。
- [ ] E06 逐层核对 [feature、mode 和硬件资格](deployment-contract.md#验证-feature-开关)。测默认、开、关、空选择、切模式和角色差异，查残留或被覆盖的静态 args/env。
- [ ] E07 服务端最终 served-model-name、端口/代理入口与 cURL、verify、benchmark 同步，并保留用户显式 endpoint 覆盖；按任务核对 API/request schema、benchmark backend/dataset/参数及结果含义，不沿用不适用的生成任务示例。
- [ ] E08 环境变量、可选参数和功能限制在执行位置生效；核对权重实际托管平台、下载后端或预下载/挂载步骤。缓存绝对路径的 smoke 不证明仓库 ID 在新环境可获取；401/403 不单独证明资源不存在。
- [ ] E09 所有配置文件/模板/脚本在被引用前准备；脚本引用固定到兼容来源，未填写参数有清楚占位，不内嵌凭据。
- [ ] E10 对照 Guide、notes、hardware_notes、runbook 与独立导出。核对镜像入口、frontend、IPC、权重准备、上下文长度及链接的教程版本。

## F 页面与机器可读导出

- [ ] F01 页面实际选到目标配置；硬件、variant、feature、strategy、router 与 URL 回填一致。
- [ ] F02 同时检查父模型 install/model.install、选定/per-hardware JSON、页面/Copy、Markdown 的安装、镜像、命令和准备步骤；安装与 serve 可能消费不同配置层级。多个出口一致仍须独立预期，避免共同回退 GPU 默认。
- [ ] F03 分别看父模型 JSON、独立变体、每硬件端点和 UI；同 model_id collision 或未提升某 variant 不可误报为所有配置消失。
- [ ] F04 修改共享生成逻辑时检查代表性 NVIDIA/AMD 输出、旧默认、重复构建和陈旧文件清理。
- [ ] F05 旧配置回归优先比较 command/argv/env 等稳定部署语义，新增合法 options 单独核对，不要求整个 selection 对象恒等。忽略无影响的 provenance/key order；显示顺序若影响默认选项或可发现性则核实用户影响。
- [ ] F06 按 [默认入口和旧链接](deployment-contract.md#默认入口和旧链接) 重放受影响的历史 query、checkpoint 路径和 preset/point。共用 variant 时检查同权重的其他硬件和旧端点。

## G 分布式部署专项

按 [分布式部署专项](distributed.md) 选择 PD01–PD12、拓扑切换和池化检查。单机多 rank、共卡或独立 KV Pool 也可能需要其中一部分。

## H CI、预览与发布专项

诊断部署或门禁先读 [状态核验](preview-ci.md#部署与门禁快查)。修改 workflow 时再查 CI01–CI14。普通内容 PR 仅核对相关验证与部署身份。

## I 结论、意见及交付

- [ ] I01 每个缺陷能说明触发、后果、固定版本证据和修复方向；缺证据的问题以待确认或建议表达，不编造运行结果。
- [ ] I02 用基线对照区分新引入、旧问题、集成依赖与 follow-up；先验证已有 preset/guide/入口等最小修法，再明确 Ascend、recipes、owner 的责任。区分局部默认修复和完整支持约束，同一根因合并。
- [ ] I03 行内意见定位到当前 diff 的最小有效行段；跨仓或未变更行的问题放总体说明，不伪造锚点。
- [ ] I04 既有意见与当前代码已对账；resolved 不自动等于已解决，outdated 也不自动等于仍然存在。
- [ ] I05 结论分别给出内容正确性、验证范围、依赖状态和是否具备建议合入条件；维护者批准与 GitHub ruleset 仍是独立事实。
- [ ] I06 标题格式以当前 CI 为准；Recipe 分类标签不能替代必需类型标签。DCO、PR 模板、release note 按适用仓库规则核查，纯 CI/文档不机械要求用户功能 fragment。
- [ ] I07 实时且允许联网的审查结束前核对 head 是否变化；离线固定快照注明版本边界。已执行/未执行/受阻的检查清楚，确认没有未经授权的外部写入。
