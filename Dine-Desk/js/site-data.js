// Website content (demo storage)
const getSite = () => ({ name: 'Spice Courtyard', tagline: 'Home-style Indian food, cooked to order', about: 'A neighbourhood kitchen serving biryani, tandoor breads and South Indian favourites.', colour: '#047857', phone: '919876543210', address: 'Sample address, Hyderabad', maps: '', instagram: '', facebook: '', logo: '', cover: '', gallery: [], ...store.load('dd_site', {}) });
const safeUrl = u => /^https:\/\//i.test(u) ? u : '';
