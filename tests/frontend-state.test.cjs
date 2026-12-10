'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(path.join(__dirname,'..','gas','Index.html'),'utf8');
const app = html.match(/<script data-app>([\s\S]*?)<\/script>/)[1];
const staticApp=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8').match(/<script data-app>([\s\S]*?)<\/script>/)[1];

function harness(options={}) {
  const elements = new Map(), calls = [], prompts = [], windowEvents = {}, timers = new Map(), scrollCalls=[];
  let confirmation = false, serial = 0;
  let nextTimer=0;
  const radios = {stay:['yes','no','undecided'].map(value=>({value,checked:value==='undecided'})),hotpot:['yes','no','undecided'].map(value=>({value,checked:value==='undecided'}))};
  function element(tag='div', id='') {
    const attrs={}, node={tagName:tag.toUpperCase(),children:[],events:{},value:'',textContent:'',hidden:false,disabled:false,style:{},
      classList:{toggle(){}},
      append(...children){this.children.push(...children);},
      appendChild(child){this.children.push(child);return child;},
      removeChild(child){const index=this.children.indexOf(child);if(index>=0)this.children.splice(index,1);return child;},
      get firstChild(){return this.children[0]||null;},
      replaceChildren(...children){this.children=children;},
      addEventListener(name, fn){this.events[name]=fn;},
      hasAttribute(name){return Object.hasOwn(attrs,name);},
      setAttribute(name,value){attrs[name]=value;},
      removeAttribute(name){delete attrs[name];},
      focus(){this.focused=true;},
      querySelector(selector){return get((this.id||tag)+'::'+selector);},
      querySelectorAll(selector){const matches=[];function walk(parent){for(const child of parent.children){if(child.tagName==='INPUT'&&selector==='input[type="checkbox"]'&&child.type==='checkbox')matches.push(child);walk(child);}}walk(this);return matches;},
      reset(){Object.values(radios).forEach(group=>group.forEach(r=>r.checked=r.value==='undecided'));for(const k of ['stay-adults','bed-needs','guests','diet','contact','notes','hotpot-servings'])get(k).value='';for(const k of ['stay-children','stay-infants','cribs','hotpot-rice','hotpot-noodles','hotpot-beef','hotpot-pork'])get(k).value='0';}
    };
    if(options.noReplaceChildren)delete node.replaceChildren;
    let currentId=id;
    Object.defineProperty(node,'id',{get(){return currentId;},set(value){currentId=value;elements.set(value,node);}});
    if(id)elements.set(id,node);
    return node;
  }
  function get(id){return elements.get(id)||element('div',id);}
  for(const id of html.matchAll(/id="([^"]+)"/g))get(id[1]);
  get('bootstrap').textContent='{"token":""}';
  get('registration-form').reset();
  function runner(success,failure) {
    const result={withSuccessHandler(fn){return runner(fn,failure);},withFailureHandler(fn){return runner(success,fn);}};
    for(const method of ['getParticipantOptions','getRegistration','saveRegistration'])result[method]=function(...args){calls.push({method,args,resolve:success,reject:failure});};
    return result;
  }
  const google={script:{run:runner()}};
  const random={randomUUID(){return 'request-'+(++serial);},getRandomValues(bytes){const current=++serial;bytes.forEach((_,index)=>bytes[index]=(current+index)%256);return bytes;}};
  if(options.noRandomUuid)delete random.randomUUID;
  const window={crypto:random,location:{href:options.url||'https://example.org/party/'},
    scrollTo(...args){if(options.oldScroll&&typeof args[0]==='object')throw new TypeError('unsupported');scrollCalls.push(args);},
    confirm(message){prompts.push(message);return confirmation;},addEventListener(name,fn){windowEvents[name]=fn;},
    setTimeout(fn,ms){const id=++nextTimer;timers.set(id,{fn,ms});return id;},clearTimeout(id){timers.delete(id);}
  };
  if(options.static){
    window.PARTY_CONFIG={webAppUrl:'https://script.google.com/macros/s/example/exec'};
    window.fetch=(url,init)=>new Promise((resolve,reject)=>{const body=JSON.parse(init.body);calls.push({method:body.action,args:body.args,url,init,resolve(value){resolve({ok:true,type:'cors',json:async()=>value});},resolveResponse:resolve,reject});});
  }else window.google=google;
  const document={getElementById:get,createElement:element,
    querySelectorAll(selector){const match=selector.match(/input\[name="([^"]+)"\]/);return match?(radios[match[1]]||[]):[];},
    querySelector(selector){const match=selector.match(/input\[name="([^"]+)"\]:checked/);return match?(radios[match[1]]||[]).find(r=>r.checked)||null:null;}
  };
  const globals={window,document,crypto:window.crypto,URL,URLSearchParams,Date,Uint8Array};if(!options.static)globals.google=google;
  vm.runInContext(options.static?staticApp:app,vm.createContext(globals));
  return {get,calls,prompts,radios,scrollCalls,timers,expireFetch(){for(const timer of Array.from(timers.values()))timer.fn();},confirm(value){confirmation=value;},event(id,name){const handler=get(id).events[name];assert.ok(handler,id+' '+name+' handler');handler({preventDefault(){}});},next(method){const call=calls.shift();assert.equal(call&&call.method,method);return call;}};
}
const options={ok:true,participants:[{id:'G01',name:'測試甲'},{id:'G02',name:'測試乙'}]};
const config={title:'測試回填',hotelName:'',activityDate:'',checkinDate:'',checkoutDate:'',deadline:'',open:true,notice:'待確認',meals:[],version:'configuration-v1'};
const hotpotConfig={enabled:true,title:'鍋物點餐測試',date:'',note:'只填本組餐份',broths:[{id:'spicy',label:'麻辣鍋'},{id:'pickled',label:'酸菜白肉鍋'},{id:'tomato',label:'田野番茄鍋'},{id:'kombu',label:'昆布鍋'}],staples:[{id:'rice',label:'白飯'},{id:'noodles',label:'冬粉'}],meats:[{id:'beef',label:'小肥牛'},{id:'pork',label:'梅花豬'}]};
function record(id,version=0,registration=null,configChanges={}){return {ok:true,group:{id,name:id==='G01'?'測試甲':'測試乙',originalLabel:'2',originalCount:2,cribRequested:0,roomId:'R01',roomMembers:['測試甲','測試乙']},config:{...config,...configChanges},version,registration};}
async function flush(){for(let i=0;i<15;i++)await Promise.resolve();}
async function openPerson(h,id,version=0,payload=null,configChanges={}){h.get('participant-select').value=id;h.event('participant-select','change');assert.equal(h.get('participant-start').disabled,false);h.event('access-form','submit');const call=h.next('getRegistration');assert.equal(call.args[0],id);call.resolve(record(id,version,payload,configChanges));await flush();}

(async()=>{
  const eventPage=harness({static:true});
  const publicEvent={hotelName:'測試溫泉會館',activityDate:'2032-02-03'};
  eventPage.next('getParticipantOptions').resolve({...options,event:publicEvent});await flush();
  assert.equal(eventPage.get('hero-hotel').textContent,'測試溫泉會館');
  assert.equal(eventPage.get('activity-date-info').textContent,'2032/02/03');
  await openPerson(eventPage,'G01',0,null,publicEvent);
  assert.equal(eventPage.get('checkin-info').textContent,'待確認');
  assert.equal(eventPage.get('checkout-info').textContent,'待確認');
  assert.equal(eventPage.get('activity-date-info').textContent,'2032/02/03');
  assert.equal(eventPage.get('meals-section').hidden,true);
  eventPage.event('change-participant','click');
  assert.equal(eventPage.get('hero-hotel').textContent,'測試溫泉會館');
  assert.equal(eventPage.get('activity-date-info').textContent,'2032/02/03');
  eventPage.next('getParticipantOptions').resolve({...options,event:publicEvent});await flush();
  await openPerson(eventPage,'G02',0,null,{...publicEvent,activityDate:'',checkinDate:'2032-02-04',checkoutDate:'2032-02-05'});
  assert.equal(eventPage.get('activity-date-info').textContent,'日期待確認');
  assert.equal(eventPage.get('checkin-info').textContent,'2032-02-04');
  assert.equal(eventPage.get('checkout-info').textContent,'2032-02-05');

  const h=harness();
  assert.equal(h.get('participant-select').disabled,true);
  h.next('getParticipantOptions').resolve(options);await flush();
  assert.equal(h.get('participant-select').disabled,false);
  assert.deepEqual(h.get('participant-select').children.map(o=>o.value),['','G01','G02']);
  await openPerson(h,'G01',3,{stay:'undecided',adults:null,children:null,infants:null,cribs:null,bedNeeds:'',guests:'',diet:'',contact:'',notes:'甲先前的內容',meals:[]});
  assert.equal(h.get('group-name').textContent,'測試甲');
  assert.equal(h.get('notes').value,'甲先前的內容');
  h.get('notes').value='甲尚未送出的內容';h.event('registration-form','input');
  h.confirm(false);h.event('change-participant','click');
  assert.equal(h.get('notes').value,'甲尚未送出的內容');
  assert.equal(h.calls.length,0);
  h.confirm(true);h.event('change-participant','click');
  h.next('getParticipantOptions').resolve(options);await flush();
  assert.equal(h.get('notes').value,'');
  assert.equal(h.get('review-summary').children.length,0);
  assert.equal(h.get('group-name').textContent,'');
  await openPerson(h,'G02',7);
  assert.equal(h.get('notes').value,'');
  assert.equal(h.get('group-name').textContent,'測試乙');
  h.get('notes').value='乙的新內容';h.event('registration-form','input');
  h.event('registration-form','submit');h.event('save-button','click');
  const save=h.next('saveRegistration');
  assert.equal(save.args[0],'G02');assert.equal(save.args[2],7);assert.equal(save.args[3].notes,'乙的新內容');assert.equal(save.args[4],'configuration-v1');
  assert.equal(h.get('change-participant').disabled,true);
  h.event('change-participant','click');assert.equal(h.calls.length,0);assert.equal(h.get('group-name').textContent,'測試乙');
  save.reject(new Error('connection failed'));await flush();
  assert.equal(h.get('change-participant').disabled,false);
  assert.equal(h.get('notes').value,'乙的新內容');
  h.event('save-button','click');const retry=h.next('saveRegistration');
  assert.equal(retry.args[1],save.args[1]);assert.equal(retry.args[0],'G02');
  retry.resolve({ok:true,version:8,updatedAt:'2026-12-10T00:00:00Z',registration:save.args[3]});await flush();
  assert.equal(h.get('success-state').hidden,false);
  h.event('change-participant','click');h.next('getParticipantOptions').resolve(options);await flush();
  await openPerson(h,'G01',4);
  h.event('registration-form','submit');h.event('save-button','click');const nextSave=h.next('saveRegistration');
  assert.equal(nextSave.args[0],'G01');assert.equal(nextSave.args[2],4);assert.notEqual(nextSave.args[1],save.args[1]);assert.equal(nextSave.args[3].notes,'');

  const hp=harness();hp.next('getParticipantOptions').resolve(options);await flush();
  await openPerson(hp,'G01',0,null,{hotpot:hotpotConfig});
  assert.equal(hp.get('hotpot-section').hidden,false);
  assert.equal(hp.radios.hotpot.find(r=>r.checked).value,'undecided');
  assert.equal(hp.get('hotpot-servings').value,'');
  assert.equal(hp.get('meals-section').hidden,true);
  assert.equal(hp.get('hotpot-section-number').textContent,'02');
  assert.match(hp.get('hotpot-room-label').textContent,/暫編房間：R01/);
  assert.match(hp.get('hotpot-room-members').textContent,/測試甲、測試乙/);
  assert.match(hp.get('hotpot-room-reminder').textContent,/同房共用一鍋/);
  hp.radios.hotpot.forEach(r=>r.checked=r.value==='yes');hp.event('registration-form','change');
  hp.event('registration-form','submit');assert.match(hp.get('form-error').textContent,/鍋物餐份數/);
  hp.get('hotpot-servings').value='3';hp.get('hotpot-rice').value='1';hp.get('hotpot-noodles').value='2';hp.get('hotpot-beef').value='2';hp.get('hotpot-pork').value='1';
  const brothChoices=hp.get('hotpot-broth-options').querySelectorAll('input[type="checkbox"]');
  brothChoices.find(input=>input.value==='spicy').checked=true;
  hp.event('registration-form','submit');assert.match(hp.get('form-error').textContent,/兩種不同/);
  brothChoices.find(input=>input.value==='kombu').checked=true;hp.event('registration-form','change');
  assert.equal(brothChoices.find(input=>input.value==='tomato').disabled,true);
  hp.event('registration-form','submit');assert.equal(hp.get('form-error').hidden,true);
  hp.event('save-button','click');const hpSave=hp.next('saveRegistration');
  assert.equal(hpSave.args[3].hotpot.servings,3);
  assert.deepEqual(Array.from(hpSave.args[3].hotpot.broths),['kombu','spicy']);
  assert.equal(hpSave.args[3].hotpot.rice+hpSave.args[3].hotpot.noodles,3);
  assert.equal(hpSave.args[3].hotpot.beef+hpSave.args[3].hotpot.pork,3);
  assert.equal(hpSave.args[0],'G01');
  hpSave.resolve({ok:true,version:1,updatedAt:'2026-12-10T01:00:00Z',registration:hpSave.args[3]});await flush();
  const summaryText=hp.get('success-summary').children.map(row=>row.children.map(child=>child.textContent).join(':')).join('\n');
  assert.match(summaryText,/本組需要 3 份/);assert.match(summaryText,/昆布鍋＋麻辣鍋/);assert.match(summaryText,/白飯 1 份／冬粉 2 份/);assert.match(summaryText,/小肥牛 2 份／梅花豬 1 份/);
  hp.event('edit-button','click');hp.radios.hotpot.forEach(r=>r.checked=r.value==='no');hp.event('registration-form','change');
  hp.event('registration-form','submit');hp.event('save-button','click');const hpNo=hp.next('saveRegistration');
  for(const key of ['servings','rice','noodles','beef','pork'])assert.equal(hpNo.args[3].hotpot[key],0);
  assert.equal(hpNo.args[3].hotpot.broths.length,0);
  hpNo.resolve({ok:true,version:2,updatedAt:'2026-12-10T01:01:00Z',registration:hpNo.args[3]});await flush();
  hp.event('edit-button','click');hp.radios.hotpot.forEach(r=>r.checked=r.value==='undecided');hp.event('registration-form','change');
  hp.event('registration-form','submit');hp.event('save-button','click');const hpPending=hp.next('saveRegistration');
  for(const key of ['servings','rice','noodles','beef','pork'])assert.equal(hpPending.args[3].hotpot[key],null);
  hpPending.resolve({ok:true,version:3,updatedAt:'2026-12-10T01:02:00Z',registration:hpPending.args[3]});await flush();
  hp.event('change-participant','click');hp.next('getParticipantOptions').resolve(options);await flush();
  await openPerson(hp,'G02',0,null,{hotpot:hotpotConfig});
  assert.equal(hp.radios.hotpot.find(r=>r.checked).value,'undecided');assert.equal(hp.get('hotpot-servings').value,'');
  assert.equal(hp.get('hotpot-broth-options').querySelectorAll('input[type="checkbox"]').some(input=>input.checked),false);

  const disabled=harness();disabled.next('getParticipantOptions').resolve(options);await flush();
  await openPerson(disabled,'G01',1,hpSave.args[3],{hotpot:{...hotpotConfig,enabled:false}});
  assert.equal(disabled.get('hotpot-section').hidden,true);
  disabled.event('registration-form','submit');
  assert.match(disabled.get('review-summary').children.map(row=>row.children.map(child=>child.textContent).join(':')).join('\n'),/保留先前回覆/);
  disabled.event('save-button','click');const disabledSave=disabled.next('saveRegistration');
  assert.equal(Object.hasOwn(disabledSave.args[3],'hotpot'),false);

  const web=harness({static:true,noRandomUuid:true,noReplaceChildren:true,oldScroll:true});
  const webOptions=web.next('getParticipantOptions');assert.equal(webOptions.init.credentials,'omit');assert.equal(webOptions.init.headers['Content-Type'],'text/plain;charset=utf-8');webOptions.resolve(options);await flush();
  await openPerson(web,'G01',0,null,{hotpot:hotpotConfig});
  assert.equal(web.get('group-name').textContent,'測試甲');assert.ok(web.scrollCalls.some(args=>args.length===2&&args[0]===0&&args[1]===0));
  web.get('notes').value='保留這份尚未確認的草稿';web.event('registration-form','input');web.event('registration-form','submit');web.event('save-button','click');
  const htmlFailure=web.next('saveRegistration');assert.match(htmlFailure.args[1],/^[a-f0-9]{32}$/);assert.equal(htmlFailure.args[3].notes,'保留這份尚未確認的草稿');
  htmlFailure.resolveResponse({ok:true,type:'cors',json:async()=>{throw new SyntaxError('Google HTML is not JSON');}});await flush();
  assert.equal(web.get('saving-overlay').hidden,true);assert.equal(web.get('success-state').hidden,true);assert.equal(web.get('notes').value,'保留這份尚未確認的草稿');assert.match(web.get('save-error').textContent,/無法確認/);
  web.event('save-button','click');const timedOut=web.next('saveRegistration');assert.equal(timedOut.args[1],htmlFailure.args[1]);assert.equal(timedOut.args[2],htmlFailure.args[2]);
  web.expireFetch();await flush();assert.match(web.get('save-error').textContent,/逾時，尚未確認/);assert.equal(web.get('notes').value,'保留這份尚未確認的草稿');
  timedOut.resolve({ok:true,version:1,updatedAt:'2026-12-10T03:00:00Z',registration:timedOut.args[3]});await flush();assert.equal(web.get('success-state').hidden,true);
  web.event('save-button','click');const retried=web.next('saveRegistration');assert.equal(retried.args[1],htmlFailure.args[1]);retried.resolve({ok:true,version:1,updatedAt:'2026-12-10T03:00:00Z',registration:retried.args[3]});await flush();assert.equal(web.get('success-state').hidden,false);assert.equal(web.timers.size,0);
  const legacyToken='a'.repeat(64);for(const suffix of ['#token='+legacyToken,'#invite='+legacyToken,'?invite='+legacyToken]){const deepLink=harness({static:true,url:'https://example.org/party/'+suffix});const selected=deepLink.next('getRegistration');assert.equal(selected.args[0],legacyToken);assert.equal(selected.url.includes(legacyToken),false);}
  console.log('Form state checks passed: GAS and static/no-google entry, name and hotpot flows, browser fallbacks, HTML/timeout draft preservation, late-response rejection and same-request retry.');
})().catch(error=>{console.error(error);process.exitCode=1;});
