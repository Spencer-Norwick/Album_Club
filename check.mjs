import {assess} from './tools/evidence.mjs'
import {checkOutput,serialize} from './tools/map.mjs'

const {items,errors}=await assess()
for(const {id,priority,component,status,shall,verification} of items){
  const fields=[id,priority,status,component,shall,verification]
  if(process.argv.slice(2).every(q=>fields.includes(q)))console.log(...fields)
}
if(errors.length){
  console.error(errors.join('\n'))
  process.exitCode=1
}
checkOutput('docs/requirements.csv',serialize(items))
