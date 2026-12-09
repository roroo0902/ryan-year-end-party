'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(path.join(__dirname,'..','gas','Index.html'),'utf8');
const app = html.match(/<script data-app>([\s\S]*?)<\/script>/)[1];

function harness() {
  const elements = new Map(), calls = [], prompts = [], windowEvents = {};
  let confirmation = false, serial = 0;
  const radios = {stay:['yes','no','undecided'].map(value=>({value,checked:value==='undecided'}))};
  function element(tag='div', id='') {
    const attrs={}, node={tagName:tag.toUpperCase(),children:[],events:{},value:'',textContent:'',hidden:false,disabled:false,style:{},
      classList:{toggle(){}},
      append(...children){this.children.push(...children);},
      replaceChildren(...children){this.children=children;},
      addEventListener(name, fn){this.events[name]=fn;},
      hasAttribute(name){return Object.hasOwn(attrs,name);},
      setAttribute(name,value){attrs[name]=value;},
      removeAttribute(name){delete attrs[name];},
      focus(){this.focused=true;},
      querySelector(selector){return get((this.id||tag)+'::'+selector);},
      reset(){radios.stay.forEach(r=>r.checked=r.value==='undecided');for(const k of ['stay-adults','bed-needs','guests','diet','contact','notes'])get(k).value='';for(const k of ['stay-children','stay-infants','cribs'])get(k).value='0';}
    };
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
  const window={google,crypto:{randomUUID(){return 'request-'+(++serial);}},scrollTo(){},confirm(message){prompts.push(message);return confirmation;},addEventListener(name,fn){windowEvents[name]=fn;}};
  const document={getElementById:get,createElement:element,
    querySelectorAll(selector){const match=selector.match(/input\[name="([^"]+)"\]/);return match?(radios[match[1]]||[]):[];},
    querySelector(selector){const match=selector.match(/input\[name="([^"]+)"\]:checked/);return match?(radios[match[1]]||[]).find(r=>r.checked)||null:null;}
  };
  vm.runInContext(app,vm.createContext({window,document,google,crypto:window.crypto,URL,URLSearchParams,Date,Uint8Array}));
  return {get,calls,prompts,radios,confirm(value){confirmation=value;},event(id,name){const handler=get(id).events[name];assert.ok(handler,id+' '+name+' handler');handler({preventDefault(){}});},next(method){const call=calls.shift();assert.equal(call&&call.method,method);return call;}};
}
const options={ok:true,participants:[{id:'G01',name:'測試甲'},{id:'G02',name:'測試乙'}]};
const config={title:'測試回填',hotelName:'',checkinDate:'',checkoutDate:'',deadline:'',open:true,notice:'待確認',meals:[],version:'configuration-v1'};
function record(id,version=0,registration=null){return {ok:true,group:{id,name:id==='G01'?'測試甲':'測試乙',originalLabel:'2',originalCount:2,cribRequested:0},config,version,registration};}
async function flush(){await Promise.resolve();await Promise.resolve();await Promise.resolve();}
async function openPerson(h,id,version=0,payload=null){h.get('participant-select').value=id;h.event('participant-select','change');assert.equal(h.get('participant-start').disabled,false);h.event('access-form','submit');const call=h.next('getRegistration');assert.equal(call.args[0],id);call.resolve(record(id,version,payload));await flush();}

(async()=>{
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
  console.log('Form state checks passed: name options, switching and cancellation, cleared fields/version/request, per-person save, in-flight switch block and retry identity.');
})().catch(error=>{console.error(error);process.exitCode=1;});
