const f = $('form'), site = getSite();
const TEXT = ['name', 'tagline', 'about', 'colour', 'phone', 'address', 'maps', 'instagram', 'facebook'];
TEXT.forEach(k => f.elements[k].value = site[k]);
async function shrink(file, width) {
  const img = await createImageBitmap(file), c = document.createElement('canvas');
  c.width = Math.min(width, img.width); c.height = Math.round(c.width * img.height / img.width);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.75);
}
const save = () => store.set('dd_site', JSON.stringify(site)) ? toast('Website saved') : toast('Could not save. Use fewer or smaller images.');
f.onsubmit = async e => {
  e.preventDefault();
  const hex = f.elements.colour.value, [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  if (0.299 * r + 0.587 * g + 0.114 * b > 150) return toast('Choose a darker colour so white text stays readable');
  if (TEXT.slice(6).some(k => f.elements[k].value && !safeUrl(f.elements[k].value))) return toast('Links must start with https://');
  TEXT.forEach(k => site[k] = f.elements[k].value.trim());
  try {
    const { logo, cover, gallery } = f.elements;
    if (logo.files[0]) site.logo = await shrink(logo.files[0], 200);
    if (cover.files[0]) site.cover = await shrink(cover.files[0], 1200);
    if (gallery.files.length) site.gallery = await Promise.all([...gallery.files].slice(0, 4).map(x => shrink(x, 600)));
  } catch { return toast('One of those files is not a readable image'); }
  save();
};
$('clear').onclick = () => { if (confirm('Remove logo, cover and gallery?')) { site.logo = site.cover = ''; site.gallery = []; save(); } };
