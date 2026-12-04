# Kubernetes Ops Manual — data pipeline

Everything under `../data` is generated. Nothing in `app.js` is hard-coded.

| Step | Script | What it does |
|---|---|---|
| 1 | `fetch_docs.py` | Downloads the pinned sources (see `versions.py`) into `~/.cache/k8s-ops-manual` (`KOM_CACHE`). Needs `gh` and `curl`. |
| 1b | `fetch.py`, `help_dump.py` | Downloads and verifies the client binaries, saves their `--help` text. |
| 2 | `build_cli.py` | CLI reference → `data/cli/<tool>.json`, `data/cli-index.json` |
| 3 | `build_api.py` | OpenAPI v3 + CRD manifests → `data/res/**`, `data/res-index.json`, `data/fields.json`. Needs PyYAML. |
| 4 | `ko_usage.py` | `content/ko/usage.src.txt` → `content/ko/usage.json`, keyed by the exact official text. Fails on a line that matches nothing. |
| 5 | `build_site.py` | Validates `content/` (cards, Korean notes) against the reference → `data/site.json`. |
| 6 | `browser_check.cjs` | 49 browser checks (playwright-core + Chrome, local server on :4319). Exits non-zero on failure. |

Run: `python3 fetch_docs.py && python3 fetch.py && python3 help_dump.py && python3 build_cli.py && python3 build_api.py && python3 ko_usage.py && python3 build_site.py`

## Sources

- **kubectl, kubeadm, kubelet, kube-apiserver, kube-controller-manager, kube-scheduler, kube-proxy** — the auto-generated
  reference pages in `kubernetes/website` (generated upstream from each binary's flag definitions), pinned by commit.
- **helm** — the generated command reference in `helm/helm-www`, pinned by commit.
- **API resources** — `api/openapi-spec/v3` in `kubernetes/kubernetes` at the release tag.
- **Configuration files** (KubeletConfiguration, kubeadm, kubeconfig, ...) — the generated config API reference in
  `kubernetes/website` (`build_config.py`, called from `build_api.py`).
- **CRDs** — CRD manifests of each project at its release tag (list in `versions.py`).
- **etcdctl, etcdutl, crictl, kustomize** — these projects do not publish a generated flag reference, so
  `fetch.py` downloads the official client binaries (SHA-256 checked against the publisher's checksum file) and
  `help_dump.py` runs `--help` on every subcommand and stores the raw text in the cache. `build_cli.py` parses that text.
  Only help output is requested; nothing contacts a cluster or a runtime. The binaries are the macOS arm64 builds.
- **nerdctl** — `docs/command-reference.md` at the release tag (Linux-only binary, not run). Marked `partial`.

Versions are "latest stable on `AS_OF`" (`versions.py`). To move to a newer release, change the pins and rerun.

## Korean layer (`../content`)

- `cards.json` — operations cards. Every flag in a card's command, examples and options is checked against the reference.
- `ko/short.json` — one line per command. `ko/kinds.json` — one line per resource kind.
- `ko/usage.src.txt` — `flag|start of the official usage text|Korean`. The same official text gets the same note everywhere.
- `ko/usage.d/<tool>.json` — bulk notes keyed by the exact official text (machine-drafted, spot-checked).

Entries that do not match the reference are dropped and listed by `build_site.py` (exit code 1).

`../vendor/js-yaml.min.js` is js-yaml 4.1.0 (MIT), used only by the YAML explainer; its SHA-256 matches the npm tarball.
