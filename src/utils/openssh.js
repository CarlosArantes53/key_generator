/**
 * Geração 100% client-side de pares de chaves OpenSSH (Ed25519, RSA, ECDSA)
 * utilizando Web Crypto API e serialização binária nativa `openssh-key-v1`.
 */

export const SSH_ALGORITHMS = [
  {
    id: 'ed25519',
    label: 'Ed25519',
    badge: 'Recomendado',
    bits: 256,
    filename: 'id_ed25519',
    desc: 'Curva moderna, rápida, chaves compactas e alta segurança (RFC 8709)',
  },
  {
    id: 'rsa-4096',
    label: 'RSA 4096',
    badge: 'Alta Compatibilidade',
    bits: 4096,
    filename: 'id_rsa',
    desc: 'Compatível com sistemas legados com margem extra de segurança',
  },
  {
    id: 'rsa-2048',
    label: 'RSA 2048',
    badge: 'Padrão Clássico',
    bits: 2048,
    filename: 'id_rsa',
    desc: 'Rápido e aceito universalmente por servidores SSH antigos',
  },
  {
    id: 'ecdsa-p256',
    label: 'ECDSA P-256',
    badge: 'NIST',
    bits: 256,
    filename: 'id_ecdsa',
    desc: 'Curva elíptica NIST nistp256 (128 bits de nível de segurança)',
  },
  {
    id: 'ecdsa-p384',
    label: 'ECDSA P-384',
    badge: 'NIST',
    bits: 384,
    filename: 'id_ecdsa',
    desc: 'Curva elíptica NIST nistp384 (192 bits de nível de segurança)',
  },
  {
    id: 'ecdsa-p521',
    label: 'ECDSA P-521',
    badge: 'NIST Máx.',
    bits: 521,
    filename: 'id_ecdsa',
    desc: 'Curva elíptica NIST nistp521 (~256 bits de nível de segurança)',
  },
]

const encoder = new TextEncoder()

function concatBytes(...arrays) {
  const total = arrays.reduce((acc, a) => acc + a.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const a of arrays) {
    out.set(a, offset)
    offset += a.length
  }
  return out
}

function writeUint32BE(val) {
  const buf = new Uint8Array(4)
  const view = new DataView(buf.buffer)
  view.setUint32(0, val >>> 0, false)
  return buf
}

function writeSshBytes(bytes) {
  return concatBytes(writeUint32BE(bytes.length), bytes)
}

function writeSshString(str) {
  return writeSshBytes(encoder.encode(str))
}

function writeSshMpint(rawBytes) {
  let start = 0
  while (start < rawBytes.length && rawBytes[start] === 0) {
    start++
  }
  const stripped = rawBytes.subarray(start)
  if (stripped.length === 0) {
    return writeUint32BE(0)
  }
  if (stripped[0] & 0x80) {
    return writeSshBytes(concatBytes(new Uint8Array([0x00]), stripped))
  }
  return writeSshBytes(stripped)
}

function base64UrlToBytes(b64url) {
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/')
  while (b64.length % 4 !== 0) b64 += '='
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i)
  }
  return bytes
}

function bytesToBase64(bytes) {
  let bin = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(bin)
}

function padBytesStart(bytes, targetLength) {
  if (bytes.length === targetLength) return bytes
  if (bytes.length > targetLength) return bytes.subarray(bytes.length - targetLength)
  const out = new Uint8Array(targetLength)
  out.set(bytes, targetLength - bytes.length)
  return out
}

function wrapBase64Lines(b64, lineLength = 70) {
  const lines = []
  for (let i = 0; i < b64.length; i += lineLength) {
    lines.push(b64.slice(i, i + lineLength))
  }
  return lines.join('\n')
}

function buildOpenSshPrivateKeyPem(pubKeyBlob, privateKeyPayload, comment) {
  const checkArr = new Uint32Array(1)
  crypto.getRandomValues(checkArr)
  const checkBytes = writeUint32BE(checkArr[0])

  const unpaddedPrivate = concatBytes(
    checkBytes,
    checkBytes,
    privateKeyPayload,
    writeSshString(comment || '')
  )

  const blockSize = 8
  const remainder = unpaddedPrivate.length % blockSize
  const padLen = remainder === 0 ? 0 : blockSize - remainder
  const padding = new Uint8Array(padLen)
  for (let i = 0; i < padLen; i++) {
    padding[i] = (i + 1) & 0xff
  }

  const paddedPrivate = concatBytes(unpaddedPrivate, padding)

  // "openssh-key-v1\0"
  const magic = concatBytes(encoder.encode('openssh-key-v1'), new Uint8Array([0]))

  const fullBlob = concatBytes(
    magic,
    writeSshString('none'), // ciphername
    writeSshString('none'), // kdfname
    writeSshBytes(new Uint8Array(0)), // kdfoptions
    writeUint32BE(1), // number of keys
    writeSshBytes(pubKeyBlob),
    writeSshBytes(paddedPrivate)
  )

  const b64 = bytesToBase64(fullBlob)
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${wrapBase64Lines(b64, 70)}\n-----END OPENSSH PRIVATE KEY-----\n`
}

/**
 * Gera o Randomart estilo OpenSSH (algoritmo Drunken Bishop sobre SHA-256)
 */
export function generateRandomArt(hashBytes, titleLabel) {
  const W = 17
  const H = 9
  const field = new Uint8Array(W * H)
  let x = 8
  let y = 4
  const startX = x
  const startY = y

  for (let i = 0; i < hashBytes.length; i++) {
    let byte = hashBytes[i]
    for (let step = 0; step < 4; step++) {
      const dx = (byte & 0x01) ? 1 : -1
      const dy = (byte & 0x02) ? 1 : -1
      x = Math.max(0, Math.min(W - 1, x + dx))
      y = Math.max(0, Math.min(H - 1, y + dy))
      if (field[y * W + x] < 14) {
        field[y * W + x]++
      }
      byte >>= 2
    }
  }

  const chars = ' .o+=*BOX@%&#/^SE'
  field[startY * W + startX] = 15 // 'S'
  field[y * W + x] = 16 // 'E'

  const headerText = `[${titleLabel}]`
  const padTotal = Math.max(0, W - headerText.length)
  const padLeft = Math.floor(padTotal / 2)
  const padRight = padTotal - padLeft
  const topBorder = `+${'-'.repeat(padLeft)}${headerText}${'-'.repeat(padRight)}+`
  const bottomBorder = `+----[SHA256]-----+`

  const rows = [topBorder]
  for (let r = 0; r < H; r++) {
    let line = '|'
    for (let c = 0; c < W; c++) {
      line += chars[field[r * W + c]]
    }
    line += '|'
    rows.push(line)
  }
  rows.push(bottomBorder)
  return rows.join('\n')
}

async function generateEd25519Raw() {
  let keyPair
  try {
    keyPair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  } catch {
    throw new Error('Seu navegador não suporta geração nativa de Ed25519 na Web Crypto API. Atualize o navegador ou escolha RSA / ECDSA.')
  }
  const jwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey)
  const pubBytes = base64UrlToBytes(jwk.x)
  const seedBytes = base64UrlToBytes(jwk.d)
  const keyType = 'ssh-ed25519'

  const pubKeyBlob = concatBytes(
    writeSshString(keyType),
    writeSshBytes(pubBytes)
  )

  const privKeyPayload = concatBytes(
    writeSshString(keyType),
    writeSshBytes(pubBytes),
    writeSshBytes(concatBytes(seedBytes, pubBytes))
  )

  return { keyType, pubKeyBlob, privKeyPayload, artTitle: 'ED25519 256', bits: 256, filename: 'id_ed25519' }
}

async function generateRsaRaw(modulusLength) {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength,
      publicExponent: new Uint8Array([0x01, 0x00, 0x01]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  )

  const jwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey)
  const n = base64UrlToBytes(jwk.n)
  const e = base64UrlToBytes(jwk.e)
  const d = base64UrlToBytes(jwk.d)
  const p = base64UrlToBytes(jwk.p)
  const q = base64UrlToBytes(jwk.q)
  const iqmp = base64UrlToBytes(jwk.qi)
  const keyType = 'ssh-rsa'

  // No blob público ssh-rsa: string("ssh-rsa"), mpint(e), mpint(n)
  const pubKeyBlob = concatBytes(
    writeSshString(keyType),
    writeSshMpint(e),
    writeSshMpint(n)
  )

  // Na chave privada OpenSSH ssh-rsa: string("ssh-rsa"), mpint(n), mpint(e), mpint(d), mpint(iqmp), mpint(p), mpint(q)
  const privKeyPayload = concatBytes(
    writeSshString(keyType),
    writeSshMpint(n),
    writeSshMpint(e),
    writeSshMpint(d),
    writeSshMpint(iqmp),
    writeSshMpint(p),
    writeSshMpint(q)
  )

  return { keyType, pubKeyBlob, privKeyPayload, artTitle: `RSA ${modulusLength}`, bits: modulusLength, filename: 'id_rsa' }
}

async function generateEcdsaRaw(namedCurve) {
  const curveMap = {
    'P-256': { curveId: 'nistp256', coordLen: 32, bits: 256 },
    'P-384': { curveId: 'nistp384', coordLen: 48, bits: 384 },
    'P-521': { curveId: 'nistp521', coordLen: 66, bits: 521 },
  }
  const { curveId, coordLen, bits } = curveMap[namedCurve]
  const keyType = `ecdsa-sha2-${curveId}`

  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve },
    true,
    ['sign', 'verify']
  )

  const jwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey)
  const x = padBytesStart(base64UrlToBytes(jwk.x), coordLen)
  const y = padBytesStart(base64UrlToBytes(jwk.y), coordLen)
  const d = base64UrlToBytes(jwk.d)

  // Ponto EC não comprimido: 0x04 || X || Y
  const qPoint = concatBytes(new Uint8Array([0x04]), x, y)

  const pubKeyBlob = concatBytes(
    writeSshString(keyType),
    writeSshString(curveId),
    writeSshBytes(qPoint)
  )

  const privKeyPayload = concatBytes(
    writeSshString(keyType),
    writeSshString(curveId),
    writeSshBytes(qPoint),
    writeSshMpint(d)
  )

  return { keyType, pubKeyBlob, privKeyPayload, artTitle: `ECDSA ${bits}`, bits, filename: 'id_ecdsa' }
}

/**
 * Gera um par completo de chaves OpenSSH (pública, privada, fingerprint SHA256 e randomart).
 * @param {{ algorithm: string, comment?: string }} options
 */
export async function generateOpenSshKeyPair({ algorithm = 'ed25519', comment = '' } = {}) {
  const cleanComment = comment.trim().replace(/[\r\n]+/g, ' ')

  let raw
  if (algorithm === 'ed25519') {
    raw = await generateEd25519Raw()
  } else if (algorithm === 'rsa-4096') {
    raw = await generateRsaRaw(4096)
  } else if (algorithm === 'rsa-2048') {
    raw = await generateRsaRaw(2048)
  } else if (algorithm === 'ecdsa-p256') {
    raw = await generateEcdsaRaw('P-256')
  } else if (algorithm === 'ecdsa-p384') {
    raw = await generateEcdsaRaw('P-384')
  } else if (algorithm === 'ecdsa-p521') {
    raw = await generateEcdsaRaw('P-521')
  } else {
    throw new Error(`Algoritmo desconhecido: ${algorithm}`)
  }

  const { keyType, pubKeyBlob, privKeyPayload, artTitle, bits, filename } = raw

  const pubBase64 = bytesToBase64(pubKeyBlob)
  const publicKey = cleanComment ? `${keyType} ${pubBase64} ${cleanComment}` : `${keyType} ${pubBase64}`
  const privateKey = buildOpenSshPrivateKeyPem(pubKeyBlob, privKeyPayload, cleanComment)

  const digestBuf = await crypto.subtle.digest('SHA-256', pubKeyBlob)
  const digestBytes = new Uint8Array(digestBuf)
  const fingerprint = `SHA256:${bytesToBase64(digestBytes).replace(/=+$/, '')}`
  const randomArt = generateRandomArt(digestBytes, artTitle)

  return {
    algorithm,
    keyType,
    bits,
    filename,
    comment: cleanComment,
    publicKey,
    privateKey,
    fingerprint,
    randomArt,
  }
}
