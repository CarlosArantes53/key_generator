import { escapeXml } from '../xml'

/** Só o que o leitor de livros não decide sozinho: fonte, cores e margens da página são dele. */
export const STYLE = `h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.4em 0 0.6em; text-align: left; page-break-after: avoid; break-after: avoid; }
p { margin: 0 0 0.8em; }
ul, ol { margin: 0 0 0.8em; padding-left: 1.6em; }
img { max-width: 100%; height: auto; }
blockquote { margin: 0 0 0.8em; padding-left: 1em; border-left: 0.2em solid; }
pre { margin: 0 0 0.8em; padding: 0.6em; border: 1px solid; white-space: pre-wrap; overflow-wrap: break-word; }
code { font-family: monospace; font-size: 0.9em; }
table { margin: 0 0 1em; border-collapse: collapse; }
th, td { padding: 0.3em 0.5em; border: 1px solid; text-align: left; vertical-align: top; }
hr { margin: 1.5em 0; border: 0; border-top: 1px solid; }
sup, sub { line-height: 0; }
.notas { margin-top: 2em; border-top: 1px solid; padding-top: 0.8em; font-size: 0.9em; }
`

export const CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="OEBPS/livro.opf" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>
`

export const renderPage = ({ title, language, body }) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${language}" xml:lang="${language}">
<head>
<title>${escapeXml(title)}</title>
<link rel="stylesheet" type="text/css" href="estilo.css"/>
</head>
<body>
${body}
</body>
</html>
`

/** Títulos em sequência, com o nível de cada um, viram uma árvore. */
function nest(entries) {
  const root = { level: 0, items: [] }
  const path = [root]
  for (const entry of entries) {
    while (path.at(-1).level >= entry.level) path.pop()
    const node = { ...entry, items: [] }
    path.at(-1).items.push(node)
    path.push(node)
  }
  return root.items
}

const renderNavItem = ({ label, href, items }) =>
  `<li><a href="${href}">${escapeXml(label)}</a>${items.length ? `\n${renderNavItems(items)}\n` : ''}</li>`

const renderNavItems = (items) => `<ol>\n${items.map(renderNavItem).join('\n')}\n</ol>`

export const renderNav = (contents, language) =>
  renderPage({
    title: 'Sumário',
    language,
    body: `<nav epub:type="toc" role="doc-toc" id="sumario">\n<h1>Sumário</h1>\n${renderNavItems(nest(contents))}\n</nav>`,
  })

/** Sumário no formato do EPUB 2, para os leitores mais antigos. */
export function renderNcx(contents, { identifier, title, language }) {
  let order = 0
  const renderPoint = ({ label, href, items }) => {
    order++
    return `<navPoint id="ponto-${order}" playOrder="${order}">
<navLabel><text>${escapeXml(label)}</text></navLabel>
<content src="${href}"/>
${items.map(renderPoint).join('')}</navPoint>
`
  }
  const tree = nest(contents)
  const depth = (items) => (items.length ? 1 + Math.max(...items.map((item) => depth(item.items))) : 0)
  return `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${language}">
<head>
<meta name="dtb:uid" content="${identifier}"/>
<meta name="dtb:depth" content="${depth(tree)}"/>
<meta name="dtb:totalPageCount" content="0"/>
<meta name="dtb:maxPageNumber" content="0"/>
</head>
<docTitle><text>${escapeXml(title)}</text></docTitle>
<navMap>
${tree.map(renderPoint).join('')}</navMap>
</ncx>
`
}

/** `pages` e `images` são listas de { id, href, type }; `cover`, o id da imagem de capa. */
export function renderOpf({ identifier, title, author, language, pages, images, cover }) {
  const modified = new Date().toISOString().replace(/\.\d+/, '')
  const items = [...pages, ...images].map(
    ({ id, href, type }) =>
      `<item id="${id}" href="${href}" media-type="${type}"${id === cover ? ' properties="cover-image"' : ''}/>`
  )
  return `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="livro" xml:lang="${language}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="livro">${identifier}</dc:identifier>
<dc:title>${escapeXml(title)}</dc:title>
<dc:language>${language}</dc:language>
${author ? `<dc:creator>${escapeXml(author)}</dc:creator>\n` : ''}<meta property="dcterms:modified">${modified}</meta>
${cover ? `<meta name="cover" content="${cover}"/>\n` : ''}</metadata>
<manifest>
<item id="sumario" href="sumario.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="sumario.ncx" media-type="application/x-dtbncx+xml"/>
<item id="estilo" href="estilo.css" media-type="text/css"/>
${items.join('\n')}
</manifest>
<spine toc="ncx">
${pages.map(({ id }) => `<itemref idref="${id}"/>`).join('\n')}
</spine>
</package>
`
}
