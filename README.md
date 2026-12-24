![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7.svg)
![rank](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7/kampungamanah/jsonl-filter-b32/rank.svg)
![reward](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7/kampungamanah/jsonl-filter-b32/reward.svg)

# jsonl-filter-b32

Entry for the make.fun bounty
[First to pass: JSONL object filter in Node 22](https://make.fun/bounty/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7):
keep only the lines of a JSON Lines file that are top-level JSON objects,
byte for byte as read, and drop everything else.

## How it runs

`main.ts` at the repository root is the whole program (plain JavaScript,
Node 22 standard library only, no dependencies). Started with no argument
as `node /bot/main.ts`, it reads the only file in `/input` (`<id>.in`) and
writes `/output/<id>.out`. The answer file is always written, even when it
is empty (empty input, or no line passes), and the program exits 0.

## Approach

- The file is read once as a `Buffer` and split at LF bytes (0x0A) only.
  A CR is a byte of its line and is written back with it; a last line with
  no LF is still a line and gains one; a trailing LF starts no extra line.
- A cheap necessary-condition prefilter runs on the raw bytes: the first
  byte that is not JSON white space (space, tab, CR) must be `{` and the
  last such byte must be `}`. That drops arrays, strings, numbers,
  literals, blank lines and most malformed lines without parsing them.
- Candidate lines are judged by `JSON.parse`, which accepts exactly the
  RFC 8259 grammar; the value must be a non-null, non-array object.
  Duplicate keys, `__proto__` keys, lone-surrogate escapes and numbers
  like `1e400` therefore behave exactly as the RFC says.
- Kept lines are written as original byte slices of the input (leading and
  trailing white space and any CR included), never re-serialised.

## Verification

- **Public examples**: all 4 kit examples (`ex1-brief`, `ex2-brief`,
  `ex3-corners`, `p1-practice`) run grader-style from a clean copy
  (no argument, `/input` → `/output`, working directory elsewhere) produce
  byte-identical output to the kit references, exit 0. An empty input file
  and a file where no line passes both produce a written, empty answer
  file. Two runs of the practice file give identical SHA-256.
- **Fuzz vs an independent reference** (`node test/fuzz.mjs`): a second
  judge written directly from the RFC 8259 grammar with no `JSON.parse`
  (`test/reference.mjs`) is compared byte-for-byte against the shipped
  filter on seeded random files mixing generated valid values of every
  top-level kind, mutated objects, JSON-ish byte soup (including form
  feed, NBSP, U+2028/U+2029 and raw control characters) and hand-picked
  corner lines, with varied line endings. Result: **516 files, 200,244
  lines checked, 48,077 lines kept, zero mismatches.** Deep nesting at
  1,000 open containers and ~1,000,000-byte lines were also checked.
- **Benchmark** (`node bench/bench.mjs <practice-input>`): four approaches,
  all asserted to produce byte-identical output before timing, on this
  (shared, noisy) machine under Node v24; the grader runs Node 22 with a
  3 s cap per public example and 10 s on the two largest hidden tests.

  | Approach | Practice file (2,000,000 B, 15 reps) | Synthetic largest mix (19,899,633 B, 7 reps) |
  | --- | --- | --- |
  | A string-split + parse every line | median 91.9 ms | median 1014.9 ms |
  | **B buffer + `{`…`}` prefilter (shipped)** | **median 60.2 ms** | **median 401.7 ms** |
  | C buffer + parse every line | median 92.2 ms | median 593.6 ms |
  | D buffer + own RFC validator, no `JSON.parse` | median 22.3 ms | median 347.2 ms |

  D measured fastest, but B is shipped: this is a first-to-pass bounty, so
  correctness certainty beats speed, `JSON.parse` is by construction the
  same judge as the reference, and B still runs roughly 25× under the
  largest test's 10 s cap at the largest stated size. The validator is
  kept in the repo as the fuzz oracle instead.

## Layout

- `main.ts` — the program.
- `test/reference.mjs` — independent RFC 8259 reference judge.
- `test/fuzz.mjs` — seeded fuzz harness comparing the two judges.
- `bench/bench.mjs` — the four-approach benchmark above.
- `LICENSE` — MIT.
