// Tests for the JavaScript cache simulation.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { LRUCache, zipfWorkload, runCacheSimulation, uniformity } = require('../js/simulation.js');

const SMALL = { numKeys: 500, numRequests: 4000, scaleOutAt: 2000, capacity: 60, window: 200 };
const NODES = ['cache-1', 'cache-2', 'cache-3', 'cache-4'];

test('LRUCache misses, then hits', () => {
  const cache = new LRUCache(2);
  assert.equal(cache.get('a'), false);
  assert.equal(cache.get('a'), true);
});

test('LRUCache evicts the least recently used entry', () => {
  const cache = new LRUCache(2);
  cache.get('a');
  cache.get('b');
  cache.get('a');
  cache.get('c');
  assert.equal(cache.get('a'), true);
  assert.equal(cache.get('b'), false);
});

test('zipfWorkload is reproducible, in range and skewed', () => {
  const a = zipfWorkload(1000, 20000, 1.1, 7);
  assert.deepEqual(a, zipfWorkload(1000, 20000, 1.1, 7));
  assert.notDeepEqual(a, zipfWorkload(1000, 20000, 1.1, 8));
  assert.ok(a.every((k) => k < 1000));
  const count = (key) => a.reduce((n, k) => n + (k === key ? 1 : 0), 0);
  assert.ok(count(0) > count(1) && count(1) > count(50));
});

test('simulation phases and timeline add up', () => {
  const { strategies } = runCacheSimulation(SMALL);
  assert.equal(strategies.length, 2);
  for (const strategy of strategies) {
    assert.equal(strategy.timeline.length, SMALL.numRequests / SMALL.window);
    assert.equal(strategy.timeline[strategy.timeline.length - 1].end, SMALL.numRequests);
    for (const point of strategy.timeline) assert.ok(point.hitRatio >= 0 && point.hitRatio <= 1);
    for (const phase of strategy.phases) {
      assert.equal(phase.hits + phase.misses, phase.requests);
      assert.ok(phase.requests > 0);
    }
  }
});

test('both strategies behave identically until the scale-out', () => {
  const { strategies: [consistent, modulo] } = runCacheSimulation(SMALL);
  // Different routing, same cache sizes and workload: the steady state is comparable.
  assert.ok(Math.abs(consistent.phases[0].hitRatio - modulo.phases[0].hitRatio) < 0.05);
});

test('consistent hashing remaps fewer keys and keeps more hits', () => {
  const { strategies: [consistent, modulo] } = runCacheSimulation(SMALL);
  assert.ok(consistent.remapped < 0.4, `consistent remapped ${consistent.remapped}`);
  assert.ok(modulo.remapped > 0.6, `modulo remapped ${modulo.remapped}`);
  assert.ok(consistent.phases[1].hitRatio > modulo.phases[1].hitRatio);
});

test('the same seed gives the same result; a new seed does not', () => {
  const run = (seed) => JSON.stringify(runCacheSimulation({ ...SMALL, seed }).strategies);
  assert.equal(run(1), run(1));
  assert.notEqual(run(1), run(2));
});

test('invalid simulation settings are rejected', () => {
  assert.throws(() => runCacheSimulation({ ...SMALL, capacity: 0 }), RangeError);
  assert.throws(() => runCacheSimulation({ ...SMALL, numKeys: 1.5 }), RangeError);
  assert.throws(() => runCacheSimulation({ ...SMALL, zipf: -1 }), RangeError);
  assert.throws(() => runCacheSimulation({ ...SMALL, scaleOutAt: 0 }), RangeError);
  assert.throws(() => runCacheSimulation({ ...SMALL, scaleOutAt: SMALL.numRequests }), RangeError);
  assert.throws(() => runCacheSimulation({ ...SMALL, nodes: [] }), RangeError);
});

test('uniformity counts every key once and improves with more virtual nodes', () => {
  const keys = Array.from({ length: 5000 }, (_, i) => `user:${i}`);
  const results = uniformity(NODES, keys, [1, 256]);
  for (const result of results) {
    const total = [...result.counts.values()].reduce((a, b) => a + b, 0);
    assert.equal(total, keys.length);
    assert.ok(result.min <= result.max && result.cv >= 0);
  }
  assert.ok(results[1].cv < results[0].cv);
});
