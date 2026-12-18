import { useMemo } from 'react'
import qrcode from 'qrcode-generator'
import type { AppState } from '@shared/types'

export function PhonePanel({ s }: { s: AppState }) {
  const { on, url, error } = s.remote
  const qr = useMemo(() => {
    if (!url) return ''
    const q = qrcode(0, 'M')
    q.addData(url)
    q.make()
    return q.createDataURL(6, 12)
  }, [url])
  return (
    <div className="afk">
      <section className="team">
        <h2>Phone control</h2>
        <div className="afk-row">
          <button className={on ? '' : 'primary'} onClick={() => window.helper.setRemote(!on)}>
            {on ? 'Turn off' : 'Turn on'}
          </button>
          <span>{on ? 'On until you turn it off or quit the app.' : 'Off'}</span>
        </div>
        {error && <div className="warn-text afk-note">{error}</div>}
        {on && (
          <>
            <div className="afk-note">Scan this with a phone on the same Wi-Fi:</div>
            <img src={qr} alt="QR code for the phone page" style={{ borderRadius: 8 }} />
            <div className="afk-note mono" style={{ userSelect: 'text', WebkitUserSelect: 'text' }}>
              {url}
            </div>
          </>
        )}
        <div className="muted afk-note">
          Accept the match, ban and pick, answer swap requests and chat from the phone. Anyone with the link can do the same, so do not share it; it
          changes every time you turn this on. If the page does not open, allow LoL Helper in the Windows Firewall prompt and allow local network access in
          your VPN.
        </div>
      </section>
    </div>
  )
}
