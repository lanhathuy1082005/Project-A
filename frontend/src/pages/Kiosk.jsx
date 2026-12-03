import { useEffect, useRef, useState } from 'react'
import QRCode from 'react-qr-code'
import KioskKeyGate from '../kiosk/KioskKeyGate.jsx'
import ChallengePrompt from '../kiosk/ChallengePrompt.jsx'
import { runFaceChallenge } from '../kiosk/faceChallenge.js'
import { identifyFace } from '../kiosk/kioskApi.js'
import { FACE_HINTS, useFaceCamera, useWakeLock } from '../kiosk/useFaceCamera.js'
import { kioskStyles as s } from '../kiosk/kioskStyles.js'

// Attendance kiosk, left open on a tablet. Once one face has been in view for
// HOLD_MS it runs a liveness challenge (look straight / turn left / turn right in
// the server's random order, one frame each) and sends the frames; after every
// answer the page waits COOLDOWN_MS before looking again. It never logs anyone in.
const HOLD_MS = 1200
const MESSAGE_MS = 4500
const COOLDOWN_MS = 2500
const ERROR_BACKOFF_MS = 5000

function AttendanceKiosk() {
  useWakeLock(true)
  const [phase, setPhase] = useState('watching') // watching | challenge | sending | showing | cooldown
  const { videoRef, status, error: cameraError, capture, readPose } = useFaceCamera({
    active: true, fast: phase === 'challenge',
  })
  const [result, setResult] = useState(null)
  const [prompt, setPrompt] = useState(null)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [secondsLeft, setSecondsLeft] = useState(0)
  const readySince = useRef(null)

  // Run the challenge once a single face has been held long enough.
  useEffect(() => {
    if (phase !== 'watching') { readySince.current = null; return }
    if (status !== 'ready') { readySince.current = null; return }
    readySince.current ??= Date.now()
    const wait = Math.max(0, HOLD_MS - (Date.now() - readySince.current))
    const timer = setTimeout(async () => {
      setPhase('challenge')
      try {
        const { challengeId, frames } = await runFaceChallenge({
          capture, readPose, onPrompt: setPrompt, isCancelled: () => !mounted.current,
        })
        setPhase('sending')
        const { data } = await identifyFace(challengeId, frames)
        setResult(data)
      } catch (e) {
        if (e.code === 'cancelled') return
        setResult({ status: 'error', message: e.message })
      }
      setPhase('showing')
    }, wait)
    return () => clearTimeout(timer)
  }, [phase, status, capture, readPose])

  // How long a result stays: the QR until it expires, messages briefly, errors back off.
  useEffect(() => {
    if (phase !== 'showing' || !result) return undefined
    const until = result.status === 'ok'
      ? new Date(result.expires_at).getTime()
      : Date.now() + (result.status === 'error' ? ERROR_BACKOFF_MS : MESSAGE_MS)
    const tick = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      setSecondsLeft(left)
      if (left <= 0) { setResult(null); setPhase('cooldown') }
    }
    tick()
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  }, [phase, result])

  useEffect(() => {
    if (phase !== 'cooldown') return undefined
    const timer = setTimeout(() => setPhase('watching'), COOLDOWN_MS)
    return () => clearTimeout(timer)
  }, [phase])

  const done = () => { setResult(null); setPhase('cooldown') }
  const hint = phase === 'sending' ? 'Checking…' : phase === 'cooldown' ? 'Next person…' : FACE_HINTS[status]

  return (
    <div style={s.page}>
      <div style={s.panel}>
        <h1 style={s.title}>Class check-in</h1>
        {phase === 'showing' && result?.status === 'ok' ? (
          <>
            <p style={s.big}>Hi {result.user_id}: {result.course_name}</p>
            <p style={s.text}>Open <b>Check in</b> in the app and scan this code.</p>
            <div style={s.qrBox}><QRCode value={result.qr} size={280} /></div>
            <p style={s.text}>Expires in {secondsLeft} s</p>
            <button type="button" style={s.secondary} onClick={done}>Done</button>
          </>
        ) : phase === 'showing' && result ? (
          <>
            {result.user_id ? <p style={s.big}>Hi {result.user_id}</p> : null}
            <p style={result.status === 'already' ? s.ok : s.error} role="status">{result.message}</p>
          </>
        ) : (
          <>
            <div style={s.videoWrap}>
              <video ref={videoRef} style={s.video} autoPlay playsInline muted />
              <ChallengePrompt prompt={prompt} />
              {phase === 'challenge' ? null : <div style={s.hint} aria-live="polite">{hint}</div>}
            </div>
            <p style={s.text}>Look at the camera to check in to your class.</p>
            {cameraError ? <p style={s.error} role="alert">{cameraError}</p> : null}
          </>
        )}
      </div>
    </div>
  )
}

export default function Kiosk() {
  return (
    <KioskKeyGate title="Class check-in">
      <AttendanceKiosk />
    </KioskKeyGate>
  )
}
