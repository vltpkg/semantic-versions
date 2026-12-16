import { Comparator } from './compare.js'
import { Version, splitReference } from './version.js'
import { MAX_LENGTH, MAX_SAFE_INTEGER, NUMERIC, PARTIAL, STARPRE, TUPLEPRE } from './regex.js'

// Parsed ranges are immutable, so cache them by their source string:
// `satisfies(v, r)` is usually called with the same ranges many times over.
// A hit is one Map lookup, and the cache is cleared whole once it is full
// rather than kept in LRU order, which costs a delete and a set on every hit.
// An install sees a few hundred to a few thousand distinct ranges, so the cap
// holds all of them; a cycle through more than the cap would thrash an LRU of
// the same size (as node-semver's 1,000 does) and here just clears now and then.
const CACHE_MAX = 4096
const cache = new Map()
const cached = (raw) => cache.get(raw)
const remember = (raw, range) => {
  if (cache.size >= CACHE_MAX) {
    cache.clear()
  }
  cache.set(raw, range)
}

const LOOKUP = {
  ANY: {
    '': true,
    '*': true,
    '>=0.0.0': true
  },
  NULLSET: {
    '<0.0.0-0': true
  }
}

const isX = (id) => !id || id.toLowerCase() === 'x' || id === '*'

// A build channel on a `~`/`^`/hyphen range applies to every comparator it
// desugars into, so `^1.0.0+win` becomes `>=1.0.0+win <2.0.0-0+win`.
const appendChannel = (desugared, build) =>
  build
    ? desugared.trim().split(/\s+/).filter(Boolean).map((tok) => `${tok}+${build}`).join(' ')
    : desugared

// A range is read strictly, one whitespace-separated token at a time, and
// fails closed: a token that is not a comparator makes the whole range
// invalid. Nothing is skipped, trimmed off or guessed at, because dropping an
// unreadable comparator leaves a wider range than the author wrote
// (`>=1.2, <1.5` would become `<1.5.0`).
const invalidComparator = (tok) => new TypeError(`Invalid comparator: ${tok}`)

// <xr> [ "." <xr> [ "." <xr> <qualifier>? ] ], and nothing else. Returns the
// match: [, major, minor, patch, pre-release, build]. Every number written in
// a partial has to be within the limit, including one in a position that a
// wildcard before it makes irrelevant (`*.9007199254740992`).
const tooLarge = (n) => !(+n <= MAX_SAFE_INTEGER)
const parsePartial = (str, tok) => {
  const parts = PARTIAL.exec(str)
  if (!parts) {
    throw invalidComparator(tok)
  }
  for (let i = 1; i <= 3; i++) {
    if (!isX(parts[i]) && tooLarge(parts[i])) {
      throw invalidComparator(tok)
    }
  }
  if (parts[4] && parts[4].length >= 16) {
    for (const id of parts[4].split('.')) {
      if (NUMERIC.test(id) && tooLarge(id)) {
        throw invalidComparator(tok)
      }
    }
  }
  return parts
}

// ~ — allow patch-level changes when a minor is given, minor-level otherwise.
// ~> — the pessimistic operator with its RubyGems meaning: drop the last
// supplied part and allow up to the next value of the part before it. With one
// or three parts that equals the tilde; with two parts (`~>1.2`) it reaches the
// next major where the tilde stops at the next minor. A trailing x is not a
// supplied part, so `~>1.2.x` is `~>1.2`.
const tildeDesugar = (M, m, p, pr, approximate) => {
  if (isX(M)) return ''
  if (isX(m)) return `>=${M}.0.0 <${+M + 1}.0.0-0`
  if (isX(p)) {
    return approximate
      ? `>=${M}.${m}.0 <${+M + 1}.0.0-0`
      : `>=${M}.${m}.0 <${M}.${+m + 1}.0-0`
  }
  if (pr) return `>=${M}.${m}.${p}-${pr} <${M}.${+m + 1}.0-0`
  return `>=${M}.${m}.${p} <${M}.${+m + 1}.0-0`
}

// ^ — allow changes that do not modify the left-most non-zero element.
const caretDesugar = (M, m, p, pr) => {
  if (isX(M)) return ''
  if (isX(m)) return `>=${M}.0.0 <${+M + 1}.0.0-0`
  if (isX(p)) {
    return M === '0'
      ? `>=${M}.${m}.0 <${M}.${+m + 1}.0-0`
      : `>=${M}.${m}.0 <${+M + 1}.0.0-0`
  }
  const lower = pr ? `>=${M}.${m}.${p}-${pr}` : `>=${M}.${m}.${p}`
  if (M === '0') {
    return m === '0'
      ? `${lower} <${M}.${m}.${+p + 1}-0`
      : `${lower} <${M}.${+m + 1}.0-0`
  }
  return `${lower} <${+M + 1}.0.0-0`
}

// A primitive comparator or an X-range: an optional operator and a partial
// (`>=1.2`, `1.2.x`, `1.X`, `*`, `=1.2.3-rc+win`).
const xRangeDesugar = (gtlt, M, m, p, pr, build) => {
  const xM = isX(M)
  const xm = xM || isX(m)
  const xp = xm || isX(p)

  if (gtlt === '=' && xp) {
    gtlt = ''
  }

  if (xM) {
    return gtlt === '>' || gtlt === '<' ? '<0.0.0-0' : ''
  }

  if (gtlt && xp) {
    if (xm) m = 0
    p = 0
    if (gtlt === '>') {
      gtlt = '>='
      if (xm) {
        M = +M + 1
        m = 0
      } else {
        m = +m + 1
      }
    } else if (gtlt === '<=') {
      gtlt = '<'
      if (xm) M = +M + 1
      else m = +m + 1
    }
    return `${gtlt}${M}.${m}.${p}${gtlt === '<' ? '-0' : ''}`
  }

  if (xm) return `>=${M}.0.0 <${+M + 1}.0.0-0`
  if (xp) return `>=${M}.${m}.0 <${M}.${+m + 1}.0-0`
  // A full version keeps its pre-release and build as written.
  return `${gtlt}${M}.${m}.${p}${pr ? `-${pr}` : ''}${build ? `+${build}` : ''}`
}

// `1.2.3 - 2.3.4` => `>=1.2.3 <=2.3.4` (with partial-version handling).
// Each endpoint keeps its own labels: a pre-release sets the numeric bound
// and declares that endpoint's pre-release channel, and a build declares that
// endpoint's build channel (see `testSet`), exactly as on a comparator.
// Endpoints are reconstructed from parts so a partial endpoint (`1.2`) gets
// its zeroes and its exclusive ceiling.
const hyphenDesugar = ([, fM, fm, fp, fpr, fb], [, tM, tm, tp, tpr, tb]) => {
  let from
  if (isX(fM)) from = ''
  else if (isX(fm)) from = `>=${fM}.0.0`
  else if (isX(fp)) from = `>=${fM}.${fm}.0`
  else if (fpr) from = `>=${fM}.${fm}.${fp}-${fpr}`
  else from = `>=${fM}.${fm}.${fp}`
  if (from && fb) from += `+${fb}`

  let to
  if (isX(tM)) to = ''
  else if (isX(tm)) to = `<${+tM + 1}.0.0-0`
  else if (isX(tp)) to = `<${tM}.${+tm + 1}.0-0`
  else if (tpr) to = `<=${tM}.${tm}.${tp}-${tpr}`
  else to = `<=${tM}.${tm}.${tp}`
  if (to && tb) to += `+${tb}`

  return `${from} ${to}`.trim()
}

// One token to the primitive comparators it means, as a space-separated
// string ("" is "any version"). Throws if the token is not a comparator.
const desugarToken = (tok) => {
  const first = tok.charCodeAt(0)
  if (first === 94) { // ^
    const [, M, m, p, pr, build] = parsePartial(tok.slice(1), tok)
    return appendChannel(caretDesugar(M, m, p, pr), build)
  }
  if (first === 126) { // ~ or ~>
    const approximate = tok.charCodeAt(1) === 62
    const [, M, m, p, pr, build] = parsePartial(tok.slice(approximate ? 2 : 1), tok)
    return appendChannel(tildeDesugar(M, m, p, pr, approximate), build)
  }
  let op = ''
  if (first === 60 || first === 62) { // < or >, optionally followed by =
    op = tok.charCodeAt(1) === 61 ? tok.slice(0, 2) : tok[0]
  } else if (first === 61) { // =
    op = '='
  }
  const [, M, m, p, pr, build] = parsePartial(tok.slice(op.length), tok)
  return xRangeDesugar(op, M, m, p, pr, build)
}

// Whitespace may separate an operator from its partial (`>= 1.2.3`, `~> 1.2`).
// Only a partial may follow: `> =1.2.3` is not `>=1.2.3`.
const OPERATORS = new Set(['<', '<=', '>', '>=', '=', '~', '~>', '^'])
const startsPartial = (tok) => {
  const c = tok.charCodeAt(0)
  return (c >= 48 && c <= 57) || c === 120 || c === 88 || c === 42 // 0-9 x X *
}

// True when `prefix` is a prefix of `ids` (identifier-wise), so `[rc]` matches
// `[rc]`, `[rc, 1]`, … but not `[beta]`. An empty prefix matches any pre-release.
const isPrefix = (prefix, ids) => {
  if (prefix.length > ids.length) {
    return false
  }
  for (let i = 0; i < prefix.length; i++) {
    if (String(prefix[i]) !== String(ids[i])) {
      return false
    }
  }
  return true
}

// Record wildcard-derived pre-release channels on a comparator set (a plain
// array). Named channels ride on the comparators themselves (their `preChannel`
// prefix + tuple); these two cover the wildcard forms that have no comparator to
// hang off: `*-*` (universal) and `X.Y.Z-*` (empty prefix for a tuple).
const attachPreChannels = (set, universalPre, anyPreTuples) => {
  set.universalPre = universalPre
  set.anyPreTuples = anyPreTuples
  return set
}

class Range {
  constructor (range, options = {}) {
    if (range instanceof Range) {
      return range
    }

    if (range instanceof Comparator) {
      range = range.value
    }

    if (typeof range !== 'string') {
      throw new TypeError(`Invalid Version Range: ${range}`)
    }

    const useCache = Object.keys(options).length === 0
    if (useCache) {
      const hit = cached(range)
      if (hit) {
        return hit
      }
    }

    if (range.length > MAX_LENGTH) {
      throw new TypeError(`Range exceeds ${MAX_LENGTH} characters: ${range.length}`)
    }

    this.options = options
    this.raw = range

    // A range may be scoped to a context (`npm:react@^1.2.3`). The context is
    // parsed off the front and matched separately in `test`; the comparator
    // body (`^1.2.3`) desugars exactly as an unqualified range would, so
    // `range`/precedence stay on the bare version-space.
    const { context, rest } = splitReference(range)
    this.context = context
    range = rest

    // Split on `||` and parse each comparator set. Every set must parse: one
    // that does not makes the whole range invalid, rather than being dropped.
    try {
      this.set = range.split('||').map((r) => this.parseRange(r))
    } catch (er) {
      throw new TypeError(`Invalid Version Range: ${this.raw} (${er.message})`)
    }

    // If we have multiple sets, prune null sets and collapse to `*` if any
    // set is the "any" set.
    if (this.set.length > 1) {
      const first = this.set[0]
      this.set = this.set.filter((c) => !LOOKUP.NULLSET[c[0].value])
      if (this.set.length === 0) {
        this.set = [first]
      } else if (this.set.length > 1) {
        for (const c of this.set) {
          if (c.length === 1 && LOOKUP.ANY[c[0].value]) {
            this.set = [c]
            break
          }
        }
      }
    }

    this.format()
    if (useCache) {
      remember(this.raw, this)
    }
  }

  format () {
    this.range = this.set
      .map((comps) => comps.join(' ').trim())
      .join('||')
      .trim()
    return this.range
  }

  toString () {
    return this.range
  }

  parseRange (range) {
    const tokens = range.split(/\s+/).filter(Boolean)

    // Pre-release wildcards are a range-only opt-in to pre-releases, handled
    // before desugaring so `*` never reaches a Version. `*-*` becomes an
    // all-versions lower bound flagged universal; `X.Y.Z-*` (optionally after
    // an operator, `^` or `~`) becomes a numeric `-0` bound whose tuple is
    // recorded as an empty-prefix ("any pre-release") channel.
    let universalPre = false
    const anyPreTuples = new Set()
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]
      if (tok.indexOf('*') === -1) {
        continue
      }
      if (STARPRE.test(tok)) {
        universalPre = true
        tokens[i] = '>=0.0.0-0'
        continue
      }
      const m = TUPLEPRE.exec(tok)
      if (m) {
        const [, op = '', M, mm, pp] = m
        anyPreTuples.add(`${+M}.${+mm}.${+pp}`)
        tokens[i] = `${op}${M}.${mm}.${pp}-0`
      }
    }

    // Desugar the advanced grammars into primitive comparators. A hyphen range
    // is exactly `<partial> - <partial>`; anything else is a list of
    // comparators, each of which must parse.
    const desugared = []
    if (tokens.length === 3 && tokens[1] === '-') {
      desugared.push(hyphenDesugar(
        parsePartial(tokens[0], tokens[0]),
        parsePartial(tokens[2], tokens[2])))
    } else {
      for (let i = 0; i < tokens.length; i++) {
        let tok = tokens[i]
        if (OPERATORS.has(tok) && i + 1 < tokens.length && startsPartial(tokens[i + 1])) {
          tok += tokens[++i]
        }
        desugared.push(desugarToken(tok))
      }
    }

    // `>=0.0.0` bounds nothing, so it is the "any" comparator, like "".
    const rangeList = desugared
      .join(' ')
      .split(' ')
      .map((comp) => new Comparator(comp === '>=0.0.0' ? '' : comp))

    // Deduplicate identical comparators by their normalized value.
    const map = new Map()
    for (const c of rangeList) {
      if (LOOKUP.NULLSET[c.value]) {
        const nullSet = [c]
        attachPreChannels(nullSet, universalPre, anyPreTuples)
        return nullSet
      }
      map.set(c.value, c)
    }

    // If more than one comparator, drop the redundant "any" ("") comparator.
    if (map.size > 1 && map.has('')) {
      map.delete('')
    }

    const set = [...map.values()]
    attachPreChannels(set, universalPre, anyPreTuples)
    return set
  }

  intersects (range) {
    if (!(range instanceof Range)) {
      throw new TypeError('a Range is required')
    }

    return this.set.some((thisComparators) => {
      return (
        isSatisfiable(thisComparators) &&
        range.set.some((rangeComparators) => {
          return (
            isSatisfiable(rangeComparators) &&
            thisComparators.every((thisComparator) => {
              return rangeComparators.every((rangeComparator) => {
                return thisComparator.intersects(rangeComparator)
              })
            })
          )
        })
      )
    })
  }

  // If ANY of the comparator sets match ALL of its comparators, then pass.
  test (version) {
    if (!version) {
      return false
    }

    if (typeof version === 'string') {
      try {
        version = new Version(version)
      } catch (er) {
        return false
      }
    }

    // A context-scoped range forms a Contextual Set: it admits only versions
    // that share its context. A version of a different context (or none) is
    // outside the set, regardless of its numeric precedence. An unqualified
    // range (no context) stays context-agnostic and matches on version alone.
    if (this.context && version.context !== this.context) {
      return false
    }

    for (let i = 0; i < this.set.length; i++) {
      if (testSet(this.set[i], version)) {
        return true
      }
    }
    return false
  }
}

// Take a set of comparators and determine whether there
// exists a version which can satisfy it.
const isSatisfiable = (comparators) => {
  let result = true
  const remainingComparators = comparators.slice()
  let testComparator = remainingComparators.pop()

  while (result && remainingComparators.length) {
    result = remainingComparators.every((otherComparator) => {
      return testComparator.intersects(otherComparator)
    })

    testComparator = remainingComparators.pop()
  }

  return result
}

const testSet = (set, version) => {
  for (let i = 0; i < set.length; i++) {
    if (!set[i].test(version)) {
      return false
    }
  }

  // Stable versions are unaffected by pre-release channels: once inside the
  // numeric bounds they are always admitted.
  if (!version.prerelease.length) {
    return true
  }

  // A pre-release is admitted only when the range declares a channel that
  // covers it. This is the range-driven replacement for a global toggle:
  //   * `*-*` opts every tuple in (universal channel).
  //   * `X.Y.Z-*` opts one tuple in for any pre-release (empty-prefix channel).
  //   * a comparator carrying a pre-release (`^1.0.0-rc`, `>=1.2.3-beta`, a
  //     hyphen endpoint, …) opts its tuple in for pre-releases whose identifiers
  //     *begin with* that comparator's channel — its identifiers without a
  //     trailing counter. So `^1.0.0-rc` admits `rc`, `rc.1`, … but never
  //     `beta`, and never leaks into 1.5.0's tuple; `^1.0.0-rc.2` admits `rc.2`
  //     and `rc.3` (the bound already excluded `rc.1`).
  if (set.universalPre) {
    return true
  }
  if (set.anyPreTuples && set.anyPreTuples.has(
    `${version.major}.${version.minor}.${version.patch}`)) {
    return true
  }
  for (let i = 0; i < set.length; i++) {
    const c = set[i]
    if (c.ANY || !c.isPre) {
      continue
    }
    const anchor = c.semver
    if (anchor.major === version.major &&
        anchor.minor === version.minor &&
        anchor.patch === version.patch &&
        isPrefix(c.preChannel, version.prerelease)) {
      return true
    }
  }
  return false
}

// Parse each candidate once and reuse it for both the range test and the
// comparison against the best match so far.
const pick = (versions, range, options, better) => {
  let best = null
  let bestSV = null
  let rangeObj = null
  try {
    rangeObj = new Range(range, options)
  } catch (er) {
    return null
  }
  for (const v of versions) {
    let sv
    try {
      sv = v instanceof Version ? v : new Version(v)
    } catch (er) {
      continue
    }
    if (rangeObj.test(sv) && (bestSV === null || better(sv.compare(bestSV)))) {
      best = v
      bestSV = sv
    }
  }
  return best
}

const maxSatisfying = (versions, range, options) => pick(versions, range, options, (c) => c > 0)

const minSatisfying = (versions, range, options) => pick(versions, range, options, (c) => c < 0)

export {
  Range,
  maxSatisfying,
  minSatisfying
}
