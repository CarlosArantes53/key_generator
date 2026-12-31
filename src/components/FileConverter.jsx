import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import '../styles/converter.css'
import {
  CONVERTERS,
  acceptedExtensions,
  findConverter,
  getExtension,
  getUnsupportedHint,
} from '../converters'
import { formatCount } from '../converters/format'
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
  kind: CONVERTERS[0].id,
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

const uniqueLabels = (formats) => [...new Set(formats.map(({ label }) => label))]

function FormatTags({ title, formats }) {
  return (
    <div>
      <dt>{title}</dt>
      <dd>
        <ul className="fc-tags">
          {uniqueLabels(formats).map((label) => (
            <li key={label} className="fc-tag">{label}</li>
          ))}
        </ul>
      </dd>
    </div>
  )
}

/** Escolhe o que converter. Cada tipo guarda a própria lista de arquivos. */
function KindSwitch({ active, items, disabled, onChange }) {
  return (
    <div className="fc-kinds" role="group" aria-label="O que você quer converter">
      {CONVERTERS.map((converter) => {
        const count = items.filter((item) => item.converter === converter).length
        return (
          <button
            key={converter.id}
            type="button"
            className={`fc-kind ${converter === active ? 'active' : ''}`}
            aria-pressed={converter === active}
            onClick={() => onChange(converter.id)}
            disabled={disabled}
          >
            <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d={converter.icon} />
            </svg>
            <span className="fc-kind-text">
              <strong>{converter.label}</strong>
              <span>{uniqueLabels(Object.values(converter.inputs)).slice(0, 4).join(', ')}…</span>
            </span>
            {count > 0 && (
              <span className="fc-kind-count" aria-label={formatCount(count, 'arquivo', 'arquivos')}>{count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Uma pasta solta na página chega junto com os arquivos, mas não pode ser lida como um deles. */
function splitDrop(dataTransfer) {
  const files = []
  const folders = []
  for (const item of dataTransfer.items) {
    if (item.kind !== 'file') continue
    const list = item.webkitGetAsEntry()?.isDirectory ? folders : files
    list.push(item.getAsFile())
  }
  return { files, folders }
}

function summarizeRun(done, total) {
  if (done === total) return `${done === 1 ? 'Arquivo convertido' : `${done} arquivos convertidos`}. O download começou.`
  if (total === 1) return 'Não foi possível converter o arquivo. Veja o motivo na lista.'
  return `${done} de ${total} arquivos convertidos. Veja o motivo das falhas na lista.`
}

const outputName = (filename, ext) => `${filename.slice(0, filename.lastIndexOf('.'))}.${ext}`

export default function FileConverter() {
  const [kind, setKind] = useState(session.kind)
  const [items, setItems] = useState(session.items)
  const [selection, setSelection] = useState({}) // { [id do conversor]: id do arquivo }
  const [targets, setTargets] = useState(session.targets)
  const [rejected, setRejected] = useState([])
  const [engines, setEngines] = useState({})
  const [phase, setPhase] = useState('idle') // idle | converting | packing
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState('')

  const running = phase !== 'idle'
  const converter = CONVERTERS.find(({ id }) => id === kind)
  const visible = items.filter((item) => item.converter === converter)
  const selected = visible.find(({ id }) => id === selection[kind]) || visible[0] || null

  const itemsRef = useRef(session.items)
  const enginesRef = useRef({})
  const runRef = useRef(0)
  const mountedRef = useRef(true)
  const inputRef = useRef(null)
  const dropzoneRef = useRef(null)
  const convertRef = useRef(null)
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

  const changeKind = useCallback((id) => {
    session.kind = id
    setKind(id)
    setRejected([])
    setNotice('')
  }, [])

  const setTarget = useCallback((converterId, outputId) => {
    session.targets = { ...session.targets, [converterId]: outputId }
    setTargets(session.targets)
  }, [])

  const addFiles = useCallback(
    (files, folders = []) => {
      const added = []
      const refused = folders.map(({ name }) => ({
        name,
        reason: 'é uma pasta. Abra a pasta e arraste os arquivos dela.',
      }))
      for (const file of files) {
        const ext = getExtension(file.name)
        const converter = findConverter(ext)
        if (!converter) {
          refused.push({ name: file.name, reason: `formato não suportado. ${getUnsupportedHint(ext) || ''}` })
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
      const elsewhere = added.filter((item) => item.converter.id !== session.kind)
      if (elsewhere.length && elsewhere.length === added.length) {
        // Só arquivos de outro tipo: mostra onde eles entraram
        changeKind(added[0].converter.id)
      } else {
        const labels = [...new Set(elsewhere.map((item) => item.converter.label))].join(' e ')
        setNotice(
          labels && `${formatCount(elsewhere.length, 'arquivo foi', 'arquivos foram')} para ${labels}.`
        )
      }
      setRejected(refused)
      if (!added.length) return
      for (const converter of new Set(added.map((item) => item.converter))) {
        if (itemsRef.current.some((item) => item.converter === converter)) continue
        // Lista nova: não sugere converter para o formato que o arquivo já tem
        const { ext } = added.find((item) => item.converter === converter)
        const { label } = converter.inputs[ext]
        const isTarget = ({ id }) => id === session.targets[converter.id]
        if (converter.outputs.find(isTarget).label === label) {
          setTarget(converter.id, converter.outputs.find((output) => output.label !== label).id)
        }
      }
      updateItems((list) => [...list, ...added])
      added.forEach(inspect)
    },
    [changeKind, inspect, setTarget, updateItems]
  )

  // Aceita arquivos soltos em qualquer ponto da ferramenta e impede o navegador de abri-los
  useEffect(() => {
    const hasFiles = (event) => event.dataTransfer?.types.includes('Files')
    const onDragOver = (event) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = running ? 'none' : 'copy'
      setDragging(true)
    }
    const onDragLeave = (event) => {
      if (!event.relatedTarget) setDragging(false)
    }
    const onDrop = (event) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setDragging(false)
      if (running) return
      const { files, folders } = splitDrop(event.dataTransfer)
      addFiles(files, folders)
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

  const select = (id) => setSelection((prev) => ({ ...prev, [kind]: id }))

  const removeItem = (id) => {
    const item = itemsRef.current.find((other) => other.id === id)
    engines[item.converter.id]?.abort(id)
    const position = visible.findIndex((other) => other.id === id)
    updateItems((list) => list.filter((other) => other.id !== id))
    if (selected.id === id) select((visible[position + 1] || visible[position - 1])?.id)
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
    for (const item of visible) engines[kind]?.abort(item.id)
    updateItems((list) => list.filter((item) => item.converter !== converter))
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

  const changeTarget = (outputId) => {
    if (outputId === targets[kind]) return
    setTarget(kind, outputId)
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
    if (running) return
    const run = ++runRef.current
    const list = visible.filter((item) => item.status === 'ready')
    const ids = new Set(list.map((item) => item.id))
    const output = converter.outputs.find(({ id }) => id === targets[kind])
    setPhase('converting')
    setNotice('')
    updateItems((all) =>
      all.map((item) => (ids.has(item.id) ? { ...item, result: { status: 'queued' } } : item))
    )

    for (const item of list) {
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

    const done = itemsRef.current.filter((item) => ids.has(item.id) && item.result?.status === 'done')
    const summary = summarizeRun(done.length, list.length)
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
    convertRef.current.focus() // o botão de cancelar some e levaria o foco junto
  }

  const readyCount = visible.filter((item) => item.status === 'ready').length
  const loading = visible.some((item) => item.status === 'loading')
  const converted = visible.filter((item) => item.result?.status === 'done')
  const finishedCount = visible.filter((item) => /done|error/.test(item.result?.status)).length
  const { outputs } = converter
  const target = outputs.find(({ id }) => id === targets[kind])
  const Preview = selected && PREVIEWS[kind]
  const engine = engines[kind]

  let convertLabel = 'Converter e baixar'
  if (phase === 'converting' && readyCount > 1) convertLabel = `Convertendo ${finishedCount + 1} de ${readyCount}…`
  else if (phase === 'converting') convertLabel = 'Convertendo…'
  else if (phase === 'packing') convertLabel = 'Montando o .zip…'
  else if (loading) convertLabel = 'Lendo arquivos…'
  else if (readyCount > 1) convertLabel = `Converter ${readyCount} arquivos e baixar .zip`

  return (
    <div className={`fc-layout ${visible.length ? '' : 'is-empty'} ${dragging ? 'is-dragging' : ''}`}>
      <KindSwitch active={converter} items={items} disabled={running} onChange={changeKind} />

      <section className="card fc-files" aria-labelledby="fc-files-title">
        <h3 id="fc-files-title" className="section-title">Arquivos</h3>

        <button
          ref={dropzoneRef}
          type="button"
          className="fc-dropzone"
          onClick={() => inputRef.current?.click()}
          disabled={running}
        >
          <strong>{dragging && !running ? 'Solte para adicionar' : 'Arraste arquivos ou clique para escolher'}</strong>
          <span>Nada é enviado: a conversão acontece no seu navegador.</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          accept={acceptedExtensions(converter)}
          onChange={(event) => {
            addFiles([...event.currentTarget.files])
            event.currentTarget.value = ''
          }}
        />

        {rejected.length > 0 && (
          <div className="fc-rejected" role="alert">
            {rejected.map(({ name, reason }, i) => (
              <p key={i}>
                <strong>{name}</strong>: {reason}
              </p>
            ))}
          </div>
        )}

        {visible.length === 0 ? (
          <dl className="fc-formats">
            <FormatTags title="Entrada" formats={Object.values(converter.inputs)} />
            <FormatTags title="Saída" formats={converter.outputs} />
          </dl>
        ) : (
          <>
            <ul ref={listRef} className="fc-list">
              {visible.map((item) => (
                <FileRow
                  key={item.id}
                  item={item}
                  selected={item === selected}
                  disabled={running}
                  onSelect={() => select(item.id)}
                  onRemove={() => removeItem(item.id)}
                />
              ))}
            </ul>
            {visible.length > 1 && (
              <button type="button" className="fc-link-btn" onClick={clearAll} disabled={running}>
                Remover todos
              </button>
            )}
          </>
        )}
      </section>

      {selected && (
        <section className="card fc-output" aria-labelledby="fc-output-title">
          <h3 id="fc-output-title" className="section-title">Conversão</h3>

          {Preview && selected.status !== 'error' && (
            <Suspense fallback={<div className="fc-viewer" />}>
              {engine ? <Preview engine={engine} item={selected} /> : <div className="fc-viewer" />}
            </Suspense>
          )}

          <SourceOptions item={selected} items={visible} disabled={running} onApply={applyOptions} />

          <div className="field">
            <span className="field-label" id="fc-target-label">Converter para</span>
            <div
              className="fc-targets"
              role="group"
              aria-labelledby="fc-target-label"
              style={{ '--fc-columns': outputs.length > 5 ? Math.ceil(outputs.length / 2) : outputs.length }}
            >
              {outputs.map((output) => (
                <button
                  key={output.id}
                  type="button"
                  className={`fc-target ${output === target ? 'active' : ''}`}
                  aria-pressed={output === target}
                  onClick={() => changeTarget(output.id)}
                  disabled={running}
                >
                  {output.label}
                </button>
              ))}
            </div>
            <p className="fc-hint">{target.hint}</p>
            {converter.note && <p className="fc-hint">{converter.note}</p>}
          </div>

          {/* Fica no lugar durante a conversão: um clique duplo não cancela e o foco do teclado não se perde */}
          <button
            ref={convertRef}
            type="button"
            className="fc-primary"
            onClick={convertAll}
            disabled={!readyCount || loading}
            aria-disabled={running}
          >
            {convertLabel}
          </button>
          {phase === 'converting' && (
            <button type="button" className="fc-secondary" onClick={cancel}>
              Cancelar conversão
            </button>
          )}
          {phase !== 'converting' && converted.length > 1 && (
            <button
              type="button"
              className="fc-secondary"
              onClick={() => !running && downloadAll(converted, 'O download começou.')}
              aria-disabled={running}
            >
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
