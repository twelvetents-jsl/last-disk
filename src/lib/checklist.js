/**
 * src/lib/checklist.js - Ready.gov checklist structure and progress tracking
 * 
 * Based on https://www.ready.gov/financial-preparedness
 * Plus one custom group for property and household planning.
 */

/**
 * Checklist categories and items
 * Each category has a list of recommended items
 */
export const CHECKLIST_DATA = [
  {
    id: 'household-id',
    title: 'Household Identification',
    description: 'Identity documents for each household member',
    items: [
      {
        id: 'photo-ids',
        title: 'Photo IDs',
        description: 'Passport, driver license, or national ID for each member',
      },
      {
        id: 'birth-certs',
        title: 'Birth Certificates',
        description: 'Official or certified copies',
      },
      {
        id: 'ssn-records',
        title: 'SSN or National ID Records',
        description: 'Social Security card or equivalent',
      },
    ],
  },
  {
    id: 'financial',
    title: 'Financial and Legal',
    description: 'Proof of income, debt, and legal documents',
    items: [
      {
        id: 'housing-payments',
        title: 'Housing Payments',
        description: 'Recent mortgage statement or lease',
      },
      {
        id: 'insurance',
        title: 'Insurance Policies',
        description: 'Home, auto, health, and life insurance documents',
      },
      {
        id: 'income',
        title: 'Sources of Income',
        description: 'Recent pay stubs or income verification',
      },
      {
        id: 'tax-statement',
        title: 'Latest Tax Statement',
        description: 'Recent tax return or form',
      },
    ],
  },
  {
    id: 'medical',
    title: 'Medical',
    description: 'Health information for all household members',
    items: [
      {
        id: 'physician-info',
        title: 'Physician Information',
        description: 'Names and contact info for doctors',
      },
      {
        id: 'insurance-cards',
        title: 'Health Insurance Cards',
        description: 'Copies of insurance cards (front and back)',
      },
      {
        id: 'immunization',
        title: 'Immunization Records',
        description: 'Vaccination history',
      },
      {
        id: 'medications',
        title: 'Medications',
        description: 'List of prescriptions and dosages',
      },
    ],
  },
  {
    id: 'contacts',
    title: 'Household Contacts',
    description: 'Important contacts and service providers',
    items: [
      {
        id: 'banks',
        title: 'Banks and Financial Institutions',
        description: 'Account numbers and contact info',
      },
      {
        id: 'insurance-agents',
        title: 'Insurance Agents',
        description: 'Agent names and phone numbers',
      },
      {
        id: 'health-providers',
        title: 'Health Professionals',
        description: 'Doctors, dentists, specialists',
      },
      {
        id: 'service-providers',
        title: 'Service Providers',
        description: 'Utilities, internet, mortgage servicer',
      },
    ],
  },
  {
    id: 'planning',
    title: 'Household Plan',
    description: 'Emergency planning (from LAST DISK)',
    isCustom: true,
    items: [
      {
        id: 'meeting-place',
        title: 'Meeting Place',
        description: 'Where family reunites if separated',
      },
      {
        id: 'pickup-plan',
        title: 'Pickup Plan',
        description: 'Who picks up children from school',
      },
      {
        id: 'out-of-area',
        title: 'Out-of-Area Contact',
        description: 'Phone number to call from outside area',
      },
    ],
  },
  {
    id: 'inventory',
    title: 'Property Inventory',
    description: 'Home contents documentation (from LAST DISK)',
    isCustom: true,
    items: [
      {
        id: 'room-by-room',
        title: 'Room-by-Room Inventory',
        description: 'Text description of contents (no photos)',
      },
      {
        id: 'valuables',
        title: 'Valuables List',
        description: 'Serial numbers and purchase info',
      },
    ],
  },
];

/**
 * Create a new progress tracker
 * 
 * @returns {Object} Progress object with category and item status
 */
export function createProgress() {
  const progress = {};

  for (const category of CHECKLIST_DATA) {
    progress[category.id] = {
      completed: 0,
      total: category.items.length,
    };
  }

  return progress;
}

/**
 * Update progress for a specific item
 * 
 * @param {Object} progress - Progress object
 * @param {string} categoryId - Category ID
 * @param {boolean} itemAdded - Whether item was added (true) or removed (false)
 * @returns {Object} Updated progress
 */
export function updateProgress(progress, categoryId, itemAdded) {
  if (!progress[categoryId]) {
    return progress;
  }

  const delta = itemAdded ? 1 : -1;
  progress[categoryId].completed = Math.max(
    0,
    Math.min(
      progress[categoryId].total,
      progress[categoryId].completed + delta
    )
  );

  return progress;
}

/**
 * Get overall completion percentage
 * 
 * @param {Object} progress - Progress object
 * @returns {number} Percentage 0-100
 */
export function getOverallProgress(progress) {
  let totalCompleted = 0;
  let totalItems = 0;

  for (const categoryId in progress) {
    totalCompleted += progress[categoryId].completed;
    totalItems += progress[categoryId].total;
  }

  return totalItems > 0 ? Math.round((totalCompleted / totalItems) * 100) : 0;
}

/**
 * Find category by ID
 * 
 * @param {string} categoryId - Category ID
 * @returns {Object} Category object or null
 */
export function findCategory(categoryId) {
  return CHECKLIST_DATA.find(c => c.id === categoryId) || null;
}

/**
 * Find item by category and item ID
 * 
 * @param {string} categoryId - Category ID
 * @param {string} itemId - Item ID
 * @returns {Object} Item object or null
 */
export function findItem(categoryId, itemId) {
  const category = findCategory(categoryId);
  if (!category) return null;
  return category.items.find(i => i.id === itemId) || null;
}

/**
 * Return the ID of the first essential in a category not yet covered by an item.
 * An essential is covered when at least one store item has matching category and
 * essential fields.  Falls back to null if every essential is covered.
 *
 * @param {string} categoryId
 * @param {Array}  items - store items; each has { category, essential }
 * @returns {string|null}
 */
export function firstUnticked(categoryId, items) {
  const cat = findCategory(categoryId);
  if (!cat) return null;
  for (const ess of cat.items) {
    const covered = items.some(i => i.category === categoryId && i.essential === ess.id);
    if (!covered) return ess.id;
  }
  return null;
}
