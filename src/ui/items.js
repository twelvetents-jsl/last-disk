/**
 * src/ui/items.js - Item management UI
 */

export function createItemUI() {
  return {
    addItem: async (name, data) => ({ name, data }),
    removeItem: (name) => true,
    updateItem: (name, updates) => ({ name, ...updates }),
  };
}
