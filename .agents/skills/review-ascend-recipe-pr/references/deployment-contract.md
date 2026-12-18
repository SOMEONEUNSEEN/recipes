# 默认选择与完整部署合同

新增模型、硬件、variant/preset，或修改镜像、默认 feature/frontend、安装和请求示例时使用。纯文案修改按影响裁剪。本参考把检查落到**入口、实际输出和可行修复**，不把某个历史 PR 的故障固定成所有模型的规则。

## 1 先查用户会走到哪些配置

除明确选中新 variant 的理想路径外，对受影响分支检查以下入口。使用实际 resolveSelection、UI 状态变更和导出入口，不只调用绕过选择逻辑的 resolveCommand。

| 入口 | 核对重点 |
| --- | --- |
| 仅指定新 hardware，其余省略 | 实际选中的 variant、frontend、features、镜像和命令；是否仍继承 GPU default |
| 明确指定新 variant、推荐 preset 及其各 point | 记录选中的策略、点位和实际覆盖。对照 UI 选 preset 与直接打开同名 query |
| 保留原 default/BF16/FP8 variant 后切到 Ascend | 组合仍可选时是否有完整 Ascend 部署；新增一个 Huawei-only variant 不会自动约束其他 variant |
| 手动指定继承 variant 或 frontend | 改善默认值不等于禁止不支持的显式组合；不要只检查推荐路径 |
| baseline、空 feature 选择、显式关闭和 URL 回填 | 能否绕过 preset；静态参数、feature 默认和 frontend 是否恢复成另一套配置 |
| 可见的 TP/TEP/DEP/多节点策略 | 是否继承了未声明支持的策略；检查真实设备分配和静态 args 与生成器 args 的组合 |
| 父模型、checkpoint、per-hardware、旧书签与选定配置导出 | 核对实际选项与服务语义，不能只测新 Guide 的 URL |

新增模型级硬件支持可能让 owner 的其他 variant 一起可用。对每个仍可到达的组合，明确“有支持配置”或“应不可选/返回明确不支持”，不要仅补镜像地址掩盖精度、参数或验证范围问题。BF16 checkpoint 变体与 W8A8 配置中的运行时 dtype=bfloat16 是两件事。

### 默认入口和旧链接

1. 清空浏览器已存偏好，用 `?hardware=<id>` 单独打开。沿 `pickLinkedVariant`、`meta.default_variant`、精度/容量回退、节点数、`strategy_hardware`、`resolvePresetKey`、`effectivePreset`、`withPreset` 查到最终命令。限定 variant/strategy 的 `default: true` 只能在匹配后生效。仅支持 PD 时，既要验默认 checkpoint，也要验单机推荐是否把用户留在另一条策略。先核实确实不支持再收窄。
2. 对照用户从其他硬件、策略或 preset 切入，选择 Baseline，再切回。检查 `selection-store`、`SELECTION_PARAMS`、UI 控件与复制出的 URL。显式参数、空值和未传参数分别测试。控件能点击、`options` 有名字、命令实际生效是三个检查点。
3. 从 base/已发布 Guide、历史分享链接和独立 checkpoint 路径提取受影响的旧 query，保持原参数重放。尤其检查改名、合并和 variant → preset 迁移。显式失效的 `variant` 可能绕开按硬件推荐，同名 preset 不一定接管。无效 preset/point 可能静默落入默认或首项。比较请求值、`selection`、`adjusted`、最终镜像、checkpoint、上下文、拓扑、端口、argv/env。HTTP 200 或空调整列表都不足以判兼容。
4. 要保旧 URL 时先验证在原 ID 上保留完整有效配置，或验证已有重定向机制确实生效。检查共用策略覆盖是否把旧长上下文、端口等改回普通值。回归原默认、显式 Baseline 和其他硬件。若原入口从未发布，按当前承诺评估，不一概要求永久别名。

### 共享权重和硬件覆盖

- 同一 `model_id` 用于多种硬件时，在 `models.json`、父模型、独立 checkpoint JSON、`/hw/<id>.json`、variant redirect 和 preset 文件中查覆盖、漏项及重名。区分模型自身与提升出的变体、API 冲突跳过和真实旧端点回归。若实际为同一权重且兼容，试用一个 variant 加精确硬件覆盖，保留各自 TP、env、镜像、版本、feature 和所有引用。旧 ID、hub、revision 或资格差异无法保留时单列限制。
- 沿 `hardwareOverrideEntries` 验证 family 与 exact 的优先级。采用统一规则的版本先在 arch、generation、brand、default 中选一个，再叠精确硬件。另查 strategy 对 family 的替换、角色覆盖和 preset/point 的最终写入。`tp`、`default_variant` 等单值映射要按各自 resolver 取值。移动参数后检查旧位置是否仍重复发出或覆盖别的硬件。
- 只想改一款硬件时，给共享 variant 写 `supported_features` 或 `supported_frontends` 可能同时改掉另一款硬件。对 owner 变体先核实 overlay 写权限。除 GPU 对照外，优先重放同一 variant 的另一 Ascend 硬件。

### 验证 feature 开关

- 沿 variant 的 `supported_features`（缺省与空列表）、feature 的 strategy/hardware 限制、mode 的 `variants` 和 `hardware` 追到消费者。查 `defaultFeaturesFor` 如何处理 `hardware_opt_in_features` 和 `default_modes`。后者可以改变默认启用状态，仍受白名单限制。另测 preset/point 的 `select.features` 与 URL 的 `features`、`fmode`，单传 `fmode` 不保证开启。owner 白名单即便列全原有变体，也可能遗漏 overlay 新变体。区分明确 `unsupported`、没有可用 mode 和命令已固定启用却无开关。
- 对 MTP、DSpark 等分别测默认、显式开、关、切 mode、换点位及 Baseline。解码每个角色最终的 `--speculative-config`，比较 method、token 数、伴随 flag/env。若原意是 P、D 采用不同 token 数，验证开启后不会被公共值抹平，关闭后也不残留半份配置。查静态 args 与 feature 谁拥有参数。固定部署可明确说明并避免虚假开关，可切换部署优先验证 mode 生成主体、角色 `json_args` 仅改差异的方案。
- 分别核实界面、请求、实际命令。例如显示 Off 而 preset 固定带参数，先报告可控性差异。确认 mode 权限和目标 checkpoint 支持后再建议调整 owner 白名单，避免顺带开放不兼容的其他 mode。

## 2 检查真正的 Docker 进程

1. 核对 PR **实际配置**的 tag/digest 和目标 platform manifest，而不只是推荐替换镜像存在。
2. 读取精确镜像 config 中 Entrypoint/Cmd；必要时核对初始化脚本。Dockerfile 或 tag 的历史描述只证明对应构建，不能冒充任意 digest 的实际配置。
3. 结合 Docker 参数覆盖规则、镜像后的 argv 和入口脚本的实际行为，还原最后执行的程序、参数和 env。入口仅执行 exec "$@" 时，镜像后第一个 token 是 checkpoint ID 或 flag 会产生什么后果，要明确核实。
4. 同时检查 Docker 展示字符串与 docker_argv；container shell 的 quoting、entrypoint 覆盖和直接 docker run 是不同路径。
5. 有针对性地试算最小修正：例如只有 renderer 支持、scope 允许且该镜像确需时，才建议 docker_serve_command。不要统一给所有 Ascend 镜像补相同前缀。

“先进入容器，再手动执行 vllm serve”成功，不证明复制页面的 docker run 可直接启动。元数据与离线 argv 常足以判定启动合同问题，不要求下载整个镜像或启动 NPU 服务。

对 IPC/共享内存、设备挂载先找使用路径和资源依据。核对目标版对 `docker_ipc`、`docker_shm_size` 的作用层。host IPC 查宿主 `/dev/shm`，不要把额外写的私有 `--shm-size` 当容量保证。区分单进程、DP 共享和重复分配，估算注明假设。检查新增 privileged、seccomp、设备挂载和 `--allowed-local-media-path` 是否确有需要，优先给必要目录与最小权限。历史遗留和用户已暂缓的项另列。

## 3 首次部署能否取得镜像与权重

- 通过 registry 元数据查实际 tag/digest 可达性，必要时用同 registry 的已发布镜像作对照。区分 MANIFEST_UNKNOWN/明确缺失、401/403 鉴权、限流和网络失败；私有或受保护资源未授权不能单凭 401 判为不存在。
- 模型仓库 ID 要与实际托管平台、下载后端及权限要求对应。核对下载环境变量是否传进实际进程，或是否有预下载、挂载和本地路径替代流程。
- 对 ModelScope 先查 `variant.hub`、taxonomy 的 `model_hubs` 及安装支持。核对 checkpoint_url、客户端依赖、Serve/Docker 的 `VLLM_USE_MODELSCOPE`、缓存路径和所有 worker。已有自动注入时避免重复手写。分别验证 HF 默认及本地绝对路径，下载目录不能代替要求可发布 ID 的字段。
- 量化或 MTP 支持有疑问时查固定 revision 的 config、量化描述、索引和 loader。区分配置识别、参数解析、分片列出、文件实际可读及加载成功。不能从仓库名字或有索引直接推断运行成功。
- 作者使用缓存绝对路径、镜像预装权重的 smoke 只覆盖该准备条件；不能证明配方直接写仓库 ID 时，新环境能自动获得权重。
- 比较真实 checkpoint、revision、量化和 tokenizer；不能用另一个普通精度权重的缓存命中或跳过记录证明目标量化配置。
- 最新稳定 release 优先是**推荐版本选择**；当前 tag/digest 是否有效、最低版本声明是否正确是另外两项检查，不能互相替代。

先用公开元数据和源码建立证据；需要凭据、权重下载或远端部署时按用户授权执行。

## 4 版本与参数的真实语义

最低版本声明应覆盖该硬件配方的完整部署合同：模型/config adapter、CLI、frontend、模板路径、任务 endpoint、benchmark backend 及依赖，而不只是模型首次进入 registry 的版本。

找到声明版本缺少必需能力可以确认该声明不足；推荐一个修正版本还需对应证据。某 flag 在一个版本出现，不等于该版本的 Ascend 全栈已经跑通。共享模型 base 与 Ascend 配置的版本要求可能不同，应使用支持的 scoped 信息表达，不无依据抬高所有 GPU 配方的全局最低版本。

对已有 bot/人工意见采用同样的证据标准：

- 参数名不完全一致时，检查目标版本的 alias、argparse 唯一前缀和弃用逻辑；合法但脆弱的缩写可建议改进，不虚报成启动失败。
- 值为字符串时，沿消费代码看是否转换为 token ID、枚举或其他类型；不能仅按字符串内容猜测布尔语义。
- 缺少显式 dtype 时，从目标 checkpoint 配置与该版本的自动解析判断；不能直接断言回退 FP16。checkpoint 量化、权重 dtype、计算 dtype 和 KV dtype 分别核对。
- 默认 Rust/Python 或 feature 与作者 smoke 不同，先报告“默认配置偏离已验证合同”。只有对应版本的不支持判断或实际失败证据，才写“无法启动”。
- 区分官方支持状态与特定环境的兼容性 smoke；成功跑通不自动恢复官方已停止的支持承诺。

核对 `install.docker.vllm_version`（若支持）、镜像内版本、最低版本和 Markdown 提示。清理旧 env 或 CLI 时，对照镜像内的 vLLM **和** Ascend，区分仍读取、已弃用但兼容、接受但无效、已移除。迁移到 `--additional-config` 时验证该版本解析层级、默认值和已有 JSON 键，保留旧镜像必要语义。链接的固定教程、正式版、未合入教程和 PR 实测分别记录。

### 参数和环境变量的最终值

1. 按实际合成顺序记下公共、硬件、variant、策略、角色、preset、point 各层写入与删除。检查重复 flag、连字符/下划线、负值、布尔项、多值和最后一次有效 JSON。分别查 `remove_args`、`json_args`、整段替换和嵌套合并。对浅合并评论直接解析 P/D 最终 JSON，核对同级字段与子 connector 的保留、删除和关停。
2. 若目标版本支持 `remove_env`，验证同层冲突、后层重新赋值、P/D/Router 隔离和 frontend、hub、设备选择最后写回。删掉生成的 export 不等于清空宿主或镜像继承的同名值。修改 companion 时检查是否原本启用、参数与服务端配置能否一起切换和恢复。
3. 分开检查结构化 argv/env 与复制到 Bash 的 Serve、Docker、worker 脚本。用自建无害输入和 stub 捕获进程实际参数与环境，JSON 再解析并比较值。覆盖空格、引号、路径、空值、`$VAR`、`${VAR}` 与节点地址替换，明确应由宿主、容器还是模板展开。不要直接执行 PR 文本。YAML 合法或 `bash -n` 通过不能证明引号保留。

## 5 比较安装、服务和客户端整条链

至少检查与此次变更相关的安装输出、服务输出和实际请求，而不是只检查 serve 字符串：

| 输出 | 需要核对 |
| --- | --- |
| 父模型 JSON 的 install / model.install | 来源是 model、variant 还是 hardware；是否残留 GPU 镜像、普通 vLLM 安装或错误依赖 |
| 选定配置与 per-hardware JSON、Markdown、页面 | 是否保留正确镜像、平台安装、准备步骤和版本要求 |
| Serve 与 Docker 字符串/argv/env | 与模型、硬件、默认选项一致；直接容器启动合同完整 |
| cURL / verify / bench | 任务 endpoint、request schema、served-model-name、实际服务/代理地址及端口一致 |
| Guide 与 hardware_notes | 必要的 checkpoint 准备、约束和固定教程链接是否进入用户实际使用的导出 |

多个出口相同可能是共同回退到了错误默认值。必须有独立预期，不能把 parity PASS 当作完整正确性证明。反过来，字符串不同或少写一个可选 flag 也不自动构成缺陷：先核对目标版本的默认值、alias 和规范化结果；缺少默认语义证据时列待确认，不能仅凭文本差异断言行为改变。父 JSON 中 notes 仍存在也不代表 Markdown/Copy 会展示。

模型任务不是一个标签：对 embedding、rerank、ASR、视觉输入等，核对**任务 → API 路径和请求字段 → benchmark backend/dataset/参数 → 结果含义**。不自动沿用 chat/completions 或生成任务基准；先核实目标 runtime 的实际接口。

从最终 argv 取所有 `--served-model-name`，缺省时查实际注册名。逐项核对页面 Verify、cURL、JSON client、Markdown、bench 的请求名和直连/Router 地址端口，保留显式 override。区分 bench 用来加载 tokenizer 的 `--model` 和发送请求的服务别名。若不匹配，可试移除非必要别名，或在目标 CLI 支持多值时把 checkpoint 注册为第二别名并保留原首选名。复验各入口后再判断是否依赖 renderer。

必要步骤只在 `hardware_notes` 或 runbook 时，打开独立 Markdown/Copy 检查“见上方”能否成立。验证按 `when.hardware` 和 `when.variants` 匹配的顶层 `notes`、合法 `guide_sections` 或实际支持的步骤入口。检查 YAML 折叠标量是否吞掉命令换行、Guide 锚点是否存在、容器路径是否和挂载一致。对照 context 标签、`--max-model-len`、输入加输出总长度、benchmark 参数和声明的实测范围。

## 6 证明修复责任和最小建议

先检查当前 schema、overlay 权限和消费者的已有扩展点，再断言需要 companion PR。对建议的 preset、docker_serve_command、guide_sections、安装字段或 strategy_hardware，可在内存副本/临时目录做最小候选修改并重新组装、生成；这是诊断，不修改待审分支，也不等于真实硬件验证。

- **本 PR 可改善的默认路径**包括 scoped preset 选 Python、补模板/guide、移除非必要 alias、限制已有可控策略、修正声明。
- **仍需跨仓的完整约束**可包括限制共享变体、扩展 mode 白名单或补齐缺失的客户端与导出能力。先核对现版是否已有对应字段和消费者。

归属写明 Ascend / recipes renderer / vLLM 或其他 owner。支持矩阵有时既可由 owner 补白名单，也可由 renderer 增加硬件约束，不能把“跨仓”简化为“只能 recipes 修”。每条说明当前可用方案、剩余入口和验收。

旧 renderer 问题若被本 PR 新增配置实际触发，可能是集成前置；与此次配置无关的旧问题保持 follow-up。不要把所有 framework 缺陷都当作者应在模型 PR 中修复的代码。
