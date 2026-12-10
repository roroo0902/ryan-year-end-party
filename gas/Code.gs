/** Private workbook ID and deployment settings belong in Script Properties. */
const PARTY_EXT_HEADERS_ = Object.freeze(['自行開車','車牌號碼','車號待補','兒童／嬰兒同行','兒童用品需求','床圍／床邊護欄','嬰兒澡盆','奶瓶消毒鍋','溫奶器','兒童餐椅','其他兒童用品','兒童用品摘要','兒童年齡（歲）','嬰兒月齡（月）','孩童年齡摘要']);
const PARTY_ = Object.freeze({main:'名單與回填', config:'活動設定', raw:'_回覆資料', invites:'_邀請', audit:'修改紀錄', meals:'用餐明細', hotpot:'鍋物點餐明細', pages:'https://roroo0902.github.io/ryan-year-end-party/'});

function doGet(e) {
  const token = String(e && e.parameter && e.parameter.invite || '');
  const template = HtmlService.createTemplateFromFile('Index');
  template.bootstrapJson = JSON.stringify({token:/^[a-f0-9]{64}$/.test(token) ? token : ''})
    .replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  return template.evaluate().setTitle('瑞恩中醫｜尾牙用餐與住宿回填')
    .addMetaTag('viewport','width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** JSON transport for the static website. No dynamic function dispatch or JSONP. */
function doPost(e) {
  const result=api_(function() {
    const data=e && e.postData;
    if(!data || typeof data.contents!=='string' || !data.contents.trim()) fail_('BAD_REQUEST','請求內容不完整，請重新載入後再試。');
    const body=data.contents,maxBytes=65536;
    if(body.length>maxBytes || Number(e.contentLength)>maxBytes || Number(data.length)>maxBytes || Utilities.newBlob(body,'text/plain').getBytes().length>maxBytes) fail_('BAD_REQUEST','請求內容過長，請縮短填寫內容後再試。');
    const type=String(data.type || '').split(';')[0].trim().toLowerCase();
    if(type!=='text/plain' && type!=='application/json') fail_('BAD_REQUEST','請求格式不正確，請重新載入後再試。');
    let request;
    try {request=JSON.parse(body);} catch(error) {fail_('BAD_REQUEST','請求內容不是有效的資料格式，請重新載入後再試。');}
    if(!request || typeof request!=='object' || Array.isArray(request) || Object.keys(request).some(function(key){return key!=='action' && key!=='args';}) || typeof request.action!=='string' || !Array.isArray(request.args)) fail_('BAD_REQUEST','請求格式不正確，請重新載入後再試。');
    const args=request.args;
    switch(request.action) {
      case 'getParticipantOptions':
        if(args.length!==0) fail_('BAD_REQUEST','姓名選單請求格式不正確。');
        return getParticipantOptions();
      case 'getRegistration':
        if(args.length!==1 || typeof args[0]!=='string') fail_('BAD_REQUEST','回填資料請求格式不正確。');
        return getRegistration(args[0]);
      case 'saveRegistration':
        if(args.length!==5 || typeof args[0]!=='string' || typeof args[1]!=='string' || typeof args[2]!=='number' || !args[3] || typeof args[3]!=='object' || Array.isArray(args[3]) || typeof args[4]!=='string') fail_('BAD_REQUEST','儲存請求格式不正確，請重新載入後再試。');
        return saveRegistration(args[0],args[1],args[2],args[3],args[4]);
      default:
        fail_('ACTION_NOT_ALLOWED','不支援這項操作，請使用正式填寫頁面。');
    }
  });
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

/** Name selection is intentionally public; it identifies a record, not a person. */
function getParticipantOptions() {
  return api_(function() {
    const ss=spreadsheet_(), enabledIds=enabledParticipantIds_(ss), config=config_(ss);
    return {ok:true,event:{hotelName:config.hotelName,activityDate:config.activityDate},participants:groups_(ss).filter(function(group){return enabledIds.indexOf(group.id)>=0;}).map(function(group){return {id:group.id,name:String(group.values[1])};})};
  });
}

function getRegistration(selector) {
  return api_(function() {
    const ss = spreadsheet_();
    const group = participant_(ss, selector);
    const record = record_(ss, group.id);
    const roomId=String(group.values[5] || '');
    const members=roomId ? groups_(ss).filter(function(item){return String(item.values[5] || '')===roomId;}).map(function(item){return String(item.values[1]);}) : [String(group.values[1])];
    return {ok:true,group:{id:group.id,name:String(group.values[1]),originalLabel:String(group.values[2]),originalCount:Number(group.values[3]),cribRequested:Number(group.values[4]) || 0,roomId:roomId,roomMembers:members},config:config_(ss),registration:record.payload,version:record.version};
  });
}

function saveRegistration(selector, requestId, expectedVersion, payload, expectedConfigVersion) {
  return api_(function() {
    if (!/^[A-Za-z0-9_-]{16,80}$/.test(String(requestId || ''))) fail_('VALIDATION','送出識別碼無效，請重新整理後再試。');
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) fail_('VALIDATION','資料版本無效，請重新載入。');
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(3000)) fail_('BUSY','目前正在儲存其他回覆，請稍後重試。');
    try {
      const ss = spreadsheet_();
      const group = participant_(ss,selector);
      const previous = record_(ss,group.id);
      const config = config_(ss);
      // A retry repairs a previously interrupted display write, even after closure.
      if (previous.requestId === requestId && previous.payload) {
        writeView_(ss,group.id,previous,config);
        auditOnce_(ss,group.id,previous);
        return result_(previous);
      }
      if (previous.version !== expectedVersion) fail_('CONFLICT','這組資料已在其他頁面更新，請重新載入最新回覆後再修改。');
      if (!config.open) fail_('CLOSED','目前已停止回填；如需修改，請聯絡活動負責人。');
      if (typeof expectedConfigVersion!=='string' || !equal_(config.version,expectedConfigVersion)) fail_('CONFIG_CHANGED','飯店、日期、餐別或房間安排已更新，請重新載入後確認再送出。');
      const normalized = normalize_(payload,config,previous.payload);
      assertExtendedView_(ss);
      const next = {version:previous.version+1,payload:normalized,requestId:String(requestId),updatedAt:new Date().toISOString()};
      const raw = sheet_(ss,PARTY_.raw);
      raw.getRange(previous.row,1,1,5).setValues([[group.id,next.version,JSON.stringify(next.payload),next.requestId,next.updatedAt]]);
      SpreadsheetApp.flush();
      const saved = record_(ss,group.id);
      if (saved.version !== next.version || saved.requestId !== requestId || JSON.stringify(saved.payload) !== JSON.stringify(next.payload)) fail_('VERIFY','資料核對尚未完成，請保留畫面並重試。');
      writeView_(ss,group.id,saved,config);
      auditOnce_(ss,group.id,saved);
      return result_(saved);
    } finally { if (lock.hasLock()) lock.releaseLock(); }
  });
}

function result_(record) { return {ok:true,version:record.version,updatedAt:record.updatedAt,registration:record.payload}; }
function api_(work) {
  try { return work(); }
  catch (error) {
    if (error && error.partyCode) return {ok:false,code:error.partyCode,message:error.message};
    console.error('Party registration operation failed.');
    return {ok:false,code:'SERVER_ERROR',message:'目前無法完成資料核對，請保留已填內容並稍後重試。'};
  }
}
function fail_(code,message) { const error = new Error(message); error.partyCode = code; throw error; }
function sheet_(ss,name) { const sheet=ss.getSheetByName(name); if(!sheet) fail_('CONFIGURATION','活動資料尚未設定完成，請聯絡負責人。'); return sheet; }
function spreadsheet_() {
  const id=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if(!id) fail_('CONFIGURATION','活動資料尚未設定完成，請聯絡負責人。');
  return SpreadsheetApp.openById(id);
}
function rows_(sheet,startRow,startCol,width) { const count=sheet.getLastRow()-startRow+1; return count>0 ? sheet.getRange(startRow,startCol,count,width).getValues() : []; }
function groups_(ss) {
  const seen={};
  return rows_(sheet_(ss,PARTY_.main),6,2,21).map(function(values,index) { return {id:String(values[0] || ''),row:index+6,values:values}; }).filter(function(group) {
    if(!group.id) return false;
    if(!/^G[0-9]{2,4}$/.test(group.id) || seen[group.id]) fail_('CONFIGURATION','名單識別碼需要管理者確認。');
    seen[group.id]=true; return true;
  });
}
function group_(ss,id) { const group=groups_(ss).find(function(x){return x.id===id;}); if(!group) fail_('ACCESS_DENIED','這個姓名目前未開放填寫，請重新選擇或聯絡負責人。'); return group; }
function sha_(text) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text,Utilities.Charset.UTF_8).map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join(''); }
function equal_(a,b) { let diff=a.length^b.length; for(let i=0;i<Math.max(a.length,b.length);i++) diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0); return diff===0; }
function enabled_(value) { return value===true || value===1 || /^(是|true|yes|1)$/i.test(String(value || '').trim()); }
function enabledParticipantIds_(ss) {
  const ids=[];
  rows_(sheet_(ss,PARTY_.invites),2,1,3).forEach(function(row){
    if(!enabled_(row[2])) return;
    const id=String(row[0] || '');
    if(!/^G[0-9]{2,4}$/.test(id) || ids.indexOf(id)>=0) fail_('CONFIGURATION','開放填寫的名單識別碼需要管理者確認。');
    ids.push(id);
  });
  return ids;
}
function participant_(ss,selector) {
  if(typeof selector!=='string') fail_('ACCESS_DENIED','請先從名單選擇姓名。');
  if(/^G[0-9]{2,4}$/.test(selector)) {
    if(enabledParticipantIds_(ss).indexOf(selector)<0) fail_('ACCESS_DENIED','這個姓名目前未開放填寫，請重新選擇或聯絡負責人。');
    return group_(ss,selector);
  }
  // Previously distributed private links remain usable; they are no longer required.
  if(!/^[a-f0-9]{64}$/.test(selector)) fail_('ACCESS_DENIED','請先從名單選擇姓名。');
  const hash=sha_(selector);
  const matches=rows_(sheet_(ss,PARTY_.invites),2,1,3).filter(function(row){return enabled_(row[2]) && equal_(String(row[1]),hash);});
  if(matches.length!==1) fail_('ACCESS_DENIED','這份連結無效或已停用，請從姓名選單重新開始。');
  return group_(ss,String(matches[0][0]));
}
function record_(ss,id) {
  const rows=rows_(sheet_(ss,PARTY_.raw),2,1,5);
  const found=[]; rows.forEach(function(r,i){if(String(r[0])===id) found.push({values:r,row:i+2});});
  if(found.length!==1) fail_('CONFIGURATION','回覆資料需要管理者確認。');
  const match=found[0], row=match.values, version=Number(row[1] || 0);
  if(!Number.isSafeInteger(version) || version<0) fail_('CONFIGURATION','回覆版本需要管理者確認。');
  let payload=null;
  if(row[2]) { try {payload=JSON.parse(String(row[2]));} catch(error){fail_('CONFIGURATION','回覆資料需要管理者確認。');} }
  if(version>0 && (!payload || typeof payload!=='object' || Array.isArray(payload))) fail_('CONFIGURATION','回覆資料需要管理者確認。');
  return {row:match.row,version:version,payload:payload,requestId:String(row[3] || ''),updatedAt:String(row[4] || '')};
}
function dateText_(value) {
  if(value instanceof Date) return Utilities.formatDate(value,'Asia/Taipei','yyyy-MM-dd HH:mm');
  return String(value || '').trim();
}
function deadlineTime_(value) {
  if(!value) return null;
  const text=dateText_(value).replace(/\//g,'-');
  if(/^\d{4}-\d{2}-\d{2}( 00:00)?$/.test(text)) return Date.parse(text.slice(0,10)+'T23:59:59+08:00');
  if(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(text)) return Date.parse(text.replace(' ','T')+'+08:00');
  fail_('CONFIGURATION','回填截止日格式需要管理者確認，請使用 YYYY-MM-DD 或 YYYY-MM-DD HH:mm。');
}
function config_(ss) {
  const sheet=sheet_(ss,PARTY_.config), values={};
  sheet.getRange(6,2,9,2).getValues().forEach(function(row){values[String(row[0])]=row[1];});
  // Optional activity date is separate from stay dates and meal service dates.
  const activityRow=typeof sheet.getMaxRows!=='function' || sheet.getMaxRows()>=41 ? sheet.getRange(41,2,1,2).getValues()[0] : [];
  const activityDate=activityRow[0]==='activity_date' ? dateText_(activityRow[1]) : '';
  const deadline=deadlineTime_(values.deadline);
  if(deadline!==null && !Number.isFinite(deadline)) fail_('CONFIGURATION','回填截止日需要管理者確認。');
  const meals=mealDefinitions_(ss).filter(function(meal){return meal.enabled;}).map(function(meal){return {id:meal.id,label:meal.label,date:meal.date,note:meal.note};});
  const result={formSchema:'transport-child-supplies-v2',title:String(values.activity_title || '瑞恩中醫｜尾牙用餐與住宿回填'),hotelName:String(values.hotel_name || ''),activityDate:activityDate,checkinDate:dateText_(values.checkin_date),checkoutDate:dateText_(values.checkout_date),deadline:dateText_(values.deadline),open:enabled_(values.registration_open) && (deadline===null || Date.now()<=deadline),notice:String(values.notice || ''),meals:meals,hotpot:hotpotConfig_(ss)};
  const assignments=groups_(ss).map(function(group){return [group.id,String(group.values[5] || '')];}).sort(function(a,b){return a[0].localeCompare(b[0]);});
  result.version=sha_(JSON.stringify({config:result,assignments:assignments}));
  return result;
}
function hotpotConfig_(ss) {
  const values={},sheet=sheet_(ss,PARTY_.config);
  const height=typeof sheet.getMaxRows==='function'?Math.min(12,Math.max(0,sheet.getMaxRows()-26)):12;
  if(height) sheet.getRange(27,2,height,2).getValues().forEach(function(row){if(row[0]) values[String(row[0])]=row[1];});
  return {
    enabled:enabled_(values.hotpot_enabled),title:String(values.hotpot_title || '鴛鴦鍋物點餐'),date:dateText_(values.hotpot_date),note:String(values.hotpot_note || ''),
    broths:[{id:'spicy',label:String(values.broth_spicy || '麻辣鍋')},{id:'pickled',label:String(values.broth_pickled || '酸菜白肉鍋')},{id:'tomato',label:String(values.broth_tomato || '田野番茄鍋')},{id:'kombu',label:String(values.broth_kombu || '昆布鍋')}],
    staples:[{id:'rice',label:String(values.staple_rice || '白飯')},{id:'noodles',label:String(values.staple_noodles || '冬粉')}],
    meats:[{id:'beef',label:String(values.meat_beef || '小肥牛')},{id:'pork',label:String(values.meat_pork || '梅花豬')}]
  };
}
function mealDefinitions_(ss) {
  return sheet_(ss,PARTY_.config).getRange(20,2,3,5).getValues().map(function(row,i){
    const id=String(row[0] || '').trim(), label=String(row[1] || '').trim();
    if(id!=='meal'+(i+1) || (enabled_(row[2]) && !label)) fail_('CONFIGURATION','餐別識別碼需維持 meal1、meal2、meal3；請確認餐別名稱。');
    return {id:id,label:label || '餐別 '+(i+1),enabled:enabled_(row[2]),date:dateText_(row[3]),note:String(row[4] || '')};
  });
}
function text_(value,label,max) { if(value==null) return ''; if(typeof value!=='string') fail_('VALIDATION',label+'格式不正確。'); const result=value.trim(); if(result.length>max) fail_('VALIDATION',label+'內容過長。'); return result; }
function count_(value,label,max) { if(!Number.isSafeInteger(value) || value<0 || value>max) fail_('VALIDATION',label+'請填寫 0 至 '+max+' 的整數。'); return value; }
function decision_(value,label) { if(['yes','no','undecided'].indexOf(value)<0) fail_('VALIDATION','請確認'+label+'。'); return value; }
function unknownKeys_(object,keys) { if(!object || typeof object!=='object' || Array.isArray(object) || Object.keys(object).some(function(k){return keys.indexOf(k)<0;})) fail_('VALIDATION','回填資料格式不正確。'); }
function numbers_(decision,source,label) {
  if(decision==='no') return {adults:0,children:0,infants:0};
  if(decision==='undecided') return {adults:null,children:null,infants:null};
  const counts={adults:count_(source.adults,label+'成人',20),children:count_(source.children,label+'兒童',20),infants:count_(source.infants,label+'嬰兒',20)};
  const total=counts.adults+counts.children+counts.infants;
  if(total<1 || total>20) fail_('VALIDATION',label+'總人數需為 1 至 20 人。');
  return counts;
}
function normalize_(input,config,previous) {
  unknownKeys_(input,['stay','adults','children','infants','cribs','bedNeeds','guests','diet','contact','notes','meals','hotpot','transport','childSupplies','childAges']);
  if(typeof input.transport==='undefined' || typeof input.childSupplies==='undefined' || typeof input.childAges==='undefined') fail_('CONFIG_CHANGED','表單已新增車號、兒童用品與孩童年齡欄位，請重新載入後確認再送出。');
  const stay=decision_(input.stay,'住宿意願'), counts=numbers_(stay,input,'住宿');
  const payload={stay:stay,adults:counts.adults,children:counts.children,infants:counts.infants,cribs:0,bedNeeds:text_(input.bedNeeds,'床位需求',500),guests:text_(input.guests,'同行者與年齡',2000),diet:text_(input.diet,'餐食需求',1000),contact:text_(input.contact,'聯絡方式',200),notes:text_(input.notes,'備註',2000),meals:[]};
  if(!Array.isArray(input.meals) || input.meals.length>30) fail_('VALIDATION','用餐資訊格式不正確。');
  const active={}; config.meals.forEach(function(meal){active[meal.id]=meal;});
  const byId={};
  input.meals.forEach(function(meal){
    unknownKeys_(meal,['id','attendance','adults','children','infants']);
    if(typeof meal.id!=='string' || !active[meal.id] || byId[meal.id]) fail_('CONFIG_CHANGED','餐別設定已更新，請重新載入後確認用餐資訊。');
    const attendance=decision_(meal.attendance,'用餐意願'), n=numbers_(attendance,meal,'用餐');
    byId[meal.id]={id:meal.id,attendance:attendance,adults:n.adults,children:n.children,infants:n.infants};
  });
  config.meals.forEach(function(meal){if(!byId[meal.id]) fail_('CONFIG_CHANGED','餐別設定已更新，請重新載入後確認用餐資訊。'); payload.meals.push(byId[meal.id]);});
  // Historical replies for disabled meals remain saved, but are not displayed as current meals.
  if(previous && Array.isArray(previous.meals)) previous.meals.forEach(function(meal){if(!active[meal.id]) payload.meals.push(meal);});
  payload.transport=normalizeTransport_(input.transport);
  const expectedAges=expectedChildCounts_(payload,active);
  payload.childSupplies=normalizeChildSupplies_(input.childSupplies,expectedAges.children+expectedAges.infants>0,input.cribs,payload);
  payload.childAges=normalizeChildAges_(input.childAges,payload.childSupplies.attendance,expectedAges);
  if(config.hotpot && config.hotpot.enabled) {
    if(typeof input.hotpot==='undefined') fail_('CONFIG_CHANGED','表單已新增鍋物點餐欄位，請重新載入後確認再送出。');
    payload.hotpot=normalizeHotpot_(input.hotpot,config.hotpot);
  }
  else if(previous && previous.hotpot) payload.hotpot=previous.hotpot;
  return payload;
}
function expectedChildCounts_(payload,activeMeals) {
  const result={children:payload.stay==='yes'?payload.children:0,infants:payload.stay==='yes'?payload.infants:0};
  payload.meals.forEach(function(meal){
    if(activeMeals[meal.id] && meal.attendance==='yes') {
      result.children=Math.max(result.children,meal.children);
      result.infants=Math.max(result.infants,meal.infants);
    }
  });
  return result;
}
function normalizeChildAges_(input,attendance,expected) {
  unknownKeys_(input,['children','infants']);
  const result={children:[],infants:[]};
  if(attendance!=='yes') return result;
  if(!Array.isArray(input.children) || !Array.isArray(input.infants) || input.children.length>20 || input.infants.length>20) fail_('VALIDATION','請逐位選擇兒童年齡與嬰兒月齡。');
  if(expected.children+expected.infants>0) {
    if(input.children.length!==expected.children || input.infants.length!==expected.infants) fail_('VALIDATION','孩童年齡筆數與住宿／用餐人數不一致，請重新確認每位兒童與嬰兒。');
  } else if(input.children.length+input.infants.length<1 || input.children.length+input.infants.length>20) fail_('VALIDATION','有兒童／嬰兒同行時，請新增並選擇 1 至 20 位孩童的年齡。');
  ['children','infants'].forEach(function(key){
    for(let i=0;i<input[key].length;i++) result[key].push(count_(input[key][i],key==='children'?'兒童年齡（歲）':'嬰兒月齡（月）',key==='children'?17:35));
  });
  return result;
}
function childAgeSummary_(ages) {
  if(!ages) return '';
  const summary=[];
  if(ages.children.length) summary.push('兒童：'+ages.children.join('、')+' 歲');
  if(ages.infants.length) summary.push('嬰兒：'+ages.infants.join('、')+' 個月');
  return summary.join('；');
}
function normalizeTransport_(input) {
  unknownKeys_(input,['driving','plates','platesPending']);
  const driving=decision_(input.driving,'是否自行開車');
  if(driving!=='yes') return {driving:driving,plates:[],platesPending:false};
  if(typeof input.platesPending!=='boolean' || !Array.isArray(input.plates) || input.plates.length>5) fail_('VALIDATION','請確認車牌號碼，最多可填 5 台車。');
  const plates=[];
  input.plates.forEach(function(value){
    if(typeof value!=='string' || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)) fail_('VALIDATION','車牌號碼格式不正確。');
    const plate=value.normalize('NFKC').trim().toUpperCase().replace(/[ \t]+/g,' ');
    if(!plate || plate.length>20 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029<>=`"'\\]/.test(plate)) fail_('VALIDATION','車牌號碼請填寫 1 至 20 個字元，不要加入換行或特殊指令。');
    if(plates.indexOf(plate)<0) plates.push(plate);
  });
  if(!plates.length && !input.platesPending) fail_('VALIDATION','請填寫車牌號碼，或勾選車號稍後補。');
  return {driving:driving,plates:plates,platesPending:input.platesPending};
}
function normalizeChildSupplies_(input,countedChildren,cribs,payload) {
  const keys=['bedRails','bathtubs','sterilizers','bottleWarmers','highChairs'];
  unknownKeys_(input,['attendance','needs','other'].concat(keys));
  const selectedAttendance=decision_(input.attendance,'是否有兒童／嬰兒同行');
  const attendance=countedChildren?'yes':selectedAttendance;
  const selectedNeeds=decision_(input.needs,'兒童用品需求');
  const needs=attendance==='yes'?selectedNeeds:attendance==='no'?'no':'undecided';
  const result={attendance:attendance,needs:needs};
  const labels=['床圍／床邊護欄','嬰兒澡盆','奶瓶消毒鍋','溫奶器','兒童餐椅'];
  keys.forEach(function(key,i){result[key]=attendance==='yes' && needs==='yes'?count_(input[key],labels[i],5):0;});
  result.other=attendance==='yes' && needs==='yes'?text_(input.other,'其他兒童用品',500):'';
  payload.cribs=attendance==='yes' && needs==='yes' && payload.stay==='yes'?count_(cribs,'嬰兒床',5):0;
  if(payload.cribs>payload.adults+payload.children+payload.infants) fail_('VALIDATION','嬰兒床數不能超過住宿總人數。');
  if(needs==='yes' && !result.other && payload.cribs===0 && !keys.some(function(key){return result[key]>0;})) fail_('VALIDATION','請至少選擇一項兒童用品，或改選不需要／尚未確定。');
  return result;
}
function assertExtendedView_(ss) {
  const sheet=sheet_(ss,PARTY_.main);
  if(typeof sheet.getMaxColumns==='function' && sheet.getMaxColumns()<22+PARTY_EXT_HEADERS_.length) fail_('CONFIGURATION','車號與兒童用品欄位尚未設定完成，請聯絡負責人。');
  const headers=sheet.getRange(5,23,1,PARTY_EXT_HEADERS_.length).getValues()[0];
  if(PARTY_EXT_HEADERS_.some(function(header,i){return headers[i]!==header;})) fail_('CONFIGURATION','車號與兒童用品欄位需要管理者確認，請稍後再試。');
}
function extendedView_(payload) {
  const t=payload.transport,c=payload.childSupplies,ages=payload.childAges,decisionWords={yes:'是',no:'否',undecided:'未定'},needWords={yes:'需要',no:'不需要',undecided:'未定'};
  const summary=[];
  if(c && c.needs==='yes') {
    [['cribs','嬰兒床','床'],['bedRails','床圍／床邊護欄','組'],['bathtubs','嬰兒澡盆','個'],['sterilizers','奶瓶消毒鍋','台'],['bottleWarmers','溫奶器','台'],['highChairs','兒童餐椅','張']].forEach(function(item){const count=item[0]==='cribs'?payload.cribs:c[item[0]];if(count>0) summary.push(item[1]+' '+count+' '+item[2]);});
    if(c.other) summary.push('其他：'+c.other);
  }
  return [t?decisionWords[t.driving]:'',t?t.plates.join('\n'):'',t && t.driving==='yes'?(t.platesPending?'是':'否'):'',c?decisionWords[c.attendance]:'',c?needWords[c.needs]:'',c?c.bedRails:'',c?c.bathtubs:'',c?c.sterilizers:'',c?c.bottleWarmers:'',c?c.highChairs:'',c?c.other:'',c?(summary.length?summary.join('；'):c.attendance==='no'?'無兒童／嬰兒同行':c.attendance==='undecided'?'同行情形待確認':needWords[c.needs]):'',ages?ages.children.join('、'):'',ages?ages.infants.join('、'):'',childAgeSummary_(ages)];
}
function normalizeHotpot_(input,config) {
  unknownKeys_(input,['attendance','servings','broths','rice','noodles','beef','pork']);
  const attendance=decision_(input.attendance,'鍋物用餐意願');
  if(attendance!=='yes') {
    const value=attendance==='no'?0:null;
    return {attendance:attendance,servings:value,broths:[],rice:value,noodles:value,beef:value,pork:value};
  }
  const servings=count_(input.servings,'本組鍋物餐份',20);
  if(servings<1) fail_('VALIDATION','參加鍋物用餐時，本組餐份需為 1 至 20 份。');
  const rice=count_(input.rice,'白飯份數',20),noodles=count_(input.noodles,'冬粉份數',20),beef=count_(input.beef,'小肥牛份數',20),pork=count_(input.pork,'梅花豬份數',20);
  if(rice+noodles!==servings) fail_('VALIDATION','白飯與冬粉的合計，需等於本組鍋物餐份。');
  if(beef+pork!==servings) fail_('VALIDATION','小肥牛與梅花豬的合計，需等於本組鍋物餐份。');
  const valid=config.broths.map(function(item){return item.id;});
  if(!Array.isArray(input.broths) || input.broths.length!==2 || input.broths[0]===input.broths[1] || input.broths.some(function(id){return typeof id!=='string' || valid.indexOf(id)<0;})) fail_('VALIDATION','請選擇兩種不同的鍋物湯底。');
  return {attendance:attendance,servings:servings,broths:input.broths.slice().sort(),rice:rice,noodles:noodles,beef:beef,pork:pork};
}
function literal_(value) { return typeof value==='string' && /^[\s]*[=+@-]/.test(value) ? "'"+value : value; }
function displayed_(value,expected) { return value===expected || value===literal_(expected); }
function mealText_(payload,config) {
  const words={yes:'參加',no:'不參加',undecided:'未定'};
  return config.meals.map(function(meal){const item=payload.meals.find(function(x){return x.id===meal.id;}); if(!item) return meal.label+'：尚未回填'; return meal.label+'：'+words[item.attendance]+(item.attendance==='yes'?'；成人 '+item.adults+'、兒童 '+item.children+'、嬰兒 '+item.infants:'');}).join('\n');
}
function writeView_(ss,id,record,config) {
  const main=sheet_(ss,PARTY_.main), group=group_(ss,id), p=record.payload;
  assertExtendedView_(ss);
  const stayWords={yes:'住宿',no:'不住宿',undecided:'未定'};
  const values=[p.stay==='undecided'?'待確認':'已回填',stayWords[p.stay],p.adults==null?'':p.adults,p.children==null?'':p.children,p.infants==null?'':p.infants,p.cribs==null?'':p.cribs,p.bedNeeds,p.guests,p.diet,p.contact,p.notes,record.updatedAt,record.version];
  const mealSummary=mealText_(p,config);
  main.getRange(group.row,8,1,13).setValues([values.map(literal_)]);
  main.getRange(group.row,22).setValue(literal_(mealSummary));
  const extended=extendedView_(p);
  main.getRange(group.row,23,1,PARTY_EXT_HEADERS_.length).setValues([extended.map(literal_)]);
  SpreadsheetApp.flush();
  const actual=main.getRange(group.row,2,1,21).getValues()[0];
  const formulas=main.getRange(group.row,8,1,13).getFormulas()[0];
  if(String(actual[0])!==id || values.some(function(value,i){return !displayed_(actual[i+6],value);}) || !displayed_(actual[20],mealSummary) || formulas.some(Boolean) || main.getRange(group.row,22).getFormula()) fail_('VERIFY','回覆已收到，但顯示資料尚未核對完成，請保留畫面並重試。');
  const actualExtended=main.getRange(group.row,23,1,PARTY_EXT_HEADERS_.length).getValues()[0];
  if(extended.some(function(value,i){return !displayed_(actualExtended[i],value);}) || main.getRange(group.row,23,1,PARTY_EXT_HEADERS_.length).getFormulas()[0].some(Boolean)) fail_('VERIFY','車號與兒童用品已收到，但讀回核對尚未完成，請保留畫面並重試。');
  writeMeals_(ss,id,record);
  writeHotpot_(ss,id,record,config);
}
function writeHotpot_(ss,id,record,config) {
  const sheet=ss.getSheetByName(PARTY_.hotpot), hotpot=record.payload.hotpot;
  if(!sheet) {if((config.hotpot && config.hotpot.enabled) || hotpot) fail_('CONFIGURATION','鍋物點餐資料頁尚未設定完成，請聯絡負責人。');return;}
  const matches=[];
  rows_(sheet,6,2,15).forEach(function(row,i){if(String(row[0])===id) matches.push(i+6);});
  if(matches.length!==1) fail_('CONFIGURATION','鍋物點餐組別識別碼需要管理者確認。');
  const labels={}; config.hotpot.broths.forEach(function(item){labels[item.id]=item.label;});
  const words={yes:'參加',no:'不參加',undecided:'未定'};
  const broths=hotpot && Array.isArray(hotpot.broths)?hotpot.broths:[];
  const values=[hotpot?words[hotpot.attendance]:'未回填',hotpot && hotpot.servings!=null?hotpot.servings:'',broths[0]?labels[broths[0]]:'',broths[1]?labels[broths[1]]:'',hotpot && hotpot.rice!=null?hotpot.rice:'',hotpot && hotpot.noodles!=null?hotpot.noodles:'',hotpot && hotpot.beef!=null?hotpot.beef:'',hotpot && hotpot.pork!=null?hotpot.pork:'',record.payload.diet,hotpot?record.updatedAt:'',hotpot?record.version:0,broths.join('+')];
  sheet.getRange(matches[0],5,1,12).setValues([values.map(literal_)]);
  SpreadsheetApp.flush();
  const actual=sheet.getRange(matches[0],2,1,15).getValues()[0];
  if(String(actual[0])!==id || values.some(function(value,i){return !displayed_(actual[i+3],value);}) || sheet.getRange(matches[0],5,1,12).getFormulas()[0].some(Boolean)) fail_('VERIFY','鍋物餐點已收到，但讀回核對尚未完成，請保留畫面並重試。');
}
function writeMeals_(ss,id,record) {
  const sheet=sheet_(ss,PARTY_.meals), all=rows_(sheet,6,2,10), words={yes:'參加',no:'不參加',undecided:'未定'};
  const plans=mealDefinitions_(ss).map(function(def){
    const matches=[]; all.forEach(function(row,i){if(String(row[0])===id && String(row[2])===def.id) matches.push(i+6);});
    if(matches.length!==1) fail_('CONFIGURATION','用餐明細識別碼需要管理者確認。');
    const item=record.payload.meals.find(function(meal){return meal.id===def.id;});
    const values=[def.label,item?words[item.attendance]:'未確認',item && item.adults!=null?item.adults:'',item && item.children!=null?item.children:'',item && item.infants!=null?item.infants:'',item?record.updatedAt:'',item?record.version:0];
    return {row:matches[0],id:def.id,values:values};
  });
  plans.forEach(function(plan){sheet.getRange(plan.row,5,1,7).setValues([plan.values.map(literal_)]);});
  SpreadsheetApp.flush();
  plans.forEach(function(plan){const actual=sheet.getRange(plan.row,2,1,10).getValues()[0]; if(String(actual[0])!==id || String(actual[2])!==plan.id || plan.values.some(function(value,i){return !displayed_(actual[i+3],value);}) || sheet.getRange(plan.row,5,1,7).getFormulas()[0].some(Boolean)) fail_('VERIFY','用餐資料核對尚未完成，請保留畫面並重試。');});
}
function auditOnce_(ss,id,record) {
  const audit=sheet_(ss,PARTY_.audit);
  const existing=rows_(audit,2,1,6).some(function(row){return String(row[1])===id && String(row[3])===record.requestId;});
  if(!existing) audit.appendRow([record.updatedAt,id,record.version,record.requestId,'回填儲存','版本 '+record.version]);
}

/** Run only from the editor. Trailing underscore blocks google.script.run access. */
function adminSetupInvitations_() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(5000)) throw new Error('目前正在處理回覆，請稍後重試。');
  try {
    const ss=spreadsheet_(), main=sheet_(ss,PARTY_.main), invites=sheet_(ss,PARTY_.invites), raw=sheet_(ss,PARTY_.raw);
    const groups=groups_(ss), old=rows_(invites,2,1,3), byId={}, usedHashes={};
    old.forEach(function(row){if(!row[0]) return; const id=String(row[0]); if(byId[id]) throw new Error('邀請識別碼重複，請先核對。'); byId[id]=row; if(row[1]) usedHashes[String(row[1])]=true;});
    const properties=PropertiesService.getScriptProperties();
    const pages=properties.getProperty('PAGES_URL') || PARTY_.pages;
    if(!/^https:\/\/[^?#]+\/$/.test(pages)) throw new Error('PAGES_URL 需為 HTTPS 網址並以 / 結尾。');
    // A temporary private checkpoint allows a failed initialization to resume safely.
    groups.forEach(function(group){const prior=byId[group.id],link=String(group.values[19] || ''),pending=properties.getProperty('PENDING_INVITE_'+group.id),match=/#token=([a-f0-9]{64})$/.exec(link); if(prior && prior[1]) {if(match && equal_(sha_(match[1]),String(prior[1]))) return; if(!link && pending && equal_(sha_(pending),String(prior[1]))) return; throw new Error('已有邀請連結與憑證不一致；停止以保留原連結。');} else if(link && (!match || !pending || match[1]!==pending)) throw new Error('已有專屬連結但缺少憑證；停止以免覆蓋。');});
    const rawIds=rows_(raw,2,1,5).map(function(row){return String(row[0]);});
    const output=[], links=[];
    groups.forEach(function(group){
      let prior=byId[group.id], link=String(group.values[19] || '');
      if(!prior || !prior[1]) {
        const token=properties.getProperty('PENDING_INVITE_'+group.id) || (Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase(), hash=sha_(token);
        if(!/^[a-f0-9]{64}$/.test(token) || usedHashes[hash]) throw new Error('無法產生唯一邀請連結。');
        properties.setProperty('PENDING_INVITE_'+group.id,token);
        usedHashes[hash]=true; prior=[group.id,hash,'是']; link=pages+'#token='+token;
      } else if(!link) link=pages+'#token='+properties.getProperty('PENDING_INVITE_'+group.id);
      output.push(prior); links.push({row:group.row,link:link});
      if(rawIds.indexOf(group.id)<0) raw.appendRow([group.id,0,'','','']);
    });
    // Keep unused entries disabled rather than silently deleting their identity.
    old.forEach(function(row){if(row[0] && !groups.some(function(g){return g.id===String(row[0]);})) output.push([row[0],row[1],'否']);});
    if(output.length) invites.getRange(2,1,output.length,3).setValues(output);
    links.forEach(function(item){main.getRange(item.row,21).setValue(item.link);});
    const cfg=sheet_(ss,PARTY_.config); cfg.getRange(13,3).setValue(pages);
    const webapp=ScriptApp.getService().getUrl(); if(webapp) cfg.getRange(14,3).setValue(webapp);
    invites.hideSheet(); raw.hideSheet(); SpreadsheetApp.flush();
    links.forEach(function(item){if(main.getRange(item.row,21).getValue()!==item.link) throw new Error('邀請連結讀回核對失敗。');});
    groups.forEach(function(group){properties.deleteProperty('PENDING_INVITE_'+group.id);});
    return {ok:true,groups:groups.length,linksCreated:groups.filter(function(g){return !g.values[19];}).length};
  } finally {if(lock.hasLock()) lock.releaseLock();}
}

/** Rebuild human-readable rows after changing meal labels or recovering an interrupted write. */
function adminRefreshViews_() {
  const lock=LockService.getScriptLock(); if(!lock.tryLock(5000)) throw new Error('請稍後重試。');
  try {const ss=spreadsheet_(),config=config_(ss); let count=0; groups_(ss).forEach(function(group){const record=record_(ss,group.id); if(record.payload){writeView_(ss,group.id,record,config);count++;}}); return {ok:true,refreshed:count};}
  finally {if(lock.hasLock()) lock.releaseLock();}
}
