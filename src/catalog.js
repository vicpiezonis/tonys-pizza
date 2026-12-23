// ===== EDIT HERE: catering menu and prices (in cents). =====
// The order page and the checkout both read this list, so prices can't be changed by a customer.
// kind "tray": half / full tray prices. kind "each": one price, with an optional choice list.
export const CATERING = [
  { group: 'Salads', items: [
    { id: 'antipasto', name: 'Antipasto Salad', desc: 'Garden salad with ham, capicola, salami and provolone, with Tony\'s made-from-scratch oil and vinegar', kind: 'tray', half: 6000, full: 9000, serves: 'Half tray serves about 10 · full tray about 20' },
    { id: 'caesar', name: 'Caesar Salad', desc: 'Romaine, fresh baked croutons, parmesan and Caesar dressing', kind: 'tray', half: 4500, full: 7000 },
    { id: 'caesar-chicken', name: 'Caesar Salad with Grilled Chicken', desc: 'Our Caesar topped with grilled chicken', kind: 'tray', half: 6000, full: 10000 },
  ]},
  { group: 'Pasta', items: [
    { id: 'spaghetti', name: 'Spaghetti & Meat Sauce', desc: 'Spaghetti in Tony\'s house-made meat sauce', kind: 'tray', half: 5500, full: 7500 },
    { id: 'spaghetti-meatballs', name: 'Spaghetti & Meatballs', desc: 'Spaghetti, meat sauce and meatballs', kind: 'tray', half: 6500, full: 9000 },
    { id: 'ziti', name: 'Baked Ziti & Meat Sauce', desc: 'Meat sauce, mozzarella and ricotta, baked with ziti', kind: 'tray', half: 6000, full: 10000 },
    { id: 'ravioli', name: 'Cheese Ravioli', desc: 'Cheese-filled ravioli', kind: 'tray', half: 5500, full: 10000, choice: ['Marinara', 'Alfredo', 'Meat sauce'] },
    { id: 'alfredo', name: 'Fettuccine Alfredo', desc: 'Fettuccine in a creamy alfredo sauce', kind: 'tray', half: 6000, full: 10500 },
    { id: 'alfredo-chicken', name: 'Fettuccine Alfredo with Grilled Chicken', desc: 'Our alfredo topped with grilled chicken', kind: 'tray', half: 6500, full: 13000 },
    { id: 'rigatony', name: 'The Rigatony', desc: 'Italian sausage and meatballs tossed with meat sauce and rigatoni', kind: 'tray', half: 6500, full: 10000 },
    { id: 'shells', name: 'Stuffed Shells', desc: 'Pasta shells filled with Italian cheeses, baked', kind: 'tray', half: 5500, full: 10000, choice: ['Marinara', 'Alfredo', 'Meat sauce'] },
  ]},
  { group: 'Pizza', items: [
    { id: 'pizza-12', name: '12" Small Cheese Pizza', desc: 'Add toppings in the notes', kind: 'each', price: 1150 },
    { id: 'pizza-14', name: '14" Medium Cheese Pizza', desc: 'Add toppings in the notes', kind: 'each', price: 1250 },
    { id: 'pizza-16', name: '16" Large Cheese Pizza', desc: 'Add toppings in the notes', kind: 'each', price: 1350 },
    { id: 'pizza-18', name: '18" X-Large Cheese Pizza', desc: 'Add toppings in the notes', kind: 'each', price: 1450 },
  ]},
  { group: 'Extras & desserts', items: [
    { id: 'rolls', name: 'Tony\'s Garlic Rolls (dozen)', desc: 'Fresh dough, twisted, baked and topped with garlic and oil', kind: 'each', price: 1100 },
    { id: 'alfredo-pint', name: 'Alfredo Sauce (pint)', desc: '', kind: 'each', price: 850 },
    { id: 'marinara-pint', name: 'Marinara Sauce (pint)', desc: '', kind: 'each', price: 750 },
    { id: 'cake', name: 'Whole Cake', desc: 'Serves 10 to 12', kind: 'each', price: 9200, choice: ['Big Fat Chocolate', 'Red Velvet', 'Coconut Cream Bombe', 'Carrot', 'Florida Orange', 'Cheesecake'] },
    { id: 'tiramisu', name: 'Tiramisu', desc: 'Serves 10 to 12', kind: 'each', price: 5500 },
  ]},
];

// ===== EDIT HERE: catering rules =====
export const RULES = {
  taxRate: 0.07,          // Lake County, FL: 6% state + 1% county. Confirm with Tony's accountant.
  deliveryFee: 2500,      // $25.00 delivery fee (cents). Set to 0 for free delivery.
  minimumOrder: 0,        // minimum food subtotal in cents (0 = none)
  minNoticeHours: 24,     // orders must be placed at least this many hours ahead
  timeZone: 'America/New_York',
  // Delivery windows by day (0 = Sunday). null = closed.
  hours: { 0: null, 1: ['11:00', '20:00'], 2: ['11:00', '20:00'], 3: ['11:00', '20:00'], 4: ['11:00', '20:00'], 5: ['11:00', '20:00'], 6: ['11:00', '20:00'] },
};

export function findItem(id) {
  for (const g of CATERING) for (const it of g.items) if (it.id === id) return it;
  return null;
}
