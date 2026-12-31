const HTML = { label: 'HTML' }
const MARKDOWN = { label: 'MD' }
const TEXT = { label: 'TXT', options: { lines: 'keep' } }

export default {
  id: 'document',
  label: 'Documentos',
  icon: 'M14 3H6v18h12V7l-4-4z M14 3v4h4 M9 12h6 M9 16h6',
  inputs: {
    pdf: { label: 'PDF' },
    docx: { label: 'DOCX' },
    epub: { label: 'EPUB' },
    odt: { label: 'ODT' },
    rtf: { label: 'RTF' },
    html: HTML,
    htm: HTML,
    xhtml: HTML,
    md: MARKDOWN,
    markdown: MARKDOWN,
    txt: TEXT,
    text: TEXT,
  },
  outputs: [
    { id: 'pdf', label: 'PDF', ext: 'pdf', hint: 'Para ler e imprimir: páginas A4 com texto selecionável.' },
    { id: 'docx', label: 'DOCX', ext: 'docx', hint: 'Para editar no Word, Google Docs ou LibreOffice.' },
    { id: 'epub', label: 'EPUB', ext: 'epub', hint: 'Livro digital para Kobo, Apple Books, Google Play Livros e Kindle (pelo Enviar para o Kindle).' },
    { id: 'odt', label: 'ODT', ext: 'odt', hint: 'Formato aberto do LibreOffice e do OpenOffice.' },
    { id: 'rtf', label: 'RTF', ext: 'rtf', hint: 'Abre em quase todo editor de texto, até nos antigos.' },
    { id: 'html', label: 'HTML', ext: 'html', hint: 'Página única para o navegador, com as imagens embutidas.' },
    { id: 'md', label: 'MD', ext: 'md', hint: 'Markdown, para READMEs, wikis e aplicativos de notas.' },
    { id: 'txt', label: 'TXT', ext: 'txt', hint: 'Só o texto, sem formatação nem imagens.' },
  ],
  note: 'O conteúdo e a estrutura vão para o novo formato. Fontes, cores e a posição exata na página podem mudar.',
  options: {
    lines: {
      label: 'Quebras de linha',
      choices: [
        ['keep', 'Manter como estão'],
        ['join', 'Juntar em parágrafos'],
      ],
    },
  },
  unsupported: {
    doc: 'No Word, use Salvar como e escolha DOCX.',
    pages: 'No Pages, use Arquivo › Exportar para e escolha Word.',
    mobi: 'Converta para EPUB no Calibre e adicione o EPUB aqui.',
    azw3: 'Converta para EPUB no Calibre e adicione o EPUB aqui.',
  },
  createEngine: () => import('./engine').then((module) => module.createEngine()),
  loadPreview: () => import('./Preview'),
}
