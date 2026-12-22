# Ascend recipe versions

The picker shows one entry for each source in
[`channels.latest.vllm-ascend.versions`](../sources.yaml), plus `latest`.
Each version combines one Ascend tree with the same `vllm-project/vllm@main`
commit from [`latest.vllm`](../sources.lock.json). Versions do not share
Ascend overlays, presets or standalone models. The version identifies an
Ascend recipe source. Check the actual image, model and hardware before use.

| Version | Ascend source | Behavior at sync |
| --- | --- | --- |
| `latest` | `vllm-project/vllm-ascend@main` | Uses the normal root lock and all default sources |
| `v0.35.0` | `vllm-project/vllm-ascend@main` at `02118825` | Pinned pilot data for comparison |
| `v0.34.0` | `SOMEONEUNSEEN/vllm-ascend@codex/recipes/v0.34.0` | Follows recipe changes on that branch |
| `v0.34.0rc1` | Same branch at `f76408ca` | Retains the state before the DeepSeek A3 backport |

The three versioned builds include vLLM and Ascend. Their manifests list
the omitted Omni, Metal and local migration sources. The default channel
retains its existing source set.

## Add or update a version

1. Edit only the `versions` mapping inside the `vllm-ascend` source in
   `sources.yaml`. Use a version key such as `v0.34.0` or `v0.34.0rc1`.
   The repository defaults to the overlay's repository. Omit `commit` to
   follow the branch. Add a full 40-character commit to pin a point on it.
   A branch may have one tracking version and any number of pinned versions.
   A pinned entry must be reachable from the declared ref at resolution time.
   Scope and paths always come from the parent sources.
2. For a new Ascend recipe on the 0.34 maintenance line, target
   [the Ascend maintenance branch](https://github.com/SOMEONEUNSEEN/vllm-ascend/tree/codex/recipes/v0.34.0/recipes).
   The PR base selects the tracking version. Pinned versions never intercept
   that PR. New shared model definitions go to vLLM `main`.
3. From the Recipes repository root, use Node 22 or 24, pnpm and a full Git
   clone. Run the following commands after a tracking PR merges or the mapping changes.

```bash
pnpm install --frozen-lockfile
node scripts/recipe-versions.mjs sync
node scripts/recipe-versions.mjs check
pnpm run test:versions
```

`sync` reads the already reviewed core commit once. To refresh the default
sources first, run `pnpm content:update` and review the root lock changes.
A change to the shared core produces a new revision for each active version,
including versions whose Ascend commit is fixed. A change confined to an
Ascend branch only advances its own tracking version. No change creates no
revision. Builds use the saved locks without re-resolving remote refs.

Review and commit the mapping, any root lock changes, `versions/catalog.json`
and new revision directories together. The command updates an unbound preview
catalog locally. It cannot push commits, publish a site or advance a live
origin. The Pages workflow in `SOMEONEUNSEEN/recipes-preview` rebuilds when
the changes reach `codex/recipe-versions-pages`. An Ascend merge alone does
not trigger that workflow.

## Links and validation

`/v/v0.34.0/` opens the current source version. `/v/v0.34.0-r3/` keeps its
exact source locks. The history menu also preserves the original r1 and r2
builds with their original vLLM tags. Switch between `v0.34.0rc1` and
`v0.34.0` for the same [DeepSeek A3 request](https://someoneunseen.github.io/recipes-preview/v/v0.34.0/deepseek-ai/DeepSeek-V4.1-Flash/?hardware=ascend_910c&strategy=pd_cluster&preset=ascend_a3_w4a8_pd).
The earlier source explains that the preset is unavailable. The maintenance
source includes the backport.

`pnpm run demo:versions` starts the current revisions at
[the local gateway](http://127.0.0.1:4300/versions.json). Add `--history` on
the first run for all saved revisions. `--resume` reopens the previously
bound local catalog without changing its inputs. The standalone Next.js
servers support dynamic Markdown/JSON responses and report unsupported
selections with HTTP 422. Pages shows the error in the browser and offers
downloads.

Use the following commands to verify a revision independently.

```bash
node scripts/recipe-versions.mjs build --id v0.34.0-r3 \
  --origin http://127.0.0.1:4337 --catalog http://127.0.0.1:4300
node scripts/recipe-versions.mjs diff --from <older-build-dir> --to <newer-build-dir>
```

The renderer is exported from the reviewed commit in the manifest.
The build verifies source trees, strictly assembles content and checks the
schema, API invariants, rendering and preset links. `diff` labels new,
removed, changed and provenance-only records as `+`, `-`, `M` and `source`.

## Separate hosted deployments

For versions with live origins, use `create --id <new-id> --source vllm-ascend`,
then `build --web`. Deploy each revision to a distinct HTTPS origin and retain
prior origins. `promote` verifies the deployed manifest, headers, index digest,
HTML and APIs. Use the channel's current generation to prevent stale writes.

```bash
node scripts/recipe-versions.mjs promote --id "$REVISION" \
  --generation "$GENERATION" --catalog "$GATEWAY" --origin "$ORIGIN"
node scripts/recipe-versions.mjs rollback --id "$PREVIOUS" \
  --generation "$NEXT_GENERATION" --catalog "$GATEWAY"
```

Apply `--local` throughout for loopback origins. Rollback holds the withdrawn
identity. Held or fixes-only versions retain their last approved inputs during
sync. `stable` requires full coverage. `fixes-only` requires explicit
`--fixes` on creation. `archived` retains history and blocks new revisions.
When changing lifecycle, keep catalog state and source state consistent.
Older independently managed releases can still use their maintenance files.

## 中文速查

- 在 `sources.yaml` 的 `channels.latest.vllm-ascend.versions` 中配置版本。
  每个版本只读一个 Ascend 来源，所有当前版本共用根锁文件里的 vLLM `main` 提交。
- `ref` 指定分支，`commit` 可选。同一分支可有多个固定提交和一个跟踪入口。
  例如 `v0.34.0rc1` 固定在补充 A3 前，`v0.34.0` 跟踪同一维护分支。
- 合入 Ascend 后，运行 `node scripts/recipe-versions.mjs sync`、`check` 和
  `pnpm run test:versions`。审核并提交新增修订和目录变更，再同步到 Pages 发布分支。
- 主菜单显示版本。历史菜单保留旧修订，每个永久链接继续使用当时的两份源数据。
  版本名称表示配方来源，运行时支持范围应以具体镜像和设备验证为准。
