# Maintaining released recipes

The fork keeps a separate **runtime version** and **recipe revision**. A user on
v0.34.0 can receive a new preset through `/v/v0.34.0/` after v0.35.0 ships.
A benchmark can keep using `/v/v0.34.0-r1/`. Opening a new line never retires
an older one. The default site and the root `sources.lock.json` stay on `latest`.

## Run the pilot

Use a full clone of `SOMEONEUNSEEN/recipes` on `codex/recipe-versions` with
Node 22 or 24, pnpm, Git, tar and network access to the public source repos.

```bash
pnpm install --frozen-lockfile
pnpm run test:versions
node scripts/recipe-versions.mjs check
pnpm run demo:versions --include-r2
```

The first run builds the JSON APIs, validates the locked sources and starts
four Next.js servers bound to loopback. Wait for `Ready`. Use Ctrl-C to stop
and `pnpm run demo:versions --resume` to restart with the same local pointers.
The generated builds and local directory are under `.releases/`. Start without
`--include-r2` in a fresh checkout to see the two original baselines.

| Local URL | Expected result with `--include-r2` |
| --- | --- |
| [0.34 maintained](http://127.0.0.1:4300/v/v0.34.0/deepseek-ai/DeepSeek-V4.1-Flash?hardware=ascend_910c&strategy=pd_cluster&preset=ascend_a3_w4a8_pd) | r2 on port 4336 with the A3 preset |
| [0.34 original](http://127.0.0.1:4300/v/v0.34.0-r1/deepseek-ai/DeepSeek-V4.1-Flash?hardware=ascend_910c&strategy=pd_cluster&preset=ascend_a3_w4a8_pd) | r1 on 4334 explains why the same selection is unavailable |
| [0.35](http://127.0.0.1:4300/v/v0.35.0/deepseek-ai/DeepSeek-V4.1-Flash) | Independent r1 on 4335 |
| [Version directory](http://127.0.0.1:4300/versions.json) | Current revision, generation, history, scope and manifest links |

Open the version menu to switch versions, view history or copy either link.
The gateway redirects once to a fixed origin for each revision. This keeps
root-relative navigation, caches, Markdown, static JSON and dynamic selections
together. A missing model returns 404. An unsupported explicit selection returns
422 from the versioned JSON and Markdown APIs. The page asks for a new choice.
Unversioned selections keep the existing adjustment behavior.

## How to change one release

1. Base the change on the approved maintenance branch in
   [vLLM](https://github.com/SOMEONEUNSEEN/vllm/tree/codex/recipes/v0.34.0/recipes)
   or [Ascend](https://github.com/SOMEONEUNSEEN/vllm-ascend/tree/codex/recipes/v0.34.0/recipes).
   Edit base recipes in vLLM and Huawei overlays or standalone NPU recipes in
   Ascend. The two branches start from the runtime tag and the Ascend RC,
   respectively. Review backports independently. Keep changes to engine code
   on the normal engine release path.
2. The read-only check matches the repository and PR base against
   [maintenance.yaml](v0.34.0/maintenance.yaml). It substitutes the proposed
   tree and keeps the approved renderer and other pins. An ambiguous or
   missing mapping stops validation. The reusable workflow is pinned to a
   commit. Its controller follows the reviewed Recipes branch. A release's
   renderer comes from its manifest. See the source repos for local checks.
3. After the source change lands, choose an unused revision ID. The following
   example assumes r2 is already the current revision and another Ascend
   change is ready. A second `--source vllm` can include a coordinated update.

```bash
node scripts/recipe-versions.mjs create --id v0.34.0-r3 --source vllm-ascend
node scripts/recipe-versions.mjs check
node scripts/recipe-versions.mjs build --id v0.34.0-r3 \
  --origin http://127.0.0.1:4337 --catalog http://127.0.0.1:4300
```

`create` inherits the renderer, runtime SHA and untouched source pins. It
compares recipe tree hashes, preserves scope and writes a new directory only
when needed. For all active tracking refs use `--poll` instead of `--source`.
Polling is on demand in this fork. No credentials are required beyond optional
GitHub API authentication for rate limits. To change the renderer, supply a
reviewed full `--renderer` commit. Never run a renderer from a source PR.

`build` exports that Git commit, verifies freshly fetched trees and runs strict
assembly, schema validation, API generation, invariants, render parity and
preset link tests. It writes `artifacts.json` and `public/release.json` under
the printed build directory. Compare two builds with
`node scripts/recipe-versions.mjs diff --from <older-dir> --to <newer-dir>`.
The output uses `+`, `-`, `M` and `source`. The latter means only the top-level
provenance changed. Review actual commands, image tags and hardware evidence
before approving an update. A successful build cannot certify runtime support.

## Promote, roll back or archive

The tracked catalog has **no public deployments**. An approved input baseline
can have `origin: null`. It is usable by CI and hidden from the public picker.
The example r2 is a candidate. The demo changes only `.releases/catalog.json`.
Use the generation from the target catalog, never the revision suffix.

```bash
# Local exercise after a fresh --include-r2 run
node scripts/recipe-versions.mjs rollback --local --id v0.34.0-r1 \
  --generation 2 --catalog http://127.0.0.1:4300
```

This moves only the 0.34 alias, increments its generation and holds the
withdrawn build identity. Both permanent links survive. A stale job must
rebuild against the current pins. Use `--local` consistently for local
operations, including candidate creation after a local promotion.

For an actual deployment, use distinct HTTPS origins and add `--web` to the
build command. Serve the resulting directory with `next start`, retaining
its dependencies, assembled content, static files and source configuration.
Keep every previously published origin available. Bind the initial revision
before advancing its line. For example, with an already deployed r1 and r2
and the corresponding URLs in shell variables, run the following commands.

```bash
node scripts/recipe-versions.mjs promote --id v0.34.0-r1 \
  --generation 1 --catalog "$GATEWAY" --origin "$R1"
node scripts/recipe-versions.mjs promote --id v0.34.0-r2 \
  --generation 1 --catalog "$GATEWAY" --origin "$R2"
```

Binding an approved seed preserves its generation. A new approved revision
advances it. The command checks the remote manifest, response headers, index
digest, HTML, static JSON, Markdown and an invalid dynamic selection before
changing the local file. A concurrent edit aborts the write. Review and merge
the catalog through a normal fast-forward and redeploy the gateway. No CLI
command publishes Git branches or manages a hosting provider. Use `stable`
with `--id`, `--catalog` and `--generation` only for a fully covered current
revision. It is never advanced automatically.

To open a new line, add `versions/<version>/maintenance.yaml`, declare each
source as `pinned` or `track`, and create r1 with an explicit renderer SHA.
Grant roles and paths in the root `sources.yaml`. Use a writable branch based
on the approved source before switching a pinned ref to tracking. When
changing lifecycle, update both the policy and catalog state and increment
the generation together. `fixes-only` requires explicit `--fixes` on creation.
`archived` retains links and prevents new revisions.

## Pilot scope

Both lines reconstruct only vLLM and Ascend. Omni, Metal and the local
migration copies are omitted. The 0.34 baseline pairs vLLM v0.34.0 and
Ascend v0.34.0rc1. The 0.35 baseline uses vLLM v0.35.0 and a specific
[Ascend source commit](https://github.com/vllm-project/vllm-ascend/commit/02118825a1d4f7a1f3f31fdedd03d899f419ec3c).
The [0.34 backport](https://github.com/SOMEONEUNSEEN/vllm-ascend/commit/020c8db6f3c2943ae7e0e9dbc8d26e354b9a1f32)
takes only the DeepSeek-V4.1-Flash overlay from that source. These are
reconstructions. Individual images can still point to an older version or
`latest`. Neither line is eligible for `stable`. Branch previews with nonempty
model exclusions are currently refused.

## 中文速查

初次运行 `pnpm run demo:versions --include-r2`，等到终端输出 `Ready` 后打开
[本地版本目录](http://127.0.0.1:4300/versions.json)。再次启动用
`pnpm run demo:versions --resume`。演示目录保存在 `.releases/`，不会发布到线上。

- 维护旧版时，在对应来源仓的 `codex/recipes/v0.34.0` 分支上补充模型或微调预设。
  0.35 使用独立的固定来源，后续也可按同样方式登记维护分支。
- `v0.34.0` 跟随审核通过的修订，`v0.34.0-r1` 保留原始结果。示例 r2 增加了
  DeepSeek-V4.1-Flash 的 A3 预设。切回 r1 时，页面会提示该选择不可用。
- 来源变更合入后，由 Recipes 生成新的锁文件，严格构建并比较差异。
  先验证独立部署，再移动对应版本的入口。回滚只修改入口，保留历史修订。
- 当前仅覆盖 vLLM 和 Ascend 两个来源。版本号表示配方的目标运行时，
  每个预设的实际镜像和设备验证情况仍需单独核对。
