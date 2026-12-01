/**
 * Renderizador vetorial SVG de QR Codes altamente customizáveis,
 * construtores de formatos de conteúdo, presets visuais, logos SVG,
 * avaliação de contraste WCAG e exportação em PNG e HTML de alta qualidade.
 */

export const QR_CONTENT_FORMATS = [
  { id: 'url', label: '🌐 URL / Link' },
  { id: 'text', label: '📝 Texto Livre' },
  { id: 'wifi', label: '📶 Wi-Fi' },
  { id: 'vcard', label: '🪪 vCard' },
  { id: 'email', label: '✉️ E-mail' },
  { id: 'whatsapp', label: '💬 WhatsApp' },
]

export const QR_MODULE_STYLES = [
  { id: 'square', label: 'Quadrado Clássico' },
  { id: 'rounded', label: 'Arredondado' },
  { id: 'dots', label: 'Pontos Circulares' },
  { id: 'liquid', label: 'Fluido Conectado' },
  { id: 'classy', label: 'Pétala / Clássico' },
  { id: 'diamond', label: 'Diamante' },
]

export const QR_FINDER_OUTER_STYLES = [
  { id: 'square', label: 'Quadrado' },
  { id: 'rounded', label: 'Arredondado' },
  { id: 'circle', label: 'Circular' },
  { id: 'leaf', label: 'Folha Direcional' },
  { id: 'octagon', label: 'Octogonal' },
]

export const QR_FINDER_INNER_STYLES = [
  { id: 'square', label: 'Quadrado' },
  { id: 'rounded', label: 'Arredondado' },
  { id: 'circle', label: 'Circular' },
  { id: 'leaf', label: 'Folha' },
  { id: 'diamond', label: 'Diamante' },
]

export const QR_ALIGNMENT_STYLES = [
  { id: 'inherit', label: 'Seguir Localização' },
  { id: 'square', label: 'Quadrado' },
  { id: 'rounded', label: 'Arredondado' },
  { id: 'circle', label: 'Circular' },
  { id: 'octagon', label: 'Octogonal' },
]

export const QR_LOGO_BG_SHAPES = [
  { id: 'rounded', label: 'Placa Arredondada' },
  { id: 'circle', label: 'Placa Circular' },
  { id: 'square', label: 'Placa Quadrada' },
  { id: 'none', label: 'Sem Placa' },
]

export const DEFAULT_QR_STYLE = {
  // Geometria
  moduleStyle: 'rounded',
  moduleScale: 92,
  finderOuterStyle: 'rounded',
  finderInnerStyle: 'rounded',
  alignmentStyle: 'rounded',
  quietZone: 3,
  bgBorderRadius: 12,

  // Fundo
  bgType: 'solid', // 'solid' | 'linear' | 'radial' | 'transparent'
  bgColor1: '#ffffff',
  bgColor2: '#e2e8f0',
  bgAngle: 135,

  // Módulos menores (dados)
  dataFillType: 'solid', // 'solid' | 'linear' | 'radial'
  dataColor1: '#0f172a',
  dataColor2: '#4f46e5',
  dataAngle: 135,

  // Quadrados de localização (7x7 e 3x3)
  customFinderColors: true,
  finderOuterColor: '#0f172a',
  finderInnerColor: '#4f46e5',
  finderPerCorner: false,
  finderColorTL: '#0f172a',
  finderColorTR: '#4f46e5',
  finderColorBL: '#0284c7',

  // Quadrados menores de alinhamento (5x5 e 1x1)
  customAlignmentColors: true,
  alignmentOuterColor: '#0f172a',
  alignmentInnerColor: '#4f46e5',

  // Linha pontilhada de timing (1x1)
  customTimingColor: false,
  timingColor: '#0284c7',

  // Logo central
  logoId: 'none',
  logoDataUrl: '',
  logoName: '',
  logoSize: 22, // % da matriz do QR
  logoPadding: 0.75, // em módulos
  logoBgShape: 'rounded',
  logoBgColor: '#ffffff',
  logoExcavate: true,
}

export const QR_STYLE_PRESETS = [
  {
    id: 'classic',
    name: 'Clássico P&B',
    preview: ['#ffffff', '#000000', '#000000'],
    style: {
      moduleStyle: 'square',
      moduleScale: 100,
      finderOuterStyle: 'square',
      finderInnerStyle: 'square',
      alignmentStyle: 'square',
      bgBorderRadius: 0,
      bgType: 'solid',
      bgColor1: '#ffffff',
      bgColor2: '#ffffff',
      dataFillType: 'solid',
      dataColor1: '#000000',
      dataColor2: '#000000',
      customFinderColors: false,
      finderPerCorner: false,
      customAlignmentColors: false,
      customTimingColor: false,
      logoBgColor: '#ffffff',
    },
  },
  {
    id: 'devswiss',
    name: 'DevSwiss Cyber',
    preview: ['#0f172a', '#7b7dea', '#00aaff'],
    style: {
      moduleStyle: 'rounded',
      moduleScale: 92,
      finderOuterStyle: 'leaf',
      finderInnerStyle: 'circle',
      alignmentStyle: 'rounded',
      bgBorderRadius: 14,
      bgType: 'linear',
      bgColor1: '#0a0c10',
      bgColor2: '#171c2b',
      bgAngle: 135,
      dataFillType: 'linear',
      dataColor1: '#7b7dea',
      dataColor2: '#00aaff',
      dataAngle: 45,
      customFinderColors: true,
      finderOuterColor: '#00aaff',
      finderInnerColor: '#06d6a0',
      finderPerCorner: false,
      customAlignmentColors: true,
      alignmentOuterColor: '#7b7dea',
      alignmentInnerColor: '#06d6a0',
      customTimingColor: false,
      logoBgColor: '#111318',
    },
  },
  {
    id: 'ocean',
    name: 'Oceano Fluido',
    preview: ['#f0f9ff', '#0369a1', '#06b6d4'],
    style: {
      moduleStyle: 'liquid',
      moduleScale: 100,
      finderOuterStyle: 'rounded',
      finderInnerStyle: 'circle',
      alignmentStyle: 'circle',
      bgBorderRadius: 16,
      bgType: 'linear',
      bgColor1: '#ffffff',
      bgColor2: '#e0f2fe',
      bgAngle: 160,
      dataFillType: 'linear',
      dataColor1: '#0c4a6e',
      dataColor2: '#0284c7',
      dataAngle: 135,
      customFinderColors: true,
      finderOuterColor: '#0369a1',
      finderInnerColor: '#06b6d4',
      finderPerCorner: false,
      customAlignmentColors: true,
      alignmentOuterColor: '#0284c7',
      alignmentInnerColor: '#0c4a6e',
      customTimingColor: false,
      logoBgColor: '#ffffff',
    },
  },
  {
    id: 'ruby',
    name: 'Rubi & Âmbar',
    preview: ['#fff7ed', '#be123c', '#f59e0b'],
    style: {
      moduleStyle: 'classy',
      moduleScale: 94,
      finderOuterStyle: 'leaf',
      finderInnerStyle: 'diamond',
      alignmentStyle: 'octagon',
      bgBorderRadius: 14,
      bgType: 'radial',
      bgColor1: '#ffffff',
      bgColor2: '#ffedd5',
      dataFillType: 'linear',
      dataColor1: '#881337',
      dataColor2: '#e11d48',
      dataAngle: 120,
      customFinderColors: true,
      finderOuterColor: '#be123c',
      finderInnerColor: '#d97706',
      finderPerCorner: false,
      customAlignmentColors: true,
      alignmentOuterColor: '#9f1239',
      alignmentInnerColor: '#d97706',
      customTimingColor: false,
      logoBgColor: '#ffffff',
    },
  },
  {
    id: 'minimal-dots',
    name: 'Minimal Dots',
    preview: ['#f8fafc', '#1e293b', '#10b981'],
    style: {
      moduleStyle: 'dots',
      moduleScale: 86,
      finderOuterStyle: 'circle',
      finderInnerStyle: 'circle',
      alignmentStyle: 'circle',
      bgBorderRadius: 18,
      bgType: 'solid',
      bgColor1: '#f8fafc',
      bgColor2: '#f8fafc',
      dataFillType: 'solid',
      dataColor1: '#1e293b',
      dataColor2: '#1e293b',
      customFinderColors: true,
      finderOuterColor: '#0f172a',
      finderInnerColor: '#059669',
      finderPerCorner: false,
      customAlignmentColors: true,
      alignmentOuterColor: '#059669',
      alignmentInnerColor: '#0f172a',
      customTimingColor: false,
      logoBgColor: '#ffffff',
    },
  },
  {
    id: 'emerald-dark',
    name: 'Neon Matrix',
    preview: ['#07110d', '#06d6a0', '#b5e48c'],
    style: {
      moduleStyle: 'diamond',
      moduleScale: 92,
      finderOuterStyle: 'octagon',
      finderInnerStyle: 'diamond',
      alignmentStyle: 'octagon',
      bgBorderRadius: 12,
      bgType: 'radial',
      bgColor1: '#0d1b16',
      bgColor2: '#050a08',
      dataFillType: 'linear',
      dataColor1: '#06d6a0',
      dataColor2: '#b5e48c',
      dataAngle: 90,
      customFinderColors: true,
      finderOuterColor: '#06d6a0',
      finderInnerColor: '#b5e48c',
      finderPerCorner: false,
      customAlignmentColors: true,
      alignmentOuterColor: '#34d399',
      alignmentInnerColor: '#b5e48c',
      customTimingColor: true,
      timingColor: '#10b981',
      logoBgColor: '#0a1410',
    },
  },
]

export const QR_BG_GRADIENT_SWATCHES = [
  { label: 'Branco Puro', type: 'solid', c1: '#ffffff', c2: '#ffffff', angle: 135 },
  { label: 'Gelo Suave', type: 'linear', c1: '#ffffff', c2: '#e2e8f0', angle: 135 },
  { label: 'Céu Claro', type: 'linear', c1: '#f0f9ff', c2: '#bae6fd', angle: 145 },
  { label: 'Menta Suave', type: 'linear', c1: '#ecfdf5', c2: '#a7f3d0', angle: 135 },
  { label: 'Lavanda', type: 'linear', c1: '#f5f3ff', c2: '#ddd6fe', angle: 135 },
  { label: 'DevSwiss Dark', type: 'linear', c1: '#0a0c10', c2: '#1a2033', angle: 135 },
]

export const QR_BUILTIN_LOGOS = [
  { id: 'none', label: 'Sem Logo', svg: '' },
  {
    id: 'devswiss',
    label: 'DevSwiss',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
      <defs>
        <linearGradient id="dsg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#7b7dea"/>
          <stop offset="100%" stop-color="#00aaff"/>
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="112" height="112" rx="28" fill="url(#dsg)"/>
      <path d="M46 42L26 64l20 22M82 42l20 22-20 22M70 36L58 92" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'link',
    label: 'Link / URL',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
      <circle cx="64" cy="64" r="56" fill="#2563eb"/>
      <path d="M54 74a18 18 0 0 0 25 0l12-12a18 18 0 0 0-25-25l-6 6" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round"/>
      <path d="M74 54a18 18 0 0 0-25 0L37 66a18 18 0 0 0 25 25l6-6" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'wifi',
    label: 'Wi-Fi',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
      <rect x="8" y="8" width="112" height="112" rx="28" fill="#0284c7"/>
      <path d="M26 52a54 54 0 0 1 76 0M40 68a34 34 0 0 1 48 0M54 84a14 14 0 0 1 20 0" fill="none" stroke="#ffffff" stroke-width="9" stroke-linecap="round"/>
      <circle cx="64" cy="96" r="7" fill="#ffffff"/>
    </svg>`,
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
      <circle cx="64" cy="64" r="56" fill="#16a34a"/>
      <path d="M64 28a34 34 0 0 0-29 52l-4 18 19-4a34 34 0 1 0 14-66Z" fill="none" stroke="#ffffff" stroke-width="8" stroke-linejoin="round"/>
      <path d="M51 49c2-2 5-2 6 1l3 7c1 2 0 4-1 5l-3 3a23 23 0 0 0 12 12l3-3c1-1 3-2 5-1l7 3c3 1 3 4 1 6-4 5-12 6-19 2-9-5-16-12-21-21-4-7-3-15 2-19Z" fill="#ffffff"/>
    </svg>`,
  },
  {
    id: 'github',
    label: 'Git / Code',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
      <circle cx="64" cy="64" r="56" fill="#0f172a"/>
      <circle cx="44" cy="40" r="9" fill="none" stroke="#38bdf8" stroke-width="7"/>
      <circle cx="44" cy="88" r="9" fill="none" stroke="#38bdf8" stroke-width="7"/>
      <circle cx="84" cy="56" r="9" fill="none" stroke="#06d6a0" stroke-width="7"/>
      <path d="M44 49v30M53 42c16 0 31 0 31 5" fill="none" stroke="#ffffff" stroke-width="7" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'mail',
    label: 'E-mail',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
      <rect x="8" y="8" width="112" height="112" rx="28" fill="#6366f1"/>
      <rect x="26" y="38" width="76" height="52" rx="8" fill="none" stroke="#ffffff" stroke-width="8"/>
      <path d="M28 42l36 28 36-28" fill="none" stroke="#ffffff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
]

function escapeWifiField(val) {
  return String(val ?? '').replace(/([\\;,:"])/g, '\\$1')
}

function escapeVcardField(val) {
  return String(val ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

export function buildQrPayload(format, fields) {
  switch (format) {
    case 'url': {
      const raw = (fields.url || '').trim()
      return raw || 'https://github.com'
    }
    case 'text': {
      return fields.text ?? ''
    }
    case 'wifi': {
      const auth = fields.wifiAuth || 'WPA'
      const ssid = escapeWifiField(fields.wifiSsid || '')
      const pass = auth === 'nopass' ? '' : escapeWifiField(fields.wifiPassword || '')
      const hidden = fields.wifiHidden ? 'true' : 'false'
      return `WIFI:T:${auth};S:${ssid};P:${pass};H:${hidden};;`
    }
    case 'vcard': {
      const first = (fields.vcardFirstName || '').trim()
      const last = (fields.vcardLastName || '').trim()
      const full = `${first} ${last}`.trim() || 'Contato'
      const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `N:${escapeVcardField(last)};${escapeVcardField(first)};;;`,
        `FN:${escapeVcardField(full)}`,
      ]
      if (fields.vcardOrg) lines.push(`ORG:${escapeVcardField(fields.vcardOrg)}`)
      if (fields.vcardTitle) lines.push(`TITLE:${escapeVcardField(fields.vcardTitle)}`)
      if (fields.vcardPhone) lines.push(`TEL;TYPE=CELL:${fields.vcardPhone.trim()}`)
      if (fields.vcardEmail) lines.push(`EMAIL:${fields.vcardEmail.trim()}`)
      if (fields.vcardUrl) lines.push(`URL:${fields.vcardUrl.trim()}`)
      lines.push('END:VCARD')
      return lines.join('\n')
    }
    case 'email': {
      const to = (fields.emailTo || '').trim()
      const params = []
      if (fields.emailSubject) params.push(`subject=${encodeURIComponent(fields.emailSubject)}`)
      if (fields.emailBody) params.push(`body=${encodeURIComponent(fields.emailBody)}`)
      return `mailto:${to}${params.length ? '?' + params.join('&') : ''}`
    }
    case 'whatsapp': {
      const phone = String(fields.whatsappPhone || '').replace(/\D/g, '')
      const msg = (fields.whatsappMessage || '').trim()
      return `https://wa.me/${phone}${msg ? '?text=' + encodeURIComponent(msg) : ''}`
    }
    default:
      return ''
  }
}

export function svgMarkupToDataUrl(svgString) {
  const trimmed = String(svgString || '').trim()
  if (!trimmed || !/<svg[\s>]/i.test(trimmed)) {
    throw new Error('Código SVG inválido: tag <svg> não encontrada.')
  }

  let normalized = trimmed
  // Garante xmlns
  if (!/xmlns\s*=/i.test(normalized)) {
    normalized = normalized.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  }
  // Garante width e height numéricos para compatibilidade cross-browser no canvas
  normalized = normalized.replace(/<svg\b([^>]*)>/i, (_, attrs) => {
    let nextAttrs = attrs
    if (!/\bwidth\s*=/i.test(nextAttrs)) nextAttrs += ' width="512"'
    if (!/\bheight\s*=/i.test(nextAttrs)) nextAttrs += ' height="512"'
    return `<svg${nextAttrs}>`
  })

  const bytes = new TextEncoder().encode(normalized)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

export function getBuiltinLogoDataUrl(logoId) {
  const item = QR_BUILTIN_LOGOS.find((l) => l.id === logoId)
  if (!item || !item.svg) return ''
  return svgMarkupToDataUrl(item.svg)
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function parseHexColor(hex) {
  const clean = String(hex || '').replace('#', '').trim()
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    }
  }
  if (clean.length === 6) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    }
  }
  return { r: 255, g: 255, b: 255 }
}

function relativeLuminance(hex) {
  const { r, g, b } = parseHexColor(hex)
  const toLinear = (c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA)
  const l2 = relativeLuminance(hexB)
  const hi = Math.max(l1, l2)
  const lo = Math.min(l1, l2)
  return (hi + 0.05) / (lo + 0.05)
}

export function getContrastAssessment(style) {
  if (style.bgType === 'transparent') {
    return {
      ratio: null,
      level: 'warn',
      message: 'Fundo transparente: garanta contraste ao aplicar sobre fundos externos.',
    }
  }

  const fgColors = [style.dataColor1]
  if (style.dataFillType !== 'solid') fgColors.push(style.dataColor2)
  if (style.customFinderColors) {
    if (style.finderPerCorner) {
      fgColors.push(style.finderColorTL, style.finderColorTR, style.finderColorBL, style.finderInnerColor)
    } else {
      fgColors.push(style.finderOuterColor, style.finderInnerColor)
    }
  }
  if (style.customAlignmentColors) {
    fgColors.push(style.alignmentOuterColor, style.alignmentInnerColor)
  }

  const bgColors = [style.bgColor1]
  if (style.bgType !== 'solid') bgColors.push(style.bgColor2)

  let minRatio = Infinity
  for (const fg of fgColors) {
    for (const bg of bgColors) {
      minRatio = Math.min(minRatio, contrastRatio(fg, bg))
    }
  }

  const rounded = Number(minRatio.toFixed(1))
  if (minRatio >= 4.5) {
    return {
      ratio: rounded,
      level: 'ok',
      message: `Contraste excelente (${rounded}:1) · Leitura rápida`,
    }
  }
  if (minRatio >= 2.8) {
    return {
      ratio: rounded,
      level: 'warn',
      message: `Contraste moderado (${rounded}:1) · Teste com a câmera`,
    }
  }
  return {
    ratio: rounded,
    level: 'low',
    message: `Contraste baixo (${rounded}:1) · Risco de falha na leitura`,
  }
}

function fmt(n) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '')
}

function roundedRectPath(x, y, w, h, radii, ccw = false) {
  const [rawTL, rawTR, rawBR, rawBL] = Array.isArray(radii)
    ? radii
    : [radii, radii, radii, radii]
  const maxR = Math.min(w, h) / 2
  const rTL = Math.max(0, Math.min(maxR, rawTL))
  const rTR = Math.max(0, Math.min(maxR, rawTR))
  const rBR = Math.max(0, Math.min(maxR, rawBR))
  const rBL = Math.max(0, Math.min(maxR, rawBL))

  if (!ccw) {
    return [
      `M${fmt(x + rTL)},${fmt(y)}`,
      `H${fmt(x + w - rTR)}`,
      rTR > 0 ? `A${fmt(rTR)},${fmt(rTR)} 0 0 1 ${fmt(x + w)},${fmt(y + rTR)}` : '',
      `V${fmt(y + h - rBR)}`,
      rBR > 0 ? `A${fmt(rBR)},${fmt(rBR)} 0 0 1 ${fmt(x + w - rBR)},${fmt(y + h)}` : '',
      `H${fmt(x + rBL)}`,
      rBL > 0 ? `A${fmt(rBL)},${fmt(rBL)} 0 0 1 ${fmt(x)},${fmt(y + h - rBL)}` : '',
      `V${fmt(y + rTL)}`,
      rTL > 0 ? `A${fmt(rTL)},${fmt(rTL)} 0 0 1 ${fmt(x + rTL)},${fmt(y)}` : '',
      'Z',
    ].join('')
  }

  // Sentido anti-horário para recorte seguro mesmo sem evenodd
  return [
    `M${fmt(x + rTL)},${fmt(y)}`,
    rTL > 0 ? `A${fmt(rTL)},${fmt(rTL)} 0 0 0 ${fmt(x)},${fmt(y + rTL)}` : '',
    `V${fmt(y + h - rBL)}`,
    rBL > 0 ? `A${fmt(rBL)},${fmt(rBL)} 0 0 0 ${fmt(x + rBL)},${fmt(y + h)}` : '',
    `H${fmt(x + w - rBR)}`,
    rBR > 0 ? `A${fmt(rBR)},${fmt(rBR)} 0 0 0 ${fmt(x + w)},${fmt(y + h - rBR)}` : '',
    `V${fmt(y + rTR)}`,
    rTR > 0 ? `A${fmt(rTR)},${fmt(rTR)} 0 0 0 ${fmt(x + w - rTR)},${fmt(y)}` : '',
    'Z',
  ].join('')
}

function chamferRectPath(x, y, w, h, chamfer) {
  const c = Math.max(0, Math.min(Math.min(w, h) / 2, chamfer))
  return [
    `M${fmt(x + c)},${fmt(y)}`,
    `L${fmt(x + w - c)},${fmt(y)}`,
    `L${fmt(x + w)},${fmt(y + c)}`,
    `L${fmt(x + w)},${fmt(y + h - c)}`,
    `L${fmt(x + w - c)},${fmt(y + h)}`,
    `L${fmt(x + c)},${fmt(y + h)}`,
    `L${fmt(x)},${fmt(y + h - c)}`,
    `L${fmt(x)},${fmt(y + c)}`,
    'Z',
  ].join('')
}

function circlePath(cx, cy, r) {
  return `M${fmt(cx - r)},${fmt(cy)}A${fmt(r)},${fmt(r)} 0 1 0 ${fmt(cx + r)},${fmt(cy)}A${fmt(r)},${fmt(r)} 0 1 0 ${fmt(cx - r)},${fmt(cy)}Z`
}

function diamondPath(cx, cy, r) {
  return `M${fmt(cx)},${fmt(cy - r)}L${fmt(cx + r)},${fmt(cy)}L${fmt(cx)},${fmt(cy + r)}L${fmt(cx - r)},${fmt(cy)}Z`
}

function buildRingShapePath(x, y, size, holeInset, shapeStyle, corner = 'tl') {
  const ix = x + holeInset
  const iy = y + holeInset
  const is = size - holeInset * 2
  const cx = x + size / 2
  const cy = y + size / 2

  switch (shapeStyle) {
    case 'circle': {
      return `${circlePath(cx, cy, size / 2)}${circlePath(cx, cy, is / 2)}`
    }
    case 'rounded': {
      const rOut = size * 0.28
      const rIn = Math.max(0, rOut - holeInset * 0.8)
      return `${roundedRectPath(x, y, size, size, rOut)}${roundedRectPath(ix, iy, is, is, rIn, true)}`
    }
    case 'leaf': {
      const r = size * 0.36
      const rIn = Math.max(0, r - holeInset * 0.75)
      let outRadii = [0, r, 0, r]
      let inRadii = [0, rIn, 0, rIn]
      if (corner === 'tl') {
        outRadii = [0, r, r, r]
        inRadii = [0, rIn, rIn, rIn]
      } else if (corner === 'tr') {
        outRadii = [r, 0, r, r]
        inRadii = [rIn, 0, rIn, rIn]
      } else if (corner === 'bl') {
        outRadii = [r, r, r, 0]
        inRadii = [rIn, rIn, rIn, 0]
      }
      return `${roundedRectPath(x, y, size, size, outRadii)}${roundedRectPath(ix, iy, is, is, inRadii, true)}`
    }
    case 'octagon': {
      const cOut = size * 0.22
      const cIn = is * 0.22
      return `${chamferRectPath(x, y, size, size, cOut)}${chamferRectPath(ix, iy, is, is, cIn)}`
    }
    case 'square':
    default:
      return `${roundedRectPath(x, y, size, size, 0)}${roundedRectPath(ix, iy, is, is, 0, true)}`
  }
}

function buildEyeShapePath(x, y, size, eyeStyle, corner = 'tl') {
  const cx = x + size / 2
  const cy = y + size / 2
  switch (eyeStyle) {
    case 'circle':
      return circlePath(cx, cy, size / 2)
    case 'rounded':
      return roundedRectPath(x, y, size, size, size * 0.28)
    case 'leaf': {
      const r = size * 0.42
      if (corner === 'tl') return roundedRectPath(x, y, size, size, [0, r, r, r])
      if (corner === 'tr') return roundedRectPath(x, y, size, size, [r, 0, r, r])
      if (corner === 'bl') return roundedRectPath(x, y, size, size, [r, r, r, 0])
      return roundedRectPath(x, y, size, size, [0, r, 0, r])
    }
    case 'diamond':
      return diamondPath(cx, cy, size * 0.54)
    case 'square':
    default:
      return roundedRectPath(x, y, size, size, 0)
  }
}

function buildLinearGradientDef(id, x0, y0, size, angleDeg, color1, color2) {
  const rad = ((Number(angleDeg) || 0) - 90) * (Math.PI / 180)
  const cx = x0 + size / 2
  const cy = y0 + size / 2
  const half = size / 2
  const dx = Math.cos(rad) * half
  const dy = Math.sin(rad) * half
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(cx - dx)}" y1="${fmt(cy - dy)}" x2="${fmt(cx + dx)}" y2="${fmt(cy + dy)}"><stop offset="0%" stop-color="${escapeXml(color1)}"/><stop offset="100%" stop-color="${escapeXml(color2)}"/></linearGradient>`
}

function buildRadialGradientDef(id, x0, y0, size, color1, color2) {
  const cx = x0 + size / 2
  const cy = y0 + size / 2
  const r = size * 0.68
  return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}"><stop offset="0%" stop-color="${escapeXml(color1)}"/><stop offset="100%" stop-color="${escapeXml(color2)}"/></radialGradient>`
}

export function buildQrSvgMarkup(qr, style, { includeLogoImage = true, sizePx = null } = {}) {
  const U = 100
  const quiet = Math.max(0, Math.min(8, Number(style.quietZone) || 0))
  const totalUnits = qr.size + quiet * 2
  const vbSize = totalUnits * U
  const matrixOrigin = quiet * U
  const matrixSpan = qr.size * U

  const defs = []

  // Fundo
  let bgFill = ''
  if (style.bgType === 'solid') {
    bgFill = escapeXml(style.bgColor1)
  } else if (style.bgType === 'linear') {
    defs.push(buildLinearGradientDef('qr-bg-grad', 0, 0, vbSize, style.bgAngle, style.bgColor1, style.bgColor2))
    bgFill = 'url(#qr-bg-grad)'
  } else if (style.bgType === 'radial') {
    defs.push(buildRadialGradientDef('qr-bg-grad', 0, 0, vbSize, style.bgColor1, style.bgColor2))
    bgFill = 'url(#qr-bg-grad)'
  }

  // Preenchimento dos módulos de dados
  let dataFill = escapeXml(style.dataColor1)
  if (style.dataFillType === 'linear') {
    defs.push(
      buildLinearGradientDef(
        'qr-data-grad',
        matrixOrigin,
        matrixOrigin,
        matrixSpan,
        style.dataAngle,
        style.dataColor1,
        style.dataColor2
      )
    )
    dataFill = 'url(#qr-data-grad)'
  } else if (style.dataFillType === 'radial') {
    defs.push(
      buildRadialGradientDef(
        'qr-data-grad',
        matrixOrigin,
        matrixOrigin,
        matrixSpan,
        style.dataColor1,
        style.dataColor2
      )
    )
    dataFill = 'url(#qr-data-grad)'
  }

  // Zona da logo central e cálculo de escavação
  const hasLogo = Boolean(style.logoDataUrl)
  const logoRatio = Math.max(0.1, Math.min(0.32, (Number(style.logoSize) || 22) / 100))
  const logoBoxUnits = hasLogo ? qr.size * logoRatio * U : 0
  const logoCenter = vbSize / 2
  const logoPadUnits = hasLogo ? Math.max(0, Number(style.logoPadding) || 0) * U : 0
  const excavateHalfUnits = logoBoxUnits / 2 + logoPadUnits

  const logoLeftMod = quiet + (qr.size - qr.size * logoRatio) / 2 - (Number(style.logoPadding) || 0)
  const logoRightMod = quiet + (qr.size + qr.size * logoRatio) / 2 + (Number(style.logoPadding) || 0)
  const excavateMinX = logoLeftMod - quiet
  const excavateMaxX = logoRightMod - quiet

  const isModuleExcavated = (x, y, role) => {
    if (!hasLogo || !style.logoExcavate) return false
    if (role === 'format' || role === 'version' || role === 'dark-module') return false
    const cx = x + 0.5
    const cy = y + 0.5
    return (
      cx >= excavateMinX &&
      cx <= excavateMaxX &&
      cy >= excavateMinX &&
      cy <= excavateMaxX
    )
  }

  const isAlignmentExcavated = (ax, ay) => {
    if (!hasLogo || !style.logoExcavate) return false
    const minX = ax - 2
    const maxX = ax + 3
    const minY = ay - 2
    const maxY = ay + 3
    return (
      maxX > excavateMinX &&
      minX < excavateMaxX &&
      maxY > excavateMinX &&
      minY < excavateMaxX
    )
  }

  // Pré-computar grade booleana de módulos menores visíveis (1x1) para o modo 'liquid'
  const N = qr.size
  const minorGrid = Array.from({ length: N }, () => new Uint8Array(N))
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (!qr.modules[y][x]) continue
      const role = qr.roles[y][x]
      const isMinor =
        role === 'data' ||
        role === 'timing' ||
        role === 'dark-module' ||
        role === 'format' ||
        role === 'version'
      if (!isMinor) continue
      if (isModuleExcavated(x, y, role)) continue
      minorGrid[y][x] = 1
    }
  }

  const scaleFactor = Math.max(0.55, Math.min(1, (Number(style.moduleScale) || 92) / 100))
  const dataParts = []
  const timingParts = []

  const hasDarkMinorAt = (x, y) => {
    if (x < 0 || y < 0 || x >= N || y >= N) return false
    return minorGrid[y][x] === 1
  }

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (!minorGrid[y][x]) continue
      const role = qr.roles[y][x]
      const mx = (quiet + x) * U
      const my = (quiet + y) * U
      let d = ''

      if (style.moduleStyle === 'liquid') {
        const w = 100.6
        const ox = mx - 0.3
        const oy = my - 0.3
        const up = hasDarkMinorAt(x, y - 1)
        const down = hasDarkMinorAt(x, y + 1)
        const left = hasDarkMinorAt(x - 1, y)
        const right = hasDarkMinorAt(x + 1, y)
        const r = 46
        const rTL = !up && !left ? r : 0
        const rTR = !up && !right ? r : 0
        const rBR = !down && !right ? r : 0
        const rBL = !down && !left ? r : 0
        d = roundedRectPath(ox, oy, w, w, [rTL, rTR, rBR, rBL])
      } else if (style.moduleStyle === 'dots') {
        const radius = U * 0.48 * scaleFactor
        d = circlePath(mx + U / 2, my + U / 2, radius)
      } else if (style.moduleStyle === 'diamond') {
        const halfDiag = U * 0.54 * scaleFactor
        d = diamondPath(mx + U / 2, my + U / 2, halfDiag)
      } else if (style.moduleStyle === 'classy') {
        const w = scaleFactor >= 0.99 ? 100.5 : U * scaleFactor
        const pad = (U - w) / 2
        const r = w * 0.44
        d = roundedRectPath(mx + pad, my + pad, w, w, [r, 0, r, 0])
      } else if (style.moduleStyle === 'rounded') {
        const w = U * scaleFactor
        const pad = (U - w) / 2
        d = roundedRectPath(mx + pad, my + pad, w, w, w * 0.34)
      } else {
        // square
        const w = scaleFactor >= 0.99 ? 100.6 : U * scaleFactor
        const pad = (U - w) / 2
        d = roundedRectPath(mx + pad, my + pad, w, w, 0)
      }

      if (style.customTimingColor && role === 'timing') {
        timingParts.push(d)
      } else {
        dataParts.push(d)
      }
    }
  }

  // Quadrados de Localização (Finder 7x7 + Olho 3x3)
  const finderElements = []
  for (const finder of qr.finderOrigins) {
    const fx = (quiet + finder.x) * U
    const fy = (quiet + finder.y) * U
    let outerColor = style.customFinderColors ? escapeXml(style.finderOuterColor) : dataFill
    if (style.customFinderColors && style.finderPerCorner) {
      if (finder.corner === 'tl') outerColor = escapeXml(style.finderColorTL)
      else if (finder.corner === 'tr') outerColor = escapeXml(style.finderColorTR)
      else if (finder.corner === 'bl') outerColor = escapeXml(style.finderColorBL)
    }
    const innerColor = style.customFinderColors ? escapeXml(style.finderInnerColor) : dataFill

    const outerPath = buildRingShapePath(fx, fy, 7 * U, U, style.finderOuterStyle, finder.corner)
    const innerPath = buildEyeShapePath(fx + 2 * U, fy + 2 * U, 3 * U, style.finderInnerStyle, finder.corner)

    finderElements.push(
      `<path d="${outerPath}" fill="${outerColor}" fill-rule="evenodd"/>`,
      `<path d="${innerPath}" fill="${innerColor}"/>`
    )
  }

  // Quadrados Menores de Alinhamento (5x5 + 1x1)
  const resolvedAlignStyle =
    style.alignmentStyle === 'inherit' ? style.finderOuterStyle : style.alignmentStyle
  const alignOuterColor = style.customAlignmentColors
    ? escapeXml(style.alignmentOuterColor)
    : style.customFinderColors
      ? escapeXml(style.finderOuterColor)
      : dataFill
  const alignInnerColor = style.customAlignmentColors
    ? escapeXml(style.alignmentInnerColor)
    : style.customFinderColors
      ? escapeXml(style.finderInnerColor)
      : dataFill

  const alignmentElements = []
  for (const center of qr.alignmentCenters) {
    if (isAlignmentExcavated(center.x, center.y)) continue
    const ax = (quiet + center.x - 2) * U
    const ay = (quiet + center.y - 2) * U
    const outerPath = buildRingShapePath(ax, ay, 5 * U, U, resolvedAlignStyle, 'tl')
    const innerStyle = resolvedAlignStyle === 'circle' ? 'circle' : resolvedAlignStyle === 'rounded' ? 'rounded' : 'square'
    const innerPath = buildEyeShapePath(ax + 2 * U, ay + 2 * U, U, innerStyle, 'tl')
    alignmentElements.push(
      `<path d="${outerPath}" fill="${alignOuterColor}" fill-rule="evenodd"/>`,
      `<path d="${innerPath}" fill="${alignInnerColor}"/>`
    )
  }

  // Placa e Logo Central
  const logoElements = []
  if (hasLogo) {
    const plateSize = excavateHalfUnits * 2
    const plateX = logoCenter - excavateHalfUnits
    const plateY = logoCenter - excavateHalfUnits

    if (style.logoBgShape !== 'none') {
      const plateFill = escapeXml(style.logoBgColor || '#ffffff')
      if (style.logoBgShape === 'circle') {
        logoElements.push(`<path d="${circlePath(logoCenter, logoCenter, excavateHalfUnits)}" fill="${plateFill}"/>`)
      } else if (style.logoBgShape === 'rounded') {
        logoElements.push(`<path d="${roundedRectPath(plateX, plateY, plateSize, plateSize, plateSize * 0.2)}" fill="${plateFill}"/>`)
      } else {
        logoElements.push(`<rect x="${fmt(plateX)}" y="${fmt(plateY)}" width="${fmt(plateSize)}" height="${fmt(plateSize)}" fill="${plateFill}"/>`)
      }
    }

    if (includeLogoImage) {
      const lx = logoCenter - logoBoxUnits / 2
      const ly = logoCenter - logoBoxUnits / 2
      logoElements.push(
        `<image x="${fmt(lx)}" y="${fmt(ly)}" width="${fmt(logoBoxUnits)}" height="${fmt(logoBoxUnits)}" href="${escapeXml(style.logoDataUrl)}" preserveAspectRatio="xMidYMid meet"/>`
      )
    }
  }

  const sizeAttrs = sizePx ? ` width="${sizePx}" height="${sizePx}"` : ''
  const bgRx = ((Number(style.bgBorderRadius) || 0) / 100) * (vbSize / 2)
  const bgRect =
    style.bgType !== 'transparent'
      ? `<rect x="0" y="0" width="${vbSize}" height="${vbSize}" rx="${fmt(bgRx)}" fill="${bgFill}"/>`
      : ''

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbSize} ${vbSize}"${sizeAttrs} shape-rendering="geometricPrecision">`,
    defs.length ? `<defs>${defs.join('')}</defs>` : '',
    bgRect,
    dataParts.length ? `<path d="${dataParts.join('')}" fill="${dataFill}"/>` : '',
    timingParts.length
      ? `<path d="${timingParts.join('')}" fill="${escapeXml(style.timingColor)}"/>`
      : '',
    finderElements.join(''),
    alignmentElements.join(''),
    logoElements.join(''),
    '</svg>',
  ]
    .filter(Boolean)
    .join('')
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Falha ao renderizar imagem para exportação PNG.'))
    img.src = src
  })
}

export async function exportQrPngBlob(qr, style, resolutionPx = 2048) {
  const size = Math.max(256, Math.min(4096, Number(resolutionPx) || 2048))
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Contexto 2D do navegador indisponível.')

  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  // Passada 1: renderizar estrutura vetorial completa (sem <image> interna)
  const baseSvg = buildQrSvgMarkup(qr, style, { includeLogoImage: false, sizePx: size })
  const svgBlob = new Blob([baseSvg], { type: 'image/svg+xml;charset=utf-8' })
  const svgUrl = URL.createObjectURL(svgBlob)
  try {
    const baseImg = await loadImage(svgUrl)
    ctx.drawImage(baseImg, 0, 0, size, size)
  } finally {
    URL.revokeObjectURL(svgUrl)
  }

  // Passada 2: desenhar a logo central com preservação de proporção e alta nitidez
  if (style.logoDataUrl) {
    const logoImg = await loadImage(style.logoDataUrl)
    const quiet = Math.max(0, Math.min(8, Number(style.quietZone) || 0))
    const totalUnits = qr.size + quiet * 2
    const logoRatio = Math.max(0.1, Math.min(0.32, (Number(style.logoSize) || 22) / 100))
    const boxSizePx = ((qr.size * logoRatio) / totalUnits) * size

    const natW = logoImg.naturalWidth || boxSizePx
    const natH = logoImg.naturalHeight || boxSizePx
    const ratio = Math.min(boxSizePx / natW, boxSizePx / natH)
    const drawW = natW * ratio
    const drawH = natH * ratio
    const drawX = (size - drawW) / 2
    const drawY = (size - drawH) / 2

    ctx.drawImage(logoImg, drawX, drawY, drawW, drawH)
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error('Erro ao codificar imagem PNG.'))
      else resolve(blob)
    }, 'image/png')
  })
}

export function buildStandaloneQrHtml(qr, style, { title = 'QR Code', payload = '' } = {}) {
  const svgMarkup = buildQrSvgMarkup(qr, style, { includeLogoImage: true })
  const safeTitle = escapeXml(title || 'QR Code')
  const safePayload = escapeXml(payload || '')

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} · QR Code Vetorial</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 2rem 1rem;
      background: #0a0c10;
      color: #e2e8f0;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    }
    .qr-sheet {
      width: 100%;
      max-width: 560px;
      background: #111318;
      border: 1px solid #1e2330;
      border-radius: 18px;
      padding: 2rem;
      text-align: center;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
    }
    .qr-frame {
      width: 100%;
      max-width: 440px;
      margin: 0 auto 1.4rem;
      aspect-ratio: 1 / 1;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .qr-frame svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .qr-title {
      font-size: 1.05rem;
      font-weight: 600;
      color: #ffffff;
      margin-bottom: .45rem;
    }
    .qr-payload {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: .78rem;
      color: #94a3b8;
      word-break: break-all;
      background: #0a0c10;
      border: 1px solid #1e2330;
      border-radius: 8px;
      padding: .65rem .85rem;
      margin-bottom: 1rem;
    }
    .qr-meta {
      font-size: .72rem;
      color: #64748b;
      letter-spacing: .04em;
    }
    @media print {
      body { background: #ffffff; color: #000000; padding: 0; }
      .qr-sheet { box-shadow: none; border: none; background: #ffffff; max-width: 100%; }
      .qr-title { color: #000000; }
      .qr-payload { background: #f8fafc; border-color: #cbd5e1; color: #334155; }
    }
  </style>
</head>
<body>
  <main class="qr-sheet">
    <div class="qr-frame">${svgMarkup}</div>
    <h1 class="qr-title">${safeTitle}</h1>
    ${safePayload ? `<p class="qr-payload">${safePayload}</p>` : ''}
    <p class="qr-meta">Versão ${qr.version} (${qr.size}×${qr.size}) · Correção ${qr.ecl} · Máscara #${qr.mask} · Gerado com DevSwiss QR Studio</p>
  </main>
</body>
</html>
`
}
