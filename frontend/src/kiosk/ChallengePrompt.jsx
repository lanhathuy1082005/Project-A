import { kioskStyles as s } from './kioskStyles.js'

// The video is shown mirrored, so the person's left is the screen's left.
const PROMPTS = {
  straight: { arrow: '●', text: 'Look straight at the camera' },
  left: { arrow: '←', text: 'Turn your head to your left' },
  right: { arrow: '→', text: 'Turn your head to your right' },
}

// The current liveness prompt, drawn over the camera view.
export default function ChallengePrompt({ prompt }) {
  if (!prompt) return null
  const { arrow, text } = PROMPTS[prompt.pose] ?? PROMPTS.straight
  return (
    <div style={s.prompt} aria-live="assertive">
      <div style={s.promptArrow}>{arrow}</div>
      <div style={s.promptText}>{text}</div>
      {prompt.total > 1 ? <div style={s.promptStep}>Step {prompt.step} of {prompt.total}</div> : null}
    </div>
  )
}
