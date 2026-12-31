export default function Footer({ activeTool }) {
  return (
    <footer>
      {activeTool === 'keygen' && (
        <>
          baseado no artigo de{' '}
          <a href="https://medium.com/@anand_pillai" target="_blank" rel="noreferrer">
            Anand B Pillai
          </a>{' '}
          · fórmula H = L × log₂(N)
        </>
      )}
      {activeTool === 'gitcompare' && (
        <>
          algoritmo de <strong>Myers O(ND)</strong> · diff intra-linha e exportação Git Patch
        </>
      )}
      {activeTool === 'qrcode' && (
        <>
          padrão <strong>ISO/IEC 18004</strong> · Reed-Solomon GF(256) · renderização vetorial 100% local
        </>
      )}
      {activeTool === 'converter' && (
        <>
          PDF por{' '}
          <a href="https://mozilla.github.io/pdf.js/" target="_blank" rel="noreferrer">
            pdf.js
          </a>{' '}
          e{' '}
          <a href="https://pdfmake.github.io/docs/" target="_blank" rel="noreferrer">
            pdfmake
          </a>{' '}
          · STEP e IGES por{' '}
          <a href="https://github.com/kovacsv/occt-import-js" target="_blank" rel="noreferrer">
            occt-import-js
          </a>{' '}
          e Open CASCADE (LGPL-2.1) ·{' '}
          <a href={`${import.meta.env.BASE_URL}licenses/third-party.txt`} target="_blank" rel="noreferrer">
            licenças
          </a>
        </>
      )}
      {' · '}
      <span>Canivete Suíço do Dev</span>
    </footer>
  )
}
