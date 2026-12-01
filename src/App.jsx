import { useState } from 'react'
import Header from './components/Header'
import GeneratorCard from './components/GeneratorCard'
import OutputCard from './components/OutputCard'
import SshOutputCard from './components/SshOutputCard'
import EntropyMeter from './components/EntropyMeter'
import EntropyTable from './components/EntropyTable'
import GitCompare from './components/GitCompare'
import QrGenerator from './components/QrGenerator'
import Footer from './components/Footer'

export default function App() {
  const [activeTool, setActiveTool] = useState('keygen')
  const [keygenTab, setKeygenTab] = useState('password')
  const [results, setResults] = useState([])
  const [sshResult, setSshResult] = useState(null)

  return (
    <div className={`app-shell ${activeTool === 'gitcompare' ? 'is-wide' : ''}`}>
      <Header activeTool={activeTool} onSelectTool={setActiveTool} />

      {activeTool === 'keygen' && (
        <main className="wrap">
          <GeneratorCard
            onResults={setResults}
            onSshResult={setSshResult}
            onTabChange={setKeygenTab}
          />
          <OutputCard results={results} />
          <SshOutputCard result={sshResult} />
          {keygenTab !== 'openssh' && (
            <>
              <EntropyMeter />
              <EntropyTable />
            </>
          )}
        </main>
      )}

      {activeTool === 'gitcompare' && (
        <main className="wrap wrap-wide">
          <GitCompare />
        </main>
      )}

      {activeTool === 'qrcode' && (
        <main className="wrap wrap-qr">
          <QrGenerator />
        </main>
      )}

      <Footer activeTool={activeTool} />
    </div>
  )
}
