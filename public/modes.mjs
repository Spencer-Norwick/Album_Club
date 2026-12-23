// Only explicit switches set a preference. Direct links never change it.
function destination(view, club, week) {
  const url = new URL(view === 'bar' ? '/prototype.html' : '/?view=simple', location.origin)
  if (Number.isSafeInteger(club) && club > 0) {
    url.searchParams.set('club', club)
    if (Number.isSafeInteger(week) && week > 0) url.searchParams.set('week', week)
  }
  return url
}

export function installSwitch(view, context) {
  const params = new URL(location.href).searchParams
  if (view === 'bar' && params.get('view') === 'preferred') {
    try {
      if (localStorage.getItem('clubView') === 'bar') {
        location.replace(destination(view, Number(params.get('club')), Number(params.get('week'))))
        return
      }
    } catch {} // No preference available. Stay in Simple.
  }

  const editor = document.querySelector('dialog form')
  const button = document.createElement('button')
  button.type = 'button'
  button.dataset.switch = ''
  button.textContent = view === 'bar' ? 'Switch view · Bar' : 'Switch view · Simple'
  if (view === 'bar') {
    const header = button.cloneNode(true)
    header.id = 'switch-bar'
    header.style.cssText = 'padding: 8px; font-size: 13px; text-decoration: underline'
    document.querySelector('nav').before(header)
  } else {
    button.className = 'btn'
  }
  editor.append(button)

  let leaving = false
  document.addEventListener('click', event => {
    const control = event.target.closest('[data-switch]')
    if (!control || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (editor.querySelector('[type=submit]:disabled, .solid:disabled') ||
        document.querySelector('#enter-bar:disabled')) return
    const editing = editor.closest('dialog').open || document.querySelector('#key-input')?.value ||
      document.querySelector('input[type=search]')?.value
    const secret = document.querySelector('.slip, #recoveredKey, #generatedMaster')
    if (secret && !confirm('Have you saved the one-time key? OK leaves this page. Cancel stays here.')) return
    if (editing && !confirm('Discard this form and switch views? Choose Cancel to stay and keep your input.')) return
    const {club, week} = context()
    try { localStorage.setItem('clubView', view) } catch {} // Navigation still works.
    leaving = true
    location.assign(destination(view, club, Number(control.dataset.week) || week))
  })

  // Never restore an old authenticated screen from browser history after sign-out.
  window.addEventListener('pageshow', event => {
    if (event.persisted && leaving) location.reload()
  })
}
