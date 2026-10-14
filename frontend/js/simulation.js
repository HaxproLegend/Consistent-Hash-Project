// Cache simulation: LRU nodes, a skewed workload and a scale-out (no DOM, so it is testable).
(function (global) {
  'use strict';

  // Load the hash ring in Node or the browser.
  const { hash32, HashRing } = typeof module !== 'undefined' && module.exports
    ? require('./hashring.js')
    : global.ConsistentHash;

  // Default simulation settings.
  const DEFAULTS = {
    nodes: ['cache-1', 'cache-2', 'cache-3', 'cache-4'],
    newNode: 'cache-5',
    numKeys: 10000,
    numRequests: 60000,
    scaleOutAt: 30000,
    capacity: 1000,
    zipf: 1.1,
    vnodes: 150,
    window: 500,
    seed: 42,
  };
  const STEADY_WINDOW = 10000;
  const AFTER_WINDOW = 2000;

  // Small seeded PRNG so a run is reproducible.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // A Map iterates in insertion order, so its first key is the least recently used.
  class LRUCache {
    // Start empty with a fixed capacity.
    constructor(capacity) {
      this.capacity = capacity;
      this.entries = new Map();
    }

    // True on a hit. On a miss the value is loaded from the database and cached.
    get(key) {
      if (this.entries.delete(key)) {
        this.entries.set(key, true);
        return true;
      }
      this.entries.set(key, true);
      if (this.entries.size > this.capacity) {
        this.entries.delete(this.entries.keys().next().value);
      }
      return false;
    }
  }

  // Key indices drawn with probability proportional to 1 / rank^exponent.
  function zipfWorkload(numKeys, numRequests, exponent, seed) {
    const cumulative = new Float64Array(numKeys);
    let total = 0;
    for (let i = 0; i < numKeys; i++) {
      total += 1 / Math.pow(i + 1, exponent);
      cumulative[i] = total;
    }
    const random = mulberry32(seed);
    const requests = new Uint32Array(numRequests);
    for (let r = 0; r < numRequests; r++) {
      const target = random() * total;
      let lo = 0;
      let hi = numKeys - 1;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (cumulative[mid] > target) hi = mid;
        else lo = mid + 1;
      }
      requests[r] = lo;
    }
    return requests;
  }

  // Reject settings the simulation cannot run with.
  function validate(c) {
    const positive = ['numKeys', 'numRequests', 'capacity', 'vnodes', 'window'];
    for (const name of positive) {
      if (!Number.isInteger(c[name]) || c[name] < 1) {
        throw new RangeError(`${name} must be a positive integer, got ${c[name]}`);
      }
    }
    if (!(c.zipf >= 0)) throw new RangeError(`zipf must not be negative, got ${c.zipf}`);
    if (!Array.isArray(c.nodes) || c.nodes.length === 0) {
      throw new RangeError('nodes must be a non-empty array');
    }
    // The timeline needs at least one full window on each side of the scale-out.
    if (!Number.isInteger(c.scaleOutAt) || c.scaleOutAt < c.window || c.scaleOutAt > c.numRequests - c.window) {
      throw new RangeError(`scaleOutAt must be within ${c.window}..${c.numRequests - c.window}, got ${c.scaleOutAt}`);
    }
  }

  // Run the workload through one routing strategy and count hits.
  function replay(name, before, after, requests, c) {
    const caches = Array.from({ length: c.nodes.length + 1 }, () => new LRUCache(c.capacity));
    const steadyWindow = Math.min(STEADY_WINDOW, c.scaleOutAt);
    const afterWindow = Math.min(AFTER_WINDOW, c.numRequests - c.scaleOutAt);
    const steadyStart = c.scaleOutAt - steadyWindow;
    const afterEnd = c.scaleOutAt + afterWindow;
    const windowHits = new Uint32Array(Math.ceil(c.numRequests / c.window));
    let steadyHits = 0;
    let afterHits = 0;

    for (let i = 0; i < requests.length; i++) {
      const key = requests[i];
      const owner = (i < c.scaleOutAt ? before : after)[key];
      if (!caches[owner].get(key)) continue;
      windowHits[(i / c.window) | 0]++;
      if (i >= c.scaleOutAt) {
        if (i < afterEnd) afterHits++;
      } else if (i >= steadyStart) {
        steadyHits++;
      }
    }

    let remapped = 0;
    for (let k = 0; k < before.length; k++) if (before[k] !== after[k]) remapped++;

    // Build the hit/miss totals for one phase.
    const phase = (phaseName, requestCount, hits) => ({
      name: phaseName,
      requests: requestCount,
      hits,
      misses: requestCount - hits,
      hitRatio: hits / requestCount,
    });
    return {
      name,
      remapped: remapped / before.length,
      timeline: Array.from(windowHits, (hits, w) => {
        const end = Math.min((w + 1) * c.window, c.numRequests);
        return { end, hitRatio: hits / (end - w * c.window) };
      }),
      phases: [
        phase('Steady state', steadyWindow, steadyHits),
        phase('After scale-out', afterWindow, afterHits),
      ],
    };
  }

  // Run the simulation for consistent hashing and modulo hashing.
  function runCacheSimulation(options) {
    const c = Object.assign({}, DEFAULTS, options);
    validate(c);

    const keys = Array.from({ length: c.numKeys }, (_, i) => `user:${i}`);
    const index = new Map([...c.nodes, c.newNode].map((node, i) => [node, i]));

    const ring = new HashRing(c.vnodes);
    c.nodes.forEach((node) => ring.addNode(node));
    const consistentBefore = Uint8Array.from(keys, (key) => index.get(ring.lookup(key).node));
    ring.addNode(c.newNode);
    const consistentAfter = Uint8Array.from(keys, (key) => index.get(ring.lookup(key).node));

    const moduloBefore = Uint8Array.from(keys, (key) => hash32(key) % c.nodes.length);
    const moduloAfter = Uint8Array.from(keys, (key) => hash32(key) % (c.nodes.length + 1));

    const requests = zipfWorkload(c.numKeys, c.numRequests, c.zipf, c.seed);
    return {
      config: c,
      strategies: [
        replay('Consistent hashing', consistentBefore, consistentAfter, requests, c),
        replay('Modulo hashing', moduloBefore, moduloAfter, requests, c),
      ],
    };
  }

  // Keys per node and its coefficient of variation for each virtual-node setting.
  function uniformity(nodes, keys, vnodeSettings) {
    return vnodeSettings.map((vnodes) => {
      const ring = new HashRing(vnodes);
      nodes.forEach((node) => ring.addNode(node));
      const counts = new Map(nodes.map((node) => [node, 0]));
      keys.forEach((key) => {
        const owner = ring.lookup(key).node;
        counts.set(owner, counts.get(owner) + 1);
      });
      const values = [...counts.values()];
      const mean = keys.length / values.length;
      const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
      return {
        vnodes,
        counts,
        min: Math.min(...values),
        max: Math.max(...values),
        cv: mean === 0 ? 0 : Math.sqrt(variance) / mean,
      };
    });
  }

  // Export for Node (tests) or the browser.
  const api = { DEFAULTS, mulberry32, LRUCache, zipfWorkload, runCacheSimulation, uniformity };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.CacheSimulation = api;
})(typeof window !== 'undefined' ? window : globalThis);
