import { useState, useMemo, useRef, useCallback } from 'react'
import '../styles/qrcode.css'
import { encodeQrCode, QR_ECL_OPTIONS } from '../utils/qrcode'
import {
  QR_CONTENT_FORMATS,
  QR_MODULE_STYLES,
  QR_FINDER_OUTER_STYLES,
  QR_FINDER_INNER_STYLES,
  QR_ALIGNMENT_STYLES,
  QR_LOGO_BG_SHAPES,
  QR_STYLE_PRESETS,
  QR_BG_GRADIENT_SWATCHES,
  QR_BUILTIN_LOGOS,
  DEFAULT_QR_STYLE,
  buildQrPayload,
  buildQrSvgMarkup,
  exportQrPngBlob,
  buildStandaloneQrHtml,
  getBuiltinLogoDataUrl,
  svgMarkupToDataUrl,
  getContrastAssessment,
} from '../utils/qrRenderer'

const INITIAL_FIELDS = {
  url: 'https://github.com',
  text: 'DevSwiss — Canivete Suíço do Dev',
  wifiSsid: 'MinhaRedeWiFi',
  wifiPassword: '',
  wifiAuth: 'WPA',
  wifiHidden: false,
  vcardFirstName: 'Carlos',
  vcardLastName: 'Eduardo',
  vcardOrg: 'DevSwiss',
  vcardTitle: 'Software Engineer',
  vcardPhone: '+55 11 99999-9999',
  vcardEmail: 'dev@exemplo.com',
  vcardUrl: 'https://github.com',
  emailTo: 'contato@exemplo.com',
  emailSubject: 'Contato via QR Code',
  emailBody: 'Olá! Escaneie este QR Code.',
  whatsappPhone: '5511999999999',
  whatsappMessage: 'Olá! Vim pelo QR Code.',
}

const SUB_TABS = [
  { id: 'content', label: '📝 Conteúdo' },
  { id: 'geometry', label: '🔷 Geometria' },
  { id: 'colors', label: '🎨 Cores & Fundo' },
  { id: 'logo', label: '🖼️ Logo Central' },
]

const PNG_RESOLUTIONS = [
  { value: 1024, label: '1024px · HD' },
  { value: 2048, label: '2048px · 2K' },
  { value: 4096, label: '4096px · 4K Ultra' },
]

const MIN_VERSION_OPTIONS = [
  { value: 1, label: 'Auto (V1+)' },
  { value: 2, label: 'V2+ (com alinhamento)' },
  { value: 3, label: 'V3+ (29×29)' },
  { value: 5, label: 'V5+ (37×37)' },
  { value: 7, label: 'V7+ (45×45)' },
]

function ColorPickerField({ label, value, onChange, hint }) {
  return (
    <div className="qr-color-field">
      <div className="qr-color-label-row">
        <span className="qr-color-label">{label}</span>
        {hint && <span className="qr-color-hint">{hint}</span>}
      </div>
      <div className="qr-color-inputs">
        <label className="qr-swatch-wrap" title={`Selecionar ${label}`}>
          <input
            type="color"
            value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#000000'}
            onChange={(e) => onChange(e.target.value)}
          />
          <span className="qr-swatch-preview" style={{ background: value }} />
        </label>
        <input
          type="text"
          className="qr-hex-input"
          value={value}
          maxLength={7}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
        />
      </div>
    </div>
  )
}

export default function QrGenerator() {
  const [subTab, setSubTab] = useState('content')
  const [contentFormat, setContentFormat] = useState('url')
  const [fields, setFields] = useState(INITIAL_FIELDS)
  const [ecl, setEcl] = useState('H')
  const [minVersion, setMinVersion] = useState(2)
  const [style, setStyle] = useState(DEFAULT_QR_STYLE)
  const [pngResolution, setPngResolution] = useState(2048)
  const [exportTitle, setExportTitle] = useState('Meu QR Code')

  const [svgPasteOpen, setSvgPasteOpen] = useState(false)
  const [svgPasteText, setSvgPasteText] = useState('')
  const [logoError, setLogoError] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const fileInputRef = useRef(null)
  const feedbackTimerRef = useRef(null)

  const notify = useCallback((msg) => {
    setFeedback(msg)
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current)
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 2600)
  }, [])

  const updateField = (key, value) => {
    setFields((prev) => ({ ...prev, [key]: value }))
  }

  const updateStyle = (patch) => {
    setStyle((prev) => ({ ...prev, ...patch }))
  }

  const payload = useMemo(() => buildQrPayload(contentFormat, fields), [contentFormat, fields])

  const effectiveMinVersion = style.logoDataUrl ? Math.max(minVersion, 3) : minVersion

  const qrResult = useMemo(() => {
    try {
      const data = encodeQrCode(payload, { ecl, minVersion: effectiveMinVersion })
      return { qr: data, error: null }
    } catch (err) {
      return { qr: null, error: err?.message || 'Erro ao codificar QR Code.' }
    }
  }, [payload, ecl, effectiveMinVersion])

  const svgMarkup = useMemo(() => {
    if (!qrResult.qr) return ''
    return buildQrSvgMarkup(qrResult.qr, style, { includeLogoImage: true })
  }, [qrResult.qr, style])

  const contrastInfo = useMemo(() => getContrastAssessment(style), [style])

  const applyPreset = (preset) => {
    setStyle((prev) => ({ ...prev, ...preset.style }))
    notify(`Preset "${preset.name}" aplicado`)
  }

  const selectBuiltinLogo = (logoId) => {
    setLogoError(null)
    if (logoId === 'none') {
      updateStyle({ logoId: 'none', logoDataUrl: '', logoName: '' })
      return
    }
    const dataUrl = getBuiltinLogoDataUrl(logoId)
    const item = QR_BUILTIN_LOGOS.find((l) => l.id === logoId)
    updateStyle({
      logoId,
      logoDataUrl: dataUrl,
      logoName: item?.label || logoId,
    })
  }

  const handleLogoFile = (file) => {
    if (!file) return
    setLogoError(null)
    const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)
    const isRaster = /^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)
    if (!isSvg && !isRaster) {
      setLogoError('Formato não suportado. Envie uma imagem SVG, PNG, JPG ou WebP.')
      return
    }

    const reader = new FileReader()
    reader.onerror = () => setLogoError('Não foi possível ler o arquivo selecionado.')
    if (isSvg) {
      reader.onload = () => {
        try {
          const dataUrl = svgMarkupToDataUrl(String(reader.result || ''))
          updateStyle({ logoId: 'custom', logoDataUrl: dataUrl, logoName: file.name })
          notify(`Logo SVG "${file.name}" carregada`)
        } catch (err) {
          setLogoError(err.message)
        }
      }
      reader.readAsText(file)
    } else {
      reader.onload = () => {
        updateStyle({
          logoId: 'custom',
          logoDataUrl: String(reader.result || ''),
          logoName: file.name,
        })
        notify(`Imagem "${file.name}" carregada`)
      }
      reader.readAsDataURL(file)
    }
  }

  const handleApplyPastedSvg = () => {
    setLogoError(null)
    try {
      const dataUrl = svgMarkupToDataUrl(svgPasteText)
      updateStyle({ logoId: 'custom', logoDataUrl: dataUrl, logoName: 'svg-colado.svg' })
      setSvgPasteOpen(false)
      notify('SVG aplicado ao centro do QR Code')
    } catch (err) {
      setLogoError(err.message)
    }
  }

  const triggerDownload = (blob, filename) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const handleDownloadPng = async () => {
    if (!qrResult.qr) return
    setIsExporting(true)
    try {
      const blob = await exportQrPngBlob(qrResult.qr, style, pngResolution)
      triggerDownload(blob, `qrcode-${pngResolution}px.png`)
      notify(`PNG ${pngResolution}×${pngResolution}px baixado`)
    } catch (err) {
      notify(err?.message || 'Erro ao exportar PNG')
    } finally {
      setIsExporting(false)
    }
  }

  const handleDownloadHtml = () => {
    if (!qrResult.qr) return
    const html = buildStandaloneQrHtml(qrResult.qr, style, {
      title: exportTitle || 'QR Code',
      payload,
    })
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
    triggerDownload(blob, 'qrcode-vetorial.html')
    notify('HTML vetorial de alta qualidade baixado')
  }

  const handleDownloadSvg = () => {
    if (!svgMarkup) return
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' })
    triggerDownload(blob, 'qrcode-vetorial.svg')
    notify('SVG vetorial baixado')
  }

  const handleCopyPng = async () => {
    if (!qrResult.qr) return
    setIsExporting(true)
    try {
      const blob = await exportQrPngBlob(qrResult.qr, style, pngResolution)
      if (navigator.clipboard && typeof window.ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })])
        notify(`PNG (${pngResolution}px) copiado para a área de transferência`)
      } else {
        notify('Cópia de imagem não suportada neste navegador — use Baixar PNG')
      }
    } catch {
      notify('Não foi possível copiar a imagem PNG — use o botão Baixar PNG')
    } finally {
      setIsExporting(false)
    }
  }

  const handleCopyHtml = async () => {
    if (!qrResult.qr) return
    try {
      const html = buildStandaloneQrHtml(qrResult.qr, style, {
        title: exportTitle || 'QR Code',
        payload,
      })
      await navigator.clipboard.writeText(html)
      notify('Código HTML copiado para a área de transferência')
    } catch {
      notify('Falha ao copiar código HTML')
    }
  }

  return (
    <section className="qr-studio" aria-label="Gerador de QR Code">
      {/* Coluna Esquerda: Controles */}
      <div className="card qr-controls-card">
        <div className="section-title">// qr code studio · personalização</div>

        <div className="tabs qr-subtabs" role="tablist">
          {SUB_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={subTab === t.id}
              className={`tab ${subTab === t.id ? 'active' : ''}`}
              onClick={() => setSubTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 1. CONTEÚDO & FORMATO */}
        {subTab === 'content' && (
          <div className="qr-panel">
            <div className="field">
              <label>Formato do QR Code</label>
              <div className="qr-format-grid">
                {QR_CONTENT_FORMATS.map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    className={`qr-pill-btn ${contentFormat === fmt.id ? 'active' : ''}`}
                    onClick={() => setContentFormat(fmt.id)}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>

            {contentFormat === 'url' && (
              <div className="field">
                <label htmlFor="qr-url">URL de Destino</label>
                <input
                  id="qr-url"
                  type="url"
                  className="qr-input"
                  value={fields.url}
                  onChange={(e) => updateField('url', e.target.value)}
                  placeholder="https://seusite.com.br"
                />
              </div>
            )}

            {contentFormat === 'text' && (
              <div className="field">
                <label htmlFor="qr-text">Texto Livre (UTF-8)</label>
                <textarea
                  id="qr-text"
                  rows={4}
                  className="qr-textarea"
                  value={fields.text}
                  onChange={(e) => updateField('text', e.target.value)}
                  placeholder="Digite qualquer texto, token, chave ou mensagem..."
                />
              </div>
            )}

            {contentFormat === 'wifi' && (
              <div className="qr-form-grid">
                <div className="field">
                  <label htmlFor="qr-wifi-ssid">Nome da Rede (SSID)</label>
                  <input
                    id="qr-wifi-ssid"
                    type="text"
                    className="qr-input"
                    value={fields.wifiSsid}
                    onChange={(e) => updateField('wifiSsid', e.target.value)}
                    placeholder="Nome do Wi-Fi"
                  />
                </div>
                <div className="field">
                  <label htmlFor="qr-wifi-auth">Segurança</label>
                  <select
                    id="qr-wifi-auth"
                    className="qr-select"
                    value={fields.wifiAuth}
                    onChange={(e) => updateField('wifiAuth', e.target.value)}
                  >
                    <option value="WPA">WPA / WPA2 / WPA3</option>
                    <option value="WEP">WEP</option>
                    <option value="nopass">Sem senha (Aberta)</option>
                  </select>
                </div>
                {fields.wifiAuth !== 'nopass' && (
                  <div className="field qr-span-2">
                    <label htmlFor="qr-wifi-pass">Senha do Wi-Fi</label>
                    <input
                      id="qr-wifi-pass"
                      type="text"
                      className="qr-input"
                      value={fields.wifiPassword}
                      onChange={(e) => updateField('wifiPassword', e.target.value)}
                      placeholder="Senha da rede"
                    />
                  </div>
                )}
                <div className="field qr-span-2">
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={fields.wifiHidden}
                      onChange={(e) => updateField('wifiHidden', e.target.checked)}
                    />
                    <span className="check-box" />
                    Rede Oculta (Hidden SSID)
                  </label>
                </div>
              </div>
            )}

            {contentFormat === 'vcard' && (
              <div className="qr-form-grid">
                <div className="field">
                  <label htmlFor="qr-vc-fn">Nome</label>
                  <input
                    id="qr-vc-fn"
                    type="text"
                    className="qr-input"
                    value={fields.vcardFirstName}
                    onChange={(e) => updateField('vcardFirstName', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="qr-vc-ln">Sobrenome</label>
                  <input
                    id="qr-vc-ln"
                    type="text"
                    className="qr-input"
                    value={fields.vcardLastName}
                    onChange={(e) => updateField('vcardLastName', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="qr-vc-org">Empresa</label>
                  <input
                    id="qr-vc-org"
                    type="text"
                    className="qr-input"
                    value={fields.vcardOrg}
                    onChange={(e) => updateField('vcardOrg', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="qr-vc-title">Cargo</label>
                  <input
                    id="qr-vc-title"
                    type="text"
                    className="qr-input"
                    value={fields.vcardTitle}
                    onChange={(e) => updateField('vcardTitle', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="qr-vc-tel">Telefone</label>
                  <input
                    id="qr-vc-tel"
                    type="text"
                    className="qr-input"
                    value={fields.vcardPhone}
                    onChange={(e) => updateField('vcardPhone', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="qr-vc-mail">E-mail</label>
                  <input
                    id="qr-vc-mail"
                    type="email"
                    className="qr-input"
                    value={fields.vcardEmail}
                    onChange={(e) => updateField('vcardEmail', e.target.value)}
                  />
                </div>
                <div className="field qr-span-2">
                  <label htmlFor="qr-vc-url">Site / Portfólio</label>
                  <input
                    id="qr-vc-url"
                    type="url"
                    className="qr-input"
                    value={fields.vcardUrl}
                    onChange={(e) => updateField('vcardUrl', e.target.value)}
                  />
                </div>
              </div>
            )}

            {contentFormat === 'email' && (
              <div className="qr-form-grid">
                <div className="field qr-span-2">
                  <label htmlFor="qr-em-to">Destinatário</label>
                  <input
                    id="qr-em-to"
                    type="email"
                    className="qr-input"
                    value={fields.emailTo}
                    onChange={(e) => updateField('emailTo', e.target.value)}
                  />
                </div>
                <div className="field qr-span-2">
                  <label htmlFor="qr-em-sub">Assunto</label>
                  <input
                    id="qr-em-sub"
                    type="text"
                    className="qr-input"
                    value={fields.emailSubject}
                    onChange={(e) => updateField('emailSubject', e.target.value)}
                  />
                </div>
                <div className="field qr-span-2">
                  <label htmlFor="qr-em-body">Mensagem</label>
                  <textarea
                    id="qr-em-body"
                    rows={3}
                    className="qr-textarea"
                    value={fields.emailBody}
                    onChange={(e) => updateField('emailBody', e.target.value)}
                  />
                </div>
              </div>
            )}

            {contentFormat === 'whatsapp' && (
              <div className="qr-form-grid">
                <div className="field qr-span-2">
                  <label htmlFor="qr-wa-phone">Telefone com DDI + DDD (somente números)</label>
                  <input
                    id="qr-wa-phone"
                    type="text"
                    className="qr-input"
                    value={fields.whatsappPhone}
                    onChange={(e) => updateField('whatsappPhone', e.target.value)}
                    placeholder="5511999999999"
                  />
                </div>
                <div className="field qr-span-2">
                  <label htmlFor="qr-wa-msg">Mensagem Inicial</label>
                  <textarea
                    id="qr-wa-msg"
                    rows={3}
                    className="qr-textarea"
                    value={fields.whatsappMessage}
                    onChange={(e) => updateField('whatsappMessage', e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="qr-divider" />

            <div className="field">
              <label>Nível de Correção de Erros (ECC)</label>
              <div className="qr-ecc-grid">
                {QR_ECL_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`qr-ecc-btn ${ecl === opt.id ? 'active' : ''}`}
                    onClick={() => setEcl(opt.id)}
                    title={opt.desc}
                  >
                    <strong>{opt.label}</strong>
                    <span>{opt.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="qr-form-grid">
              <div className="field">
                <label htmlFor="qr-min-ver">Versão / Densidade Mínima</label>
                <select
                  id="qr-min-ver"
                  className="qr-select"
                  value={minVersion}
                  onChange={(e) => setMinVersion(Number(e.target.value))}
                >
                  {MIN_VERSION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>
                  Margem Externa (Quiet Zone) <span>{style.quietZone} mód.</span>
                </label>
                <input
                  type="range"
                  min={1}
                  max={6}
                  step={1}
                  value={style.quietZone}
                  onChange={(e) => updateStyle({ quietZone: Number(e.target.value) })}
                />
              </div>
            </div>
          </div>
        )}

        {/* 2. GEOMETRIA */}
        {subTab === 'geometry' && (
          <div className="qr-panel">
            <div className="field">
              <label>Presets Rápidos de Estilo</label>
              <div className="qr-presets-grid">
                {QR_STYLE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="qr-preset-btn"
                    onClick={() => applyPreset(preset)}
                  >
                    <span className="qr-preset-dots">
                      {preset.preview.map((col, idx) => (
                        <i key={idx} style={{ background: col }} />
                      ))}
                    </span>
                    <span>{preset.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="qr-divider" />

            <div className="field">
              <label>Geometria dos Módulos Menores (Corpo 1×1)</label>
              <div className="qr-format-grid">
                {QR_MODULE_STYLES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`qr-pill-btn ${style.moduleStyle === m.id ? 'active' : ''}`}
                    onClick={() => updateStyle({ moduleStyle: m.id })}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {style.moduleStyle !== 'liquid' && (
              <div className="field">
                <label>
                  Espessura / Escala dos Módulos <span>{style.moduleScale}%</span>
                </label>
                <input
                  type="range"
                  min={65}
                  max={100}
                  step={1}
                  value={style.moduleScale}
                  onChange={(e) => updateStyle({ moduleScale: Number(e.target.value) })}
                />
              </div>
            )}

            <div className="field">
              <label>Quadrado de Localização · Moldura Externa (7×7)</label>
              <div className="qr-format-grid">
                {QR_FINDER_OUTER_STYLES.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`qr-pill-btn ${style.finderOuterStyle === f.id ? 'active' : ''}`}
                    onClick={() => updateStyle({ finderOuterStyle: f.id })}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>Quadrado de Localização · Olho Interno (3×3)</label>
              <div className="qr-format-grid">
                {QR_FINDER_INNER_STYLES.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`qr-pill-btn ${style.finderInnerStyle === f.id ? 'active' : ''}`}
                    onClick={() => updateStyle({ finderInnerStyle: f.id })}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>Quadrados Menores de Alinhamento (5×5 + Centro)</label>
              <div className="qr-format-grid">
                {QR_ALIGNMENT_STYLES.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className={`qr-pill-btn ${style.alignmentStyle === a.id ? 'active' : ''}`}
                    onClick={() => updateStyle({ alignmentStyle: a.id })}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>
                Arredondamento dos Cantos do Fundo <span>{style.bgBorderRadius}%</span>
              </label>
              <input
                type="range"
                min={0}
                max={35}
                step={1}
                value={style.bgBorderRadius}
                onChange={(e) => updateStyle({ bgBorderRadius: Number(e.target.value) })}
              />
            </div>
          </div>
        )}

        {/* 3. CORES & FUNDO */}
        {subTab === 'colors' && (
          <div className="qr-panel">
            {/* Fundo */}
            <div className="qr-color-section">
              <div className="qr-subsection-title">Fundo do QR Code</div>
              <div className="qr-seg-row">
                {[
                  { id: 'solid', label: 'Sólido' },
                  { id: 'linear', label: 'Gradiente Linear' },
                  { id: 'radial', label: 'Gradiente Radial' },
                  { id: 'transparent', label: 'Transparente' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`qr-seg-btn ${style.bgType === opt.id ? 'active' : ''}`}
                    onClick={() => updateStyle({ bgType: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {style.bgType !== 'transparent' && (
                <>
                  <div className="qr-colors-row">
                    <ColorPickerField
                      label={style.bgType === 'solid' ? 'Cor de Fundo' : 'Cor Inicial'}
                      value={style.bgColor1}
                      onChange={(val) => updateStyle({ bgColor1: val })}
                    />
                    {style.bgType !== 'solid' && (
                      <ColorPickerField
                        label="Cor Final"
                        value={style.bgColor2}
                        onChange={(val) => updateStyle({ bgColor2: val })}
                      />
                    )}
                  </div>

                  {style.bgType === 'linear' && (
                    <div className="field">
                      <label>
                        Ângulo do Gradiente de Fundo <span>{style.bgAngle}°</span>
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        step={5}
                        value={style.bgAngle}
                        onChange={(e) => updateStyle({ bgAngle: Number(e.target.value) })}
                      />
                    </div>
                  )}

                  <div className="qr-swatches-bar">
                    {QR_BG_GRADIENT_SWATCHES.map((sw) => (
                      <button
                        key={sw.label}
                        type="button"
                        className="qr-bg-swatch-chip"
                        onClick={() =>
                          updateStyle({
                            bgType: sw.type,
                            bgColor1: sw.c1,
                            bgColor2: sw.c2,
                            bgAngle: sw.angle,
                          })
                        }
                        title={sw.label}
                      >
                        <span
                          className="qr-bg-swatch-dot"
                          style={{
                            background:
                              sw.type === 'solid'
                                ? sw.c1
                                : `linear-gradient(${sw.angle}deg, ${sw.c1}, ${sw.c2})`,
                          }}
                        />
                        {sw.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Módulos Menores */}
            <div className="qr-color-section">
              <div className="qr-subsection-title">Módulos Menores (Dados 1×1)</div>
              <div className="qr-seg-row">
                {[
                  { id: 'solid', label: 'Cor Sólida' },
                  { id: 'linear', label: 'Gradiente Linear' },
                  { id: 'radial', label: 'Gradiente Radial' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`qr-seg-btn ${style.dataFillType === opt.id ? 'active' : ''}`}
                    onClick={() => updateStyle({ dataFillType: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="qr-colors-row">
                <ColorPickerField
                  label={style.dataFillType === 'solid' ? 'Cor dos Módulos' : 'Cor 1'}
                  value={style.dataColor1}
                  onChange={(val) => updateStyle({ dataColor1: val })}
                />
                {style.dataFillType !== 'solid' && (
                  <ColorPickerField
                    label="Cor 2"
                    value={style.dataColor2}
                    onChange={(val) => updateStyle({ dataColor2: val })}
                  />
                )}
              </div>
              {style.dataFillType === 'linear' && (
                <div className="field">
                  <label>
                    Ângulo do Gradiente dos Módulos <span>{style.dataAngle}°</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={5}
                    value={style.dataAngle}
                    onChange={(e) => updateStyle({ dataAngle: Number(e.target.value) })}
                  />
                </div>
              )}
            </div>

            {/* Quadrados de Localização */}
            <div className="qr-color-section">
              <div className="qr-subsection-header">
                <span className="qr-subsection-title">Quadrados de Localização (7×7 &amp; 3×3)</span>
                <label className="qr-inline-toggle">
                  <input
                    type="checkbox"
                    checked={style.customFinderColors}
                    onChange={(e) => updateStyle({ customFinderColors: e.target.checked })}
                  />
                  <span>Personalizar</span>
                </label>
              </div>
              {style.customFinderColors && (
                <>
                  <div className="qr-colors-row">
                    <ColorPickerField
                      label="Moldura Externa (7×7)"
                      value={style.finderOuterColor}
                      onChange={(val) => updateStyle({ finderOuterColor: val })}
                    />
                    <ColorPickerField
                      label="Olho Interno (3×3)"
                      value={style.finderInnerColor}
                      onChange={(val) => updateStyle({ finderInnerColor: val })}
                    />
                  </div>
                  <label className="check-label qr-mt-sm">
                    <input
                      type="checkbox"
                      checked={style.finderPerCorner}
                      onChange={(e) => updateStyle({ finderPerCorner: e.target.checked })}
                    />
                    <span className="check-box" />
                    Cor individual para cada um dos 3 cantos (SE / SD / IE)
                  </label>
                  {style.finderPerCorner && (
                    <div className="qr-colors-row qr-colors-3 qr-mt-sm">
                      <ColorPickerField
                        label="Sup. Esquerdo"
                        value={style.finderColorTL}
                        onChange={(val) => updateStyle({ finderColorTL: val })}
                      />
                      <ColorPickerField
                        label="Sup. Direito"
                        value={style.finderColorTR}
                        onChange={(val) => updateStyle({ finderColorTR: val })}
                      />
                      <ColorPickerField
                        label="Inf. Esquerdo"
                        value={style.finderColorBL}
                        onChange={(val) => updateStyle({ finderColorBL: val })}
                      />
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Quadrados Menores de Alinhamento & Timing */}
            <div className="qr-color-section">
              <div className="qr-subsection-header">
                <span className="qr-subsection-title">Quadrados Menores (Alinhamento &amp; Timing)</span>
                <label className="qr-inline-toggle">
                  <input
                    type="checkbox"
                    checked={style.customAlignmentColors}
                    onChange={(e) => updateStyle({ customAlignmentColors: e.target.checked })}
                  />
                  <span>Personalizar</span>
                </label>
              </div>
              {style.customAlignmentColors && (
                <div className="qr-colors-row">
                  <ColorPickerField
                    label="Anel de Alinhamento (5×5)"
                    value={style.alignmentOuterColor}
                    onChange={(val) => updateStyle({ alignmentOuterColor: val })}
                  />
                  <ColorPickerField
                    label="Centro de Alinhamento (1×1)"
                    value={style.alignmentInnerColor}
                    onChange={(val) => updateStyle({ alignmentInnerColor: val })}
                  />
                </div>
              )}

              <div className="qr-mt-sm">
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={style.customTimingColor}
                    onChange={(e) => updateStyle({ customTimingColor: e.target.checked })}
                  />
                  <span className="check-box" />
                  Cor dedicada para os módulos de Timing (linha guia 1×1)
                </label>
                {style.customTimingColor && (
                  <div className="qr-mt-sm">
                    <ColorPickerField
                      label="Cor do Timing"
                      value={style.timingColor}
                      onChange={(val) => updateStyle({ timingColor: val })}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 4. LOGO CENTRAL */}
        {subTab === 'logo' && (
          <div className="qr-panel">
            <div className="field">
              <label>Ícones SVG Prontos</label>
              <div className="qr-logo-grid">
                {QR_BUILTIN_LOGOS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`qr-logo-chip ${style.logoId === item.id ? 'active' : ''}`}
                    onClick={() => selectBuiltinLogo(item.id)}
                  >
                    {item.svg ? (
                      <img src={svgMarkupToDataUrl(item.svg)} alt="" className="qr-logo-thumb" />
                    ) : (
                      <span className="qr-logo-none">∅</span>
                    )}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>Enviar Imagem ou SVG Personalizado</label>
              <div
                className={`qr-dropzone ${dragOver ? 'is-drag' : ''}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragOver(true)
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragOver(false)
                  handleLogoFile(e.dataTransfer?.files?.[0])
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".svg,image/svg+xml,image/png,image/jpeg,image/webp"
                  hidden
                  onChange={(e) => {
                    handleLogoFile(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
                <div className="qr-dropzone-text">
                  <strong>Clique para selecionar</strong> ou arraste um arquivo <code>.svg</code>,{' '}
                  <code>.png</code>, <code>.jpg</code> ou <code>.webp</code>
                </div>
                {style.logoName && (
                  <div className="qr-dropzone-active">Ativa: {style.logoName}</div>
                )}
              </div>

              <div className="qr-logo-actions-row">
                <button
                  type="button"
                  className="ssh-action-btn"
                  onClick={() => setSvgPasteOpen((v) => !v)}
                >
                  {svgPasteOpen ? 'Fechar editor SVG' : '✂️ Colar código <svg>'}
                </button>
                {style.logoDataUrl && (
                  <button
                    type="button"
                    className="ssh-action-btn"
                    onClick={() => selectBuiltinLogo('none')}
                  >
                    🗑️ Remover logo
                  </button>
                )}
              </div>

              {svgPasteOpen && (
                <div className="qr-svg-paste-box">
                  <textarea
                    rows={4}
                    className="qr-textarea"
                    value={svgPasteText}
                    onChange={(e) => setSvgPasteText(e.target.value)}
                    placeholder='<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">...</svg>'
                  />
                  <button type="button" className="btn-check" onClick={handleApplyPastedSvg}>
                    Aplicar SVG no Centro
                  </button>
                </div>
              )}

              {logoError && <div className="ssh-error qr-mt-sm">{logoError}</div>}
            </div>

            {style.logoDataUrl && (
              <>
                {ecl !== 'H' && (
                  <div className="qr-warn-banner">
                    <span>
                      Com logo no centro, recomenda-se correção <strong>H (30%)</strong> para garantir
                      leitura.
                    </span>
                    <button
                      type="button"
                      className="ssh-action-btn"
                      onClick={() => setEcl('H')}
                    >
                      Mudar para H
                    </button>
                  </div>
                )}

                <div className="qr-form-grid">
                  <div className="field">
                    <label>
                      Tamanho da Logo <span>{style.logoSize}%</span>
                    </label>
                    <input
                      type="range"
                      min={12}
                      max={30}
                      step={1}
                      value={style.logoSize}
                      onChange={(e) => updateStyle({ logoSize: Number(e.target.value) })}
                    />
                  </div>
                  <div className="field">
                    <label>
                      Margem da Placa <span>{style.logoPadding} mód.</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.25}
                      value={style.logoPadding}
                      onChange={(e) => updateStyle({ logoPadding: Number(e.target.value) })}
                    />
                  </div>
                </div>

                <div className="field">
                  <label>Forma da Placa Central</label>
                  <div className="qr-format-grid">
                    {QR_LOGO_BG_SHAPES.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className={`qr-pill-btn ${style.logoBgShape === s.id ? 'active' : ''}`}
                        onClick={() => updateStyle({ logoBgShape: s.id })}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="qr-colors-row">
                  {style.logoBgShape !== 'none' && (
                    <ColorPickerField
                      label="Cor da Placa Central"
                      value={style.logoBgColor}
                      onChange={(val) => updateStyle({ logoBgColor: val })}
                    />
                  )}
                  <div className="field qr-excavate-wrap">
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={style.logoExcavate}
                        onChange={(e) => updateStyle({ logoExcavate: e.target.checked })}
                      />
                      <span className="check-box" />
                      Escavar módulos atrás da logo
                    </label>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Coluna Direita: Preview Sticky & Exportação HD */}
      <aside className="card qr-preview-card">
        <div className="qr-preview-head">
          <div className="section-title">// pré-visualização ao vivo</div>
          <span className={`qr-contrast-badge lvl-${contrastInfo.level}`}>
            {contrastInfo.message}
          </span>
        </div>

        <div className="qr-stage">
          {qrResult.error ? (
            <div className="ssh-error">{qrResult.error}</div>
          ) : (
            <div
              className="qr-svg-preview"
              dangerouslySetInnerHTML={{ __html: svgMarkup }}
            />
          )}
        </div>

        {qrResult.qr && (
          <div className="qr-meta-chips">
            <span className="qr-meta-chip">
              V{qrResult.qr.version} · {qrResult.qr.size}×{qrResult.qr.size}
            </span>
            <span className="qr-meta-chip">ECC {qrResult.qr.ecl}</span>
            <span className="qr-meta-chip">Máscara #{qrResult.qr.mask}</span>
            <span className="qr-meta-chip">
              {qrResult.qr.alignmentCenters.length} alinhamento(s)
            </span>
            <span className="qr-meta-chip">{qrResult.qr.byteLength} bytes</span>
          </div>
        )}

        <div className="qr-export-box">
          <div className="field">
            <label htmlFor="qr-export-title">Título para Exportação HTML</label>
            <input
              id="qr-export-title"
              type="text"
              className="qr-input"
              value={exportTitle}
              onChange={(e) => setExportTitle(e.target.value)}
              placeholder="Nome do QR Code"
            />
          </div>

          <div className="field">
            <label>Resolução do PNG</label>
            <div className="qr-seg-row">
              {PNG_RESOLUTIONS.map((res) => (
                <button
                  key={res.value}
                  type="button"
                  className={`qr-seg-btn ${pngResolution === res.value ? 'active' : ''}`}
                  onClick={() => setPngResolution(res.value)}
                >
                  {res.label}
                </button>
              ))}
            </div>
          </div>

          <div className="qr-export-primary">
            <button
              type="button"
              className="btn-gen"
              disabled={!qrResult.qr || isExporting}
              onClick={handleDownloadPng}
            >
              {isExporting ? '⏳ RENDERIZANDO...' : `⬇️ BAIXAR PNG (${pngResolution}PX)`}
            </button>
            <button
              type="button"
              className="qr-btn-html"
              disabled={!qrResult.qr}
              onClick={handleDownloadHtml}
            >
              🌐 BAIXAR HTML HD
            </button>
          </div>

          <div className="qr-export-secondary">
            <button
              type="button"
              className="ssh-action-btn"
              disabled={!qrResult.qr}
              onClick={handleDownloadSvg}
            >
              ⬇️ Baixar SVG
            </button>
            <button
              type="button"
              className="ssh-action-btn"
              disabled={!qrResult.qr || isExporting}
              onClick={handleCopyPng}
            >
              📋 Copiar PNG
            </button>
            <button
              type="button"
              className="ssh-action-btn"
              disabled={!qrResult.qr}
              onClick={handleCopyHtml}
            >
              📋 Copiar HTML
            </button>
          </div>

          {feedback && <div className="qr-feedback">{feedback}</div>}
        </div>
      </aside>
    </section>
  )
}
