import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import * as data from '../public/data.mjs'
import {arrangeScene} from '../public/gestures.mjs'
import {html} from '../preview.mjs'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const dataSource = read('public/data.mjs').replaceAll('export ', '')
const appSource = read('public/app.mjs').replace(/^import .*$/m, '')
const prototypeSource = read('public/prototype.mjs')
  .replace(/^import .*$/gm, '')
  .replace(/\nboot\(\)\s*$/, '')

function fixedDate(iso) {
  const [year, month, day] = iso.split('-').map(Number)
  const fixed = new Date(year, month - 1, day, 12).getTime()
  return class FixedDate extends Date {
    constructor(...args) {
      if (args.length) super(...args)
      else super(fixed)
    }
    static now() {
      return fixed
    }
  }
}

function fakeNode() {
  return {
    innerHTML: '',
    textContent: '',
    value: '',
    hidden: false,
    disabled: false,
    dataset: {},
    style: {},
    children: [],
    classList: {add() {}, remove() {}, toggle() {}, contains() { return false }},
    setAttribute() {},
    getAttribute() { return null },
    addEventListener() {},
    insertAdjacentHTML() {},
    replaceChildren() { this.children = [] },
    append() {},
    appendChild() {},
    querySelector() { return fakeNode() },
    querySelectorAll() { return [] },
    closest() { return null },
    focus() {},
    select() {},
    setSelectionRange() {},
    scrollIntoView() {},
    showModal() {},
    close() {}
  }
}

function fakeDocument() {
  const nodes = new Map()
  return {
    nodes,
    addEventListener() {},
    querySelector(selectorText) {
      if (!nodes.has(selectorText)) nodes.set(selectorText, fakeNode())
      return nodes.get(selectorText)
    },
    querySelectorAll() { return [] },
    createElement() { return fakeNode() }
  }
}

function fakeStorage() {
  const values = new Map()
  return {
    getItem(key) { return values.get(key) ?? null },
    setItem(key, value) { values.set(key, String(value)) },
    removeItem(key) { values.delete(key) }
  }
}

function fixtureFetch(listing, clubs, requests) {
  return async (path, options = {}) => {
    const url = String(path)
    const campaign = options.headers?.['X-Campaign']
    requests.push({path: url, campaign})
    if (url === '/api/campaigns') return Response.json(listing)
    if (url === '/api/club') {
      const club = clubs.find(entry => entry.id === Number(campaign))
      return club
        ? Response.json(club)
        : Response.json({error: 'Club unavailable'}, {status: 403})
    }
    throw new Error('Unexpected fixture request: ' + url)
  }
}

async function runApp({listing, clubs = [], href = 'https://example.org/', today}) {
  const document = fakeDocument()
  const requests = []
  const context = {
    document,
    localStorage: fakeStorage(),
    location: {href},
    URL,
    Response,
    fetch: fixtureFetch(listing, clubs, requests),
    Date: fixedDate(today),
    console,
    setTimeout,
    clearTimeout
  }
  runInNewContext([
    dataSource,
    appSource,
    `
      globalThis.__probe = {
        async run() {
          key = 'A'
          await enter()
          show()
          return {campaignId, w, club, listing}
        }
      }
    `
  ].join('\n'), context, {filename: 'public/app.mjs'})
  try {
    const value = await context.__probe.run()
    return {
      ok: true,
      campaignId: value.campaignId ?? null,
      week: value.w ?? null,
      clubId: value.club?.id ?? null,
      mainText: document.nodes.get('main')?.textContent ?? '',
      mainHtml: document.nodes.get('main')?.innerHTML ?? '',
      clubsHtml: document.nodes.get('#clubs')?.innerHTML ?? '',
      requests
    }
  } catch (error) {
    return {ok: false, error, campaignId: null, week: null, clubId: null, requests}
  }
}

async function runPrototype({listing, clubs = [], href = 'https://example.org/', today}) {
  const document = fakeDocument()
  const requests = []
  const context = {
    document,
    localStorage: fakeStorage(),
    location: {href},
    arrangeScene,
    history: {replaceState() {}},
    URL,
    Response,
    Blob,
    fetch: fixtureFetch(listing, clubs, requests),
    Date: fixedDate(today),
    console,
    setTimeout,
    clearTimeout,
    window: {requestAnimationFrame() { return 0 }},
    navigator: {},
    HTMLElement: class {}
  }
  runInNewContext([
    dataSource,
    prototypeSource,
    `
      globalThis.__probe = {
        async adopt(target) {
          state.key = 'A'
          try {
            await adoptSession(target, 'A')
            return {
              ok: true,
              campaignId: state.campaignId,
              week: state.week ?? null,
              clubId: state.club?.id ?? null
            }
          } catch (error) {
            return {
              ok: false,
              code: error.code ?? '',
              message: error.message,
              campaignId: state.campaignId ?? null,
              week: state.week ?? null,
              clubId: state.club?.id ?? null
            }
          }
        }
      }
    `
  ].join('\n'), context, {filename: 'public/prototype.mjs'})
  return {...await context.__probe.adopt(listing), requests}
}

function campaign(id, start, weeks = 4) {
  return {id, name: 'Club ' + id, start, weeks}
}

function clubFixture(overrides = {}) {
  const weeks = overrides.weeks ?? 8
  const visibleWeeks = Object.hasOwn(overrides, 'visibleWeeks')
    ? overrides.visibleWeeks
    : Array.from({length: weeks}, (_, index) => index + 1)
  return {
    version: 2,
    id: 1,
    name: 'Fictional Club',
    start: '2027-01-04',
    weeks,
    visibleWeeks,
    editableWeeks: Array.isArray(visibleWeeks) ? visibleWeeks : [],
    participants: {},
    assignments: [],
    themes: [],
    covers: [],
    members: ['Owner', 'Listener'],
    me: 0,
    picks: [],
    reviews: [],
    membership: [],
    ...overrides
  }
}

function clubFor(campaignEntry) {
  return clubFixture({
    id: campaignEntry.id,
    name: campaignEntry.name,
    start: campaignEntry.start,
    weeks: campaignEntry.weeks,
    visibleWeeks: Array.from({length: campaignEntry.weeks}, (_, index) => index + 1)
  })
}

test('VIS-13 club phase boundaries and requested or fallback choices match in both callers', async () => {
  const upcoming = campaign(3, '2027-03-01')
  const active = campaign(2, '2027-01-04')
  const past = campaign(1, '2026-06-01')
  const listing = {campaigns: [upcoming, active, past]}
  const clubs = listing.campaigns.map(clubFor)

  async function expectChoice({today, href = 'https://example.org/', expected}) {
    const app = await runApp({listing, clubs, href, today})
    assert.equal(app.ok, true, app.error?.stack)
    assert.equal(app.campaignId, expected)
    assert.equal(app.clubId, expected)
    assert.equal(app.requests.at(-1).campaign, String(expected))

    const bar = await runPrototype({listing, clubs, href, today})
    assert.equal(bar.ok, true, bar.message)
    assert.equal(bar.campaignId, expected)
    assert.equal(bar.clubId, expected)
    assert.equal(bar.requests.at(-1).campaign, String(expected))
    return app
  }

  const start = await expectChoice({today: '2027-01-04', expected: 2})
  assert.match(start.clubsHtml, /Club 3 · Upcoming/)
  assert.match(start.clubsHtml, /Club 2 · Active/)
  assert.match(start.clubsHtml, /Club 1 · Past/)
  await expectChoice({today: '2027-01-03', expected: 3})
  await expectChoice({today: '2027-01-31', expected: 2})
  await expectChoice({today: '2027-02-01', expected: 3})

  await expectChoice({today: '2027-01-11', href: 'https://example.org/?club=1', expected: 1})
  await expectChoice({today: '2027-01-11', href: 'https://example.org/?club=3', expected: 3})
  await expectChoice({today: '2027-01-11', href: 'https://example.org/?club=2', expected: 2})
  await expectChoice({today: '2027-01-11', href: 'https://example.org/?club=999', expected: 2})
  await expectChoice({today: '2027-01-11', href: 'https://example.org/', expected: 2})

  const noActive = {campaigns: [past, upcoming]}
  const noActiveClubs = noActive.campaigns.map(clubFor)
  for (const href of ['https://example.org/', 'https://example.org/?club=999']) {
    const app = await runApp({listing: noActive, clubs: noActiveClubs, href, today: '2027-01-11'})
    const bar = await runPrototype({listing: noActive, clubs: noActiveClubs, href, today: '2027-01-11'})
    assert.equal(app.ok, true)
    assert.equal(app.campaignId, 1)
    assert.equal(app.clubId, 1)
    assert.equal(bar.ok, true)
    assert.equal(bar.campaignId, 1)
    assert.equal(bar.clubId, 1)
  }

  const empty = {campaigns: []}
  const emptyApp = await runApp({listing: empty, today: '2027-01-11'})
  assert.equal(emptyApp.ok, true)
  assert.equal(emptyApp.campaignId, null)
  assert.equal(emptyApp.clubId, null)
  assert.match(emptyApp.mainText, /Your key is ready/)
  assert.equal(emptyApp.requests.length, 1)

  const emptyBar = await runPrototype({listing: empty, today: '2027-01-11'})
  assert.equal(emptyBar.ok, false)
  assert.equal(emptyBar.code, 'empty')
  assert.match(emptyBar.message, /isn’t on a club list yet/)
  assert.equal(emptyBar.campaignId, null)
  assert.equal(emptyBar.clubId, null)
  assert.equal(emptyBar.requests.length, 0)
})

test('VIS-13 visible-week selection matches across boundaries and gaps in both callers', async () => {
  const room = campaign(2, '2027-01-04', 8)
  const listing = {campaigns: [room]}
  const gapped = clubFixture({id: 2, weeks: 8, visibleWeeks: [2, 4, 7]})

  for (const [today, expected] of [
    ['2026-12-28', 2],
    ['2027-01-04', 2],
    ['2027-01-11', 2],
    ['2027-01-18', 2],
    ['2027-01-25', 4],
    ['2027-02-08', 4],
    ['2027-02-15', 7],
    ['2027-02-22', 7],
    ['2027-03-01', 7]
  ]) {
    const app = await runApp({listing, clubs: [gapped], today})
    assert.equal(app.ok, true, app.error?.stack)
    assert.equal(app.week, expected, 'app week on ' + today)
    assert.match(app.mainHtml, new RegExp('Week 0' + expected))

    const bar = await runPrototype({listing, clubs: [gapped], today})
    assert.equal(bar.ok, true, bar.message)
    assert.equal(bar.week, expected, 'bar week on ' + today)
  }

  const fullSchedule = clubFixture({id: 2, weeks: 8, visibleWeeks: undefined})
  const app = await runApp({listing, clubs: [fullSchedule], today: '2027-01-18'})
  const bar = await runPrototype({listing, clubs: [fullSchedule], today: '2027-01-18'})
  assert.equal(app.week, 3)
  assert.equal(bar.week, 3)
})

test('VIS-13 zero visible weeks never fall back to a hidden week in either caller', async () => {
  const room = campaign(2, '2027-01-04', 8)
  const listing = {campaigns: [room]}
  const hidden = clubFixture({id: 2, weeks: 8, visibleWeeks: []})

  const app = await runApp({listing, clubs: [hidden], today: '2027-01-18'})
  assert.equal(app.ok, true, app.error?.stack)
  assert.equal(app.campaignId, 2)
  assert.equal(app.clubId, 2)
  assert.equal(app.week, null)
  assert.match(app.mainText, /No weeks in this club are visible to your key yet\./)
  assert.doesNotMatch(app.mainHtml + app.mainText, /\bWeek 0?1\b/)

  const bar = await runPrototype({listing, clubs: [hidden], today: '2027-01-18'})
  assert.equal(bar.ok, false)
  assert.equal(bar.code, 'empty')
  assert.match(bar.message, /no weeks visible to this key/i)
  assert.equal(bar.campaignId, null)
  assert.equal(bar.clubId, null)
  assert.equal(bar.week, null)
})

test('VIS-13 shared helpers implement the common phase, requested-club and week decisions', () => {
  const upcoming = campaign(3, '2027-03-01')
  const active = campaign(2, '2027-01-04')
  const past = campaign(1, '2026-06-01')

  assert.equal(data.clubPhase(active, '2027-01-03'), 'Upcoming')
  assert.equal(data.clubPhase(active, '2027-01-04'), 'Active')
  assert.equal(data.clubPhase(active, '2027-01-31'), 'Active')
  assert.equal(data.clubPhase(active, '2027-02-01'), 'Past')
  assert.equal(data.clubPhase(past, '2027-01-11'), 'Past')
  assert.equal(data.clubPhase(upcoming, '2027-01-11'), 'Upcoming')

  assert.equal(data.requestedClubId('https://example.org/?club=3'), 3)
  assert.equal(data.requestedClubId('https://example.org/'), 0)
  assert.ok(Number.isNaN(data.requestedClubId('https://example.org/?club=third')))

  assert.equal(data.chooseClub([upcoming, active, past], 1, '2027-01-11'), past)
  assert.equal(data.chooseClub([upcoming, active, past], 3, '2027-01-11'), upcoming)
  assert.equal(data.chooseClub([upcoming, active, past], 999, '2027-01-11'), active)
  assert.equal(data.chooseClub([past, upcoming], 999, '2027-01-11'), past)
  assert.equal(data.chooseClub(undefined, 1, '2027-01-11'), null)
  assert.equal(data.chooseClub([], 1, '2027-01-11'), null)

  const gapped = clubFixture({weeks: 8, visibleWeeks: [2, 4, 7]})
  assert.equal(data.visibleWeek(gapped, 0), 2)
  assert.equal(data.visibleWeek(gapped, 1), 2)
  assert.equal(data.visibleWeek(gapped, 3), 2)
  assert.equal(data.visibleWeek(gapped, 6), 4)
  assert.equal(data.visibleWeek(gapped, 8), 7)
  assert.equal(data.visibleWeek(gapped, 99), 7)
  assert.equal(data.visibleWeek(clubFixture({weeks: 8, visibleWeeks: []}), 3), null)
  assert.equal(data.visibleWeek(clubFixture({weeks: 8, visibleWeeks: undefined}), 3), 3)
})

test('VIS-13 Preview.html runs offline without credentials or network dependencies', async () => {
  assert.equal(html.includes('src="/'), false)
  assert.equal(html.includes('href="/'), false)
  assert.equal(html.includes('src="http'), false)
  assert.equal(html.includes('href="http'), false)
  assert.equal(html.includes('type="module"'), false)
  assert.equal(html.includes('localStorage'), false)
  assert.equal(html.includes('Bearer '), false)
  assert.match(html, /Fictional demo · Reload to reset/)

  const source = html.split('<script>')[1].split('</script>')[0]
  assert.doesNotMatch(source, /^\s*(?:import|export)\s/m)
  assert.match(source, /const current=\(\)=>2/)

  const nodes = {}
  const querySelector = selectorText => nodes[selectorText] ??= {
    value: '',
    children: [],
    replaceChildren() {},
    append() {}
  }
  const document = {
    querySelector,
    querySelectorAll: () => [],
    createElement: () => ({})
  }
  let networkCalls = 0
  const home = runInNewContext(source + '\n;globalThis.__home=main.innerHTML', {
    document,
    fetch: async url => {
      networkCalls++
      throw new Error('Preview attempted network access: ' + url)
    }
  })
  assert.equal(networkCalls, 0)
  for (const text of ['Blue Hour', 'After dark', 'High Country']) assert.ok(home.includes(text))
})
