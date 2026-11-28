/**
 * LAST DISK - Main entry point and routing
 */

const app = document.getElementById('app');

// Route definitions
const routes = {
  disk: { title: 'Floppy', view: 'disk' },
  checklist: { title: 'Checklist', view: 'checklist' },
  seal: { title: 'Seal', view: 'seal' },
  export: { title: 'Export', view: 'export' },
  drill: { title: 'Drill', view: 'drill' },
};

/**
 * Navigate to a route
 * @param {string} route - Route name (disk, checklist, seal, export, drill)
 */
function navigate(route) {
  if (!routes[route]) {
    console.error(`Unknown route: ${route}`);
    return;
  }

  window.location.hash = `#${route}`;
  render(route);
}

/**
 * Render the current route
 * @param {string} route - Route name
 */
function render(route) {
  const routeConfig = routes[route];
  if (!routeConfig) {
    console.error(`Unknown route: ${route}`);
    return;
  }

  // Clear previous content
  app.innerHTML = '';

  // Create header
  const header = document.createElement('header');
  header.className = 'section';
  header.innerHTML = `
    <h1>LAST DISK</h1>
    <nav role="navigation">
      ${Object.entries(routes)
        .map(
          ([key, config]) =>
            `<button onclick="navigate('${key}')" ${key === route ? 'disabled' : ''}>${config.title}</button>`
        )
        .join('')}
    </nav>
  `;
  app.appendChild(header);

  // Create main content area
  const main = document.createElement('main');
  main.id = 'main-content';
  main.className = 'container';
  app.appendChild(main);

  // Load route-specific content
  loadRoute(route, main);
}

/**
 * Load route-specific content
 * @param {string} route - Route name
 * @param {HTMLElement} container - Container element
 */
function loadRoute(route, container) {
  switch (route) {
    case 'disk':
      container.innerHTML = '<div class="section"><p>Floppy disk interface (TODO)</p></div>';
      break;
    case 'checklist':
      container.innerHTML = '<div class="section"><p>Checklist interface (TODO)</p></div>';
      break;
    case 'seal':
      container.innerHTML = '<div class="section"><p>Seal interface (TODO)</p></div>';
      break;
    case 'export':
      container.innerHTML = '<div class="section"><p>Export interface (TODO)</p></div>';
      break;
    case 'drill':
      container.innerHTML = '<div class="section"><p>Drill interface (TODO)</p></div>';
      break;
    default:
      container.innerHTML = '<div class="section"><p>Unknown route</p></div>';
  }
}

/**
 * Handle hash changes for routing
 */
function handleHashChange() {
  const hash = window.location.hash.slice(1) || 'disk';
  if (routes[hash]) {
    render(hash);
  } else {
    navigate('disk');
  }
}

// Initialize
window.addEventListener('hashchange', handleHashChange);
handleHashChange();
