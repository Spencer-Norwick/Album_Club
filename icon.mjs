// Render a twelve-spoke registration mark at home-screen sizes.
import {deflateSync,crc32} from 'node:zlib'
import {writeFileSync} from 'node:fs'
function word(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(t,d){const s=Buffer.concat([Buffer.from(t),d]);return Buffer.concat([word(d.length),s,word(crc32(s))])}
for(const n of [180,512]){
 const pixels=[]
 for(let i=0;i<n;i++){
 pixels.push(0)
 for(let j=0;j<n;j++){
 const x=(i+.5)/n-.5,y=(j+.5)/n-.5,r=Math.hypot(x,y)
 const a=Math.atan2(x,y)*6/Math.PI
 const ink=r>.057&&r<.382&&Math.abs(a-Math.round(a))<.335
 pixels.push(...(ink?[24,20,16]:[255,69,28]))
 }}
 writeFileSync('public/icon'+n+'.png',Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([word(n),word(n),Buffer.from([8,2,0,0,0])])),chunk('IDAT',deflateSync(Buffer.from(pixels))),chunk('IEND',Buffer.alloc(0))]))
}
