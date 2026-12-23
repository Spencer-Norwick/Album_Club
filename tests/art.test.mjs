import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {deflateSync} from 'node:zlib'
import {launchChrome, skipWithoutChrome, startAlbumClub} from './browser.mjs'

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let i=0; i<8; i++) crc = (crc>>>1) ^ ((crc&1) ? 0xedb88320 : 0)
  }
  return (crc^0xffffffff)>>>0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const name = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])))
  return Buffer.concat([length, name, data, crc])
}

function png(width, height, colorAt) {
  const raw = Buffer.alloc((width*3+1)*height)
  let offset = 0
  for (let y=0; y<height; y++) {
    raw[offset++] = 0
    for (let x=0; x<width; x++) {
      const [r, g, b] = colorAt(x, y)
      raw[offset++] = r
      raw[offset++] = g
      raw[offset++] = b
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

test('ART-02 portrait and landscape artwork uploads auto-fit at phone width',
  {skip:skipWithoutChrome}, async t=>{
  const app = await startAlbumClub()
  let browser
  t.after(async ()=>{
    await browser?.close()
    await app.close()
  })
  const {call, origin, setCampaign} = app
  const today = new Date()
  const mondayOffset = (today.getUTCDay()+6)%7
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()-mondayOffset-7)).toISOString().slice(0,10)
  const week = 2
  const campaign = await call('A', 'campaigns', {name:'Artwork Fitting Club', start, weeks:8, members:[1,2]})
  setCampaign(campaign.id)
  await call('A', 'pick', {
    week, title:'Blue Hour', artist:'The Dusk Ensemble',
    link:'https://example.org/current', note:'Portrait and landscape artwork upload check.'
  })
  const dir = mkdtempSync(join(tmpdir(), 'album-art-'))
  t.after(()=>rmSync(dir, {recursive:true, force:true, maxRetries:3, retryDelay:100}))
  const portraitPath = join(dir, 'portrait.png')
  const landscapePath = join(dir, 'landscape.png')
  writeFileSync(portraitPath, png(600, 1200, (x, y)=>y<300 ? [210,40,40] : y<900 ? [30,170,60] : [40,60,200]))
  writeFileSync(landscapePath, png(1200, 600, (x, y)=>x<300 ? [210,40,40] : x<900 ? [20,160,170] : [40,60,200]))
  const screenshots = process.env.ART_SCREENSHOT_DIR
  if (screenshots) mkdirSync(screenshots, {recursive:true})

  browser = await launchChrome()
  const {send, evaluate, waitFor, resize} = browser
  await send('Page.enable')
  await send('DOM.enable')
  await send('Emulation.setTimezoneOverride', {timezoneId:'UTC'})
  await resize(375, 812, 1)
  await send('Page.addScriptToEvaluateOnNewDocument', {source:"localStorage.setItem('clubKey','A')"})
  await send('Page.navigate', {url:origin+'/simple?club='+campaign.id})
  await waitFor("document.querySelector('.sleeve h2')?.textContent==='Blue Hour' && Boolean(document.querySelector('#pick'))", 'home pick')

  const coverInfo = ()=>evaluate(`(async()=>{
    const res = await fetch('/api/cover/${week}', {headers:{Authorization:'Bearer A', 'X-Campaign':'${campaign.id}'}})
    const blob = await res.blob()
    const img = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 6
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, 6, 6)
    const at = (x, y)=>[...ctx.getImageData(x, y, 1, 1).data].slice(0, 3)
    const dom = document.querySelector('.sleeve img[data-week="${week}"]')
    const sleeve = document.querySelector('.sleeve')
    const r = dom?.getBoundingClientRect(), s = sleeve.getBoundingClientRect()
    return {
      status:res.status, type:blob.type, size:blob.size, width:img.width, height:img.height,
      samples:[at(1,1), at(4,1), at(1,4), at(4,4), at(3,3)],
      alt:dom?.alt, natural:[dom?.naturalWidth, dom?.naturalHeight],
      square:r ? Math.abs(r.width-r.height)<0.6 : false,
      inside:r ? r.left>=s.left-0.5 && r.right<=s.right+0.5 && r.top>=s.top-0.5 && r.bottom<=s.bottom+0.5 : false,
      clientWidth:document.documentElement.clientWidth, scrollWidth:document.documentElement.scrollWidth
    }
  })()`)
  const closeTo = (rgb, target, tolerance=45)=>rgb.every((value, index)=>Math.abs(value-target[index])<=tolerance)
  const upload = async (file, expected, name)=>{
    await evaluate("document.querySelector('#pick').click()")
    await waitFor("Boolean(document.querySelector('dialog[open] input[name=art]'))", 'art file input')
    const input = await send('Runtime.evaluate', {expression:"document.querySelector('dialog input[name=art]')"})
    assert.ok(input.result.objectId, 'file input object is available')
    await send('DOM.setFileInputFiles', {files:[file], objectId:input.result.objectId})
    await evaluate("document.querySelector('dialog form').requestSubmit()")
    await waitFor("!document.querySelector('dialog').open", 'dialog close')
    await waitFor(`(()=>{
      const img = document.querySelector('.sleeve img[data-week="${week}"]')
      return img?.alt==='Album cover' && img.complete && img.naturalWidth===800
    })()`, 'cover applied for '+name)
    await new Promise(resolve=>setTimeout(resolve, 100))
    const info = await coverInfo()
    assert.equal(info.status, 200, name+' cover responds')
    assert.equal(info.type, 'image/jpeg', name+' stored as JPEG')
    assert.ok(info.size<=409600, name+' stored under 400 KiB')
    assert.deepEqual([info.width, info.height], [800, 800], name+' stored at 800px square')
    for (const sample of info.samples) assert.ok(closeTo(sample, expected), name+' centre-cropped pixel '+sample)
    assert.equal(info.alt, 'Album cover', name+' displayed cover label')
    assert.deepEqual(info.natural, [800, 800], name+' displayed image loaded at 800px square')
    assert.ok(info.square, name+' displayed cover is square')
    assert.ok(info.inside, name+' displayed cover stays inside the sleeve')
    assert.equal(info.scrollWidth, info.clientWidth, name+' no horizontal overflow at phone width')
    if (screenshots) {
      const shot = await send('Page.captureScreenshot', {format:'png', captureBeyondViewport:true})
      writeFileSync(join(screenshots, name+'.png'), Buffer.from(shot.data, 'base64'))
    }
  }
  await upload(portraitPath, [30,170,60], 'art-02-portrait')
  await upload(landscapePath, [20,160,170], 'art-02-landscape')
})
