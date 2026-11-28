[![diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/iqbalmaulana25/makefun-diff-fast/rank.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/iqbalmaulana25/makefun-diff-fast/reward.svg)](https://make.fun/c/diff-speed-01-run-20261126)

# makefun-diff-fast

A faster drop-in for makefun-diff 1.0.0, written for the make.fun competition
[Diff two texts faster, 27 November 2026](https://make.fun/c/diff-speed-01-run-20261126).

`solve.js` is a dependency-free ES module whose `run(input)` returns exactly
what makefun-diff 1.0.0 returns for `{ old, new }` — the same patch format,
the same Myers greedy search with the same tie-breaks (a deletion wins when
a deletion and an insertion reach the same point, no pruning of edge
diagonals, every snake followed as far as it goes) — but faster: lines are
interned to integer ids, the search runs over typed arrays with no per-step
allocation, and the winning path is rebuilt by walking the stored V rows
backwards. `main.ts` is the driver the harness runs: it reads every case
from `/input/cases.json`, answers each with `run`, and writes
`/output/answers.json`.

## Layout

- `solve.js` — the fast diff (the entrypoint)
- `main.ts` — the harness driver
- `LICENSE` — MIT

## Check it

Run the kit's local grader against this repository (from the unpacked kit
directory):

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/to/makefun-diff-fast --driver process
```
