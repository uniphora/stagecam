import { CREDITS } from '../lib/integrity'

/** Full-screen lock shown when the project credits are missing or hidden. */
export function TamperNotice() {
  return (
    <div className="tamper-notice" role="alert" data-credit-guard="tampered">
      <div className="tamper-card">
        <p className="tamper-kicker">⚠️ Warning</p>
        <h1>This instance of StageCam has been tampered with</h1>
        <p>We have detected missing or modified components in this StageCam instance.</p>
        <p>
          <strong>Privacy warning:</strong> a modified copy of a website can run malicious code.
          Only use StageCam from a source you trust, and never upload private footage to an
          unknown copy. A genuine, unmodified StageCam runs fully open-source code and processes
          your videos offline (in your browser) only.
        </p>
        <a
          className="btn primary tamper-link"
          href={CREDITS.github}
          target="_blank"
          rel="noopener noreferrer"
        >
          Support the original project on GitHub
        </a>
      </div>
    </div>
  )
}
