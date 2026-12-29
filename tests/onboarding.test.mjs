import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launchChrome,skipWithoutChrome,startAlbumClub} from './browser.mjs'

test('AUTH-04 phone key handoff and sign-in work at 375 and 1280 px',
  {skip:skipWithoutChrome},async()=>{
  const screenshots=process.env.AUTH04_SCREENSHOT_DIR
  if(screenshots)mkdirSync(screenshots,{recursive:true})
  for(const {width,height} of [{width:375,height:812},{width:1280,height:800}]){
    const app=await startAlbumClub()
    const browser=await launchChrome()
    try{
      const {send,evaluate,waitFor,resize}=browser
      await send('Page.enable')
      await send('Emulation.setTimezoneOverride',{timezoneId:'UTC'})
      if(width===375)await resize(width,height,1)
      else await send('Emulation.setDeviceMetricsOverride',
        {width,height,deviceScaleFactor:1,mobile:false,screenWidth:width,screenHeight:height})
      await send('Page.addScriptToEvaluateOnNewDocument',{source:`
        window.__clipboardRead=''
        window.__copied=null
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
          writeText:async text=>{window.__copied=text},
          readText:async()=>window.__clipboardRead
        }})
      `})
      const noOverflow=async label=>{
        assert.equal(await evaluate("document.documentElement.scrollWidth===document.documentElement.clientWidth"),
          true,`${width}px ${label} has no horizontal overflow`)
      }
      const screenshot=async name=>{
        if(!screenshots)return
        const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})
        writeFileSync(join(screenshots,`${name}-${width}.png`),Buffer.from(shot.data,'base64'))
      }

      await send('Page.navigate',{url:app.origin+'/simple'})
      await waitFor("Boolean(document.querySelector('#enter'))",'signed-out home')
      await evaluate("document.querySelector('#enter').click()")
      await waitFor("Boolean(document.querySelector('dialog[open] [name=key]'))",'member key dialog')
      const attrs=await evaluate(`(()=>{
        const input=document.querySelector('[name=key]')
        return {
          autocomplete:input?.getAttribute('autocomplete'),
          autocapitalize:input?.getAttribute('autocapitalize'),
          autocorrect:input?.getAttribute('autocorrect'),
          spellcheck:input?.getAttribute('spellcheck'),
          pasteType:document.querySelector('#pasteKey')?.type
        }
      })()`)
      assert.deepEqual(attrs,{
        autocomplete:'off',autocapitalize:'none',autocorrect:'off',spellcheck:'false',pasteType:'button'
      },`${width}px member key entry avoids phone auto-correction`)
      await noOverflow('member key dialog')

      await evaluate(`navigator.clipboard.readText=()=>Promise.reject(new Error('blocked'))
        document.querySelector('#pasteKey').click()`)
      await waitFor("Boolean(document.querySelector('#keyStatus')?.textContent)",'paste fallback status')
      assert.match(await evaluate("document.querySelector('#keyStatus').textContent"),/Paste/i,
        `${width}px paste failure explains the manual fallback`)
      assert.equal(await evaluate("document.activeElement===document.querySelector('[name=key]')"),true,
        `${width}px paste fallback focuses the field`)

      await evaluate(`window.__clipboardRead='   '
        navigator.clipboard.readText=async()=>window.__clipboardRead
        document.querySelector('#pasteKey').click()`)
      await waitFor("document.querySelector('#keyStatus')?.textContent.includes('empty')",'empty clipboard status')
      assert.equal(await evaluate("document.querySelector('[name=key]').value"),'',
        `${width}px blank clipboard content does not replace the field`)

      await evaluate(`window.__clipboardRead='  A\\n'
        navigator.clipboard.readText=async()=>window.__clipboardRead
        document.querySelector('#pasteKey').click()`)
      await waitFor("document.querySelector('[name=key]').value==='A'",'normalized pasted key')
      await screenshot('member-key-dialog')
      await evaluate("document.querySelector('dialog form').requestSubmit()")
      await waitFor("document.querySelector('#account')?.textContent==='Listener A / Exit' && !document.querySelector('dialog').open",
        'owner sign in')
      await noOverflow('owner home')

      await send('Page.reload')
      await waitFor("document.querySelector('#account')?.textContent==='Listener A / Exit' && Boolean(document.querySelector('#issue'))",
        'session retained across reload')

      const ownerAction=async id=>{
        await evaluate("document.querySelector('#ownerToggle').click()")
        assert(await evaluate("document.querySelector('#"+id+"').getBoundingClientRect().height>=44"))
        await evaluate("document.querySelector('#"+id+"').click()")
        assert(await evaluate("document.querySelector('#ownerActions').hidden"))
      }
      await ownerAction('issue')
      await waitFor("Boolean(document.querySelector('dialog[open] [name=name]'))",'issue key dialog')
      await evaluate(`document.querySelector('dialog [name=name]').value='Justin'
        document.querySelector('dialog form').requestSubmit()`)
      await waitFor("document.activeElement.matches('.slip .copy-key')",'issued key receives focus after the dialog closes')
      const slip=await evaluate(`(()=>{
        const slip=document.querySelector('.slip')
        const field=slip.querySelector('[aria-label="Member key"]')
        return {
          key:field?.value,
          concealed:field?.getClientRects().length===0,
          label:slip.querySelector('.copy-key')?.innerText,
          copyType:slip.querySelector('.copy-key')?.type,
          dismissType:slip.querySelector('.dismiss')?.type,
          status:Boolean(slip.querySelector('[role=status]'))
        }
      })()`)
      assert.equal(slip.concealed,true)
      assert.match(slip.label,/Justin/)
      assert.match(slip.label,/tap to copy/i)
      await screenshot('named-key')
      assert.ok(slip.key&&slip.key.length>=72,`${width}px issued key is a private random key`)
      assert.equal(slip.copyType,'button',`${width}px copy control is not a submit button`)
      assert.equal(slip.dismissType,'button',`${width}px dismiss control is not a submit button`)
      assert.equal(slip.status,true,`${width}px key slip announces copy status`)
      await noOverflow('issued key slip')

      await evaluate("window.__copied=null; document.querySelector('.slip .copy-key').click()")
      await waitFor("document.querySelector('.slip [role=status]')?.textContent.includes('Copied')",'copy confirmation')
      assert.equal(await evaluate("window.__copied"),slip.key,`${width}px copies the exact member key`)

      await evaluate(`navigator.clipboard.writeText=()=>Promise.reject(new Error('blocked'))
        document.execCommand=()=>false
        window.__copied=null
        document.querySelector('.slip .copy-key').click()`)
      await waitFor("document.querySelector('.slip [role=status]')?.textContent.includes('Selected')",'copy fallback status')
      const selection=await evaluate(`(()=>{
        const field=document.querySelector('.slip [aria-label="Member key"]')
        return {
          start:field.selectionStart,end:field.selectionEnd,length:field.value.length,
          focused:document.activeElement===field
        }
      })()`)
      assert.deepEqual(selection,{start:0,end:slip.key.length,length:slip.key.length,focused:true},
        `${width}px clipboard failure selects the full key for manual copying`)
      assert.equal(await evaluate("window.__copied"),null,`${width}px failure never claims a clipboard write`)
      assert(await evaluate("document.querySelector('.slip textarea').getBoundingClientRect().width>0"))

      await evaluate(`navigator.clipboard.writeText=async text=>{window.__copied=text}
        document.querySelector('.slip .copy-key').click()`)
      await waitFor("document.querySelector('.slip textarea').hidden && document.querySelector('.slip [role=status]').textContent.includes('Copied')",'manual field hidden on retry')
      await evaluate("document.querySelector('.slip .dismiss').click()")
      await waitFor("!document.querySelector('.slip')",'dismissed key slip')

      const cabinet=await app.call('A','keys')
      const justin=cabinet.listeners.find(m=>m.name==='Justin')
      assert.ok(justin,'issued listener exists')
      await app.call('A','membership',{listener:justin.id,action:'add',week:1,history:'joined'})
      await evaluate("document.querySelector('#account').click()")
      await waitFor("Boolean(document.querySelector('#enter'))",'signed out after issuing')
      await evaluate("document.querySelector('#enter').click()")
      await waitFor("Boolean(document.querySelector('dialog[open] [name=key]'))",'listener sign-in dialog')
      await evaluate(`navigator.clipboard.readText=async()=>${JSON.stringify(slip.key+'\n')}
        document.querySelector('#pasteKey').click()`)
      await waitFor("document.querySelector('[name=key]').value.length>20",'issued key pasted')
      await evaluate("document.querySelector('dialog form').requestSubmit()")
      await waitFor("document.querySelector('#account')?.textContent==='Justin / Exit'",'listener signs in')
      await noOverflow('issued listener home')
      assert(await evaluate("!document.querySelector('#ownerToggle,#ownerActions')"))

      await evaluate("document.querySelector('#account').click()")
      await waitFor("Boolean(document.querySelector('#enter'))",'signed out after listener test')
      await evaluate("document.querySelector('#enter').click()")
      await waitFor("Boolean(document.querySelector('dialog[open] [name=key]'))",'owner sign-in dialog again')
      await evaluate(`document.querySelector('[name=key]').value='A'
        document.querySelector('dialog form').requestSubmit()`)
      await waitFor("document.querySelector('#account')?.textContent==='Listener A / Exit'",'owner signed in again')

      await ownerAction('cabinet')
      await waitFor(`[...document.querySelectorAll('.keycard')].some(card=>
        card.querySelector('h3')?.textContent==='Justin'&&
        [...card.querySelectorAll('button')].some(button=>button.textContent==='Reissue'))`,'Justin cabinet card')
      await evaluate(`(()=>{
        const card=[...document.querySelectorAll('.keycard')].find(card=>card.querySelector('h3')?.textContent==='Justin')
        ;[...card.querySelectorAll('button')].find(button=>button.textContent==='Reissue').click()
      })()`)
      await waitFor("document.querySelector('dialog[open] #fields strong')?.textContent.includes('Justin')",
        'reissue confirmation')
      await evaluate("document.querySelector('dialog form').requestSubmit()")
      await waitFor(`document.querySelector('.slip')?.textContent.includes('Replacement key')&&
        document.activeElement.matches('.slip .copy-key')`,'replacement key receives focus after the dialog closes')
      const replacement=await evaluate(`(()=>{
        const slip=document.querySelector('.slip')
        return {
          key:slip.querySelector('[aria-label="Member key"]')?.value,
          copyType:slip.querySelector('.copy-key')?.type
        }
      })()`)
      assert(await evaluate("document.querySelector('.slip textarea').getClientRects().length===0"))
      assert.match(await evaluate("document.querySelector('.slip .copy-key').textContent"),/Justin/)
      assert.ok(replacement.key&&replacement.key.length>=72&&replacement.key!==slip.key,
        `${width}px replacement slip carries a new private key`)
      assert.equal(replacement.copyType,'button',`${width}px replacement copy control is not a submit button`)
      await noOverflow('replacement key slip')
      await evaluate(`navigator.clipboard.writeText=async text=>{window.__copied=text}
        window.__copied=null
        document.querySelector('.slip .copy-key').click()`)
      await waitFor("document.querySelector('.slip [role=status]')?.textContent.includes('Copied')",'replacement copy confirmation')
      assert.equal(await evaluate("window.__copied"),replacement.key,`${width}px copies the exact replacement key`)
      await screenshot('replacement-key-slip')
      await evaluate("document.querySelector('.slip .dismiss').click()")
      await waitFor("!document.querySelector('.slip')",'dismissed replacement slip')

      await ownerAction('master')
      await waitFor("Boolean(document.querySelector('#copyMaster'))",'master key dialog')
      const master=await evaluate(`(()=>{
        const field=document.querySelector('#generatedMaster')
        return {
          key:field?.value,
          copyType:document.querySelector('#copyMaster')?.type,
          status:Boolean(document.querySelector('#masterStatus'))
        }
      })()`)
      assert.match(master.key,/^master-/)
      assert.equal(master.copyType,'button',`${width}px master copy control is not a submit button`)
      assert.equal(master.status,true,`${width}px master key dialog announces copy status`)
      await noOverflow('master key dialog')
      await evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
          writeText:async text=>{window.__copied=text},
          readText:async()=>window.__clipboardRead
        }})
        window.__copied=null
        document.querySelector('#copyMaster').click()`)
      await waitFor("document.querySelector('#masterStatus')?.textContent.includes('Copied')",'master copy confirmation')
      assert.equal(await evaluate("window.__copied"),master.key,`${width}px copies the exact master key`)
      assert.equal(await evaluate("document.querySelector('dialog').open"),true,
        `${width}px copying the master key does not submit the dialog`)
      assert.equal(await evaluate("document.querySelector('[role=alert]').textContent"),'',
        `${width}px copying the master key raises no form error`)

      await evaluate(`document.querySelector('dialog [name=confirm]').value=document.querySelector('#generatedMaster').value
        document.querySelector('dialog form').requestSubmit()`)
      await waitFor("!document.querySelector('dialog').open && document.querySelector('#membershipStatus')?.textContent.includes('Master key active')",
        'master key activation')

      await evaluate("document.querySelector('#account').click()")
      await waitFor("Boolean(document.querySelector('#enter'))",'signed out for recovery')
      await evaluate("document.querySelector('#enter').click()")
      await waitFor("Boolean(document.querySelector('#recover'))",'recover owner option')
      await evaluate("document.querySelector('#recover').click()")
      await waitFor("Boolean(document.querySelector('dialog[open] [name=master]'))",'owner recovery dialog')
      await evaluate(`document.querySelector('[name=master]').value=${JSON.stringify(master.key)}
        document.querySelector('dialog form').requestSubmit()`)
      await waitFor("Boolean(document.querySelector('.recovery #copyRecovered'))",'recovered owner key')
      const recovered=await evaluate(`(()=>{
        const field=document.querySelector('#recoveredKey')
        return {
          key:field?.value,
          copyType:document.querySelector('#copyRecovered')?.type,
          status:Boolean(document.querySelector('#recoveryStatus'))
        }
      })()`)
      assert.match(recovered.key,/^owner-/)
      assert.notEqual(recovered.key,'A',`${width}px recovery retires the old owner key`)
      assert.equal(recovered.copyType,'button',`${width}px recovery copy control is not a submit button`)
      assert.equal(recovered.status,true,`${width}px recovery card announces copy status`)
      await noOverflow('recovery key card')
      await evaluate("window.__copied=null; document.querySelector('#copyRecovered').click()")
      await waitFor("document.querySelector('#recoveryStatus')?.textContent.includes('Copied')",'recovery copy confirmation')
      assert.equal(await evaluate("window.__copied"),recovered.key,`${width}px copies the exact replacement owner key`)

      await evaluate("document.querySelector('#saved').click()")
      await waitFor("document.querySelector('#account')?.textContent==='Listener A / Exit' && Boolean(document.querySelector('#issue'))",
        'recovered key signs in')
      assert.equal(await evaluate("localStorage.clubKey"),recovered.key,
        `${width}px replacement key is stored after sign-in`)
      await noOverflow('recovered owner home')
    }finally{
      await browser.close()
      await app.close()
    }
  }
})

test('UX-03 club name and owner menu stay compact and accessible at both widths',
 {skip:skipWithoutChrome},async t=>{
  const app=await startAlbumClub()
  const b=await launchChrome()
  t.after(async()=>{await b.close();await app.close()})
  const {send,resize,waitFor,evaluate}=b
  const name='Staging • Three listeners'
  const club=await app.call('A','campaigns',{name,start:'2027-01-04',weeks:3,members:[1,2]})
  app.setCampaign(club.id)
  await app.call('A','pick',{week:1,title:'Blue Hour',artist:'The Kiso Trio'})
  await send('Page.enable')
  await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.clubKey='A'"})
  for(const width of [375,1280]){
    await resize(width,812,1,width,812)
    await send('Page.navigate',{url:app.origin+'/simple?club='+club.id})
    await waitFor("document.querySelector('#switch')?.value==='"+club.id+"'",'test club')
    const capture=async label=>{
      const dir=process.env.AUTH04_SCREENSHOT_DIR
      if(!dir)return
      mkdirSync(dir,{recursive:true})
      const shot=await send('Page.captureScreenshot',{format:'png'})
      writeFileSync(join(dir,label+'-'+width+'.png'),Buffer.from(shot.data,'base64'))
    }
    assert(await evaluate("document.querySelector('#ownerActions')?.hidden===true"))
    assert.equal(await evaluate("document.querySelector('.clubName').textContent"),name)
    assert(await evaluate("document.querySelector('#clubs').offsetHeight<110"))
    assert(await evaluate("document.querySelector('.clubName').scrollWidth<=document.querySelector('.clubName').clientWidth"))
    await capture('clubs')
    await evaluate("document.querySelector('#ownerToggle').click()")
    assert(await evaluate("document.querySelector('#ownerToggle').getAttribute('aria-expanded')==='true'"))
    assert(await evaluate("['manage','cabinet','issue','master','create'].every(id=>document.getElementById(id).offsetHeight>=44)"))
    assert(await evaluate("document.documentElement.scrollWidth===innerWidth"))
    await capture('owner')
    await evaluate("document.querySelector('#manage').focus()")
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'})
    assert(await evaluate("document.activeElement.id==='ownerToggle' && document.querySelector('#ownerActions').hidden"))
    await evaluate("const picker=document.querySelector('#switch');picker.value='1';picker.dispatchEvent(new Event('change'))")
    await waitFor("document.querySelector('#switch')?.value==='1'",'switch to original club')
  }
})

test('JOIN-01 duplicate issue warning routes existing names to reissue and allows namesakes',
 {skip:skipWithoutChrome},async()=>{
  const screenshots=process.env.JOIN01_SCREENSHOT_DIR
  if(screenshots)mkdirSync(screenshots,{recursive:true})
  for(const {width,height} of [{width:375,height:812},{width:1280,height:800}]){
    const app=await startAlbumClub()
    const river=await app.call('A','keys',{name:'River'})
    await app.call('A','membership',{listener:river.id,action:'add',week:1,history:'joined'})
    await app.call('A','pick',{week:1,title:'Blue Hour',artist:'The Kiso Trio'})
    await app.call(river.key,'review',{week:1,reaction:'Original room note'})
    const room=await app.call('A','campaigns',{name:'Night Room',start:'2027-04-05',weeks:8,members:[river.id]})
    app.setCampaign(room.id)
    await app.call('A','pick',{week:1,title:'Night Lines',artist:'Fictional Band'})
    await app.call(river.key,'review',{week:1,reaction:'Second room note'})
    const secondBefore=await app.call(river.key,'club')
    app.setCampaign(1)
    const originalBefore=await app.call(river.key,'club')
    const browser=await launchChrome()
    try{
      const {send,evaluate,waitFor,resize}=browser
      await send('Page.enable')
      await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.clubKey='A'"})
      if(width===375)await resize(width,height,1)
      else await send('Emulation.setDeviceMetricsOverride',
        {width,height,deviceScaleFactor:1,mobile:false,screenWidth:width,screenHeight:height})
      const noOverflow=async label=>{
        assert.equal(await evaluate('document.documentElement.scrollWidth===document.documentElement.clientWidth'),
          true,`${width}px ${label} has no horizontal overflow`)
      }
      const screenshot=async name=>{
        if(!screenshots)return
        const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})
        writeFileSync(join(screenshots,`${name}-${width}.png`),Buffer.from(shot.data,'base64'))
      }
      const typeName=value=>evaluate(`(()=>{
        const input=document.querySelector('[name=name]')
        input.value=${JSON.stringify(value)}
        input.dispatchEvent(new Event('input',{bubbles:true}))
      })()`)

      await send('Page.navigate',{url:app.origin+'/simple?club=1'})
      await waitFor("document.querySelector('#account')?.textContent==='Listener A / Exit' && Boolean(document.querySelector('#issue'))",'owner home')
      await evaluate("document.querySelector('#ownerToggle').click();document.querySelector('#issue').click()")
      await waitFor("Boolean(document.querySelector('dialog[open] [name=name]'))",'issue key dialog')
      const help=await evaluate("document.querySelector('#fields').textContent")
      assert.match(help,/Key Cabinet.*Reissue/i,`${width}px issue dialog points existing listeners to Key Cabinet`)
      assert.match(help,/no club access/i,`${width}px issue dialog explains a new listener starts outside clubs`)

      await typeName('  river  ')
      await waitFor("!document.querySelector('#issueMatch')?.hidden",'duplicate warning')
      const duplicate=await evaluate(`(()=>{
        const panel=document.querySelector('#issueMatch')
        return {
          text:panel.textContent,
          saveDisabled:document.querySelector('form .solid').disabled,
          checkboxVisible:panel.querySelector('[name=allowDuplicate]').getClientRects().length>0
        }
      })()`)
      assert.match(duplicate.text,/Listener #3/)
      assert.match(duplicate.text,/Key Cabinet → Reissue/)
      assert.equal(duplicate.saveDisabled,true,`${width}px unconfirmed duplicate cannot be saved`)
      assert.equal(duplicate.checkboxVisible,true,`${width}px namesake choice is visible`)
      await noOverflow('duplicate key warning')
      await screenshot('issue-duplicate-warning')

      await typeName('New Listener')
      await waitFor("document.querySelector('#issueMatch')?.hidden && !document.querySelector('form .solid').disabled",'unique name enabled')
      await typeName('River')
      await waitFor("!document.querySelector('#issueMatch')?.hidden",'duplicate warning again')
      await evaluate("document.querySelector('[name=allowDuplicate]').click()")
      await waitFor("!document.querySelector('form .solid').disabled",'confirmed namesake enabled')
      const namesakeCopy=await evaluate("document.querySelector('#issueMatch').textContent")
      assert.match(namesakeCopy,/separate listener identity/i)
      assert.match(namesakeCopy,/no copied clubs/i)
      await screenshot('issue-namesake-confirm')
      await evaluate("document.querySelector('dialog form').requestSubmit()")
      await waitFor("document.querySelector('.slip')?.textContent.includes('No club access')",'new namesake key slip')
      const namesakeSlip=await evaluate(`(()=>{
        const slip=document.querySelector('.slip')
        return {text:slip.textContent,key:slip.querySelector('[aria-label="Member key"]')?.value}
      })()`)
      assert.match(namesakeSlip.text,/Manage → Members/)
      assert.match(namesakeSlip.text,/New club/)
      assert.ok(namesakeSlip.key?.length>=72,`${width}px namesake receives a private key`)
      await noOverflow('namesake key slip')
      await screenshot('issue-namesake-slip')
      await evaluate("document.querySelector('.slip .dismiss').click()")
      await waitFor("!document.querySelector('.slip')",'dismissed namesake slip')

      const listeners=(await app.call('A','keys')).listeners
      const rivers=listeners.filter(m=>m.name==='River')
      assert.equal(rivers.length,2,`${width}px namesake is a separate identity`)
      assert.deepEqual(rivers.find(m=>m.id===river.id).clubs.map(c=>c.id).sort(),[1,room.id].sort())
      assert.deepEqual(rivers.find(m=>m.id!==river.id).clubs,[])

      await evaluate("document.querySelector('#ownerToggle').click();document.querySelector('#cabinet').click()")
      await waitFor("[...document.querySelectorAll('.keycard')].filter(card=>card.querySelector('h3')?.textContent==='River').length===2",
        'two River cabinet cards')
      const cabinetCopy=await evaluate("document.querySelector('main').textContent")
      assert.match(cabinetCopy,/Reissue.*same listener ID.*permissions.*history/i)
      await noOverflow('Key Cabinet with namesakes')
      await screenshot('issue-cabinet-namesakes')
      const opened=await evaluate(`(()=>{
        const card=[...document.querySelectorAll('.keycard')].find(card=>
          card.querySelector('h3')?.textContent==='River'&&card.querySelector('li'))
        const button=[...card.querySelectorAll('button')].find(button=>button.textContent==='Reissue')
        button.click()
        return true
      })()`)
      assert.equal(opened,true)
      await waitFor("document.querySelector('dialog[open] #fields')?.textContent.includes('Same listener ID')",'reissue confirmation')
      await evaluate("document.querySelector('dialog form').requestSubmit()")
      await waitFor("document.querySelector('.slip')?.textContent.includes('Replacement key')",'replacement key slip')
      const replacement=await evaluate(`(()=>{
        const slip=document.querySelector('.slip')
        return {text:slip.textContent,key:slip.querySelector('[aria-label="Member key"]')?.value}
      })()`)
      assert.ok(replacement.key&&replacement.key!==river.key)
      assert.match(replacement.text,/Same listener ID/)
      assert.match(replacement.text,/history/)
      await noOverflow('replacement key slip')
      await screenshot('issue-replacement-slip')

      const status=async(token,campaign)=>{
        const response=await fetch(app.origin+'/api/club',{headers:{Authorization:'Bearer '+token,'X-Campaign':String(campaign)}})
        return {status:response.status,view:response.ok?await response.json():null}
      }
      assert.equal((await status(river.key,1)).status,401,`${width}px reissue retires the old key in the first club`)
      assert.equal((await status(river.key,room.id)).status,401,`${width}px reissue retires the old key in the second club`)
      assert.deepEqual((await status(replacement.key,1)).view,originalBefore)
      assert.deepEqual((await status(replacement.key,room.id)).view,secondBefore)
    }finally{
      await browser.close()
      await app.close()
    }
  }
})
