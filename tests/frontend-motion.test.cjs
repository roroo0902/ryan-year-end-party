'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'gas', 'Index.html'), 'utf8');
const staticHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const motion = html.match(/<script data-motion>([\s\S]*?)<\/script>/);
assert.ok(motion, 'Decorative motion has an isolated script.');
new vm.Script(motion[1]);
assert.equal(staticHtml.match(/<script data-motion>([\s\S]*?)<\/script>/)[1], motion[1], 'GAS and static pages share motion behavior.');

function harness(options = {}) {
  const nodes = new Map();
  const documentEvents = {};
  const windowEvents = {};
  const storageReads = [];
  const storageWrites = [];
  const storage = new Map(Object.entries(options.storage || {}));
  let mediaListener;
  const media = {matches:!!options.reduced, media:'(prefers-reduced-motion: reduce)'};
  if(options.legacyMedia) media.addListener = fn => {mediaListener = fn;};
  else media.addEventListener = (name, fn) => {assert.equal(name, 'change'); mediaListener = fn;};
  function node(id) {
    if(!nodes.has(id)) nodes.set(id, {
      id, textContent:'', disabled:false, dataset:{}, attrs:{}, events:{},
      setAttribute(name, value){this.attrs[name] = String(value);},
      getAttribute(name){return this.attrs[name] ?? null;},
      removeAttribute(name){delete this.attrs[name];},
      addEventListener(name, fn){this.events[name] = fn;}
    });
    return nodes.get(id);
  }
  const documentElement = node('documentElement');
  const document = {
    hidden:!!options.hidden, documentElement,
    getElementById:node,
    addEventListener(name, fn){documentEvents[name] = fn;}
  };
  const localStorage = {
    getItem(key){storageReads.push(key); if(options.blockStorage)throw new Error('Storage blocked');return storage.get(key) ?? null;},
    setItem(key,value){if(options.blockStorage)throw new Error('Storage blocked');storageWrites.push([key,value]);storage.set(key,String(value));}
  };
  const window = {
    localStorage,
    addEventListener(name, fn){windowEvents[name] = fn;}
  };
  if(!options.noMedia) window.matchMedia = query => {assert.match(query,/prefers-reduced-motion/);return media;};
  vm.runInContext(motion[1], vm.createContext({window,document,localStorage}));
  return {
    node, root:documentElement, storage, storageReads, storageWrites,
    click(){assert.equal(node('motion-toggle').disabled,false);assert.ok(node('motion-toggle').events.click);node('motion-toggle').events.click();},
    reduce(value){media.matches=value;assert.ok(mediaListener, 'Listen for system preference changes.');mediaListener({matches:value});},
    visibility(value){document.hidden=value;assert.ok(documentEvents.visibilitychange);documentEvents.visibilitychange();}
  };
}

const normal = harness();
assert.equal(normal.root.dataset.motion,'on');
assert.equal(normal.node('motion-toggle').getAttribute('aria-pressed'),'true');
normal.click();
assert.equal(normal.root.dataset.motion,'off');
assert.equal(normal.node('motion-toggle').getAttribute('aria-pressed'),'false');
assert.equal(normal.storage.get('ryan-party-motion'),'off');
normal.click();
assert.equal(normal.root.dataset.motion,'on');
assert.equal(normal.storage.get('ryan-party-motion'),'on');
assert.deepEqual([...new Set(normal.storageReads)],['ryan-party-motion']);
assert.ok(normal.storageWrites.every(([key,value])=>key==='ryan-party-motion'&&['on','off'].includes(value)), 'Never persist registration details in decorative preferences.');

const remembered = harness({storage:{'ryan-party-motion':'off'}});
assert.equal(remembered.root.dataset.motion,'off');
remembered.visibility(true);
assert.equal(remembered.root.dataset.pageHidden,'true');
remembered.visibility(false);
assert.equal(remembered.root.dataset.pageHidden,'false');
assert.equal(remembered.root.dataset.motion,'off', 'Returning to tab must retain manual pause.');

const reduced = harness({reduced:true, storage:{'ryan-party-motion':'on'}});
assert.equal(reduced.root.dataset.motion,'off', 'System reduced motion overrides a saved on preference.');
assert.equal(reduced.node('motion-toggle').disabled,true);
assert.equal(reduced.node('motion-toggle').getAttribute('aria-pressed'),'false');
reduced.reduce(false);
assert.equal(reduced.root.dataset.motion,'on');
assert.equal(reduced.node('motion-toggle').disabled,false);
reduced.click();
reduced.reduce(true);
reduced.reduce(false);
assert.equal(reduced.root.dataset.motion,'off', 'Manual off survives a system preference round trip.');

const blocked = harness({blockStorage:true});
blocked.click();
assert.equal(blocked.root.dataset.motion,'off', 'Blocked storage must not prevent manual pause.');
const legacy = harness({legacyMedia:true});
legacy.reduce(true);
assert.equal(legacy.root.dataset.motion,'off');
const noMedia = harness({noMedia:true});
noMedia.click();
assert.equal(noMedia.root.dataset.motion,'off');
const hidden = harness({hidden:true});
assert.equal(hidden.root.dataset.pageHidden,'true');
assert.equal(harness({storage:{'ryan-party-motion':'unexpected'}}).root.dataset.motion,'on');

console.log('Motion checks passed: isolated shared script, manual preference, reduced motion changes, visibility, storage failures and legacy media listeners.');
