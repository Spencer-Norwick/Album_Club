import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {historyClickNote} from '../public/data.mjs'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

const SPOTIFY = 'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv'
const APPLE = 'https://music.apple.com/us/album/signal-garden/123456789'
const LEGACY = 'https://example.org/fictional-legacy-lantern'
const RELEASE_ID = '44444444-4444-4444-8444-444444444444'
const GROUP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'
const screenshotDir = process.env.BETA_CARD_SCREENSHOT_DIR

function mondayStart(weeksBack = 1) {
  const today = new Date()
  const offset = (today.getUTCDay() + 6) % 7
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset - weeksBack * 7))
    .toISOString().slice(0, 10)
}

function releaseDetails(streaming = {spotify: SPOTIFY, appleMusic: ''}) {
  return {
    id: RELEASE_ID,
    releaseGroupId: GROUP_ID,
    status: 'ready',
    title: 'Signal Garden',
    artist: 'Tidal Octet',
    date: '2025-03-07',
    tracks: [
      {discNumber: 1, position: 1, number: '1', title: 'Opening Bell', recordingId: '', lengthMs: 185000},
      {discNumber: 1, position: 2, number: '2', title: 'Neon Weather', recordingId: '', lengthMs: 219000}
    ],
    streaming
  }
}

function delayedCatalog() {
  const details = releaseDetails({spotify: SPOTIFY, appleMusic: ''})
  const edition = {
    id: RELEASE_ID,
    releaseGroupId: GROUP_ID,
    releaseGroupTitle: details.title,
    title: details.title,
    artist: details.artist,
    date: details.date,
    year: '2025',
    country: 'GB',
    status: 'Official',
    disambiguation: 'Fictional beta card edition',
    primaryType: 'Album',
    secondaryTypes: [],
    formats: ['Digital Media'],
    trackCount: details.tracks.length,
    label: 'Fixture Records',
    catalogNumber: 'VIS-22',
    hasFrontArt: false
  }
  // Chrome can paint loading before the HTTP request reaches the fixture.
  const gate = Promise.withResolvers()
  return {
    resolveRelease() {
      gate.resolve()
    },
    async search() {
      return {
        query: 'fictional',
        releases: [edition],
        groups: [{
          key: GROUP_ID,
          releaseGroupId: GROUP_ID,
          title: edition.title,
          artist: edition.artist,
          year: edition.year,
          primaryType: 'Album',
          trackCount: edition.trackCount,
          editions: [edition]
        }]
      }
    },
    async release(id) {
      if (id !== RELEASE_ID) throw new Error('Unexpected fictional release')
      await gate.promise
      return structuredClone(details)
    },
    async art() { return null },
    async groupArt() { return null }
  }
}

async function setViewport(browser, width, height) {
  if (width <= 820) await browser.resize(width, height, 1, width, height)
  else await browser.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height
  })
}

async function signIn(browser, app, key, path) {
  const {identifier} = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'localStorage.setItem("clubKey", ' + JSON.stringify(key) + ')'
  })
  await browser.send('Page.navigate', {url: app.origin + path})
  await browser.send('Page.removeScriptToEvaluateOnNewDocument', {identifier})
}

async function capture(browser, name) {
  if (!screenshotDir) return
  await browser.wait(160)
  mkdirSync(screenshotDir, {recursive: true})
  const shot = await browser.send('Page.captureScreenshot', {format: 'png'})
  writeFileSync(join(screenshotDir, name + '.png'), Buffer.from(shot.data, 'base64'))
}

async function pressKey(browser, key) {
  const code = key === 'Enter' ? 13 : key === 'Escape' ? 27 : 0
  const common = {key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code}
  const text = key === 'Enter' ? '\r' : undefined
  await browser.send('Input.dispatchKeyEvent', {type: text ? 'keyDown' : 'rawKeyDown', ...common, ...(text ? {text, unmodifiedText: text} : {})})
  await browser.send('Input.dispatchKeyEvent', {type: 'keyUp', ...common})
}

function cardTitleExpression(view, title) {
  return view === 'bar'
    ? `document.querySelector('#album-title')?.textContent === ${JSON.stringify(title)}`
    : `document.querySelector('.sleeve h2')?.textContent === ${JSON.stringify(title)}`
}

test('VIS-22 provider icons use official assets and compact accessible missing and linked states', () => {
  const assetDir = 'public/brand/'
  assert.equal(
    createHash('sha256').update(readFileSync(assetDir + 'spotify-icon.svg')).digest('hex'),
    'ead72f82725038389cca09f439fdb7807640e122500c934f2500c7036bf40dbb',
    'Spotify uses the unmodified official green primary icon from the 2024 developer brand package'
  )
  assert.equal(
    createHash('sha256').update(readFileSync(assetDir + 'apple-music-icon.png')).digest('hex'),
    'f941cd28612c574da58df1113442ada872a0ecd44ef02f7e6fbe60268b9fda9f',
    'Apple Music uses the unmodified official default icon artwork from Apple'
  )
  const context = {}
  runInNewContext(readFileSync('public/release-display.js', 'utf8'), context)
  const release = context.AlbumRelease
  const details = {week: 2, status: 'ready', tracks: [], streaming: {spotify: {url: SPOTIFY, source: 'manual'}, appleMusic: {url: '', source: ''}}}
  const editable = release.streamingLinksMarkup(details, {canAddLinks: true, week: 2})
  assert.match(editable, /class="album-service-links"/)
  assert.match(editable, /data-streaming-provider="spotify"[^>]*data-state="linked"/)
  assert.match(editable, /href="https:\/\/open\.spotify\.com\/album\/AbCdEfGhIjKlMnOpQrStUv"/)
  assert.match(editable, /src="\/brand\/spotify-icon\.svg"/)
  assert.match(editable, /data-state="missing"[^>]*data-add-streaming-link="appleMusic"/)
  assert.match(editable, /aria-label="Add Apple Music link"/)
  assert.match(editable, /src="\/brand\/apple-music-icon\.png"/)
  assert.match(editable, /class="album-service-mark" aria-hidden="true">\+<\/span>/)
  assert.doesNotMatch(editable, /streaming-provider-status|class="streaming-links"/)
  const readOnly = release.streamingLinksMarkup(details, {canAddLinks: false, week: 2})
  assert.doesNotMatch(readOnly, /data-add-streaming-link/)
  assert.match(readOnly, /<span class="album-service"[^>]*data-streaming-provider="appleMusic"[^>]*data-state="missing"[^>]*role="img" aria-label="Apple Music not linked"/)
  const preview = release.streamingLinksMarkup(details, {canAddLinks: false, context: 'preview'})
  assert.match(preview, /data-streaming-state="ready"/)
  assert.match(preview, /Spotify linked · Apple Music not listed — add it below/)
  assert.match(preview, /aria-label="Apple Music not listed — add link below"/)
  assert.match(release.streamingLinksLoadingMarkup(), /data-streaming-state="loading"/)
  assert.match(release.streamingLinksLoadingMarkup(), /Checking streaming links/)
  const historyContext = {}
  runInNewContext(readFileSync('public/history-view.js', 'utf8'), historyContext)
  const markup = historyContext.AlbumHistory.albumHistoryMarkup({week: 2})
  assert.match(markup, /<summary>Activity<\/summary>/)
  assert.match(markup, /Notes, reactions, and favorite text stay private\. Activity records edits, link clicks, and shared track hearts\./)
  assert.doesNotMatch(markup, /History omits private text/)
  assert.equal(historyClickNote, 'Opening a listening link records a shared click in Activity. It is not a play count.')
})

test('VIS-22 Bar and Simple simplify the card, Activity and Reactions at 375, 414 and 1280 px',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Beta Card Club',
      start: mondayStart(1),
      weeks: 8,
      members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {
      week: 1, title: 'Earlier Lantern', artist: 'The Opening Ensemble', link: LEGACY,
      note: 'An earlier selector note.', manualSpotify: SPOTIFY, manualAppleMusic: APPLE
    })
    await app.call('A', 'review', {week: 1, reaction: 'Earlier reaction survives in Activity.', track: 'Earlier Favorite'})
    await app.call('A', 'pick', {
      week: 2, title: 'Signal Garden', artist: 'Tidal Octet', link: '',
      note: 'The current selector note.', manualSpotify: SPOTIFY, manualAppleMusic: ''
    })
    await app.call('A', 'review', {week: 2, reaction: 'Current reaction appears under Reactions.', track: 'Track Two'})
    await app.call('A', 'pick', {
      week: 3, title: 'Legacy Draft', artist: 'Archive Trio', link: LEGACY,
      note: 'Unreviewed legacy pick to edit.', manualSpotify: '', manualAppleMusic: ''
    })

    for (const width of [375, 414, 1280]) {
      await setViewport(browser, width, width === 1280 ? 800 : 812)
      for (const view of ['bar', 'simple']) {
        const label = view + ' ' + width + 'px'
        await signIn(browser, app, 'A', (view === 'bar' ? '/?' : '/simple?') + 'club=' + campaign.id + '&week=2')
        await waitFor(cardTitleExpression(view, 'Signal Garden') + ' && document.querySelectorAll(".album-art-block .album-service-icon").length === 2 && [...document.querySelectorAll(".album-art-block .album-service-icon")].every(image => image.complete && image.naturalWidth > 0)', label + ' card icons')
        const layout = await evaluate(`(() => {
          const art = document.querySelector('.album-art-block')
          const cover = art.querySelector(${view === 'bar' ? "'#album-cover'" : "'.print img'"})
          const change = document.querySelector('#change-cover')
          const services = [...art.querySelectorAll('.album-service[data-streaming-provider]')]
          const box = element => {
            const rect = element.getBoundingClientRect()
            return {left:rect.left, right:rect.right, top:rect.top, bottom:rect.bottom, width:rect.width, height:rect.height}
          }
          return {
            art: box(art),
            cover: box(cover),
            change: change ? box(change) : null,
            services: services.map(service => {
              const icon = service.querySelector('.album-service-icon')
              const rect = service.getBoundingClientRect()
              return {
                provider: service.dataset.streamingProvider,
                state: service.dataset.state,
                tag: service.tagName,
                href: service.getAttribute('href'),
                target: service.getAttribute('target'),
                rel: service.getAttribute('rel'),
                label: service.getAttribute('aria-label'),
                title: service.getAttribute('title'),
                mark: service.querySelector('.album-service-mark')?.textContent,
                width: rect.width,
                height: rect.height,
                iconWidth: icon?.naturalWidth || 0,
                iconFilter: icon ? getComputedStyle(icon).filter : '',
                iconOpacity: icon ? Number(getComputedStyle(icon).opacity) : 0,
                src: icon?.getAttribute('src') || ''
              }
            }),
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            previousControls: document.querySelectorAll('#previous-pick,#previous-record,#previous-cover').length,
            largeStreamingSection: document.querySelectorAll('main .release-extras .streaming-links, main .release-extras .streaming-provider-status').length,
            extrasText: document.querySelector('main .release-extras')?.innerText || '',
            trackHint: document.querySelectorAll('.track-mark-hint').length,
            reactionsLabel: document.querySelector(${view === 'bar' ? "'#club-notes'" : "'details[data-club-notes] summary'"}).textContent.replace(/\\s+/g, ' ').trim(),
            activityLabel: document.querySelector('.album-history > summary').textContent.trim(),
            privacyNote: document.querySelector('.history-privacy').textContent.trim(),
            clickNote: document.querySelector('.history-click-note')?.textContent.trim() || '',
            clickNoteCount: document.querySelectorAll('.history-click-note').length,
            disclosureStyles: (() => {
              const note = document.querySelector('.history-click-note')
              if (!note) return null
              const style = getComputedStyle(note)
              return {fontSize: parseFloat(style.fontSize), color: style.color}
            })(),
            staticPrevious: ${view === 'simple' ? "Boolean(document.querySelector('#last'))" : 'false'}
          }
        })()`)
        assert.equal(layout.overflow, 0, label + ' has no horizontal overflow')
        assert.equal(layout.previousControls, 0, label + ' removes the redundant Bar previous-pick trigger and dialog')
        assert.equal(layout.largeStreamingSection, 0, label + ' removes the large streaming status section')
        assert.doesNotMatch(layout.extrasText, /Spotify|Apple Music|Hearts are shared|likes several tracks|saves one favorite/, label + ' release extras stay track-focused')
        assert.equal(layout.trackHint, 0, label + ' removes the redundant hearts and stars instruction')
        assert.match(layout.reactionsLabel, /^Reactions\b/, label + ' names the reactions view directly')
        assert.doesNotMatch(layout.reactionsLabel, /Club notes/, label + ' retires Club notes wording')
        assert.equal(layout.activityLabel, 'Activity', label + ' names visible history Activity')
        assert.equal(layout.privacyNote, 'Notes, reactions, and favorite text stay private. Activity records edits, link clicks, and shared track hearts.')
        assert.equal(layout.clickNote, 'Opening a listening link records a shared click in Activity. It is not a play count.')
        assert.equal(layout.clickNoteCount, 1, label + ' shows one unobtrusive click disclosure')
        assert.ok(layout.disclosureStyles.fontSize <= 12.5, label + ' keeps click disclosure subordinate')
        assert.equal(layout.services.length, 2, label + ' shows both service slots in the album art block')
        assert.deepEqual(layout.services.map(service => service.provider), ['spotify', 'appleMusic'])
        const [spotify, apple] = layout.services
        assert.equal(spotify.state, 'linked')
        assert.equal(spotify.tag, 'A')
        assert.equal(spotify.href, SPOTIFY)
        assert.equal(spotify.target, '_blank')
        assert.equal(spotify.rel, 'noreferrer')
        assert.match(spotify.label, /Open Spotify album/i)
        assert.equal(spotify.mark, '↗')
        assert.equal(spotify.src, '/brand/spotify-icon.svg')
        assert.ok(spotify.iconWidth > 0, label + ' Spotify official icon loads')
        assert.equal(spotify.iconFilter, 'none', label + ' linked Spotify keeps normal brand color')
        assert.ok(spotify.width >= 44 && spotify.height >= 44, label + ' linked Spotify target is 44px')
        assert.equal(apple.state, 'missing')
        assert.equal(apple.tag, 'BUTTON')
        assert.equal(apple.href, null)
        assert.equal(apple.label, 'Add Apple Music link')
        assert.match(apple.title, /Apple Music not linked/i)
        assert.equal(apple.mark, '+')
        assert.equal(apple.src, '/brand/apple-music-icon.png')
        assert.ok(apple.iconWidth > 0, label + ' Apple Music official icon loads')
        assert.match(apple.iconFilter, /grayscale\(1\)/, label + ' missing Apple icon is gray')
        assert.ok(apple.iconOpacity < 0.8, label + ' missing icon is visibly subdued')
        assert.ok(apple.width >= 44 && apple.height >= 44, label + ' missing Add link target is 44px')
        const rotationAllowance = view === 'simple' ? Math.max(2, layout.cover.width * 0.04) : 1
        assert.ok(layout.art.top <= layout.cover.top + rotationAllowance && layout.art.bottom >= layout.cover.bottom - rotationAllowance, label + ' artwork remains in its block')
        assert.ok(layout.change, label + ' offers Change cover when locked')
        assert.ok(layout.change.top >= layout.cover.bottom - 1, label + ' Change cover sits below the sleeve')
        assert.ok(layout.change.top - layout.cover.bottom <= 44, label + ' Change cover sits directly below the sleeve')
        assert.ok(Math.abs(layout.change.left - layout.cover.left) <= Math.max(4, layout.cover.width * 0.04), label + ' Change cover aligns with the sleeve')
        assert.ok(Math.abs(layout.change.width - layout.cover.width) <= Math.max(8, layout.cover.width * 0.08), label + ' Change cover matches the sleeve width')
        if (view === 'simple') assert.equal(layout.staticPrevious, true, label + ' keeps Simple previous-pick memory tile')
        await capture(browser, 'beta-card-current-' + view + '-' + width)

        // Linked icon opens the app anchor and records a shared Activity click.
        await evaluate(`(() => {
          const link = document.querySelector('.album-art-block [data-streaming-provider="spotify"]')
          link.addEventListener('click', event => event.preventDefault(), {capture:true, once:true})
          link.click()
        })()`)
        await waitFor("document.querySelector('[data-history-click-status]')?.textContent.includes('shared Activity')", label + ' click feedback')
        const clicked = (await app.call('A', 'club')).events.find(event =>
          event.entityType === 'interaction' && event.week === 2 && event.changes?.some(change => change.target === 'spotify'))
        assert.ok(clicked, label + ' linked provider click is recorded as a click, not a play')

        // Missing icon is an Add link action, never an app link.
        await evaluate("document.querySelector('.album-art-block [data-add-streaming-link=\"appleMusic\"]').click()")
        if (view === 'bar') await waitFor("document.querySelector('#form-card')?.open && Boolean(document.querySelector('#streaming-link-url'))", label + ' missing-link form')
        else await waitFor("Boolean(document.querySelector('dialog[open] [name=url]'))", label + ' missing-link form')
        const addLink = await evaluate(`(() => {
          const root = ${view === 'bar' ? "document.querySelector('#form-card')" : "document.querySelector('dialog[open]')"}
          return {
            title: root.querySelector(${view === 'bar' ? "'#form-title'" : "'h2'"}).textContent.trim(),
            label: root.querySelector('input[name=url]')?.getAttribute('aria-label') || root.querySelector('label')?.textContent.replace(/\\s+/g, ' ').trim(),
            providerHrefs: document.querySelectorAll('.album-art-block [data-streaming-provider="appleMusic"][href]').length
          }
        })()`)
        assert.equal(addLink.title, 'Add Apple Music link', label + ' opens the provider-specific Add link form')
        assert.match(addLink.label, /Apple Music/, label + ' Add link field names the provider')
        assert.equal(addLink.providerHrefs, 0, label + ' missing icon never becomes an app link')
        await evaluate(view === 'bar' ? "document.querySelector('#form-cancel').click()" : "document.querySelector('#cancel').click()")
        await waitFor("!document.querySelector('dialog[open]')", label + ' Add link cancel')

        // Reactions and Activity remain available with the new labels.
        if (view === 'bar') await evaluate("document.querySelector('#club-notes').click()")
        else await evaluate("document.querySelector('details[data-club-notes] summary').click()")
        await waitFor("document.querySelector('main')?.innerText.includes('Current reaction appears under Reactions.')", label + ' reactions content')
        const reactionsView = await evaluate(`(() => {
          const root = ${view === 'bar' ? "document.querySelector('#notes')" : "document.querySelector('details[data-club-notes]')"}
          return {heading: root.querySelector('h2,summary')?.textContent.replace(/\\s+/g, ' ').trim() || '', text: root.innerText}
        })()`)
        assert.match(reactionsView.heading || reactionsView.text, /^Reactions\b/, label + ' reactions heading is direct')
        if (view === 'simple') await evaluate("document.querySelector('details[data-club-notes]').scrollIntoView({block:'start'})")
        await capture(browser, 'beta-reactions-' + view + '-' + width)
        if (view === 'bar') await evaluate("document.querySelector('#back-to-bar').click()")
        await evaluate("document.querySelector('.album-history > summary').click()")
        await waitFor("document.querySelectorAll('.album-history .history-item').length > 0", label + ' Activity feed')
        const activity = await evaluate(`(() => {
          const panel = document.querySelector('.album-history')
          return {text: panel.innerText, label: panel.querySelector('summary').textContent.trim()}
        })()`)
        assert.equal(activity.label, 'Activity')
        assert.doesNotMatch(activity.text, /History|Club notes/, label + ' retires old visible labels')
        await evaluate("document.querySelector('.album-history').scrollIntoView({block:'start'})")
        await capture(browser, 'beta-activity-' + view + '-' + width)

        // Top Previous reaches the full earlier card, its reactions, links and Activity.
        await evaluate("document.querySelector('#week-previous').click()")
        await waitFor(cardTitleExpression(view, 'Earlier Lantern') + ' && new URL(location.href).searchParams.get("week")==="1" && document.activeElement?.id==="album-title"', label + ' earlier week')
        const earlier = await evaluate(`(() => {
          const services = [...document.querySelectorAll('.album-art-block [data-streaming-provider]')].map(service => ({
            provider: service.dataset.streamingProvider, tag: service.tagName, state: service.dataset.state,
            href: service.getAttribute('href'), filter: getComputedStyle(service.querySelector('.album-service-icon')).filter
          }))
          const activity = document.querySelector('.album-history[data-history-week="1"]')
          activity.querySelector('summary').click()
          return {
            services,
            legacy: document.querySelector(${view === 'bar' ? "'#listen'" : "'.actions a[data-history-link=album]'"} )?.getAttribute('href') || '',
            previousControls: document.querySelectorAll('#previous-pick,#previous-record').length,
            reactions: ${view === 'bar'
              ? "''"
              : "(() => { const details = document.querySelector('details[data-club-notes]'); if (details) details.open = true; return details?.innerText || '' })()"},
            focus: document.activeElement?.id || ''
          }
        })()`)
        assert.equal(earlier.previousControls, 0, label + ' still has no duplicate Bar dialog on earlier weeks')
        assert.deepEqual(earlier.services.map(service => [service.provider, service.tag, service.state]), [
          ['spotify', 'A', 'linked'], ['appleMusic', 'A', 'linked']
        ])
        assert.ok(earlier.services.every(service => service.filter === 'none'), label + ' linked provider icons keep brand color on earlier weeks')
        assert.equal(earlier.legacy, LEGACY, label + ' preserves the legacy Listen link on earlier weeks')
        if (view === 'bar') {
          assert.equal(earlier.focus, 'album-title', label + ' top Previous moves boundary focus to the heading')
          await evaluate("document.querySelector('#club-notes').click()")
          await waitFor("document.querySelector('#notes')?.open && document.querySelector('#notes')?.innerText.includes('Earlier reaction survives in Activity.')", label + ' earlier reactions')
        } else {
          assert.match(earlier.reactions, /Earlier reaction survives in Activity\./, label + ' earlier reactions stay accessible')
        }
        await waitFor("document.querySelectorAll('.album-history[data-history-week=\"1\"] .history-item').length > 0", label + ' earlier Activity')
        assert.equal(await evaluate("document.querySelector('.album-history[data-history-week=\"1\"] > summary').textContent.trim()"), 'Activity')
        if (view === 'bar') {
          await evaluate("document.querySelector('#back-to-bar').click()")
        }
        await capture(browser, 'beta-card-earlier-' + view + '-' + width)

        // A legacy link stays visible and unchanged when an unreviewed pick is edited.
        await signIn(browser, app, 'A', (view === 'bar' ? '/?' : '/simple?') + 'club=' + campaign.id + '&week=3')
        await waitFor(cardTitleExpression(view, 'Legacy Draft'), label + ' legacy draft')
        await evaluate(view === 'bar' ? "document.querySelector('#edit-album').click()" : "document.querySelector('#pick').click()")
        await waitFor("Boolean(document.querySelector('dialog[open] [name=note]'))", label + ' legacy edit form')
        const legacyForm = await evaluate(`(() => {
          const root = ${view === 'bar' ? "document.querySelector('#form-card')" : "document.querySelector('dialog[open]')"}
          const field = root.querySelector('[name=link]')
          if (root.querySelector('[name=note]')) root.querySelector('[name=note]').value = 'Edited note keeps the old link.'
          return {exists:Boolean(field), value:field?.value || '', id:field?.id || ''}
        })()`)
        assert.equal(legacyForm.exists, true, label + ' shows legacy listening link when one exists')
        assert.equal(legacyForm.value, LEGACY)
        await capture(browser, 'beta-form-legacy-' + view + '-' + width)
        if (view === 'bar') await evaluate("document.querySelector('#card-form').requestSubmit()")
        else await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
        await waitFor(cardTitleExpression(view, 'Legacy Draft') + ' && !document.querySelector("dialog[open]")', label + ' legacy save')
        const savedDraft = (await app.call('A', 'club')).picks.find(pick => pick.week === 3)
        assert.equal(savedDraft.link, LEGACY, label + ' edit preserves the old URL')
        assert.equal(savedDraft.note, 'Edited note keeps the old link.')

        // New albums do not ask for the redundant generic Listening link field.
        await evaluate("document.querySelector('#week-next').click()")
        await waitFor(`(${cardTitleExpression(view, 'Your next listen')} || ${cardTitleExpression(view, 'No record on the turntable yet')})`, label + ' empty next week')
        await evaluate(view === 'bar' ? "document.querySelector('#add-album').click()" : "document.querySelector('#pick').click()")
        await waitFor("Boolean(document.querySelector('dialog[open] [name=title]'))", label + ' new album form')
        assert.equal(await evaluate("Boolean(document.querySelector('dialog[open] #album-link-field, dialog[open] [name=link]'))"), false, label + ' removes generic Listening link from new album forms')
        await capture(browser, 'beta-form-new-' + view + '-' + width)
        await evaluate(view === 'bar' ? "document.querySelector('#form-cancel').click()" : "document.querySelector('#cancel').click()")
        await waitFor("!document.querySelector('dialog[open]')", label + ' new album cancel')
      }
    }
  })

test('VIS-22 album forms keep legacy links and show release-query link states',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Release Link Club',
      start: mondayStart(1),
      weeks: 8,
      members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {week: 2, title: 'Current Pick', artist: 'Current Ensemble', link: '', releaseId: ''})
    for (const view of ['bar', 'simple']) {
      const catalog = delayedCatalog()
      app.env.ALBUM_CATALOG = catalog
      await setViewport(browser, 375, 812)
      await signIn(browser, app, 'A', (view === 'bar' ? '/?' : '/simple?') + 'club=' + campaign.id + '&week=3')
      await waitFor(`(${cardTitleExpression(view, 'Your next listen')} || ${cardTitleExpression(view, 'No record on the turntable yet')})`, view + ' empty week')
      await evaluate(view === 'bar' ? "document.querySelector('#add-album').click()" : "document.querySelector('#pick').click()")
      await waitFor("Boolean(document.querySelector('dialog[open] [name=title]')) && Boolean(document.querySelector('dialog[open] #album-search-button'))", view + ' album form')
      const initial = await evaluate(`(() => {
        const root = ${view === 'bar' ? "document.querySelector('#form-card')" : "document.querySelector('dialog[open]')"}
        return {link:Boolean(root.querySelector('[name=link]')), providers:root.querySelectorAll('.streaming-fields [name^=manual]').length}
      })()`)
      assert.equal(initial.link, false, view + ' removes generic link from a new album')
      assert.equal(initial.providers, 2, view + ' keeps provider-specific optional link fields')
      await capture(browser, 'beta-form-new-release-' + view)
      await evaluate(`(() => {
        const root = ${view === 'bar' ? "document.querySelector('#form-card')" : "document.querySelector('dialog[open]')"}
        for (const [selector, value] of [['#album-artist-field', 'Tidal Octet'], ['#album-title-field', 'Signal Garden']]) {
          const field = root.querySelector(selector)
          field.value = value
          field.dispatchEvent(new Event('input', {bubbles:true}))
        }
        root.querySelector('#album-search-button').click()
      })()`)
      await waitFor("Boolean(document.querySelector('#album-search-button')) && !document.querySelector('[data-album-search]')?.hasAttribute('aria-busy') && document.querySelectorAll('.album-group').length === 1", view + ' search')
      await evaluate(`[...document.querySelectorAll('.album-result')][0].click()`)
      await waitFor("document.querySelector('.album-preview-slot .release-preview:not([hidden])')?.dataset.state === 'loading' && document.querySelector('.album-preview-slot .release-preview:not([hidden]) [data-streaming-state=\"loading\"]')", view + ' link loading state')
      const loading = await evaluate(`(() => {
        const node = document.querySelector('.album-preview-slot .release-preview:not([hidden])')
        return {
          text: node.innerText.replace(/\\s+/g, ' ').trim(),
          busy: node.querySelector('[data-streaming-state=\"loading\"]')?.getAttribute('aria-busy') || node.getAttribute('aria-busy'),
          icons: node.querySelectorAll('.album-service[data-state=\"loading\"] .album-service-icon').length,
          buttons: node.querySelectorAll('[data-add-streaming-link]').length
        }
      })()`)
      assert.match(loading.text, /Checking streaming links|Loading tracklist and streaming links/i, view + ' shows loading for provider links')
      assert.equal(loading.icons, 2, view + ' shows both provider slots while the release query loads')
      assert.equal(loading.buttons, 0, view + ' loading icons do not offer premature actions')
      catalog.resolveRelease()
      await waitFor("document.querySelector('.album-preview-slot .release-preview:not([hidden])')?.dataset.state === 'ready' && document.querySelector('.album-preview-slot .release-preview:not([hidden]) [data-streaming-state=\"ready\"]')", view + ' link populated state')
      const populated = await evaluate(`(() => {
        const node = document.querySelector('.album-preview-slot .release-preview:not([hidden])')
        return {
          text: node.innerText.replace(/\\s+/g, ' ').trim(),
          providers: [...node.querySelectorAll('[data-streaming-provider]')].map(item => ({
            provider:item.dataset.streamingProvider, state:item.dataset.state, tag:item.tagName, href:item.getAttribute('href'),
            label:item.getAttribute('aria-label') || '', filter:getComputedStyle(item.querySelector('.album-service-icon')).filter
          })),
          large: node.querySelectorAll('.streaming-links,.streaming-provider-status').length,
          overflow: node.scrollWidth - node.clientWidth
        }
      })()`)
      assert.equal(populated.large, 0, view + ' keeps release preview free of the large streaming status panel')
      assert.match(populated.text, /Spotify linked · Apple Music not listed — add it below/, view + ' summarizes missing and linked services succinctly')
      assert.deepEqual(populated.providers.map(item => [item.provider, item.state, item.tag]), [
        ['spotify', 'linked', 'A'], ['appleMusic', 'missing', 'SPAN']
      ])
      assert.equal(populated.providers[0].href, SPOTIFY)
      assert.equal(populated.providers[0].filter, 'none')
      assert.match(populated.providers[1].filter, /grayscale\(1\)/)
      assert.equal(populated.providers[1].label, 'Apple Music not listed — add link below')
      assert.ok(populated.overflow <= 1, view + ' release preview fits at 375px')
      await evaluate("document.querySelector('.album-preview-slot .release-preview:not([hidden])').scrollIntoView({block:'center'})")
      await capture(browser, 'beta-release-links-' + view)
      await evaluate(view === 'bar' ? "document.querySelector('#form-cancel').click()" : "document.querySelector('#cancel').click()")
      await waitFor("!document.querySelector('dialog[open]')", view + ' cancel')
    }
  })

test('VIS-22 restricted read-only members see Activity and links without writing controls',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    const directory = (await app.call('A', 'campaigns')).directory
    const listenerC = directory.find(person => person.name === 'Listener C').id
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Restricted Card Club',
      start: mondayStart(1),
      weeks: 8,
      members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {
      week: 1, title: 'Read Only Record', artist: 'Boundary Ensemble', link: '',
      manualSpotify: SPOTIFY, manualAppleMusic: ''
    })
    await app.call('A', 'review', {week: 1, reaction: 'Read-only reaction remains readable.', track: 'First Track'})
    await app.call('A', 'membership', {listener: listenerC, week: 1, action: 'remove', history: 'all'})
    for (const width of [375, 1280]) {
      await setViewport(browser, width, width === 1280 ? 800 : 812)
      for (const view of ['bar', 'simple']) {
        const label = view + ' restricted ' + width + 'px'
        await signIn(browser, app, 'C', (view === 'bar' ? '/?' : '/simple?') + 'club=' + campaign.id + '&week=1')
        await waitFor(cardTitleExpression(view, 'Read Only Record') + ' && Boolean(document.querySelector(".album-art-block"))', label + ' card')
        const access = await evaluate(`(() => {
          const spotify = document.querySelector('.album-art-block [data-streaming-provider="spotify"]')
          const apple = document.querySelector('.album-art-block [data-streaming-provider="appleMusic"]')
          return {
            editControls: document.querySelectorAll('main #edit-album, main #change-cover, main #add-album, main #edit-review, main #write-review, main #pick, main #review').length,
            addLinks: document.querySelectorAll('[data-add-streaming-link]').length,
            spotify: {tag:spotify.tagName, href:spotify.getAttribute('href'), state:spotify.dataset.state, filter:getComputedStyle(spotify.querySelector('.album-service-icon')).filter},
            apple: {tag:apple.tagName, href:apple.getAttribute('href'), tabindex:apple.getAttribute('tabindex'), role:apple.getAttribute('role'), label:apple.getAttribute('aria-label'), state:apple.dataset.state, mark:apple.querySelector('.album-service-mark')?.textContent, filter:getComputedStyle(apple.querySelector('.album-service-icon')).filter},
            reactions: document.querySelector(${view === 'bar' ? "'#club-notes'" : "'details[data-club-notes] summary'"}).textContent.replace(/\\s+/g, ' ').trim(),
            activity: document.querySelector('.album-history > summary').textContent.trim(),
            disclosure: document.querySelector('.history-click-note')?.textContent.trim() || '',
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
          }
        })()`)
        assert.equal(access.editControls, 0, label + ' has no edit or reaction writing controls')
        assert.equal(access.addLinks, 0, label + ' cannot open Add link')
        assert.deepEqual([access.spotify.tag, access.spotify.href, access.spotify.state, access.spotify.filter], ['A', SPOTIFY, 'linked', 'none'])
        assert.deepEqual([access.apple.tag, access.apple.href, access.apple.tabindex, access.apple.role, access.apple.label, access.apple.state, access.apple.mark], ['SPAN', null, null, 'img', 'Apple Music not linked', 'missing', '+'])
        assert.match(access.apple.filter, /grayscale\(1\)/)
        assert.match(access.reactions, /^Reactions\b/)
        assert.equal(access.activity, 'Activity')
        assert.match(access.disclosure, /shared click in Activity/)
        assert.equal(access.overflow, 0)
        await evaluate("document.querySelector('.album-history > summary').click()")
        await waitFor("document.querySelectorAll('.album-history .history-item').length > 0", label + ' Activity')
        assert.match(await evaluate("document.querySelector('.album-history').innerText"), /Read Only Record|added|liked/i)
        await capture(browser, 'beta-restricted-' + view + '-' + width)
      }
    }
  })

test('VIS-22 card controls and forms fit 200% zoom without horizontal overflow',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    browser = await launchChrome()
    const {send, evaluate, wait, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Zoom Card Club',
      start: mondayStart(1),
      weeks: 8,
      members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {
      week: 2, title: 'A Very Long Album Title Without Breaks For Zoom Review', artist: 'The Long Named Ensemble',
      link: '', note: 'Zoom note '.repeat(18), manualSpotify: SPOTIFY, manualAppleMusic: ''
    })
    await app.call('A', 'review', {week: 2, reaction: 'Zoom reaction text '.repeat(14), track: 'A favorite track with a long label'})
    const measure = () => evaluate(`(() => {
      const width = document.documentElement.clientWidth
      const outside = [...document.querySelectorAll('body *')].filter(element => {
        const style = getComputedStyle(element)
        if (style.display === 'none' || style.visibility === 'hidden'
          || element.closest('.art-view, .bar-toolbar, .visually-hidden, dialog:not([open])')) return false
        const rect = element.getBoundingClientRect()
        return rect.width > 0 && (rect.right > width + .5 || rect.left < -.5)
      }).map(element => element.tagName + '#' + element.id + '.' + element.className)
      return {scroll: document.documentElement.scrollWidth, width, outside}
    })()`)
    const assertFits = async label => {
      const metrics = await measure()
      assert.equal(metrics.scroll, metrics.width, label + ' document width')
      assert.deepEqual(metrics.outside, [], label + ' has no element outside the viewport')
    }
    for (const view of ['bar', 'simple']) {
      await setViewport(browser, 375, 812)
      await signIn(browser, app, 'A', (view === 'bar' ? '/?' : '/simple?') + 'club=' + campaign.id + '&week=2')
      await waitFor(cardTitleExpression(view, 'A Very Long Album Title Without Breaks For Zoom Review') + ' && Boolean(document.querySelector(".album-service[data-state]"))', view + ' zoom card')
      await evaluate("document.querySelector('.album-history > summary').click()")
      await waitFor("document.querySelectorAll('.album-history .history-item').length > 0", view + ' zoom activity')
      await evaluate(`(() => {
        const all = [...document.querySelectorAll('body,body *')]
        const values = all.map(element => {
          const style = getComputedStyle(element)
          return [parseFloat(style.fontSize), parseFloat(style.lineHeight)]
        })
        all.forEach((element, index) => {
          if (values[index][0]) element.style.fontSize = (values[index][0] * 2) + 'px'
          if (Number.isFinite(values[index][1]) && values[index][1] > 0) element.style.lineHeight = (values[index][1] * 2) + 'px'
        })
      })()`)
      await wait(80)
      await assertFits(view + ' 375px at 200% text zoom')
      await capture(browser, 'beta-zoom-text-' + view + '-375')
      await evaluate(view === 'bar' ? "document.querySelector('#edit-review').click()" : "document.querySelector('#review').click()")
      await waitFor("Boolean(document.querySelector('dialog[open]'))", view + ' zoom reaction form')
      await assertFits(view + ' reaction form at 200% text zoom')
      await evaluate(view === 'bar' ? "document.querySelector('#form-cancel').click()" : "document.querySelector('#cancel').click()")
      await waitFor("!document.querySelector('dialog[open]')", view + ' zoom form close')
      await setViewport(browser, 188, 406)
      await send('Page.reload')
      await waitFor(cardTitleExpression(view, 'A Very Long Album Title Without Breaks For Zoom Review') + ' && Boolean(document.querySelector(".album-service[data-state]"))', view + ' page zoom card')
      await wait(80)
      await assertFits(view + ' 188px viewport at 200% page zoom')
      await capture(browser, 'beta-zoom-page-' + view + '-188')
      const targets = await evaluate(`[...document.querySelectorAll('.album-art-block .album-service')].map(service => {
        const rect = service.getBoundingClientRect()
        return {width:rect.width, height:rect.height}
      })`)
      assert.ok(targets.length === 2 && targets.every(target => target.width >= 44 && target.height >= 44), view + ' provider icons keep 44px targets at 200% zoom')
    }
  })

test('VIS-22 inline tracklist accordion follows the selected result in Bar and Simple',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const ids = {
      a1: '55555555-5555-4555-8555-555555555551',
      a2: '55555555-5555-4555-8555-555555555552',
      b: '66666666-6666-4666-8666-666666666661',
      c: '77777777-7777-4777-8777-777777777771'
    }
    const groups = {
      a: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
      b: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
      c: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'
    }
    const summary = (id, group, title, index, trackCount) => ({
      id,
      releaseGroupId: group,
      releaseGroupTitle: title,
      title,
      artist: 'Fixture Ensemble',
      date: '2025-01-10',
      year: '2025',
      country: 'GB',
      status: 'Official',
      disambiguation: 'Fictional accordion edition ' + index,
      primaryType: 'Album',
      secondaryTypes: [],
      formats: ['Digital Media'],
      trackCount,
      label: 'Fixture Records',
      catalogNumber: 'VIS-22-' + index,
      hasFrontArt: false
    })
    const a1 = summary(ids.a1, groups.a, 'Signal Garden', 1, 2)
    const a2 = summary(ids.a2, groups.a, 'Signal Garden', 2, 3)
    const b = {...summary(ids.b, groups.b, 'Paper Moons', 1, 0), provider: 'itunes'}
    const c = summary(ids.c, groups.c, 'Quiet Fields', 1, 18)
    const pending = []
    app.env.ALBUM_CATALOG = {
      async search() {
        return {
          query: 'fixture',
          releases: [a1, a2, b, c],
          groups: [
            {key: groups.a, releaseGroupId: groups.a, title: 'Signal Garden', artist: 'Fixture Ensemble', year: '2025', primaryType: 'Album', trackCount: 2, editions: [a1, a2]},
            {key: groups.b, releaseGroupId: groups.b, title: 'Paper Moons', artist: 'Fixture Ensemble', year: '2025', primaryType: 'Album', trackCount: 0, editions: [b]},
            {key: groups.c, releaseGroupId: groups.c, title: 'Quiet Fields', artist: 'Fixture Ensemble', year: '2025', primaryType: 'Album', trackCount: 18, editions: [c]}
          ]
        }
      },
      async release(id) {
        return new Promise((resolve, reject) => pending.push({id, resolve, reject}))
      },
      async art() { return null },
      async groupArt() { return null }
    }
    const waitForPending = async id => {
      for (let index = 0; index < 60; index += 1) {
        const match = pending.find(item => item.id === id)
        if (match) return match
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      throw Error('No pending fictional release lookup for ' + id)
    }
    const resolveRelease = async (id, details) => {
      const item = await waitForPending(id)
      pending.splice(pending.indexOf(item), 1)
      item.resolve(structuredClone(details))
    }
    const tracks = (prefix, count) => Array.from({length: count}, (_, index) => ({
      discNumber: 1,
      position: index + 1,
      number: String(index + 1),
      title: prefix + ' Track ' + String(index + 1).padStart(2, '0'),
      recordingId: '',
      lengthMs: 180000 + index * 1000
    }))
    const details = (edition, titles, streaming = {spotify: SPOTIFY, appleMusic: ''}) => ({
      id: edition.id,
      releaseGroupId: edition.releaseGroupId,
      status: 'ready',
      title: edition.title,
      artist: edition.artist,
      date: edition.date,
      tracks: titles.map((title, index) => ({
        discNumber: 1, position: index + 1, number: String(index + 1), title, recordingId: '', lengthMs: 195000
      })),
      streaming
    })
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Inline Tracklist Club',
      start: mondayStart(1),
      weeks: 8,
      members: [1, 2]
    })
    app.setCampaign(campaign.id)
    const openSearch = async (view, width) => {
      await setViewport(browser, width, width === 1280 ? 800 : 812)
      await signIn(browser, app, 'A', (view === 'bar' ? '/?' : '/simple?') + 'club=' + campaign.id + '&week=2')
      await waitFor(`(${cardTitleExpression(view, 'Your next listen')} || ${cardTitleExpression(view, 'No record on the turntable yet')})`, view + ' empty week')
      await evaluate(view === 'bar' ? "document.querySelector('#add-album').click()" : "document.querySelector('#pick').click()")
      await waitFor("Boolean(document.querySelector('dialog[open] #album-search-button'))", view + ' album form')
      await evaluate(`(() => {
        const root = ${view === 'bar' ? "document.querySelector('#form-card')" : "document.querySelector('dialog[open]')"}
        const artist = root.querySelector('#album-artist-field')
        artist.value = 'Fixture Ensemble'
        artist.dispatchEvent(new Event('input', {bubbles:true}))
        root.querySelector('#album-search-button').click()
      })()`)
      await waitFor("document.querySelectorAll('.album-result').length === 3 && !document.querySelector('[data-album-search]')?.hasAttribute('aria-busy')", view + ' search results')
    }
    const snapshotPreview = view => evaluate(`(() => {
      const root = ${view === 'bar' ? "document.querySelector('#form-card')" : "document.querySelector('dialog[open]')"}
      const preview = root.querySelector('.album-preview-slot .release-preview:not([hidden])')
      const selected = root.querySelector('.album-result[aria-expanded="true"]')
      const groups = [...root.querySelectorAll('.album-group')]
      const owner = preview?.closest('.album-group')
      const button = owner?.querySelector('.album-result')
      const buttonRect = button?.getBoundingClientRect()
      const previewRect = preview?.getBoundingClientRect()
      const trackScroll = preview?.querySelector('.tracklist-scroll')
      const title = ${
        view === 'bar'
          ? "document.querySelector('#album-title-field').value"
          : "root.querySelector('#album-title-field').value"
      }
      return {
        previewCount: root.querySelectorAll('.release-preview').length,
        visibleCount: root.querySelectorAll('.release-preview:not([hidden])').length,
        hiddenCount: root.querySelectorAll('.release-preview[hidden]').length,
        tracklists: root.querySelectorAll('.release-preview:not([hidden]) .tracklist-scroll').length,
        state: preview?.dataset.state || '',
        hidden: preview?.hidden ?? null,
        attached: Boolean(preview?.isConnected),
        owner: owner ? Number(owner.dataset.groupIndex) : null,
        expanded: groups.map(group => group.querySelector('.album-result')?.getAttribute('aria-expanded')),
        pressed: groups.map(group => group.querySelector('.album-result')?.getAttribute('aria-pressed')),
        controls: groups.map(group => group.querySelector('.album-result')?.getAttribute('aria-controls')),
        stableTargets: groups.every(group => {
          const button = group.querySelector('.album-result')
          return button?.getAttribute('aria-controls') === 'album-release-preview-' + group.dataset.groupIndex
            && Boolean(group.querySelector('#album-release-preview-' + group.dataset.groupIndex))
        }),
        selectedId: selected?.id || '',
        selectedGroup: owner ? Number(owner.dataset.groupIndex) : null,
        underResult: Boolean(buttonRect && previewRect && previewRect.top >= buttonRect.bottom - 1),
        thumbnailVisible: Boolean(owner?.querySelector('.album-thumbnail')?.getBoundingClientRect().width),
        services: preview?.querySelectorAll('[data-streaming-state]').length || 0,
        text: preview?.innerText.replace(/\\s+/g, ' ').trim() || '',
        titles: [...(preview?.querySelectorAll('.track-title') || [])].map(item => item.textContent),
        title,
        focused: document.activeElement?.id || '',
        overflow: preview ? preview.scrollWidth - preview.clientWidth : 0,
        dialogOverflow: root.scrollWidth - root.clientWidth,
        trackScrollable: trackScroll ? trackScroll.scrollHeight > trackScroll.clientHeight : false,
        trackOverflow: trackScroll ? trackScroll.scrollWidth - trackScroll.clientWidth : 0
      }
    })()`)

    for (const [view, width] of [['bar', 375], ['simple', 1280]]) {
      const label = view + ' ' + width + 'px'
      if (view === 'simple') await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]})
      else await send('Emulation.setEmulatedMedia', {features: []})
      await openSearch(view, width)
      let snapshot = await snapshotPreview(view)
      assert.equal(snapshot.previewCount, 3, label + ' gives every result its own stable preview panel')
      assert.equal(snapshot.visibleCount, 0, label + ' starts with no preview panel open')
      assert.equal(snapshot.hiddenCount, 3)
      assert.deepEqual(snapshot.expanded, ['false', 'false', 'false'], label + ' starts with no accordion expanded')
      assert.deepEqual(snapshot.controls, ['album-release-preview-0', 'album-release-preview-1', 'album-release-preview-2'])
      assert.equal(snapshot.stableTargets, true, label + ' gives each result a stable owned panel')
      assert.equal(snapshot.tracklists, 0, label + ' shows no duplicate tracklist before selection')

      // Keyboard selection leaves focus on the result, marks it expanded, and opens just its panel.
      await evaluate("document.querySelector('.album-result').focus()")
      await pressKey(browser, 'Enter')
      const firstPending = await waitForPending(ids.a1)
      assert.equal(firstPending.id, ids.a1)
      await waitFor("document.querySelector('.album-result[aria-expanded=\"true\"]') && document.querySelector('.album-preview-slot .release-preview:not([hidden])')?.dataset.state === 'loading'", label + ' keyboard accordion loading')
      snapshot = await snapshotPreview(view)
      assert.equal(snapshot.focused, 'album-result-0', label + ' keeps keyboard focus on the result button')
      assert.equal(snapshot.owner, 0, label + ' loads the first edition into the first result')
      assert.equal(snapshot.expanded[0], 'true')
      assert.equal(snapshot.underResult, true, label + ' expands the preview under the selected album')
      assert.equal(snapshot.thumbnailVisible, true, label + ' keeps result artwork visible')
      assert.equal(snapshot.visibleCount, 1, label + ' leaves no duplicate preview above the results')
      assert.equal(snapshot.services, 1, label + ' keeps streaming state in the inline preview')
      if (view === 'simple') {
        assert.equal(await evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"), true, label + ' exercises reduced-motion mode')
        assert.match(await evaluate("getComputedStyle(document.querySelector('.album-preview-slot .release-preview:not([hidden])')).animationName"), /none/i, label + ' needs no motion to reveal the panel')
      }

      // Select a different result while the first lookup is still pending.
      if (width === 375) {
        await evaluate("(() => { const form = document.querySelector('#form-card'); form.scrollTop = 60; window.__previewScroll = form.scrollTop })()")
      }
      await evaluate("document.querySelectorAll('.album-result')[1].click()")
      await waitForPending(ids.b)
      await resolveRelease(ids.b, details(b, ['Paper Moons', 'Slow Orbit']))
      await waitFor("document.querySelector('#album-release-preview-1')?.dataset.state === 'ready'", label + ' second result preview')
      snapshot = await snapshotPreview(view)
      assert.equal(snapshot.owner, 1, label + ' moves the accordion to the newly selected result')
      assert.deepEqual(snapshot.expanded, ['false', 'true', 'false'], label + ' leaves only one accordion expanded')
      assert.deepEqual(snapshot.pressed, ['false', 'true', 'false'], label + ' records one selected result')
      assert.deepEqual(snapshot.titles, ['Paper Moons', 'Slow Orbit'], label + ' shows the selected result tracks')
      assert.match(snapshot.text, /Spotify linked · Apple Music not listed/, label + ' keeps streaming status beside the inline tracklist')
      assert.equal(snapshot.previewCount, 3)
      assert.equal(snapshot.visibleCount, 1)
      assert.equal(snapshot.tracklists, 1, label + ' renders no duplicate tracklist elsewhere in the form')
      if (width === 375) {
        assert.equal(await evaluate("document.querySelector('#form-card').scrollTop"), await evaluate('window.__previewScroll'), label + ' loading and completion leave the dialog scroll position untouched')
      }

      // Activating the expanded result again collapses its own panel without another lookup.
      await evaluate("document.querySelectorAll('.album-result')[1].click()")
      await waitFor("document.querySelectorAll('.album-preview-slot .release-preview:not([hidden])').length === 0", label + ' collapses expanded result')
      snapshot = await snapshotPreview(view)
      assert.equal(snapshot.visibleCount, 0)
      assert.deepEqual(snapshot.expanded, ['false', 'false', 'false'], label + ' marks the collapsed panel closed')
      assert.deepEqual(snapshot.pressed, ['false', 'true', 'false'], label + ' keeps the chosen result selected while collapsed')
      assert.equal(pending.some(item => item.id === ids.b), false, label + ' collapsing does not issue another album lookup')
      await evaluate("document.querySelectorAll('.album-result')[1].click()")
      await waitFor("document.querySelector('.album-result[aria-expanded=\"true\"]') && document.querySelector('#album-release-preview-1')?.dataset.state === 'loading'", label + ' collapsed result reopens')
      await resolveRelease(ids.b, details(b, ['Paper Moons', 'Slow Orbit']))
      await waitFor("document.querySelector('#album-release-preview-1')?.dataset.state === 'ready'", label + ' collapsed result reopens cleanly')

      // Resolve the late first response only after the second result is visible.
      if (width === 375) await evaluate("window.__previewScroll = document.querySelector('#form-card').scrollTop")
      await resolveRelease(ids.a1, details(a1, ['Late One', 'Late Two']))
      await browser.wait(120)
      assert.equal((await snapshotPreview(view)).owner, 1, label + ' ignores a late response for the previous result')
      assert.deepEqual((await snapshotPreview(view)).titles, ['Paper Moons', 'Slow Orbit'], label + ' late tracks never replace the active album')
      if (width === 375) {
        assert.equal(await evaluate("document.querySelector('#form-card').scrollTop"), await evaluate('window.__previewScroll'), label + ' a late response cannot pull the scroll position')
      }

      // Returning to the first group and switching edition replaces the inline tracks in place.
      await evaluate("document.querySelectorAll('.album-result')[0].click()")
      await resolveRelease(ids.a1, details(a1, ['Original One', 'Original Two']))
      await waitFor("document.querySelector('#album-release-preview-0')?.dataset.state === 'ready'", label + ' first group ready')
      assert.deepEqual((await snapshotPreview(view)).titles, ['Original One', 'Original Two'])
      await evaluate(`(() => {
        const select = document.querySelector('.album-edition-select[data-edition-select="0"]')
        select.focus()
        select.value = '1'
        select.dispatchEvent(new Event('change', {bubbles:true}))
      })()`)
      await resolveRelease(ids.a2, details(a2, ['Alternate One', 'Alternate Two', 'Alternate Three']))
      await waitFor("document.querySelector('#album-release-preview-0')?.dataset.state === 'ready' && document.querySelector('#album-release-preview-0 .track-title')?.textContent === 'Alternate One'", label + ' edition preview')
      snapshot = await snapshotPreview(view)
      assert.equal(snapshot.owner, 0)
      assert.deepEqual(snapshot.titles, ['Alternate One', 'Alternate Two', 'Alternate Three'], label + ' edition change replaces the prior tracks')
      assert.equal(snapshot.focused, 'album-editions-0', label + ' keeps focus on the edition selector')
      assert.deepEqual(snapshot.expanded, ['true', 'false', 'false'])

      // Missing track details stay in the same accessible accordion.
      await evaluate("document.querySelectorAll('.album-result')[1].click()")
      await resolveRelease(ids.b, details(b, []))
      await waitFor("document.querySelector('#album-release-preview-1')?.dataset.state === 'ready' && document.querySelector('#album-release-preview-1')?.innerText.includes('No tracks are listed by Apple iTunes')", label + ' missing tracks')
      snapshot = await snapshotPreview(view)
      assert.equal(snapshot.owner, 1)
      assert.equal(snapshot.tracklists, 0, label + ' does not render an empty track list')
      assert.match(snapshot.text, /No tracks are listed by Apple iTunes\. Free-text favorites still work\./, label + ' names the fallback catalog honestly when tracks are missing')
      assert.doesNotMatch(snapshot.text, /MusicBrainz release/, label + ' never attributes a fallback catalog result to MusicBrainz')
      assert.equal(snapshot.services, 1, label + ' keeps streaming state when tracks are missing')

      // Manual entry hides the accordion without keeping a stale preview higher up.
      await evaluate(`(() => {
        const root = ${view === 'bar' ? "document.querySelector('#form-card')" : "document.querySelector('dialog[open]')"}
        const title = root.querySelector('#album-title-field')
        const artist = root.querySelector('#album-artist-field')
        title.value = 'Entered Manually'
        title.dispatchEvent(new Event('input', {bubbles:true}))
        artist.value = 'Different Manual Artist'
        artist.dispatchEvent(new Event('input', {bubbles:true}))
      })()`)
      await waitFor("document.querySelectorAll('.album-preview-slot .release-preview:not([hidden])').length === 0 && document.querySelectorAll('.album-preview-slot .tracklist-scroll').length === 0", label + ' manual entry hides preview')
      snapshot = await snapshotPreview(view)
      assert.deepEqual(snapshot.expanded, ['false', 'false', 'false'], label + ' manual entry collapses every result')
      assert.deepEqual(snapshot.pressed, ['false', 'false', 'false'])
      assert.equal(snapshot.owner, null)
      assert.equal(snapshot.visibleCount, 0)
      assert.equal(snapshot.tracklists, 0, label + ' leaves no stale inline tracklist after manual entry')
      assert.equal(snapshot.title, 'Entered Manually', label + ' keeps the manual edit')

      if (width === 375) {
        // A long phone tracklist scrolls inside the inline accordion, not sideways.
        await evaluate("document.querySelectorAll('.album-result')[2].click()")
        const longDetails = details(c, Array.from({length: 18}, (_, index) => 'Quiet Fields Track ' + String(index + 1).padStart(2, '0')))
        await resolveRelease(ids.c, longDetails)
        await waitFor("document.querySelector('#album-release-preview-2')?.dataset.state === 'ready'", label + ' long phone tracklist')
        snapshot = await snapshotPreview(view)
        assert.equal(snapshot.owner, 2)
        assert.equal(snapshot.titles.length, 18)
        assert.equal(snapshot.trackScrollable, true, label + ' long tracklist scrolls vertically')
        assert.ok(snapshot.trackOverflow <= 1, label + ' tracklist has no horizontal overflow')
        assert.ok(snapshot.overflow <= 1, label + ' inline preview fits the phone width')
        assert.ok(snapshot.dialogOverflow <= 1, label + ' dialog has no horizontal overflow')
        const scrolled = await evaluate(`(() => {
          const list = document.querySelector('#album-release-preview-2 .tracklist-scroll')
          list.scrollTop = 90
          return list.scrollTop
        })()`)
        assert.ok(scrolled > 0, label + ' tracklist scroll position responds on phone')
        await evaluate("document.querySelector('#album-release-preview-2').scrollIntoView({block:'center'})")
        await capture(browser, 'beta-inline-tracklist-' + view + '-' + width)
      }
      await evaluate(view === 'bar' ? "document.querySelector('#form-cancel').click()" : "document.querySelector('#cancel').click()")
      await waitFor("!document.querySelector('dialog[open]')", label + ' close form')
    }
    await send('Emulation.setEmulatedMedia', {features: []})
  })

test('META-04 Bar and Simple show progressive album enrichment and preserve saved links and cover priority',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const primary = {...releaseDetails({spotify: '', appleMusic: APPLE}), trackCount: 2, hasFrontArt: false}
    const edition = {...primary, year: '2025', primaryType: 'Album'}
    const fallbackId = 'deezer:1222'
    const manualSpotify = 'https://open.spotify.com/album/AlternateFictionalAlbum'
    const pending = []
    const fallbackCover = readFileSync('public/club.jpg')
    app.env.ALBUM_CATALOG = {
      async search() {
        return {query: 'fictional', releases: [edition], groups: [{
          key: GROUP_ID, releaseGroupId: GROUP_ID, title: edition.title, artist: edition.artist, editions: [edition]
        }]}
      },
      async primaryRelease() { return primary },
      async enrichRelease() { return new Promise(resolve => pending.push(resolve)) },
      async release() { return primary },
      async art() { return null },
      async groupArt() { return null },
      async fallbackArt(id) {
        assert.equal(id, fallbackId)
        return {bytes: fallbackCover, type: 'image/jpeg'}
      }
    }
    const enriched = {
      ...primary, streaming: {spotify: SPOTIFY, appleMusic: APPLE},
      provenance: {release: 'musicbrainz', tracks: 'musicbrainz',
        streaming: {spotify: 'musicbrainz', appleMusic: 'itunes'},
        artwork: {provider: 'deezer', releaseId: fallbackId, releaseGroupId: ''}},
      enrichment: {missing: [], unavailable: []}
    }
    browser = await launchChrome()
    await browser.send('Page.enable')
    const {evaluate, waitFor} = browser
    const releasePreview = '.release-preview:not([hidden])'
    for (const view of ['bar', 'simple']) {
      for (const width of [375, 1280]) {
        const campaign = await app.call('A', 'campaigns', {
          name: 'Fictional Catalog ' + view + ' ' + width, start: mondayStart(1), weeks: 8, members: [1, 2]
        })
        app.setCampaign(campaign.id)
        await setViewport(browser, width, width === 375 ? 812 : 800)
        const path = (view === 'bar' ? '/?' : '/simple?') + 'club=' + campaign.id + '&week=2'
        await signIn(browser, app, 'A', path)
        const entry = view === 'bar' ? '#add-album' : '#pick'
        await waitFor(`Boolean(document.querySelector('${entry}'))`, view + ' add album control')
        await evaluate(`document.querySelector('${entry}').click()`)
        await waitFor("Boolean(document.querySelector('dialog[open] #album-search-button'))", view + ' album form')
        await evaluate(`(() => {
          const field = document.querySelector('#album-artist-field')
          field.value = 'Tidal Octet'
          field.dispatchEvent(new Event('input', {bubbles:true}))
          document.querySelector('#album-search-button').click()
        })()`)
        await waitFor("Boolean(document.querySelector('.album-result'))", view + ' release result')
        await evaluate("document.querySelector('.album-result').click()")
        await waitFor(`document.querySelector('${releasePreview}')?.dataset.state === 'enriching' &&
          document.querySelector('${releasePreview}')?.textContent.includes('Opening Bell') &&
          document.querySelector('${releasePreview} [data-streaming-provider="appleMusic"][data-state="linked"]')`, view + ' primary metadata before enrichment')
        assert.equal(pending.length, 1)
        const uploadManually = width === 1280
        if (uploadManually) {
          await evaluate(`(() => {
            const field = document.querySelector('#album-title-field')
            field.value = 'An Unrelated Album'
            field.dispatchEvent(new Event('input', {bubbles: true}))
          })()`)
          pending.shift()(enriched)
          assert.equal(await evaluate(`document.querySelector('${releasePreview}')`), null)
          await evaluate("document.querySelector('.album-result').click()")
          await waitFor(`document.querySelector('${releasePreview}')?.dataset.state === 'enriching'`, view + ' reselects the release')
          assert.equal(pending.length, 1)
          pending.shift()(enriched)
          await waitFor(`document.querySelector('${releasePreview} [data-streaming-provider="spotify"][data-state="linked"]')`, view + ' enriched Spotify')
        } else {
          assert.equal(await evaluate(`document.querySelector('${releasePreview} [data-streaming-provider="spotify"]')?.dataset.state`), 'loading')
        }
        if (uploadManually) await evaluate(`(async () => {
          const bytes = await (await fetch('/club.jpg')).blob()
          const upload = new DataTransfer()
          upload.items.add(new File([bytes], 'manual.jpg', {type: 'image/jpeg'}))
          const field = document.querySelector('[name="art"]')
          field.files = upload.files
          field.dispatchEvent(new Event('change', {bubbles:true}))
          document.querySelector('#manualSpotify').value = '${manualSpotify}'
        })()`)
        await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
        const expectedLookups = uploadManually ? 1 : 2
        for (let attempt = 0; pending.length < expectedLookups && attempt < 60; attempt++) await browser.wait(50)
        assert.equal(pending.length, expectedLookups, view + ' requests verified catalog metadata on save')
        const saveLookup = pending.pop()
        saveLookup(enriched)
        pending.shift()?.(enriched)
        await waitFor(`!document.querySelector('dialog[open]') && (${cardTitleExpression(view, primary.title)})`, view + ' saved album')
        const image = view === 'bar' ? '#album-cover' : 'img[data-week="2"]'
        await waitFor(`document.querySelector('${image}')?.src.startsWith('blob:')`, view + ' displays saved artwork')
        const saved = await app.call('A', 'club')
        const details = saved.releaseDetails.find(item => item.week === 2)
        assert.equal(details.releaseId, RELEASE_ID)
        assert.equal(details.streaming.spotify.url, uploadManually ? manualSpotify : SPOTIFY)
        assert.equal(details.streaming.appleMusic.url, APPLE)
        assert.deepEqual(details.provenance.artwork, enriched.provenance.artwork)
        assert.equal(saved.covers.includes(2), uploadManually)
        await signIn(browser, app, 'A', path)
        await waitFor(`(${cardTitleExpression(view, primary.title)}) && document.querySelector('${image}')?.src.startsWith('blob:')`, view + ' reload displays the appropriate artwork')
      }
    }
  })
