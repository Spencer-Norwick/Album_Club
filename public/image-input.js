(() => {
  'use strict'

  const MAX_BYTES = 20_000_000
  const KNOWN = new Map([
    ['image/jpeg', 'JPEG'],
    ['image/jpg', 'JPEG'],
    ['image/png', 'PNG'],
    ['image/webp', 'WebP'],
    ['image/gif', 'GIF'],
    ['image/bmp', 'BMP']
  ])
  const RASTER = new Set([
    ...KNOWN.keys(),
    'image/avif',
    'image/heic',
    'image/heif',
    'image/tiff'
  ])
  const escapeHtml = value => String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

  function imageInputMarkup({
    id,
    name = 'art',
    label = 'Cover artwork',
    hint = ''
  } = {}) {
    if (!id) throw Error('Image input needs an id')
    const helpId = id + '-help'
    const statusId = id + '-status'
    return `
      <div class="image-input" data-album-image-input>
        <label for="${escapeHtml(id)}">${escapeHtml(label)}${hint ? ` <span class="field-hint">${escapeHtml(hint)}</span>` : ''}
          <input id="${escapeHtml(id)}" name="${escapeHtml(name)}" type="file" accept="image/*" aria-describedby="${escapeHtml(helpId)} ${escapeHtml(statusId)}">
        </label>
        <div class="image-input-actions">
          <button type="button" class="image-paste-button" data-image-paste>Paste image</button>
          <button type="button" class="image-clear-button" data-image-clear hidden>Remove image</button>
        </div>
        <p class="image-input-help" id="${escapeHtml(helpId)}">Upload from your camera roll, or copy an image and press Ctrl/⌘+V while this form is open. On iPhone, you can also long-press a text field and choose Paste.</p>
        <div class="image-input-preview" data-image-preview hidden>
          <img alt="Selected cover preview" data-image-preview-image>
          <span data-image-file-name></span>
        </div>
        <p class="image-input-status" id="${escapeHtml(statusId)}" role="status" aria-live="polite" data-image-status></p>
      </div>`
  }

  function sniffImage(bytes) {
    if (bytes.length >= 8 &&
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
        bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'PNG'
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'JPEG'
    if (bytes.length >= 12 &&
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'WebP'
    if (bytes.length >= 6 &&
        bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
        (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return 'GIF'
    if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return 'BMP'
    return ''
  }

  async function validateFile(file) {
    if (!file || typeof file.size !== 'number' || !file.size) {
      return {ok: false, error: 'Choose a JPEG, PNG or WebP image from your camera roll or paste a copied image.'}
    }
    if (file.size > MAX_BYTES) {
      return {ok: false, error: 'Choose a photo under 20 MB. Upload is still available for a smaller image.'}
    }
    const declared = String(file.type || '').split(';')[0].trim().toLowerCase()
    if (declared && !RASTER.has(declared)) {
      return {ok: false, error: 'That file isn’t a supported image. Choose a JPEG, PNG or WebP from your camera roll or copy an image instead.'}
    }
    let bytes
    try {
      bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
    } catch {
      return {ok: false, error: 'Could not read that image. Choose another JPEG, PNG or WebP file.'}
    }
    const detected = sniffImage(bytes)
    if (detected) {
      const expected = KNOWN.get(declared)
      if (expected && expected !== detected) {
        return {ok: false, error: 'That file doesn’t match its image type. Choose a JPEG, PNG or WebP file.'}
      }
    } else if (!declared || KNOWN.has(declared)) {
      return {ok: false, error: 'That file isn’t a supported image. Choose a JPEG, PNG or WebP from your camera roll, or copy an image instead.'}
    }
    if (typeof createImageBitmap === 'function') {
      let bitmap
      try {
        bitmap = await createImageBitmap(file)
        if (!(bitmap.width > 0) || !(bitmap.height > 0)) throw Error('empty')
      } catch {
        return {ok: false, error: 'Could not read that image. Choose another JPEG, PNG or WebP file or upload it from your camera roll.'}
      } finally {
        bitmap?.close?.()
      }
    }
    return {ok: true, type: detected || declared}
  }

  function extensionFor(type) {
    const clean = String(type || '').toLowerCase()
    if (clean.includes('jpeg') || clean.includes('jpg')) return 'jpg'
    if (clean.includes('webp')) return 'webp'
    if (clean.includes('gif')) return 'gif'
    if (clean.includes('heic') || clean.includes('heif')) return 'heic'
    return 'png'
  }

  function sizeLabel(bytes) {
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
    return Math.max(1, Math.round(bytes / 1024)) + ' KB'
  }

  function enhance(root, {dialog = null} = {}) {
    const input = root?.querySelector?.('input[type="file"]')
    const pasteButton = root?.querySelector?.('[data-image-paste]')
    const clearButton = root?.querySelector?.('[data-image-clear]')
    const preview = root?.querySelector?.('[data-image-preview]')
    const previewImage = preview?.querySelector?.('img')
    const fileName = preview?.querySelector?.('[data-image-file-name]')
    const status = root?.querySelector?.('[data-image-status]')
    const owner = dialog || root?.closest?.('dialog')
    if (!input || !pasteButton || !clearButton || !preview || !previewImage || !status) {
      throw Error('Image input needs its file, paste, clear, preview and status controls')
    }

    let current = null
    let pending = null
    let objectUrl = ''
    let destroyed = false
    let applying = false
    let clipboardPending = false
    let run = 0

    const setStatus = (message, kind = '') => {
      status.textContent = message
      if (kind) status.dataset.kind = kind
      else delete status.dataset.kind
    }

    const revokePreview = () => {
      if (!objectUrl) return
      URL.revokeObjectURL(objectUrl)
      objectUrl = ''
    }

    const publishSelection = (selected, source) => {
      input.dataset.imageSelected = selected ? 'true' : 'false'
      input.dispatchEvent(new CustomEvent('album-image-change', {
        bubbles: true,
        detail: {selected, source}
      }))
    }

    const syncFileInput = (file, source) => {
      applying = true
      try {
        if (typeof DataTransfer === 'function') {
          const transfer = new DataTransfer()
          if (file) transfer.items.add(file)
          input.files = transfer.files
        } else if (!file) {
          input.value = ''
        }
      } catch {
        if (!file) {
          try { input.value = '' } catch {}
        }
      } finally {
        applying = false
      }
      publishSelection(Boolean(file), source)
    }

    const hidePreview = () => {
      preview.hidden = true
      clearButton.hidden = true
      previewImage.removeAttribute?.('src')
      if (fileName) fileName.textContent = ''
      revokePreview()
    }

    const resetSelection = ({message = '', kind = '', source = 'clear', increment = true} = {}) => {
      if (increment) run += 1
      pending = null
      current = null
      clipboardPending = false
      hidePreview()
      syncFileInput(null, source)
      if (message) setStatus(message, kind)
    }

    const showPreview = (file, source) => {
      revokePreview()
      objectUrl = URL.createObjectURL(file)
      previewImage.src = objectUrl
      previewImage.alt = 'Selected cover preview'
      preview.hidden = false
      clearButton.hidden = false
      if (fileName) {
        const label = source === 'paste' ? 'Pasted image' : (file.name || 'Selected image')
        fileName.textContent = label + ' · ' + sizeLabel(file.size)
      }
    }

    const acceptFile = async (file, {source = 'paste'} = {}) => {
      const ticket = ++run
      setStatus('Checking image…', 'checking')
      const task = (async () => {
        const result = await validateFile(file)
        if (destroyed || ticket !== run) return null
        if (!result.ok) {
          if (source === 'upload') {
            resetSelection({source: 'invalid-upload', increment: false})
          }
          setStatus(result.error, 'error')
          return null
        }
        current = file
        showPreview(file, source)
        if (source === 'paste') syncFileInput(file, 'paste')
        else publishSelection(true, 'upload')
        setStatus(
          (source === 'paste' ? 'Pasted image selected: ' : 'Selected image: ') +
          (file.name || 'image') + ' · ' + sizeLabel(file.size) + '. Save to use it as the cover.',
          'ready'
        )
        return file
      })()
      pending = task
      task.finally(() => {
        if (pending === task) pending = null
      }).catch(() => {})
      return task
    }

    const onInputChange = () => {
      if (applying) return
      const file = input.files?.[0]
      if (!file) {
        if (current || preview.hidden === false) {
          resetSelection({message: 'Cover image removed. Upload a new image or paste another.', kind: 'removed'})
        }
        return
      }
      acceptFile(file, {source: 'upload'})
    }

    const clipboardImage = async () => {
      if (!globalThis.isSecureContext || typeof navigator.clipboard?.read !== 'function') {
        throw Error('unsupported')
      }
      const items = await navigator.clipboard.read()
      for (const item of items || []) {
        for (const type of item.types || []) {
          if (!RASTER.has(String(type).toLowerCase())) continue
          const blob = await item.getType(type)
          return new File([blob], 'Pasted image.' + extensionFor(type), {type: blob.type || type})
        }
      }
      return null
    }

    const onPasteButton = () => {
      const ticket = ++run
      clipboardPending = true
      pasteButton.disabled = true
      const task = (async () => {
        try {
          const file = await clipboardImage()
          if (destroyed || ticket !== run) return null
          if (!file) {
            setStatus('Clipboard doesn’t contain an image. Copy an image, press Ctrl/⌘+V, or upload one from your camera roll.', 'error')
            return null
          }
          return await acceptFile(file, {source: 'paste'})
        } catch (error) {
          if (destroyed) return null
          if (error?.message === 'unsupported') {
            setStatus('Clipboard button isn’t available here. Press Ctrl/⌘+V, or upload a photo from your camera roll.', 'error')
          } else {
            setStatus('Paste button couldn’t open the clipboard. Press Ctrl/⌘+V, or upload a photo from your camera roll.', 'error')
          }
          return null
        } finally {
          clipboardPending = false
          if (!destroyed) pasteButton.disabled = false
        }
      })()
      pending = task
      task.finally(() => {
        if (pending === task) pending = null
      }).catch(() => {})
    }

    const onClear = () => {
      resetSelection({message: 'Cover image removed. Upload a new image or paste another.', kind: 'removed'})
    }

    const onPaste = event => {
      if (destroyed || !owner?.open) return
      const data = event.clipboardData
      if (!data) return
      const files = []
      try {
        for (const file of data.files || []) if (file) files.push(file)
      } catch {}
      try {
        for (const item of data.items || []) {
          if (item?.kind !== 'file') continue
          const file = item.getAsFile?.()
          if (file && !files.includes(file)) files.push(file)
        }
      } catch {}
      if (!files.length) return
      const image = files.find(file => RASTER.has(String(file.type || '').toLowerCase())) || files[0]
      event.preventDefault()
      acceptFile(image, {source: 'paste'})
    }

    input.addEventListener('change', onInputChange)
    pasteButton.addEventListener('click', onPasteButton)
    clearButton.addEventListener('click', onClear)
    document.addEventListener('paste', onPaste)
    input.dataset.imageSelected = 'false'

    return {
      root,
      input,
      getFile: async () => {
        if (pending) return pending.catch(() => null)
        return current
      },
      hasSelection: () => Boolean(pending || current || clipboardPending),
      clear: onClear,
      destroy() {
        if (destroyed) return
        destroyed = true
        run += 1
        pending = null
        current = null
        clipboardPending = false
        revokePreview()
        input.removeEventListener('change', onInputChange)
        pasteButton.removeEventListener('click', onPasteButton)
        clearButton.removeEventListener('click', onClear)
        document.removeEventListener('paste', onPaste)
      }
    }
  }

  globalThis.AlbumImageInput = Object.freeze({
    imageInputMarkup,
    enhance,
    validateFile,
    supportedTypes: Object.freeze([...RASTER])
  })
})()
