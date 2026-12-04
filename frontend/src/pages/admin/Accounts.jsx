import { useState, useEffect, useCallback } from 'react'
import { getAccountsApi, createAccountApi, getClassesApi } from '../../api/admin.api.js'
import { useToast } from '../../components/Toast.jsx'
import Loading from '../../components/Loading.jsx'
import * as st from './adminStyles.js'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const EMPTY = { id: '', role: 'student', password: '', class_ids: [] }
const classLabel = (c) =>
  `${c.course_name} · ${DAYS[c.day_of_week]} ${String(c.start_time).slice(0, 5)}–${String(c.end_time).slice(0, 5)}`

// Students and teachers: everyone in the school directory, plus accounts made here
// for people who are not in it. A new student can be put into classes right away;
// a new teacher is picked as a class's teacher on the Classes page.
export default function Accounts() {
  const addToast = useToast()
  const [accounts, setAccounts] = useState(null)
  const [classes, setClasses] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)

  const fetchAccounts = useCallback(
    () => getAccountsApi().then((r) => setAccounts(r.data)).catch((e) => addToast(e.message, 'error')),
    [addToast],
  )

  useEffect(() => {
    let active = true
    getAccountsApi().then((r) => { if (active) setAccounts(r.data) }).catch((e) => addToast(e.message, 'error'))
    getClassesApi(1, 100).then((r) => { if (active) setClasses(r.data) }).catch(() => {})
    return () => { active = false }
  }, [addToast])

  const toggleClass = (id) => setForm((f) => ({
    ...f, class_ids: f.class_ids.includes(id) ? f.class_ids.filter((x) => x !== id) : [...f.class_ids, id],
  }))

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const body = { id: form.id.trim(), role: form.role, password: form.password }
      if (form.role === 'student') body.class_ids = form.class_ids
      await createAccountApi(body)
      addToast(`Account ${body.id} created`, 'success')
      setForm(EMPTY)
      fetchAccounts()
    } catch (err) { addToast(err.message, 'error') }
    finally { setSaving(false) }
  }

  if (accounts === null) return <Loading />
  return (
    <div style={st.page}>
      <div style={st.header}>
        <h1 style={st.h1}>Accounts</h1>
        <p style={st.lead}>Students and teachers from the school directory, and accounts created here.</p>
      </div>

      <form onSubmit={submit} style={{ ...st.tableCard, padding: 20, marginBottom: 24, display: 'grid', gap: 14, maxWidth: 720 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>New account</h2>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: 12 }}>
          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
            ID
            <input
              style={st.input} value={form.id} required autoComplete="off" placeholder="e.g. SWH01234"
              onChange={(e) => setForm({ ...form, id: e.target.value })}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
            Role
            <select
              style={st.input} value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value, class_ids: [] })}
            >
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
            </select>
          </label>
        </div>
        <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
          Password (optional)
          <input
            style={st.input} type="password" value={form.password} autoComplete="new-password"
            placeholder="Leave empty: the first login sets it"
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </label>
        {form.role === 'student' ? (
          <fieldset style={{ border: '1.5px solid #e5e7eb', borderRadius: 10, padding: '10px 14px', margin: 0 }}>
            <legend style={{ fontSize: 13, fontWeight: 600, padding: '0 4px' }}>Classes</legend>
            {classes.length === 0 ? <p style={st.muted}>No classes yet.</p> : (
              <div style={{ display: 'grid', gap: 6, maxHeight: 180, overflowY: 'auto' }}>
                {classes.map((c) => (
                  <label key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
                    <input type="checkbox" checked={form.class_ids.includes(c.id)} onChange={() => toggleClass(c.id)} />
                    {classLabel(c)}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        ) : (
          <p style={st.muted}>Make them a class&apos;s teacher on the Classes page.</p>
        )}
        <div>
          <button type="submit" style={st.primaryBtn} disabled={saving || !form.id.trim()}>
            {saving ? 'Creating…' : 'Create account'}
          </button>
        </div>
      </form>

      <div style={st.tableCard}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ backgroundColor: '#f9fafb' }}>
              <th style={st.th}>ID</th><th style={st.th}>Role</th><th style={st.th}>From</th>
              <th style={st.th}>Password</th><th style={st.th}>Face</th><th style={st.th}>Classes</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id}>
                <td style={{ ...st.td, fontWeight: 600, color: '#111' }}>{a.id}</td>
                <td style={st.td}>{a.role}</td>
                <td style={st.td}>
                  {a.source === 'admin'
                    ? <span style={st.badge('#eef2ff', '#4338ca')}>Created by {a.created_by}</span>
                    : <span style={st.badge('#f3f4f6', '#374151')}>Directory</span>}
                </td>
                <td style={st.td}>{a.has_password ? 'Set' : 'Not yet'}</td>
                <td style={st.td}>{a.has_face ? 'Registered' : '—'}</td>
                <td style={st.td}>{a.class_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
