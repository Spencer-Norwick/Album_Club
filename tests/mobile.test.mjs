import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const screenshotDir = process.env.MOBILE01_SCREENSHOT_DIR

async function setViewport(browser, width, height = 812) {
  if (width <= 820) await browser.resize(width, height, 1, width, height)
  else await browser.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height
  })
}

async function capture(browser, name) {
  if (!screenshotDir) return
  await new Promise(resolve => setTimeout(resolve, 140))
  mkdirSync(screenshotDir, {recursive:true})
  const shot = await browser.send('Page.captureScreenshot', {format:'png'})
  writeFileSync(join(screenshotDir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

async function press(browser, key, {shift = false} = {}) {
  const codes = {Tab: 9, Enter: 13, Escape: 27, ' ': 32}
  const vk = codes[key] || 0
  const code = key === ' ' ? 'Space' : key
  const common = {key: code, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, ...(shift ? {modifiers:8} : {})}
  const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined
  await browser.send('Input.dispatchKeyEvent', {type: text ? 'keyDown' : 'rawKeyDown', ...common, ...(text ? {text, unmodifiedText:text} : {})})
  await browser.send('Input.dispatchKeyEvent', {type:'keyUp', ...common})
}

async function signedInPage(browser, app, path, key = 'A') {
  const {identifier} = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source:'localStorage.setItem("clubKey", ' + JSON.stringify(key) + ')'
  })
  await browser.send('Page.navigate', {url:app.origin + path})
  await browser.send('Page.removeScriptToEvaluateOnNewDocument', {identifier})
}

function mondayStart(weeksBack = 1) {
  const today = new Date()
  const offset = (today.getUTCDay() + 6) % 7
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset - weeksBack * 7))
    .toISOString().slice(0, 10)
}

const fixtureRelease = {
  id:'22222222-2222-4222-8222-222222222222',
  releaseGroupId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  status:'ready',
  title:'Paper Moons',
  artist:'Lantern Trio',
  date:'2024-06-14',
  tracks:[
    {discNumber:1, position:1, number:'1', title:'Paper Moons', recordingId:'', lengthMs:201000},
    {discNumber:1, position:2, number:'2', title:'Slow Orbit', recordingId:'', lengthMs:248000}
  ],
  streaming:{spotify:'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv', appleMusic:''}
}

function mobileCatalog() {
  const edition = {
    id:fixtureRelease.id, releaseGroupId:fixtureRelease.releaseGroupId, releaseGroupTitle:fixtureRelease.title,
    title:fixtureRelease.title, artist:fixtureRelease.artist, date:fixtureRelease.date, year:'2024',
    country:'GB', status:'Official', disambiguation:'Fictional MOBILE-01 edition', primaryType:'Album',
    secondaryTypes:[], formats:['Digital Media'], trackCount:2, label:'Fixture Records',
    catalogNumber:'MOBILE-01', hasFrontArt:false
  }
  return {
    async search() {
      return {
        query:'fictional',
        releases:[edition],
        groups:[{
          key:edition.releaseGroupId, releaseGroupId:edition.releaseGroupId, title:edition.title,
          artist:edition.artist, year:edition.year, primaryType:'Album', trackCount:2, editions:[edition]
        }]
      }
    },
    async release(id) {
      if (id !== fixtureRelease.id) throw new Error('Unexpected fictional release')
      return structuredClone(fixtureRelease)
    },
    async art() { return null },
    async groupArt() { return null }
  }
}

test('MOBILE-01 member removal needs an explicit action, confirmation and deliberate submit',
  {skip:skipWithoutChrome}, async () => {
  for (const [width, height] of [[375, 812], [1280, 812]]) {
    const app = await startAlbumClub()
    const browser = await launchChrome()
    try {
      const {send, evaluate, waitFor, wait} = browser
      await send('Page.enable')
      await setViewport(browser, width, height)
      await signedInPage(browser, app, '/simple?club=1')
      await waitFor("document.querySelector('#account')?.textContent==='Listener A / Exit' && Boolean(document.querySelector('#ownerToggle'))", 'owner home')

      const openMembers = async () => {
        await evaluate("document.querySelector('#ownerToggle').focus()")
        await press(browser, 'Enter')
        await waitFor("!document.querySelector('#ownerActions').hidden", 'owner actions')
        await press(browser, 'Tab')
        assert.equal(await evaluate('document.activeElement.id'), 'manage', width + 'px keyboard reaches Members')
        await press(browser, 'Enter')
        await waitFor("document.querySelector('dialog')?.open && Boolean(document.querySelector('[name=person]'))", 'member controls')
      }

      await openMembers()
      const opened = await evaluate(`(() => {
        const form=document.querySelector('dialog form')
        const person=form.querySelector('[name=person]')
        const action=form.querySelector('[name=action]')
        const submit=form.querySelector('.solid')
        return {
          focusOnPerson:document.activeElement===person,
          focusIsSave:document.activeElement===submit,
          submitDisabled:submit.disabled,
          submitText:submit.textContent.trim(),
          action:action?.value || '',
          person:person.selectedOptions[0]?.textContent || ''
        }
      })()`)
      assert.equal(opened.focusOnPerson, true, width + 'px Manage members opens on the listener selector')
      assert.equal(opened.focusIsSave, false, width + 'px Save never receives initial focus')
      assert.equal(opened.submitDisabled, true, width + 'px Save stays disabled until an action is chosen')
      assert.equal(opened.action, '', width + 'px no destructive action is preselected')
      assert.match(opened.person, /Listener B/)
      await capture(browser, 'members-safe-open-' + width)

      // Extra Enter presses while the listener selector owns focus cannot submit.
      await press(browser, 'Enter')
      await wait(80)
      await press(browser, 'Enter')
      await wait(80)
      assert.equal(await evaluate("document.querySelector('dialog').open"), true, width + 'px repeated Enter leaves the dialog open')
      assert.equal((await app.call('A', 'club')).membership.find(entry => entry.id === 1).active, true,
        width + 'px repeated Enter does not remove Listener B')

      await evaluate(`(() => {
        const select=document.querySelector('[name=action]')
        select.value='remove'
        select.dispatchEvent(new Event('change',{bubbles:true}))
      })()`)
      const removal = await evaluate(`(() => {
        const form=document.querySelector('dialog form')
        const submit=form.querySelector('.solid')
        const confirm=form.querySelector('[name=confirmRemoval]')
        return {
          disabled:submit.disabled,
          label:submit.textContent.trim(),
          confirm:Boolean(confirm),
          confirmText:confirm?.closest('label')?.innerText.replace(/\\s+/g,' ').trim() || ''
        }
      })()`)
      assert.equal(removal.disabled, true, width + 'px removal stays disabled until explicitly confirmed')
      assert.equal(removal.label, 'Remove Listener B from club', width + 'px destructive action names the member')
      assert.equal(removal.confirm, true, width + 'px removal has a separate confirmation')
      assert.match(removal.confirmText, /Listener B/)
      assert.match(removal.confirmText, /Album Club 2027/)
      await capture(browser, 'members-removal-confirm-' + width)

      // Even a scripted request without the confirmation cannot remove the member.
      await evaluate("document.querySelector('dialog form').requestSubmit()")
      await waitFor("document.querySelector('dialog [role=alert]')?.textContent.includes('Confirm')", 'removal confirmation error')
      assert.equal((await app.call('A', 'club')).membership.find(entry => entry.id === 1).active, true,
        width + 'px unconfirmed removal leaves membership unchanged')
      assert.equal(await evaluate("document.querySelector('dialog .solid').disabled"), true,
        width + 'px failed unconfirmed submit keeps the destructive button disabled')

      await evaluate("document.querySelector('#cancel').click()")
      await waitFor("!document.querySelector('dialog')?.open", 'safe cancel')
      assert.equal(await evaluate('document.activeElement.id'), 'ownerToggle', width + 'px safe cancel returns focus to Manage')
      assert.equal((await app.call('A', 'club')).membership.find(entry => entry.id === 1).active, true,
        width + 'px safe cancel preserves membership')

      // Intentional removal remains available after the explicit confirmation.
      await openMembers()
      await evaluate(`(() => {
        const form=document.querySelector('dialog form')
        const select=form.querySelector('[name=action]')
        select.value='remove'
        select.dispatchEvent(new Event('change',{bubbles:true}))
        const confirm=form.querySelector('[name=confirmRemoval]')
        confirm.checked=true
        confirm.dispatchEvent(new Event('change',{bubbles:true}))
      })()`)
      assert.equal(await evaluate("document.querySelector('dialog .solid').disabled"), false,
        width + 'px confirmed removal enables the named button')
      await evaluate("document.querySelector('dialog .solid').click()")
      await waitFor("!document.querySelector('dialog')?.open && document.querySelector('#membershipStatus')?.textContent.includes('Removed')", 'intentional removal')
      assert.equal((await app.call('A', 'club')).membership.find(entry => entry.id === 1).active, false,
        width + 'px confirmed removal takes effect')
      assert.equal(await evaluate('document.activeElement.id'), 'ownerToggle', width + 'px successful removal returns focus to Manage')

      // Existing add and history-access operations stay available without a destructive default.
      await openMembers()
      await evaluate(`(() => {
        const action=document.querySelector('[name=action]')
        action.value='add'
        action.dispatchEvent(new Event('change',{bubbles:true}))
      })()`)
      assert.equal(await evaluate("document.querySelector('dialog .solid').disabled"), false, width + 'px add action does not need removal confirmation')
      assert.match(await evaluate("document.querySelector('dialog .solid').textContent.trim()"), /^Add Listener B to club$/)
      assert.equal(await evaluate("Boolean(document.querySelector('[name=confirmRemoval]'))"), false, width + 'px add has no removal warning')
      await evaluate("document.querySelector('dialog .solid').click()")
      await waitFor("!document.querySelector('dialog')?.open && document.querySelector('#membershipStatus')?.textContent.includes('Added')", 'intentional add')
      assert.equal((await app.call('A', 'club')).membership.find(entry => entry.id === 1).active, true,
        width + 'px intentional add restores membership')

      await openMembers()
      await evaluate(`(() => {
        const action=document.querySelector('[name=action]')
        action.value='access'
        action.dispatchEvent(new Event('change',{bubbles:true}))
        const history=document.querySelector('[name=history]')
        history.value='all'
        history.dispatchEvent(new Event('change',{bubbles:true}))
      })()`)
      assert.equal(await evaluate("document.querySelector('dialog .solid').disabled"), false, width + 'px access action remains available')
      assert.match(await evaluate("document.querySelector('dialog .solid').textContent.trim()"), /^Update Listener B/)
      await evaluate("document.querySelector('dialog .solid').click()")
      await waitFor("!document.querySelector('dialog')?.open && document.querySelector('#membershipStatus')?.textContent.includes('Access updated')", 'intentional access update')
      const access = (await app.call('A', 'club')).membership.find(entry => entry.id === 1)
      assert.equal(access.active, true, width + 'px history access update keeps membership')
      assert.equal(access.history, 'all', width + 'px history access update is preserved')
    } finally {
      await browser.close()
      await app.close()
    }
  }
})

test('MOBILE-01 provider controls and New club listener choices meet 44px targets at both widths',
  {skip:skipWithoutChrome}, async () => {
  for (const [width, height] of [[375, 812], [1280, 812]]) {
    const app = await startAlbumClub()
    const browser = await launchChrome()
    try {
      app.env.ALBUM_CATALOG = mobileCatalog()
      const {send, evaluate, waitFor} = browser
      await send('Page.enable')
      await setViewport(browser, width, height)
      const start = mondayStart(1)
      const occupied = await app.call('A', 'campaigns', {name:'Provider Targets Club', start, weeks:8, members:[1,2]})
      app.setCampaign(occupied.id)
      await app.call('A', 'pick', {
        week:2, title:'Blue Hour at the Edge of the City', artist:'The Dusk Ensemble',
        link:'https://example.org/blue-hour',
        manualSpotify:'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv',
        manualAppleMusic:'https://music.apple.com/us/album/blue-hour/555000111'
      })
      const empty = await app.call('A', 'campaigns', {name:'Preview Targets Club', start, weeks:8, members:[1,2]})
      app.setCampaign(occupied.id)
      await signedInPage(browser, app, '/?club=' + occupied.id)
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && document.querySelectorAll('main .album-art-block [data-streaming-provider][href]').length===2", 'bar provider links')
      const providers = await evaluate(`[...document.querySelectorAll('main .album-art-block .album-service[data-streaming-provider]')].map(link => {
        const r=link.getBoundingClientRect()
        return {provider:link.dataset.streamingProvider,width:r.width,height:r.height}
      })`)
      assert.deepEqual(providers.map(item => item.provider).toSorted(), ['appleMusic', 'spotify'])
      assert.ok(providers.every(item => item.width >= 44 && item.height >= 44), width + 'px Bar provider links have 44px targets')
      assert.equal(await evaluate('document.documentElement.scrollWidth===document.documentElement.clientWidth'), true, width + 'px Bar provider links do not overflow')
      await capture(browser, 'bar-provider-targets-' + width)

      await signedInPage(browser, app, '/?club=' + empty.id)
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && Boolean(document.querySelector('#add-album'))", 'empty Bar')
      await evaluate("document.querySelector('#add-album').click()")
      await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#album-title-field'))", 'album form')
      await evaluate(`(() => {
        const artist=document.querySelector('#album-artist-field'), title=document.querySelector('#album-title-field')
        artist.value='Lantern Trio'; title.value='Paper Moons'
        artist.dispatchEvent(new Event('input',{bubbles:true})); title.dispatchEvent(new Event('input',{bubbles:true}))
        document.querySelector('#album-search-button').click()
      })()`)
      await waitFor("document.querySelectorAll('.album-group').length===1 && !document.querySelector('[data-album-search]')?.hasAttribute('aria-busy')", 'fictional album search')
      await evaluate("document.querySelector('.album-result').click()")
      await waitFor("document.querySelector('.album-preview-slot .release-preview:not([hidden])')?.dataset.state==='ready' && Boolean(document.querySelector('.album-preview-slot .release-preview:not([hidden]) .album-service[href]'))", 'release preview link')
      const preview = await evaluate(`(() => {
        const link=document.querySelector('.album-preview-slot .release-preview:not([hidden]) .album-service[href]'), r=link.getBoundingClientRect()
        return {width:r.width,height:r.height,provider:link.dataset.streamingProvider,overflow:document.querySelector('#form-card').scrollWidth>document.querySelector('#form-card').clientWidth}
      })()`)
      assert.equal(preview.provider, 'spotify')
      assert.ok(preview.width >= 44 && preview.height >= 44, width + 'px Bar preview provider link has a 44px target')
      assert.equal(preview.overflow, false, width + 'px Bar preview form has no horizontal overflow')
      await capture(browser, 'provider-preview-target-' + width)

      await evaluate("document.querySelector('#form-cancel').click()")
      await waitFor("!document.querySelector('#form-card')?.open", 'close album form')
      await evaluate("localStorage.clubKey='A'")
      await send('Page.navigate', {url:app.origin + '/simple?club=' + occupied.id})
      await waitFor("document.querySelector('#account')?.textContent==='Listener A / Exit' && Boolean(document.querySelector('#ownerToggle'))", 'Simple owner home')
      await evaluate("document.querySelector('#ownerToggle').click(); document.querySelector('#create').click()")
      await waitFor("document.querySelector('dialog')?.open && Boolean(document.querySelector('dialog fieldset'))", 'New club listeners')
      const choices = await evaluate(`[...document.querySelectorAll('dialog[open] fieldset label')].map(label => {
        const r=label.getBoundingClientRect(), input=label.querySelector('input'), ir=input.getBoundingClientRect()
        return {height:r.height,display:getComputedStyle(label).display,inputWidth:ir.width,inputHeight:ir.height,top:ir.top,labelTop:r.top,labelBottom:r.bottom}
      })`)
      assert.equal(choices.length, 2)
      assert.ok(choices.every(item => item.height >= 44 && item.display === 'flex'), width + 'px New club listener labels are 44px flex targets')
      assert.ok(choices.every(item => item.inputHeight >= 20 && item.inputHeight <= 24 && item.top >= item.labelTop && item.top <= item.labelBottom),
        width + 'px New club checkboxes are comfortably sized inside their labels')
      assert.equal(await evaluate('document.documentElement.scrollWidth===document.documentElement.clientWidth'), true, width + 'px New club does not overflow')
      await capture(browser, 'new-club-targets-' + width)
    } finally {
      await browser.close()
      await app.close()
    }
  }
})

test('MOBILE-01 Simple keeps Listen and React within the first 375x812 screen',
  {skip:skipWithoutChrome}, async () => {
  for (const [width, height] of [[375, 812], [1280, 812]]) {
    const app = await startAlbumClub()
    const browser = await launchChrome()
    try {
      const {send, evaluate, waitFor} = browser
      await send('Page.enable')
      await setViewport(browser, width, height)
      const club = await app.call('A', 'campaigns', {name:'Pocket Launch Club', start:mondayStart(1), weeks:8, members:[1,2]})
      app.setCampaign(club.id)
      await app.call('A', 'pick', {
        week:1, title:'Paper Moons Over Lantern Street', artist:'The Quiet Tides',
        link:'https://example.org/paper-moons', note:'A glowing opener.'
      })
      await app.call('A', 'pick', {
        week:2, title:'Blue Hour at the Edge of the City', artist:'The Dusk Ensemble',
        link:'https://example.org/blue-hour',
        note:'This week we are listening after sunset. Headphones recommended for the low strings in the second half.'
      })
      await app.call('A', 'theme', {week:2, theme:'After-hours signals'})
      await app.call('B', 'review', {week:1, reaction:'Warm and patient.', track:'Lantern Street Waltz'})
      await app.call('B', 'review', {week:2, reaction:'The low strings caught me first.', track:'Glass Observatory'})
      await app.call('A', 'review', {week:2, reaction:'A slow blue record for the late walk home.', track:'Blue Hour'})
      await signedInPage(browser, app, '/simple?club=' + club.id)
      await waitFor("document.querySelector('.sleeve h2')?.textContent.includes('Blue Hour at the Edge') && Boolean(document.querySelector('.actions [data-history-link=\"album\"]')) && Boolean(document.querySelector('#review'))", 'representative Simple album')
      const layout = await evaluate(`(() => {
        const box=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height}}
        return {
          viewport:{width:innerWidth,height:innerHeight},
          listen:box('.actions [data-history-link="album"]'), review:box('#review'),
          clientWidth:document.documentElement.clientWidth,
          scrollWidth:document.documentElement.scrollWidth
        }
      })()`)
      for (const selector of ['listen', 'review']) {
        const rect = layout[selector]
        assert.ok(rect.top >= 0 && rect.bottom <= layout.viewport.height + .5,
          width + 'px ' + selector + ' is fully inside the first screen: ' + JSON.stringify(rect))
        assert.ok(rect.width >= 44 && rect.height >= 44, width + 'px ' + selector + ' keeps a 44px target')
        assert.ok(rect.left >= 0 && rect.right <= layout.clientWidth + .5, width + 'px ' + selector + ' stays inside the viewport')
      }
      assert.equal(layout.listen.top, layout.review.top, width + 'px Listen and React share the visible action row')
      assert.equal(layout.scrollWidth, layout.clientWidth, width + 'px representative album has no horizontal overflow')
      await capture(browser, 'simple-first-screen-' + width)
    } finally {
      await browser.close()
      await app.close()
    }
  }
})

test('MOBILE-01 successful saves restore focus and Simple errors keep drafts recoverable',
  {skip:skipWithoutChrome}, async () => {
  for (const [width, height] of [[375, 812], [1280, 812]]) {
    const app = await startAlbumClub()
    const browser = await launchChrome()
    try {
      const {send, evaluate, waitFor} = browser
      await send('Page.enable')
      await setViewport(browser, width, height)
      const club = await app.call('A', 'campaigns', {name:'Recovery Focus Club', start:mondayStart(1), weeks:8, members:[1,2]})
      app.setCampaign(club.id)
      await app.call('A', 'pick', {
        week:2, title:'Blue Hour at the Edge of the City', artist:'The Dusk Ensemble',
        link:'https://example.org/blue-hour', note:'A launch record.'
      })
      await app.call('B', 'review', {week:2, reaction:'A room note already here.', track:'Glass Observatory'})
      await signedInPage(browser, app, '/?club=' + club.id, 'C')
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && Boolean(document.querySelector('#write-review'))", 'Bar reaction opener')
      await evaluate(`(() => {
        window.__mobileRealFetch=window.fetch.bind(window)
        window.__mobileFailReview=false
        window.fetch=(input,init={})=>{
          const url=typeof input==='string'?input:input.url
          if(window.__mobileFailReview && String(url).endsWith('/api/review') && init.method==='POST'){
            window.__mobileFailReview=false
            return Promise.reject(new TypeError('offline-for-mobile-audit'))
          }
          return window.__mobileRealFetch(input,init)
        }
      })()`)
      await evaluate("document.querySelector('#write-review').focus()")
      await press(browser, 'Enter')
      await waitFor("document.querySelector('#form-card')?.open && document.activeElement?.id==='reaction-field'", 'Bar keyboard reaction')
      await evaluate("document.querySelector('#reaction-field').value='A clear-eyed midnight draft.'; window.__mobileFailReview=true; document.querySelector('#card-form').requestSubmit()")
      await waitFor("document.querySelector('#form-error')?.textContent.includes('entries are still here')", 'Bar network recovery')
      assert.equal(await evaluate("document.querySelector('#reaction-field').value"), 'A clear-eyed midnight draft.', width + 'px Bar failed save preserves draft')
      assert.equal(await evaluate("document.querySelector('#form-card').open && !document.querySelector('#form-submit').disabled"), true,
        width + 'px Bar failed save stays open and retryable')
      await evaluate("document.querySelector('#form-submit').focus()")
      await press(browser, 'Enter')
      await waitFor("!document.querySelector('#form-card')?.open && Boolean(document.querySelector('#edit-review'))", 'Bar reaction saved by keyboard')
      await browser.wait()
      await browser.wait()
      assert.equal(await evaluate('document.activeElement.id'), 'edit-review', width + 'px Bar successful save restores focus to Edit reaction')
      await capture(browser, 'bar-save-focus-' + width)

      // Simple reaction: network failure keeps the draft and gives plain-language recovery.
      await signedInPage(browser, app, '/simple?club=' + club.id, 'A')
      await waitFor("document.querySelector('#account')?.textContent==='Listener A / Exit' && document.querySelector('#review')?.textContent.includes('React')", 'Simple reaction opener')
      await evaluate(`(() => {
        window.__mobileRealFetch=window.fetch.bind(window)
        window.__mobileFailReview=false
        window.fetch=(input,init={})=>{
          const url=typeof input==='string'?input:input.url
          if(window.__mobileFailReview && String(url).endsWith('/api/review') && init.method==='POST'){
            window.__mobileFailReview=false
            return Promise.reject(new TypeError('offline-for-mobile-audit'))
          }
          return window.__mobileRealFetch(input,init)
        }
      })()`)
      await evaluate("document.querySelector('#review').focus()")
      await press(browser, 'Enter')
      await waitFor("document.querySelector('dialog')?.open && document.activeElement?.matches('[name=reaction]')", 'Simple keyboard reaction')
      await evaluate("document.querySelector('[name=reaction]').value='A second listen kept the low strings in view.'; window.__mobileFailReview=true; document.querySelector('dialog form').requestSubmit()")
      await waitFor("document.querySelector('dialog [role=alert]')?.textContent.trim().length>0", 'Simple network error')
      const recovered = await evaluate(`(() => {
        const alert=document.querySelector('dialog [role=alert]')
        return {
          open:document.querySelector('dialog').open,
          message:alert.textContent.trim(),
          draft:document.querySelector('[name=reaction]').value,
          retryable:!document.querySelector('dialog .solid').disabled
        }
      })()`)
      assert.equal(recovered.open, true, width + 'px Simple failed save stays open')
      assert.equal(recovered.draft, 'A second listen kept the low strings in view.', width + 'px Simple failed save preserves the draft')
      assert.equal(recovered.retryable, true, width + 'px Simple failed save allows retry')
      assert.match(recovered.message, /Could not reach the club/i, width + 'px Simple network failure explains the failure')
      assert.match(recovered.message, /entries are still here|draft.*still here/i, width + 'px Simple network failure explains the draft is kept')
      assert.doesNotMatch(recovered.message, /offline-for-mobile-audit|Failed to fetch/i, width + 'px Simple does not leak a raw network exception')
      await capture(browser, 'simple-network-recovery-' + width)

      await evaluate("document.querySelector('dialog .solid').focus()")
      await press(browser, 'Enter')
      await waitFor("!document.querySelector('dialog')?.open && document.querySelector('#review')?.textContent.includes('Edit reaction')", 'Simple retry saved by keyboard')
      await browser.wait()
      await browser.wait()
      assert.equal(await evaluate('document.activeElement.id'), 'review', width + 'px Simple reaction save restores focus to the updated action')

      // Empty whitespace is rejected with the same specific message as Bar.
      await press(browser, 'Enter')
      await waitFor("document.querySelector('dialog')?.open && Boolean(document.querySelector('[name=reaction]'))", 'Simple reaction reopened')
      await evaluate("document.querySelector('[name=reaction]').value='   '; document.querySelector('dialog form').requestSubmit()")
      await waitFor("document.querySelector('dialog [role=alert]')?.textContent.includes('Write a reaction first')", 'Simple reaction validation')
      assert.equal(await evaluate("document.querySelector('[name=reaction]').value"), '   ', width + 'px Simple validation preserves the draft text')
      await press(browser, 'Escape')
      await waitFor("!document.querySelector('dialog')?.open && document.activeElement?.id==='review'", 'Simple validation escape')

      // Adding an album also returns focus to the updated action and clears stale status on navigation.
      const empty = await app.call('A', 'campaigns', {name:'Focus Album Club', start:mondayStart(1), weeks:8, members:[1]})
      app.setCampaign(empty.id)
      await evaluate("localStorage.clubKey='A'")
      await send('Page.navigate', {url:app.origin + '/simple?club=' + empty.id})
      await waitFor("document.querySelector('#pick')?.textContent.includes('Add album')", 'empty Simple album')
      await evaluate("document.querySelector('#pick').focus()")
      await press(browser, 'Enter')
      await waitFor("document.querySelector('dialog')?.open && Boolean(document.querySelector('[name=title]'))", 'Simple album editor')
      await evaluate(`(() => {
        const title=document.querySelector('[name=title]'), artist=document.querySelector('[name=artist]')
        title.value='Focus Return Album'; artist.value='Fictional Band'
        title.dispatchEvent(new Event('input',{bubbles:true})); artist.dispatchEvent(new Event('input',{bubbles:true}))
        document.querySelector('dialog form').requestSubmit()
      })()`)
      await waitFor("!document.querySelector('dialog')?.open && document.querySelector('.sleeve h2')?.textContent==='Focus Return Album' && document.querySelector('#pick')?.textContent.includes('Edit album')", 'Simple album saved')
      await browser.wait()
      await browser.wait()
      assert.equal(await evaluate('document.activeElement.id'), 'pick', width + 'px Simple album save restores focus to Edit album')
      assert.match(await evaluate("document.querySelector('#clubStatus').textContent.trim()"), /Album saved/)
      await capture(browser, 'simple-album-save-focus-' + width)
      await evaluate("document.querySelector('#archive').click()")
      await waitFor("document.querySelector('main h2')?.textContent==='Archive'", 'Simple archive')
      assert.equal(await evaluate("document.querySelector('#clubStatus').textContent.trim()"), '', width + 'px Archive clears stale save status')
    } finally {
      await browser.close()
      await app.close()
    }
  }
})

test('MOBILE-01 failed listening click feedback stays visible on the earlier week reached by Previous',
  {skip:skipWithoutChrome}, async () => {
  for (const [width, height] of [[375, 812], [1280, 812]]) {
    const app = await startAlbumClub()
    const browser = await launchChrome()
    try {
      const {send, evaluate, waitFor, wait} = browser
      await send('Page.enable')
      await setViewport(browser, width, height)
      const club = await app.call('A', 'campaigns', {name:'Previous Feedback Club', start:mondayStart(1), weeks:8, members:[1,2]})
      app.setCampaign(club.id)
      await app.call('A', 'pick', {
        week:1, title:'Paper Moons Over Lantern Street', artist:'The Quiet Tides',
        link:'https://example.org/paper-moons', note:'A previous record with an attributed note.'
      })
      await app.call('B', 'review', {week:1, reaction:'The title track stayed with me.', track:'Lantern Street Waltz'})
      await app.call('A', 'pick', {week:2, title:'Blue Hour at the Edge of the City', artist:'The Dusk Ensemble'})
      await signedInPage(browser, app, '/?club=' + club.id, 'B')
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && document.querySelector('#album-title')?.textContent==='Blue Hour at the Edge of the City'", 'Bar current pick')
      assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record'))"), false, width + 'px Bar has no duplicate previous-pick dialog')
      await evaluate("document.querySelector('#week-previous').click()")
      await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='1' && document.querySelector('#album-title')?.textContent==='Paper Moons Over Lantern Street' && Boolean(document.querySelector('#listen'))", 'earlier week via top Previous')
      await evaluate(`(() => {
        const real=window.fetch.bind(window)
        window.fetch=(input,init={})=>String(typeof input==='string'?input:input.url).includes('/api/interaction')
          ? Promise.resolve(new Response(JSON.stringify({error:'fictional unavailable'}),{status:503,headers:{'Content-Type':'application/json'}}))
          : real(input,init)
        const link=document.querySelector('#listen')
        link.scrollIntoView({block:'center'})
        link.addEventListener('click',event=>event.preventDefault(),{capture:true})
        link.click()
      })()`)
      await waitFor("document.querySelector('.history-click-status')?.textContent.includes('coverage is incomplete')", 'earlier click failure feedback')
      const feedback = await evaluate(`(() => {
        const card=document.querySelector('article.bar-frame')
        const status=card.querySelector('[data-history-click-status]')
        if(!status)return {present:false}
        const sr=status.getBoundingClientRect(), cr=card.getBoundingClientRect()
        return {
          present:true,
          text:status.textContent.trim(),
          role:status.getAttribute('role'),
          rect:{top:sr.top,bottom:sr.bottom,left:sr.left,right:sr.right},
          card:{top:cr.top,bottom:cr.bottom,left:cr.left,right:cr.right},
          visible:sr.width>0&&sr.height>0&&sr.left>=cr.left&&sr.right<=cr.right&&sr.top>=0&&sr.bottom<=innerHeight
        }
      })()`)
      assert.equal(feedback.present, true, width + 'px earlier card contains a link status')
      assert.match(feedback.text, /coverage.*incomplete/i, width + 'px earlier card explains the incomplete click activity')
      assert.equal(feedback.role, 'status', width + 'px earlier link feedback is announced')
      assert.equal(feedback.visible, true, width + 'px earlier link feedback stays visible in the card')
      assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record'))"), false, width + 'px failure keeps the single top-navigation path')
      await capture(browser, 'earlier-link-failure-' + width)
    } finally {
      await browser.close()
      await app.close()
    }
  }
})
