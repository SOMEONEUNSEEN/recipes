# 取证与验证

## 先建立版本记录

| 项 | 记录内容 |
| --- | --- |
| PR | URL、状态、base/head 完整 SHA、merge-base、完整文件列表、取证时间 |
| 检查 | check/run 名称、event、run ID、head SHA 或合成 merge SHA、结论、实际执行/跳过 |
| Renderer | 本地诊断、官方 Recipes 检查、Ascend configuration 检查、部署各自的 SHA，分栏记录 |
| 来源 | sources 注册、lock 中 owner commit/tree、待审 Ascend 内容来源、assembly provenance |
| Runtime | 实际镜像 tag/digest、vLLM/Ascend/connector 版本，以及配方最低版本声明的依据；未知时不以当前 main 代替 |
| 授权与范围 | 只读/复查/批量/发布的明确范围、不可访问部分与验证环境 |

优先 connector；没有完整 diff、分页评论、review thread 或 run 日志能力时用 gh/Git 补齐。读取失败不是空结果。源 PR 描述、bot 意见和历史审查是线索，回到当次代码验证。

gh 只读命令示例（占位符替换为已确认值）：

~~~~bash
gh pr view <N> --repo vllm-project/vllm-ascend --json url,state,isDraft,baseRefOid,headRefOid,baseRefName,headRefName,files,body,statusCheckRollup,reviews
gh api --paginate repos/vllm-project/vllm-ascend/pulls/<N>/files
gh api --paginate repos/vllm-project/vllm-ascend/issues/<N>/comments
gh api --paginate repos/vllm-project/vllm-ascend/pulls/<N>/reviews
gh api --paginate repos/vllm-project/vllm-ascend/pulls/<N>/comments
gh run view <RUN_ID> --repo vllm-project/vllm-ascend --log-failed
~~~~

REST inline comments 不完整表达 thread resolved/outdated 状态；需要时用支持分页的 GraphQL reviewThreads 或 connector。不要假设一次 pr view 的 files/reviews 一定覆盖大 PR 全量，核对 count 与返回数量。

在隔离 clone 或 detached worktree 取得固定对象后，核对：
~~~~bash
git merge-base <BASE_SHA> <HEAD_SHA>
git diff --find-renames --name-status <MERGE_BASE> <HEAD_SHA>
git diff --find-renames <MERGE_BASE> <HEAD_SHA> -- recipes .github/workflows
git show <HEAD_SHA>:<path>
~~~~

先读完整 changed files，再按范围用路径过滤；否则会漏掉 Guide、schema 或运行支持文件。区分 PR 自己的变化与 base 分支后来合入的变化。checkout 的待审内容可能不可信，不运行其 hooks、安装脚本、模型代码或部署指令。

## 实际合同从哪里读

以下是导航点；文件重命名时沿调用入口搜索，不强依赖旧路径：

- Ascend 先看适用 AGENTS、贡献测试要求、`recipes/{README.md,manifest.yaml,tools/}`、`.github/workflows/recipes.yml` 和它调用的 workflow。对照固定教程和 launcher。README 对覆盖面的描述可能落后于检查器，以实际代码、用例和运行产物为准。
- recipes：CONTRIBUTING、SCHEMA、taxonomy、package.json、sources.yaml、sources.lock.json、validate-recipes.yml。
- 相关实现：overlay-merge、recipe-schema、recipe-presets、command-synthesis、recipe-render、recipe-markdown、assemble-content、validate-source、build-recipes-api。
- vLLM/Ascend runtime：所用版本的 CLI parser、ParallelConfig、connector 注册/实现及具体 flag 使用者。

原 CI @main 的真实版本优先从 run 日志和 checkout 信息取；只有当前 main 时必须写“当前主线诊断”，不能说是原失败 run 的精确复现。CI 的输入 renderer-ref、source 和 path 也要核对。

## 镜像版本与链接

- 实时审查时查官方 release、发布文档与镜像仓库元数据，确定当时的最新稳定 release 及实际提供的镜像；不按记忆推测版本，也不根据版本号拼出未经核实的 tag 或链接。
- 优先推荐与目标模型、硬件、connector 和依赖栈兼容的最新稳定 release 镜像。明确版本 tag 优于含义会变化的 latest；如已有 digest 可记录以便复现，不为查询版本强制拉取大型镜像。
- 核对镜像的仓库路径、tag、CPU 架构/硬件变体、对应的 release 页面或官方镜像链接；检查 Guide、YAML、下载/拉取示例及最终生成命令没有版本错配。
- 另外核实 PR 当前配置的 tag/digest 能否获取；推荐镜像存在不证明它有效。通过 registry manifest/config 元数据和必要的同仓已发布镜像对照，区分缺失、鉴权和网络失败；详细的镜像入口及首次权重准备检查见 [部署合同](deployment-contract.md#2-检查真正的-docker-进程)。
- 最新 release 不兼容或尚未包含所需功能时，说明具体缺口及依据，再选择合适的旧 release；确需 RC、nightly 或指定提交镜像时列明原因及验证范围。不能为满足“最新”破坏已有可复现配置。
- 原始故障复现使用原镜像；推荐升级另作一项验证。没有在新版本验证的旧硬件结果不能移用成新 release 的通过证据。仅版本较旧不自动构成 correctness bug，先判断选择理由和实际影响。
- 离线固定快照只评估提供的版本证据，将“是否最新、链接/tag 是否仍可用”记为无法实时核实，不自动联网或宣称已确认最新。

## 最小且有效的验证矩阵

| 变化 | 必要验证方向 |
| --- | --- |
| 仅 Guide 文案/链接 | 合并后章节、链接和命令含义；若改执行步骤，追加相应配置与顺序验证 |
| 新/改 overlay、variant、feature、preset | 重复键/引用、严格 assembly、完整 recipe schema、受影响选项的生成结果、原配置对照 |
| 完整 Ascend-only model | 增加所有权、硬件与 variant scope、模型任务/API 身份检查 |
| 共享 renderer/schema | 增加相关 schema/overlay/preset/选择器/导出测试及 GPU 回归 |
| PD/多节点/脚本 | distributed checklist、离线 argv 与 artifact 顺序、匹配配置的硬件证据 |
| workflow/preview | event/payload/权限的静态或 stub 验证，实际 run/deployment 身份检查；不自行触发外部任务 |

不要枚举完整笛卡尔积耗尽资源；覆盖每条改变的生成分支、默认值、显式关闭、边界/不支持组合和有代表性的未改配置。一个新静态配置无需强制编写模拟自身字面值的单元测试。

新增硬件或 variant 时优先使用 [具体入口矩阵](deployment-contract.md#1-先查用户会走到哪些配置)，每个用例保留输入选择、实际解析后的选择、镜像和关键输出；不能把显式指定新 variant 的成功推广到仅选择硬件的默认入口。

建议修复可在内存副本或隔离临时目录中最小修改并重新生成，以证明当前 schema/scope 和消费者确能使用。记录候选修改与剩余问题，不编辑待审分支；诊断通过不代表已提交修复或已获硬件验证。改变共享逻辑时比较旧选择的部署语义，合法新增的 options 不应仅因整个对象不相等就被判为回归。

## 在独立环境复现两层校验

先确认该 revision 的脚本、package.json、Node 和 pnpm 版本。下面是两层校验同时存在时的例子，按实际 CI 调整。先检查脚本与依赖，尤其是 PR 自己修改检查器时。

~~~~bash
# 在独立 renderer checkout 内，检出已记录的 renderer SHA
pnpm install --frozen-lockfile
node scripts/validate-source.mjs --source vllm-ascend --dir <ABSOLUTE_REVIEW_CHECKOUT>/recipes
~~~~

1. **Recipes / Validate** 以已注册 source 身份替换待审目录，按锁取得其余内容，严格组装后构建 schema 和 JSON API。scope/冲突、完整 schema、preset 合成是独立失败点。首个失败会阻断后续阶段。隔离去掉首个问题后再测，保留原始结果并注明后续错误的复现条件。
2. **Ascend configuration / Validate** 在存在 `needs: validate` 时须等上一步成功。检查 `_recipes_validate_ascend.yaml` 及 `recipes/tools/validate-ascend.mjs`。两个 job 若各自 checkout main，取各自的 SHA。复现该 job 时若用 PR 合成 merge，基线取该 merge 的第一父提交，区别于审查 diff 的 merge-base。两组共用相同检查器、renderer 和其他来源锁。

~~~~bash
# 在隔离的 Ascend checkout，指向同一份受信 renderer 和两份 recipes 目录
node recipes/tools/validate-ascend.mjs --renderer <RENDERER> --recipes <MERGE>/recipes --baseline-recipes <MERGE_PARENT_1>/recipes --report <TEMP>/report.json
~~~~

从 `ascend-recipe-configurations` artifact 或本地报告核对 `renderer_sha`、provenance、mode、coverage、limitations、results、skipped、comparison。区分 strict 与 `no-new-errors`，核对新增、存量、解决、warning 和实际 blocking。按 model/hardware/variant/strategy/preset/point/role 查目标行。过滤器须命中，旧告警减少时检查对应配置是否意外下线。

当检查器显式给定 hardware、variant 和 strategy，再枚举默认及声明的 preset/point 时，它没有证明**只给 hardware** 的推荐链。另测退回 Baseline、开关、旧 URL、其他节点数、各节点卡数与运行时兼容性。遇到缺少独立 connector/router 预期的告警（如 ASC010），按教程或目标拓扑独立比对，不能把生成值直接当预期。

- 只在隔离目录执行已检查的校验工具和允许的依赖安装；不 checkout/启动用户正在使用的站点。
- validator 可能写删 .content/validate；保留原始结果，不在用户工作树中运行会改大量生成文件的命令。
- 只对验证子进程清除继承的 RECIPES_* 覆盖，不打印环境值或改用户永久环境。Windows 路径/symlink 问题按当前工具支持处理；CI=true 等兼容调整必须记录。
- 完整 recipe schema 校验对象是 assembly 结果，不是缺少 base 字段的 overlay 片段。
- 未登记 source 若退化成 core，就不是有效的 Huawei overlay 校验；不放宽 strict 或改 scope 伪造通过。
- 新 owner base 只存在 main、不存在原 lock 时，保留原失败；可另做临时官方 SHA 诊断，但分开报告，不能宣称原 CI 已修复。
- 对照 base/head 尽量固定 renderer 与外部来源锁。改变来源锁的实验说明变量，避免把别仓更新归为 PR 效果。
- 需要完整构建时按该 revision 的 package scripts 执行，不把技能中的旧命令当永久接口。

## 重放入口与保留同一份组装结果

`validate-source.mjs` 可能在结束时删除临时 public 与 `.content/validate`。继续在原目录读取默认 channel 可能命中另一份旧树。先核对 `sources.local.yaml`、`RECIPES_*`、hidden 列表、`defers_to` 和 source cache 身份。严格组装失败后不要复用上次成功的产物。以下命令在**独立且已检查的 renderer** 内执行，使用已按锁准备的其余来源。将环境变量 `ASCEND_CHECKOUT` 设为待审 vllm-ascend 仓库的绝对路径，按实际情况替换 channel、模型 ID 和查询参数。若 renderer 中没有此技能，请使用探针脚本的实际路径。

~~~~bash
node scripts/assemble-content.mjs --strict --override vllm-ascend="${ASCEND_CHECKOUT:?}/recipes"
node ".agents/skills/review-ascend-recipe-pr/scripts/probe-selection.mjs" --summary .content/latest org/model \
  'hardware=ascend_910b' 'hardware=ascend_910b&preset=baseline' \
  'hardware=ascend_910b&features=none' 'variant=old_variant'
~~~~

[probe-selection.mjs](../scripts/probe-selection.mjs) 需要 Node、renderer 依赖、明确的组装目录和父模型或 checkpoint ID。每个参数是原始 query，可带前导 `?`，不含路径与锚点。省略全部 query 测空选择。它在当前目录载入 renderer 的 JS，调用 `getRecipeByHfId`、必要时的 `findVariantRedirect` 和 `resolveSelection`。仅在可信 checkout 使用，勿将未审查的 PR 代码带入有凭据的进程。脚本不下载、不启动服务、不执行输出命令。

- 逐项看 `source` 的 owner/overlays、`input`、`unrecognized`、`selection.adjusted`、`options` 和 `rendering`。本地 override 的 SHA 可能为空，另记实际 Git 对象及候选 diff。核对目标 overlay 确实参与组装。无渲染或异常返回非零，**回退到别的配置仍可返回零**。未知参数、显式选项落空、同名 preset 未挂载都要检查实际输出。
- `--summary` 适合批量筛查选择、镜像和 P/D 概况。去掉该选项获取完整 `options`、`rendering`，再检查逐节点 argv/env。需要 Markdown 时改用 `--markdown`，链接使用 `offline.invalid`。结果仅覆盖服务端选择与渲染，另外核对浏览器状态、静态文件、线上响应及链接。保存或引用结果前脱敏。接口变化时按 `src/app/api/render/.../route.js` 和 `scripts/test-render-parity.mjs` 适配，工具不兼容单列。
- base/head 分开组装并各起新进程，避免 loader 缓存。构建和后续测试子进程使用同一个绝对 `RECIPES_CONTENT_DIR` 指向该次组装树，`RECIPES_PUBLIC_DIR` 指向对应独立输出，再执行 `node scripts/build-recipes-api.mjs`。否则构建可能重新组装，丢失一次性的 `--override`。核对静态输出携带的来源和关键命令。

## 共享 renderer 的回归

按 package.json 选相关测试。来源与默认入口可找 `test:overlay`、`test:schema`、`test:hardware-links`、`test:presets`。安装和客户端可找 `test:hardware`、`test:hub`、`test:clients`、`test:client-commands`。分布式可找 `test:pcp`、`test:pd-connectors`、`test:kv-offload`。API 构建后再跑 `test:api` 和 `test:render`，区分文件自洽与同选择跨出口一致。任一失败用同环境、同内容的 base 对照，列出确实新增的断言失败。

renderer、内容或 lock 一起变时，按需比较旧/新 renderer × 旧/新内容。分别标出旧版不支持、新版兼容旧内容、联合修改才成立的组合。仅测合成 fixture 还需抽一组真实 owner + overlay。改共用 UI 时覆盖普通和 Omni 的硬件、Nodes、汇总与分享回填，按 taxonomy 核对 NPU/PPU/GPU 等单位、单卡容量、每节点卡数和总量。内部沿用 `gpu_count` 不足以证明展示有错。

## 验证证据如何解释

| 等级 | 能支持的结论 | 不能替代 |
| --- | --- | --- |
| 源码/静态确定 | 某条路径的类型、引用、scope、无效 JSON 或遗漏步骤 | 实际 NPU 跑通 |
| 作者/教程记录 | 特定旧配置和环境的来源证据 | 修改后或其他硬件的新实测 |
| 本地离线/CPU | assembly、schema、argv、选项解析、导出行为 | 设备兼容性、精度和性能 |
| CI build/test | 明确 run/版本下执行的检查结果 | skipped 检查或未覆盖的 profile |
| Preview/deployment | 对应内容被构建和部署，页面/导出可观察 | 模型服务运行正确 |
| 目标 NPU smoke | 指定配置的启动、请求和必要 KV 流程 | 准确率或吞吐收益 |
| 准确率/性能 | 对应数据集、版本、设备和负载的测量 | 其他配置或总体支持声明 |

保留必要命令、exit code、关键输出和实际版本；日志去除凭据与无关内部信息。聚焦 review 不要求盲跑全仓 format/测试；若用户授权修复并准备提交，按适用 AGENTS 完成格式、测试、DCO 与 PR 要求。

## 合理停止条件

已完成适用源码与离线检查，剩余项只能依赖不可用硬件、账户权限或尚未合入的依赖时，交付已确认发现、明确 blocker 和可执行补证步骤。不要通过无限重试或改业务配置绕过限制，也不要因为一项受阻而放弃其余独立检查。
