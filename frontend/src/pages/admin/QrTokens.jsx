import { useState, useEffect, useCallback } from 'react'
import { getItemUnitsApi, setUnitQrTokenApi } from '../../api/admin.api.js'
import { useToast } from '../../components/Toast.jsx'
import Loading from '../../components/Loading.jsx'
import * as st from './adminStyles.js'

// Register the QR sticker on each physical unit: paste the sticker's link
// (https://q.me-qr.com/<8 characters>) or just the 8 characters. The server
// parses and checks it, and refuses a sticker already used on another unit.
function UnitRow({ unit, onSaved }) {
  const addToast = useToast()
  const [value, setValue] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const save = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await setUnitQrTokenApi(unit.id, value.trim())
      addToast(`Unit ${unit.id}: sticker ${res.data.qr_token} registered`, 'success')
      onSaved()
    } catch (e) {
      setError(e.message)
    } finally { setBusy(false) }
  }

  return (
    <tr>
      <td style={st.td}><span style={st.idBadge}>#{unit.id}</span></td>
      <td style={{ ...st.td, fontWeight: 600, color: '#111' }}>{unit.item_name}</td>
      <td style={st.td}>{unit.lab_name ?? '—'}</td>
      <td style={st.td}>{unit.status}</td>
      <td style={st.td}>
        <form onSubmit={save} style={{ display: 'flex', gap: 8 }}>
          <input
            style={st.input}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="https://q.me-qr.com/xxxxxxxx or xxxxxxxx"
            aria-label={`QR sticker for unit ${unit.id}`}
          />
          <button style={st.primaryBtn} disabled={busy || !value.trim()} type="submit">Save</button>
        </form>
        {error ? <div style={{ color: '#dc2626', fontSize: 13, marginTop: 6 }} role="alert">{error}</div> : null}
      </td>
    </tr>
  )
}

export default function QrTokens() {
  const addToast = useToast()
  const [units, setUnits] = useState(null)

  const load = () => getItemUnitsApi(1, 100, null, { missingQr: true })
  const fetchData = useCallback(
    () => load().then((r) => setUnits(r.data)).catch((e) => addToast(e.message, 'error')),
    [addToast],
  )

  useEffect(() => {
    let active = true
    load().then((r) => { if (active) setUnits(r.data) }).catch((e) => addToast(e.message, 'error'))
    return () => { active = false }
  }, [addToast])

  if (units === null) return <Loading />
  return (
    <div style={st.page}>
      <div style={st.header}>
        <h1 style={st.h1}>QR stickers</h1>
        <p style={st.lead}>Units without a registered sticker. Students scan these to borrow single items.</p>
      </div>
      {units.length === 0 ? <p style={st.empty}>Every unit has a sticker.</p> : (
        <div style={st.tableCard}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ backgroundColor: '#f9fafb' }}>
                <th style={st.th}>Unit</th><th style={st.th}>Item</th><th style={st.th}>Lab</th>
                <th style={st.th}>Status</th><th style={{ ...st.th, width: '45%' }}>Sticker</th>
              </tr>
            </thead>
            <tbody>
              {units.map((u) => <UnitRow key={u.id} unit={u} onSaved={fetchData} />)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
