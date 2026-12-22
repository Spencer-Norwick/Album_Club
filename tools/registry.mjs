import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync, statSync} from 'node:fs'
import {isAbsolute, join} from 'node:path'
import {capabilities} from './map.mjs'

export const registryPath = 'docs/requirements.json'
export const components = ['calendar','api','export','ui','hosting','backup','identity','admin','archive','reminder','publishing','workflow']
export const priorities = ['must','should','could']
export const scopes = ['approved','idea','deferred']
export const methods = ['automated','manual','both']
export const statuses = ['open','review','tested']
const generatedOutputs = ['docs/requirements.csv','docs/progress.md']
const itemKeys = ['id','title','requirement','verification','capability','component','priority','release','scope','order',
  'dependencies','decisions','paths','implementation','inputs','criteria','criterionChanges','legacy']
const criterionKeys = ['key','method','expect','tests','procedure']
const testKeys = ['file','name']
const requiredItemKeys = itemKeys.filter(key=>key!=='criterionChanges'&&key!=='legacy')

function onlyKeys(object, allowed, label) {
  assert(object && typeof object==='object' && !Array.isArray(object), label+' must be an object')
  for (const key of Object.keys(object)) assert.ok(allowed.includes(key), 'Unknown field '+label+'.'+key)
}

function safePath(value, {root, label, checkExists=true}) {
  assert.equal(typeof value, 'string', label+' must be a path string')
  assert.ok(value.length>0, label+' must not be empty')
  assert.ok(!isAbsolute(value) && !value.split(/[\\/]/).includes('..'), label+' must stay inside the repository: '+value)
  if (!checkExists) return value
  let stat
  try {
    stat = statSync(join(root, value))
  } catch {
    assert.fail('Missing file for '+label+': '+value)
  }
  assert.ok(stat.isFile(), 'Not a file for '+label+': '+value)
  return value
}

function stringList(value, label) {
  assert.ok(Array.isArray(value), label+' must be an array')
  for (const entry of value) assert.ok(typeof entry==='string' && entry.trim(), label+' entries must be non-empty strings')
  assert.equal(new Set(value).size, value.length, label+' contains duplicates')
  return value
}

function findCycle(items) {
  const byId = new Map(items.map(item=>[item.id, item]))
  const state = new Map()
  const stack = []
  const visit = id => {
    state.set(id, 1)
    stack.push(id)
    for (const dep of byId.get(id).dependencies) {
      if (state.get(dep)===1) {
        const cycle = [...stack.slice(stack.indexOf(dep)), dep]
        assert.fail('Dependency cycle: '+cycle.join(' -> '))
      }
      if (!state.get(dep)) visit(dep)
    }
    stack.pop()
    state.set(id, 2)
  }
  for (const item of items) if (!state.get(item.id)) visit(item.id)
}

export function validateRegistry(registry, {root=process.cwd(), checkPaths=true}={}) {
  onlyKeys(registry, ['version','items'], 'registry')
  assert.equal(registry.version, 1, 'Unsupported registry version')
  assert.ok(Array.isArray(registry.items), 'Registry items must be an array')
  const ids = new Set(), orders = new Set(), criteriaKeys = new Set()
  registry.items.forEach((item, index) => {
    onlyKeys(item, itemKeys, 'item['+index+']')
    for (const key of requiredItemKeys) assert.ok(key in item, 'Missing field '+key+' on item['+index+']')
    assert.match(String(item.id), /^[A-Z]{2,6}-\d{2}$/, 'Invalid item ID '+item.id)
    assert.ok(!item.id.startsWith('MAP-'), 'MAP IDs are workflow milestones, not product requirements: '+item.id)
    assert.ok(!ids.has(item.id), 'Duplicate item ID '+item.id)
    ids.add(item.id)
    for (const key of ['title','requirement','verification']) {
      assert.ok(typeof item[key]==='string' && item[key].trim(), item.id+' needs '+key)
    }
    assert.ok(priorities.includes(item.priority), 'Unknown priority on '+item.id)
    assert.ok(components.includes(item.component), 'Unknown component on '+item.id)
    assert.ok(capabilities.includes(item.capability), 'Unknown capability on '+item.id)
    assert.ok(scopes.includes(item.scope), 'Unknown scope on '+item.id)
    assert.ok(item.release===null || isoDate(item.release), 'Invalid release on '+item.id)
    assert.ok(Number.isInteger(item.order) && item.order>0, 'Invalid order on '+item.id)
    assert.ok(!orders.has(item.order), 'Duplicate order '+item.order)
    orders.add(item.order)
    stringList(item.dependencies, item.id+' dependencies')
    stringList(item.decisions, item.id+' decisions')
    for (const list of ['paths','implementation','inputs']) {
      stringList(item[list], item.id+' '+list)
      for (const value of item[list]) {
        if (list==='inputs') {
          assert.ok(!value.startsWith('docs/evidence/') && !generatedOutputs.includes(value),
            item.id+' inputs cannot reference evidence or generated output: '+value)
        }
        safePath(value, {root, label:item.id+' '+list, checkExists:checkPaths})
      }
    }
    if ('criterionChanges' in item) {
      assert.ok(item.criterionChanges && typeof item.criterionChanges==='object' && !Array.isArray(item.criterionChanges),
        item.id+' criterionChanges must be an object')
      for (const [key, reason] of Object.entries(item.criterionChanges)) {
        assert.ok(key.trim() && typeof reason==='string' && reason.trim(), item.id+' criterionChanges needs a reason for '+key)
      }
    }
    if ('legacy' in item) {
      onlyKeys(item.legacy, ['status'], item.id+' legacy')
      assert.ok(statuses.includes(item.legacy.status), 'Unknown legacy status on '+item.id)
    }
    assert.ok(Array.isArray(item.criteria), item.id+' criteria must be an array')
    if (item.scope==='approved') assert.ok(item.criteria.length>0, 'Approved item '+item.id+' needs at least one criterion')
    for (const criterion of item.criteria) {
      onlyKeys(criterion, criterionKeys, item.id+' criterion')
      for (const key of ['key','method','expect']) {
        assert.ok(typeof criterion[key]==='string' && criterion[key].trim(), item.id+' criterion needs '+key)
      }
      assert.ok(criterion.key.startsWith(item.id+'.'), 'Criterion '+criterion.key+' must start with '+item.id+'.')
      assert.ok(!criteriaKeys.has(criterion.key), 'Duplicate criterion key '+criterion.key)
      criteriaKeys.add(criterion.key)
      assert.ok(methods.includes(criterion.method), 'Unknown method for '+criterion.key)
      const automated = criterion.method==='automated' || criterion.method==='both'
      const manual = criterion.method==='manual' || criterion.method==='both'
      if (automated) {
        assert.ok(Array.isArray(criterion.tests) && criterion.tests.length>0, 'Criterion '+criterion.key+' needs test references')
        const refs = new Set()
        for (const ref of criterion.tests) {
          onlyKeys(ref, testKeys, criterion.key+' test')
          for (const key of testKeys) assert.ok(typeof ref[key]==='string' && ref[key].trim(), criterion.key+' test needs '+key)
          assert.match(ref.file, /^tests\/.+\.test\.mjs$/, 'Test file for '+criterion.key+' must be a tests/*.test.mjs path')
          safePath(ref.file, {root, label:criterion.key+' test file', checkExists:checkPaths})
          const id = ref.file+'::'+ref.name
          assert.ok(!refs.has(id), 'Duplicate test reference '+id+' on '+criterion.key)
          refs.add(id)
        }
      } else {
        assert.ok(criterion.tests===undefined || (Array.isArray(criterion.tests) && !criterion.tests.length),
          'Manual criterion '+criterion.key+' must not bind tests')
      }
      if (manual) {
        assert.ok(typeof criterion.procedure==='string' && criterion.procedure.trim(), 'Manual criterion '+criterion.key+' needs a procedure')
      } else {
        assert.ok(criterion.procedure===undefined, 'Automated-only criterion '+criterion.key+' must not declare a procedure')
      }
    }
  })
  const byId = new Map(registry.items.map(item=>[item.id, item]))
  for (const item of registry.items) {
    for (const dep of item.dependencies) {
      assert.notEqual(dep, item.id, 'Self-dependency on '+item.id)
      assert.ok(byId.has(dep), 'Unknown dependency '+dep+' for '+item.id)
    }
  }
  findCycle(registry.items)
  return registry
}

export function parseRegistry(text, {root=process.cwd(), checkPaths=true}={}) {
  let registry
  try {
    registry = JSON.parse(text)
  } catch (error) {
    assert.fail('Invalid registry JSON: '+error.message)
  }
  return validateRegistry(registry, {root, checkPaths})
}

export function loadRegistry(root=process.cwd()) {
  let text
  try {
    text = readFileSync(join(root, registryPath), 'utf8')
  } catch {
    assert.fail('Missing '+registryPath)
  }
  return parseRegistry(text, {root})
}

export function legacyRows(registry, evaluation) {
  const status = new Map(evaluation.items.map(item=>[item.id, item.status]))
  return [...registry.items].sort((a,b)=>a.order-b.order).map(item=>({
    id:item.id,
    priority:item.priority,
    component:item.component,
    status:status.get(item.id),
    shall:item.requirement,
    verification:item.verification,
    capability:item.capability
  }))
}

const sha256 = value => createHash('sha256').update(value).digest('hex')
const isoDate = value => {
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value+'T00:00:00Z')
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10)===value
}
const criterionDefinition = criterion => ({
  key:criterion.key,
  method:criterion.method,
  expect:criterion.expect,
  tests:criterion.tests ?? [],
  procedure:criterion.procedure ?? ''
})

export function evidenceDigest({item, criterion, items, root=process.cwd()}) {
  const byId = new Map(items.map(entry=>[entry.id, entry]))
  const paths = new Set([...item.inputs, ...item.implementation])
  const dependencies = []
  const visited = new Set()
  const walk = id => {
    if (visited.has(id)) return
    visited.add(id)
    const dep = byId.get(id)
    assert.ok(dep, 'Unknown dependency '+id+' for '+item.id)
    for (const path of [...dep.inputs, ...dep.implementation]) paths.add(path)
    dependencies.push({
      id:dep.id,
      requirement:dep.requirement,
      criteria:dep.criteria.map(criterionDefinition).sort((a,b)=>a.key.localeCompare(b.key))
    })
    for (const next of dep.dependencies) walk(next)
  }
  for (const dep of item.dependencies) walk(dep)
  const inputs = [...paths].sort().map(path=>{
    safePath(path, {root, label:'evidence input for '+item.id})
    return {path, sha256:sha256(readFileSync(join(root, path)))}
  })
  dependencies.sort((a,b)=>a.id.localeCompare(b.id))
  return sha256(JSON.stringify({criterion:criterionDefinition(criterion), requirement:item.requirement, inputs, dependencies}))
}

export function compareCriteria(base, current) {
  const now = new Map(current.items.map(item=>[item.id, item]))
  const problems = []
  for (const old of base.items) {
    if (old.scope!=='approved') continue
    const item = now.get(old.id)
    for (const criterion of old.criteria) {
      const replacement = item?.criteria.find(entry=>entry.key===criterion.key)
      const changed = !replacement || JSON.stringify(criterionDefinition(criterion))!==JSON.stringify(criterionDefinition(replacement))
      const reason = item?.criterionChanges?.[criterion.key]
      if (changed && !(typeof reason==='string' && reason.trim())) {
        problems.push(old.id+' '+criterion.key+(replacement?' changed':' removed'))
      }
    }
  }
  assert.equal(problems.length, 0,
    'Review approved criteria changes before handoff: '+problems.join('; ')+'. Record intentional changes in criterionChanges with a reason.')
}
