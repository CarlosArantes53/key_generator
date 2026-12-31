/* Codificações do RTF: cada fonte diz o conjunto de caracteres (\fcharsetN) dos bytes escritos nela. */

const CHARSETS = {
  0: 1252, 77: 10000, 78: 932, 79: 949, 80: 936, 81: 950, 83: 1255, 84: 1256, 85: 1253, 86: 1254, 87: 874, 88: 1250,
  89: 1251, 128: 932, 129: 949, 130: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256,
  186: 1257, 204: 1251, 222: 874, 238: 1250, 254: 437, 255: 850,
}

export const codePageOf = (charset) => CHARSETS[charset]

const LABELS = {
  874: 'windows-874', 932: 'shift_jis', 936: 'gb18030', 949: 'euc-kr', 950: 'big5', 1361: 'euc-kr', 10000: 'macintosh',
  10001: 'shift_jis', 10007: 'x-mac-cyrillic', 28592: 'iso-8859-2', 28595: 'iso-8859-5', 65001: 'utf-8',
}

// Páginas do MS-DOS, que o navegador não conhece: só a metade de cima (0x80–0xFF)
const DOS = {
  437:
    'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0',
  850:
    'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0',
}

const decoders = new Map()

/** Função que decodifica bytes escritos na página de código dada. */
export function decoderFor(codePage) {
  if (!decoders.has(codePage)) decoders.set(codePage, createDecoder(codePage))
  return decoders.get(codePage)
}

function createDecoder(codePage) {
  const high = DOS[codePage]
  if (high) {
    return (bytes) => Array.from(bytes, (byte) => (byte < 0x80 ? String.fromCharCode(byte) : high[byte - 0x80])).join('')
  }
  const label = LABELS[codePage] || (codePage >= 1250 && codePage <= 1258 ? `windows-${codePage}` : 'windows-1252')
  const decoder = new TextDecoder(label)
  return (bytes) => decoder.decode(bytes)
}

const utf8 = new TextDecoder('utf-8', { fatal: true })

/** Texto se os bytes formarem UTF-8 válido, senão null. */
export function tryUtf8(bytes) {
  try {
    return utf8.decode(bytes)
  } catch {
    return null
  }
}

// Idiomas do Windows (\langN) mais comuns
const LANGUAGES = {
  1025: 'ar-SA', 1026: 'bg-BG', 1027: 'ca-ES', 1028: 'zh-TW', 1029: 'cs-CZ', 1030: 'da-DK', 1031: 'de-DE', 1032: 'el-GR',
  1033: 'en-US', 1034: 'es-ES', 1035: 'fi-FI', 1036: 'fr-FR', 1037: 'he-IL', 1038: 'hu-HU', 1040: 'it-IT', 1041: 'ja-JP',
  1042: 'ko-KR', 1043: 'nl-NL', 1044: 'nb-NO', 1045: 'pl-PL', 1046: 'pt-BR', 1048: 'ro-RO', 1049: 'ru-RU', 1050: 'hr-HR',
  1051: 'sk-SK', 1053: 'sv-SE', 1054: 'th-TH', 1055: 'tr-TR', 1057: 'id-ID', 1058: 'uk-UA', 1060: 'sl-SI', 1061: 'et-EE',
  1062: 'lv-LV', 1063: 'lt-LT', 1066: 'vi-VN', 1069: 'eu-ES', 1081: 'hi-IN', 1110: 'gl-ES', 2052: 'zh-CN', 2055: 'de-CH',
  2057: 'en-GB', 2058: 'es-MX', 2060: 'fr-BE', 2070: 'pt-PT', 3079: 'de-AT', 3081: 'en-AU', 3082: 'es-ES', 3084: 'fr-CA',
  4105: 'en-CA', 9226: 'es-CO', 11274: 'es-AR', 13322: 'es-CL',
}

export const languageOf = (code) => LANGUAGES[code] || ''

/** Código do Windows para 'pt-BR', ou para o primeiro da mesma língua quando só ela bate. */
export function languageCode(tag) {
  const entries = Object.entries(LANGUAGES)
  const wanted = tag.toLowerCase()
  const match =
    entries.find(([, name]) => name.toLowerCase() === wanted) ||
    entries.find(([, name]) => name.slice(0, 2) === wanted.split('-')[0])
  return match && Number(match[0])
}
