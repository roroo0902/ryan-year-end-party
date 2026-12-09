'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'gas', 'Index.html'), 'utf8');
const app = html.match(/<script data-app>([\s\S]*?)<\/script>/)[1];
new vm.Script(app);
new vm.Script(fs.readFileSync(path.join(root, 'assets', 'portal.js'), 'utf8'));
const pure = app.split('/* pure helpers:start */')[1].split('/* pure helpers:end */')[0];
const context = vm.createContext({URL, URLSearchParams});
vm.runInContext(pure, context);
const h = context;
const token = 'a'.repeat(64);
assert.equal(h.extractToken(token), token);
assert.equal(h.extractToken('https://example.org/#token=' + token), token);
assert.equal(h.extractToken('https://example.org/#invite=' + token), token);
assert.equal(h.extractToken('https://script.google.com/macros/s/example/exec?invite=' + token), token);
assert.equal(h.extractToken('javascript:alert(1)'), '');
assert.equal(h.extractToken('<img src=x onerror=alert(1)>'), '');
assert.equal(h.extractToken('http://example.org/#token=' + token), '');
assert.equal(h.extractToken('a'.repeat(63)), '');
assert.equal(h.countValue('0', '人數'), 0);
assert.equal(h.countValue('20', '人數'), 20);
for (const value of ['', null, -1, 21, 0.5, 'NaN', Infinity]) assert.throws(() => h.countValue(value, '人數'));
assert.equal(h.countValue(5, '嬰兒床', 5), 5);
assert.throws(() => h.countValue(6, '嬰兒床', 5));
const base = {stay:'yes',adults:2,children:0,infants:0,cribs:0,guests:'',meals:[]};
assert.equal(h.validatePayload(base), base);
assert.throws(() => h.validatePayload({...base,adults:0}));
assert.throws(() => h.validatePayload({...base,adults:20,children:1,guests:'兒童 5 歲'}));
assert.throws(() => h.validatePayload({...base,cribs:3}));
assert.throws(() => h.validatePayload({...base,children:1}));
assert.equal(h.validatePayload({...base,children:1,guests:'兒童 5 歲'}).children, 1);
assert.throws(() => h.validatePayload({...base,meals:[{id:'meal1',attendance:'yes',adults:0,children:0,infants:0}]}));
assert.throws(() => h.validatePayload({...base,meals:[{id:'meal1',attendance:'yes',adults:20,children:1,infants:0}],guests:'兒童 5 歲'}));
assert.throws(() => h.validatePayload({...base,stay:'no',adults:0,meals:[{id:'meal1',attendance:'yes',adults:1,children:1,infants:0}]}));
assert.equal(h.validatePayload({...base,stay:'undecided',adults:null,children:null,infants:null,cribs:null}).adults, null);
const hotpotConfig={enabled:true,broths:[{id:'spicy'},{id:'pickled'},{id:'tomato'},{id:'kombu'}]};
const hotpot={attendance:'yes',servings:2,broths:['kombu','spicy'],rice:1,noodles:1,beef:2,pork:0};
assert.equal(h.validateHotpot(hotpot,hotpotConfig),hotpot);
assert.throws(()=>h.validatePayload(base,hotpotConfig));
assert.throws(()=>h.validateHotpot({...hotpot,servings:0},hotpotConfig));
assert.throws(()=>h.validateHotpot({...hotpot,servings:21},hotpotConfig));
assert.throws(()=>h.validateHotpot({...hotpot,broths:['kombu']},hotpotConfig));
assert.throws(()=>h.validateHotpot({...hotpot,broths:['kombu','kombu']},hotpotConfig));
assert.throws(()=>h.validateHotpot({...hotpot,broths:['kombu','unknown']},hotpotConfig));
assert.throws(()=>h.validateHotpot({...hotpot,broths:['kombu','spicy','tomato']},hotpotConfig));
assert.throws(()=>h.validateHotpot({...hotpot,rice:0},hotpotConfig));
assert.throws(()=>h.validateHotpot({...hotpot,pork:1},hotpotConfig));
assert.throws(()=>h.validateHotpot({...hotpot,rice:0.5,noodles:1.5},hotpotConfig));
assert.equal(h.validateHotpot({attendance:'undecided',servings:null,broths:[],rice:null,noodles:null,beef:null,pork:null},hotpotConfig).servings,null);
assert.equal(h.validateHotpot({attendance:'no',servings:0,broths:[],rice:0,noodles:0,beef:0,pork:0},hotpotConfig).servings,0);
assert.equal(h.validateHotpot(undefined,{enabled:false}),undefined);
assert.match(html, /CONFIG_CHANGED/);
assert.doesNotMatch(html, /localStorage|sessionStorage|innerHTML\s*=/);

// Exercise the entry redirect without a browser or real invitation data.
function portalHarness(initialHash = '', options = {}) {
  const elements = new Map();
  const events = {};
  const redirects = [];
  const location = {pathname:'/party/', search:'?redirect=https://example.invalid', hash:initialHash,replace(url){
    if (options.blockNavigation) throw new Error('navigation blocked');
    redirects.push(url);
  }};
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      hidden: ['portal-error','open-form-link'].includes(id),
      textContent:''
    });
    return elements.get(id);
  }
  const window = {
    PARTY_CONFIG:{webAppUrl:options.endpoint===undefined?'https://script.google.com/macros/s/example/exec':options.endpoint},
    addEventListener(name, fn) { events[name] = fn; }
  };
  const sandbox = vm.createContext({window,location,document:{getElementById:element},URL,URLSearchParams,encodeURIComponent});
  vm.runInContext(fs.readFileSync(path.join(root,'assets','portal.js'),'utf8'),sandbox);
  return {element,location,redirects,navigate(hash){location.hash=hash;events.hashchange();}};
}
const portal = portalHarness();
const endpoint = 'https://script.google.com/macros/s/example/exec';
assert.deepEqual(portal.redirects,[endpoint]);
assert.equal(portal.element('open-form-link').href,endpoint);
assert.equal(portal.element('open-form-link').hidden,false);
portal.navigate('');
assert.equal(portal.redirects.length,1);
portal.navigate('#token='+token);
assert.equal(portal.redirects.at(-1),endpoint+'?invite='+token);
assert.equal(portal.element('open-form-link').href,endpoint+'?invite='+token);
const count=portal.redirects.length;
portal.navigate('#token='+token);
assert.equal(portal.redirects.length,count);
const otherToken = 'b'.repeat(64);
portal.navigate('#invite='+otherToken);
assert.equal(portal.redirects.at(-1),endpoint+'?invite='+otherToken);
assert.deepEqual(portalHarness('#token='+token).redirects,[endpoint+'?invite='+token]);
const invalidPortal = portalHarness('#token=invalid');
assert.deepEqual(invalidPortal.redirects,[endpoint]);
for(const invalid of ['', 'http://script.google.com/macros/s/example/exec', 'https://script.google.com.evil.invalid/macros/s/example/exec', 'https://script.google.com/macros/s/example/exec?redirect=https://evil.invalid', 'javascript:alert(1)', 'https://example.invalid/exec']) {
  const blocked=portalHarness('',{endpoint:invalid});
  assert.equal(blocked.redirects.length,0);
  assert.equal(blocked.element('portal-error').hidden,false);
  assert.equal(blocked.element('open-form-link').hidden,true);
}
const manual=portalHarness('#token='+token,{blockNavigation:true});
assert.equal(manual.redirects.length,0);
assert.equal(manual.element('open-form-link').href,endpoint+'?invite='+token);
assert.equal(manual.element('open-form-link').hidden,false);
assert.equal(manual.element('entry-spinner').hidden,true);
assert.match(manual.element('entry-help').textContent,/開啟填寫表/);
const portalHtml=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.doesNotMatch(portalHtml,/<iframe\b|registration-frame|target="_blank"/i);
assert.match(portalHtml,/<meta name="referrer" content="no-referrer">/);
assert.match(portalHtml,/rel="noreferrer"/);
assert.doesNotMatch(html, /id="access-code"|專屬連結／填寫代碼/);
assert.match(html, /id="participant-select"/);
assert.match(html, /此入口不驗證身分/);
console.log('Frontend checks passed: input rules, same-tab redirect, endpoint validation, legacy links, no repeat redirect, manual fallback and no iframe.');
