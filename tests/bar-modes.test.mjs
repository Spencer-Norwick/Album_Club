import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'
import {html} from '../preview.mjs'

async function fixture(t, width = 375) {
  const app = await startAlbumClub()
  t.after(() => app.close())
  const browser = await launchChrome()
  t.after(() => browser.close())
  const {send, evaluate, resize, waitFor} = browser
  await send('Page.enable')
  await send('Page.bringToFront')
  await send('Network.enable')
  await send('Network.setCacheDisabled', {cacheDisabled:true})
  await resize(width, width === 375 ? 812 : 800, 1, width, 812)
  // A view switch replaces the document. Wait outside its JS context so
  // polling cannot race destruction of the old execution context.
  const loader = async () => (await send('Page.getFrameTree')).frameTree.frame.loaderId
  async function navigate(action) {
    const before = await loader()
    await action()
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await loader() !== before) return
      await browser.wait()
    }
    assert.fail('View switch did not load a new document')
  }
  const go = path => navigate(() => send('Page.navigate', {url:app.origin + path}))
  const click = selector => evaluate(`document.querySelector('${selector}').click()`)
  const switchView = selector => navigate(() => click(selector))
  async function view(selector, name) {
    await waitFor(`document.querySelector('${selector}')?.getBoundingClientRect().height >= 44`, name)
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, name)
    const dir = process.env.MODES_SCREENSHOT_DIR
    if (dir) {
      mkdirSync(dir, {recursive:true})
      const shot = await send('Page.captureScreenshot', {format:'png'})
      writeFileSync(join(dir, name + '-' + width + '.png'), Buffer.from(shot.data, 'base64'))
    }
  }
  return {...app, ...browser, go, click, switchView, view}
}

test('VIS-15 direct views, preference, sign-out and script-free escape', {skip:skipWithoutChrome}, async t => {
  const {go, click, switchView, view, send, evaluate, waitFor, origin} = await fixture(t)
  await go('/')
  await waitFor("Boolean(document.querySelector('#knock'))", 'bar interactive')
  await view('#switch-simple', 'default')
  assert.equal(await evaluate('location.pathname'), '/')
  await switchView('#switch-simple')
  await view('#switch-bar', 'simple')
  assert.equal(await evaluate('location.pathname'), '/simple')
  assert.equal(await evaluate('localStorage.clubView'), 'simple')
  assert.deepEqual(await evaluate("performance.getEntriesByType('resource').filter(r=>r.name.includes('prototype')).map(r=>r.name)"), [])
  await go('/')
  await view('#switch-simple', 'direct-bar')
  await go('/simple')
  await view('#switch-bar', 'direct-simple')
  await send('Page.navigate', {url:origin + '/?view=preferred'})
  await waitFor("location.pathname==='/simple' && Boolean(document.querySelector('#switch-bar'))", 'preferred simple')
  await view('#switch-bar', 'preferred-simple')
  await switchView('#switch-bar')
  await view('#switch-simple', 'returned-bar')
  assert.equal(await evaluate('location.pathname'), '/')
  assert.equal(await evaluate('localStorage.clubView'), 'bar')
  await send('Page.navigate', {url:origin + '/?view=preferred'})
  await waitFor("location.pathname==='/' && Boolean(document.querySelector('#switch-simple'))", 'preferred bar')
  await view('#switch-simple', 'preferred-bar')
  await switchView('#switch-simple')
  await view('#switch-bar', 'signed-out-simple')
  await evaluate("localStorage.clubKey='A'")
  await send('Page.reload')
  await waitFor("document.querySelector('#ownerToggle')", 'owner')
  await click('#account')
  await waitFor("document.querySelector('#enter') && !localStorage.clubKey", 'signed out')
  assert.equal(await evaluate('localStorage.clubView'), 'simple')
  await send('Network.setBlockedURLs', {urls:['*prototype*.mjs*','*prototype*.png*']})
  await go('/')
  await view('#switch-simple', 'no-script')
  await switchView('#switch-simple')
  await view('#switch-bar', 'escape')
  await click('#account')
  await view('#recover', 'recovery')
  assert.doesNotMatch(html, /switch-bar|prototype\.html|modes\.mjs|clubView/)
})

test('VIS-15 switches protect drafts and preserve joined club and visible return week', {skip:skipWithoutChrome}, async t => {
  for (const width of [375, 1280]) {
    const {call, setCampaign, go, click, switchView, view, send, evaluate, waitFor} = await fixture(t, width)
    const {id} = await call('A','campaigns',{name:'Late Room', start:'2020-01-06', weeks:4, members:[1]})
    setCampaign(id)
    await call('A','pick',{week:4,title:'Last Light',artist:'Evening',link:'',note:''})
    await go('/simple')
    await view('#switch-bar', 'simple')
    await evaluate("localStorage.clubKey='A'")
    await go('/simple?club=' + id)
    await waitFor("document.querySelector('#review')", 'record')
    await view('#switch-bar', 'journal')
    await click('#review')
    await evaluate(`document.querySelector('[name=reaction]').value='draft text'
      window.confirm=msg=>{window.question=msg;return false}`)
    await switchView('dialog [data-switch]')
    await waitFor("document.querySelector('#album-title')?.textContent.includes('Last Light') && document.querySelector('#reaction-field')?.value==='draft text'", 'Bar restored draft')
    assert.equal(await evaluate('typeof window.question'), 'undefined', 'text-only drafts switch without a discard prompt')
    assert.equal(await evaluate("new URL(location.href).searchParams.get('club')"), String(id))
    assert.equal(await evaluate("JSON.stringify(localStorage).includes('draft text') || location.href.includes('draft')"), false)
    assert.equal(await evaluate(`JSON.parse(sessionStorage.getItem('albumClub.draft.v1:${id}:0:4:reaction')).to`), 'bar')
    await click('#form-cancel')
    await waitFor("!document.querySelector('#card-form')?.open", 'restored draft cancelled')
    assert.equal(await evaluate(`(async()=>{
      document.querySelector('#write-review').click()
      const control=document.querySelector('#card-form [data-switch]')
      control.focus()
      await new Promise(requestAnimationFrame)
      return document.activeElement===control
    })()`), true, 'opening a dialog must not pull focus back from Switch view')
    await evaluate("document.querySelector('#reaction-field').value='Bar draft'")
    await switchView('#card-form [data-switch]')
    await waitFor("document.querySelector('[name=reaction]')?.value==='Bar draft'", 'Simple restored Bar draft')
    assert.equal(await evaluate('localStorage.clubView'), 'simple')
    await click('#cancel')
    await waitFor("!document.querySelector('dialog[open]')", 'Simple restored draft cancelled')
    await switchView('#switch-bar')
    await waitFor("document.querySelector('#bar-menu')", 'returned to bar')
    await click('#bar-menu')
    await view('#full-controls', 'menu')
    await switchView('#full-controls')
    await waitFor("document.querySelector('#ownerToggle') && document.querySelector('#review')", 'Simple record')
    await click('#archive')
    await waitFor("document.querySelector('#json') && document.querySelector('#csv') && document.querySelector('.entry')", 'exports')
    await click('.entry')
    await switchView('#switch-bar')
    await waitFor("document.querySelector('article.bar-frame')?.dataset.week==='1' && document.querySelector('#album-title')?.textContent==='No record on the turntable yet'", 'selected earlier week in Bar')
    assert.equal(await evaluate("new URL(location.href).searchParams.get('week')"), '1')
    await click('#bar-menu')
    await view('#full-controls', 'return')
    await switchView('#full-controls')
    await waitFor("document.querySelector('.week-navigation-current')?.textContent.includes('Week 01')", 'selected week back in Simple')
    assert.equal(await evaluate('localStorage.clubKey'), 'A')
    await evaluate("window.beforeReload=true")
    await send('Page.reload')
    await waitFor("!window.beforeReload && document.readyState==='complete' && document.querySelector('.week-navigation-current')?.textContent.includes('Week 01')", 'reloaded')
  }
})

test('VIS-15 denied preference, blocked art, hidden weeks and revoked access', {skip:skipWithoutChrome}, async t => {
  const {call, go, click, switchView, view, send, evaluate, waitFor} = await fixture(t)
  const {id,key} = await call('A','keys',{name:'Elm'})
  await call('A','membership',{listener:id,action:'add',week:6,history:'joined'})
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    const read=Storage.prototype.getItem
    Storage.prototype.getItem=function(k){if(k==='clubView')throw Error('denied');return read.call(this,k)}
    const save=Storage.prototype.setItem
    Storage.prototype.setItem=function(k,v){if(k==='clubView')throw Error('denied');return save.call(this,k,v)}
  `})
  await send('Network.setBlockedURLs',{urls:['*prototype*.png*']})
  await go('/?view=preferred')
  await view('#switch-simple','before')
  await evaluate('localStorage.clubKey='+JSON.stringify(key))
  await go('/simple?club=1&week=2')
  await waitFor("document.querySelector('.week-navigation-current')?.textContent.includes('Week 06')", 'hidden week rejected')
  await switchView('#switch-bar')
  await waitFor("document.querySelector('#bar-menu') && document.querySelector('#scene-art')?.hidden", 'fallback')
  assert.equal(await evaluate("'clubView' in localStorage"),false)
  await click('#bar-menu')
  assert.equal(await evaluate("!!document.querySelector('#return-week')"), false)
  const other = await call('A','campaigns',{name:'Other',start:'2020-01-06',weeks:8,members:[id]})
  await call('A','membership',{listener:id,action:'remove',week:7,history:'revoke'})
  await switchView('#full-controls')
  await waitFor("document.querySelector('.week-navigation-current')?.textContent.includes('Week 08')", 'fallback ignores former club week')
  assert.equal(await evaluate("document.querySelector('#switch').value"),String(other.id))
  await switchView('#switch-bar')
  await waitFor("document.querySelector('#bar-menu')", 'remaining joined club')
  await click('#bar-menu')
  await call('A','keys/change',{id,action:'revoke',version:0})
  await switchView('#full-controls')
  await waitFor("document.querySelector('#enter') && !localStorage.clubKey", 'revoked')
  assert.equal(await evaluate("!!document.querySelector('#switch')"),false)
})

test('VIS-15 switching from an earlier week keeps the visible record in Simple', {skip:skipWithoutChrome}, async t => {
  for (const width of [375, 1280]) {
    const {call, setCampaign, go, click, switchView, view, evaluate, waitFor} = await fixture(t, width)
    const {id} = await call('A','campaigns',{name:'Through the gap', start:'2020-01-06', weeks:4, members:[1,2]})
    setCampaign(id)
    await call('A','membership',{listener:2,action:'remove',week:2,history:'joined'})
    await call('A','membership',{listener:2,action:'add',week:4,history:'joined'})
    for (const [week, title] of [[2,'Earlier Light'],[3,'Hidden Light'],[4,'Current Light']]) {
      await call('A','pick',{week,title,artist:'A Quartet'})
    }
    await go('/simple')
    await waitFor("document.querySelector('#switch-bar')", 'journal ready')
    await evaluate("localStorage.clubKey='C'")
    await go('/?club=' + id)
    await waitFor("document.querySelector('#album-title')?.textContent === 'Current Light' && Boolean(document.querySelector('#week-previous'))", 'current week ready')
    assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record'))"), false, 'no duplicate previous-pick dialog exists')
    await click('#week-previous')
    await waitFor("document.querySelector('#album-title')?.textContent === 'Earlier Light' && document.querySelector('#app').dataset.viewedWeek === '2'", 'earlier week reached by top Previous')
    assert.equal(await evaluate("Boolean(document.querySelector('#previous-pick, #previous-record'))"), false, 'top Previous replaces the redundant dialog')
    await click('#bar-menu')
    await switchView('#full-controls')
    await waitFor("document.querySelector('.info h2')?.textContent === 'Earlier Light'", 'earlier record in Simple')
    assert.equal(await evaluate('location.pathname'), '/simple')
    assert.equal(await evaluate("location.search"), '?club=' + id + '&week=2')
    await switchView('#switch-bar')
    await waitFor("document.querySelector('#album-title')?.textContent === 'Earlier Light' && document.querySelector('article.bar-frame')?.dataset.week === '2'", 'selected earlier record in Bar')
    assert.equal(await evaluate('location.pathname'), '/')
    assert.equal(await evaluate("location.search"), '?club=' + id + '&week=2')
    await click('#bar-menu')
    await switchView('#full-controls')
    await waitFor("document.querySelector('.info h2')?.textContent === 'Earlier Light'", 'selected record returns to Simple')
    assert.equal(await evaluate('location.pathname'), '/simple')
    assert.equal(await evaluate("location.search"), '?club=' + id + '&week=2')
  }
})

test('VIS-15 one attributed reaction and the selector cover survive a Bar Simple round trip', {skip:skipWithoutChrome}, async t => {
  for (const width of [375, 1280]) {
    const {call, setCampaign, origin, go, click, switchView, view, evaluate, waitFor} = await fixture(t, width)
    const {id} = await call('A','campaigns',{name:'Second room', start:'2020-01-06', weeks:2, members:[1,2]})
    setCampaign(id)
    await call('B','pick',{week:2,title:'Blue Hour',artist:'The Kiso Trio'})
    const response = await fetch(origin + '/api/cover/2', {
      method:'PUT', headers:{Authorization:'Bearer B','X-Campaign':String(id),'Content-Type':'image/jpeg'},
      body:readFileSync('docs/art/blue.jpg')
    })
    assert.equal(response.status, 200)
    await go('/simple')
    await waitFor("document.querySelector('#switch-bar')", 'journal ready')
    await evaluate("localStorage.clubKey='C'")
    await go('/?club=' + id)
    await waitFor("document.querySelector('#album-cover')?.src.startsWith('blob:') && document.querySelector('#album-cover').naturalWidth === 800", 'Bar cover')
    await click('#write-review')
    await evaluate("document.querySelector('#reaction-field').value='Soft brass'")
    await click('#form-submit')
    await waitFor("document.querySelector('#edit-review') && !document.querySelector('#form-card').open", 'saved in Bar')
    await click('#bar-menu')
    await switchView('#full-controls')
    await waitFor("document.querySelector('aside p')?.textContent === 'Soft brass' && document.querySelector('.print img')?.src.startsWith('blob:') && document.querySelector('.print img').naturalWidth === 800", 'journal note and cover')
    assert.equal(await evaluate("document.querySelector('aside b').textContent"), 'Listener C')
    assert.equal(await evaluate("document.querySelector('#assign b').textContent"), 'Listener B')
    assert.equal(await evaluate("document.querySelector('.info h2').textContent"), 'Blue Hour')
    assert.equal(await evaluate('location.pathname'), '/simple')
    assert.equal(await evaluate("location.search"), '?club=' + id + '&week=2')
    assert.deepEqual(await evaluate("performance.getEntriesByType('resource').filter(r=>r.name.includes('prototype')).map(r=>r.name)"), [])
    await click('#review')
    await evaluate("document.querySelector('[name=reaction]').value='Warm brass'; document.querySelector('[name=track]').value='Late Night'")
    await click('form .solid')
    await waitFor("document.querySelector('aside p')?.textContent === 'Warm brass'", 'saved in Simple')
    await switchView('#switch-bar')
    await waitFor("document.querySelector('#album-title')?.textContent === 'Blue Hour' && document.querySelector('#album-cover')?.naturalWidth === 800", 'returned record')
    await click('#club-notes')
    await view('#back-to-bar', 'updated-notes')
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#notes .note-item'), el=>el.innerText.trim().split(/\\s*\\n+\\s*/))"),
      [['Listener C · You','Warm brass','Favorite track · Late Night']])
    const {reviews} = await call('C','club')
    assert.deepEqual(reviews.map(({week,member,reaction,track})=>({week,member,reaction,track})),
      [{week:2,member:2,reaction:'Warm brass',track:'Late Night'}])
  }
})

test('VIS-18 root serves the listening bar with in-UI Simple access', {skip:skipWithoutChrome}, async t => {
  for (const width of [375,1280]) {
    const {go, switchView, view, send, evaluate, waitFor, origin} = await fixture(t, width)
    await go('/')
    await waitFor("Boolean(document.querySelector('#knock'))", 'bar interactive')
    await view('#switch-simple', 'root bar')
    assert.equal(await evaluate('location.pathname'), '/')
    assert.match(await evaluate('document.title'), /listening bar/i)
    await switchView('#switch-simple')
    await view('#switch-bar', 'root simple link')
    assert.equal(await evaluate('location.pathname'), '/simple')
    assert.equal(await evaluate('localStorage.clubView'), 'simple')
    assert.deepEqual(await evaluate("performance.getEntriesByType('resource').filter(r=>r.name.includes('prototype')).map(r=>r.name)"), [])
    await evaluate("localStorage.clubKey='A'")
    await switchView('#switch-bar')
    await waitFor("document.querySelector('#app')?.dataset.screen === 'bar' && document.querySelector('.greeting')?.textContent.includes('Listener A')", 'session retained')
    assert.equal(await evaluate('location.pathname'), '/')
    assert.equal(await evaluate('localStorage.clubKey'), 'A')
    await evaluate("document.querySelector('#bar-menu').click()")
    await view('#full-controls', 'signed-in Simple link')
    await switchView('#full-controls')
    await waitFor("location.pathname==='/simple' && Boolean(document.querySelector('#ownerToggle')) && localStorage.clubKey==='A'", 'menu opens Simple with session')
    assert.equal(await evaluate('localStorage.clubView'), 'simple')
    await send('Page.navigate', {url:origin + '/?view=simple&club=1&week=2'})
    await waitFor("location.pathname==='/simple' && location.search==='?club=1&week=2' && Boolean(document.querySelector('#switch-bar'))", 'legacy simple redirect')
    await send('Page.navigate', {url:origin + '/prototype.html?club=1'})
    await waitFor("location.pathname==='/' && location.search==='?club=1' && Boolean(document.querySelector('#switch-simple'))", 'legacy bar redirect')
  }
})
