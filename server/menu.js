// The menu of Petit Pain Bakery, a fictional French bakery used for the demo. Names, prices and hours are invented.
// Prices are in dollars here and stored as cents. The owner changes all of it in the app.

const SQUARE = (a, b) => [['6×6', a], ['8×8', b]];

const CAKES = [
  ['Royal Chocolate', SQUARE(40, 60)], ['Triple Chocolate', SQUARE(40, 60)], ['Black Forest', SQUARE(40, 60)], ['Opera', SQUARE(40, 60)], ['Napoleon', SQUARE(40, 60)], ['Tiramisu', SQUARE(40, 60)],
  ['Mont-Blanc', [['6″', 40], ['8″', 60], ['9″', 70]]], ['Hazelnut Praline', [['6″', 40], ['8″', 60]]], ['St. Honoré', [['6″', 40], ['8″', 60], ['9″', 70]]],
  ['Petit Pain Cake', [['6″', 40], ['8″', 60], ['9″', 70]]], ['Raspberry Charlotte', [['6″', 40], ['8″', 60], ['9″', 70]]], ['Mango Passion', [['8″', 60], ['9″', 70]]],
  ['Fraisier', [['6″', 40], ['8″', 60], ['9″', 70]]], ['Pistachio Cake', [['8″', 80]]], ['Caramel Biscuit Cake', [['8″', 60], ['9″', 70]]], ['Cookies and Cream Cake', [['6″', 40], ['8″', 60], ['9″', 70]]],
  ['Tropézienne', [['9″', 50]]], ['Lemon Meringue', [['8″', 40], ['9″', 45]]],
  ['Chocolate Mousse Dome', [['6″', 40], ['8″', 60], ['9″', 70]]], ['Paris-Brest', [['9″', 50]]],
];
for (const cake of CAKES) if (!['Raspberry Charlotte', 'Mango Passion'].includes(cake[0])) cake[1].unshift(['Individual', 7]);

const TARTS = [
  ['Apple Custard Tart', [['8″', 40], ['9″', 45]]], ['Pistachio Tart', [['8″', 55], ['9″', 65]]], ['Mixed Fruit Tart', [['8″', 40], ['9″', 45]]],
  ['Apple Crumble Pie', [['8″', 40], ['9″', 45]]], ['Apricot Tart', [['8″', 40], ['9″', 45]]], ['Pear and Almond Tart', [['8″', 40], ['9″', 45]]],
  ['Pecan Pie', [['8″', 40], ['9″', 45]]], ['Pear Tart', [['8″', 40], ['9″', 45]]],
];

const REG_MINI = (regular, mini) => [['Regular', regular], ['Mini', mini]];
const LOAF = (regular, small, rolls) => [['Regular', regular], ['Small', small], ['Rolls', rolls]];

// [family, sizes or single price, label]
const PASTRY = [
  ['Croissant', REG_MINI(4, 2), 'Dairy'], ['Almond Croissant', REG_MINI(5, 3), 'Dairy'], ['Pain au Chocolat', REG_MINI(4.5, 2), 'Dairy'], ['Pain au Raisin', REG_MINI(4.5, 2.5), 'Dairy'],
  ['Cinnamon Twist', REG_MINI(3.5, 2.5), 'Parve'], ['Chocolate Twist', REG_MINI(3.5, 2.5), 'Parve'], ['Muffin (mixed flavors)', REG_MINI(3, 2), 'Parve'],
  ['Cheese Danish', 5, 'Dairy'], ['Cinnamon Roll', 4.5, 'Dairy'], ['Big Brioche', 12, 'Parve'], ['Cheese Feuilleté', 3.5, 'Dairy'], ['Spinach Feuilleté', 3.5, 'Dairy'], ['Potato Feuilleté', 3.5, 'Dairy'],
];

export const EXTRAS = [['Candles', 3.5], ['Big Candles', 5]];
export const CAFE_ADDONS = [['Add Avocado', 2], ['Add Egg', 2], ['Add Cheese', 1.5], ['Add Salmon', 4.5]];
const BREADS = [['Country Sourdough Loaf', 8], ['Baguette (Regular)', 3], ['Multigrain Loaf', 8]];

const BRIOCHES = [
  ['Brioche Loaf', LOAF(8, 4, 2)], ['Seeded Brioche', LOAF(8, 4, 2)], ['Milk Bread', LOAF(8, 4, 2)], ['Gluten Free Loaf', LOAF(13, 6, 3.5)],
  ['Raisin Brioche', [['Regular', 9], ['Small', 4.5]]],
  ['Brioche Crown', 9.5], ['Pull-Apart Brioche', 9.5], ['Five-Seed Loaf', 8.5], ['Chocolate Chip Brioche', 9.5],
  ['Party Baguette (price per foot, enter the number of feet)', 20],
];

const MUFFIN_FLAVORS = ['Blueberry', 'Chocolate Chip', 'Carrot', 'Red Velvet', 'Pecan', 'Vanilla Bean', 'Banana', 'Cinnamon', 'Lemon Poppy Seed'];
const MOUSSE_FLAVORS = ['Mango', 'Strawberry', 'Raspberry', 'Lemon', 'Hazelnut'];
const TUILES = [['¼ lb', 4.5], ['½ lb', 9], ['1 lb', 18]];

const LOAF_CAKES = [['Marble Cake', 15, 'Parve'], ['Lemon Pound Cake', 15, 'Parve']];

const KITCHEN = [
  ['Combos', [['Coffee and Croissant (any croissant, 12oz coffee)', 7], ['Breakfast Special (egg croissant, salad, coffee)', 16], ['Omelette Breakfast (omelette, baguette, potatoes, salad, coffee)', 18],
    ['Lunch Special (any sandwich, salad, drink)', 19], ['Fruit Breakfast (yogurt fruit bowl, orange juice)', 17]]],
  ['Crepes', [['Butter and Sugar Crepe', 9], ['Hazelnut Spread and Strawberry Crepe', 12], ['Hazelnut Spread and Banana Crepe', 12], ['Egg and Cheese Savory Crepe', 14], ['Mushroom Savory Crepe', 15]]],
  ['Sandwiches', [['Omelette Baguette', 16], ['Egg and Cheese Croissant', 13], ['Salmon Avocado Croissant', 17], ['Avocado Panini', 16], ['Tuna Melt Panini', 16], ['Caprese Panini', 15],
    ['Niçoise Sandwich', 17], ['Salmon Bagel', 14], ['Bagel with Cream Cheese', 8.5], ['Avocado Toast', 15], ['Tomato Basil Toast', 14], ['Salmon Toast', 16]]],
  ['Pasta', [['Tomato and Basil Pasta', 15], ['Pesto Pasta', 16], ['Mushroom Cream Pasta', 17]]],
  ['Breakfast', [['Omelette Plate', 16], ['Build Your Own Omelette', 18], ['Breakfast Burrito Plate', 17], ['Avocado Hash and Egg', 17], ['Eggs Benedict', 17], ['Baked Eggs Provençal', 17], ['Granola Bowl', 13],
    ['Yogurt Bowl', 9.5], ['Belgian Waffle', 9.5], ['French Toast', 13.5]]],
  ['Salads', [['Caesar Salad', 15], ['Avocado Arugula Salad', 17], ['Tuna Salad', 17], ['Garden Salad', 16]]],
  ['Quiche and pizza', [['Spinach and Feta Quiche', 12.5], ['Mushroom Flatbread', 6]]],
  ['Extra sides', [['Side Salad', 3], ['Side of Fruit', 5], ['Roasted Potatoes (side)', 4], ['Scoop of Tuna', 4], ['Cucumber Tomato Salad (side)', 3.5], ['Hashbrowns (side)', 4], ...CAFE_ADDONS]],
];

const THANKSGIVING = [
  ['Thanksgiving Pumpkin Pie', 22, 'tarts'], ['Thanksgiving Apple Pie', 25, 'tarts'], ['Thanksgiving Cranberry Pie', 25, 'tarts'],
  ['Thanksgiving Chocolate Pecan Pie', 28, 'tarts'], ['Thanksgiving Cupcake', 5, 'cakes'],
];
const THANKSGIVING_TARTS = ['Almond Apple Tart', 'Apple Custard Tart', 'Pecan Tart'];

// Cakes that can be cut ahead of pickup. Tarts, St. Honoré, Paris-Brest and the loaf cakes are left off.
export const PRECUT = new Set(['Royal Chocolate', 'Triple Chocolate', 'Black Forest', 'Opera', 'Napoleon', 'Tiramisu', 'Hazelnut Praline', 'Petit Pain Cake', 'Raspberry Charlotte', 'Mango Passion', 'Fraisier', 'Caramel Biscuit Cake', 'Cookies and Cream Cake', 'Pistachio Cake', 'Mont-Blanc', 'Chocolate Mousse Dome', 'Tropézienne']);
const SHEETS = (q, h, f) => [['¼ sheet (20–25)', q], ['½ sheet (30–50)', h], ['Full sheet (50–90)', f]];
const TART_SHEETS = (q, h, f) => [['¼ sheet (20–30)', q], ['½ sheet (30–45)', h], ['Full sheet (50–60)', f]];
const SHEET_CAKES = [
  ['Triple Chocolate', SHEETS(100, 150, 200)], ['Opera', SHEETS(120, 160, 220)], ['Cookies and Cream Cake', SHEETS(120, 160, 220)], ['Royal Chocolate', SHEETS(120, 160, 220)], ['Caramel Biscuit Cake', SHEETS(120, 160, 220)],
  ['Black Forest', SHEETS(120, 160, 220)], ['Pistachio Cake', SHEETS(220, 260, 320)], ['Napoleon', SHEETS(100, 150, 200)], ['Tiramisu', SHEETS(100, 150, 200)], ['Mont-Blanc', SHEETS(120, 160, 220)],
  ['Fraisier', SHEETS(110, 150, 210)], ['St. Honoré', SHEETS(120, 160, 220)], ['Petit Pain Cake', SHEETS(110, 150, 210)], ['Raspberry Charlotte', SHEETS(120, 160, 220)],
  ['Chocolate Mousse Dome', SHEETS(120, 160, 220)], ['Hazelnut Praline', SHEETS(120, 160, 220)], ['Carrot Cake', SHEETS(120, 160, 220)],
];
const SHEET_TARTS = [
  ['Mixed Fruit Tart', TART_SHEETS(95, 125, 250)], ['Lemon Meringue Tart', TART_SHEETS(95, 125, 225)], ['Pear and Almond Tart', TART_SHEETS(95, 115, 225)],
  ['Apricot Tart', TART_SHEETS(95, 115, 225)], ['Apple Custard Tart', TART_SHEETS(95, 115, 225)], ['Pear Tart', TART_SHEETS(95, 115, 225)],
  ['Tart Tatin', [['8″', 65], ['9″', 75], ['12″', 130]]],
];

// [name or family, price, flavors]; with flavors it is one family and the flavor is the size.
const CATERING_PASTRY = [
  ['Catering Mini Pain au Chocolat', 2.5], ['Catering Mini Croissant', 2.5], ['Catering Mini Sugar Brioche', 2.5], ['Catering Mini Plain Brioche', 2.5], ['Catering Mini Muffin', 2.5],
  ['Catering Mini Almond Croissant', 3], ['Catering Mini Pain au Raisin', 3], ['Catering Mini Cinnamon Roll', 3], ['Catering Mini Chocolate Twist', 3], ['Catering Mini Cinnamon Twist', 3], ['Catering Mini Fruit Danish', 3],
  ['Catering Pain au Chocolat', 4.5], ['Catering Croissant', 4.5], ['Catering Pain au Raisin', 4.5], ['Catering Brioche', 4.5], ['Catering Cinnamon Roll', 4.5],
  ['Catering Chocolate and Cinnamon Twist', 4.5], ['Catering Muffin', 4.5], ['Catering Almond Croissant', 4.5],
  ['Catering Mini Feuilletés', 3, ['Cheese', 'Spinach', 'Potato']], ['Catering Bread Display', 40],
];
const CATERING_TRAYS = [
  ['Catering Mini Quiche (2 inch)', 3.5, ['Spinach/Feta', 'Mushroom/Onion']],
  ['Catering Individual Quiche (5 inch)', 8.5, ['Spinach/Feta', 'Mushroom/Onion', 'Goat Cheese/Pepper']],
  ['Catering Tart Quiche', 32, ['Spinach/Feta', 'Mushroom/Onion', 'Goat Cheese/Pepper']],
  ['Catering Mini Pizza', 3, ['Mozzarella/Tomato', 'Mushroom/Tomato', 'Olive', 'Tuna']], ['Catering Mini Pizza, Pepper', 3.25],
  ['Catering Cheese Platter', 175],
  ['Catering Bagel Station (per person)', 6.5],
];
const CATERING_BITES = [
  ['Catering Mini Egg Croissant Sandwich', 4], ['Catering Mini Salmon Croissant Sandwich', 5], ['Catering Mini Tuna Roll', 3.5], ['Catering Niçoise Sandwich, Baguette', 4],
  ['Catering Niçoise Sandwich, Roll', 3.5], ['Catering Mini Salmon Roll', 3.75], ['Catering Mini Bagel and Cream Cheese', 3], ['Catering Mini Veggie Roll', 3],
  ['Catering Mini Caprese Sandwich', 3], ['Catering Mini Egg Roll', 3], ['Catering Mini Cucumber Roll', 2.75], ['Catering Tomato Basil Toast', 3], ['Catering Mini Brie Baguette', 3.5],
  ['Catering Crostini Pear and Honey', 3.25], ['Catering Crostini Fig and Goat Cheese', 3.25], ['Catering Crostini Cranberry and Brie', 3.25],
];
const CATERING_SALADS = [
  ['Catering Caesar Salad', [['Small', 40], ['Medium', 50], ['Big', 60]]], ['Catering Garden Salad', [['Small', 50], ['Medium', 60], ['Big', 70]]], ['Catering Tuna Salad', [['Small', 50], ['Medium', 60], ['Big', 70]]],
  ['Catering Quinoa Salad', [['Small', 50], ['Medium', 60], ['Big', 70]]], ['Catering Arugula Salad', [['Small', 50], ['Medium', 60], ['Big', 70]]],
];

export const DISCOUNTS = [0, 10, 15, 20, 50];

const cents = (dollars) => Math.round(dollars * 100);

/** One flat row per sellable thing: { name, family, size_label, category, price_cents, label, asks_inscription, department } */
export function menuProducts() {
  const rows = [];
  const add = (row) => rows.push({ family: '', size_label: '', label: '', asks_inscription: 0, open_price: 0, ...row, price_cents: cents(row.price) });
  const sized = (list, category, department, extra = {}) => {
    for (const [family, options, label = ''] of list) {
      if (Array.isArray(options)) for (const [size, price] of options) add({ name: `${family}, ${size}`, family, size_label: size, category, price, department, label, ...extra });
      else add({ name: family, category, price: options, department, label, ...extra });
    }
  };
  sized(CAKES, 'Cakes', 'cakes', { asks_inscription: 1 });
  for (const [name, price] of EXTRAS) add({ name, category: 'Extras', price, department: 'cakes' });
  sized(TARTS, 'Tarts and pies', 'tarts');
  sized(PASTRY, 'Croissants and pastry', 'bread');
  for (const flavor of MUFFIN_FLAVORS) sized([[`${flavor} Muffin`, REG_MINI(3, 2), 'Parve']], 'Muffins', 'bread');
  sized(BREADS, 'Bread', 'bread');
  sized(BRIOCHES, 'Brioche and loaves', 'bread');
  sized(LOAF_CAKES, 'Loaf cakes', 'cakes');
  sized([['Tuiles (almond cookies, sold by weight)', TUILES]], 'Cookies', 'bread');
  for (const flavor of MOUSSE_FLAVORS) add({ name: `Mousse Cup, ${flavor} (individual)`, category: 'Individual desserts', price: 9.5, department: 'cakes' });
  add({ name: 'Lemon Meringue, individual', category: 'Individual desserts', price: 0, department: 'tarts', open_price: 1 });
  add({ name: 'Custom cake (type the price that was quoted)', category: 'Custom', price: 0, department: 'cakes', open_price: 1, asks_inscription: 1 });
  for (const [name, price, department] of THANKSGIVING) add({ name, category: 'Thanksgiving', price, department });
  for (const name of THANKSGIVING_TARTS) for (const [size, price] of [['8″', 40], ['9″', 45]]) add({ name: `Thanksgiving ${name}, ${size}`, family: `Thanksgiving ${name}`, size_label: size, category: 'Thanksgiving', price, department: 'tarts' });
  for (const [category, items] of KITCHEN) for (const [name, price] of items) add({ name, category, price, department: 'kitchen' });
  const flat = (list, category, department) => {
    for (const [name, price, flavors] of list) {
      if (flavors) for (const flavor of flavors) add({ name: `${name}, ${flavor}`, family: name, size_label: flavor, category, price, department, added: true });
      else add({ name, category, price, department, added: true });
    }
  };
  sized(SHEET_CAKES, 'Cakes', 'cakes', { asks_inscription: 1, added: true });
  sized(SHEET_TARTS, 'Tarts and pies', 'tarts', { added: true });
  flat(CATERING_PASTRY, 'Catering pastry', 'bread');
  flat(CATERING_TRAYS, 'Catering trays', 'kitchen');
  flat(CATERING_BITES, 'Catering bites', 'kitchen');
  sized(CATERING_SALADS, 'Catering trays', 'kitchen', { added: true });
  for (const row of rows) row.can_precut = row.category === 'Cakes' && PRECUT.has(row.family || row.name) ? 1 : 0;
  return rows;
}

export const menuAdditions = () => menuProducts().filter((row) => row.added);

// Sunday to Thursday 7:00 to 18:00, Friday 7:00 to 14:00, closed Saturday.
export const OPENING_HOURS = {
  0: ['07:00', '18:00'], 1: ['07:00', '18:00'], 2: ['07:00', '18:00'], 3: ['07:00', '18:00'], 4: ['07:00', '18:00'], 5: ['07:00', '14:00'],
};

export const BAKERY = {
  name: 'Petit Pain Bakery',
  tagline: 'French bakery and café',
  address: '100 Main Street, Springfield',
  phone: '(555) 010-0100',
  email: 'hello@example.com',
  website: 'https://www.example.com',
  dietary: 'Every pastry is marked dairy or parve on its label.',
  hours: ['Sunday to Thursday 7:00 AM to 6:00 PM', 'Friday 7:00 AM to 2:00 PM', 'Saturday closed', 'Café kitchen 7:00 AM to 2:00 PM'],
  about: 'Croissants, breads, tarts and layer cakes made every morning, plus sandwiches, salads and hot dishes for lunch, catering and celebration cakes.',
  notes: ['Dairy or parve is marked on every pastry.', 'Gluten free loaves are available on request.', 'Catering: pastry platters and food trays. Ask for the catering menu.', 'Custom cakes: birthdays, weddings and parties.'],
};
