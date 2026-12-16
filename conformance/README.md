# Conformance suite

Language-neutral test cases for [Semantic Versions](https://semver.xyz/spec/).
Every implementation in this repository runs them, and any third-party
implementation can too: they are plain JSON.

| File | Cases | What it checks |
| --- | --- | --- |
| [`versions.json`](versions.json) | `{ input, valid, version?, context? }` | Whether a string is a version, its normalized form, and its context |
| [`precedence.json`](precedence.json) | `{ a, b, expected }` | The sign of `compare(a, b)`: `-1`, `0` or `1` |
| [`ranges.json`](ranges.json) | `{ range, version, expected }` | Whether `version` satisfies `range` |
| [`desugar.json`](desugar.json) | `{ input, output, accept? }` | Advanced range syntax and the primitive comparators it means, and inputs that are not ranges |

Every case has a `category` (the feature it exercises: `build-precedence`,
`prerelease-channels`, `context`, …) and some carry a `note`. Expected values come
from the specification text and from the reference implementations' own test
assertions; they are reviewed by hand, never regenerated from an implementation's
output. A desugared range may be written in any of its `accept`ed forms (for
example, a redundant `>=0.0.0` lower bound may be omitted).

Two categories check what an implementation refuses:

- `invalid-range`: a range is invalid if any part of it is. In `desugar.json`
  these cases have an `output` of `null`: the implementation must reject the
  whole input, not skip the part it cannot read (`>=1.2, <1.5` is not
  `<1.5.0`). In `ranges.json` the same inputs are paired with versions they
  must not select, since an invalid range is satisfied by nothing.
- `limits`: numbers up to 2^53 − 1 and strings up to 256 characters are
  accepted, and one more of either is not
  ([Limits](https://semver.xyz/spec/#limits)).

The `context` category does both: it has references whose context fits the
grammar (`deb:g++@13.2.0`, `@vue/cli@5.0.8`) and ones whose context does not
(`NPM:react@1.0.0`, `maven:com.google.guava:guava@33.0.0`), which are invalid
as a whole ([Context](https://semver.xyz/spec/#context)).

Where to find the runners:

- JavaScript: [`libraries/javascript/test/conformance.js`](../libraries/javascript/test/conformance.js)
- Rust: [`libraries/rust/tests/conformance.rs`](../libraries/rust/tests/conformance.rs)
- Scoring other libraries: [`../benchmarks`](../benchmarks)

Building an implementation in another language? Run these files against it; a
complete implementation passes every case.
