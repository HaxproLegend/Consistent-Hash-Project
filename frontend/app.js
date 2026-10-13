const sampleKeys = Array.from({ length: 24 }, (_, i) => `key-${String(i + 1).padStart(2, "0")}`);
let nodes = ["cache-1", "cache-2", "cache-3", "cache-4"];
let virtualNodes = 8;
let previousOwners = null;
const ringSvg = document.querySelector("#ring");

function hash32(text) {
  // FNV-1a over UTF-8, followed by the same 32-bit finalizer as the Python model.
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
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
function ringPositions() {
  const positions = [];
  nodes.forEach((node) => {
    for (let v = 0; v < virtualNodes; v++) positions.push({ position: hash32(`${node}#${v}`), node, virtual: v });
  });
  return positions.sort((a, b) => a.position - b.position);
}
function ownerFor(key, ring) {
  const position = hash32(key);
  return (ring.find((point) => point.position >= position) || ring[0]).node;
}
function currentOwners() {
  const ring = ringPositions();
  return Object.fromEntries(sampleKeys.map((key) => [key, ownerFor(key, ring)]));
}
function point(angle, radius) {
  const rad = (angle - 90) * Math.PI / 180;
  return { x: 300 + Math.cos(rad) * radius, y: 210 + Math.sin(rad) * radius };
}
function render() {
  const ring = ringPositions();
  const owners = Object.fromEntries(sampleKeys.map((key) => [key, ownerFor(key, ring)]));
  ringSvg.innerHTML = '<circle class="ring-track" cx="300" cy="210" r="145"></circle>';
  ring.forEach((item) => {
    const angle = item.position / 2 ** 32 * 360;
    const p = point(angle, 145);
    ringSvg.insertAdjacentHTML("beforeend", `<line class="vnode-mark" x1="${point(angle, 136).x}" y1="${point(angle, 136).y}" x2="${p.x}" y2="${p.y}"></line>`);
  });
  nodes.forEach((node) => {
    const first = ring.find((p) => p.node === node);
    const p = point(first.position / 2 ** 32 * 360, 145);
    ringSvg.insertAdjacentHTML("beforeend", `<circle class="node-mark" cx="${p.x}" cy="${p.y}" r="10"></circle><text class="node-label" x="${p.x + 13}" y="${p.y - 10}">${node}</text>`);
  });
  sampleKeys.forEach((key) => {
    const p = point(hash32(key) / 2 ** 32 * 360, 116);
    const moved = previousOwners && previousOwners[key] !== owners[key];
    ringSvg.insertAdjacentHTML("beforeend", `<circle class="key-mark ${moved ? "moved" : ""}" cx="${p.x}" cy="${p.y}" r="4.5"><title>${key} → ${owners[key]}${moved ? " (owner changed)" : ""}</title></circle>`);
  });
  const counts = Object.fromEntries(nodes.map((node) => [node, 0]));
  Object.values(owners).forEach((node) => counts[node]++);
  document.querySelector("#owners").innerHTML = nodes.map((node) => `<div class="owner-row"><span>${node}</span><strong>${counts[node]} keys</strong></div>`).join("");
  document.querySelector("#node-count").textContent = `${nodes.length} nodes`;
  const changed = previousOwners ? sampleKeys.filter((key) => previousOwners[key] !== owners[key]).length : null;
  document.querySelector("#movement-summary").textContent = changed === null ? "Add or remove a node to compare ownership." : `${changed} of ${sampleKeys.length} sample keys changed owner (${(100 * changed / sampleKeys.length).toFixed(1)}%).`;
  previousOwners = owners;
}
document.querySelector("#add-node").addEventListener("click", () => { nodes.push(`cache-${nodes.length + 1}`); render(); });
document.querySelector("#remove-node").addEventListener("click", () => { if (nodes.length > 1) nodes.pop(); render(); });
document.querySelector("#vnodes").addEventListener("input", (event) => { virtualNodes = Number(event.target.value); document.querySelector("#vnode-value").textContent = virtualNodes; render(); });
render();
