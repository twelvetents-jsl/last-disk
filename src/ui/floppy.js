/**
 * src/ui/floppy.js - SVG floppy disk visualization
 * 
 * Displays 1.44 MB floppy with:
 * - Write-protect tab (sealed/unsealed state)
 * - Capacity ring with sector ticks
 * - Label with family name and seal date
 * - Shutter animation
 */

export function createFloppyUI(container, params) {
  const { label, sealedPercent, sealed } = params;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 200 300');
  svg.setAttribute('width', '200');
  svg.setAttribute('height', '300');

  // Disk body
  const disk = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  disk.setAttribute('x', '20');
  disk.setAttribute('y', '50');
  disk.setAttribute('width', '160');
  disk.setAttribute('height', '200');
  disk.setAttribute('fill', '#2d4a7c');
  disk.setAttribute('rx', '10');
  svg.appendChild(disk);

  // Label
  const labelBox = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  labelBox.setAttribute('x', '30');
  labelBox.setAttribute('y', '80');
  labelBox.setAttribute('width', '140');
  labelBox.setAttribute('height', '100');
  labelBox.setAttribute('fill', '#f0e6d2');
  labelBox.setAttribute('rx', '5');
  svg.appendChild(labelBox);

  // Label text
  const labelText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  labelText.setAttribute('x', '100');
  labelText.setAttribute('y', '110');
  labelText.setAttribute('text-anchor', 'middle');
  labelText.setAttribute('font-size', '12');
  labelText.setAttribute('font-weight', 'bold');
  labelText.textContent = 'LAST DISK';
  svg.appendChild(labelText);

  if (label && label.title) {
    const titleText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    titleText.setAttribute('x', '100');
    titleText.setAttribute('y', '130');
    titleText.setAttribute('text-anchor', 'middle');
    titleText.setAttribute('font-size', '10');
    titleText.textContent = label.title.slice(0, 20);
    svg.appendChild(titleText);
  }

  if (label && label.sealedDate) {
    const dateText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    dateText.setAttribute('x', '100');
    dateText.setAttribute('y', '150');
    dateText.setAttribute('text-anchor', 'middle');
    dateText.setAttribute('font-size', '9');
    dateText.textContent = `Sealed: ${label.sealedDate}`;
    svg.appendChild(dateText);
  }

  // Write-protect tab
  const tab = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  tab.setAttribute('x', '170');
  tab.setAttribute('y', '100');
  tab.setAttribute('width', '15');
  tab.setAttribute('height', '30');
  tab.setAttribute('fill', sealed ? '#c00' : '#0a0');
  tab.setAttribute('rx', '3');
  svg.appendChild(tab);

  // Capacity ring (simplified)
  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  circle.setAttribute('cx', '100');
  circle.setAttribute('cy', '230');
  circle.setAttribute('r', '30');
  circle.setAttribute('fill', 'none');
  circle.setAttribute('stroke', '#ddd');
  circle.setAttribute('stroke-width', '2');
  svg.appendChild(circle);

  // Fill percentage indicator
  if (sealedPercent !== undefined) {
    const fillCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    fillCircle.setAttribute('cx', '100');
    fillCircle.setAttribute('cy', '230');
    fillCircle.setAttribute('r', '30');
    fillCircle.setAttribute('fill', 'none');
    fillCircle.setAttribute('stroke', '#0066cc');
    fillCircle.setAttribute('stroke-width', '3');
    fillCircle.setAttribute('stroke-dasharray', `${(sealedPercent / 100) * 189} 189`);
    svg.appendChild(fillCircle);
  }

  container.appendChild(svg);
}

export function updateFloppyLabel(container, label) {
  const textElements = container.querySelectorAll('text');
  if (textElements.length > 1) {
    textElements[1].textContent = (label && label.title) ? label.title.slice(0, 20) : '';
  }
}
