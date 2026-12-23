import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import worker from '../worker.mjs'
import {local} from '../local.mjs'

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'))

test('VIS-18 worker maps root to the Bar and redirects legacy view links', async () => {
  const seen = []
  const env = {
    ...local(':memory:'),
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url)
        seen.push(url.pathname + url.search)
        return new Response('asset:' + url.pathname, { status: 200 })
      }
    }
  }
  const root = await worker.fetch(new Request('https://example.org/'), env)
  assert.equal(root.status, 200)
  assert.equal(await root.text(), 'asset:/prototype.html')
  assert.equal(seen.at(-1), '/prototype.html')

  const legacyBar = await worker.fetch(new Request('https://example.org/prototype.html?club=2'), env)
  assert.equal(legacyBar.status, 302)
  assert.equal(legacyBar.headers.get('Location'), 'https://example.org/?club=2')

  const legacySimple = await worker.fetch(new Request('https://example.org/?view=simple&club=2&week=3'), env)
  assert.equal(legacySimple.status, 302)
  assert.equal(legacySimple.headers.get('Location'), 'https://example.org/simple?club=2&week=3')

  const simple = await worker.fetch(new Request('https://example.org/simple'), env)
  assert.equal(simple.status, 200)
  assert.equal(seen.at(-1), '/index.html')

  const legacySimpleFile = await worker.fetch(new Request('https://example.org/simple.html?club=2'), env)
  assert.equal(legacySimpleFile.status, 302)
  assert.equal(legacySimpleFile.headers.get('Location'), 'https://example.org/simple?club=2')
  assert.deepEqual(config.assets.run_worker_first, ['/api/*', '/', '/prototype.html', '/simple', '/simple.html'])
})
