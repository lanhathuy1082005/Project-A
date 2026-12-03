import { getChallenge, KioskError } from './kioskApi.js'

// Liveness challenge on the tablet: the server picks straight / left / right in a
// random order; the page shows each prompt, waits STEP_MS for the person to turn,
// and takes one frame. The server decides whether the poses were right.
export const STEP_MS = 1700

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

// Resolves to { challengeId, frames }. onPrompt({ pose, step, total }) shows each
// prompt and onPrompt(null) clears it; isCancelled() stops between steps.
export async function runFaceChallenge({ capture, onPrompt, isCancelled = () => false }) {
  const { data } = await getChallenge()
  const frames = []
  try {
    for (const [index, pose] of data.poses.entries()) {
      onPrompt({ pose, step: index + 1, total: data.poses.length })
      await wait(STEP_MS)
      if (isCancelled()) throw new KioskError('Cancelled', 0, 'cancelled')
      const frame = capture()
      if (!frame) throw new KioskError('The camera gave no picture. Please try again.', 0, 'no_frame')
      frames.push(frame)
    }
  } finally {
    onPrompt(null)
  }
  return { challengeId: data.challenge_id, frames }
}
