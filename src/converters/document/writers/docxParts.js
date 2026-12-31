import { listSuffix } from '../numbering'
import { escapeXml } from '../xml'

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const WORD_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml'

const NAMESPACES =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  `xmlns:r="${OFFICE}/relationships" ` +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'

export const wordPart = (root, content) => `${XML}<w:${root} ${NAMESPACES}>${content}</w:${root}>`

export const HANGING = 360
/** Recuo do texto de um nível de lista, em twips. */
export const listIndent = (level) => 720 * (level + 1)
export const QUOTE_INDENT = 284

/* ── Pacote ── */

export function contentTypes(parts, imageTypes) {
  const defaults = Object.entries({ rels: 'application/vnd.openxmlformats-package.relationships+xml', xml: 'application/xml', ...imageTypes })
  return `${XML}<Types xmlns="${PACKAGE}/content-types">${[
    ...defaults.map(([ext, type]) => `<Default Extension="${ext}" ContentType="${type}"/>`),
    ...parts.map((name) => `<Override PartName="/word/${name}.xml" ContentType="${WORD_TYPE}.${name === 'document' ? 'document.main' : name}+xml"/>`),
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
  ].join('')}</Types>`
}

/** relations = [{ type, target, isExternal }]; o id é a posição (rId1, rId2…). */
export function relationships(relations) {
  const items = relations.map(({ type, target, isExternal }, i) => {
    const url = type.includes('://') ? type : `${OFFICE}/relationships/${type}`
    return `<Relationship Id="rId${i + 1}" Type="${url}" Target="${escapeXml(target)}"${isExternal ? ' TargetMode="External"' : ''}/>`
  })
  return `${XML}<Relationships xmlns="${PACKAGE}/relationships">${items.join('')}</Relationships>`
}

export const PACKAGE_RELATIONS = relationships([
  { type: 'officeDocument', target: 'word/document.xml' },
  { type: `${PACKAGE}/relationships/metadata/core-properties`, target: 'docProps/core.xml' },
  { type: 'extended-properties', target: 'docProps/app.xml' },
])

export function coreProperties({ title, author, language }) {
  const now = `${new Date().toISOString().slice(0, 19)}Z`
  const date = (name) => `<dcterms:${name} xsi:type="dcterms:W3CDTF">${now}</dcterms:${name}>`
  return (
    `${XML}<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" ` +
    'xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${escapeXml(title)}</dc:title><dc:creator>${escapeXml(author)}</dc:creator>` +
    (language ? `<dc:language>${escapeXml(language)}</dc:language>` : '') +
    `${date('created')}${date('modified')}</cp:coreProperties>`
  )
}

export const APP_PROPERTIES = `${XML}<Properties xmlns="${OFFICE}/extended-properties"><Application>DevSwiss</Application></Properties>`

/* ── Aparência ── */

const HEADINGS = [
  { size: 40, before: 360, after: 120 },
  { size: 32, before: 320, after: 100 },
  { size: 27, before: 280, after: 80 },
  { size: 24, before: 240, after: 60 },
  { size: 22, before: 200, after: 60 },
  { size: 22, before: 200, after: 60, color: '595959' },
]

const headingStyle = ({ size, before, after, color = '1F3864' }, i) =>
  `<w:style w:type="paragraph" w:styleId="Heading${i + 1}"><w:name w:val="heading ${i + 1}"/><w:basedOn w:val="Normal"/>` +
  '<w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/>' +
  `<w:spacing w:before="${before}" w:after="${after}" w:line="240" w:lineRule="auto"/><w:outlineLvl w:val="${i}"/></w:pPr>` +
  `<w:rPr><w:b/><w:bCs/><w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`

const border = (side, color, size, space) =>
  `<w:${side} w:val="single" w:sz="${size}" w:space="${space}" w:color="${color}"/>`

const MONOSPACE = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>'

export function stylesXml(language) {
  const lang = language ? `<w:lang w:val="${escapeXml(language)}"/>` : ''
  const codeBorders = ['top', 'left', 'bottom', 'right'].map((side) => border(side, 'F4F4F4', 4, 4)).join('')
  const tableBorders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => border(side, 'A6A6A6', 4, 0)).join('')
  return wordPart(
    'styles',
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>' +
      `<w:sz w:val="22"/><w:szCs w:val="22"/>${lang}</w:rPr></w:rPrDefault>` +
      '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      HEADINGS.map(headingStyle).join('') +
      '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/>' +
      '<w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
      '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/>' +
      '<w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/>' +
      '<w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
      '<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/>' +
      '<w:semiHidden/><w:unhideWhenUsed/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>' +
      `<w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:ind w:left="${listIndent(0)}"/><w:contextualSpacing/></w:pPr></w:style>` +
      '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/>' +
      `<w:uiPriority w:val="29"/><w:qFormat/><w:pPr><w:pBdr>${border('left', 'BFBFBF', 18, 8)}</w:pBdr>` +
      `<w:ind w:left="${QUOTE_INDENT}"/></w:pPr><w:rPr><w:color w:val="404040"/></w:rPr></w:style>` +
      '<w:style w:type="paragraph" w:styleId="HTMLPreformatted"><w:name w:val="HTML Preformatted"/><w:basedOn w:val="Normal"/>' +
      `<w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:pPr><w:pBdr>${codeBorders}</w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F4F4F4"/>` +
      `<w:spacing w:line="240" w:lineRule="auto"/></w:pPr><w:rPr>${MONOSPACE}<w:noProof/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr></w:style>` +
      '<w:style w:type="character" w:styleId="HTMLCode"><w:name w:val="HTML Code"/><w:basedOn w:val="DefaultParagraphFont"/>' +
      `<w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr>${MONOSPACE}<w:noProof/></w:rPr></w:style>` +
      '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/>' +
      '<w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/>' +
      '<w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:pPr><w:spacing w:after="40" w:line="240" w:lineRule="auto"/></w:pPr>' +
      '<w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/>' +
      '<w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>' +
      '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/>' +
      `<w:pPr><w:spacing w:before="40" w:after="40" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders>${tableBorders}</w:tblBorders></w:tblPr></w:style>`
  )
}

const BULLETS = ['•', '◦', '▪']

const abstractNumbering = (id, nsid, format, text) => {
  const levels = Array.from({ length: 9 }, (_, level) =>
    `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text(level)}"/><w:lvlJc w:val="left"/>` +
    `<w:pPr><w:ind w:left="${listIndent(level)}" w:hanging="${HANGING}"/></w:pPr></w:lvl>`
  )
  return `<w:abstractNum w:abstractNumId="${id}"><w:nsid w:val="${nsid}"/><w:multiLevelType w:val="hybridMultilevel"/>${levels.join('')}</w:abstractNum>`
}

// Cada formato de lista tem a própria definição, e o índice dela aqui é o abstractNumId
const DEFINITIONS = [
  { nsid: '3A5C1E20', name: 'bullet' },
  { nsid: '6F2B4D71', name: 'decimal', ordered: true },
  { nsid: '1D4E7A32', name: 'lowerLetter', ordered: true, format: 'lower-alpha' },
  { nsid: '2E5F8B43', name: 'upperLetter', ordered: true, format: 'upper-alpha' },
  { nsid: '4C6D9A54', name: 'lowerRoman', ordered: true, format: 'lower-roman' },
  { nsid: '5B7E8C65', name: 'upperRoman', ordered: true, format: 'upper-roman' },
]

/** lists = [{ ordered, format, start, level }]; o numId é a posição, a partir de 1. */
export function numberingXml(lists) {
  const definitionOf = (list) => DEFINITIONS.findIndex(({ ordered = false, format }) => ordered === list.ordered && format === list.format)
  const nums = lists.map((list, i) => {
    const { ordered, start, level } = list
    // Sem isto, a lista continuaria a contagem da anterior
    const override = ordered ? `<w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${start}"/></w:lvlOverride>` : ''
    return `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${definitionOf(list)}"/>${override}</w:num>`
  })
  return wordPart(
    'numbering',
    DEFINITIONS.map((definition, i) => {
      const text = (level) => (definition.ordered ? `%${level + 1}${listSuffix(definition)}` : BULLETS[level % BULLETS.length])
      return abstractNumbering(i, definition.nsid, definition.name, text)
    }).join('') + nums.join('')
  )
}

export function settingsXml(hasNotes) {
  const compatibility = (name, value) =>
    `<w:compatSetting w:name="${name}" w:uri="http://schemas.microsoft.com/office/word" w:val="${value}"/>`
  return wordPart(
    'settings',
    '<w:zoom w:percent="100"/><w:defaultTabStop w:val="708"/><w:characterSpacingControl w:val="doNotCompress"/>' +
      (hasNotes ? '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>' : '') +
      // Sem isto o Word abre em "Modo de Compatibilidade"
      `<w:compat>${compatibility('compatibilityMode', 15)}${compatibility('overrideTableStyleFontSizeAndJustification', 1)}` +
      `${compatibility('enableOpenTypeFeatures', 1)}${compatibility('doNotFlipMirrorIndents', 1)}` +
      `${compatibility('differentiateMultirowTableHeaders', 1)}</w:compat>`
  )
}

export function footnotesXml(notes) {
  const separator = (id, type, mark) =>
    `<w:footnote w:type="${type}" w:id="${id}"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>` +
    `<w:r><w:${mark}/></w:r></w:p></w:footnote>`
  return wordPart(
    'footnotes',
    separator(-1, 'separator', 'separator') + separator(0, 'continuationSeparator', 'continuationSeparator') + notes.join('')
  )
}
