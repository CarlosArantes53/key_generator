import GeneratorCard from './GeneratorCard'
import OutputCard from './OutputCard'
import SshOutputCard from './SshOutputCard'
import EntropyMeter from './EntropyMeter'
import EntropyTable from './EntropyTable'

export default function KeygenWorkspace({
  keygenTab,
  onTabChange,
  results,
  onResults,
  sshResult,
  onSshResult,
}) {
  return (
    <div className="ws-keygen-stack">
      <GeneratorCard
        activeTab={keygenTab}
        onResults={onResults}
        onSshResult={onSshResult}
        onTabChange={onTabChange}
      />
      <OutputCard results={results} />
      <SshOutputCard result={sshResult} />
      {keygenTab !== 'openssh' && (
        <>
          <EntropyMeter />
          <EntropyTable />
        </>
      )}
    </div>
  )
}
