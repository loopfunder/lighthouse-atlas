// Move overlapping labels to the nearest free grid cell and keep a leader at the true location.
export function placePins(markers, width, height) {
  const columns = Math.max(1, Math.floor(width / 32)), rows = Math.max(1, Math.floor(height / 28));
  const dx = width / columns, dy = height / rows;
  const cells = Array.from({ length: columns * rows }, (_, i) => ({
    x: (i % columns + .5) * dx,
    y: (Math.floor(i / columns) + .5) * dy,
  }));
  for (const marker of markers) {
    const [x, y] = marker.point;
    let best = 0, distance = Infinity;
    cells.forEach((cell, i) => {
      const d = (x - cell.x) ** 2 + (y - cell.y) ** 2;
      if (d < distance) {
        best = i;
        distance = d;
      }
    });
    marker.cell = cells.splice(best, 1)[0] || { x, y };
  }
}

export function drawPins({ layer, context, markers, width, height, onSelect, onFocus }) {
  placePins(markers, width, height);
  const existing = new Map([...layer.children].map((button) => [button.dataset.id, button]));
  for (const m of markers) {
    const { entry, point: [x, y], cell, status, kind } = m;
    const label = entry.name + ' · ' + status;
    let button = existing.get(entry.id);
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'map-pin';
      button.dataset.id = entry.id;
      button.onclick = () => onSelect(entry.id);
      button.onfocus = button.onpointerenter = () => onFocus(entry.id);
      button.onblur = button.onpointerleave = () => onFocus(null);
      layer.append(button);
    }
    existing.delete(entry.id);
    button.style.left = cell.x + 'px';
    button.style.top = cell.y + 'px';
    button.dataset.kind = kind;
    button.dataset.selected = String(m.selected);
    button.title = label;
    button.setAttribute('aria-label', label);
    const symbol = { claimed: '⚑', checking: '◌', waiting: '◷', historic: '◇' }[kind] || '';
    button.textContent = symbol + entry.id.slice(1);
    context.strokeStyle = kind === 'built' ? '#efc983' : '#b4d0c5';
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(cell.x, cell.y);
    context.stroke();
    context.beginPath();
    context.arc(x, y, 2.3, 0, 2 * Math.PI);
    context.fillStyle = context.strokeStyle;
    context.fill();
  }
  for (const button of existing.values()) button.remove();
}
