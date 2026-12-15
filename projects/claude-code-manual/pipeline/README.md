# Claude Code CLI Manual — data pipeline

Everything under `../data` is generated. Nothing about the CLI is hard-coded in `app.js`.

| Step | Script | What it does |
|---|---|---|
| 1 | `help_dump.py` | Runs `claude ... --help` on every subcommand of the installed CLI (help only, nothing is started) and saves the text to `~/.cache/claude-code-manual/help` (`CCM_CACHE`). |
| 2 | `fetch_docs.py` | Downloads `https://code.claude.com/docs/llms.txt` and every page it lists (markdown) into the cache. |
| 3 | `extract.py` | Help pages + docs → reference entries in `$CCM_CACHE/work/<section>.json`. Each entry keeps the official text (`en`) and its hash. |
| 4 | `ko_merge.py` | Copies drafted Korean notes from `$CCM_CACHE/ko/out` into `../content/ko/<section>.json`. Only fills gaps or replaces a note whose official text changed; `content/ko` is the reviewed copy. |
| 5 | `build.py` | Entries + Korean notes + `../content/cards.json` → `../data`. Fails when an entry has no Korean note, or a card uses a flag or entry that is not in the reference. |
| 6 | `browser_check.cjs` | Browser checks (playwright-core + Chrome, local server on :4319). Exits non-zero on failure. |

Run: `python3 help_dump.py && python3 fetch_docs.py && python3 extract.py && python3 ko_merge.py && python3 build.py`

## What is published and what is not

The official English text is used to build the pack but is **not** published: `build.py` drops it.
The pack holds names, syntax, facts parsed from the text (allowed values, defaults, scopes, examples),
the short `--help` line of each command and flag, a Korean note written from the official text, and a
link to the official page for every entry.

## Refreshing after a new Claude Code release

1. Update the CLI (`claude update`), then run steps 1–3.
2. `python3 build.py --allow-missing` lists entries that are new (no Korean note) and entries whose
   official text changed since the note was written (shown on the page with a "원문 변경됨" badge).
3. Write notes for those entries (same shape as `content/ko/<section>.json`; `content/ko/BRIEF.md`
   holds the writing rules), then run steps 4–6.

## Sections

`cli` (commands and flags: `--help` merged with the docs' CLI and plugin references), `slash`, `settings`,
`env`, `tools`, `keys`, `hooks`, `perm`, `files`, `errors`, `glossary`, `docs` (index of CLI-related pages),
plus `changelog.json` (version, date, counts). Pages about other products (IDE extensions, desktop app,
Agent SDK, GitHub apps) are left out: see `NON_CLI` in `extract.py`.
