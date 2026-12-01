import { LOWER, UPPER, DIGITS, SYMBOLS } from './constants'

const AMBIGUOUS_RE = /[0O1lI|]/g

function stripAmbiguous(str) {
  return str.replace(AMBIGUOUS_RE, '')
}

function randomIntBelow(max) {
  if (max <= 1) return 0
  const range = 0x100000000
  const limit = Math.floor(range / max) * max
  const buf = new Uint32Array(1)
  let val
  do {
    crypto.getRandomValues(buf)
    val = buf[0]
  } while (val >= limit)
  return val % max
}

/**
 * Unbiased CSPRNG string generation using rejection sampling.
 */
export function secureRand(charset, length) {
  if (!charset || length <= 0) return ''
  let out = ''
  const len = charset.length
  for (let i = 0; i < length; i++) {
    out += charset[randomIntBelow(len)]
  }
  return out
}

export function getActiveCharset(lower, upper, digits, symbols, excludeAmbiguous = false) {
  const groups = []
  if (lower) groups.push(excludeAmbiguous ? stripAmbiguous(LOWER) : LOWER)
  if (upper) groups.push(excludeAmbiguous ? stripAmbiguous(UPPER) : UPPER)
  if (digits) groups.push(excludeAmbiguous ? stripAmbiguous(DIGITS) : DIGITS)
  if (symbols) groups.push(excludeAmbiguous ? stripAmbiguous(SYMBOLS) : SYMBOLS)
  const filtered = groups.filter((g) => g.length > 0)
  if (filtered.length === 0) {
    const fallback = (excludeAmbiguous ? stripAmbiguous(LOWER + DIGITS) : LOWER + DIGITS) || LOWER
    return { groups: [fallback], charset: fallback }
  }
  return { groups: filtered, charset: filtered.join('') }
}

export function generatePassword(length, lower, upper, digits, symbols, excludeAmbiguous = false) {
  const { groups, charset } = getActiveCharset(lower, upper, digits, symbols, excludeAmbiguous)
  const required = groups.map((g) => secureRand(g, 1))
  const rest = secureRand(charset, Math.max(0, length - required.length))
  const a = (required.join('') + rest).split('')

  // Fisher-Yates shuffle with unbiased rejection sampling
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomIntBelow(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a.join('')
}
