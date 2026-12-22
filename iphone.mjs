import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {networkInterfaces} from 'node:os'
import {html} from './preview.mjs'

// Keep the LAN demo separate from the authenticated app and local database.
export function demoServer(){
 const page=html.replace('</head>',`
<link rel="manifest" href="/app.webmanifest">
<link rel="apple-touch-icon" href="/icon180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Album Club">
<meta name="theme-color" content="#f4f0e6"></head>`)
 const assets=new Map([
  ['/', ['text/html; charset=utf-8',page]],
  ['/app.webmanifest',['application/manifest+json',readFileSync('public/app.webmanifest')]],
  ['/icon180.png',['image/png',readFileSync('public/icon180.png')]],
  ['/icon512.png',['image/png',readFileSync('public/icon512.png')]]
 ])
 return createServer((req,res)=>{
  const asset=assets.get(req.url.split('?')[0])
  if(!asset||!['GET','HEAD'].includes(req.method))return res.writeHead(404).end()
  res.writeHead(200,{'Content-Type':asset[0],'Cache-Control':'no-store'})
  res.end(asset[1])
 })
}

if(import.meta.main){
 const host=process.argv[2]||'127.0.0.1'
 const addresses=Object.values(networkInterfaces()).flat().filter(a=>a.family==='IPv4')
 if(!addresses.some(a=>a.address===host))throw Error('Choose a listed local IPv4 address')
 demoServer().listen(4322,host,()=>{
  console.log('Fictional demo at http://'+host+':4322/ · Ctrl+C to stop')
  if(host==='127.0.0.1'){
   console.log('For iPhone, stop and restart with your trusted Wi-Fi address:')
   for(const a of addresses)if(!a.internal)console.log('node iphone.mjs '+a.address)
  }
 })
}
