import {randomUUID} from 'node:crypto'
import {chmodSync, constants, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, unlinkSync} from 'node:fs'
import {extname, join, resolve, sep} from 'node:path'

export const privateMediaExtensions = ['.jpg','.jpeg','.png','.webp','.heic','.heif','.avif','.tif','.tiff']
const mediaIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function addMedia({origin, key, campaign=1, week, caption, credit, photo, privateDir, fetchImpl=fetch}) {
  if (typeof origin!=='string' || !/^https?:\/\//.test(origin)) throw Error('API origin must be http or https')
  if (typeof key!=='string' || !key.trim()) throw Error('Owner member key is required')
  if (!Number.isInteger(week) || week<1 || week>52) throw Error('Week must be between 1 and 52')
  const cleanCaption = typeof caption==='string' ? caption.trim() : ''
  const cleanCredit = typeof credit==='string' ? credit.trim() : ''
  if (!cleanCaption || cleanCaption.length>500 || !cleanCredit || cleanCredit.length>180) {
    throw Error('Caption (1-500 characters) and credit (1-180 characters) are required')
  }
  if (typeof privateDir!=='string' || !privateDir.trim()) throw Error('Private media folder is required')
  const extension = extname(photo).toLowerCase()
  if (!privateMediaExtensions.includes(extension)) throw Error('Unsupported photo type: '+(extension || 'none'))
  if (!existsSync(photo) || !statSync(photo).isFile()) throw Error('Photo not found: '+photo)
  mkdirSync(privateDir, {recursive:true, mode:0o700})
  const id = randomUUID()
  const target = join(privateDir, id+extension)
  copyFileSync(photo, target, constants.COPYFILE_EXCL)
  chmodSync(target, 0o600)
  try {
    const response = await fetchImpl(origin.replace(/\/$/, '')+'/api/media', {
      method:'POST',
      headers:{Authorization:'Bearer '+key, 'X-Campaign':String(campaign), 'Content-Type':'application/json'},
      body:JSON.stringify({id, week, caption:cleanCaption, credit:cleanCredit})
    })
    if (!response.ok) {
      const error = await response.json().catch(()=>({}))
      throw Error('Could not register media: '+(error.error ?? response.status))
    }
  } catch (error) {
    try { unlinkSync(target) } catch {}
    throw error
  }
  return {id, week, caption:cleanCaption, credit:cleanCredit, path:target}
}

export function resolveMedia(snapshot, privateDir) {
  let data = snapshot
  if (typeof snapshot==='string') {
    try { data = JSON.parse(snapshot) } catch (error) { throw Error('Invalid export JSON: '+error.message) }
  }
  if (!data || !Array.isArray(data.media)) throw Error('Export has no media references')
  if (typeof privateDir!=='string' || !existsSync(privateDir) || !statSync(privateDir).isDirectory()) {
    throw Error('Private media folder not found')
  }
  const realDir = realpathSync(resolve(privateDir))
  const files = readdirSync(realDir)
  const seen = new Set()
  return data.media.map(ref=>{
    if (!ref || typeof ref.id!=='string' || !mediaIdPattern.test(ref.id)) throw Error('Invalid media ID')
    const id = ref.id.toLowerCase()
    if (seen.has(id)) throw Error('Duplicate media ID '+id)
    seen.add(id)
    if (!Number.isInteger(ref.week) || ref.week<1 || ref.week>52) throw Error('Invalid media week for '+id)
    if (typeof ref.caption!=='string' || typeof ref.credit!=='string') throw Error('Invalid media metadata for '+id)
    const matches = files.filter(name=>{
      const extension = extname(name)
      return extension && privateMediaExtensions.includes(extension.toLowerCase()) &&
        name.slice(0, -extension.length).toLowerCase()===id
    })
    if (!matches.length) throw Error('Missing private original for '+id)
    if (matches.length>1) throw Error('Ambiguous private originals for '+id)
    const real = realpathSync(join(realDir, matches[0]))
    if (!real.startsWith(realDir+sep)) throw Error('Private original escapes the media folder for '+id)
    if (!statSync(real).isFile()) throw Error('Missing private original for '+id)
    return {...ref, id, path:real, buffer:readFileSync(real)}
  })
}

function parseArgs(args) {
  const positional = [], options = {}
  for (let i=0; i<args.length; i++) {
    const arg = args[i]
    if (!arg.startsWith('--')) { positional.push(arg); continue }
    const value = args[++i]
    if (value===undefined) throw Error('Missing value for --'+arg.slice(2))
    options[arg.slice(2)] = value
  }
  return {positional, options}
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  const {positional, options} = parseArgs(rest)
  if (command==='resolve') {
    const [snapshotPath, privateDir] = positional
    if (!snapshotPath || !privateDir) throw Error('Usage: node media.mjs resolve <snapshot.json> <private-folder>')
    const resolved = resolveMedia(readFileSync(snapshotPath, 'utf8'), privateDir)
    if (!resolved.length) console.log('No private photo references in this export.')
    for (const item of resolved) console.log(item.id+' week '+item.week+' '+item.path)
    return
  }
  if (command==='add') {
    const [origin, key, privateDir, photo] = positional
    if (!origin || !key || !privateDir || !photo) {
      throw Error('Usage: node media.mjs add <origin> <owner-key> <private-folder> <photo> --week N --caption TEXT --credit TEXT [--campaign N]')
    }
    const week = Number(options.week)
    if (!Number.isInteger(week)) throw Error('--week is required')
    const campaign = options.campaign===undefined ? 1 : Number(options.campaign)
    if (!Number.isInteger(campaign) || campaign<1) throw Error('--campaign must be a positive integer')
    const added = await addMedia({
      origin, key, campaign, week, caption:options.caption, credit:options.credit, photo, privateDir
    })
    console.log('Referenced '+added.id+' for week '+added.week+': '+added.path)
    return
  }
  throw Error('Use add or resolve')
}

if (import.meta.main) {
  main().catch(error=>{
    console.error(error.message)
    process.exit(1)
  })
}
