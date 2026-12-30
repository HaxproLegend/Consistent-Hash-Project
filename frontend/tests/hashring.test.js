// Tests for the JavaScript hash ring.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { hash32, HashRing, RING_SIZE } = require('../js/hashring.js');
const vectors = require('./vectors.json');

const NODES = ['cache-1', 'cache-2', 'cache-3', 'cache-4'];
const KEYS = Array.from({ length: 2000 }, (_, i) => `user:${i}`);

function ringOf(nodes, vnodes) {
  const ring = new HashRing(vnodes);
  nodes.forEach((n) => ring.addNode(n));
  return ring;
}

const owners = (ring) => KEYS.map((k) => ring.lookup(k).node);

test('hash32 matches the shared vectors', () => {
  for (const [text, expected] of Object.entries(vectors.hashes)) {
    assert.equal(hash32(text), expected, `hash32(${JSON.stringify(text)})`);
  }
});

test('hash32 stays inside the ring', () => {
  for (const key of KEYS) {
    const h = hash32(key);
    assert.ok(Number.isInteger(h) && h >= 0 && h < RING_SIZE);
  }
});

test('lookup and moduloLookup match the shared vectors', () => {
  const ring = ringOf(vectors.ring.nodes, vectors.ring.vnodes);
  for (const [key, node] of Object.entries(vectors.ring.owners)) {
    assert.equal(ring.lookup(key).node, node, key);
  }
  for (const [key, node] of Object.entries(vectors.ring.modulo_owners)) {
    assert.equal(ring.moduloLookup(key), node, key);
  }
});

test('the ring is sorted and holds vnodes × nodes entries', () => {
  const ring = ringOf(NODES, 16);
  assert.equal(ring.ring.length, NODES.length * 16);
  for (let i = 1; i < ring.ring.length; i++) {
    assert.ok(ring.ring[i - 1].hash <= ring.ring[i].hash);
  }
});

test('binary search agrees with a linear scan', () => {
  const ring = ringOf(NODES, 8);
  for (const key of KEYS.slice(0, 500)) {
    const h = hash32(key);
    const linear = ring.ring.find((v) => v.hash >= h) || ring.ring[0];
    assert.equal(ring.lookup(key).vnode, linear);
  }
});

test('lookup wraps past the last virtual node to the first', () => {
  const ring = ringOf(NODES, 4);
  const last = ring.ring[ring.ring.length - 1];
  assert.equal(ring.successorIndex(last.hash), ring.ring.length - 1);
  assert.equal(ring.successorIndex(last.hash + 1), 0);
  assert.equal(ring.successorIndex(0), 0);
});

test('adding a node only moves keys onto the new node', () => {
  const ring = ringOf(NODES, 32);
  const before = owners(ring);
  ring.addNode('cache-5');
  const after = owners(ring);

  let moved = 0;
  after.forEach((node, i) => {
    if (node !== before[i]) {
      moved++;
      assert.equal(node, 'cache-5');
    }
  });
  // Roughly K / (N + 1) keys move; far fewer than modulo hashing's ~80%.
  assert.ok(moved > 0 && moved / KEYS.length < 0.4, `moved ${moved}`);
});

test('removing a node only moves the keys it owned', () => {
  const ring = ringOf(NODES, 32);
  const before = owners(ring);
  ring.removeNode('cache-2');
  const after = owners(ring);

  after.forEach((node, i) => {
    assert.notEqual(node, 'cache-2');
    if (before[i] !== 'cache-2') assert.equal(node, before[i]);
  });
});

test('adding then removing a node restores every owner', () => {
  const ring = ringOf(NODES, 8);
  const before = owners(ring);
  ring.addNode('cache-5');
  ring.removeNode('cache-5');
  assert.deepEqual(owners(ring), before);
});

test('adding an existing node is a no-op', () => {
  const ring = ringOf(NODES, 4);
  ring.addNode('cache-1');
  assert.equal(ring.nodes.length, NODES.length);
  assert.equal(ring.ring.length, NODES.length * 4);
});

test('setVnodes rebuilds the ring and keeps the nodes', () => {
  const ring = ringOf(NODES, 1);
  ring.setVnodes(64);
  assert.deepEqual(ring.nodes, NODES);
  assert.equal(ring.ring.length, NODES.length * 64);
  assert.deepEqual(owners(ring), owners(ringOf(NODES, 64)));
});

test('more virtual nodes spread keys more evenly', () => {
  const spread = (vnodes) => {
    const counts = new Map(NODES.map((n) => [n, 0]));
    owners(ringOf(NODES, vnodes)).forEach((n) => counts.set(n, counts.get(n) + 1));
    const values = [...counts.values()];
    return Math.max(...values) - Math.min(...values);
  };
  assert.ok(spread(256) < spread(1));
});

test('an empty ring has no owner', () => {
  const ring = new HashRing(4);
  assert.equal(ring.lookup('user:1'), null);
  assert.equal(ring.moduloLookup('user:1'), null);
});

test('invalid arguments are rejected', () => {
  assert.throws(() => new HashRing(0), RangeError);
  assert.throws(() => new HashRing(1.5), RangeError);
  assert.throws(() => new HashRing(4).setVnodes(-1), RangeError);
  assert.throws(() => new HashRing(4).addNode(''), TypeError);
  assert.throws(() => new HashRing(4).addNode(7), TypeError);
});
