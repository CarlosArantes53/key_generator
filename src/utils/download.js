export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Evita nomes repetidos dentro do mesmo pacote: peca.stl, peca (2).stl… */
function uniqueName(filename, used) {
  const dot = filename.lastIndexOf('.')
  let name = filename
  for (let n = 2; used.has(name.toLowerCase()); n++) {
    name = `${filename.slice(0, dot)} (${n})${filename.slice(dot)}`
  }
  used.add(name.toLowerCase())
  return name
}

/** Recebe [{ blob, name }] e devolve um Blob .zip. */
export async function zipFiles(files) {
  const { zip } = await import('fflate')
  const used = new Set()
  const entries = {}
  for (const { blob, name } of files) {
    entries[uniqueName(name, used)] = new Uint8Array(await blob.arrayBuffer())
  }
  return new Promise((resolve, reject) => {
    zip(entries, { level: 1 }, (error, data) => {
      if (error) reject(error)
      else resolve(new Blob([data], { type: 'application/zip' }))
    })
  })
}
