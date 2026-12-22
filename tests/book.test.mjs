import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {renderSpreadHtml} from '../book.mjs'
import {launchChrome, skipWithoutChrome} from './browser.mjs'
import {sampleExport} from './book-fixture.mjs'

function fixtureDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'album-book-'))
  t.after(() => rmSync(dir, {recursive:true, force:true, maxRetries:3, retryDelay:100}))
  return dir
}

test('BOOK-01 validates exports, selects a week and renders editorial spread HTML', () => {
  const html = renderSpreadHtml(sampleExport(), 2)
  assert.match(html, /^<!doctype html>/i)
  assert.match(html, /@page\s*\{[^}]*size:\s*297mm\s+210mm/i)
  assert.match(html, /print-color-adjust:\s*exact/i)
  assert.match(html, /WEEK\s+02/i)
  assert.match(html, /January 11, 2027/i)
  assert.match(html, /Blue Hour/)
  assert.match(html, /The Kiso Trio/)
  assert.match(html, /Maya Chen/)
  assert.match(html, /After dark/)
  assert.match(html, /A record for the blue hour/)
  assert.match(html, /Alex Rowan/)
  assert.match(html, /Theo Brooks/)
  assert.match(html, /Harbour Light/)
  assert.match(html, /After the Rain/)
  assert.match(html, /data:image\/jpeg;base64,/)
  assert.equal((html.match(/class="reaction"/g) || []).length, 3)
})

test('BOOK-01 handles missing artwork, long reactions and special characters without breaking the spread', {skip:skipWithoutChrome}, async t => {
  const dir = fixtureDir(t)
  const longWord = 'ReflectionWithoutBreaksThatNeedsToWrapInsideTheReactionColumn'.repeat(2)
  const snapshot = sampleExport()
  snapshot.members = ['Søren & The “Night” Orchestra', 'Maya <Chen>', 'Théo 東京']
  snapshot.picks[1] = {
    ...snapshot.picks[1],
    title: 'L’été & <Blue> — 夜のアルバム',
    artist: 'Søren & The “Night” Orchestra',
    note: 'Commas, quotes & <b>literal</b> marks.\nA second line that should stay in the note.'
  }
  snapshot.reviews = snapshot.reviews.map((review, index) => ({
    ...review,
    reaction: (index === 0 ? longWord+' ' : '')+'Listening <script>alert("not code")</script> & feeling “everything” at once. '+('A long, considered reaction sentence that should fit comfortably when the typography adapts. '.repeat(index === 1 ? 5 : 2)).trim(),
    track: index === 1 ? '' : 'Café / 夜'
  }))
  snapshot.themes = [{month: '2027-01', theme: 'After dark & <after hours>'}]
  snapshot.artwork = {}

  const html = renderSpreadHtml(snapshot, 2)
  assert.doesNotMatch(html, /<script>alert\("not code"\)<\/script>/)
  assert.doesNotMatch(html, /<b>literal<\/b>/)
  assert.match(html, /&lt;script&gt;alert\(&quot;not code&quot;\)&lt;\/script&gt;/)
  assert.match(html, /&lt;b&gt;literal&lt;\/b&gt;/)
  assert.match(html, /Søren &amp; The “Night” Orchestra/)
  assert.match(html, /夜のアルバム/)
  assert.match(html, /class="[^"]*artwork-fallback/)
  assert.doesNotMatch(html, /<img\b/)
  assert.doesNotMatch(html, /<img[^>]+src="(?!data:image\/)/i)
  const unsafeArtwork = renderSpreadHtml({...sampleExport(), artwork: {2: 'javascript:alert(1)'}}, 2)
  assert.doesNotMatch(unsafeArtwork, /javascript:alert/)
  assert.match(unsafeArtwork, /class="[^"]*artwork-fallback/)

  const htmlPath = join(dir, 'long-special.html')
  writeFileSync(htmlPath, html)
  const browser = await launchChrome()
  t.after(() => browser.close())
  await browser.send('Page.enable')
  await browser.send('Emulation.setDeviceMetricsOverride', {width:1123, height:794, deviceScaleFactor:1, mobile:false})
  await browser.send('Page.navigate', {url:pathToFileURL(htmlPath).href})
  await browser.waitFor('window.__bookReady === true', 'spread layout')
  const result = await browser.evaluate(`(()=>{
    const sheet = document.querySelector('.sheet')
    const bounds = sheet.getBoundingClientRect()
    const clipped = [...sheet.querySelectorAll('h1,h2,h3,p,strong,small,[data-reaction-text],[data-track]')]
      .filter(element => element.textContent.trim())
      .filter(element => {
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        return rect.left < bounds.left - 1 || rect.right > bounds.right + 1
          || rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1
          || element.scrollWidth > element.clientWidth + 1
          || (style.overflow === 'hidden' && element.scrollHeight > element.clientHeight + 1)
      })
      .map(element => element.tagName + '.' + element.className)
    const editorial = document.querySelector('.editorial')
    return {
      pageWidth: Math.round(bounds.width),
      pageHeight: Math.round(bounds.height),
      reactions: document.querySelectorAll('.reaction').length,
      editorialOverflow: editorial.scrollHeight - editorial.clientHeight,
      sheetOverflow: sheet.scrollHeight - sheet.clientHeight,
      clipped
    }
  })()`)
  assert.ok(result.pageWidth >= 1122 && result.pageWidth <= 1124, JSON.stringify(result))
  assert.ok(result.pageHeight >= 793 && result.pageHeight <= 795, JSON.stringify(result))
  assert.equal(result.reactions, 3)
  assert.ok(result.editorialOverflow <= 1, JSON.stringify(result))
  assert.ok(result.sheetOverflow <= 1, JSON.stringify(result))
  assert.deepEqual(result.clipped, [], JSON.stringify(result))
})

test('BOOK-01 generates a print-ready PDF from the command line and rejects invalid input', {skip:skipWithoutChrome}, t => {
  const dir = fixtureDir(t)
  const input = join(dir, 'week-02-export.json')
  const output = join(dir, 'week-02-spread.pdf')
  writeFileSync(input, JSON.stringify(sampleExport()))
  const run = execFileSync(process.execPath, ['book.mjs', input, '2', output], {encoding:'utf8'})
  assert.match(run, /week 02/i)
  assert.match(run, /week-02-spread\.pdf/)
  assert.equal(existsSync(output), true)
  const pdf = readFileSync(output)
  assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-')
  assert.match(pdf.subarray(-2048).toString('latin1'), /%%EOF/)
  assert.ok(pdf.length > 100000, 'PDF should include the embedded artwork and fonts')

  const info = spawnSync('pdfinfo', [output], {encoding:'utf8'})
  if (!info.error) {
    assert.match(info.stdout, /^Pages:\s+1$/m)
    assert.match(info.stdout, /^Page size:\s+841\.\d+ x 59[45]\.\d+ pts \(A4\)$/m)
  }

  const bad = (args, message) => {
    const result = spawnSync(process.execPath, ['book.mjs', ...args], {encoding:'utf8'})
    assert.notEqual(result.status, 0, message)
    assert.match(result.stderr + result.stdout, message)
  }
  bad([join(dir, 'missing.json'), '2', join(dir, 'missing.pdf')], /Could not read export file/)
  const invalidJson = join(dir, 'invalid.json')
  writeFileSync(invalidJson, '{not json')
  bad([invalidJson, '2', join(dir, 'invalid.pdf')], /Invalid export JSON/)
  const wrongVersion = join(dir, 'v1.json')
  writeFileSync(wrongVersion, JSON.stringify({...sampleExport(), version:1}))
  bad([wrongVersion, '2', join(dir, 'v1.pdf')], /Expected export version 2/)
  bad([input, 'two', join(dir, 'two.pdf')], /Week must be an integer/)
  bad([input, '0', join(dir, 'zero.pdf')], /Week must be between 1 and 52/)
  bad([input, '53', join(dir, 'fifty-three.pdf')], /Week must be between 1 and 52/)
  bad([input, '12', join(dir, 'empty.pdf')], /Week 12 has no pick/)
  bad([input, '2', input], /Output must not overwrite the export/)
})
