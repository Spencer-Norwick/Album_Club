import assert from 'node:assert/strict'

// New Wrangler fields require review even when they appear only in previews.
function fields(object,path,...allowed){
  assert(object && typeof object==='object' && !Array.isArray(object),`OPS-01 invalid ${path}`)
  for(const key of Object.keys(object)){
    assert(allowed.includes(key),`OPS-01 review unapproved field in ${path}: ${key}`)
  }
}

function database(list,name){
  assert(Array.isArray(list) && list.length===1,`OPS-01 expected one D1 database for ${name}`)
  const [db]=list
  fields(db,name,'binding','database_name','database_id')
  assert(db.binding==='DB' && db.database_name===name,`OPS-01 expected DB bound to ${name}`)
  assert(typeof db.database_id==='string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(db.database_id),
    `OPS-01 invalid database ID for ${name}`)
  return db.database_id.toLowerCase()
}

export function checkHosting(config){
  fields(config,'worker','name','main','compatibility_date','assets','d1_databases','previews','env')
  fields(config.assets,'assets','directory','binding','run_worker_first')
  assert(config.assets.directory==='./public' && config.assets.binding==='ASSETS','OPS-01 expected public assets')
  fields(config.previews,'previews','d1_databases')
  fields(config.env,'env','production')
  fields(config.env.production,'production','name','d1_databases')
  const dev=database(config.d1_databases,'album-club-dev')
  assert(database(config.previews.d1_databases,'album-club-dev')===dev,'OPS-01 previews must use staging')
  assert(database(config.env.production.d1_databases,'album-club-prod')!==dev,'OPS-01 production must be isolated')
}
