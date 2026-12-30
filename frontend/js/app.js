// Page logic: ring rendering, node changes, key lookup and the distribution charts.
(function () {
  'use strict';

  const { hash32, HashRing, RING_SIZE } = window.ConsistentHash;
  const { mulberry32, uniformity } = window.CacheSimulation;

  // Ring geometry and page limits.
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const CENTER = 300;
  const RADIUS = 215;
  const KEY_LANES = [RADIUS - 20, RADIUS - 31, RADIUS - 42];
  const VNODE_STEPS = [1, 2, 4, 8, 16, 32, 64, 128, 256];
  const MAX_NODES = 8;
  const INITIAL_NODES = 4;
  const MAX_TABLE_ROWS = 100;
  const DEFAULTS = { vnodeStep: 2, keyCount: 200, seed: 1 };

  // Short helpers for DOM lookup and number formatting.
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => n.toLocaleString('en-US');
  const pct = (n, digits = 1) => `${(n * 100).toFixed(digits)}%`;
  const hex = (h) => `0x${h.toString(16).padStart(8, '0')}`;

  // Everything the page currently shows.
  const state = {
    ring: null,
    keys: [],
    owners: [],
    slots: new Map(),
    nextNodeNumber: 1,
    seed: DEFAULTS.seed,
    lastChange: null,
    lookupKey: '',
  };

  // ---- model -------------------------------------------------------------

  // Make a reproducible set of unique keys.
  function generateKeys(count, seed) {
    const random = mulberry32(seed);
    const prefixes = ['user', 'session', 'cart', 'product', 'feed'];
    const seen = new Set();
    const keys = [];
    while (keys.length < count) {
      const key = `${prefixes[Math.floor(random() * prefixes.length)]}:${Math.floor(random() * 1e6)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      keys.push({ key, hash: hash32(key) });
    }
    return keys;
  }

  // Work out which node serves each key.
  function assignOwners() {
    state.owners = state.keys.map((k) => state.ring.lookup(k.key).node);
  }

  // Add the next node and give it a free colour.
  function createNode() {
    const id = `cache-${state.nextNodeNumber++}`;
    const used = new Set(state.slots.values());
    let slot = 1;
    while (used.has(slot)) slot++;
    state.slots.set(id, slot);
    state.ring.addNode(id);
    return id;
  }

  // Apply a node change and record which keys moved (consistent vs. modulo).
  function changeTopology(mutate) {
    const { ring, keys } = state;
    const before = state.owners;
    const moduloBefore = keys.map((k) => ring.moduloLookup(k.key));
    const nodesBefore = ring.nodes.length;

    const label = mutate();
    assignOwners();

    const moved = [];
    let moduloMoved = 0;
    keys.forEach((k, i) => {
      if (before[i] !== state.owners[i]) {
        moved.push({ key: k.key, hash: k.hash, from: before[i], to: state.owners[i] });
      }
      if (moduloBefore[i] !== ring.moduloLookup(k.key)) moduloMoved++;
    });

    state.lastChange = {
      label,
      moved,
      movedKeys: new Set(moved.map((m) => m.key)),
      moduloMoved,
      total: keys.length,
      nodesBefore,
      nodesAfter: ring.nodes.length,
    };
    render();
  }

  // Add a node (up to the maximum).
  function addNode() {
    if (state.ring.nodes.length >= MAX_NODES) return;
    changeTopology(() => `${createNode()} joined the ring`);
  }

  // Remove a node (at least one must stay).
  function removeNode(id) {
    if (state.ring.nodes.length <= 1) return;
    changeTopology(() => {
      state.ring.removeNode(id);
      state.slots.delete(id);
      return `${id} left the ring`;
    });
  }

  // Change the virtual-node count and redraw.
  function applyVnodeStep(step) {
    $('vnodes').value = step;
    state.ring.setVnodes(VNODE_STEPS[step]);
    state.lastChange = null;
    assignOwners();
    render();
  }

  // Go back to four nodes and the default settings.
  function reset() {
    state.ring = new HashRing(VNODE_STEPS[DEFAULTS.vnodeStep]);
    state.slots.clear();
    state.nextNodeNumber = 1;
    state.seed = DEFAULTS.seed;
    state.lastChange = null;
    for (let i = 0; i < INITIAL_NODES; i++) createNode();
    state.keys = generateKeys(DEFAULTS.keyCount, state.seed);
    $('vnodes').value = DEFAULTS.vnodeStep;
    $('keyCount').value = DEFAULTS.keyCount;
    assignOwners();
    render();
  }

  // ---- geometry ----------------------------------------------------------

  // Hash to angle, clockwise from the top.
  const angleOf = (hash) => (hash / RING_SIZE) * 2 * Math.PI;

  // Angle and radius to x, y on the SVG.
  function point(angle, radius) {
    return [CENTER + radius * Math.sin(angle), CENTER - radius * Math.cos(angle)];
  }

  // Clockwise arc from angle `from` to angle `to`.
  function arcPath(from, to, radius) {
    const span = (to - from + 2 * Math.PI) % (2 * Math.PI);
    const [x1, y1] = point(from, radius);
    const [x2, y2] = point(to, radius);
    const largeArc = span > Math.PI ? 1 : 0;
    return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${radius} ${radius} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  }

  // Colour and degree label for a node or hash.
  const color = (node) => `var(--series-${state.slots.get(node)})`;
  const degrees = (hash) => `${((hash / RING_SIZE) * 360).toFixed(1)}°`;

  // Create an HTML element with a class and text.
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // Create an SVG element with attributes.
  function svgEl(name, attrs) {
    const el = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }

  // ---- rendering ---------------------------------------------------------

  // Draw the ring: arcs, keys, node markers, labels and centre figure.
  function renderRing() {
    const svg = $('ring');
    const { ring, keys, owners, lastChange } = state;
    const vnodes = ring.ring;
    const parts = [];

    parts.push(`<circle class="track" cx="${CENTER}" cy="${CENTER}" r="${RADIUS}" stroke-width="10"/>`);

    // Ownership arcs: the stretch ending at a virtual node belongs to its node.
    if (vnodes.length === 1) {
      parts.push(`<circle class="arc" cx="${CENTER}" cy="${CENTER}" r="${RADIUS}" stroke="${color(vnodes[0].node)}"/>`);
    } else {
      vnodes.forEach((v, i) => {
        const prev = vnodes[(i - 1 + vnodes.length) % vnodes.length];
        if (prev.hash === v.hash) return;
        parts.push(`<path class="arc" d="${arcPath(angleOf(prev.hash), angleOf(v.hash), RADIUS)}" stroke="${color(v.node)}"/>`);
      });
    }

    // Zero mark.
    parts.push(`<line class="tick" x1="${CENTER}" y1="${CENTER - RADIUS - 8}" x2="${CENTER}" y2="${CENTER - RADIUS - 16}"/>`);
    parts.push(`<text class="tick-label" x="${CENTER}" y="${CENTER - RADIUS - 21}" text-anchor="middle">0</text>`);

    // Keys, on three lanes so neighbours overlap less.
    const focus = lastChange && lastChange.moved.length > 0;
    const movedDots = [];
    keys.forEach((k, i) => {
      const isMoved = focus && lastChange.movedKeys.has(k.key);
      const [x, y] = point(angleOf(k.hash), KEY_LANES[k.hash % KEY_LANES.length]);
      const cls = isMoved ? 'key moved' : focus ? 'key dim' : 'key';
      const tip = `${k.key}\n${hex(k.hash)} · ${degrees(k.hash)}\nServed by ${owners[i]}`;
      const dot = `<circle class="${cls}" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${isMoved ? 5 : 3.5}" fill="${color(owners[i])}" data-tip="${tip}"/>`;
      (isMoved ? movedDots : parts).push(dot);
    });
    parts.push(...movedDots);

    // Virtual node markers; too dense to be useful past a few hundred.
    const markerRadius = vnodes.length <= 48 ? 6 : vnodes.length <= 256 ? 3.5 : 0;
    if (markerRadius) {
      vnodes.forEach((v) => {
        const [x, y] = point(angleOf(v.hash), RADIUS);
        const tip = `${v.node} · virtual node ${v.replica + 1} of ${ring.vnodes}\n${hex(v.hash)} · ${degrees(v.hash)}`;
        parts.push(`<circle class="vnode" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${markerRadius}" fill="${color(v.node)}" data-tip="${tip}"/>`);
      });
    }

    // Direct labels only while they fit; the legend always carries identity.
    if (vnodes.length <= 12) {
      let lastAngle = -Infinity;
      vnodes.forEach((v) => {
        const angle = angleOf(v.hash);
        if (angle - lastAngle < 0.3 || angle < 0.15 || angle > 2 * Math.PI - 0.15) return;
        lastAngle = angle;
        const [x, y] = point(angle, RADIUS + 20);
        const sin = Math.sin(angle);
        const anchor = sin > 0.3 ? 'start' : sin < -0.3 ? 'end' : 'middle';
        const text = ring.vnodes > 1 ? `${v.node}#${v.replica}` : v.node;
        parts.push(`<text class="node-label" x="${x.toFixed(2)}" y="${(y + 4 - 6 * Math.cos(angle)).toFixed(2)}" text-anchor="${anchor}">${text}</text>`);
      });
    }

    // Centre figure.
    const hero = lastChange ? pct(lastChange.moved.length / lastChange.total, 0) : fmt(keys.length);
    const heroSub = lastChange
      ? 'of keys changed owner'
      : `keys on ${ring.nodes.length} node${ring.nodes.length === 1 ? '' : 's'}`;
    parts.push(`<text class="hero" x="${CENTER}" y="${CENTER + 8}" text-anchor="middle">${hero}</text>`);
    parts.push(`<text class="hero-sub" x="${CENTER}" y="${CENTER + 34}" text-anchor="middle">${heroSub}</text>`);

    svg.innerHTML = parts.join('');
    renderLookupOverlay(svg);
  }

  // The looked-up key is user input, so it is added through the DOM, not markup.
  function renderLookupOverlay(svg) {
    const key = state.lookupKey;
    if (!key) return;
    const result = state.ring.lookup(key);
    const from = angleOf(result.hash);
    const to = angleOf(result.vnode.hash);
    const outer = RADIUS + 12;

    if (result.hash !== result.vnode.hash) {
      svg.appendChild(svgEl('path', { class: 'lookup-path', d: arcPath(from, to, outer) }));
      // Arrowhead pointing along the direction of travel at the destination.
      const [x, y] = point(to, outer);
      svg.appendChild(svgEl('path', {
        class: 'lookup-arrow',
        d: 'M0 0L-9 -5L-9 5Z',
        transform: `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${(to * 180) / Math.PI})`,
      }));
    }
    const [kx, ky] = point(from, outer);
    const dot = svgEl('circle', { class: 'lookup-key', cx: kx.toFixed(2), cy: ky.toFixed(2), r: 6 });
    dot.dataset.tip = `${key}\n${hex(result.hash)} · ${degrees(result.hash)}\nServed by ${result.node}`;
    svg.appendChild(dot);
  }

  // Count the keys on each node.
  function nodeCounts() {
    const counts = new Map(state.ring.nodes.map((n) => [n, 0]));
    state.owners.forEach((n) => counts.set(n, counts.get(n) + 1));
    return counts;
  }

  // Draw the node chips with their key counts and remove buttons.
  function renderLegend(counts) {
    const legend = $('legend');
    const onlyOne = state.ring.nodes.length <= 1;
    legend.innerHTML = state.ring.nodes.map((node) => `
      <span class="legend-item">
        <span class="swatch" style="background:${color(node)}"></span>
        <span>${node}</span>
        <span class="count">${fmt(counts.get(node))}</span>
        <button type="button" data-remove="${node}" aria-label="Remove ${node}" title="Remove ${node}"${onlyOne ? ' disabled' : ''}>×</button>
      </span>`).join('');
    $('addNode').disabled = state.ring.nodes.length >= MAX_NODES;
  }

  // Rows are reused between renders so the bars animate.
  const distributionRows = new Map();
  let evenSplitLabel = null;

  // Draw the keys-per-node bars and the spread statistics.
  function renderDistribution(counts) {
    const values = [...counts.values()];
    const total = state.keys.length;
    const mean = total / values.length;
    const std = Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
    const peak = Math.max(...values);
    const scaleMax = Math.max(peak, mean) * 1.05;
    const container = $('distribution');

    // Header row: names the even-split marker, positioned over the line it describes.
    if (!evenSplitLabel) {
      const lane = el('div', 'mean-label-lane');
      evenSplitLabel = el('span', 'mean-label');
      lane.append(evenSplitLabel);
      container.append(el('span'), lane, el('span'));
    }
    evenSplitLabel.textContent = `even split ${fmt(Math.round(mean * 10) / 10)}`;
    evenSplitLabel.style.left = `${((mean / scaleMax) * 100).toFixed(2)}%`;

    for (const [node, row] of distributionRows) {
      if (counts.has(node)) continue;
      row.elements.forEach((element) => element.remove());
      distributionRows.delete(node);
    }
    for (const [node, count] of counts) {
      let row = distributionRows.get(node);
      if (!row) {
        const track = el('div', 'bar-track');
        const bar = el('div', 'bar');
        const meanLine = el('div', 'mean-line');
        const swatch = el('span', 'swatch');
        const label = el('span', 'node-tag');
        const count = el('span', 'count-value');
        const share = el('span', 'count-share');
        const delta = el('span', 'count-delta');
        const value = el('span', 'count-cell');
        bar.style.width = '0%';
        label.append(swatch, node);
        track.append(bar, meanLine);
        value.append(count, share, delta);
        row = { elements: [label, track, value], track, bar, mean: meanLine, swatch, count, share, delta };
        container.append(...row.elements);
        void bar.offsetWidth;
        distributionRows.set(node, row);
      }
      const deviation = (count - mean) / mean;
      row.swatch.style.background = color(node);
      row.bar.style.background = color(node);
      row.bar.style.width = `${((count / scaleMax) * 100).toFixed(2)}%`;
      row.mean.style.left = `${((mean / scaleMax) * 100).toFixed(2)}%`;
      row.count.textContent = fmt(count);
      row.share.textContent = pct(count / total);
      // Direction is carried by the arrow and sign, not by colour.
      row.delta.textContent = Math.abs(deviation) < 0.005
        ? 'even'
        : `${deviation > 0 ? '▲ +' : '▼ −'}${pct(Math.abs(deviation), 0)}`;
      row.track.dataset.tip = `${node}\n${fmt(count)} keys · ${pct(count / total)} of all keys\n${count >= mean ? '+' : '−'}${pct(Math.abs(count - mean) / mean)} vs. an even split`;
    }

    $('statStd').textContent = std.toFixed(1);
    $('statCv').textContent = pct(std / mean);
    $('statPeak').textContent = `${(peak / mean).toFixed(2)}×`;
  }

  // Evenness chart: one clickable row per virtual-node setting.
  const uniformityRows = new Map();

  // Draw the evenness chart.
  function renderUniformity() {
    const results = uniformity(state.ring.nodes, state.keys.map((k) => k.key), VNODE_STEPS);
    const scaleMax = Math.max(...results.map((r) => r.cv), 0.01) * 1.05;
    const container = $('uniformity');

    results.forEach((r, step) => {
      let row = uniformityRows.get(r.vnodes);
      if (!row) {
        const button = el('button', 'bar-row');
        const track = el('div', 'bar-track');
        const bar = el('div', 'bar');
        const value = el('span', 'bar-value');
        button.type = 'button';
        button.dataset.step = step;
        bar.style.width = '0%';
        track.append(bar);
        button.append(el('span', '', String(r.vnodes)), track, value);
        container.append(button);
        void bar.offsetWidth;
        row = { button, bar, value };
        uniformityRows.set(r.vnodes, row);
      }
      const plural = r.vnodes === 1 ? '' : 's';
      row.button.setAttribute('aria-pressed', String(r.vnodes === state.ring.vnodes));
      row.button.setAttribute('aria-label',
        `${r.vnodes} virtual node${plural} per cache node: coefficient of variation ${pct(r.cv)}`);
      row.button.dataset.tip = `${r.vnodes} virtual node${plural} per cache node\nCoefficient of variation ${pct(r.cv)}\nKeys per node: ${fmt(r.min)} to ${fmt(r.max)}`;
      row.bar.style.width = `${((r.cv / scaleMax) * 100).toFixed(2)}%`;
      row.value.textContent = pct(r.cv);
    });
  }

  // Colour dot plus node name.
  function nodeTag(node) {
    // A node that has been removed no longer has a colour.
    const swatch = state.slots.has(node)
      ? `<span class="swatch" style="background:${color(node)}"></span>`
      : `<span class="swatch" style="border:1px solid var(--ink-muted)"></span>`;
    return `<span class="node-tag">${swatch}${node}</span>`;
  }

  // Show the last change: tiles and the moved-keys table.
  function renderChange() {
    const change = state.lastChange;
    const ids = ['movedConsistent', 'movedModulo', 'movedIdeal'];
    if (!change) {
      $('changeLabel').textContent = 'Add or remove a node to see how many keys change owner.';
      ids.forEach((id) => { $(id).textContent = '–'; });
      $('movedConsistentNote').textContent = 'keys moved';
      $('movedModuloNote').textContent = 'keys would move';
      $('movedIdealNote').textContent = 'K ÷ N';
      $('movedCaption').textContent = 'No topology change yet.';
      $('movedRows').innerHTML = '';
      return;
    }

    const { moved, moduloMoved, total, nodesBefore, nodesAfter } = change;
    const ideal = total / Math.max(nodesBefore, nodesAfter);
    $('changeLabel').textContent = `${change.label}: ${nodesBefore} → ${nodesAfter} nodes. Every moved key is a cold miss on its new node.`;
    $('movedConsistent').textContent = pct(moved.length / total, 0);
    $('movedConsistentNote').textContent = `${fmt(moved.length)} of ${fmt(total)} keys moved`;
    $('movedModulo').textContent = pct(moduloMoved / total, 0);
    $('movedModuloNote').textContent = `${fmt(moduloMoved)} keys would move`;
    $('movedIdeal').textContent = pct(ideal / total, 0);
    $('movedIdealNote').textContent = `K ÷ ${Math.max(nodesBefore, nodesAfter)} ≈ ${fmt(Math.round(ideal))} keys`;

    const shown = moved.slice(0, MAX_TABLE_ROWS);
    $('movedCaption').textContent = moved.length === 0
      ? 'No keys changed owner.'
      : moved.length > shown.length
        ? `Showing the first ${shown.length} of ${fmt(moved.length)} keys that changed owner.`
        : `${fmt(moved.length)} key${moved.length === 1 ? '' : 's'} changed owner.`;
    $('movedRows').innerHTML = shown.map((m) => `
      <tr>
        <td class="font-monospace">${m.key}</td>
        <td class="font-monospace">${hex(m.hash)}</td>
        <td>${nodeTag(m.from)}</td>
        <td>${nodeTag(m.to)}</td>
      </tr>`).join('');
  }

  // Describe where the looked-up key lands.
  function renderLookupResult() {
    const out = $('lookupResult');
    const key = state.lookupKey;
    if (!key) {
      out.textContent = 'Type any key to see its hash, its position on the ring and the node that serves it.';
      return;
    }
    const result = state.ring.lookup(key);
    const { vnode } = result;
    out.textContent = '';
    // Add one line of text to the result.
    const line = (text) => {
      const div = document.createElement('div');
      div.textContent = text;
      out.appendChild(div);
    };
    line(`hash32 = ${hex(result.hash)} → ${degrees(result.hash)} on the ring`);
    line(`First virtual node clockwise: ${vnode.node}#${vnode.replica} at ${degrees(vnode.hash)}`);
    const owner = document.createElement('div');
    owner.className = 'mt-1 text-body';
    owner.innerHTML = `Served by ${nodeTag(result.node)}`;
    out.appendChild(owner);
  }

  // Redraw every part of the page.
  function render() {
    const counts = nodeCounts();
    $('vnodesValue').textContent = state.ring.vnodes;
    $('keyCountValue').textContent = fmt(state.keys.length);
    renderLegend(counts);
    renderRing();
    renderDistribution(counts);
    renderUniformity();
    renderChange();
    renderLookupResult();
  }

  // ---- tooltip -----------------------------------------------------------

  // One shared tooltip for anything with a data-tip attribute.
  function initTooltip() {
    const tooltip = $('tooltip');
    // Keep the tooltip next to the pointer and on screen.
    const place = (event) => {
      const pad = 12;
      const { width, height } = tooltip.getBoundingClientRect();
      let x = event.clientX + pad;
      let y = event.clientY + pad;
      if (x + width > window.innerWidth - 4) x = event.clientX - width - pad;
      if (y + height > window.innerHeight - 4) y = event.clientY - height - pad;
      tooltip.style.left = `${Math.max(4, x)}px`;
      tooltip.style.top = `${Math.max(4, y)}px`;
    };
    // Show the tooltip for the element under the pointer.
    const show = (event) => {
      const target = event.target.closest && event.target.closest('[data-tip]');
      if (!target) {
        tooltip.hidden = true;
        return;
      }
      tooltip.textContent = target.dataset.tip;
      tooltip.hidden = false;
      place(event);
    };
    // Hide the tooltip.
    const hide = () => { tooltip.hidden = true; };
    document.addEventListener('pointermove', show);
    document.addEventListener('pointerdown', show);
    document.addEventListener('pointerleave', hide);
    window.addEventListener('scroll', hide, { passive: true });
  }

  // ---- theme -------------------------------------------------------------

  // Light/dark toggle, remembered between visits.
  function initTheme() {
    const root = document.documentElement;
    const button = $('themeToggle');
    let stored = null;
    try { stored = localStorage.getItem('theme'); } catch (e) { /* storage unavailable */ }
    // Switch theme and update the button label.
    const apply = (theme) => {
      root.dataset.bsTheme = theme;
      document.body.dataset.theme = theme;
      const next = theme === 'dark' ? 'light' : 'dark';
      const label = `Switch to ${next} mode`;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(theme === 'dark'));
      button.title = label;
      const text = button.querySelector('[data-theme-label]');
      if (text) text.textContent = next === 'dark' ? 'Dark' : 'Light';
    };
    apply(stored || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
    button.addEventListener('click', () => {
      const next = root.dataset.bsTheme === 'dark' ? 'light' : 'dark';
      apply(next);
      try { localStorage.setItem('theme', next); } catch (e) { /* storage unavailable */ }
    });
  }

  // ---- wiring ------------------------------------------------------------

  // Connect the controls and draw the first view.
  function init() {
    initTheme();
    initTooltip();

    $('addNode').addEventListener('click', addNode);
    $('reset').addEventListener('click', reset);
    $('legend').addEventListener('click', (event) => {
      const button = event.target.closest('[data-remove]');
      if (!button) return;
      removeNode(button.dataset.remove);
      // The legend was rebuilt, so the clicked button is gone; keep keyboard focus nearby.
      const next = $('legend').querySelector('[data-remove]:not(:disabled)') || $('addNode');
      next.focus();
    });

    // Ring settings rebuild the ring, so the last change is cleared.
    $('vnodes').addEventListener('input', (event) => applyVnodeStep(Number(event.target.value)));
    $('uniformity').addEventListener('click', (event) => {
      const button = event.target.closest('[data-step]');
      if (button) applyVnodeStep(Number(button.dataset.step));
    });
    $('keyCount').addEventListener('input', (event) => {
      state.keys = generateKeys(Number(event.target.value), state.seed);
      state.lastChange = null;
      assignOwners();
      render();
    });
    $('newKeys').addEventListener('click', () => {
      state.seed++;
      state.keys = generateKeys(state.keys.length, state.seed);
      state.lastChange = null;
      assignOwners();
      render();
    });
    $('lookupKey').addEventListener('input', (event) => {
      state.lookupKey = event.target.value.trim();
      renderRing();
      renderLookupResult();
    });

    reset();
  }

  init();
})();
