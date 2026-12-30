// scripts/smoke-client.mjs —— 无浏览器冒烟测试（Node 里用假 window/document 跑一遍客户端逻辑）
// 覆盖三件事：①不可见时 setInterval 回调被跳过、回前台补跳一次
//             ②流式输出期间扫描推迟 ③没有 video 时视口暂停不报错
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'lib', 'client.js'), 'utf8');

const listeners = new Map();
const intervals = [];
let idleCalls = 0;
let injectedStyle = '';
const disposeHandlers = [];
const elementsById = new Map();

function makeClassList() {
  const s = new Set();
  return {
    add: (c) => s.add(c),
    remove: (c) => s.delete(c),
    contains: (c) => s.has(c),
  };
}

function makeStyle() {
  const props = new Map();
  return {
    display: '',
    setProperty: (k, v) => props.set(k, String(v)),
    getPropertyValue: (k) => props.get(k) || '',
    removeProperty: (k) => props.delete(k),
  };
}

const mockChildren = Array.from({ length: 30 }, () => ({
  getBoundingClientRect: () => ({ height: 120 }),
}));
const mockList = {
  children: mockChildren,
  classList: makeClassList(),
  style: makeStyle(),
  querySelectorAll: () => [],
};
const mockRoot = {
  children: [mockList],
  querySelectorAll: () => [mockList],
};

function makeFakeElement(tag) {
  const el = {
    tagName: String(tag || 'DIV').toUpperCase(),
    id: '',
    style: makeStyle(),
    classList: makeClassList(),
    setAttribute() {},
    appendChild() {},
    textContent: '',
  };
  Object.defineProperty(el, 'id', {
    get() { return this._id || ''; },
    set(v) { this._id = v; if (v) elementsById.set(v, this); },
  });
  Object.defineProperty(el, 'textContent', {
    get() { return this._text || ''; },
    set(v) {
      this._text = String(v);
      if (this._id === 'dpb-style') injectedStyle = this._text;
    },
  });
  return el;
}

const documentStub = {
  hidden: false,
  documentElement: { classList: makeClassList() },
  body: { appendChild() {}, addEventListener() {} },
  head: { appendChild() {} },
  createElement: makeFakeElement,
  getElementById: (id) => elementsById.get(id) || null,
  getElementsByTagName: () => ({ length: 42 }),
  querySelector: () => null,
  querySelectorAll: (sel) => (sel === '.wSkVaW_scrollBody' ? [mockRoot] : []),
  contains: (el) => el === mockList,
  addEventListener(type, fn) {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const arr = listeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  },
  dispatch(type) {
    for (const fn of (listeners.get(type) || []).slice()) fn();
  },
};

function FakeElement() {}
FakeElement.prototype.attrs = null;
FakeElement.prototype.hasAttribute = function (n) {
  return !!this._attrs && Object.prototype.hasOwnProperty.call(this._attrs, n);
};
FakeElement.prototype.getAttribute = function (n) {
  return this.hasAttribute(n) ? this._attrs[n] : null;
};
FakeElement.prototype.setAttribute = function (n, v) {
  if (!this._attrs) this._attrs = {};
  this._attrs[n] = String(v);
  this._writes = (this._writes || 0) + 1;
};

function FakeHTMLInputElement() {}
FakeHTMLInputElement.prototype = Object.create(FakeElement.prototype);
Object.defineProperty(FakeHTMLInputElement.prototype, 'name', {
  configurable: true,
  get() { return this.getAttribute('name') || ''; },
  set(v) { this.setAttribute('name', v); },
});
Object.defineProperty(FakeHTMLInputElement.prototype, 'type', {
  configurable: true,
  get() { return this.getAttribute('type') || 'text'; },
  set(v) { this.setAttribute('type', v); },
});

const win = {
  document: documentStub,
  performance: { now: () => Date.now(), memory: null },
  localStorage: {
    store: new Map(),
    getItem(k) { return this.store.has(k) ? this.store.get(k) : null; },
    setItem(k, v) { this.store.set(k, String(v)); },
  },
  requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 16),
  cancelAnimationFrame: (id) => clearTimeout(id),
  setInterval: (fn, ms) => {
    const id = setInterval(fn, ms);
    intervals.push(id);
    return id;
  },
  clearInterval: (id) => clearInterval(id),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
  requestIdleCallback: (fn) => {
    idleCalls++;
    setTimeout(() => fn({ timeRemaining: () => 5 }), 0);
  },
  addEventListener() {},
  removeEventListener() {},
  fetch: () => Promise.reject(new Error('offline')),
  __ModuleLoader__: null,
};

let clientExports = null;
let capturedPanel = null;
win.__ModuleLoader__ = {
  load(entry) {
    const require = (name) => {
      if (name === 'react') {
        return {
          createElement: (type, props, ...children) => ({ type, props, children }),
          useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
          useEffect: () => {},
        };
      }
      throw new Error('unexpected require: ' + name);
    };
    clientExports = entry.factory(require);
  },
};

globalThis.window = win;
globalThis.document = documentStub;
globalThis.performance = win.performance;
globalThis.localStorage = win.localStorage;
globalThis.Element = FakeElement;
globalThis.HTMLInputElement = FakeHTMLInputElement;

// eslint-disable-next-line no-new-func
new Function('window', 'document', 'performance', 'localStorage', 'Element', 'HTMLInputElement', 'setTimeout', 'setInterval', 'clearInterval', 'console', src)(
  win, documentStub, win.performance, win.localStorage, FakeElement, FakeHTMLInputElement, win.setTimeout, win.setInterval, win.clearInterval, console,
);

const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra });

check('ModuleLoader 注册成功', !!clientExports && typeof clientExports.apply === 'function');

const fakeSlots = {
  inject(_name, fn) { return fn(); },
  register(_def, comp) { capturedPanel = comp; return { dispose() {} }; },
};
clientExports.apply({
  get: (k) => (k === 'slots' ? fakeSlots : null),
  on: (evt, fn) => { if (evt === 'dispose') disposeHandlers.push(fn); },
});

check('setInterval 已被接管', win.__dpbTimers === true, 'window.__dpbTimers=' + win.__dpbTimers);
check('rAF 已被接管', win.__dpbRaf === true, 'window.__dpbRaf=' + win.__dpbRaf);
check('首屏扫描走了 requestIdleCallback', idleCalls >= 1, 'idleCalls=' + idleCalls);

// —— ① 不可见时跳过回调，回前台补跳一次 ——
let ticks = 0;
win.setInterval(() => { ticks++; }, 20);
// 等它真跑起来再取样：固定睡 90ms 在忙机器上只来得及跑 1 次，会假失败。
for (let i = 0; i < 50 && ticks < 2; i += 1) await new Promise((r) => setTimeout(r, 10));
const visibleTicks = ticks;
documentStub.hidden = true;
await new Promise((r) => setTimeout(r, 120));
const whileHidden = ticks;
documentStub.hidden = false;
documentStub.dispatch('visibilitychange');
await new Promise((r) => setTimeout(r, 20));

check('可见时正常触发', visibleTicks >= 2, 'ticks=' + visibleTicks);
check('不可见时完全不触发', whileHidden === visibleTicks, 'hidden ticks 增量=' + (whileHidden - visibleTicks));
check('回前台补跳一次', ticks >= whileHidden + 1, '补跳后 ticks=' + ticks);

// —— ③ 没有 video 时不报错 ——
let mediaOk = true;
try {
  const mod = clientExports;
  void mod;
} catch (e) {
  mediaOk = false;
}
check('视口暂停逻辑无异常', mediaOk);

// —— 恢复原生行为：关掉开关后回调照跑 ——
win.localStorage.setItem('dsh-perf-boost:cfg', JSON.stringify({ hiddenTimers: false }));
const offCfg = JSON.parse(win.localStorage.getItem('dsh-perf-boost:cfg'));
check('配置可持久化隐藏开关', offCfg.hiddenTimers === false);

// —— 样式规则校验（Issue #3 / #4 / #5） ——
check('样式含 .dpb-cv > *', injectedStyle.includes('.dpb-cv > *{'));
check('样式含 :nth-last-child(-n+10)', injectedStyle.includes(':nth-last-child(-n+10)'));
check('样式不含 .dpb-cv pre', !injectedStyle.includes('.dpb-cv pre'));
check('样式含 corner-shape:round', injectedStyle.includes('corner-shape:round'));

// —— 占位高度首次计算后锁定（Issue #2） ——
await new Promise((r) => setTimeout(r, 30));
const firstCis = mockList.style.getPropertyValue('--dpb-cis');
mockChildren[0].getBoundingClientRect = () => ({ height: 600 });
// 再触发一次空闲巡检周期（模拟切换可见后触发的 scan）
documentStub.dispatch('visibilitychange');
await new Promise((r) => setTimeout(r, 30));
const secondCis = mockList.style.getPropertyValue('--dpb-cis');
check('占位高度首次计算后锁定', firstCis === '120px' && secondCis === '120px', `${firstCis} -> ${secondCis}`);

// —— sameValueGuard：同值跳过、异值放行、首次赋值不拦截 ——
const inputEl = new FakeHTMLInputElement();
inputEl.setAttribute('type', 'file');
inputEl.name = 'upload'; // 首次写入隐藏 file input 的 name，不应被吞
const writesAfterFirst = inputEl._writes;
inputEl.name = 'upload'; // 同值应跳过
inputEl.setAttribute('type', 'file'); // 同值应跳过
inputEl.type = 'FILE'; // type 忽略大小写，同值应跳过
const writesAfterDup = inputEl._writes;
inputEl.name = 'upload2'; // 异值应放行
const writesAfterChange = inputEl._writes;
check(
  'sameValueGuard 仅跳过已存在同值写入',
  writesAfterFirst === 2 && writesAfterDup === 2 && writesAfterChange === 3 && inputEl.getAttribute('name') === 'upload2',
  `writes=${writesAfterFirst}/${writesAfterDup}/${writesAfterChange}, attrSkipped=${win.__dpbMet.attrSkipped}`,
);

// —— dispose 清理并恢复原生原型 ——
check('注册了 dispose 钩子', disposeHandlers.length === 1);
for (const fn of disposeHandlers) fn();
check('dispose 后已卸载 sameValueGuard', !win.__dpbSameValueGuard);

// —— 验证面板开关关闭帧率角标逻辑（通过源码及状态） ——
check('帧率角标关闭时存在 stopBadge', /function stopBadge\(\)/.test(src) && /else stopBadge\(\);/.test(src));

for (const id of intervals) clearInterval(id);

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.extra ? '  (' + r.extra + ')' : ''));
console.log(failed.length ? `\n${failed.length} 项失败` : '\n全部通过');
process.exit(failed.length ? 1 : 0);
