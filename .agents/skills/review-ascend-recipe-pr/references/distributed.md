# 分布式部署专项

适用于 PD、DP/EP/PP、多节点、launcher、KV connector、proxy，以及带部署脚本的配方。不要把“前端能显示两个角色”当作完整 PD，也不要因为 renderer 暂缺表示就推断 vLLM 缺少 runtime 能力。

## 拓扑与运行时 checklist

- [ ] PD01 明确 Prefill/Decode 的角色、独立 group、节点、每节点设备、TP/PP、global/local DP 和 EP。两个独立 DP2 group 不自动等于一个 global DP4 group。
- [ ] PD02 拓扑值经统一解析后为有效数值；metadata、CLI、connector peer 数和 proxy 使用同一结果。检查 hardware map 的未命中回退，不让对象或 NaN 漏进命令。
- [ ] PD03 区分 launcher 的本地进程个数与每个子进程的 runtime local-size。按所用 vLLM 版本验证 external rank 合同，不把两个不同层次的 DP 值机械互传。
- [ ] PD04 在每个独立服务内核对 global rank、start rank、rendezvous/master、RPC 与 HTTP 端口、设备切片，无重叠、越界或漏 rank。跨机通信地址可路由，端口冲突按同一主机、网络命名空间和实际监听地址判断。
- [ ] PD05 根据模型和版本检查 dense/MoE、TP/PP/EP 整除、MP/Ray、headless、internal/external/hybrid LB 的约束。不要将 MoE external-DP 配置自动推广到 dense 模型。
- [ ] PD06 connector 类名、模块注册、角色、engine ID、额外参数和软件版本匹配；core Mooncake 与 Ascend 的具体 connector 不是同一名字即可互换。
- [ ] PD07 区分 launch backend、KV connector、request router；不能仅按 Huawei brand 默认强制一种外部 launcher。内部 DP、D2RH 和多 group 需按真实 profile 处理。

## 完整执行合同 checklist

- [ ] PD08 launcher、模板及其参数位置/数量/类型有对应实现。生成可用模板，不把 rank 0 的具体命令冒充通用模板；七参数等约定按实际脚本核实，不硬编码历史合同。
- [ ] PD09 配置文件、镜像/依赖、模板和脚本均在消费者启动前准备，主机/容器执行位置、挂载路径和权限清楚；下载 launcher 不等于生成所有必要材料。
- [ ] PD10 readiness、proxy 后端列表、请求路由和停止/失败说明对应真实进程；只提供 P 或 D 一侧不能宣称完整 PD。
- [ ] PD11 UI、Copy、JSON、Markdown 与 URL round-trip 保留全部角色、artifact、env、启动次序及 connector/router 选择，不因 export parser 不认识新值而静默回退。
- [ ] PD12 按声明核对 NPU 配置证据。记录进程/rank/设备、所有后端健康、经 proxy 的请求、KV 传输与完成。没有该证据时标未验证，性能结论另需实际测量。

## 先还原进程和设备

每项只对目标版本和可达路径启用。将原教程、生成命令和作者实测并排比较。每个独立实例单独记录一组，展开全部 rank，不能用页面当前选中的节点代替所有节点。

| 角色 / 实例 | 物理主机 / 可见设备 | TP / PP / PCP / DCP | global / local DP 与 rank | 父进程 / 子进程 | 本机与组首地址 / 端口 | Router 后端 / KV peer |
| --- | --- | --- | --- | --- | --- | --- |
| 按最终 argv 与 env 填写 | 含 Docker 挂载与顺序 | 与解析结果对照 | 标出起止 | 谁提供 HTTP | 含实际监听范围 | 采用哪个实例的拓扑 |

- **设备算术**。常规单副本占用 TP × PP × PCP，独立服务总量再乘 global DP。DCP 复用已有组，EP 另查专家分组，避免重复乘卡。用每机分配的可见卡、切片顺序与实际跨机分片复核。推导式 DEP 在 PP=1 且按分配设备铺满时，可用每机设备数 ÷ (TP × PCP) 复核 local DP。显式 `dp: 1` 与省略 dp 要按版本分别解析。别从机器标称总卡数反推所有配置。
- **并行约束**。查镜像内 `ParallelConfig`、模型、connector 和 renderer 的限制，取交集。测 P/D 不对称、PCP 与 PP 组合、DCP 默认/显式/关闭、设备和节点边界。原始 flag 可能补足生成器能力，也可能与结构化值冲突。若用手写 PCP，重新算卡数并比较 CLI、页面、导出和两端 peer，检查切换节点后是否漂移。
- **internal / external**。分别核实整机多节点策略和 PD 每个角色是否支持 `data_parallel_lb`。按后端核对 head 的 API 数、worker 是否应去掉该参数并添加 `--headless`、各自 start rank。区分多机单端口、每机一个端点和 supervisor 多端口。external 父进程启动 N 个本地 rank 时，子进程 local size 可能是 1。检查对应镜像里的 `dp_supervisor`、Ascend 补丁注册及实际调用路径。相同总卡数下，只有 P0 对外与每台 P 都对外不能共用一份验证证明。
- **共享主机与多实例**。切换 shared/dedicated、非连续 devices 和 point，核对可见设备、Docker 暴露设备、两角色是否争卡。同一主机上的 HTTP 连续段、master/RPC、健康检查、Router 及 KV worker/scheduler 都要展开实际端口，`kv_port` 可能只是基址。独立实例各自重置 rank 和通信组，查 engine ID、master、peer DP 口径与 Router 后端并集。核对 `node_commands` 和存在时的 `instances[].node_commands`。
- **地址**。把节点自身的 `--host`、`HCCL_IF_IP`、`VLLM_HOST_IP`、KV 广播地址与组首地址分开。多网卡下逐个查消费者。核对 `$PREFILL_NODE_1`、`${PREFILL_NODE_1}` 等在每台机器的展开，避免误改 NODE_10。比较实际服务、Router 配置、客户端和教程端口。

## 可变拓扑与预设

1. 先检查 `strategies/pd_cluster.yaml`、preset/point、`command-synthesis.js` 和目标 connector。分别验证 Router 与 connector 的选择资格，查 P/D 两端的 `--kv-transfer-config`。解开嵌套 JSON、MultiConnector 子项和模板替换，核对角色、方向、TP/DP/PP/PCP、engine ID、端口及保留的传输选项。按版本检查 direct、hybrid、push、pull 和回调路径。
2. 对照严格构建和用户入口。分别测默认、Baseline、指定 point、切换角色模式、加减节点、手输越界值、切换 Router/connector 与 URL 回填。记录被拒、被调整或实际生成。把页面选项与 JSON 顶层 `pd_connector`、两端 argv 内部的 connector 名和 peer 参数逐一比对。若有 `allowed_nodes` 等能力，验证每个入口都执行约束。拓扑占位符能同步数值，不保证限制了哪些布局可选。
3. 若用户限定只改 Ascend，先验当前 overlay 可用的结构化字段、精确硬件策略和占位符。缺少“仅允许指定 preset”的能力时，评估保留受支持组合或撤下不可靠的交互入口，改为固定教程手动部署。联动检查策略授权、所有依赖的 preset/point、旧链接、Guide 与支持声明。禁用整条策略可能同时废掉推荐 URL，隐藏菜单也未必能阻止直接链接。
4. 涉及交互时实际测键盘、步进按钮、重复点击当前策略、切换 preset/point 和 Off 后刷新。节点档位不连续时检查双向能否到达下一合法值。切换硬件或实例后核对 rank、实例索引、策略在组件、URL、已存偏好和导出中是否同步，确认越界回退指向实际生成的节点。

## KV Pool 和多步部署

遇到 Mooncake、Memcache、Store、SSD 或自定义池化时启用。先核实该版是否已实现结构化步骤，分开评估手工教程与可直接复制的入口。

- 分清单引擎存取、跨 P/D 实时传输、额外的缓存池和 UI 的 KV Offload 选项。核对谁写谁读、每侧是否需要 Store、最终 connector 组合与开关状态。不能仅凭看到 Mooncake、layerwise 或 Off 标签断言池已启用或已关闭。
- 按各主机顺序核对容器/依赖、配置文件、池服务与就绪条件、引擎、Router 和请求。检查角色专用配置、`MOONCAKE_CONFIG_PATH`、容器内绝对挂载目标、读写权限及 worker 引用。对照 UI 分步、Copy、Markdown、JSON 和 runbook。只有 serve argv 时，确认用户仍能拿到前置步骤。
- 区分新建与复用、DRAM 与 SSD、客户端与存储提供方。按匹配 SDK 核对默认值、重复键、已有目录和可能初始化磁盘的开关。复用路径验证保留已有数据，不执行真实初始化、清理或覆盖。用临时样本和 stub 检查配置与顺序。
- 分开记录服务启动、代理请求、跨角色 KV 传输、重复请求命中、SSD 回读和性能。命中要有对应请求和池侧证据，排除本地缓存或重算。

## 离线验证如何有意义

对一组不对称角色和多节点 rank 做确定性检查。例如，用合成数据测试 P 的一台 16 设备 TP8/DP2，以及 D 的两台 16 设备 TP1/global DP32、每台 16 rank、起点 0/16。这个例子只验证算术和输出，不表示任何模型已能在该拓扑运行，也不涵盖 PP/EP 的全部约束。

- 捕获 launcher 调用 stub 的 argv、env、cwd、设备切片和模板参数，不启动模型服务。
- 校验文件引用先准备、同一文件内容与引用一致、同机监听不冲突、placeholder 明确。
- 检查不支持配置产生明确原因，而不是生成零 worker、缺角色命令或另一种部署。
- 共享逻辑修改必须加入 GPU/旧 scalar profile 对照；仅 Ascend fixture 通过不足以排除非 Ascend 回归。

## 归属与依赖判断

| 症状 | 应检查的边界 |
| --- | --- |
| YAML 已合法但 topology 未反映角色 TP/local DP | preset mounting、schema 与 resolver；raw args 不自动修改其他 metadata |
| 页面有脚本但 JSON/Markdown 没有 | shared render 的字段传递、序列化及消费者，不先改模型内容掩盖 |
| 单独读 PR 内 YAML 测试通过，预览仍旧配置 | source precedence、source lock 与 assembly provenance |
| generator 不会输出已有 runtime flag | recipes 的表示/生成能力 |
| 当前镜像没有所需 connector 或模型 runtime | Ascend 版本/镜像或模型级 runtime 前置 |
| 公共 CLI/connector 扩展确实不能表达需求 | 固定版本最小复现，判断普通修复还是另行 vLLM 架构讨论 |

vLLM 的 DP supervisor、外部模块 connector 等能力要查目标版本，不写死“存在就必须替换 Ascend launcher”或“永远没有”。提出新的 core RFC 需要已经证明的接口缺口，而不是 renderer 字段缺失。
