import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {demoServer} from '../iphone.mjs'

test('IOS-01 Home Screen launches the fictional sleeve with the club icon',async t=>{
 const server=demoServer().listen(0,'127.0.0.1')
 t.after(()=>server.close())
 await once(server,'listening')
 const get=path=>fetch('http://127.0.0.1:'+server.address().port+path)
 const html=await (await get('/')).text()
 const link=rel=>html.match(new RegExp('rel="'+rel+'" href="([^"]+)"'))[1]
 const response=await get(link('manifest'))
 assert.match(response.headers.get('content-type'),/application\/manifest\+json/)
 const manifest=await response.json()
 assert.equal(manifest.display,'standalone')
 assert.equal(manifest.start_url,'/')
 assert.equal(await (await get(manifest.start_url)).text(),html)
 assert.match(html,/Blue Hour/)
 assert.doesNotMatch(html,/\/api\/|localStorage/)
 for(const [path,size] of [[link('apple-touch-icon'),180],[manifest.icons[0].src,512]]){
  const icon=await get(path)
  assert.equal(icon.headers.get('content-type'),'image/png')
  const bytes=Buffer.from(await icon.arrayBuffer())
  assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[size,size])
 }
 for(const path of ['/api/club','/demo.sqlite','/README.md','/app.mjs'])
  assert.equal((await get(path)).status,404)
})
