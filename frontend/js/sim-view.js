// Controls and charts for the live cache simulation.
(function () {
  'use strict';

  const { runCacheSimulation, DEFAULTS } = window.CacheSimulation;

  // Short helpers for DOM lookup and number formatting.
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => n.toLocaleString('en-US');
  const pct = (n, digits = 1) => `${(n * 100).toFixed(digits)}%`;

  // CSS class for each strategy's line.
  const SERIES_CLASS = { 'Consistent hashing': 's-consistent', 'Modulo hashing': 's-modulo' };
  const NARROW = 520;

  // Current workload seed, last result and last drawn width.
  let seed = DEFAULTS.seed;
  let lastResult = null;
  let lastWidth = 0;

  // Read the simulation settings from the controls.
  function readSettings() {
    return {
      capacity: Number($('simCapacity').value),
      scaleOutAt: Number($('simScaleOut').value),
      zipf: Number($('simZipf').value),
      vnodes: Number($('simVnodes').value),
      seed,
    };
  }

  // Create an HTML element with a class and text.
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // Draw the hit-ratio line chart at the SVG's real pixel size.
  function renderTimeline(result, animate) {
    const svg = $('simTimeline');
    const { config, strategies } = result;
    const W = Math.max(svg.clientWidth, 280);
    const H = svg.clientHeight || 300;
    const M = { left: 40, right: 12, top: 28, bottom: 36 };
    lastWidth = svg.clientWidth;

    // Scales: request number to x, hit ratio to y.
    const x = (request) => M.left + (request / config.numRequests) * (W - M.left - M.right);
    const y = (ratio) => M.top + (1 - ratio) * (H - M.top - M.bottom);
    const parts = [];

    for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
      parts.push(`<line class="${tick === 0 ? 'axis' : 'grid'}" x1="${M.left}" x2="${W - M.right}" y1="${y(tick)}" y2="${y(tick)}"/>`);
      parts.push(`<text x="${M.left - 6}" y="${y(tick) + 4}" text-anchor="end">${pct(tick, 0)}</text>`);
    }
    const tickStep = W < NARROW ? 20000 : 10000;
    for (let request = 0; request <= config.numRequests; request += tickStep) {
      const anchor = request === 0 ? 'start' : request === config.numRequests ? 'end' : 'middle';
      const label = W < NARROW && request > 0 ? `${request / 1000}k` : fmt(request);
      parts.push(`<text x="${x(request)}" y="${H - M.bottom + 16}" text-anchor="${anchor}">${label}</text>`);
    }
    parts.push(`<text x="${W - M.right}" y="${H - 3}" text-anchor="end">Requests served</text>`);

    const joinX = x(config.scaleOutAt);
    parts.push(`<line class="axis" x1="${joinX}" x2="${joinX}" y1="${y(1)}" y2="${y(0)}"/>`);
    parts.push(`<text class="mark-label" x="${joinX}" y="${M.top - 10}" text-anchor="middle">${config.newNode} joins</text>`);

    for (const strategy of strategies) {
      const d = strategy.timeline
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.end).toFixed(1)} ${y(p.hitRatio).toFixed(1)}`)
        .join('');
      parts.push(`<path class="series ${SERIES_CLASS[strategy.name]}" pathLength="1" d="${d}"/>`);
    }

    // Mark each line's lowest point after the scale-out.
    strategies.forEach((strategy, i) => {
      const after = strategy.timeline.filter((p) => p.end > config.scaleOutAt);
      const low = after.reduce((min, p) => (p.hitRatio < min.hitRatio ? p : min));
      const cx = x(low.end);
      const cy = y(low.hitRatio);
      const label = i === 0
        ? `<text class="value-label" x="${(joinX - 8).toFixed(1)}" y="${(cy + 10).toFixed(1)}" text-anchor="end">${pct(low.hitRatio, 0)}</text>`
        : `<text class="value-label" x="${(cx + 9).toFixed(1)}" y="${(cy + 4).toFixed(1)}">${pct(low.hitRatio, 0)}</text>`;
      parts.push(`<g class="low-point">
        <circle class="dot ${SERIES_CLASS[strategy.name]}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5"/>
        ${label}
      </g>`);
    });

    // One hover slot per window: a full-height hit target, a crosshair and a dot per line.
    strategies[0].timeline.forEach((point, w) => {
      const start = w * config.window;
      const tip = [`Requests ${fmt(start + 1)} to ${fmt(point.end)}`]
        .concat(strategies.map((s) => `${s.name}: ${pct(s.timeline[w].hitRatio)} hits`))
        .join('\n');
      const px = x(point.end).toFixed(1);
      const dots = strategies
        .map((s) => `<circle class="dot hover-mark ${SERIES_CLASS[s.name]}" cx="${px}" cy="${y(s.timeline[w].hitRatio).toFixed(1)}" r="4.5"/>`)
        .join('');
      parts.push(`<g class="slot">
        <line class="crosshair hover-mark" x1="${px}" x2="${px}" y1="${y(1)}" y2="${y(0)}"/>
        ${dots}
        <rect x="${x(start).toFixed(1)}" y="${y(1)}" width="${(x(point.end) - x(start)).toFixed(1)}" height="${y(0) - y(1)}" data-tip="${tip}"/>
      </g>`);
    });

    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.classList.toggle('drawing', animate);
    svg.innerHTML = parts.join('');
    $('simTimelineNote').textContent =
      `Hit ratio per ${fmt(config.window)} requests. Both strategies warm up the same way and only diverge when ${config.newNode} joins.`;
  }

  // Rows are reused between renders so the segments animate.
  const hitMissRows = [];

  // Draw the stacked hit/miss bars and the remap tiles.
  function renderHitMiss(result) {
    const { strategies } = result;
    const container = $('simHitMiss');
    let index = 0;
    for (const strategy of strategies) {
      for (const phase of strategy.phases) {
        let row = hitMissRows[index];
        if (!row) {
          const label = el('div', 'row-label');
          const stack = el('div', 'stack');
          const hit = el('div', 'segment segment-hit');
          const miss = el('div', 'segment segment-miss');
          const value = el('div', 'row-value');
          stack.append(hit, miss);
          container.append(label, stack, value);
          void hit.offsetWidth;
          row = hitMissRows[index] = { label, hit, miss, value };
        }
        index++;

        const where = `${strategy.name}, ${phase.name.toLowerCase()}`;
        row.label.replaceChildren(strategy.name, el('small', '', phase.name));
        row.hit.style.flexBasis = `${(phase.hitRatio * 100).toFixed(2)}%`;
        row.hit.dataset.tip = `${where}\nHits: ${fmt(phase.hits)} of ${fmt(phase.requests)} requests (${pct(phase.hitRatio)})`;
        row.miss.dataset.tip = `${where}\nMisses: ${fmt(phase.misses)} of ${fmt(phase.requests)} requests (${pct(1 - phase.hitRatio)})`;
        row.value.replaceChildren(
          el('strong', '', pct(phase.hitRatio)), ' hit',
          el('small', '', `${pct(1 - phase.hitRatio)} miss`));
      }
    }

    const [steady, after] = strategies[0].phases;
    $('simPhaseNote').textContent =
      `Steady state is the ${fmt(steady.requests)} requests before the scale-out, after is the ${fmt(after.requests)} requests that follow it.`;
    $('simRemapConsistent').textContent = pct(strategies[0].remapped);
    $('simRemapModulo').textContent = pct(strategies[1].remapped);
  }

  // Run the simulation and redraw both charts.
  function update(animate) {
    const settings = readSettings();
    $('simCapacityValue').textContent = fmt(settings.capacity);
    $('simScaleOutValue').textContent = fmt(settings.scaleOutAt);
    $('simZipfValue').textContent = settings.zipf.toFixed(1);
    lastResult = runCacheSimulation(settings);
    renderTimeline(lastResult, animate);
    renderHitMiss(lastResult);
  }

  // A run takes tens of milliseconds, so coalesce slider drags to one run per frame.
  let scheduled = false;
  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      update(false);
    });
  }

  // Rerun when a setting changes.
  ['simCapacity', 'simScaleOut', 'simZipf', 'simVnodes'].forEach((id) => {
    $(id).addEventListener('input', scheduleUpdate);
  });
  // New workload: change the seed and replay.
  $('simReseed').addEventListener('click', () => {
    seed++;
    // First run.
    update(true);
  });
  // Replay the line animation.
  $('simReplay').addEventListener('click', () => renderTimeline(lastResult, true));

  // Redraw at the new size when the chart's width changes (rotation, window resize).
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      const width = $('simTimeline').clientWidth;
      if (lastResult && width && width !== lastWidth) renderTimeline(lastResult, false);
    }).observe($('simTimeline'));
  }

  update(true);
})();
