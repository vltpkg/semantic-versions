import { test } from 'tap'
import { Range } from '../lib/range.js'
import { validRange } from '../index.js'
import { includes, excludes } from './fixtures/ranges.js'

const key = (r, v) => `${r} :: ${v}`

// These require `{ loose: true }` parsing (e.g. `1.2.3pre`, `1.0.3alpha`), which
// this strict implementation intentionally does not accept.
const needsLoose = new Set([
  key('1.2.3pre+asdf - 2.4.3-pre+asdf', '1.2.3'),
  key('1.2.3-pre+asdf - 2.4.3pre+asdf', '1.2.3'),
  key('1.2.3pre+asdf - 2.4.3pre+asdf', '1.2.3'),
  key('~ 1.0.3alpha', '1.0.12')
])

// Semantic Versions intentionally diverges from node-semver here: build
// metadata on a `~`/`^`/comparator is a *channel filter*, not ignored. So a
// caret carrying a build channel no longer matches build-less versions — these
// node-semver "includes" are now (correctly) non-matches.
const divergesBuildChannel = new Set([
  key('^1.2.3+build', '1.2.3'),
  key('^1.2.3+build', '1.3.0')
])

// Pre-release channels are the other deliberate divergence. Node-semver admits a
// pre-release when *any* comparator names *any* pre-release on the same tuple
// (and offers a global `includePrerelease` flag). Semantic Versions instead
// treats a comparator's pre-release as a prefix *channel*: only pre-releases
// beginning with its identifiers (a trailing counter aside), on that exact
// tuple, are admitted. So these node-semver "includes" become non-matches — the
// pre-release is either on a tuple no comparator names, or in a different
// channel than the one declared.
// Opt in explicitly with `X.Y.Z-*` (a tuple's whole channel) or `*-*` (all).
const divergesPrereleaseChannel = new Set([
  // Different channel than the one the caret declares (alpha vs pre/beta).
  key('1.2.3-pre+asdf - 2.4.3-pre+asdf', '2.4.3-alpha'),
  key('^1.2.3-alpha', '1.2.3-pre'),
  key('^1.2.0-alpha', '1.2.0-pre'),
  key('^0.0.1-alpha', '0.0.1-beta'),
  key('^0.1.1-alpha', '0.1.1-beta'),
  // No comparator names a pre-release on the candidate's tuple (formerly only
  // matched under `{ includePrerelease: true }`).
  key('2.x', '2.0.0-pre.0'),
  key('2.x', '2.1.0-pre.0'),
  key('1.1.x', '1.1.0-a'),
  key('1.1.x', '1.1.1-a'),
  key('*', '1.0.0-rc1'),
  key('^1.0.0-0', '1.0.1-rc1'),
  key('^1.0.0-rc2', '1.0.1-rc1'),
  key('^1.0.0', '1.0.1-rc1'),
  key('^1.0.0', '1.1.0-rc1'),
  key('1 - 2', '2.0.0-pre'),
  key('1 - 2', '1.0.0-pre'),
  key('1.0 - 2', '1.0.0-pre'),
  key('=0.7.x', '0.7.0-asdf'),
  key('>=0.7.x', '0.7.0-asdf'),
  key('<=0.7.x', '0.7.0-asdf'),
  key('>=1.0.0 <=1.1.0', '1.1.0-pre')
])

const satisfies = (version, range) => {
  try {
    return new Range(range).test(version)
  } catch (er) {
    return false
  }
}

test('range includes', (t) => {
  for (const [range, version] of includes) {
    const k = key(range, version)
    if (needsLoose.has(k)) {
      t.skip(`${k} (loose mode not supported)`)
      continue
    }
    if (divergesBuildChannel.has(k)) {
      t.notOk(satisfies(version, range), `${version} is NOT in the build channel ${range}`)
      continue
    }
    if (divergesPrereleaseChannel.has(k)) {
      t.notOk(satisfies(version, range), `${version} is NOT in the pre-release channel ${range}`)
      continue
    }
    t.ok(satisfies(version, range), `${version} satisfies ${range}`)
  }
  t.end()
})

test('range excludes', (t) => {
  for (const [range, version] of excludes) {
    t.notOk(satisfies(version, range), `${version} does not satisfy ${range}`)
  }
  t.end()
})

// Build metadata as a channel/variant filter (a Semantic Versions extension to
// range grammar). Build sorts at/above its plain release, so a build-less range
// still includes build variants, while a build channel narrows to that variant.
test('build channels', (t) => {
  // Caret carrying a channel: numeric range AND build begins with the channel.
  t.ok(satisfies('1.0.0+win.x64', '^1.0.0+win'), 'win build in caret channel')
  t.ok(satisfies('1.2.0+win.x64', '^1.0.0+win'), 'later win build in caret channel')
  t.notOk(satisfies('1.0.0+linux.x64', '^1.0.0+win'), 'other channel excluded')
  t.notOk(satisfies('1.0.0', '^1.0.0+win'), 'build-less version excluded from a channel')
  t.notOk(satisfies('2.0.0+win.x64', '^1.0.0+win'), 'out of numeric range excluded')

  // A build-less range includes build variants (build ranks >= plain release).
  t.ok(satisfies('1.0.0+win.x64', '>=1.0.0'), 'build variant satisfies build-less range')
  t.ok(satisfies('1.0.0', '>=1.0.0'), 'plain release still satisfies')

  // Comparator + exact channel, and narrowing.
  t.ok(satisfies('1.0.0+linux.x64', '1.0.0+linux.x64'), 'exact build channel')
  t.notOk(satisfies('1.0.0+linux.arm64', '1.0.0+linux.x64'), 'sibling build excluded')
  t.ok(satisfies('1.0.0+win.x64', '>=1.0.0+win'), 'broad win channel')
  t.notOk(satisfies('1.0.0+win.x64', '>=1.0.0+win.arm'), 'narrower channel excludes x64')

  // Tilde carries a channel too.
  t.ok(satisfies('1.2.9+win.x64', '~1.2.3+win'), 'tilde channel match')
  t.notOk(satisfies('1.2.9+linux.x64', '~1.2.3+win'), 'tilde channel mismatch')
  t.end()
})

// Pre-release channels: a pre-release named on a comparator is a prefix filter
// scoped to that comparator's tuple. The prefix is the pre-release without its
// trailing counter. Explicit wildcards (`X.Y.Z-*`, `*-*`) replace the old
// include-prereleases toggle.
test('prerelease channels', (t) => {
  // Named channel: prefix match on the caret's own tuple.
  t.ok(satisfies('1.0.0-rc', '^1.0.0-rc'), 'bare channel name matches')
  t.ok(satisfies('1.0.0-rc.1', '^1.0.0-rc'), 'rc.1 in the rc channel')
  t.ok(satisfies('1.0.0-rc.2', '^1.0.0-rc'), 'rc.2 in the rc channel')
  t.ok(satisfies('1.0.0', '^1.0.0-rc'), 'stable still satisfies a channel range')
  t.ok(satisfies('1.5.0', '^1.0.0-rc'), 'later stable still satisfies')
  t.notOk(satisfies('1.0.0-beta', '^1.0.0-rc'), 'a different channel is excluded')
  t.notOk(satisfies('1.0.0-rd', '^1.0.0-rc'), 'a non-prefix sibling is excluded')

  // Channels never leak across tuples.
  t.notOk(satisfies('1.5.0-rc', '^1.0.0-rc'), 'another tuple\'s pre-release is excluded')

  // A trailing number is a counter: it sets the bound, not the channel.
  t.ok(satisfies('1.0.0-rc.2', '^1.0.0-rc.2'), 'the floor itself')
  t.ok(satisfies('1.0.0-rc.2.1', '^1.0.0-rc.2'), 'a sub-build of the floor')
  t.ok(satisfies('1.0.0-rc.3', '^1.0.0-rc.2'), 'a later rc is on the rc channel')
  t.ok(satisfies('1.0.0-rc.10', '^1.0.0-rc.2'), 'the counter compares as a number')
  t.notOk(satisfies('1.0.0-rc.1', '^1.0.0-rc.2'), 'below the floor')
  t.notOk(satisfies('1.0.0-rc', '^1.0.0-rc.2'), 'the bare channel name is below the floor')
  t.notOk(satisfies('1.0.0-beta.9', '^1.0.0-rc.2'), 'a different channel')
  t.notOk(satisfies('1.0.0-zeta.1', '^1.0.0-rc.2'), 'a different channel that sorts later')
  t.notOk(satisfies('1.0.0-rc2', '^1.0.0-rc.2'), 'rc2 is one identifier, not rc')
  t.notOk(satisfies('1.4.0-rc.5', '^1.0.0-rc.2'), 'the channel stays on its tuple')

  // Default (no pre-release token anywhere): stable only.
  t.notOk(satisfies('1.0.0-rc', '^1.0.0'), 'stable-only range excludes pre-releases')
  t.notOk(satisfies('1.2.0-beta', '^1.0.0'), 'stable-only range excludes later pre-releases')

  // Empty-prefix wildcard: any pre-release of that one tuple.
  t.ok(satisfies('1.0.0-rc.1', '^1.0.0-*'), 'X.Y.Z-* admits an rc')
  t.ok(satisfies('1.0.0-beta', '^1.0.0-*'), 'X.Y.Z-* admits a beta')
  t.ok(satisfies('1.0.0-0', '^1.0.0-*'), 'X.Y.Z-* admits the -0 boundary')
  t.ok(satisfies('1.0.0', '^1.0.0-*'), 'X.Y.Z-* still admits stable')
  t.ok(satisfies('1.4.0', '^1.0.0-*'), 'X.Y.Z-* still admits later stable')
  t.notOk(satisfies('1.5.0-beta', '^1.0.0-*'), 'X.Y.Z-* does not leak to another tuple')
  t.ok(satisfies('1.2.3-anything', '~1.2.3-*'), 'tilde tuple wildcard admits any pre-release')

  // Universal wildcard: every tuple opts in (the toggle replacement).
  t.ok(satisfies('1.0.0-rc.1', '*-*'), '*-* admits any pre-release')
  t.ok(satisfies('1.5.0-beta', '*-*'), '*-* admits a pre-release on any tuple')
  t.ok(satisfies('0.0.0-0', '*-*'), '*-* admits the lowest pre-release')
  t.ok(satisfies('2.3.4', '*-*'), '*-* admits stable too')

  // Universal wildcard combined with a numeric bound.
  t.ok(satisfies('1.5.0-beta', '*-* <2.0.0'), 'bounded *-* admits an in-range pre-release')
  t.notOk(satisfies('2.5.0-beta', '*-* <2.0.0'), 'bounded *-* still respects the ceiling')
  t.end()
})

// The channel a pre-release names is its identifiers without the trailing
// numeric ones. The bound still compares the whole pre-release.
test('prerelease channels: the counter', (t) => {
  const channel = (range) => new Range(range).set[0][0].preChannel

  t.strictSame(channel('>=1.0.0-rc'), ['rc'], 'no counter')
  t.strictSame(channel('>=1.0.0-rc.2'), ['rc'], 'one trailing number')
  t.strictSame(channel('>=1.0.0-beta.2.4'), ['beta'], 'every trailing number')
  t.strictSame(channel('>=1.0.0-alpha.6r'), ['alpha', '6r'], '6r is not a number')
  t.strictSame(channel('>=1.0.0-rc.1.hotfix'), ['rc', 1, 'hotfix'], 'a number that is not last stays')
  t.strictSame(channel('>=1.0.0-0'), [], 'numbers only: the empty channel')
  t.strictSame(channel('>=1.0.0-0.3.7'), [], 'numbers only: the empty channel')
  t.equal(channel('>=1.0.0'), null, 'no pre-release, no channel')

  // Only trailing numbers are a counter.
  t.ok(satisfies('1.0.0-beta.3', '^1.0.0-beta.2.4'), 'beta.3 is above beta.2.4 on the beta channel')
  t.notOk(satisfies('1.0.0-beta.2.3', '^1.0.0-beta.2.4'), 'beta.2.3 is below the floor')
  t.ok(satisfies('1.0.0-alpha.6r.1', '^1.0.0-alpha.6r'), 'alpha.6r is the whole channel name')
  t.notOk(satisfies('1.0.0-alpha.7r', '^1.0.0-alpha.6r'), 'alpha.7r is another channel')
  t.ok(satisfies('1.0.0-rc.1.hotfix.3', '^1.0.0-rc.1.hotfix'), 'rc.1.hotfix is the whole channel name')
  t.notOk(satisfies('1.0.0-rc.2', '^1.0.0-rc.1.hotfix'), 'rc.2 is not on the rc.1.hotfix channel')

  // Numbers only: any pre-release of the tuple, from the floor up.
  t.ok(satisfies('1.0.0-alpha', '^1.0.0-0'), '-0 is the floor of every pre-release')
  t.ok(satisfies('1.0.0-6', '^1.0.0-5'), 'at or above the floor')
  t.ok(satisfies('1.0.0-alpha', '^1.0.0-5'), 'a name ranks above a number')
  t.notOk(satisfies('1.0.0-4', '^1.0.0-5'), 'below the floor')
  t.notOk(satisfies('1.1.0-alpha', '^1.0.0-0'), 'the channel stays on its tuple')

  // Every operator and form names a channel the same way.
  t.ok(satisfies('1.0.0-alpha.2', '>=1.0.0-alpha.1'), '>=')
  t.notOk(satisfies('1.0.0-beta.1', '>=1.0.0-alpha.1'), '>= keeps to its channel')
  t.ok(satisfies('1.0.0-rc.2', '>1.0.0-rc.1'), '>')
  t.ok(satisfies('1.0.0-rc.2', '<1.0.0-rc.3'), '<')
  t.ok(satisfies('1.0.0-rc', '<1.0.0-rc.3'), '< admits the bare channel name')
  t.notOk(satisfies('1.0.0-beta.9', '<1.0.0-rc.3'), '< keeps to its channel')
  t.notOk(satisfies('1.0.0-rc.3.1', '<=1.0.0-rc.3'), '<= stops at its bound')
  t.ok(satisfies('1.2.3-beta.3', '~1.2.3-beta.2'), 'tilde')
  t.ok(satisfies('1.2.3-alpha.2', '~>1.2.3-alpha.1'), 'approximate')
  t.ok(satisfies('1.0.0-beta.2', '1.0.0-alpha.1 - 1.0.0-beta.3'), 'hyphen: the upper endpoint\'s channel')
  t.notOk(satisfies('1.0.0-b.1', '1.0.0-alpha.1 - 1.0.0-beta.3'), 'hyphen: inside the bounds, on neither channel')

  // An exact version, and a pair of bounds, still select what they did.
  t.notOk(satisfies('1.0.0-rc.3', '1.0.0-rc.2'), 'an exact version is one version')
  t.notOk(satisfies('1.0.0-rc.2.1', '=1.0.0-rc.2'), 'an exact version is one version')
  t.ok(satisfies('1.0.0-rc.2.1', '>=1.0.0-rc.2 <1.0.0-rc.3'), 'the rc.2 sub-tree, as two bounds')
  t.notOk(satisfies('1.0.0-rc.3', '>=1.0.0-rc.2 <1.0.0-rc.3'), 'the rc.2 sub-tree, as two bounds')

  // A desugared upper bound opens nothing: -0 is below every pre-release.
  t.notOk(satisfies('2.0.0-0', '^1.2.3'), '<2.0.0-0 excludes 2.0.0-0')
  t.notOk(satisfies('2.0.0-alpha', '^1.2.3'), '<2.0.0-0 excludes 2.0.0-alpha')

  // Builds are not counted: a build channel is a plain prefix.
  t.notOk(satisfies('1.2.0+build.6', '^1.0.0+build.5'), 'a build is matched, never compared')
  t.ok(satisfies('1.0.0-rc.2+win.x64', '^1.0.0-rc.1+win'), 'both channels apply')
  t.notOk(satisfies('1.0.0-rc.2+linux', '^1.0.0-rc.1+win'), 'the build channel still has to match')

  // The desugared form is unchanged: only membership moved.
  t.equal(validRange('^1.0.0-rc.2'), '>=1.0.0-rc.2 <2.0.0-0')
  t.end()
})

// A range fails closed: a token that is not a comparator makes the whole range
// invalid. Reading the rest would select more than the author wrote.
test('an unreadable comparator invalidates the whole range', (t) => {
  const invalid = [
    '>=1.2, <1.5',
    '>=1.0.0 <2.0.0 !=1.5.0',
    '>=1.0.0 foo',
    '^1.2.3 latest',
    '>=1.0.0 <2.0.0 || garbage',
    '~=1.4',
    '==1.4.*',
    'v1.2',
    '> =1.2.3',
    '1.2.3 - 2.0.0 <3'
  ]
  for (const range of invalid) {
    t.throws(() => new Range(range), TypeError, `${range} is not a range`)
  }
  t.throws(() => new Range('>=1.0.0 foo'), { message: /Invalid Version Range: >=1\.0\.0 foo \(Invalid comparator: foo\)/ },
    'the error names the comparator that failed')
  t.notOk(satisfies('0.1.0', '>=1.2, <1.5'), 'an invalid range is satisfied by nothing')
  t.notOk(satisfies('1.5.0', '>=1.0.0 <2.0.0 !=1.5.0'), 'an invalid range is satisfied by nothing')

  // Whitespace may still separate an operator from its partial.
  t.equal(new Range('>= 1.2.3').range, '>=1.2.3')
  t.equal(new Range('~> 1.2').range, '>=1.2.0 <2.0.0-0')
  t.equal(new Range('>=1.0.0 ||').range, '', 'an empty comparator set matches any version')
  t.end()
})
