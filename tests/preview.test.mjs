import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import '../preview.mjs'
test('HOME-01 EXP-02',async()=>{
 const nodes={},querySelector=s=>nodes[s]??={value:'',children:[],replaceChildren(){},append(){}}
 const document={querySelector,querySelectorAll:()=>[],createElement:()=>({})}
 class FileReader{async readAsDataURL(b){this.result='data:image/jpeg;base64,'+Buffer.from(await b.arrayBuffer()).toString('base64');this.onload()}}
 const source=readFileSync('Preview.html','utf8').split('<script>')[1].split('</script>')[0]
 const result=await runInNewContext(source+`
 ;(async()=>{
 const home=main.innerHTML
 let output
 download=(ext,data)=>{output=JSON.parse(data)}
 archive()
 await $('#json').onclick()
 return {home,output}
 })()`,{document,fetch,FileReader})
 for(const s of ['Blue Hour','After dark','High Country'])assert.ok(result.home.includes(s))
 assert.equal(result.output.schedule.length,52)
 assert.deepEqual(Buffer.from(result.output.artwork[2].split(',')[1],'base64'),readFileSync('docs/art/blue.jpg'))
})
