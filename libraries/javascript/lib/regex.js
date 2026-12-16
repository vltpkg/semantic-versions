const re = (expression) => new RegExp(expression)

const MAX_LENGTH = 256
const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER || 9007199254740991

const EX_WHITESPACE = /\s+/
const WHITESPACE = re(EX_WHITESPACE)

const EX_NUMERIC = /^[0-9]+$/
const NUMERIC = re(EX_NUMERIC)

const EX_LETTERDASHNUMBER = '[a-zA-Z0-9-]'
const LETTERDASHNUMBER = re(EX_LETTERDASHNUMBER)

// ## Numeric Identifier
// A single `0`, or a non-zero digit followed by zero or more digits.
const EX_NUMERICIDENTIFIER = '0|[1-9]\\d*'
const NUMERICIDENTIFIER = re(EX_NUMERICIDENTIFIER)

// ## Non-numeric Identifier
// Zero or more digits, followed by a letter or hyphen, and then zero or
// more letters, digits, or hyphens.
const EX_NONNUMERICIDENTIFIER = `\\d*[a-zA-Z-]${EX_LETTERDASHNUMBER}*`
const NONNUMERICIDENTIFIER = re(EX_NONNUMERICIDENTIFIER)

// ## Main Version
// Three dot-separated numeric identifiers.
const EX_MAINVERSION = `(${EX_NUMERICIDENTIFIER})\\.(${EX_NUMERICIDENTIFIER})\\.(${EX_NUMERICIDENTIFIER})`
const MAINVERSION = re(EX_MAINVERSION)

// ## Pre-release Version Identifier
// A numeric identifier, or a non-numeric identifier.
const EX_PRERELEASEIDENTIFIER = `(?:${EX_NUMERICIDENTIFIER}|${EX_NONNUMERICIDENTIFIER})`
const PRERELEASEIDENTIFIER = re(EX_PRERELEASEIDENTIFIER)

// ## Pre-release Version
// Hyphen, followed by one or more dot-separated pre-release version
// identifiers.
const EX_PRERELEASE = `(?:-(${EX_PRERELEASEIDENTIFIER}(?:\\.${EX_PRERELEASEIDENTIFIER})*))`
const PRERELEASE = re(EX_PRERELEASE)

// ## Build Metadata Identifier
// Any combination of digits, letters, or hyphens.
const EX_BUILDIDENTIFIER = `${EX_LETTERDASHNUMBER}+`
const BUILDIDENTIFIER = re(EX_BUILDIDENTIFIER)

// ## Build Metadata
// Plus sign, followed by one or more period-separated build metadata
// identifiers.
const EX_BUILD = `(?:\\+(${EX_BUILDIDENTIFIER}(?:\\.${EX_BUILDIDENTIFIER})*))`
const BUILD = re(EX_BUILD)

// ## Full Version String
// A main version, followed optionally by a pre-release version and
// build metadata.
const EX_FULL = '(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-((?:0|[1-9]\\d*|\\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\\.(?:0|[1-9]\\d*|\\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\\+([0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*))?'
const FULL = re(`^${EX_FULL}$`)

// ## Operator and comparator
// A primitive comparator: an optional operator and a full version, or "" for
// "any version".
const EX_GTLT = '((?:<|>)?=?)'
const EX_COMPARATOR = `^${EX_GTLT}\\s*(${EX_FULL})$|^$`
const COMPARATOR = re(EX_COMPARATOR)

// ## Partial (range grammar)
// `<xr> [ "." <xr> [ "." <xr> <qualifier>? ] ]` from RANGE.bnf, anchored at
// both ends: one to three parts, each a numeric identifier or a wildcard
// (`x`, `X`, `*`), with a pre-release and/or build only after the third.
// Nothing may come before or after it, so `v1.2`, `=1.2` and `1.2.3.4` are
// not partials. A range is parsed token by token against this, and a token
// that does not match makes the whole range invalid.
const EX_XRANGEIDENTIFIER = `${EX_NUMERICIDENTIFIER}|x|X|\\*`
const EX_PARTIAL = `^(${EX_XRANGEIDENTIFIER})(?:\\.(${EX_XRANGEIDENTIFIER})(?:\\.(${EX_XRANGEIDENTIFIER})${EX_PRERELEASE}?${EX_BUILD}?)?)?$`
const PARTIAL = re(EX_PARTIAL)

// ## Pre-release wildcards (range grammar only)
// A pre-release admits versions into a range as a *channel* — a prefix filter
// scoped to a comparator's [major, minor, patch] tuple, mirroring build
// channels. Two explicit wildcards opt in to pre-releases without a global flag:
//
//   `*-*`        universal channel — any pre-release on any tuple (the in-range
//                equivalent of the old include-prereleases toggle / pip --pre).
//   `X.Y.Z-*`    empty-prefix channel — any pre-release of that one tuple; also
//                valid after `^` or `~` (`^1.0.0-*`, `~1.2.3-*`).
//
// These are matched before desugaring and rewritten to numeric `-0` bounds, so
// `*` never reaches a Version — versions themselves stay wildcard-free.
const EX_STARPRE = '^\\*-\\*$'
const STARPRE = re(EX_STARPRE)
const EX_TUPLEPRE = '^([\\^~]|<=|>=|<|>|=)?(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)-\\*$'
const TUPLEPRE = re(EX_TUPLEPRE)

export {
  re,
  MAX_LENGTH,
  MAX_SAFE_INTEGER,
  WHITESPACE,
  NUMERIC,
  LETTERDASHNUMBER,
  NUMERICIDENTIFIER,
  NONNUMERICIDENTIFIER,
  MAINVERSION,
  PRERELEASEIDENTIFIER,
  PRERELEASE,
  BUILDIDENTIFIER,
  BUILD,
  FULL,
  COMPARATOR,
  PARTIAL,
  STARPRE,
  TUPLEPRE
}
