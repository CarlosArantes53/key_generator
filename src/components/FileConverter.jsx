import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import '../styles/converter.css'
import {
  ACCEPTED_EXTENSIONS,
  CONVERTERS,
  findConverter,
  getExtension,
  getUnsupportedHint,
} from '../converters'
import { downloadBlob, zipFiles } from '../utils/download'

function PreviewUnavailable() {
  return (
    <div className="fc-viewer">
      <p className="fc-viewer-message">
        Não foi possível carregar a visualização. A conversão funciona normalmente.
      </p>
    </div>
  )
}

const PREVIEWS = Object.fromEntries(
  CONVERTERS.filter((converter) => converter.loadPreview).map((converter) => [
    converter.id,
    lazy(() => converter.loadPreview().catch(() => ({ default: PreviewUnavailable }))),
  ])
)

let nextItemId = 1

// Guarda a lista enquanto a página está aberta, para trocar de ferramenta sem perder os arquivos
const session = {
  items: [],
  targets: Object.fromEntries(CONVERTERS.map((converter) => [converter.id, converter.outputs[0].id])),
}

function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: unit ? 1 : 0 })} ${units[unit]}`
}

function FormatTags({ title, formats }) {
  const labels = [...new Set(formats.map((format) => format.label))]
  return (
    <dd>
      <span className="fc-formats-title">{title}</span>
      <ul className="fc-tags">
        {labels.map((label) => (
          <li key={label} className="fc-tag">{label}</li>
        ))}
      </ul>
    </dd>
  )
}

const outputName = (filename, ext) => `${filename.slice(0, filename.lastIndexOf('.'))}.${ext}`

export default function FileConverter() {
  const [items, setItems] = useState(session.items)
  const [selectedId, setSelectedId] = useState(session.items[0]?.id ?? null)
  const [targets, setTargets] = useState(session.targets)
  const [rejected, setRejected] = useState([])
  const [engines, setEngines] = useState({})
  const [phase, setPhase] = useState('idle') // idle | converting | packing
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState('')

  const running = phase !== 'idle'

  const itemsRef = useRef(session.items)
  const enginesRef = useRef({})
  const runRef = useRef(0)
  const mountedRef = useRef(true)
  const inputRef = useRef(null)
  const dropzoneRef = useRef(null)
  const listRef = useRef(null)
  const removedPositionRef = useRef(null)

  const updateItems = useCallback((update) => {
    itemsRef.current = update(itemsRef.current)
    session.items = itemsRef.current
    setItems(itemsRef.current)
  }, [])

  const patchItem = useCallback(
    (id, patch) =>
      updateItems((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item))),
    [updateItems]
  )

  const getEngine = useCallback((converter) => {
    enginesRef.current[converter.id] ??= converter.createEngine().then(
      (engine) => {
        if (mountedRef.current) setEngines((prev) => ({ ...prev, [converter.id]: engine }))
        return engine
      },
      (error) => {
        console.error(error)
        delete enginesRef.current[converter.id] // permite tentar de novo
        throw new Error('Não foi possível carregar o conversor. Verifique a conexão e tente de novo.')
      }
    )
    return enginesRef.current[converter.id]
  }, [])

  useEffect(
    () => () => {
      mountedRef.current = false
      runRef.current++
      for (const promise of Object.values(enginesRef.current)) {
        promise.then((engine) => engine.dispose()).catch(() => {})
      }
    },
    []
  )

  const inspect = useCallback(
    async (item) => {
      // As opções podem mudar durante a leitura: só vale a resposta da versão atual
      const isCurrent = () =>
        mountedRef.current &&
        itemsRef.current.some((other) => other.id === item.id && other.options === item.options)
      try {
        const engine = await getEngine(item.converter)
        if (!isCurrent()) return
        const info = await engine.inspect(item)
        if (isCurrent()) patchItem(item.id, { status: 'ready', info })
      } catch (error) {
        if (!isCurrent()) return
        patchItem(item.id, { status: 'error', error: error.message })
        setNotice(`Não foi possível ler ${item.file.name}. Veja o motivo na lista.`)
      }
    },
    [getEngine, patchItem]
  )

  // Ao voltar para a ferramenta, retoma o que ficou pela metade quando ela foi fechada
  useEffect(() => {
    updateItems((list) =>
      list.map((item) => (item.result && !item.result.blob ? { ...item, result: null } : item))
    )
    for (const item of itemsRef.current) {
      if (item.status === 'loading') inspect(item)
    }
    // A visualização precisa do conversor mesmo que nada tenha de ser lido de novo
    for (const converter of new Set(itemsRef.current.map((item) => item.converter))) {
      getEngine(converter).catch(() => {})
    }
  }, [getEngine, inspect, updateItems])

  const addFiles = useCallback(
    (fileList) => {
      const added = []
      const refused = []
      for (const file of fileList) {
        const ext = getExtension(file.name)
        const converter = findConverter(ext)
        if (!converter) {
          refused.push({ name: file.name, hint: getUnsupportedHint(ext) })
          continue
        }
        added.push({
          id: nextItemId++,
          file,
          ext,
          converter,
          options: { ...converter.inputs[ext].options },
          status: 'loading',
          info: null,
          error: '',
          result: null,
        })
      }
      setRejected(refused)
      setNotice('')
      if (!added.length) return
      updateItems((list) => [...list, ...added])
      setSelectedId((current) => current ?? added[0].id)
      added.forEach(inspect)
    },
    [inspect, updateItems]
  )

  // Aceita arquivos soltos em qualquer ponto da ferramenta e impede o navegador de abri-los
  useEffect(() => {
    const hasFiles = (event) => event.dataTransfer?.types.includes('Files')
    const onDragOver = (event) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = running ? 'none' : 'copy'
      setDragging(!running)
    }
    const onDragLeave = (event) => {
      if (!event.relatedTarget) setDragging(false)
    }
    const onDrop = (event) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setDragging(false)
      if (!running) addFiles(event.dataTransfer.files)
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [addFiles, running])

  const removeItem = (id) => {
    const item = itemsRef.current.find((other) => other.id === id)
    engines[item.converter.id]?.abort(id)
    const position = itemsRef.current.indexOf(item)
    updateItems((list) => list.filter((other) => other.id !== id))
    if (selectedId === id) {
      const rest = itemsRef.current
      setSelectedId((rest[position] || rest[position - 1])?.id ?? null)
    }
    removedPositionRef.current = position
  }

  // O botão clicado some com a linha: leva o foco para o vizinho em vez de perdê-lo
  useEffect(() => {
    const position = removedPositionRef.current
    if (position === null) return
    removedPositionRef.current = null
    const buttons = listRef.current?.querySelectorAll('.fc-remove') || []
    const target = buttons[Math.min(position, buttons.length - 1)] || dropzoneRef.current
    target?.focus()
  }, [items])

  const clearAll = () => {
    for (const item of itemsRef.current) engines[item.converter.id]?.abort(item.id)
    updateItems(() => [])
    setSelectedId(null)
    setRejected([])
    setNotice('')
    dropzoneRef.current?.focus()
  }

  const applyOptions = (ids, options) => {
    const changed = []
    setNotice('')
    updateItems((list) =>
      list.map((item) => {
        if (!ids.includes(item.id)) return item
        engines[item.converter.id]?.abort(item.id)
        const next = { ...item, options: { ...item.options, ...options }, status: 'loading', error: '', result: null }
        changed.push(next)
        return next
      })
    )
    changed.forEach(inspect)
  }

  const changeTarget = (converter, outputId) => {
    if (outputId === targets[converter.id]) return
    session.targets = { ...targets, [converter.id]: outputId }
    setTargets(session.targets)
    setNotice('')
    updateItems((list) =>
      list.map((item) => (item.converter === converter ? { ...item, result: null } : item))
    )
  }

  const downloadAll = async (list, successNotice) => {
    const files = list.map(({ result }) => ({ blob: result.blob, name: result.name }))
    try {
      if (files.length === 1) {
        downloadBlob(files[0].blob, files[0].name)
      } else {
        setPhase('packing')
        const zip = await zipFiles(files)
        if (!mountedRef.current) return
        downloadBlob(zip, 'arquivos-convertidos.zip')
      }
      setNotice(successNotice)
    } catch (error) {
      console.error(error)
      setNotice('Não foi possível montar o .zip. Baixe os arquivos um a um na lista.')
    } finally {
      setPhase('idle')
    }
  }

  const convertAll = async () => {
    const run = ++runRef.current
    const list = itemsRef.current.filter((item) => item.status === 'ready')
    const ids = new Set(list.map((item) => item.id))
    setPhase('converting')
    setNotice('')
    updateItems((all) =>
      all.map((item) => (ids.has(item.id) ? { ...item, result: { status: 'queued' } } : item))
    )

    for (const item of list) {
      const output = item.converter.outputs.find(({ id }) => id === targets[item.converter.id])
      patchItem(item.id, { result: { status: 'running' } })
      let result
      try {
        const engine = await getEngine(item.converter)
        const { blob, warnings } = await engine.convert(item, output.id)
        result = { status: 'done', blob, warnings, name: outputName(item.file.name, output.ext) }
      } catch (error) {
        result = { status: 'error', error: error.message }
      }
      if (run !== runRef.current) return
      patchItem(item.id, { result })
    }

    const done = itemsRef.current.filter((item) => item.result?.status === 'done')
    const summary =
      done.length < list.length
        ? `${done.length} de ${list.length} arquivos convertidos. Veja o motivo das falhas na lista.`
        : `${done.length === 1 ? 'Arquivo convertido' : `${done.length} arquivos convertidos`}. O download começou.`
    if (done.length) {
      await downloadAll(done, summary)
    } else {
      setPhase('idle')
      setNotice(summary)
    }
  }

  const cancel = () => {
    runRef.current++
    for (const item of itemsRef.current) {
      if (item.result?.status === 'running') engines[item.converter.id]?.abort(item.id, 'convert')
    }
    updateItems((list) =>
      list.map((item) => (item.result && item.result.status !== 'done' ? { ...item, result: null } : item))
    )
    setPhase('idle')
    setNotice('Conversão cancelada.')
  }

  const selected = items.find((item) => item.id === selectedId) || null
  const readyCount = items.filter((item) => item.status === 'ready').length
  const loading = items.some((item) => item.status === 'loading')
  const converted = items.filter((item) => item.result?.status === 'done')
  const activeConverters = CONVERTERS.filter((converter) =>
    items.some((item) => item.converter === converter)
  )
  const Preview = selected && PREVIEWS[selected.converter.id]
  const selectedEngine = selected && engines[selected.converter.id]

  let convertLabel = 'Converter e baixar'
  if (phase === 'converting') convertLabel = 'Convertendo…'
  else if (phase === 'packing') convertLabel = 'Montando o .zip…'
  else if (loading) convertLabel = 'Lendo arquivos…'
  else if (readyCount > 1) convertLabel = `Converter ${readyCount} arquivos e baixar .zip`

  return (
    <div className={`fc-layout ${items.length ? '' : 'is-empty'}`}>
      <section className="card fc-files" aria-labelledby="fc-files-title">
        <h3 id="fc-files-title" className="section-title">Arquivos</h3>

        <button
          ref={dropzoneRef}
          type="button"
          className={`fc-dropzone ${dragging ? 'is-dragging' : ''}`}
          onClick={() => inputRef.current?.click()}
          disabled={running}
        >
          <strong>{dragging ? 'Solte para adicionar' : 'Arraste arquivos ou clique para escolher'}</strong>
          <span>Nada é enviado: a conversão acontece no seu navegador.</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          accept={ACCEPTED_EXTENSIONS}
          onChange={(event) => {
            addFiles([...event.currentTarget.files])
            event.currentTarget.value = ''
          }}
        />

        {rejected.length > 0 && (
          <div className="fc-rejected" role="alert">
            {rejected.map(({ name, hint }, i) => (
              <p key={i}>
                <strong>{name}</strong>: formato não suportado. {hint}
              </p>
            ))}
          </div>
        )}

        {items.length === 0 ? (
          <dl className="fc-formats">
            {CONVERTERS.map((converter) => (
              <div key={converter.id}>
                <dt>{converter.label}</dt>
                <FormatTags title="Entrada" formats={Object.values(converter.inputs)} />
                <FormatTags title="Saída" formats={converter.outputs} />
              </div>
            ))}
          </dl>
        ) : (
          <>
            <ul ref={listRef} className="fc-list">
              {items.map((item) => (
                <FileRow
                  key={item.id}
                  item={item}
                  selected={item.id === selectedId}
                  disabled={running}
                  onSelect={() => setSelectedId(item.id)}
                  onRemove={() => removeItem(item.id)}
                />
              ))}
            </ul>
            {items.length > 1 && (
              <button type="button" className="fc-link-btn" onClick={clearAll} disabled={running}>
                Remover todos
              </button>
            )}
          </>
        )}
      </section>

      {items.length > 0 && (
        <section className="card fc-output" aria-labelledby="fc-output-title">
          <h3 id="fc-output-title" className="section-title">Conversão</h3>

          {Preview && selected.status !== 'error' && (
            <Suspense fallback={<div className="fc-viewer" />}>
              {selectedEngine ? <Preview engine={selectedEngine} item={selected} /> : <div className="fc-viewer" />}
            </Suspense>
          )}

          {selected && (
            <SourceOptions
              item={selected}
              items={items}
              disabled={running}
              onApply={applyOptions}
            />
          )}

          {activeConverters.map((converter) => {
            const target = converter.outputs.find(({ id }) => id === targets[converter.id])
            return (
              <div key={converter.id} className="field">
                <span className="field-label" id={`fc-target-${converter.id}`}>
                  {activeConverters.length > 1 ? `Converter ${converter.label} para` : 'Converter para'}
                </span>
                <div className="fc-targets" role="group" aria-labelledby={`fc-target-${converter.id}`}>
                  {converter.outputs.map((output) => (
                    <button
                      key={output.id}
                      type="button"
                      className={`fc-target ${output === target ? 'active' : ''}`}
                      aria-pressed={output === target}
                      onClick={() => changeTarget(converter, output.id)}
                      disabled={running}
                    >
                      {output.label}
                    </button>
                  ))}
                </div>
                <p className="fc-hint">{target.hint}</p>
              </div>
            )
          })}

          {/* O botão principal fica no lugar durante a conversão: um clique duplo não cancela */}
          <button
            type="button"
            className="fc-primary"
            onClick={convertAll}
            disabled={!readyCount || loading || running}
          >
            {convertLabel}
          </button>
          {phase === 'converting' && (
            <button type="button" className="fc-secondary" onClick={cancel}>
              Cancelar conversão
            </button>
          )}
          {!running && converted.length > 1 && (
            <button type="button" className="fc-secondary" onClick={() => downloadAll(converted, 'O download começou.')}>
              Baixar .zip novamente
            </button>
          )}
          <p className="fc-notice" role="status">{notice}</p>
        </section>
      )}
    </div>
  )
}

function getRowState({ status, error, result }) {
  if (status === 'loading') return { text: 'Lendo…' }
  if (status === 'error') return { text: error, tone: 'is-error' }
  if (result?.status === 'queued') return { text: 'Na fila' }
  if (result?.status === 'running') return { text: 'Convertendo…' }
  if (result?.status === 'error') return { text: result.error, tone: 'is-error' }
  if (result?.status === 'done') return { text: `Pronto · ${formatBytes(result.blob.size)}`, tone: 'is-done' }
  return null
}

function FileRow({ item, selected, disabled, onSelect, onRemove }) {
  const { file, ext, converter, info, result } = item
  const state = getRowState(item)
  const warnings = [...new Set([...(info?.warnings || []), ...(result?.warnings || [])])]
  return (
    <li className={`fc-row ${selected ? 'is-selected' : ''}`}>
      <button type="button" className="fc-row-main" onClick={onSelect} aria-pressed={selected}>
        <span className="fc-badge">{converter.inputs[ext].label}</span>
        <span className="fc-row-text">
          <span className="fc-name" title={file.name}>{file.name}</span>
          <span className="fc-facts">
            {[formatBytes(file.size), ...(info?.facts || [])].join(' · ')}
          </span>
          {state && <span className={`fc-state ${state.tone || ''}`}>{state.text}</span>}
          {warnings.map((warning) => (
            <span key={warning} className="fc-warning">{warning}</span>
          ))}
        </span>
      </button>
      <span className="fc-row-actions">
        {result?.status === 'done' && (
          <button
            type="button"
            className="fc-link-btn"
            onClick={() => downloadBlob(result.blob, result.name)}
            aria-label={`Baixar ${result.name}`}
          >
            Baixar
          </button>
        )}
        <button
          type="button"
          className="fc-remove"
          onClick={onRemove}
          disabled={disabled}
          aria-label={`Remover ${file.name}`}
        >
          ×
        </button>
      </span>
    </li>
  )
}

function SourceOptions({ item, items, disabled, onApply }) {
  const { converter, options, id } = item
  const optionIds = Object.keys(options)
  if (!optionIds.length) return null
  // "Aplicar a todos" só alcança arquivos do mesmo tipo de opções
  const siblings = items.filter(
    (other) => other.converter === converter && Object.keys(other.options).join() === optionIds.join()
  )
  const differs = siblings.some((other) => optionIds.some((key) => other.options[key] !== options[key]))

  return (
    <div className="fc-options">
      {optionIds.map((optionId) => {
        const { label, choices } = converter.options[optionId]
        return (
          <label key={optionId} className="fc-option">
            {label}
            <select
              value={options[optionId]}
              onChange={(event) => onApply([id], { [optionId]: event.currentTarget.value })}
              disabled={disabled}
            >
              {choices.map(([value, text]) => (
                <option key={value} value={value}>{text}</option>
              ))}
            </select>
          </label>
        )
      })}
      {differs && (
        <button
          type="button"
          className="fc-link-btn"
          onClick={() => onApply(siblings.map((other) => other.id), options)}
          disabled={disabled}
        >
          Aplicar aos {siblings.length} arquivos semelhantes
        </button>
      )}
    </div>
  )
}
