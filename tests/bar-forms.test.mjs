import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const palette = {
  cream: 'rgb(255, 240, 206)',
  rain: 'rgb(148, 213, 220)',
  edge: 'rgb(228, 172, 97)',
  bronze: 'rgb(141, 91, 50)',
  gold: 'rgb(240, 169, 76)',
  ink: 'rgb(23, 33, 43)',
  field: 'rgb(7, 20, 31)'
}

async function setViewport(browser, width, height) {
  if (width <= 820) await browser.resize(width, height, 1, width, height)
  else await browser.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height
  })
}

async function capture(browser, name) {
  const dir = process.env.BAR_FORM_SCREENSHOT_DIR
  if (!dir) return
  await new Promise(resolve => setTimeout(resolve, 250))
  mkdirSync(dir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(dir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

async function pressKey(browser, key, code, windowsVirtualKeyCode, text) {
  const base = {key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode}
  await browser.send('Input.dispatchKeyEvent', {type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text ? {text} : {})})
  await browser.send('Input.dispatchKeyEvent', {type: 'keyUp', ...base})
}

async function pressEnter(browser) {
  await pressKey(browser, 'Enter', 'Enter', 13, '\r')
}

async function createCampaign(app) {
  const today = new Date()
  const mondayOffset = (today.getUTCDay() + 6) % 7
  const start = new Date(Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate() - mondayOffset - 7
  )).toISOString().slice(0, 10)
  const campaign = await app.call('A', 'campaigns', {
    name: 'Fictional Bar Forms Club', start, weeks: 8, members: [1, 2]
  })
  app.setCampaign(campaign.id)
  return campaign
}

async function openAs(browser, app, campaign, key) {
  const {identifier} = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('clubKey', ${JSON.stringify(key)})`
  })
  await browser.send('Page.navigate', {
    url: app.origin + '/prototype.html?club=' + campaign.id
  })
  await browser.waitFor(
    `document.querySelector('#app')?.dataset.screen === 'bar' && document.querySelector('.greeting')?.textContent.includes('Listener ${key}')`,
    `Listener ${key} at the bar`
  )
  await browser.send('Page.removeScriptToEvaluateOnNewDocument', {identifier})
}

const dialogStyles = browser => browser.evaluate(`(()=>{
  const dialog = document.querySelector('#form-card')
  const style = getComputedStyle(dialog)
  const submit = document.querySelector('#form-submit')
  const cancel = document.querySelector('#form-cancel')
  const input = dialog.querySelector('input:not([type="file"]), textarea, select, input[type="file"]')
  const label = dialog.querySelector('label')
  const inputStyle = getComputedStyle(input)
  const dialogRect = dialog.getBoundingClientRect()
  const submitRect = submit.getBoundingClientRect()
  const cancelRect = cancel.getBoundingClientRect()
  const labelRect = label.getBoundingClientRect()
  return {
    tag: dialog.tagName,
    modal: dialog.matches(':modal'),
    open: dialog.open,
    border: style.borderTopColor,
    background: style.backgroundImage,
    shadow: style.boxShadow,
    color: style.color,
    radius: style.borderTopLeftRadius,
    submitBackground: getComputedStyle(submit).backgroundColor,
    submitColor: getComputedStyle(submit).color,
    submitHeight: submitRect.height,
    submitText: submit.textContent.trim(),
    cancelText: cancel.textContent.trim(),
    cancelColor: getComputedStyle(cancel).color,
    cancelHeight: cancelRect.height,
    inputColor: inputStyle.color,
    inputBackground: inputStyle.backgroundColor,
    inputFontSize: inputStyle.fontSize,
    inputFontFamily: inputStyle.fontFamily,
    inputTransform: inputStyle.textTransform,
    labelColor: getComputedStyle(label).color,
    labelWidth: labelRect.width,
    labelHeight: labelRect.height,
    rect: {left: dialogRect.left, right: dialogRect.right, top: dialogRect.top, bottom: dialogRect.bottom, width: dialogRect.width, height: dialogRect.height},
    clientWidth: dialog.clientWidth,
    scrollWidth: dialog.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
    viewportHeight: innerHeight
  }
})()`)

test('VIS-12 reaction dialogs carry the bar design and open for writing in one action at both widths',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const campaign = await createCampaign(app)
    await app.call('A', 'pick', {
      week: 2,
      title: 'Blue Hour',
      artist: 'The Kiso Trio',
      link: 'https://example.org/blue-hour'
    })
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await setViewport(browser, 375, 812)
    await openAs(browser, app, campaign, 'C')

    assert.equal(await evaluate("Boolean(document.querySelector('#write-review'))"), true, 'listener sees the reaction action beside the current album')
    assert.equal(await evaluate("Boolean(document.querySelector('#edit-album,#change-cover'))"), false, 'ordinary listener sees no album maintenance')
    await evaluate("document.querySelector('#write-review').focus()")
    assert.equal(await evaluate("document.activeElement.id"), 'write-review')
    await pressEnter(browser)
    await waitFor("document.querySelector('#form-card')?.open && document.querySelector('#reaction-field') && document.activeElement?.id === 'reaction-field'", 'reaction dialog focused in one action')
    assert.equal(await evaluate("Boolean(document.querySelector('.dialogue-box'))"), false, 'no extra bartender step appears')
    assert.equal(await evaluate("document.querySelector('#form-title').textContent"), 'What stayed with you?')
    assert.equal(await evaluate("document.querySelector('#form-eyebrow').textContent"), 'On Blue Hour')

    // The previous close event can arrive after the next editor opens.
    assert.equal(await evaluate(`new Promise(resolve => {
      const dialog = document.querySelector('#form-card')
      dialog.addEventListener('close', () => resolve(dialog.open &&
        document.querySelector('#reaction-field')?.value === 'Second draft'), {once:true})
      document.querySelector('#form-cancel').click()
      document.querySelector('#write-review').click()
      document.querySelector('#reaction-field').value = 'Second draft'
    })`), true, 'late close keeps the reopened editor and its contents')
    await evaluate("document.querySelector('#reaction-field').value = ''")

    const fields = await evaluate(`(()=>{
      const reaction = document.querySelector('#reaction-field')
      const track = document.querySelector('#track-field')
      return {
        reaction: {
          tag: reaction.tagName,
          maxLength: reaction.maxLength,
          required: reaction.required,
          label: reaction.labels[0]?.innerText.replace(/\\s+/g, ' ').trim()
        },
        track: {
          tag: track.tagName,
          type: track.type,
          maxLength: track.maxLength,
          required: track.required,
          label: track.labels[0]?.innerText.replace(/\\s+/g, ' ').trim()
        }
      }
    })()`)
    assert.deepEqual(fields, {
      reaction: {tag: 'TEXTAREA', maxLength: 4000, required: true, label: 'Your reaction'},
      track: {tag: 'INPUT', type: 'text', maxLength: 180, required: false, label: 'Favorite track Optional'}
    })

    for (const [width, height, name] of [[375, 812, 'reaction-375'], [1280, 800, 'reaction-1280']]) {
      await setViewport(browser, width, height)
      await capture(browser, name)
      const styles = await dialogStyles(browser)
      assert.equal(styles.tag, 'DIALOG')
      assert.equal(styles.open, true)
      assert.equal(styles.modal, true, width + ' form is a native modal dialog')
      assert.equal(styles.border, palette.edge, width + ' uses the bar amber edge')
      assert.match(styles.shadow, new RegExp(palette.bronze.replace(/[()]/g, '\\$&')), width + ' repeats the bronze shadow edge')
      assert.match(styles.background, /linear-gradient/, width + ' uses the midnight bar surface')
      assert.equal(styles.color, palette.cream, width + ' dialog text is cream')
      assert.ok(parseFloat(styles.radius) <= 2, width + ' dialog keeps the squared bar frame')
      assert.equal(styles.submitBackground, palette.gold, width + ' primary action is amber')
      assert.equal(styles.submitColor, palette.ink, width + ' primary action has dark readable text')
      assert.equal(styles.submitText, 'Leave reaction')
      assert.equal(styles.cancelText, 'Cancel')
      assert.equal(styles.cancelColor, palette.rain, width + ' secondary action uses rain blue')
      assert.ok(styles.submitHeight >= 44 && styles.cancelHeight >= 44, width + ' actions meet the 44 px target')
      assert.equal(styles.inputColor, palette.cream, width + ' input text is cream')
      assert.equal(styles.inputBackground, palette.field, width + ' input surface is midnight ink')
      assert.ok(parseFloat(styles.inputFontSize) >= 16, width + ' input text is ordinarily readable at 16 px or more')
      assert.doesNotMatch(styles.inputFontFamily, /mono/i, width + ' typed reaction text uses the reading sans-serif')
      assert.equal(styles.inputTransform, 'none', width + ' typed text is not transformed')
      assert.notEqual(styles.labelColor, 'rgba(0, 0, 0, 0)', width + ' field label is visible')
      assert.ok(styles.labelWidth > 0 && styles.labelHeight > 0, width + ' field label has a rendered box')
      assert.ok(styles.rect.left >= 0 && styles.rect.right <= width + .5, width + ' dialog fits horizontally')
      assert.ok(styles.rect.top >= 0 && styles.rect.bottom <= height + .5, width + ' dialog fits vertically')
      assert.ok(styles.scrollWidth <= styles.clientWidth + 1, width + ' dialog has no horizontal overflow')
    }

    await evaluate("document.querySelector('#form-cancel').click()")
    await waitFor("!document.querySelector('#form-card').open && document.activeElement?.id === 'write-review'", 'Cancel restores opener focus')
  })

test('VIS-12 reaction saves block duplicates, retain text on failure and restore focus after retry and Escape',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const campaign = await createCampaign(app)
    await app.call('A', 'pick', {week: 2, title: 'Blue Hour', artist: 'The Kiso Trio'})
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await setViewport(browser, 375, 812)
    await openAs(browser, app, campaign, 'C')

    await evaluate(`(()=>{
      const realFetch = window.fetch.bind(window)
      window.__reviewControl = {posts: 0, delay: true, fail: false, release: null}
      window.fetch = async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url
        if (String(url).endsWith('/api/review') && init.method === 'POST') {
          const control = window.__reviewControl
          control.posts++
          if (control.delay) await new Promise(resolve => { control.release = resolve })
          if (control.fail) {
            control.fail = false
            return new Response(JSON.stringify({error: 'The bar could not save that reaction. Try again.'}), {
              status: 503,
              headers: {'Content-Type': 'application/json'}
            })
          }
        }
        return realFetch(input, init)
      }
    })()`)

    await evaluate("document.querySelector('#write-review').click()")
    await waitFor("document.querySelector('#form-card')?.open && document.activeElement?.id === 'reaction-field'", 'new reaction dialog ready')
    await evaluate(`(()=>{
      document.querySelector('#reaction-field').value = 'A slow blue glow that stayed after the last track.'
      document.querySelector('#track-field').value = 'Midnight Ferry'
      const form = document.querySelector('#card-form')
      form.requestSubmit()
      form.requestSubmit()
      document.querySelector('#form-submit').click()
    })()`)
    const pending = await evaluate(`({
      posts: window.__reviewControl.posts,
      disabled: document.querySelector('#form-submit').disabled,
      label: document.querySelector('#form-submit').textContent.trim(),
      busy: document.querySelector('#card-form').getAttribute('aria-busy'),
      reaction: document.querySelector('#reaction-field').value,
      track: document.querySelector('#track-field').value
    })`)
    assert.deepEqual(pending, {
      posts: 1,
      disabled: true,
      label: 'Saving…',
      busy: 'true',
      reaction: 'A slow blue glow that stayed after the last track.',
      track: 'Midnight Ferry'
    })
    await evaluate(`(()=>{
      window.__reviewControl.delay = false
      window.__reviewControl.release()
    })()`)
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.notice')?.textContent === 'Reaction saved.' && document.querySelector('#edit-review')", 'new reaction saved')
    await waitFor("document.activeElement?.id === 'edit-review'", 'successful re-render focuses the equivalent reaction action')
    const firstSaved = (await app.call('C', 'club')).reviews.filter(review => review.week === 2)
    assert.equal(firstSaved.length, 1)
    assert.equal(firstSaved[0].reaction, 'A slow blue glow that stayed after the last track.')

    await evaluate("document.querySelector('#edit-review').focus()")
    await pressEnter(browser)
    await waitFor("document.querySelector('#form-card')?.open && document.activeElement?.id === 'reaction-field'", 'edit reaction dialog ready')
    await pressKey(browser, 'Tab', 'Tab', 9)
    await waitFor("document.activeElement?.id === 'track-field'", 'Tab moves from reaction to favorite track')
    await evaluate(`(()=>{
      document.querySelector('#reaction-field').value = 'The closing track stayed longest.'
      document.querySelector('#track-field').value = 'Last Light'
      window.__reviewControl.posts = 0
      window.__reviewControl.fail = true
      window.__reviewControl.delay = false
      document.querySelector('#card-form').requestSubmit()
    })()`)
    await waitFor("document.querySelector('#form-error')?.textContent.includes('could not save that reaction')", 'failed save feedback')
    const failed = await evaluate(`(()=>{
      const error = document.querySelector('#form-error')
      const rect = error.getBoundingClientRect()
      return {
        open: document.querySelector('#form-card').open,
        error: error.textContent,
        role: error.getAttribute('role'),
        visible: rect.width > 0 && rect.height > 0 && getComputedStyle(error).visibility !== 'hidden',
        disabled: document.querySelector('#form-submit').disabled,
        label: document.querySelector('#form-submit').textContent.trim(),
        busy: document.querySelector('#card-form').getAttribute('aria-busy'),
        reaction: document.querySelector('#reaction-field').value,
        track: document.querySelector('#track-field').value,
        posts: window.__reviewControl.posts
      }
    })()`)
    assert.equal(failed.open, true, 'dialog stays open after failed save')
    assert.match(failed.error, /could not save that reaction/i)
    assert.equal(failed.role, 'alert')
    assert.equal(failed.visible, true, 'failed-save feedback is visible')
    assert.equal(failed.disabled, false, 'submit becomes available for retry')
    assert.equal(failed.label, 'Save reaction', 'submit label is restored after failure')
    assert.equal(failed.busy, 'false', 'busy state clears after failure')
    assert.equal(failed.reaction, 'The closing track stayed longest.', 'failed save keeps entered reaction')
    assert.equal(failed.track, 'Last Light', 'failed save keeps entered favorite track')
    assert.equal(failed.posts, 1)
    assert.equal((await app.call('C', 'club')).reviews.find(review => review.week === 2).reaction,
      'A slow blue glow that stayed after the last track.', 'failed request does not replace the saved reaction')
    await capture(browser, 'reaction-failed-375')

    await evaluate("document.querySelector('#form-submit').click()")
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.notice')?.textContent === 'Reaction updated.'", 'retry saves the same entered reaction')
    await waitFor("document.activeElement?.id === 'edit-review'", 'retry restores focus to edit reaction')
    assert.equal(await evaluate("window.__reviewControl.posts"), 2)
    const updated = (await app.call('C', 'club')).reviews.filter(review => review.week === 2)
    assert.equal(updated.length, 1)
    assert.equal(updated[0].reaction, 'The closing track stayed longest.')
    assert.equal(updated[0].track, 'Last Light')

    await evaluate("document.querySelector('#edit-review').focus()")
    await pressEnter(browser)
    await waitFor("document.querySelector('#form-card')?.open && document.activeElement?.id === 'reaction-field'", 'reaction dialog before Escape')
    await pressKey(browser, 'Escape', 'Escape', 27)
    await waitFor("!document.querySelector('#form-card').open && document.activeElement?.id === 'edit-review'", 'Escape closes and restores focus')
    assert.equal((await app.call('C', 'club')).reviews.find(review => review.week === 2).track, 'Last Light', 'Escape does not resubmit')

    await evaluate("document.querySelector('#edit-review').click()")
    await waitFor("document.querySelector('#form-card')?.open", 'reaction dialog before Cancel')
    await evaluate("document.querySelector('#form-cancel').click()")
    await waitFor("!document.querySelector('#form-card').open && document.activeElement?.id === 'edit-review'", 'Cancel closes and restores focus')
    await send('Page.bringToFront')
    await evaluate(`(() => {
      document.querySelector('#edit-review').click()
      document.querySelector('#form-cancel').click()
      document.querySelector('#club-notes').click()
      document.querySelector('#back-to-bar').click()
      requestAnimationFrame(() => requestAnimationFrame(() => { window.focusAfterNotes = document.activeElement.id }))
    })()`)
    await waitFor("window.focusAfterNotes !== undefined", 'focus after the editor close event')
    assert.equal(await evaluate("window.focusAfterNotes"), 'club-notes', 'editor focus respects a newer interaction')
  })

test('VIS-12 selector album and cover dialogs keep fields, restrictions and short-viewport scrolling',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const campaign = await createCampaign(app)
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('DOM.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    await setViewport(browser, 375, 812)
    await openAs(browser, app, campaign, 'B')

    await evaluate("document.querySelector('#add-album').click()")
    await waitFor("document.querySelector('#form-card')?.open && document.activeElement?.id === 'album-title-field'", 'album dialog ready')
    assert.equal(await evaluate("document.querySelector('#form-title').textContent"), 'Put a record on')
    assert.equal(await evaluate("document.querySelector('#form-submit').textContent.trim()"), 'Add album')
    assert.equal(await evaluate("document.querySelector('#form-cancel').textContent.trim()"), 'Cancel')
    const albumFields = await evaluate(`(()=>[...document.querySelectorAll('#card-form input[name], #card-form textarea')].map(field => ({
      id: field.id,
      name: field.name,
      type: field.type,
      maxLength: field.maxLength,
      required: field.required,
      accept: field.getAttribute('accept'),
      label: field.labels[0]?.innerText.replace(/\\s+/g, ' ').trim()
    })))()`)
    assert.deepEqual(albumFields, [
      {id: 'album-artist-field', name: 'artist', type: 'text', maxLength: 180, required: true, accept: null, label: 'Artist'},
      {id: 'album-title-field', name: 'title', type: 'text', maxLength: 180, required: true, accept: null, label: 'Album'},
      {id: 'album-link-field', name: 'link', type: 'url', maxLength: 1000, required: false, accept: null, label: 'Listening link Optional · must be an https:// address'},
      {id: 'album-note-field', name: 'note', type: 'textarea', maxLength: 2000, required: false, accept: null, label: 'Why this one? Optional'},
      {id: 'manualSpotify', name: 'manualSpotify', type: 'url', maxLength: 1000, required: false, accept: null, label: 'Spotify link Optional · album link'},
      {id: 'manualAppleMusic', name: 'manualAppleMusic', type: 'url', maxLength: 1000, required: false, accept: null, label: 'Apple Music link Optional · album link'},
      {id: 'album-art-field', name: 'art', type: 'file', maxLength: -1, required: false, accept: 'image/*', label: 'Cover artwork Optional · square center crop, saved at 800 px under 400 KiB'}
    ])
    await setViewport(browser, 375, 812)
    await capture(browser, 'album-create-375')

    await setViewport(browser, 375, 480)
    await new Promise(resolve => setTimeout(resolve, 120))
    await evaluate("document.querySelector('#form-card').scrollTop = 0")
    const beforeScroll = await evaluate(`(()=>{
      const dialog = document.querySelector('#form-card')
      const button = document.querySelector('#form-submit').getBoundingClientRect()
      return {clientHeight: dialog.clientHeight, scrollHeight: dialog.scrollHeight, scrollTop: dialog.scrollTop, buttonBottom: button.bottom}
    })()`)
    assert.ok(beforeScroll.scrollHeight > beforeScroll.clientHeight, 'album form overflows the short viewport')
    await evaluate("document.querySelector('#form-submit').scrollIntoView({block: 'nearest'})")
    await new Promise(resolve => setTimeout(resolve, 120))
    const scrolled = await evaluate(`(()=>{
      const dialog = document.querySelector('#form-card')
      const button = document.querySelector('#form-submit')
      const dialogRect = dialog.getBoundingClientRect()
      const buttonRect = button.getBoundingClientRect()
      const hit = document.elementFromPoint(buttonRect.left + buttonRect.width / 2, buttonRect.top + buttonRect.height / 2)
      return {
        scrollTop: dialog.scrollTop,
        dialogTop: dialogRect.top,
        dialogBottom: dialogRect.bottom,
        buttonTop: buttonRect.top,
        buttonBottom: buttonRect.bottom,
        viewportHeight: innerHeight,
        hit: hit === button || button.contains(hit)
      }
    })()`)
    assert.ok(scrolled.scrollTop > 0, 'dialog scrolls toward the actions')
    assert.ok(scrolled.dialogTop >= 0 && scrolled.dialogBottom <= scrolled.viewportHeight + .5, 'short-viewport dialog stays on screen')
    assert.ok(scrolled.buttonTop >= scrolled.dialogTop && scrolled.buttonBottom <= scrolled.dialogBottom + .5, 'submit button scrolls into the dialog')
    assert.ok(scrolled.buttonTop >= 0 && scrolled.buttonBottom <= scrolled.viewportHeight + .5, 'submit button scrolls into the viewport')
    assert.equal(scrolled.hit, true, 'submit button is reachable after scrolling')
    await capture(browser, 'album-short-375')
    await setViewport(browser, 375, 812)

    const artInput = await send('Runtime.evaluate', {expression: "document.querySelector('#album-art-field')"})
    await send('DOM.setFileInputFiles', {
      files: [join(process.cwd(), 'docs/art/blue.jpg')],
      objectId: artInput.result.objectId
    })
    await evaluate(`(()=>{
      const set = (selector, value) => {
        const field = document.querySelector(selector)
        field.value = value
        field.dispatchEvent(new Event('input', {bubbles: true}))
      }
      set('#album-title-field', 'Blue Hour')
      set('#album-artist-field', 'The Kiso Trio')
      set('#album-link-field', 'https://example.org/blue-hour')
      set('#album-note-field', 'For the blue side of evening.')
      document.querySelector('#card-form').requestSubmit()
    })()`)
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('#album-title')?.textContent === 'Blue Hour'", 'album with cover saved')
    await waitFor("document.querySelector('#album-cover')?.naturalWidth === 800 && document.activeElement?.id === 'edit-album'", 'saved album cover and equivalent focus')
    assert.equal(await evaluate("document.querySelector('.notice').textContent"), 'Album and cover saved.')
    const added = await app.call('B', 'club')
    assert.equal(added.picks.find(pick => pick.week === 2).title, 'Blue Hour')
    assert.deepEqual(added.covers, [2])

    await evaluate("document.querySelector('#edit-album').click()")
    await waitFor("document.querySelector('#form-card')?.open && document.querySelector('#album-title-field')?.value === 'Blue Hour'", 'album edit dialog prefilled')
    assert.deepEqual(await evaluate(`({
      title: document.querySelector('#album-title-field').value,
      artist: document.querySelector('#album-artist-field').value,
      link: document.querySelector('#album-link-field').value,
      note: document.querySelector('#album-note-field').value,
      submit: document.querySelector('#form-submit').textContent.trim()
    })`), {
      title: 'Blue Hour',
      artist: 'The Kiso Trio',
      link: 'https://example.org/blue-hour',
      note: 'For the blue side of evening.',
      submit: 'Save album'
    })
    await setViewport(browser, 1280, 800)
    await capture(browser, 'album-edit-1280')
    const desktopDialog = await dialogStyles(browser)
    assert.ok(desktopDialog.rect.left >= 0 && desktopDialog.rect.right <= 1280.5)
    assert.ok(desktopDialog.rect.top >= 0 && desktopDialog.rect.bottom <= 800.5)
    assert.ok(desktopDialog.rect.width <= 560)
    assert.equal(desktopDialog.border, palette.edge)
    await evaluate(`(()=>{
      document.querySelector('#album-title-field').value = 'Blue Hour · Revised'
      document.querySelector('#album-artist-field').value = 'The Dusk Ensemble'
      document.querySelector('#album-note-field').value = 'A revised fictional note for the second week.'
      document.querySelector('#card-form').requestSubmit()
    })()`)
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('#album-title')?.textContent === 'Blue Hour · Revised'", 'album edited')
    await waitFor("document.querySelector('#album-cover')?.naturalWidth === 800 && document.activeElement?.id === 'edit-album'", 'album edit retains cover and focus')
    assert.equal(await evaluate("document.querySelector('.notice').textContent"), 'Album updated.')
    const edited = await app.call('B', 'club')
    const editedPick = edited.picks.find(pick => pick.week === 2)
    assert.equal(editedPick.title, 'Blue Hour · Revised')
    assert.equal(editedPick.artist, 'The Dusk Ensemble')
    assert.equal(editedPick.link, 'https://example.org/blue-hour')
    assert.deepEqual(edited.covers, [2])

    await setViewport(browser, 375, 812)
    await evaluate("document.querySelector('#write-review').click()")
    await waitFor("document.querySelector('#form-card')?.open && document.activeElement?.id === 'reaction-field'", 'selector reaction dialog')
    await evaluate(`(()=>{
      document.querySelector('#reaction-field').value = 'The closing track stayed longest.'
      document.querySelector('#card-form').requestSubmit()
    })()`)
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('#edit-review')", 'selector reaction saved')
    assert.equal(await evaluate("Boolean(document.querySelector('#edit-album,#add-album'))"), false, 'review locks album metadata in the bar')
    assert.equal(await evaluate("Boolean(document.querySelector('#change-cover'))"), true, 'review leaves only cover replacement available')
    await capture(browser, 'album-locked-375')

    const coverBefore = await evaluate(`(async()=>{
      const response = await fetch('/api/cover/2', {headers: {Authorization: 'Bearer B', 'X-Campaign': '${campaign.id}'}})
      return (await response.arrayBuffer()).byteLength
    })()`)
    await evaluate("document.querySelector('#change-cover').click()")
    await waitFor("document.querySelector('#form-card')?.open && document.activeElement?.id === 'cover-art-field'", 'cover dialog ready')
    assert.equal(await evaluate("document.querySelector('#form-title').textContent"), 'Change cover')
    assert.equal(await evaluate("document.querySelector('#form-submit').textContent.trim()"), 'Save cover')
    assert.match(await evaluate("document.querySelector('#form-fields').innerText"), /album details are locked/i)
    assert.deepEqual(await evaluate(`(()=>{
      const field = document.querySelector('#cover-art-field')
      return {type: field.type, required: field.required, accept: field.getAttribute('accept'), label: field.labels[0]?.innerText.replace(/\\s+/g, ' ').trim()}
    })()`), {
      type: 'file',
      required: false,
      accept: 'image/*',
      label: 'Cover artwork Optional · manual upload takes precedence · square center crop, 800 px under 400 KiB'
    })
    await capture(browser, 'cover-375')
    await setViewport(browser, 1280, 800)
    await capture(browser, 'cover-1280')
    const coverDialog = await dialogStyles(browser)
    assert.ok(coverDialog.rect.left >= 0 && coverDialog.rect.right <= 1280.5)
    assert.ok(coverDialog.rect.top >= 0 && coverDialog.rect.bottom <= 800.5)
    await setViewport(browser, 375, 812)
    const coverInput = await send('Runtime.evaluate', {expression: "document.querySelector('#cover-art-field')"})
    await send('DOM.setFileInputFiles', {
      files: [join(process.cwd(), 'public/sun.jpg')],
      objectId: coverInput.result.objectId
    })
    await evaluate("document.querySelector('#card-form').requestSubmit()")
    await waitFor("!document.querySelector('#form-card').open && document.querySelector('.notice')?.textContent === 'Cover updated.'", 'cover replaced')
    await waitFor("document.querySelector('#album-cover')?.naturalWidth === 800 && document.activeElement?.id === 'change-cover'", 'cover rerender restores focus and shows art')
    const coverAfter = await evaluate(`(async()=>{
      const response = await fetch('/api/cover/2', {headers: {Authorization: 'Bearer B', 'X-Campaign': '${campaign.id}'}})
      return (await response.arrayBuffer()).byteLength
    })()`)
    assert.ok(coverAfter > 0 && coverAfter !== coverBefore, 'cover bytes are replaced')
    assert.equal(await evaluate("Boolean(document.querySelector('#edit-album'))"), false, 'album metadata stays locked after cover replacement')
    const finalClub = await app.call('B', 'club')
    assert.equal(finalClub.reviews.filter(review => review.week === 2).length, 1)
    assert.deepEqual(finalClub.covers, [2])
  })
