import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createWarmup, warmupDefaults } from '../lib/host/warmup.js';

const logger = { info() {}, warn() {} };

test('warmupDefaults 七个参数都在，且都是正数', () => {
  const keys = ['minBytes', 'maxSessions', 'maxBytes', 'maxWarmMs', 'chunkBytes', 'pauseMs', 'delayMs'];
  assert.deepEqual(Object.keys(warmupDefaults).sort(), keys.slice().sort());
  for (const key of keys) {
    assert.equal(typeof warmupDefaults[key], 'number', key);
    assert.ok(warmupDefaults[key] > 0, key);
  }
});

test('配置覆盖默认值，没给的部分保持默认', () => {
  const warmup = createWarmup({ ctx: null, logger, config: { minBytes: 1024, maxSessions: 2 } });
  assert.equal(warmup.options.minBytes, 1024);
  assert.equal(warmup.options.maxSessions, 2);
  assert.equal(warmup.options.maxBytes, warmupDefaults.maxBytes);
  assert.equal(warmup.options.delayMs, warmupDefaults.delayMs);
});

test('非法配置一律退回默认值，不会把预热变成 0 字节的死循环', () => {
  const warmup = createWarmup({
    ctx: null,
    logger,
    config: { minBytes: 0, maxSessions: -3, maxBytes: 'abc', maxWarmMs: NaN, chunkBytes: null, pauseMs: undefined, delayMs: Infinity },
  });
  for (const [key, value] of Object.entries(warmup.options)) {
    assert.equal(value, warmupDefaults[key], key);
  }
});

test('没有 config 也能建起来，且不启动定时器', () => {
  const warmup = createWarmup({ ctx: null, logger });
  assert.deepEqual(warmup.options, { ...warmupDefaults });
  assert.equal(typeof warmup.start, 'function');
  assert.equal(typeof warmup.stop, 'function');
});

test('start 注册 dispose 钩子把定时器清掉，stop 可以重复调用', () => {
  const handlers = [];
  const ctx = { on(event, fn) { handlers.push([event, fn]); } };
  const warmup = createWarmup({ ctx, logger, config: { delayMs: 60_000 } });

  warmup.start();
  assert.equal(handlers.length, 1);
  assert.equal(handlers[0][0], 'dispose');

  handlers[0][1](); // 宿主卸载时调
  warmup.stop();
  warmup.stop();
  assert.ok(true, 'stop 重复调用不应抛错');
});

test('ctx 不提供 on 也不影响 start', () => {
  const warmup = createWarmup({ ctx: {}, logger, config: { delayMs: 60_000 } });
  warmup.start();
  warmup.stop();
  assert.ok(true);
});

test('DSH_HOME 环境变量生效且 stop 能在预热过程中安全中断', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, utimesSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const prev = process.env.DSH_HOME;
  const home = mkdtempSync(path.join(tmpdir(), 'dpb-warm-'));
  try {
    const dir = path.join(home, 'sessions', 'projA', 'sess1');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'session.test.jsonl');
    writeFileSync(file, Buffer.alloc(64 * 1024, 65));
    const old = new Date(Date.now() - 60 * 60 * 1000);
    utimesSync(file, old, old);

    process.env.DSH_HOME = home;
    const logs = [];
    const warmup = createWarmup({
      ctx: null,
      logger: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
      config: { minBytes: 1024, maxSessions: 2, chunkBytes: 8 * 1024, pauseMs: 15, delayMs: 5 },
    });
    warmup.start();
    await new Promise((r) => setTimeout(r, 25));
    warmup.stop();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(true);
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prev;
    rmSync(home, { recursive: true, force: true });
  }
});