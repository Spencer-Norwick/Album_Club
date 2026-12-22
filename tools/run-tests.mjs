import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const reporter = fileURLToPath(new URL('./reporter.mjs', import.meta.url))
const results = process.env.TEST_RESULTS ?? '.test-results.jsonl'
const child = spawnSync(process.execPath, [
  '--test',
  '--test-reporter=spec',
  '--test-reporter-destination=stdout',
  '--test-reporter='+reporter,
  '--test-reporter-destination='+results,
  ...process.argv.slice(2)
], {stdio:'inherit'})
if (child.error) throw child.error
process.exit(child.status ?? 1)
