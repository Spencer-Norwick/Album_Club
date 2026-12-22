import assert from 'node:assert/strict'
import {existsSync, readdirSync, readFileSync} from 'node:fs'
import {basename, isAbsolute, join, relative, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {serialize, render} from './map.mjs'
import {loadRegistry, legacyRows, evidenceDigest} from './registry.mjs'

export const evidenceDir = 'docs/evidence'
export const defaultResults = '.test-results.jsonl'

export function normalizeFile(file, root=process.cwd()) {
  assert.equal(typeof file, 'string', 'Test file must be a string')
  return relative(root, isAbsolute(file) ? file : resolve(root, file)).split('\\').join('/')
}

export function ingest(events, {root=process.cwd()}={}) {
  assert.ok(Array.isArray(events), 'Test events must be an array')
  const nodes = new Map()
  const state = new Map()
  const leaves = []
  let summary = null
  let synthetic = 0
  const nodeKey = (file, id) => file+'\0'+id
  for (const event of events) {
    assert.ok(event && typeof event==='object' && typeof event.type==='string', 'Malformed test event')
    const data = event.data ?? {}
    if (event.type==='test:summary' && typeof data.success==='boolean') summary = data
    if (!data.file || typeof data.name!=='string') continue
    const file = normalizeFile(data.file, root)
    if (data.name===basename(file)) continue
    const hasId = data.testId!==undefined && data.testId!==null
    const id = hasId ? data.testId : 'synthetic-'+(++synthetic)
    if (hasId) {
      const key = nodeKey(file, id)
      const existing = nodes.get(key) ?? {}
      nodes.set(key, {
        name:data.name ?? existing.name,
        parentId:data.parentId ?? existing.parentId,
        file
      })
    }
    if (!['test:pass','test:fail','test:skip','test:todo','test:cancel'].includes(event.type)) continue
    const suite = data.details?.type==='suite'
    const status = event.type==='test:pass'
      ? suite ? 'suite-passed' : data.skip ? 'skipped' : data.todo ? 'todo' : data.cancelled ? 'cancelled' : 'passed'
      : event.type==='test:fail'
        ? suite ? 'suite-failed' : data.skip ? 'skipped' : data.todo ? 'todo' : data.cancelled ? 'cancelled' : 'failed'
        : event.type==='test:skip' ? 'skipped'
          : event.type==='test:todo' ? 'todo' : 'cancelled'
    if (hasId) state.set(nodeKey(file, id), {status, file, parentId:data.parentId ?? 0, name:data.name})
    if (suite) continue
    leaves.push({event, data, file, id, hasId, status})
  }
  const fullName = (file, data, id, hasId) => {
    if (!hasId || !data.parentId) return data.name
    const chain = [data.name]
    const seen = new Set([id])
    let parent = data.parentId
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      const node = nodes.get(nodeKey(file, parent))
      if (!node) break
      chain.push(node.name)
      parent = node.parentId
    }
    return chain.reverse().join(' > ')
  }
  const results = new Map()
  const add = (key, result) => {
    const existing = results.get(key)
    if (!existing) {
      results.set(key, result)
      return
    }
    if (existing.id===result.id && existing.file===result.file) return
    const failed = [existing.state, result.state].includes('failed') || [existing.state, result.state].includes('group-failed')
    results.set(key, {...result, state:failed ? 'failed' : 'ambiguous'})
  }
  for (const leaf of leaves) {
    const {data, file, id, hasId} = leaf
    const name = fullName(file, data, id, hasId)
    let status = leaf.status
    if (hasId) {
      const seen = new Set([id])
      let parent = data.parentId ?? 0
      while (parent && !seen.has(parent)) {
        seen.add(parent)
        const ancestor = state.get(nodeKey(file, parent))
        if (!ancestor) break
        if (ancestor.status==='failed' || ancestor.status==='suite-failed') {
          if (status==='passed') status='group-failed'
          break
        }
        parent = ancestor.parentId ?? 0
      }
    }
    add(file+'::'+name, {state:status, file, name, id, line:data.line})
  }
  return {success:summary?.success===true, summary, results}
}

export function readRunResults(file=process.env.TEST_RESULTS ?? defaultResults, {root=process.cwd()}={}) {
  const full = isAbsolute(file) ? file : join(root, file)
  if (!existsSync(full)) return null
  const events = []
  for (const [index, line] of readFileSync(full, 'utf8').split('\n').entries()) {
    if (!line.trim()) continue
    try {
      events.push(JSON.parse(line))
    } catch (error) {
      assert.fail('Malformed test result line '+(index+1)+' in '+file+': '+error.message)
    }
  }
  return {...ingest(events, {root}), file}
}

export function loadEvidenceFiles(root=process.cwd()) {
  const dir = join(root, evidenceDir)
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter(name=>name.endsWith('.json')).sort().map(name=>{
    const file = evidenceDir+'/'+name
    let record
    try {
      record = JSON.parse(readFileSync(join(dir, name), 'utf8'))
    } catch (error) {
      assert.fail('Malformed evidence '+file+': '+error.message)
    }
    assert.ok(record && typeof record==='object' && !Array.isArray(record), 'Evidence '+file+' must be a JSON object')
    return {file, record}
  })
}

export function validateEvidence({root=process.cwd(), registry}) {
  const items = new Map(registry.items.map(item=>[item.id, item]))
  const index = new Map()
  for (const {file, record} of loadEvidenceFiles(root)) {
    for (const field of ['requirement','criterion','revision','procedure','environment','outcome','date','evidence','digest']) {
      assert.ok(typeof record[field]==='string' && record[field].trim(), 'Evidence '+file+' needs '+field)
    }
    const item = items.get(record.requirement)
    assert.ok(item, 'Evidence '+file+' references unknown requirement '+record.requirement)
    const criterion = item.criteria.find(entry=>entry.key===record.criterion)
    assert.ok(criterion, 'Evidence '+file+' references unknown criterion '+record.criterion)
    assert.notEqual(criterion.method, 'automated', 'Evidence '+file+' cannot verify automated-only criterion '+criterion.key)
    assert.match(record.revision, /^[0-9a-f]{40}$/, 'Evidence '+file+' needs a full tested revision')
    assert.match(record.date, /^\d{4}-\d{2}-\d{2}$/, 'Evidence '+file+' needs an ISO date')
    const parsedDate = new Date(record.date+'T00:00:00Z')
    assert.ok(!Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0,10)===record.date, 'Evidence '+file+' has an invalid date')
    assert.ok(['pass','fail'].includes(record.outcome), 'Evidence '+file+' outcome must be pass or fail')
    assert.match(record.digest, /^[0-9a-f]{64}$/, 'Evidence '+file+' needs a SHA-256 digest')
    const key = record.requirement+'::'+record.criterion
    assert.ok(!index.has(key), 'Ambiguous duplicate evidence for '+key)
    const expected = evidenceDigest({item, criterion, items:registry.items, root})
    assert.equal(record.digest, expected, 'Stale evidence for '+key+' in '+file+': digest no longer matches criteria or declared inputs')
    index.set(key, record)
  }
  return index
}

function evaluateCriterion(item, criterion, {run, evidence, items, root}) {
  const automated = criterion.method==='automated' || criterion.method==='both'
  const manual = criterion.method==='manual' || criterion.method==='both'
  let automatedStatus = null
  let manualStatus = null
  if (automated) {
    if (!run) {
      automatedStatus = 'missing-run'
    } else {
      const states = criterion.tests.map(ref=>{
        const result = run.results.get(normalizeFile(ref.file, root)+'::'+ref.name)
        return result?.state ?? 'missing'
      })
      if (states.includes('failed')) automatedStatus = 'failed'
      else if (!run.success) automatedStatus = states.includes('group-failed') ? 'group-failed' : 'run-failed'
      else if (states.includes('group-failed')) automatedStatus = 'group-failed'
      else if (states.every(entry=>entry==='passed')) automatedStatus = 'passed'
      else automatedStatus = states.find(entry=>entry!=='passed')
    }
  }
  if (manual) {
    const record = evidence.get(item.id+'::'+criterion.key)
    if (!record) manualStatus = 'missing'
    else if (record.outcome!=='pass') manualStatus = 'failed'
    else manualStatus = record.digest===evidenceDigest({item, criterion, items, root}) ? 'passed' : 'stale'
  }
  const statuses = [automatedStatus, manualStatus].filter(Boolean)
  const passed = statuses.length>0 && statuses.every(entry=>entry==='passed')
  const failed = statuses.some(entry=>['failed','run-failed','group-failed'].includes(entry))
  const status = passed ? 'passed' : failed ? 'failed' : statuses.find(entry=>entry!=='passed')
  return {
    status,
    passed,
    ...(automated ? {automated:automatedStatus} : {}),
    ...(manual ? {manual:manualStatus} : {})
  }
}

export function evaluate(registry, {run=null, evidence=new Map(), root=process.cwd()}={}) {
  const items = registry.items.map(item=>{
    const criteria = item.criteria.map(criterion=>({
      ...criterion,
      outcome:evaluateCriterion(item, criterion, {run, evidence, items:registry.items, root})
    }))
    const verified = criteria.length>0 && criteria.every(criterion=>criterion.outcome.passed)
    const anyPassed = criteria.some(criterion=>criterion.outcome.passed)
    const status = verified ? 'tested' : (item.implementation.length>0 || anyPassed ? 'review' : 'open')
    return {...item, status, verified, criteria}
  })
  const counts = {total:items.length, tested:0, review:0, open:0}
  for (const item of items) counts[item.status]++
  return {run:run ? {success:run.success} : null, items, counts}
}

export function failingCriteria(evaluation) {
  const failures = []
  for (const item of evaluation.items) {
    for (const criterion of item.criteria) {
      if (criterion.outcome.passed) continue
      failures.push({
        id:item.id,
        key:criterion.key,
        status:criterion.outcome.status,
        automated:criterion.outcome.automated,
        manual:criterion.outcome.manual
      })
    }
  }
  return failures
}

export function audit({root=process.cwd(), resultsFile=process.env.TEST_RESULTS ?? defaultResults}={}) {
  const registry = loadRegistry(root)
  const evidence = validateEvidence({root, registry})
  const run = readRunResults(resultsFile, {root})
  const evaluation = evaluate(registry, {run, evidence, root})
  const rows = legacyRows(registry, evaluation)
  return {registry, evidence, run, evaluation, rows, csv:serialize(rows), map:render(rows), resultsFile}
}

async function main() {
  const [command, ...args] = process.argv.slice(2)
  const root = process.cwd()
  if (command==='validate') {
    const registry = loadRegistry(root)
    validateEvidence({root, registry})
    console.log('Registry and manual evidence passed validation.')
    return
  }
  if (command==='digest') {
    assert.equal(args.length, 2, 'Use digest <ID> <criterion-key>')
    const registry = loadRegistry(root)
    const item = registry.items.find(entry=>entry.id===args[0])
    assert.ok(item, 'Unknown requirement '+args[0])
    const criterion = item.criteria.find(entry=>entry.key===args[1])
    assert.ok(criterion, 'Unknown criterion '+args[1])
    assert.notEqual(criterion.method, 'automated', 'Automated-only criteria use test results, not manual evidence')
    console.log(evidenceDigest({item, criterion, items:registry.items, root}))
    return
  }
  assert.fail('Use validate or digest <ID> <criterion-key>')
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(error=>{
    console.error(error.message)
    process.exit(1)
  })
}
