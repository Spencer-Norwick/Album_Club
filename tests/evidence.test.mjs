import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {loadRegistry, validateRegistry, legacyRows, evidenceDigest, compareCriteria} from '../tools/registry.mjs'
import {ingest, evaluate, validateEvidence, failingCriteria} from '../tools/evidence.mjs'
import {parse, serialize, render, matches} from '../tools/map.mjs'

function makeRoot(t, files={}) {
  const root = mkdtempSync(join(tmpdir(), 'album-map02-'))
  t.after(()=>rmSync(root, {recursive:true, force:true}))
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path)
    mkdirSync(dirname(full), {recursive:true})
    writeFileSync(full, content)
  }
  return root
}

const fixtureFiles = {
  'src/a.mjs':'export const a = 1\n',
  'src/b.mjs':'export const b = 1\n',
  'tests/a.test.mjs':'test("TEST-01 works", () => {})\n',
  'tests/b.test.mjs':'test("TEST-02 second file", () => {})\n'
}

function item(overrides={}) {
  return {
    id:'TEST-01',
    title:'Fixture requirement',
    requirement:'The fictional fixture works',
    verification:'automated',
    capability:'Access and operations',
    component:'workflow',
    priority:'must',
    release:null,
    scope:'approved',
    order:1,
    dependencies:[],
    decisions:[],
    paths:['src/a.mjs'],
    implementation:['src/a.mjs'],
    inputs:[],
    criteria:[{
      key:'TEST-01.check',
      method:'automated',
      expect:'Fixture check passes',
      tests:[{file:'tests/a.test.mjs', name:'TEST-01 works'}]
    }],
    legacy:{status:'tested'},
    ...overrides
  }
}

const registryOf = items => ({version:1, items})
const summaryEvent = (success=true) => ({type:'test:summary', data:{success}})
const pass = (file, name, extra={}) => ({type:'test:pass', data:{file, name, details:{type:'test'}, ...extra}})
const fail = (file, name, extra={}) => ({type:'test:fail', data:{file, name, details:{type:'test'}, ...extra}})
const run = (events, {root=process.cwd(), success=true}={}) => ingest([...events, summaryEvent(success)], {root})

test('MAP-02 migrate the ledger and preserve fields, statuses and filters', ()=>{
  const registry = loadRegistry(process.cwd())
  assert.equal(registry.version, 1)
  assert.equal(registry.items.length, 50)
  const evidence = validateEvidence({root:process.cwd(), registry})
  const referenced = new Map()
  for (const entry of registry.items) {
    for (const criterion of entry.criteria) {
      for (const ref of criterion.tests ?? []) referenced.set(ref.file+'::'+ref.name, [ref.file, ref.name])
    }
  }
  const evaluated = run([...referenced.values()].map(([file, name])=>pass(file, name)))
  const rows = legacyRows(registry, evaluate(registry, {run:evaluated, evidence, root:process.cwd()}))
  const csv = readFileSync('docs/requirements.csv', 'utf8')
  assert.equal(serialize(rows), csv)
  assert.equal(render(rows), readFileSync('docs/progress.md', 'utf8'))
  assert.deepEqual(parse(csv), rows)
  assert.deepEqual(rows.filter(row=>matches(row, ['must','review'])).map(row=>row.id), [])
  assert.equal(rows.find(row=>row.id==='LINK-01').status, 'tested')
  assert.deepEqual(rows.filter(row=>matches(row, ['must','open'])).map(row=>row.id),
    ['HIST-01','HIST-02','MOBILE-01','ARCH-02'])
  assert.deepEqual(rows.filter(row=>matches(row, ['should','open'])).map(row=>row.id), ['WRAP-01'])
  assert.deepEqual(rows.filter(row=>matches(row, ['could','open'])).map(row=>row.id), ['MSG-01','BOOK-01'])
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const entry of registry.items) {
    for (const criterion of entry.criteria) {
      for (const ref of criterion.tests ?? []) {
        const source = readFileSync(ref.file, 'utf8')
        assert.match(source, new RegExp("^test\\(['\"`]"+escape(ref.name)+"['\"`]", 'm'), entry.id+' '+criterion.key)
      }
    }
  }
  const verified = registryOf([item()])
  assert.equal(evaluate(verified, {run:run([pass('tests/a.test.mjs','TEST-01 works')])}).items[0].status, 'tested')
  const pending = registryOf([item({criteria:[{key:'TEST-01.manual',method:'manual',expect:'x',procedure:'Confirm it.'}]})])
  assert.equal(evaluate(pending, {run:null}).items[0].status, 'review')
  const open = registryOf([item({implementation:[], criteria:[{key:'TEST-01.manual',method:'manual',expect:'x',procedure:'Confirm it.'}]})])
  assert.equal(evaluate(open, {run:null}).items[0].status, 'open')
})

test('MAP-02 reject duplicate IDs, cycles, bad paths and removed criteria', t=>{
  const root = makeRoot(t, fixtureFiles)
  const base = () => registryOf([item()])
  validateRegistry(base(), {root})
  const reject = (mutate, pattern) => {
    const registry = base()
    mutate(registry)
    assert.throws(()=>validateRegistry(registry, {root}), pattern)
  }
  reject(registry=>registry.items.push(item({order:2})), /Duplicate item ID/)
  reject(registry=>registry.items[0].criteria.push({...registry.items[0].criteria[0]}), /Duplicate criterion key/)
  reject(registry=>{registry.items[0].dependencies=['TEST-01']}, /Self-dependency/)
  reject(registry=>{registry.items[0].dependencies=['NOPE-01']}, /Unknown dependency/)
  reject(registry=>{registry.items[0].priority='urgent'}, /Unknown priority/)
  reject(registry=>{registry.items[0].scope='maybe'}, /Unknown scope/)
  reject(registry=>{registry.items[0].component='mystery'}, /Unknown component/)
  reject(registry=>{registry.items[0].capability='Nowhere'}, /Unknown capability/)
  reject(registry=>{registry.items[0].order=0}, /Invalid order/)
  reject(registry=>{registry.items[0].paths=['src/missing.mjs']}, /Missing file/)
  reject(registry=>{registry.items[0].implementation=['../outside.mjs']}, /inside the repository/)
  reject(registry=>{registry.items[0].inputs=['docs/progress.md']}, /evidence or generated output/)
  reject(registry=>{registry.items[0].criteria[0].tests=[{file:'tests/missing.test.mjs', name:'x'}]}, /Missing file/)
  reject(registry=>{registry.items[0].criteria[0].method='guess'}, /Unknown method/)
  reject(registry=>{registry.items[0].criteria[0].procedure='Run it'}, /must not declare a procedure/)
  reject(registry=>{registry.items[0].criteria=[{key:'TEST-01.manual', method:'manual', expect:'x'}]}, /needs a procedure/)
  reject(registry=>{registry.items[0].criteria=[{key:'TEST-01.manual', method:'manual', expect:'x', procedure:'Confirm.', tests:[{file:'tests/a.test.mjs', name:'x'}]}]}, /must not bind tests/)
  reject(registry=>{registry.items[0].criteria=[]}, /needs at least one criterion/)
  reject(registry=>{registry.items[0].extra=true}, /Unknown field/)
  reject(registry=>{registry.items[0].criterionChanges={'TEST-01.check':''}}, /needs a reason/)
  reject(registry=>{registry.items[0].id='MAP-02'; registry.items[0].criteria[0].key='MAP-02.check'}, /workflow milestones/)
  const cycle = registryOf([
    item({dependencies:['TEST-02']}),
    item({id:'TEST-02', order:2, paths:['src/b.mjs'], implementation:['src/b.mjs'],
      criteria:[{key:'TEST-02.check', method:'automated', expect:'Second', tests:[{file:'tests/b.test.mjs', name:'TEST-02 second file'}]}],
      dependencies:['TEST-01']})
  ])
  assert.throws(()=>validateRegistry(cycle, {root}), /Dependency cycle: TEST-01 -> TEST-02 -> TEST-01/)
  const baseline = base()
  const removed = registryOf([item({criteria:[{key:'TEST-01.replacement', method:'automated', expect:'Replacement', tests:[{file:'tests/a.test.mjs', name:'TEST-01 works'}]}]})])
  assert.throws(()=>compareCriteria(baseline, removed), /TEST-01\.check removed/)
  const changed = registryOf([item({criteria:[{...base().items[0].criteria[0], expect:'Changed expectation'}]})])
  assert.throws(()=>compareCriteria(baseline, changed), /TEST-01\.check changed/)
  const reviewed = registryOf([item({
    criteria:[{key:'TEST-01.replacement', method:'automated', expect:'Replacement', tests:[{file:'tests/a.test.mjs', name:'TEST-01 works'}]}],
    criterionChanges:{'TEST-01.check':'Replaced after recording the review decision.'}
  })])
  validateRegistry(reviewed, {root})
  compareCriteria(baseline, reviewed)
})

test('MAP-02 only exact passing leaf tests in any test file earn verification', t=>{
  const root = makeRoot(t, {
    ...fixtureFiles,
    'tests/a.test.mjs':'// TEST-01 works\ntest("TEST-010 extended", () => {})\n'
  })
  const second = item({
    id:'TEST-02', order:2, paths:['src/b.mjs'], implementation:['src/b.mjs'],
    criteria:[{key:'TEST-02.check', method:'automated', expect:'Second file passes', tests:[{file:'tests/b.test.mjs', name:'TEST-02 second file'}]}]
  })
  const registry = registryOf([item(), second])
  validateRegistry(registry, {root})
  const result = run([
    pass('/repo/tests/a.test.mjs', 'TEST-010 extended'),
    pass('/repo/tests/b.test.mjs', 'TEST-02 second file')
  ], {root:'/repo'})
  const evaluation = evaluate(registry, {run:result, root:'/repo'})
  const [first, passed] = evaluation.items
  assert.equal(first.verified, false)
  assert.equal(first.status, 'review')
  assert.equal(first.criteria[0].outcome.automated, 'missing')
  assert.equal(passed.verified, true)
  assert.equal(passed.status, 'tested')
  const withoutRun = evaluate(registry, {run:null, root})
  assert.ok(withoutRun.items.every(entry=>!entry.verified))
  assert.equal(withoutRun.items[1].criteria[0].outcome.automated, 'missing-run')
  const failedRun = run([pass('/repo/tests/b.test.mjs', 'TEST-02 second file')], {root:'/repo', success:false})
  const failedEvaluation = evaluate(registry, {run:failedRun, root:'/repo'})
  assert.equal(failedEvaluation.items[1].verified, false)
  assert.equal(failedEvaluation.items[1].criteria[0].outcome.automated, 'run-failed')
  assert.ok(failingCriteria(failedEvaluation).some(entry=>entry.key==='TEST-02.check' && entry.status==='failed'))
  const otherFile = run([pass('/repo/tests/other/b.test.mjs', 'TEST-02 second file')], {root:'/repo'})
  assert.equal(evaluate(registry, {run:otherFile, root:'/repo'}).items[1].verified, false)
})

test('MAP-02 skipped, todo, duplicate, suite and failed-group tests cannot verify', t=>{
  const root = makeRoot(t, fixtureFiles)
  const check = (events, {name='TEST-01 works', rootPath='/repo'}={}) => {
    const registry = registryOf([item({
      criteria:[{key:'TEST-01.check', method:'automated', expect:'Fixture passes', tests:[{file:'tests/a.test.mjs', name}]}]
    })])
    const evaluation = evaluate(registry, {run:run(events, {root:rootPath}), root:rootPath})
    return evaluation.items[0]
  }
  let result = check([pass('/repo/tests/a.test.mjs', 'TEST-01 works', {skip:true})])
  assert.equal(result.verified, false)
  assert.equal(result.criteria[0].outcome.automated, 'skipped')
  result = check([pass('/repo/tests/a.test.mjs', 'TEST-01 works', {todo:true})])
  assert.equal(result.verified, false)
  assert.equal(result.criteria[0].outcome.automated, 'todo')
  result = check([fail('/repo/tests/a.test.mjs', 'TEST-01 works')])
  assert.equal(result.verified, false)
  assert.equal(result.criteria[0].outcome.status, 'failed')
  result = check([
    pass('/repo/tests/a.test.mjs', 'TEST-01 works'),
    pass('/repo/tests/a.test.mjs', 'TEST-01 works', {testId:5})
  ])
  assert.equal(result.verified, false)
  assert.equal(result.criteria[0].outcome.automated, 'ambiguous')
  result = check([{
    type:'test:pass',
    data:{file:'/repo/tests/a.test.mjs', name:'group', testId:1, parentId:0, details:{type:'suite'}}
  }], {name:'group'})
  assert.equal(result.verified, false)
  assert.equal(result.criteria[0].outcome.automated, 'missing')
  result = check([
    {type:'test:start', data:{file:'/repo/tests/a.test.mjs', name:'group', testId:1, parentId:0, details:{type:'suite'}}},
    {type:'test:start', data:{file:'/repo/tests/a.test.mjs', name:'TEST-01 works', testId:2, parentId:1}},
    pass('/repo/tests/a.test.mjs', 'TEST-01 works', {testId:2, parentId:1}),
    {type:'test:fail', data:{file:'/repo/tests/a.test.mjs', name:'group', testId:1, parentId:0, details:{type:'suite'}}}
  ], {name:'group > TEST-01 works'})
  assert.equal(result.verified, false)
  assert.equal(result.criteria[0].outcome.automated, 'group-failed')
  validateRegistry(registryOf([item()]), {root})
})

test('MAP-02 manual evidence must pass, be unique and match its input digest', t=>{
  const root = makeRoot(t, {...fixtureFiles, 'docs/evidence/.keep':''})
  const manualItem = item({
    legacy:{status:'review'},
    inputs:['src/a.mjs'],
    criteria:[{key:'TEST-01.manual', method:'manual', expect:'A person confirms the fixture', procedure:'Open the fictional fixture and confirm it.'}]
  })
  const registry = registryOf([manualItem])
  validateRegistry(registry, {root})
  const criterion = manualItem.criteria[0]
  const digest = evidenceDigest({item:manualItem, criterion, items:registry.items, root})
  const record = {
    requirement:'TEST-01', criterion:'TEST-01.manual', revision:'a'.repeat(40),
    procedure:criterion.procedure, environment:'Fictional laptop', outcome:'pass',
    date:'2026-12-22', evidence:'Recorded in a PR note', digest
  }
  const writeRecord = (name='check.json', overrides={}) => {
    writeFileSync(join(root, 'docs/evidence', name), JSON.stringify({...record, ...overrides}))
  }
  writeRecord()
  let evidence = validateEvidence({root, registry})
  let evaluation = evaluate(registry, {run:null, evidence, root})
  assert.equal(evaluation.items[0].verified, true)
  assert.equal(evaluation.items[0].status, 'tested')
  writeFileSync(join(root, 'src/a.mjs'), 'export const a = 2\n')
  const freshDigest = evidenceDigest({item:manualItem, criterion, items:registry.items, root})
  assert.notEqual(freshDigest, digest)
  evaluation = evaluate(registry, {run:null, evidence, root})
  assert.equal(evaluation.items[0].verified, false)
  assert.equal(evaluation.items[0].criteria[0].outcome.manual, 'stale')
  assert.throws(()=>validateEvidence({root, registry}), /Stale evidence for TEST-01::TEST-01\.manual/)
  writeRecord('check.json', {digest:freshDigest, outcome:'fail'})
  evidence = validateEvidence({root, registry})
  evaluation = evaluate(registry, {run:null, evidence, root})
  assert.equal(evaluation.items[0].verified, false)
  assert.equal(evaluation.items[0].criteria[0].outcome.manual, 'failed')
  writeRecord('check.json', {digest:freshDigest})
  writeRecord('duplicate.json', {digest:freshDigest})
  assert.throws(()=>validateEvidence({root, registry}), /Ambiguous duplicate evidence/)
  rmSync(join(root, 'docs/evidence', 'duplicate.json'))
  writeRecord('check.json', {digest:freshDigest, revision:'abc'})
  assert.throws(()=>validateEvidence({root, registry}), /full tested revision/)
  writeRecord('check.json', {digest:freshDigest, date:'2026-02-30'})
  assert.throws(()=>validateEvidence({root, registry}), /invalid date/)
  writeRecord('check.json', {digest:freshDigest, outcome:'maybe'})
  assert.throws(()=>validateEvidence({root, registry}), /outcome must be pass or fail/)
})

test('MAP-02 require both automated and manual evidence and invalidate dependency changes', t=>{
  const root = makeRoot(t, {...fixtureFiles, 'docs/evidence/.keep':''})
  const dependency = item({
    id:'TEST-02', order:2, paths:['src/b.mjs'], implementation:['src/b.mjs'], inputs:['src/b.mjs'],
    criteria:[{key:'TEST-02.check', method:'automated', expect:'Dependency works', tests:[{file:'tests/b.test.mjs', name:'TEST-02 second file'}]}]
  })
  const both = item({
    dependencies:['TEST-02'], inputs:['src/a.mjs'], implementation:['src/a.mjs'], legacy:{status:'review'},
    criteria:[{
      key:'TEST-01.both', method:'both', expect:'Automation and a person both confirm the fixture',
      tests:[{file:'tests/a.test.mjs', name:'TEST-01 works'}], procedure:'Confirm the fictional fixture.'
    }]
  })
  const registry = registryOf([both, dependency])
  validateRegistry(registry, {root})
  const criterion = both.criteria[0]
  const digest = evidenceDigest({item:both, criterion, items:registry.items, root})
  const record = {
    requirement:'TEST-01', criterion:'TEST-01.both', revision:'b'.repeat(40), procedure:criterion.procedure,
    environment:'Fictional phone', outcome:'pass', date:'2026-12-22', evidence:'PR note', digest
  }
  const writeFlow = () => writeFileSync(join(root, 'docs/evidence', 'flow.json'), JSON.stringify(record))
  const passing = run([
    pass(join(root, 'tests/b.test.mjs'), 'TEST-02 second file'),
    pass(join(root, 'tests/a.test.mjs'), 'TEST-01 works')
  ], {root})
  let evaluation = evaluate(registry, {run:passing, root})
  assert.equal(evaluation.items[0].verified, false)
  assert.equal(evaluation.items[0].status, 'review')
  assert.equal(evaluation.items[0].criteria[0].outcome.status, 'missing')
  assert.equal(evaluation.items[0].criteria[0].outcome.automated, 'passed')
  writeFlow()
  const evidence = validateEvidence({root, registry})
  evaluation = evaluate(registry, {run:passing, evidence, root})
  assert.equal(evaluation.items[0].verified, true)
  assert.equal(evaluation.items[0].status, 'tested')
  const failedRun = run([
    pass(join(root, 'tests/b.test.mjs'), 'TEST-02 second file'),
    pass(join(root, 'tests/a.test.mjs'), 'TEST-01 works')
  ], {root, success:false})
  evaluation = evaluate(registry, {run:failedRun, evidence, root})
  assert.equal(evaluation.items[0].verified, false)
  assert.equal(evaluation.items[0].criteria[0].outcome.status, 'failed')
  assert.equal(evaluation.items[0].criteria[0].outcome.automated, 'run-failed')
  assert.equal(evaluation.items[0].criteria[0].outcome.manual, 'passed')
  writeFileSync(join(root, 'src/b.mjs'), 'export const b = 2\n')
  assert.throws(()=>validateEvidence({root, registry}), /Stale evidence for TEST-01::TEST-01\.both/)
  evaluation = evaluate(registry, {run:passing, evidence, root})
  assert.equal(evaluation.items[0].verified, false)
  assert.equal(evaluation.items[0].criteria[0].outcome.manual, 'stale')
  rmSync(join(root, 'docs/evidence', 'flow.json'))
  const autoOnly = registryOf([item()])
  writeFileSync(join(root, 'docs/evidence', 'auto.json'), JSON.stringify({
    requirement:'TEST-01', criterion:'TEST-01.check', revision:'c'.repeat(40), procedure:'x', environment:'x',
    outcome:'pass', date:'2026-12-22', evidence:'x', digest:'0'.repeat(64)
  }))
  assert.throws(()=>validateEvidence({root, registry:autoOnly}), /cannot verify automated-only/)
  validateRegistry(registry, {root})
})
