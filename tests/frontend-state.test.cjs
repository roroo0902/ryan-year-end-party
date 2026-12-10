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
  const radios=Object.fromEntries(['stay','hotpot','driving','child-attendance','supply-needs'].map(name=>[name,['yes','no','undecided'].map(value=>({value,checked:value==='undecided',events:{},addEventListener(event,fn){this.events[event]=fn;}}))]));
  radios['bed-needs-choice']=['一大床','兩中床','都可以','other'].map(value=>({value,checked:false,events:{},addEventListener(event,fn){this.events[event]=fn;}}));
  function element(tag='div', id='') {
    const attrs={}, node={tagName:tag.toUpperCase(),children:[],events:{},value:'',textContent:'',hidden:false,disabled:false,style:{},
      classList:{toggle(){}},
      append(...children){children.forEach(child=>this.appendChild(child));},
      appendChild(child){if(child.parentNode)child.parentNode.removeChild(child);this.children.push(child);child.parentNode=this;return child;},
      removeChild(child){const index=this.children.indexOf(child);if(index>=0)this.children.splice(index,1);child.parentNode=null;return child;},
      get firstChild(){return this.children[0]||null;},
      replaceChildren(...children){this.children.forEach(child=>child.parentNode=null);this.children=[];this.append(...children);},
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
    let currentName='';Object.defineProperty(node,'name',{get(){return currentName;},set(value){currentName=value;if(node.type==='radio'){if(!radios[value])radios[value]=[];radios[value].push(node);}}});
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
  const receivedWarning={ok:false,code:'VERIFY',message:'回覆已收到，但顯示資料尚未核對完成，請保留畫面並重試。'};
  for(const scenario of [
    {static:true,match:true},{static:false,match:true},
    {static:true,version:4},{static:true,version:6},{static:true,otherGroup:true},
    {static:true,missing:true},{static:true,unreachable:true},{static:true,beforeSave:true}
  ]){
    const h=harness({static:scenario.static});
    h.next('getParticipantOptions').resolve(options);await flush();
    await openPerson(h,'G01',4);
    h.get('notes').value='測試以伺服器已儲存內容為準';
    h.event('registration-form','input');h.event('registration-form','submit');h.event('save-button','click');
    const submitted=h.next('saveRegistration');
    const failedBefore=String('資料核對尚未完成，請保留畫面並重試。');
    submitted.resolve(scenario.beforeSave?{ok:false,code:'VERIFY',message:failedBefore}:receivedWarning);
    await flush();
    if(scenario.beforeSave){
      assert.equal(h.get('success-state').hidden,true);
      assert.equal(h.get('save-error').textContent,failedBefore);
    }else{
      const check=h.next('getRegistration');
      assert.equal(check.args[0],'G01');
      if(scenario.unreachable)check.reject(new Error('temporary read error'));
      else check.resolve(record(scenario.otherGroup?'G02':'G01',scenario.version??5,scenario.missing?null:{...submitted.args[3],notes:'伺服器確認的回覆'}));
      await flush();
      assert.equal(h.get('success-state').hidden,!scenario.match);
      assert.equal(h.get('save-error').hidden,Boolean(scenario.match));
      if(scenario.match){
        assert.match(h.get('success-summary').children.map(x=>x.children[1].textContent).join(' '),/伺服器確認的回覆/);
      }else{
        assert.equal(h.get('reload-latest').hidden,false);
        assert.equal(h.get('save-button').hidden,true);
        assert.doesNotMatch(h.get('save-error').textContent,/請保留畫面並重試/);
      }
    }
    assert.equal(h.calls.length,0,'must not submit a second time to confirm');
  }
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

  const travel=harness();travel.next('getParticipantOptions').resolve(options);await flush();await openPerson(travel,'G01');
  function choose(h,name,value){h.radios[name].forEach(r=>r.checked=r.value===value);const selected=h.radios[name].find(r=>r.checked);if(selected.events&&selected.events.change)selected.events.change();h.event('registration-form','change');}
  function summary(h,target='review-summary'){return h.get(target).children.map(row=>row.children.map(child=>child.textContent).join(':')).join('\n');}
  assert.equal(travel.get('vehicle-details').hidden,true);assert.equal(travel.get('child-supplies').hidden,true);
  choose(travel,'driving','yes');assert.equal(travel.get('vehicle-details').hidden,false);assert.equal(travel.get('vehicle-plate-0').required,true);
  travel.event('registration-form','submit');assert.match(travel.get('form-error').textContent,/車牌號碼/);
  travel.get('plates-pending').checked=true;travel.event('registration-form','change');assert.equal(travel.get('vehicle-plate-0').required,false);
  travel.event('registration-form','submit');assert.equal(travel.get('form-error').hidden,true);assert.match(summary(travel),/車號待補/);travel.event('back-button','click');
  travel.get('plates-pending').checked=false;travel.get('vehicle-plate-0').value=' ａｂｃ－１２３４ ';travel.event('add-vehicle','click');travel.get('vehicle-plate-1').value='abc-1234';travel.event('add-vehicle','click');travel.get('vehicle-plate-2').value='XYZ-9876';
  choose(travel,'stay','yes');travel.get('stay-adults').value='2';travel.get('stay-children').value='0';travel.event('registration-form','input');assert.equal(travel.get('child-supplies').hidden,true);
  travel.get('stay-infants').value='1';travel.event('registration-form','input');assert.equal(travel.get('child-supplies').hidden,false);assert.equal(travel.radios['child-attendance'].find(r=>r.checked).value,'yes');assert.equal(travel.radios['child-attendance'].every(r=>r.disabled),true);assert.equal(travel.get('guests').required,false);assert.equal(travel.get('child-age-infants-0').required,true);
  travel.event('registration-form','submit');assert.match(travel.get('form-error').textContent,/月齡/);travel.get('guests').value='同行補充';travel.get('child-age-infants-0').value='8';
  choose(travel,'supply-needs','yes');travel.event('registration-form','submit');assert.match(travel.get('form-error').textContent,/勾選需要的用品/);
  travel.get('supply-check-sterilizers').checked=true;travel.get('supply-sterilizers').value='2';travel.get('supply-check-cribs').checked=true;travel.get('cribs').value='1';travel.event('registration-form','change');assert.equal(travel.get('supply-quantity-sterilizers').hidden,false);assert.equal(travel.get('supply-sterilizers').required,true);
  travel.event('registration-form','submit');assert.equal(travel.get('form-error').hidden,true);assert.match(summary(travel),/ABC-1234、XYZ-9876/);assert.match(summary(travel),/奶瓶消毒鍋 2 台/);assert.match(summary(travel),/嬰兒床 1 張/);
  travel.event('save-button','click');const transportSave=travel.next('saveRegistration');assert.deepEqual(Array.from(transportSave.args[3].transport.plates),['ABC-1234','XYZ-9876']);assert.equal(transportSave.args[3].childSupplies.attendance,'yes');assert.equal(transportSave.args[3].childSupplies.sterilizers,2);assert.equal(transportSave.args[3].cribs,1);
  transportSave.resolve({ok:true,version:1,updatedAt:'2026-12-10T03:00:00Z',registration:transportSave.args[3]});await flush();assert.match(summary(travel,'success-summary'),/ABC-1234、XYZ-9876/);assert.match(summary(travel,'success-summary'),/奶瓶消毒鍋 2 台/);
  travel.event('edit-button','click');choose(travel,'supply-needs','no');assert.equal(travel.get('supply-options').hidden,true);assert.equal(travel.get('supply-sterilizers').disabled,true);choose(travel,'driving','no');assert.equal(travel.get('vehicle-details').hidden,true);
  travel.event('registration-form','submit');travel.event('save-button','click');const cleared=travel.next('saveRegistration');assert.equal(cleared.args[3].transport.plates.length,0);assert.equal(cleared.args[3].transport.platesPending,false);assert.equal(cleared.args[3].childSupplies.sterilizers,0);assert.equal(cleared.args[3].cribs,0);assert.equal(cleared.args[3].childSupplies.needs,'no');
  cleared.resolve({ok:true,version:2,updatedAt:'2026-12-10T03:01:00Z',registration:cleared.args[3]});await flush();travel.event('edit-button','click');choose(travel,'stay','no');choose(travel,'child-attendance','no');assert.equal(travel.get('child-supplies').hidden,true);assert.equal(travel.get('guests').required,false);
  choose(travel,'child-attendance','yes');choose(travel,'supply-needs','yes');assert.equal(travel.get('child-supplies').hidden,false);assert.equal(travel.get('supply-card-cribs').hidden,true);travel.get('supply-check-highChairs').checked=true;travel.get('supply-highChairs').value='1';travel.event('registration-form','change');travel.event('registration-form','submit');travel.event('save-button','click');const noStayChild=travel.next('saveRegistration');assert.equal(noStayChild.args[3].stay,'no');assert.equal(noStayChild.args[3].cribs,0);assert.equal(noStayChild.args[3].childSupplies.highChairs,1);
  noStayChild.resolve({ok:true,version:3,updatedAt:'2026-12-10T03:02:00Z',registration:noStayChild.args[3]});await flush();travel.event('change-participant','click');travel.next('getParticipantOptions').resolve(options);await flush();await openPerson(travel,'G02');assert.equal(travel.get('vehicle-plate-0').value,'');assert.equal(travel.get('plates-pending').checked,false);assert.equal(travel.get('child-supplies').hidden,true);assert.equal(travel.get('supply-check-highChairs').checked,false);
  choose(travel,'driving','yes');for(let i=0;i<4;i++)travel.event('add-vehicle','click');assert.equal(travel.get('vehicle-rows').children.length,5);assert.equal(travel.get('add-vehicle').disabled,true);travel.get('vehicle-rows').children[2].children[1].events.click();assert.equal(travel.get('vehicle-rows').children.length,4);assert.equal(travel.get('add-vehicle').disabled,false);

  const legacyCrib=harness();legacyCrib.next('getParticipantOptions').resolve(options);await flush();await openPerson(legacyCrib,'G01',2,{stay:'yes',adults:2,children:0,infants:1,cribs:1,bedNeeds:'',guests:'嬰兒 8 個月',diet:'原餐食需求',contact:'',notes:'',meals:[]});assert.equal(legacyCrib.get('legacy-age-note').hidden,false);assert.equal(legacyCrib.get('child-age-infants-0').value,'');legacyCrib.get('child-age-infants-0').value='8';assert.equal(legacyCrib.get('supply-check-cribs').checked,true);assert.equal(legacyCrib.get('cribs').value,1);assert.equal(legacyCrib.radios['supply-needs'].find(r=>r.checked).value,'yes');legacyCrib.event('registration-form','submit');assert.match(summary(legacyCrib),/嬰兒床 1 張/);assert.match(summary(legacyCrib),/原餐食需求/);
  const mealChild=harness();mealChild.next('getParticipantOptions').resolve(options);await flush();await openPerson(mealChild,'G01',1,{stay:'no',adults:0,children:0,infants:0,cribs:0,guests:'兒童 5 歲',meals:[{id:'meal1',attendance:'yes',adults:1,children:1,infants:0}]},{meals:[{id:'meal1',label:'晚餐'}]});assert.equal(mealChild.get('child-supplies').hidden,false);assert.equal(mealChild.radios['child-attendance'].find(r=>r.checked).value,'yes');assert.equal(mealChild.get('supply-card-cribs').hidden,true);

  const ageForm=harness();ageForm.next('getParticipantOptions').resolve(options);await flush();await openPerson(ageForm,'G01');
  choose(ageForm,'stay','yes');ageForm.get('stay-adults').value='2';ageForm.get('stay-children').value='2';ageForm.get('stay-infants').value='1';ageForm.event('registration-form','input');
  assert.equal(ageForm.get('child-ages-panel').parentNode.id,'stay-age-anchor');assert.equal(ageForm.get('child-age-rows').children.length,3);assert.equal(ageForm.get('manual-age-actions').hidden,true);assert.equal(ageForm.get('child-age-children-0').value,'');
  ageForm.event('registration-form','submit');assert.match(ageForm.get('form-error').textContent,/兒童年齡/);
  ageForm.get('child-age-children-0').value='0';ageForm.get('child-age-children-1').value='5';ageForm.get('child-age-infants-0').value='0';ageForm.event('registration-form','change');ageForm.event('registration-form','submit');assert.equal(ageForm.get('form-error').hidden,true);assert.match(summary(ageForm),/兒童 1：0 歲/);assert.match(summary(ageForm),/嬰兒 1：0 個月/);ageForm.event('back-button','click');
  ageForm.get('stay-children').value='3';ageForm.event('registration-form','input');assert.equal(ageForm.get('child-age-children-0').value,'0');assert.equal(ageForm.get('child-age-children-1').value,'5');assert.equal(ageForm.get('child-age-children-2').value,'');ageForm.get('stay-children').value='1';ageForm.event('registration-form','input');assert.equal(ageForm.get('child-age-rows').children.length,2);assert.equal(ageForm.get('child-age-children-0').value,'0');
  ageForm.event('registration-form','submit');ageForm.event('save-button','click');const agesSaved=ageForm.next('saveRegistration');assert.deepEqual(Array.from(agesSaved.args[3].childAges.children),[0]);assert.deepEqual(Array.from(agesSaved.args[3].childAges.infants),[0]);assert.equal(agesSaved.args[3].guests,'');assert.equal(ageForm.get('change-participant-bottom').disabled,true);
  agesSaved.resolve({ok:true,version:1,updatedAt:'2026-12-10T04:00:00Z',registration:agesSaved.args[3]});await flush();assert.equal(ageForm.get('change-participant-bottom').disabled,false);assert.match(summary(ageForm,'success-summary'),/嬰兒 1：0 個月/);
  ageForm.event('edit-button','click');choose(ageForm,'stay','no');choose(ageForm,'child-attendance','yes');assert.equal(ageForm.get('child-ages-panel').parentNode.id,'extra-age-anchor');assert.equal(ageForm.get('manual-age-actions').hidden,false);ageForm.event('add-child-age','click');assert.equal(ageForm.get('child-age-children-1').value,'');ageForm.get('child-age-children-1').value='8';ageForm.get('child-age-rows').children[1].children[2].events.click();assert.equal(ageForm.get('child-age-rows').children.length,2);
  choose(ageForm,'child-attendance','no');assert.equal(ageForm.get('child-ages-panel').hidden,true);assert.equal(ageForm.get('child-age-children-0').disabled,true);ageForm.event('registration-form','submit');ageForm.event('save-button','click');const noChildAges=ageForm.next('saveRegistration');assert.equal(noChildAges.args[3].childAges.children.length,0);assert.equal(noChildAges.args[3].childAges.infants.length,0);noChildAges.resolve({ok:true,version:2,updatedAt:'2026-12-10T04:01:00Z',registration:noChildAges.args[3]});await flush();ageForm.event('edit-button','click');
  choose(ageForm,'child-attendance','yes');assert.equal(ageForm.get('child-age-rows').children.length,0);ageForm.event('registration-form','submit');assert.match(ageForm.get('form-error').textContent,/新增每位/);for(let i=0;i<20;i++)ageForm.event('add-infant-age','click');assert.equal(ageForm.get('child-age-rows').children.length,20);assert.equal(ageForm.get('add-child-age').disabled,true);assert.equal(ageForm.get('add-infant-age').disabled,true);
  ageForm.confirm(false);ageForm.event('change-participant-bottom','click');assert.equal(ageForm.get('group-name').textContent,'測試甲');ageForm.confirm(true);ageForm.event('change-participant-bottom','click');ageForm.next('getParticipantOptions').resolve(options);await flush();await openPerson(ageForm,'G02');assert.equal(ageForm.get('child-age-rows').children.length,0);assert.equal(ageForm.get('child-ages-panel').hidden,true);

  const maxAges=harness();maxAges.next('getParticipantOptions').resolve(options);await flush();await openPerson(maxAges,'G01',1,{stay:'yes',adults:1,children:1,infants:1,cribs:0,meals:[{id:'meal1',attendance:'yes',adults:1,children:3,infants:2}],childAges:{children:[4,5,6],infants:[8,10]}},{meals:[{id:'meal1',label:'晚餐'}]});assert.equal(maxAges.get('child-age-rows').children.length,5);assert.equal(maxAges.get('child-age-children-2').value,'6');assert.equal(maxAges.get('child-age-infants-1').value,'10');assert.equal(maxAges.get('child-ages-panel').parentNode.id,'stay-age-anchor');choose(maxAges,'stay','no');assert.equal(maxAges.get('child-ages-panel').parentNode.id,'extra-age-anchor');assert.equal(maxAges.get('child-age-rows').children.length,5);

  const bedForm=harness();bedForm.next('getParticipantOptions').resolve(options);await flush();await openPerson(bedForm,'G01');assert.equal(bedForm.radios['bed-needs-choice'].some(r=>r.checked),false);assert.equal(bedForm.get('bed-needs-other-field').hidden,true);
  choose(bedForm,'stay','yes');bedForm.get('stay-adults').value='2';bedForm.event('registration-form','input');bedForm.event('registration-form','submit');assert.equal(bedForm.get('form-error').hidden,true);bedForm.event('save-button','click');const blankBed=bedForm.next('saveRegistration');assert.equal(blankBed.args[3].bedNeeds,'');blankBed.resolve({ok:true,version:1,updatedAt:'2026-12-10T05:00:00Z',registration:blankBed.args[3]});await flush();bedForm.event('edit-button','click');
  choose(bedForm,'bed-needs-choice','other');assert.equal(bedForm.get('bed-needs-other-field').hidden,false);assert.equal(bedForm.get('bed-needs').required,true);assert.equal(bedForm.get('bed-needs').disabled,false);bedForm.get('bed-needs').value='   ';bedForm.event('registration-form','submit');assert.match(bedForm.get('form-error').textContent,/其他.*床位需求/);
  bedForm.get('bed-needs').value='需要加床';bedForm.event('registration-form','input');bedForm.event('registration-form','submit');assert.equal(bedForm.get('form-error').hidden,true);assert.match(summary(bedForm),/床位需求:需要加床/);bedForm.event('back-button','click');assert.equal(bedForm.get('bed-needs').value,'需要加床');choose(bedForm,'bed-needs-choice','一大床');assert.equal(bedForm.get('bed-needs-other-field').hidden,true);assert.equal(bedForm.get('bed-needs').disabled,true);assert.equal(bedForm.get('bed-needs').required,false);bedForm.event('registration-form','submit');assert.match(summary(bedForm),/床位需求:一大床/);assert.doesNotMatch(summary(bedForm),/需要加床/);bedForm.event('save-button','click');const presetBed=bedForm.next('saveRegistration');assert.equal(presetBed.args[3].bedNeeds,'一大床');presetBed.resolve({ok:true,version:2,updatedAt:'2026-12-10T05:01:00Z',registration:presetBed.args[3]});await flush();assert.match(summary(bedForm,'success-summary'),/床位需求:一大床/);bedForm.event('edit-button','click');assert.equal(bedForm.radios['bed-needs-choice'].find(r=>r.checked).value,'一大床');assert.equal(bedForm.get('bed-needs').value,'');
  choose(bedForm,'bed-needs-choice','other');bedForm.get('bed-needs').value='尚未送出的加床草稿';bedForm.event('registration-form','input');bedForm.confirm(false);bedForm.event('change-participant-bottom','click');assert.equal(bedForm.get('bed-needs').value,'尚未送出的加床草稿');assert.equal(bedForm.radios['bed-needs-choice'].find(r=>r.checked).value,'other');bedForm.confirm(true);bedForm.event('change-participant-bottom','click');bedForm.next('getParticipantOptions').resolve(options);await flush();await openPerson(bedForm,'G02');assert.equal(bedForm.radios['bed-needs-choice'].some(r=>r.checked),false);assert.equal(bedForm.get('bed-needs').value,'');assert.equal(bedForm.get('bed-needs-other-field').hidden,true);
  const legacyBed=harness();legacyBed.next('getParticipantOptions').resolve(options);await flush();await openPerson(legacyBed,'G01',3,{stay:'yes',adults:2,children:0,infants:0,cribs:0,bedNeeds:'兩小床、需加床',meals:[]});assert.equal(legacyBed.radios['bed-needs-choice'].find(r=>r.checked).value,'other');assert.equal(legacyBed.get('bed-needs').value,'兩小床、需加床');assert.equal(legacyBed.get('bed-needs-other-field').hidden,false);legacyBed.event('registration-form','submit');assert.match(summary(legacyBed),/床位需求:兩小床、需加床/);legacyBed.event('back-button','click');choose(legacyBed,'stay','no');assert.equal(legacyBed.get('bed-needs-other-field').hidden,true);assert.equal(legacyBed.get('bed-needs').disabled,true);legacyBed.event('registration-form','submit');legacyBed.event('save-button','click');assert.equal(legacyBed.next('saveRegistration').args[3].bedNeeds,'');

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
