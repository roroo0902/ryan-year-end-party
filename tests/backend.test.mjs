import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';

const source = fs.readFileSync(new URL('../gas/Code.gs', import.meta.url), 'utf8');
const tokenA='a'.repeat(64), tokenB='b'.repeat(64);
const digest=token=>crypto.createHash('sha256').update(token).digest('hex');
const clone=value=>JSON.parse(JSON.stringify(value));

function fixture() {
  const sheets=new Map();
  let failMainOnce=false, lockAllowed=true, releaseCount=0, acquired=false;
  function sheet(name) {
    const cells=[], formulas=[];
    const get=(r,c)=>(cells[r-1]||[])[c-1] ?? '';
    const set=(r,c,value)=>{
      cells[r-1]??=[]; formulas[r-1]??=[];
      formulas[r-1][c-1]=typeof value==='string' && value.startsWith('=') ? value : '';
      cells[r-1][c-1]=typeof value==='string' && value.startsWith("'") ? value.slice(1) : value;
    };
    const result={
      getRange(r,c,height=1,width=1) {
        return {
          getValues:()=>Array.from({length:height},(_,y)=>Array.from({length:width},(_,x)=>get(r+y,c+x))),
          getValue:()=>get(r,c),
          getFormulas:()=>Array.from({length:height},(_,y)=>Array.from({length:width},(_,x)=>(formulas[r+y-1]||[])[c+x-1]||'')),
          getFormula:()=>(formulas[r-1]||[])[c-1]||'',
          setValues(values) {if(name==='名單與回填' && c===8 && failMainOnce){failMainOnce=false;throw new Error('synthetic interrupted write');} assert.equal(values.length,height); values.forEach((row,y)=>{assert.equal(row.length,width);row.forEach((value,x)=>set(r+y,c+x,value));});return this;},
          setValue(value){set(r,c,value);return this;}
        };
      },
      getLastRow(){let last=0;cells.forEach((row,i)=>{if(row && row.some(value=>value!=='' && value!=null))last=i+1;});return last;},
      appendRow(row){const index=this.getLastRow()+1;row.forEach((v,i)=>set(index,i+1,v));return this;},
      hideSheet(){return this;}, set, get, cells, formulas
    };
    sheets.set(name,result);return result;
  }
  const main=sheet('名單與回填'); main.set(5,2,'組別ID');
  const groups=[['G01','測試甲','2+1',3,1,'R01'],['G02','測試乙','1',1,0,'R01']];
  groups.forEach((group,i)=>{const row=group.concat(['未回填','未確認','','','','','','','','','','',0,`https://example.com/#token=${i===0?tokenA:tokenB}`,'']);row.forEach((v,c)=>main.set(i+6,c+2,v));});
  const raw=sheet('_回覆資料');raw.appendRow(['group_id','version','payload_json','request_id','updated_at']);groups.forEach(g=>raw.appendRow([g[0],0,'','','']));
  const invites=sheet('_邀請'); invites.appendRow(['group_id','token_sha256','enabled']);invites.appendRow(['G01',digest(tokenA),'是']);invites.appendRow(['G02',digest(tokenB),'是']);
  const config=sheet('活動設定');
  [['activity_title','測試活動'],['hotel_name',''],['checkin_date',''],['checkout_date',''],['deadline',''],['registration_open','是'],['notice','待確認'],['pages_url',''],['webapp_url','']].forEach((row,i)=>row.forEach((v,j)=>config.set(6+i,2+j,v)));
  ['meal1','meal2','meal3'].forEach((id,i)=>[id,'餐別 '+(i+1),'否','',''].forEach((v,j)=>config.set(20+i,2+j,v)));
  const meals=sheet('用餐明細');meals.set(5,2,'組別ID');groups.forEach((g,i)=>['meal1','meal2','meal3'].forEach((id,j)=>[g[0],g[1],id,'餐別 '+(j+1),'未確認','','','','',0].forEach((v,k)=>meals.set(6+i*3+j,2+k,v))));
  const audit=sheet('修改紀錄');audit.appendRow(['timestamp','group_id','version','request_id','action','summary']);
  const properties={SPREADSHEET_ID:'synthetic-sheet',PAGES_URL:'https://example.com/'};
  const ss={getSheetByName:name=>sheets.get(name)||null};
  const context=vm.createContext({
    Date, console:{error(){}},
    PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties[key]||null,setProperty:(key,value)=>{properties[key]=value;},deleteProperty:key=>{delete properties[key];}})},
    SpreadsheetApp:{openById:id=>{assert.equal(id,'synthetic-sheet');return ss;},flush(){}},
    LockService:{getScriptLock:()=>({tryLock(){if(lockAllowed)acquired=true;return lockAllowed;},hasLock:()=>acquired,releaseLock(){acquired=false;releaseCount++;}})},
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,text)=>[...crypto.createHash('sha256').update(text).digest()],getUuid:()=>crypto.randomUUID(),formatDate:d=>d.toISOString().slice(0,16).replace('T',' ')},
    ScriptApp:{getService:()=>({getUrl:()=> 'https://script.google.com/macros/s/synthetic/exec'})},
    HtmlService:{createTemplateFromFile:()=>({evaluate(){return {setTitle(){return this;},addMetaTag(){return this;},setXFrameOptionsMode(){return this;}};}}),XFrameOptionsMode:{ALLOWALL:'ALLOWALL'}}
  });
  vm.runInContext(source,context);
  const save=context.saveRegistration;
  context.saveRegistration=(...args)=>{if(args.length<5)args.push(context.getRegistration(args[0]).config?.version);return save(...args);};
  return {api:context,sheets,main,raw,invites,config,meals,audit,properties,interrupt:()=>{failMainOnce=true;},busy:()=>{lockAllowed=false;},releases:()=>releaseCount};
}
function reply(overrides={}) {return {stay:'yes',adults:2,children:1,infants:0,cribs:0,bedNeeds:'',guests:'測試兒童，5歲',diet:'',contact:'',notes:'',meals:[],...overrides};}
const request=n=>'request_synthetic_'+String(n).padStart(5,'0');
let passed=0;
function test(name,work){work();passed++;process.stdout.write('PASS '+name+'\n');}

test('legacy selector returns only the selected group, without other records or tokens',()=>{const f=fixture();const r=f.api.getRegistration(tokenA);assert.equal(r.ok,true);assert.equal(r.group.name,'測試甲');assert.equal(r.version,0);assert.equal(r.registration,null);assert(!JSON.stringify(r).includes('測試乙'));assert(!JSON.stringify(r).includes(tokenA));assert(!('room' in r.group));});
test('public participant options contain enabled IDs and names only',()=>{const f=fixture();f.api.saveRegistration('G01',request(30),0,reply({contact:'synthetic-private-contact',notes:'synthetic-private-note'}));const r=f.api.getParticipantOptions();assert.equal(r.ok,true);assert.deepEqual(clone(r.participants),[{id:'G01',name:'測試甲'},{id:'G02',name:'測試乙'}]);assert.deepEqual(Object.keys(r).sort(),['ok','participants']);assert(!JSON.stringify(r).includes(tokenA));assert(!JSON.stringify(r).includes(digest(tokenA)));assert(!JSON.stringify(r).includes('https://'));assert(!JSON.stringify(r).includes('synthetic-private'));});
test('disabled participants are omitted and cannot be read or saved by ID',()=>{const f=fixture();f.invites.set(2,3,'否');assert.deepEqual(clone(f.api.getParticipantOptions().participants),[{id:'G02',name:'測試乙'}]);assert.equal(f.api.getRegistration('G01').code,'ACCESS_DENIED');assert.equal(f.api.saveRegistration('G01',request(31),0,reply()).code,'ACCESS_DENIED');assert.equal(f.raw.get(2,2),0);});
test('unknown and malformed participant IDs are denied',()=>{const f=fixture();for(const id of ['G99','Gbad','','g01',null]){assert.equal(f.api.getRegistration(id).code,'ACCESS_DENIED');assert.equal(f.api.saveRegistration(id,request(32),0,reply()).code,'ACCESS_DENIED');}assert.equal(f.raw.get(2,2),0);});
test('name selection intentionally permits choosing each enabled participant',()=>{const f=fixture();assert.equal(f.api.getRegistration('G01').group.name,'測試甲');assert.equal(f.api.getRegistration('G02').group.name,'測試乙');assert.deepEqual(clone(f.api.getRegistration('G01')),clone(f.api.getRegistration(tokenA)));});
test('duplicate enabled invitation IDs fail closed for options and name access',()=>{const f=fixture();f.invites.appendRow(['G01',digest('c'.repeat(64)),'是']);assert.equal(f.api.getParticipantOptions().code,'CONFIGURATION');assert.equal(f.api.getRegistration('G01').code,'CONFIGURATION');assert.equal(f.api.saveRegistration('G01',request(33),0,reply()).code,'CONFIGURATION');});
test('saving by selected ID shares versions and idempotency with legacy links',()=>{const f=fixture();const first=f.api.saveRegistration('G01',request(34),0,reply());assert.equal(first.ok,true);assert.equal(first.version,1);const repeated=f.api.saveRegistration(tokenA,request(34),0,reply());assert.deepEqual(clone(repeated),clone(first));assert.equal(f.api.saveRegistration('G01',request(35),0,reply()).code,'CONFLICT');assert.equal(f.api.getRegistration(tokenA).version,1);assert.equal(f.api.getRegistration('G02').version,0);assert.equal(f.audit.getLastRow(),2);});
test('notes outside the ID data column do not become participants',()=>{const f=fixture();f.main.set(3,2,'來源說明');f.main.set(26,3,'管理提示');assert.equal(f.api.getRegistration(tokenA).ok,true);assert.equal(f.api.groups_({getSheetByName:name=>f.sheets.get(name)}).length,2);});
test('invalid or duplicate IDs fail closed instead of silently skipping rows',()=>{const f=fixture();f.main.set(26,2,'來源說明不可放在此欄');assert.equal(f.api.getRegistration(tokenA).code,'CONFIGURATION');f.main.set(26,2,'G01');assert.equal(f.api.getRegistration(tokenA).code,'CONFIGURATION');f.main.set(26,2,'Gbad');assert.equal(f.api.getRegistration(tokenA).code,'CONFIGURATION');});
test('invalid, unknown and disabled tokens are denied',()=>{const f=fixture();assert.equal(f.api.getRegistration('bad').code,'ACCESS_DENIED');assert.equal(f.api.getRegistration('c'.repeat(64)).code,'ACCESS_DENIED');f.invites.set(2,3,'否');assert.equal(f.api.getRegistration(tokenA).code,'ACCESS_DENIED');});
test('successful save reads back, preserves original fields, roommate and invite',()=>{const f=fixture();const before=clone(f.main.cells);const r=f.api.saveRegistration(tokenA,request(1),0,reply());assert.equal(r.ok,true);assert.equal(r.version,1);assert.equal(f.main.get(6,9),'住宿');assert.equal(f.main.get(6,14),'');assert.deepEqual(f.main.getRange(6,2,1,6).getValues(),[before[5].slice(1,7)]);assert.equal(f.main.get(6,21),before[5][20]);assert.deepEqual(clone(f.main.cells[6]),before[6]);assert.equal(f.releases(),1);});
test('repeated request is idempotent and does not append duplicate audit',()=>{const f=fixture();const one=f.api.saveRegistration(tokenA,request(2),0,reply());const two=f.api.saveRegistration(tokenA,request(2),0,reply({adults:9}));assert.deepEqual(clone(one),clone(two));assert.equal(f.audit.getLastRow(),2);assert.equal(f.raw.get(2,2),1);});
test('stale versions cannot overwrite another saved change',()=>{const f=fixture();f.api.saveRegistration(tokenA,request(3),0,reply());assert.equal(f.api.saveRegistration(tokenA,request(4),0,reply({adults:8})).code,'CONFLICT');assert.equal(f.raw.get(2,2),1);assert.equal(f.releases(),2);});
test('payload cannot override the selected group ID',()=>{const f=fixture();assert.equal(f.api.saveRegistration('G01',request(5),0,reply({groupId:'G02'})).code,'VALIDATION');assert.equal(f.raw.get(3,2),0);});
test('partial display failure is recoverable without incrementing version twice',()=>{const f=fixture();f.interrupt();assert.equal(f.api.saveRegistration(tokenA,request(6),0,reply()).code,'SERVER_ERROR');assert.equal(f.raw.get(2,2),1);assert.equal(f.main.get(6,20),0);const r=f.api.saveRegistration(tokenA,request(6),0,reply());assert.equal(r.ok,true);assert.equal(r.version,1);assert.equal(f.main.get(6,20),1);assert.equal(f.audit.getLastRow(),2);assert.equal(f.releases(),2);});
test('uncertain attendance remains blank instead of false zero',()=>{const f=fixture();const r=f.api.saveRegistration(tokenA,request(7),0,reply({stay:'undecided',adults:null,children:null,infants:null,cribs:null}));assert.equal(r.ok,true);assert.equal(r.registration.adults,null);assert.equal(f.main.get(6,8),'待確認');assert.equal(f.main.get(6,9),'未定');assert.equal(f.main.get(6,10),'');});
test('not staying explicitly records zero and ignores stale hidden counts',()=>{const f=fixture();const r=f.api.saveRegistration(tokenA,request(8),0,reply({stay:'no',adults:2,children:1,infants:0,cribs:1}));assert.equal(r.ok,true);assert.equal(r.registration.adults,0);assert.equal(r.registration.cribs,0);assert.equal(f.main.get(6,9),'不住宿');});
test('negative, fractional, blank and over-limit counts rejected',()=>{for(const value of [-1,1.5,'',null,21]){const f=fixture();assert.equal(f.api.saveRegistration(tokenA,request(9),0,reply({adults:value})).code,'VALIDATION');assert.equal(f.raw.get(2,2),0);}});
test('positive child or infant count needs age information',()=>{const f=fixture();assert.equal(f.api.saveRegistration(tokenA,request(10),0,reply({guests:''})).code,'VALIDATION');});
test('zero people cannot confirm attendance; zero cribs is accepted',()=>{const f=fixture();assert.equal(f.api.saveRegistration(tokenA,request(11),0,reply({adults:0,children:0,infants:0})).code,'VALIDATION');assert.equal(f.api.saveRegistration(tokenA,request(12),0,reply({cribs:0})).ok,true);});
test('spreadsheet formula injection is stored as literal text',()=>{const f=fixture();const notes='=HYPERLINK("https://example.com","synthetic")';const r=f.api.saveRegistration(tokenA,request(13),0,reply({notes,contact:'+12345',diet:'@SUM(1)',bedNeeds:'-literal'}));assert.equal(r.ok,true);assert.equal(f.main.get(6,18),notes);assert.equal(f.main.getRange(6,18).getFormula(),'');assert.equal(f.main.getRange(6,17).getFormula(),'');assert.equal(r.registration.notes,notes);});
test('busy lock returns without writing or releasing another execution lock',()=>{const f=fixture();f.busy();assert.equal(f.api.saveRegistration(tokenA,request(14),0,reply()).code,'BUSY');assert.equal(f.raw.get(2,2),0);assert.equal(f.releases(),0);});
test('closed or expired registration can be read but cannot be changed',()=>{const f=fixture();f.config.set(11,3,'否');assert.equal(f.api.getRegistration(tokenA).config.open,false);assert.equal(f.api.saveRegistration(tokenA,request(15),0,reply()).code,'CLOSED');f.config.set(11,3,'是');f.config.set(10,3,'2001-01-01');assert.equal(f.api.saveRegistration(tokenA,request(16),0,reply()).code,'CLOSED');});
test('successful retry remains available after registration closes',()=>{const f=fixture();f.api.saveRegistration(tokenA,request(17),0,reply());f.config.set(11,3,'否');assert.equal(f.api.saveRegistration(tokenA,request(17),0,reply()).ok,true);});
test('editable hotel and meal settings are reread without deployment',()=>{const f=fixture();f.config.set(7,3,'測試旅宿');f.config.set(20,3,'測試晚餐');f.config.set(20,4,'是');const r=f.api.getRegistration(tokenA);assert.equal(r.config.hotelName,'測試旅宿');assert.equal(r.config.meals.length,1);assert.equal(r.config.meals[0].label,'測試晚餐');});
test('a previously displayed hotel or meal configuration cannot be submitted silently after changes',()=>{const f=fixture();const version=f.api.getRegistration(tokenA).config.version;f.config.set(7,3,'另一測試旅宿');assert.equal(f.api.saveRegistration(tokenA,request(25),0,reply(),version).code,'CONFIG_CHANGED');assert.equal(f.raw.get(2,2),0);});
test('meal counts are independent of overnight counts and are verified in detail rows',()=>{const f=fixture();f.config.set(20,4,'是');const r=f.api.saveRegistration(tokenA,request(18),0,reply({meals:[{id:'meal1',attendance:'yes',adults:3,children:2,infants:1}]}));assert.equal(r.ok,true);assert.equal(f.meals.get(6,7),3);assert.equal(f.meals.get(6,8),2);assert.equal(f.meals.get(6,9),1);assert.equal(f.meals.get(6,11),1);assert.equal(f.main.get(6,10),2);assert.equal(f.meals.get(9,11),0);});
test('missing new meal, unexpected meal and duplicate meal are rejected',()=>{const f=fixture();f.config.set(20,4,'是');assert.equal(f.api.saveRegistration(tokenA,request(19),0,reply()).code,'CONFIG_CHANGED');const meal={id:'meal1',attendance:'no',adults:0,children:0,infants:0};assert.equal(f.api.saveRegistration(tokenA,request(20),0,reply({meals:[meal,meal]})).code,'CONFIG_CHANGED');assert.equal(f.api.saveRegistration(tokenA,request(21),0,reply({meals:[{...meal,id:'other'}]})).code,'CONFIG_CHANGED');});
test('disabled meal history is retained when other answers change',()=>{const f=fixture();f.config.set(20,4,'是');f.api.saveRegistration(tokenA,request(22),0,reply({meals:[{id:'meal1',attendance:'yes',adults:1,children:0,infants:0}]}));f.config.set(20,4,'否');const r=f.api.saveRegistration(tokenA,request(23),1,reply({meals:[],notes:'updated'}));assert.equal(r.ok,true);assert.equal(r.registration.meals[0].adults,1);assert.equal(f.meals.get(6,7),1);assert.equal(f.main.get(6,22),'');});
test('detail rows are matched by keys even after sorting',()=>{const f=fixture();f.config.set(20,4,'是');const temporary=f.meals.cells[5];f.meals.cells[5]=f.meals.cells[8];f.meals.cells[8]=temporary;const r=f.api.saveRegistration(tokenA,request(24),0,reply({meals:[{id:'meal1',attendance:'yes',adults:1,children:0,infants:0}]}));assert.equal(r.ok,true);assert.equal(f.meals.get(9,7),1);assert.equal(f.meals.get(6,11),0);});
test('admin setup preserves existing invites and cannot expose tokens in return',()=>{const f=fixture();const before=f.main.get(6,21);const r=f.api.adminSetupInvitations_();assert.equal(r.ok,true);assert.equal(r.groups,2);assert.equal(f.main.get(6,21),before);assert(!JSON.stringify(r).includes(tokenA));assert.equal(f.api.getRegistration(tokenA).ok,true);});
test('initialization repairs a checkpointed invite without rotating its secret',()=>{const f=fixture();f.main.set(6,21,'');f.properties.PENDING_INVITE_G01=tokenA;assert.equal(f.api.adminSetupInvitations_().ok,true);assert.equal(f.main.get(6,21),'https://example.com/#token='+tokenA);assert.equal(f.properties.PENDING_INVITE_G01,undefined);assert.equal(f.api.getRegistration(tokenA).ok,true);});
test('new invite generation creates an authenticatable random link without returning its secret',()=>{const f=fixture();f.main.set(6,21,'');f.invites.set(2,2,'');const r=f.api.adminSetupInvitations_();const token=f.main.get(6,21).split('#token=')[1];assert.match(token,/^[a-f0-9]{64}$/);assert.notEqual(token,tokenB);assert.equal(f.api.getRegistration(token).group.id,'G01');assert(!JSON.stringify(r).includes(token));});
test('admin helper names are private to google.script.run',()=>{const declarations=[...source.matchAll(/^function\s+(\w+)\(/gm)].map(m=>m[1]);assert.deepEqual(declarations.filter(name=>!name.endsWith('_')).sort(),['doGet','getParticipantOptions','getRegistration','saveRegistration']);});
test('editor verification can temporarily replace the spreadsheet provider without changing properties',()=>{const f=fixture();const original=f.api.spreadsheet_,before=clone(f.properties);let called=false;try{f.api.spreadsheet_=()=>{called=true;return {getSheetByName:name=>f.sheets.get(name)};};assert.equal(f.api.getParticipantOptions().ok,true);}finally{f.api.spreadsheet_=original;}assert.equal(called,true);assert.deepEqual(f.properties,before);assert.equal(f.api.getRegistration('G01').ok,true);});
test('no real participant names or spreadsheet identifiers belong in the source',()=>{assert(!source.includes('SPREADSHEET_ID ='));assert(!/1[A-Za-z0-9_-]{35,}/.test(source));});

process.stdout.write(`\n${passed} backend tests passed.\n`);
