import { escapeXml } from '../xml'

const OASIS = 'urn:oasis:names:tc:opendocument:xmlns'

const NAMESPACES = [
  ['office', `${OASIS}:office:1.0`],
  ['style', `${OASIS}:style:1.0`],
  ['text', `${OASIS}:text:1.0`],
  ['table', `${OASIS}:table:1.0`],
  ['draw', `${OASIS}:drawing:1.0`],
  ['fo', `${OASIS}:xsl-fo-compatible:1.0`],
  ['svg', `${OASIS}:svg-compatible:1.0`],
  ['meta', `${OASIS}:meta:1.0`],
  ['dc', 'http://purl.org/dc/elements/1.1/'],
  ['xlink', 'http://www.w3.org/1999/xlink'],
]

/** Arquivo interno do ODT com a raiz `office:document-<kind>`. */
export const odtPart = (kind, content) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<office:document-${kind} ${NAMESPACES.map(([prefix, uri]) => `xmlns:${prefix}="${uri}"`).join(' ')} office:version="1.3">${content}</office:document-${kind}>`

export const FONT_FACES = `<office:font-face-decls>
<style:font-face style:name="Arial" svg:font-family="Arial" style:font-family-generic="swiss" style:font-pitch="variable"/>
<style:font-face style:name="Courier New" svg:font-family="'Courier New'" style:font-family-generic="modern" style:font-pitch="fixed"/>
</office:font-face-decls>`

const HEADING_SIZES = [20, 16, 14, 12, 11, 11]

const named = (family, name, { display, parent, next, attributes = '' }, properties = '') =>
  `<style:style style:name="${name}"${display ? ` style:display-name="${display}"` : ''} style:family="${family}"` +
  `${parent ? ` style:parent-style-name="${parent}"` : ''}${next ? ` style:next-style-name="${next}"` : ''}${attributes}>` +
  `${properties}</style:style>`

const headingStyle = (size, i) =>
  named(
    'paragraph',
    `Heading_20_${i + 1}`,
    {
      display: `Heading ${i + 1}`,
      parent: 'Heading',
      next: 'Text_20_body',
      attributes: ` style:default-outline-level="${i + 1}" style:class="text"`,
    },
    `<style:text-properties fo:font-size="${size}pt"/>`
  )

/** fo:language e companhia a partir de 'pt-BR' ou 'zh-Hant-TW'. */
function languageAttributes(tag) {
  const [language, ...rest] = tag.split('-')
  const script = rest.find((part) => /^[a-z]{4}$/i.test(part))
  const country = rest.find((part) => /^([a-z]{2}|\d{3})$/i.test(part))?.toUpperCase()
  return ` fo:language="${language.toLowerCase()}"${script ? ` fo:script="${script}"` : ''} fo:country="${country || 'none'}"`
}

/** styles.xml com os nomes de estilo do próprio LibreOffice, para quem for editar o documento. */
export const stylesXml = (language) =>
  odtPart(
    'styles',
    `
${FONT_FACES}
<office:styles>
<style:default-style style:family="paragraph"><style:paragraph-properties style:tab-stop-distance="1.25cm"/><style:text-properties style:font-name="Arial" fo:font-size="11pt"${language ? languageAttributes(language) : ''}/></style:default-style>
<style:default-style style:family="table"><style:table-properties table:border-model="collapsing"/></style:default-style>
${[
  named('paragraph', 'Standard', { attributes: ' style:class="text"' }),
  named(
    'paragraph',
    'Text_20_body',
    { display: 'Text body', parent: 'Standard', attributes: ' style:class="text"' },
    '<style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.25cm" fo:line-height="115%"/>'
  ),
  named(
    'paragraph',
    'Heading',
    { parent: 'Standard', next: 'Text_20_body', attributes: ' style:class="text"' },
    '<style:paragraph-properties fo:margin-top="0.45cm" fo:margin-bottom="0.2cm" fo:keep-with-next="always"/><style:text-properties fo:font-weight="bold"/>'
  ),
  ...HEADING_SIZES.map(headingStyle),
  named(
    'paragraph',
    'List_20_Paragraph',
    { display: 'List Paragraph', parent: 'Text_20_body' },
    '<style:paragraph-properties style:contextual-spacing="true"/>'
  ),
  named(
    'paragraph',
    'Quotations',
    { parent: 'Text_20_body', attributes: ' style:class="html"' },
    '<style:paragraph-properties fo:margin-left="1cm" fo:margin-right="1cm" fo:text-indent="0cm" fo:padding-left="0.3cm" fo:padding-right="0cm" fo:padding-top="0cm" fo:padding-bottom="0cm" fo:border-left="2pt solid #c9c9c9" fo:border-right="none" fo:border-top="none" fo:border-bottom="none"/><style:text-properties fo:color="#444444"/>'
  ),
  named(
    'paragraph',
    'Preformatted_20_Text',
    { display: 'Preformatted Text', parent: 'Standard', attributes: ' style:class="html"' },
    '<style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.25cm" fo:background-color="#f4f4f4"/><style:text-properties style:font-name="Courier New" fo:font-size="9.5pt"/>'
  ),
  named(
    'paragraph',
    'Horizontal_20_Line',
    { display: 'Horizontal Line', parent: 'Standard', next: 'Text_20_body', attributes: ' style:class="html"' },
    '<style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.5cm" fo:padding="0cm" fo:border-left="none" fo:border-right="none" fo:border-top="none" fo:border-bottom="0.75pt solid #b5b5b5"/><style:text-properties fo:font-size="6pt"/>'
  ),
  named(
    'paragraph',
    'Table_20_Contents',
    { display: 'Table Contents', parent: 'Standard', attributes: ' style:class="extra"' }
  ),
  named(
    'paragraph',
    'Table_20_Heading',
    { display: 'Table Heading', parent: 'Table_20_Contents', attributes: ' style:class="extra"' },
    '<style:text-properties fo:font-weight="bold"/>'
  ),
  named(
    'paragraph',
    'Footnote',
    { parent: 'Standard', attributes: ' style:class="extra"' },
    '<style:paragraph-properties fo:margin-left="0.6cm" fo:margin-right="0cm" fo:text-indent="-0.6cm"/><style:text-properties fo:font-size="9.5pt"/>'
  ),
  named('text', 'Footnote_20_Symbol', { display: 'Footnote Symbol' }),
  named(
    'text',
    'Footnote_20_anchor',
    { display: 'Footnote anchor' },
    '<style:text-properties style:text-position="super 58%"/>'
  ),
  named(
    'text',
    'Internet_20_link',
    { display: 'Internet Link' },
    '<style:text-properties fo:color="#0b57d0" style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"/>'
  ),
  named(
    'text',
    'Source_20_Text',
    { display: 'Source Text' },
    '<style:text-properties style:font-name="Courier New" fo:font-size="92%"/>'
  ),
  named('graphic', 'Graphics', {}, '<style:graphic-properties style:vertical-pos="top" style:vertical-rel="baseline"/>'),
].join('\n')}
<text:notes-configuration text:note-class="footnote" text:citation-style-name="Footnote_20_Symbol" text:citation-body-style-name="Footnote_20_anchor" style:num-format="1" text:start-value="0" text:footnotes-position="page" text:start-numbering-at="document"/>
</office:styles>
<office:automatic-styles>
<style:page-layout style:name="Pagina"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" style:print-orientation="portrait" fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2cm" fo:margin-right="2cm"/></style:page-layout>
</office:automatic-styles>
<office:master-styles>
<style:master-page style:name="Standard" style:page-layout-name="Pagina"/>
</office:master-styles>
`
  )

export const metaXml = ({ title, author, language }) => {
  const entry = (name, value) => (value ? `<${name}>${escapeXml(value)}</${name}>` : '')
  return odtPart(
    'meta',
    `<office:meta>${entry('dc:title', title)}${entry('meta:initial-creator', author)}${entry('dc:creator', author)}${entry('dc:language', language)}</office:meta>`
  )
}

const MANIFEST = `${OASIS}:manifest:1.0`

/** `files`: [[caminho, tipo]] de tudo o que está no pacote, menos o próprio manifesto. */
export const manifestXml = (files) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="${MANIFEST}" manifest:version="1.3">
<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>
${files
  .map(([path, type]) => `<manifest:file-entry manifest:full-path="${path}" manifest:media-type="${type}"/>`)
  .join('\n')}
</manifest:manifest>`
