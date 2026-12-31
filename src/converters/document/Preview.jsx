import { useEffect, useState } from 'react'

// As teclas apertadas dentro do iframe não chegam à página, e o Esc fecha a ferramenta
const forwardEscape = ({ currentTarget }) =>
  currentTarget.contentDocument?.addEventListener('keydown', ({ key }) => {
    if (key === 'Escape') window.dispatchEvent(new KeyboardEvent('keydown', { key }))
  })

export default function DocumentPreview({ engine, item }) {
  const [page, setPage] = useState(null)
  const [message, setMessage] = useState('Carregando visualização…')

  useEffect(() => {
    let current = true
    setPage(null)
    setMessage('Carregando visualização…')
    engine
      .preview(item)
      .then((result) => {
        if (current) setPage(result)
      })
      .catch(() => {
        if (current) setMessage('Não foi possível mostrar este documento.')
      })
    return () => {
      current = false
    }
  }, [engine, item.id, item.options])

  return (
    <div className="fc-viewer fc-viewer-page">
      {page ? (
        <>
          {/* Sem allow-scripts, o conteúdo do arquivo não executa nada; allow-same-origin só deixa ouvir o Esc */}
          <iframe
            sandbox="allow-same-origin"
            srcDoc={page.html}
            title={`Prévia de ${item.file.name}`}
            onLoad={forwardEscape}
          />
          {page.truncated && <p className="fc-viewer-hint">Prévia do começo do documento</p>}
        </>
      ) : (
        <p className="fc-viewer-message">{message}</p>
      )}
    </div>
  )
}
