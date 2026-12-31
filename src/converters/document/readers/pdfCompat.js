/* O que o leitor de PDF e o pdf.js usam e os navegadores de 2023 ainda não tinham (Safari 16.4 a 17.3). */

Map.groupBy ??= (items, keyOf) => {
  const groups = new Map()
  for (const item of items) {
    const key = keyOf(item)
    if (groups.has(key)) groups.get(key).push(item)
    else groups.set(key, [item])
  }
  return groups
}

Promise.withResolvers ??= () => {
  const resolvers = {}
  resolvers.promise = new Promise((resolve, reject) => Object.assign(resolvers, { resolve, reject }))
  return resolvers
}

// Para o pdf.js basta uma cópia: ele descarta o original
ArrayBuffer.prototype.transferToFixedLength ??= function (length) {
  return this.slice(0, length)
}
