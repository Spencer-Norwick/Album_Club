import test from 'node:test'
import assert from 'node:assert/strict'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

function mondayStart(weeksBack = 1) {
  const today = new Date()
  const offset = (today.getUTCDay() + 6) % 7
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset - weeksBack * 7))
    .toISOString().slice(0, 10)
}

async function setViewport(browser, width, height = 812) {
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

test('VIS-14 Bar top Previous reaches the full earlier card without a duplicate dialog',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Earlier Week Club',
      start: mondayStart(1),
      weeks: 6,
      members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'pick', {
      week: 1, title: 'High Country', artist: 'The First Ensemble', link: 'https://example.org/high-country',
      note: 'Earlier selector note with enough length to wrap naturally at phone widths without hiding anything.',
      manualSpotify: 'https://open.spotify.com/album/AbCdEfGhIjKlMnOpQrStUv', manualAppleMusic: ''
    })
    await app.call('A', 'theme', {week: 1, theme: 'Gold Evening'})
    await app.call('B', 'review', {week: 1, reaction: 'Earlier reaction stays with the earlier pick.', track: 'Opening Track'})
    await app.call('A', 'pick', {
      week: 2, title: 'Current Signal', artist: 'The Second Ensemble', link: '',
      note: 'Current selector note.', manualSpotify: '', manualAppleMusic: ''
    })
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'})
    for (const width of [375, 414, 1280]) {
      const height = width === 1280 ? 800 : 812
      const label = 'Bar ' + width + 'px'
      await setViewport(browser, width, height)
      await signIn(browser, app, 'A', '/?club=' + campaign.id + '&week=2')
      await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && document.querySelector('#album-title')?.textContent==='Current Signal'", label + ' current record')
      assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record, #previous-cover, .previous-pick-dialog'))"), false, label + ' has no redundant previous-pick button or dialog')
      assert.equal(await evaluate("document.querySelector('#week-previous').dataset.weekTarget"), '1')
      assert.equal(await evaluate("document.querySelector('#week-next').dataset.weekTarget"), '3')
      await evaluate("document.querySelector('#week-previous').click()")
      await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='1' && document.querySelector('#album-title')?.textContent==='High Country' && document.activeElement?.id==='album-title'", label + ' earlier week')
      const earlier = await evaluate(`(() => {
        const card = document.querySelector('article.bar-frame')
        const link = card.querySelector('#listen')
        const reactions = card.querySelector('#club-notes')
        const audio = card.querySelector('.album-history > summary')
        const box = element => {
          const rect = element.getBoundingClientRect()
          return {width:rect.width, height:rect.height, left:rect.left, right:rect.right}
        }
        return {
          title: card.querySelector('#album-title').textContent,
          artist: card.querySelector('.artist').textContent,
          selector: card.querySelector('.selector-line').textContent.replace(/\\s+/g, ' ').trim(),
          theme: card.querySelector('.theme').textContent.replace(/\\s+/g, ' ').trim(),
          note: card.querySelector('.album-note').textContent,
          link: link?.getAttribute('href') || '',
          linkSize: link ? box(link) : null,
          reactions: reactions.textContent.replace(/\\s+/g, ' ').trim(),
          reactionsSize: box(reactions),
          activity: audio.textContent.trim(),
          activitySize: box(audio),
          services: [...card.querySelectorAll('.album-art-block [data-streaming-provider]')].map(service => ({
            provider:service.dataset.streamingProvider,
            state:service.dataset.state,
            tag:service.tagName,
            href:service.getAttribute('href'),
            filter:getComputedStyle(service.querySelector('.album-service-icon')).filter
          })),
          dialogCount: document.querySelectorAll('dialog').length,
          previousCount: document.querySelectorAll('#previous-pick, #previous-record, .previous-pick-dialog').length,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          viewport: innerWidth
        }
      })()`)
      assert.equal(earlier.title, 'High Country')
      assert.equal(earlier.artist, 'The First Ensemble')
      assert.match(earlier.selector, /Selected by Listener A/)
      assert.equal(earlier.theme, 'Theme Gold Evening')
      assert.match(earlier.note, /Earlier selector note/)
      assert.equal(earlier.link, 'https://example.org/high-country')
      assert.ok(earlier.linkSize.height >= 44, label + ' earlier Listen link keeps its touch target')
      assert.match(earlier.reactions, /^Reactions 1 reaction/)
      assert.ok(earlier.reactionsSize.height >= 44, label + ' Reactions keeps its touch target')
      assert.equal(earlier.activity, 'Activity')
      assert.ok(earlier.activitySize.height >= 44, label + ' Activity keeps its touch target')
      assert.equal(earlier.previousCount, 0, label + ' adds no duplicate dialog after navigation')
      assert.equal(earlier.dialogCount, 1, label + ' has only the reaction viewer dialog in the DOM')
      assert.equal(earlier.overflow, 0, label + ' has no horizontal overflow')
      assert.deepEqual(earlier.services.map(service => [service.provider, service.state, service.tag]), [
        ['spotify', 'linked', 'A'], ['appleMusic', 'missing', 'BUTTON']
      ])
      assert.equal(earlier.services[0].filter, 'none')
      assert.match(earlier.services[1].filter, /grayscale\(1\)/)
      assert.equal(await evaluate("document.querySelector('#week-previous').disabled"), true, label + ' week 1 disables Previous')
      assert.equal(await evaluate("document.querySelector('#week-next').dataset.weekTarget"), '2')

      // The earlier card owns the same reactions and Activity depth as the current card.
      await evaluate("document.querySelector('#club-notes').click()")
      await waitFor("document.querySelector('#notes')?.open && document.querySelector('#notes')?.innerText.includes('Earlier reaction stays with the earlier pick.')", label + ' earlier reactions')
      assert.equal(await evaluate("document.querySelector('#notes h2').textContent.trim()"), 'Reactions')
      assert.equal(await evaluate("document.querySelector('#notes .note-track').textContent.trim()"), 'Favorite track · Opening Track')
      await evaluate("document.querySelector('#back-to-bar').click()")
      await waitFor("!document.querySelector('#notes')?.open && document.activeElement?.id==='club-notes'", label + ' reactions focus return')
      await evaluate("document.querySelector('.album-history[data-history-week=\"1\"] > summary').click()")
      await waitFor("document.querySelectorAll('.album-history[data-history-week=\"1\"] .history-item').length > 0", label + ' earlier Activity feed')
      assert.match(await evaluate("document.querySelector('.album-history[data-history-week=\"1\"]').innerText"), /added|liked|link/i)

      await evaluate("document.querySelector('#week-next').click()")
      await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='2' && document.querySelector('#album-title')?.textContent==='Current Signal'", label + ' returns to current record')
      assert.equal(await evaluate("document.querySelectorAll('#previous-pick, #previous-record, .previous-pick-dialog').length"), 0)
      assert.equal(await evaluate("Boolean(document.querySelector('#edit-review'))"), true, label + ' returns to current-week edit controls')
    }
  })

test('VIS-14 hidden and gapped earlier weeks stay unavailable through top navigation',
  {skip: skipWithoutChrome}, async t => {
    const app = await startAlbumClub()
    let browser
    t.after(async () => {
      await browser?.close()
      await app.close()
    })
    const directory = (await app.call('A', 'campaigns')).directory
    const listenerC = directory.find(person => person.name === 'Listener C').id
    const campaign = await app.call('A', 'campaigns', {
      name: 'Fictional Gapped Earlier Club',
      start: mondayStart(1),
      weeks: 8,
      members: [1, 2]
    })
    app.setCampaign(campaign.id)
    await app.call('A', 'membership', {listener: listenerC, action: 'remove', week: 2, history: 'joined'})
    await app.call('A', 'membership', {listener: listenerC, action: 'add', week: 4, history: 'joined'})
    await app.call('A', 'pick', {week: 1, title: 'First Visible', artist: 'Opening Ensemble'})
    await app.call('A', 'pick', {week: 3, title: 'Hidden Bloom', artist: 'Secret Artist'})
    await app.call('A', 'pick', {week: 4, title: 'Second Visible', artist: 'Middle Ensemble'})
    browser = await launchChrome()
    const {send, evaluate, waitFor} = browser
    await send('Page.enable')
    await setViewport(browser, 375, 812)
    await signIn(browser, app, 'C', '/?club=' + campaign.id + '&week=4')
    await waitFor("document.querySelector('#app')?.dataset.screen==='bar' && document.querySelector('#album-title')?.textContent==='Second Visible'", 'gapped visible week')
    assert.equal(await evaluate("document.querySelector('#week-previous').dataset.weekTarget"), '1', 'top Previous skips hidden weeks two and three')
    assert.equal(await evaluate("document.body.innerText.includes('Hidden Bloom') || document.body.innerText.includes('Secret Artist')"), false, 'hidden week is never rendered')
    assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record'))"), false, 'no local previous dialog bypasses access')
    await evaluate("document.querySelector('#week-previous').click()")
    await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='1' && document.querySelector('#album-title')?.textContent==='First Visible'", 'first visible earlier week')
    assert.equal(await evaluate("location.search.includes('week=1')"), true)
    assert.equal(await evaluate("document.body.innerText.includes('Hidden Bloom') || document.body.innerText.includes('Secret Artist')"), false, 'hidden week stays absent after Previous')
    assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record'))"), false)
  })
