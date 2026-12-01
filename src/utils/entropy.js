import { getActiveCharset } from './crypto'

export function charsetSize(pw) {
  let n = 0
  if (/[a-z]/.test(pw)) n += 26
  if (/[A-Z]/.test(pw)) n += 26
  if (/[0-9]/.test(pw)) n += 10
  if (/[^a-zA-Z0-9]/.test(pw)) n += 32
  return n
}

export function estimateEntropy(pw) {
  const n = charsetSize(pw)
  return n > 0 ? +(pw.length * Math.log2(n)).toFixed(1) : 0
}

export function estimateSpecEntropy({ length, lower, upper, digits, symbols, excludeAmbiguous }) {
  const { charset } = getActiveCharset(lower, upper, digits, symbols, excludeAmbiguous)
  if (!charset.length || length <= 0) return 0
  return +(length * Math.log2(charset.length)).toFixed(1)
}

export function estimateCrackTime(bits) {
  if (!bits || bits <= 0) return 'instantâneo'
  // 10 billion guesses / sec (modern GPU cluster baseline)
  const log10Guesses = bits * Math.LOG10E * Math.LN2
  const log10Seconds = log10Guesses - 10
  if (log10Seconds < 0) return 'instantâneo'
  const seconds = Math.pow(10, Math.min(log10Seconds, 30))
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} seg`
  const minutes = seconds / 60
  if (minutes < 60) return `${Math.round(minutes)} min`
  const hours = minutes / 60
  if (hours < 24) return `${Math.round(hours)} h`
  const days = hours / 24
  if (days < 365) return `${Math.round(days)} dias`
  const years = days / 365.25
  if (years < 100) return `${Math.round(years)} anos`
  if (years < 1000) return `${Math.round(years / 100)} séculos`
  if (years < 1e6) return `${Math.round(years / 1000)} mil anos`
  if (years < 1e9) return `${Math.round(years / 1e6)} mi anos`
  if (years < 1e12) return `${Math.round(years / 1e9)} bi anos`
  return '> idade do universo'
}

export const BAR_COLORS = {
  'lvl-very-weak': '#a61b34',
  'lvl-weak': '#d97706',
  'lvl-moderate': '#ca8a04',
  'lvl-strong': '#046c4e',
  'lvl-very-strong': '#0369a1',
  'lvl-excellent': '#0e7490',
}

export function entropyLevel(bits) {
  if (bits < 28) return { label: '🟥 Muito Fraca', cls: 'lvl-very-weak', pct: (bits / 28) * 12 }
  if (bits < 36) return { label: '🟧 Fraca', cls: 'lvl-weak', pct: 12 + ((bits - 28) / 8) * 12 }
  if (bits < 60) return { label: '🟨 Moderada', cls: 'lvl-moderate', pct: 24 + ((bits - 36) / 24) * 22 }
  if (bits < 80) return { label: '🟩 Forte', cls: 'lvl-strong', pct: 46 + ((bits - 60) / 20) * 20 }
  if (bits < 100) return { label: '🟦 Muito Forte', cls: 'lvl-very-strong', pct: 66 + ((bits - 80) / 20) * 20 }
  return { label: '🟪 Excelente', cls: 'lvl-excellent', pct: Math.min(100, 86 + ((bits - 100) / 50) * 14) }
}
