const numberFormat = new Intl.NumberFormat('pt-BR')

/** formatCount(1200, 'página', 'páginas') → "1.200 páginas" */
export const formatCount = (count, one, many) => `${numberFormat.format(count)} ${count === 1 ? one : many}`
