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
assert.match(html, /CONFIG_CHANGED/);
assert.doesNotMatch(html, /localStorage|sessionStorage|innerHTML\s*=/);

// Exercise real portal handlers with a small DOM stand-in: navigating to a
// same-document invitation must open the form, without discarding another form.
function portalHarness(initialHash = '') {
  const elements = new Map();
  const events = {};
  const prompts = [];
  let confirmResult = false;
  const location = {pathname:'/party/', search:'', hash:initialHash};
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      hidden: ['portal-error','frame-help','full-screen-link'].includes(id),
      value:'', textContent:'', srcWrites:0, events:{},
      addEventListener(name, fn) { this.events[name] = fn; },
      removeAttribute(name) { delete this[name]; },
      focus() { this.focused = true; }
    });
    return elements.get(id);
  }
  const frame = element('registration-frame');
  Object.defineProperty(frame, 'src', {configurable:true,get(){return this.savedSrc;},set(value){this.savedSrc=value;this.srcWrites++;}});
  const window = {
    PARTY_CONFIG:{webAppUrl:'https://script.google.com/macros/s/example/exec'},
    addEventListener(name, fn) { events[name] = fn; },
    setTimeout() {},
    confirm(message) { prompts.push(message); return confirmResult; }
  };
  const history = {replaceState(_state,_title,url){location.hash=new URL(url,'https://example.org').hash;}};
  const sandbox = vm.createContext({window,location,history,document:{getElementById:element},URL,URLSearchParams,encodeURIComponent});
  vm.runInContext(fs.readFileSync(path.join(root,'assets','portal.js'),'utf8'),sandbox);
  return {element,location,prompts,navigate(hash){location.hash=hash;events.hashchange();},confirm(value){confirmResult=value;}};
}
const portal = portalHarness();
assert.equal(portal.element('registration-frame').src, 'https://script.google.com/macros/s/example/exec');
portal.confirm(true);
portal.navigate('#token='+token);
assert.equal(portal.element('app-panel').hidden, false);
assert.equal(portal.element('registration-frame').src.endsWith('?invite='+token), true);
assert.equal(portal.prompts.length, 1);
const firstWrites = portal.element('registration-frame').srcWrites;
portal.navigate('#token='+token);
assert.equal(portal.element('registration-frame').srcWrites, firstWrites);
const otherToken = 'b'.repeat(64);
portal.confirm(false);
portal.navigate('#token='+otherToken);
assert.equal(portal.location.hash, '#token='+token);
assert.equal(portal.element('registration-frame').srcWrites, firstWrites);
assert.equal(portal.prompts.length, 2);
portal.confirm(true);
portal.navigate('#invite='+otherToken);
assert.equal(portal.location.hash, '#token='+otherToken);
assert.equal(portal.element('registration-frame').src.endsWith('?invite='+otherToken), true);
portal.confirm(false);
portal.navigate('#token=invalid');
assert.equal(portal.location.hash, '#token='+otherToken);
assert.equal(portal.element('app-panel').hidden, false);
portal.confirm(false);
portal.navigate('');
assert.equal(portal.location.hash, '#token='+otherToken);
portal.confirm(true);
portal.navigate('');
assert.equal(portal.element('registration-frame').src, 'https://script.google.com/macros/s/example/exec');
assert.equal(portal.location.hash, '');
assert.equal(portalHarness('#token='+token).element('registration-frame').src.endsWith('?invite='+token), true);
const invalidPortal = portalHarness('#token=invalid');
assert.equal(invalidPortal.element('registration-frame').src, 'https://script.google.com/macros/s/example/exec');
assert.doesNotMatch(html, /id="access-code"|專屬連結／填寫代碼/);
assert.match(html, /id="participant-select"/);
assert.match(html, /此入口不驗證身分/);
console.log('Frontend checks passed: syntax, input rules, name-entry markup, default form load, legacy links, cancellation and form preservation.');
