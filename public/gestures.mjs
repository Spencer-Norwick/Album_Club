// Offset the two actors by half a period. Even at opposite jitter extremes
// their starts are 3.75 s apart, and successive starts per actor are 10–15 s apart.
export function gestureTrack(lane) {
  const duration = 3000
  let previous
  return (random = Math.random()) => {
    const jitter = Math.round(random * 2500)
    const delay = previous == null
      ? 1000 + lane * 6250 + jitter
      : 12500 + jitter - previous - duration
    previous = jitter
    return {delay, duration}
  }
}

export function arrangeScene(scene) {
  // The landing can survive a dialogue change. Keep its current phase.
  if (scene.dataset.arranged) return
  scene.dataset.arranged = 'true'
  for (const el of scene.querySelectorAll('.lamp-fx, .noren-piece, .puddle-ring, .overlay-column')) {
    el.style.setProperty('--period', (10 + Math.random() * 5) + 's')
    el.style.setProperty('--phase', -Math.random() * 10 + 's')
  }
  const cat = scene.querySelector('.cat-sprite')
  if (!cat) return
  const first = Math.random() < .5 ? 0 : 1
  const resetCat = perform(cat, first, ['cat-tail', 'cat-stretch', 'cat-rest', 'cat-rise'])
  const resetBartender = perform(scene.querySelector('.bartender-sprite'), 1 - first,
    ['bar-polish', 'bar-blink', 'bar-record', 'bar-pour'])
  // Cancelling a queued gesture before first paint need not emit animationcancel.
  // Reset both schedules together when the room stops or resumes.
  scene.querySelector('.room').addEventListener('scene-reset', () => {
    resetCat()
    resetBartender()
  })
}

function perform(sprite, lane, actions) {
  let next, expectedEnd, index
  function queue() {
    const {delay, duration} = next()
    // Do not accumulate a frame of dispatch latency on every animationend.
    const now = document.timeline.currentTime ?? performance.now()
    const lag = expectedEnd ? Math.max(0, now - expectedEnd) : 0
    const wait = Math.max(0, delay - lag)
    expectedEnd = now + wait + duration
    sprite.style.animation = actions[index] + ' ' + duration + 'ms steps(1, end) ' + wait + 'ms both'
    index = (index + 1) % actions.length
  }
  sprite.addEventListener('animationend', queue)
  function reset() {
    next = gestureTrack(lane)
    expectedEnd = 0
    index = 0
    queue()
  }
  reset()
  return reset
}
