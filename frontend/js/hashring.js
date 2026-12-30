// Consistent hash ring: a sorted array of virtual nodes with binary-search lookup.
(function (global) {
  'use strict';

  // Number of positions on the ring.
  const RING_SIZE = 2 ** 32;
  const encoder = new TextEncoder();

  // 32-bit hash: FNV-1a plus the MurmurHash3 finalizer (same as simulation/hashring.py).
  function hash32(str) {
    let h = 0x811c9dc5;
    for (const byte of encoder.encode(str)) {
      h ^= byte;
      h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  // Reject a virtual-node count that is not a positive integer.
  function checkVnodes(vnodes) {
    if (!Number.isInteger(vnodes) || vnodes < 1) {
      throw new RangeError(`vnodes must be a positive integer, got ${vnodes}`);
    }
    return vnodes;
  }

  // The ring: nodes, their virtual nodes, and key lookup.
  class HashRing {
    // Start with an empty ring.
    constructor(vnodes = 1) {
      this.vnodes = checkVnodes(vnodes);
      this.nodes = [];
      this.ring = [];
    }

    // Place a node on the ring at `vnodes` positions.
    addNode(id) {
      if (typeof id !== 'string' || id === '') {
        throw new TypeError('node id must be a non-empty string');
      }
      if (this.nodes.includes(id)) return;
      this.nodes.push(id);
      for (let replica = 0; replica < this.vnodes; replica++) {
        this.ring.push({ hash: hash32(`${id}#${replica}`), node: id, replica });
      }
      this.sort();
    }

    // Take a node and all its virtual nodes off the ring.
    removeNode(id) {
      this.nodes = this.nodes.filter((n) => n !== id);
      this.ring = this.ring.filter((v) => v.node !== id);
    }

    // Rebuild the ring with a new virtual-node count.
    setVnodes(vnodes) {
      const nodes = this.nodes;
      this.vnodes = checkVnodes(vnodes);
      this.nodes = [];
      this.ring = [];
      nodes.forEach((id) => this.addNode(id));
    }

    // Ties on hash are broken by node id so every implementation agrees.
    sort() {
      this.ring.sort((a, b) => a.hash - b.hash || (a.node < b.node ? -1 : a.node > b.node ? 1 : 0));
    }

    // Index of the first virtual node clockwise from `hash`.
    successorIndex(hash) {
      let lo = 0;
      let hi = this.ring.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (this.ring[mid].hash < hash) lo = mid + 1;
        else hi = mid;
      }
      return lo === this.ring.length ? 0 : lo;
    }

    // Find the node that owns a key.
    lookup(key) {
      if (this.ring.length === 0) return null;
      const hash = hash32(key);
      const vnode = this.ring[this.successorIndex(hash)];
      return { hash, node: vnode.node, vnode };
    }

    // The naive alternative: hash(key) mod N over the node list.
    moduloLookup(key) {
      if (this.nodes.length === 0) return null;
      return this.nodes[hash32(key) % this.nodes.length];
    }
  }

  // Export for Node (tests) or the browser.
  const api = { hash32, HashRing, RING_SIZE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.ConsistentHash = api;
})(typeof window !== 'undefined' ? window : globalThis);
