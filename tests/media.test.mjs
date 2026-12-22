import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {DatabaseSync} from 'node:sqlite'
import {startAlbumClub} from './browser.mjs'
import {addMedia, resolveMedia} from '../media.mjs'
import {restore} from '../restore.mjs'
import * as data from '../public/data.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const source = readFileSync('public/app.mjs', 'utf8').replace(/^import (.*) from .*$/m, 'const $1=data')

async function exportJson(origin, key='A', campaign=1) {
  const nodes = {}
  const node = selector=>nodes[selector]??={value:'', textContent:'', innerHTML:'', children:[], replaceChildren(){}, append(){}, insertAdjacentHTML(){}, addEventListener(){}}
  const document = {querySelector:node, querySelectorAll:()=>[], createElement:()=>node('created')}
  class FileReader {
    async readAsDataURL(blob) {
      this.result = 'data:image/jpeg;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64')
      this.onload()
    }
  }
  const storage = {clubKey:key}
  const fetch = (path, init={})=>globalThis.fetch(new URL(path, origin), init)
  const context = {
    document, localStorage:storage, location:{href:origin+'/?club='+campaign}, fetch, FileReader,
    Response, Request, Blob, URL, Buffer, TextEncoder, setTimeout, crypto, data
  }
  return runInNewContext(source+`
    ;(async()=>{
      let output
      download=(ext,text)=>{output={ext,text}}
      key=${JSON.stringify(key)}
      await enter()
      archive()
      await $('#json').onclick()
      return output
    })()`, context)
}

const api = (origin, path, {key='A', campaign=1, method='GET', body}={})=>fetch(origin+path, {
  method,
  headers:{Authorization:'Bearer '+key, 'X-Campaign':String(campaign), ...(body ? {'Content-Type':'application/json'} : {})},
  body:body ? JSON.stringify(body) : undefined
})

const postPick = (origin, body, campaign=1)=>api(origin, '/api/pick', {method:'POST', body, campaign})

test('MEDIA-01 owner references private photo originals with stable IDs and exports them', async t=>{
  const app = await startAlbumClub()
  t.after(()=>app.close())
  const {origin} = app
  let res = await postPick(origin, {week:1, title:'Blue Hour', artist:'The Dusk Ensemble', link:'', note:'Photo reference test.'})
  assert.equal(res.status, 200)
  res = await api(origin, '/api/media', {key:'B', method:'POST', body:{week:1, caption:'Back cover', credit:'Fictional photographer'}})
  assert.equal(res.status, 403)
  for (const body of [
    {week:1, caption:'', credit:'Fictional photographer'},
    {week:1, caption:'Back cover', credit:''},
    {week:1, caption:'x'.repeat(501), credit:'Fictional photographer'},
    {week:1, caption:'Back cover', credit:'x'.repeat(181)},
    {week:1, caption:'Back cover', credit:'Fictional photographer', id:'not-a-uuid'}
  ]) {
    res = await api(origin, '/api/media', {method:'POST', body})
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80))
  }
  res = await api(origin, '/api/media', {method:'POST', body:{week:2, caption:'No pick yet', credit:'Fictional photographer'}})
  assert.equal(res.status, 409)

  const fixed = '11111111-1111-4111-8111-111111111111'
  res = await api(origin, '/api/media', {method:'POST', body:{id:fixed, week:1, caption:'Back cover', credit:'Fictional photographer'}})
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), {id:fixed, week:1, caption:'Back cover', credit:'Fictional photographer'})
  res = await api(origin, '/api/media', {method:'POST', body:{id:fixed, week:1, caption:'Duplicate', credit:'Fictional photographer'}})
  assert.equal(res.status, 409)
  res = await api(origin, '/api/media', {method:'POST', body:{week:1, caption:'Sleeve gatefold', credit:'Fictional studio'}})
  assert.equal(res.status, 200)
  const generated = await res.json()
  assert.match(generated.id, UUID)
  assert.notEqual(generated.id, fixed)

  const expected = [
    {id:fixed, week:1, caption:'Back cover', credit:'Fictional photographer'},
    {id:generated.id, week:1, caption:'Sleeve gatefold', credit:'Fictional studio'}
  ].sort((a, b)=>a.week-b.week || a.id.localeCompare(b.id))
  const club = await (await api(origin, '/api/club')).json()
  assert.deepEqual(club.media, expected)
  const output = await exportJson(origin, 'A', 1)
  assert.equal(output.ext, 'json')
  const exported = JSON.parse(output.text)
  assert.deepEqual(exported.media, expected)

  res = await api(origin, '/api/campaigns', {method:'POST', body:{name:'Media Second Club', start:'2027-01-04', weeks:4, members:[1]}})
  assert.equal(res.status, 200)
  const second = (await res.json()).id
  assert.equal((await postPick(origin, {week:1, title:'Paper Lanterns', artist:'June Harbour', link:'', note:'Second club.'}, second)).status, 200)
  const secondId = '22222222-2222-4222-8222-222222222222'
  res = await api(origin, '/api/media', {campaign:second, method:'POST', body:{id:secondId, week:1, caption:'Second club photo', credit:'Fictional studio'}})
  assert.equal(res.status, 200)
  const secondExport = JSON.parse((await exportJson(origin, 'A', second)).text)
  assert.deepEqual(secondExport.media, [{id:secondId, week:1, caption:'Second club photo', credit:'Fictional studio'}])
  assert.deepEqual(JSON.parse((await exportJson(origin, 'A', 1)).text).media, expected)

  res = await api(origin, '/api/media/'+fixed, {key:'B', method:'DELETE'})
  assert.equal(res.status, 403)
  res = await api(origin, '/api/media/33333333-3333-4333-8333-333333333333', {method:'DELETE'})
  assert.equal(res.status, 404)
  res = await api(origin, '/api/media/'+fixed, {method:'DELETE'})
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), {removed:true})
  const afterDelete = await (await api(origin, '/api/club')).json()
  assert.deepEqual(afterDelete.media, expected.filter(item=>item.id!==fixed))
  res = await api(origin, '/api/media/'+fixed, {method:'DELETE'})
  assert.equal(res.status, 404)

  const db = new DatabaseSync(':memory:')
  t.after(()=>db.close())
  restore(db, exported)
  assert.deepEqual(db.prepare('SELECT id,week,caption,credit FROM media WHERE campaign=1 ORDER BY id').all().map(row=>({...row})), expected)
  const legacyDb = new DatabaseSync(':memory:')
  t.after(()=>legacyDb.close())
  const {media, ...withoutMedia} = exported
  restore(legacyDb, withoutMedia)
  assert.deepEqual(legacyDb.prepare('SELECT * FROM media').all(), [])
})

test('MEDIA-01 exported media references resolve a test photo from the private folder', async t=>{
  const app = await startAlbumClub()
  t.after(()=>app.close())
  const {origin} = app
  assert.equal((await postPick(origin, {week:1, title:'Blue Hour', artist:'The Dusk Ensemble', link:'', note:'Photo resolve test.'})).status, 200)
  const tmp = mkdtempSync(join(tmpdir(), 'album-media-'))
  t.after(()=>rmSync(tmp, {recursive:true, force:true, maxRetries:3, retryDelay:100}))
  const privateDir = join(tmp, 'private')
  const photo = readFileSync('docs/art/blue.jpg')
  const sourcePath = join(tmp, 'source-photo.jpg')
  writeFileSync(sourcePath, photo)
  const added = await addMedia({
    origin, key:'A', campaign:1, week:1, caption:'Listening notes', credit:'Fictional photographer',
    photo:sourcePath, privateDir
  })
  assert.match(added.id, UUID)
  assert.equal(basename(added.path), added.id+'.jpg')
  assert.ok(readFileSync(added.path).equals(photo))

  const output = await exportJson(origin, 'A', 1)
  const exported = JSON.parse(output.text)
  assert.deepEqual(exported.media, [{id:added.id, week:1, caption:'Listening notes', credit:'Fictional photographer'}])
  const resolved = resolveMedia(output.text, privateDir)
  assert.equal(resolved.length, 1)
  assert.equal(resolved[0].id, added.id)
  assert.equal(resolved[0].week, 1)
  assert.equal(resolved[0].caption, 'Listening notes')
  assert.equal(resolved[0].credit, 'Fictional photographer')
  assert.equal(basename(resolved[0].path), added.id+'.jpg')
  assert.ok(resolved[0].buffer.equals(photo))

  const exportPath = join(tmp, 'export.json')
  writeFileSync(exportPath, output.text)
  const cli = execFileSync(process.execPath, ['media.mjs', 'resolve', exportPath, privateDir], {encoding:'utf8'})
  assert.match(cli, new RegExp(added.id))
  assert.match(cli, /week 1/)

  assert.throws(()=>resolveMedia({media:[{id:'44444444-4444-4444-8444-444444444444', week:1, caption:'x', credit:'y'}]}, privateDir), /Missing private original/)
  assert.throws(()=>resolveMedia({media:[{id:'../escape', week:1, caption:'x', credit:'y'}]}, privateDir), /Invalid media ID/)
  assert.throws(()=>resolveMedia({media:[exported.media[0], exported.media[0]]}, privateDir), /Duplicate media ID/)
  writeFileSync(join(privateDir, added.id+'.png'), photo)
  assert.throws(()=>resolveMedia(exported, privateDir), /Ambiguous private originals/)
  rmSync(join(privateDir, added.id+'.png'))

  const badDir = join(tmp, 'private-bad')
  await assert.rejects(()=>addMedia({
    origin, key:'WRONG', campaign:1, week:1, caption:'x', credit:'y', photo:sourcePath, privateDir:badDir
  }), /Could not register media/)
  assert.deepEqual(existsSync(badDir) ? readdirSync(badDir) : [], [])
})
