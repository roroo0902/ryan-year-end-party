'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'gas','Index.html'),'utf8');
const app=html.match(/<script data-app>([\s\S]*?)<\/script>/)[1];
const transport=app.split('/* transport helpers:start */')[1].split('/* transport helpers:end */')[0];
const endpoint='https://script.google.com/macros/s/example/exec';
function harness(options={}) {
  const calls=[],timers=new Map(),cleared=[],aborts=[];let nextTimer=0;
  const window={PARTY_CONFIG:{webAppUrl:options.endpoint===undefined?endpoint:options.endpoint},
    fetch:async(url,init)=>{calls.push({url,init});return options.response===undefined?{ok:true,type:'cors',json:async()=>({ok:true,participants:[]})}:typeof options.response==='function'?options.response():options.response;},
    setTimeout(fn,ms){const id=++nextTimer;timers.set(id,{fn,ms});return id;},clearTimeout(id){cleared.push(id);timers.delete(id);},
    AbortController:class{constructor(){this.signal={};}abort(){aborts.push(true);}},
    crypto:options.crypto,scrollTo:options.scrollTo||(()=>{})
  };
  if(options.noAbort)delete window.AbortController;
  if(options.noFetch)delete window.fetch;
  if(options.google)window.google=options.google;
  const context=vm.createContext({window,Uint8Array});vm.runInContext(transport,context);
  return {context,window,calls,timers,cleared,aborts};
}
(async()=>{
  const normal=harness();
  assert.equal((await normal.context.callPartyApi('getParticipantOptions',[])).ok,true);
  const first=normal.calls[0];assert.equal(first.url,endpoint);assert.equal(first.init.method,'POST');assert.equal(first.init.headers['Content-Type'],'text/plain;charset=utf-8');
  for(const [key,value] of Object.entries({credentials:'omit',redirect:'follow',mode:'cors',cache:'no-store',referrerPolicy:'no-referrer'}))assert.equal(first.init[key],value);
  assert.deepEqual(JSON.parse(first.init.body),{action:'getParticipantOptions',args:[]});assert.equal(normal.timers.size,0);
  const secret='a'.repeat(64);await normal.context.callPartyApi('getRegistration',[secret]);assert.equal(normal.calls[1].url.includes(secret),false);assert.equal(JSON.parse(normal.calls[1].init.body).args[0],secret);
  const requestArgs=['G01','request-0123456789',3,{stay:'undecided'},'cfg'];
  await normal.context.callPartyApi('saveRegistration',requestArgs);assert.deepEqual(JSON.parse(normal.calls[2].init.body),{action:'saveRegistration',args:requestArgs});
  for(const action of ['adminSetupInvitations_','constructor','toString','doPost'])await assert.rejects(normal.context.callPartyApi(action,[]));
  await assert.rejects(normal.context.callPartyApi('saveRegistration',[]));assert.equal(normal.calls.length,3);
  for(const bad of ['', 'http://script.google.com/macros/s/example/exec','https://script.google.com.evil.invalid/macros/s/example/exec','https://script.google.com/macros/s/example/exec?authuser=0','https://evil.invalid/exec']){
    const h=harness({endpoint:bad});await assert.rejects(h.context.callPartyApi('getParticipantOptions',[]));assert.equal(h.calls.length,0);
  }
  const replies=[{ok:false,type:'cors',json:async()=>({ok:true})},{ok:true,type:'opaque',json:async()=>({ok:true})},{ok:true,type:'opaqueredirect',json:async()=>({ok:true})},{ok:true,type:'cors',json:async()=>{throw new SyntaxError('<html>Google login</html>');}}, {ok:true,type:'cors',json:async()=>null}, {ok:true,type:'cors',json:async()=>[]},{ok:true,type:'cors',json:async()=>({success:true})},{ok:true,type:'cors',json:async()=>({ok:'true'})}];
  for(const response of replies){const h=harness({response});await assert.rejects(h.context.callPartyApi('saveRegistration',requestArgs),/尚未確認|無法確認/);assert.equal(h.timers.size,0);}
  const network=harness({response:()=>Promise.reject(new Error('CORS/network'))});await assert.rejects(network.context.callPartyApi('saveRegistration',requestArgs),/保留本頁/);
  const serverError=harness({response:{ok:true,type:'cors',json:async()=>({ok:false,code:'CONFLICT',message:'reload'})}});assert.equal((await serverError.context.callPartyApi('saveRegistration',requestArgs)).code,'CONFLICT');
  for(const noAbort of [false,true]){const h=harness({noAbort,response:()=>new Promise(()=>{})});const pending=h.context.callPartyApi('saveRegistration',requestArgs);const timer=Array.from(h.timers.values())[0];assert.equal(timer.ms,60000);timer.fn();await assert.rejects(pending,/連線逾時，尚未確認/);assert.equal(h.timers.size,0);assert.equal(h.aborts.length,noAbort?0:1);}
  const legacyCalls=[];function runner(success,failure){return {withSuccessHandler(fn){return runner(fn,failure);},withFailureHandler(fn){return runner(success,fn);},getParticipantOptions(){legacyCalls.push('getParticipantOptions');success({ok:true,participants:[]});}};}
  const legacy=harness({google:{script:{run:runner()}}});assert.equal((await legacy.context.callPartyApi('getParticipantOptions',[])).ok,true);assert.equal(legacy.calls.length,0);assert.equal(legacyCalls.length,1);
  const compat=harness({crypto:{getRandomValues(bytes){bytes.forEach((_,i)=>bytes[i]=i);return bytes;}}});assert.equal(compat.context.partyRequestId(),'000102030405060708090a0b0c0d0e0f');
  assert.throws(()=>harness().context.partyRequestId(),/瀏覽器/);
  const parent={children:['old'],get firstChild(){return this.children[0];},removeChild(){this.children.shift();},appendChild(node){this.children.push(node);}};compat.context.replaceContents(parent,'one','two');assert.deepEqual(parent.children,['one','two']);
  const scrollCalls=[];const scroll=harness({scrollTo(...args){if(typeof args[0]==='object')throw new TypeError('unsupported options');scrollCalls.push(args);}});scroll.context.scrollPartyTop();assert.deepEqual(scrollCalls,[[0,0]]);
  console.log('Transport checks passed: CORS-safe POST without credentials, endpoint/action validation, strict readable envelopes, errors/timeouts, GAS legacy and browser API fallbacks.');
})().catch(error=>{console.error(error);process.exitCode=1;});
