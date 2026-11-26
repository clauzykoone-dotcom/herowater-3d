// Interest-free instalment picker.
// The plans are read from the lists in index.html ([data-plans]) — the HTML is the single source of truth,
// and it stays on the page as plain text when this script does not run.

const money = (n) => n.toLocaleString('en-US') + '₮';
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export function initPlans() {
  const root = document.querySelector('[data-plans]');
  if (!root) return null;

  const products = [...root.querySelectorAll('.plans__product')].map((sec) => ({
    id: sec.dataset.product,
    name: sec.dataset.name,
    price: Number(sec.dataset.price),
    plans: [...sec.querySelectorAll('li')].map((li) => ({
      down: Number(li.dataset.down), months: Number(li.dataset.months), monthly: Number(li.dataset.monthly),
    })),
  }));
  // every plan has to add up to the price of its product; if one does not, keep the plain lists
  for (const p of products) {
    for (const pl of p.plans) {
      if (!(pl.down > 0 && pl.months > 0 && pl.monthly > 0) || pl.down + pl.months * pl.monthly !== p.price) {
        console.error('[plans] a plan does not add up to the price', p.name, pl);
        return null;
      }
    }
  }

  const picker = el('div', 'picker');
  const option = (name, value, main, sub) => {
    const label = el('label', 'opt');
    const input = el('input');
    input.type = 'radio'; input.name = name; input.value = value;
    const body = el('span', 'opt__body');
    body.append(el('span', 'opt__main', main), el('span', 'opt__sub', sub));
    label.append(input, body);
    return { label, input };
  };

  // 1 · product
  const fsProduct = el('fieldset');
  fsProduct.append(el('legend', null, 'Бүтээгдэхүүн'));
  const productOpts = el('div', 'opts opts--products');
  const productInputs = products.map((p) => {
    const o = option('hw-product', p.id, p.name, money(p.price));
    productOpts.append(o.label);
    return o.input;
  });
  fsProduct.append(productOpts);

  // 2 · plan
  const fsPlan = el('fieldset');
  fsPlan.append(el('legend', null, 'Хувилбар'));
  const planOpts = el('div', 'opts');
  fsPlan.append(planOpts);

  // 3 · result
  const result = el('div', 'result');
  result.setAttribute('aria-live', 'polite');
  const eq = el('p', 'eq');
  const term = (k, cls) => {
    const t = el('span', 'eq__term' + (cls ? ' ' + cls : ''));
    const v = el('span', 'eq__v');
    t.append(el('span', 'eq__k', k), v);
    return { t, v };
  };
  const tDown = term('Урьдчилгаа'), tMonths = term('Сар бүр'), tTotal = term('Нийт', 'eq__term--total');
  eq.append(tDown.t, el('span', 'eq__op', '+'), tMonths.t, el('span', 'eq__op', '='), tTotal.t);
  const bar = el('div', 'bar');
  bar.setAttribute('aria-hidden', 'true');
  const key = el('ul', 'bar-key');
  key.setAttribute('aria-hidden', 'true');
  const keyDown = el('li'), keyMonths = el('li');
  const kd = el('span'), km = el('span');
  keyDown.append(el('span', 'sw sw--down'), kd);
  keyMonths.append(el('span', 'sw'), km);
  key.append(keyDown, keyMonths);
  result.append(eq, bar, key);

  picker.append(fsProduct, fsPlan, result);
  root.after(picker);
  root.hidden = true;

  let product = products[0], planIndex = 0;

  function showPlan() {
    const pl = product.plans[planIndex];
    const total = pl.down + pl.months * pl.monthly;
    tDown.v.textContent = money(pl.down);
    tMonths.v.textContent = `${pl.months} сар × ${money(pl.monthly)}`;
    tTotal.v.textContent = money(total);
    kd.textContent = `Урьдчилгаа ${money(pl.down)}`;
    km.textContent = `${pl.months} сар × ${money(pl.monthly)}`;
    // picture: one wide block for the first payment, then one block per month, widths in proportion to the money
    bar.textContent = '';
    const down = el('span', 'bar__seg bar__seg--down');
    down.style.flexGrow = String(pl.down);
    bar.append(down);
    for (let i = 0; i < pl.months; i++) {
      const seg = el('span', 'bar__seg');
      seg.style.flexGrow = String(pl.monthly);
      bar.append(seg);
    }
    picker.dataset.total = String(total);
  }

  function showProduct(p, keepFocus) {
    product = p; planIndex = 0;
    planOpts.textContent = '';
    p.plans.forEach((pl, i) => {
      const o = option('hw-plan', String(i), `${pl.months} сар × ${money(pl.monthly)}`, `Урьдчилгаа ${money(pl.down)}`);
      o.input.checked = i === 0;
      o.input.addEventListener('change', () => { planIndex = i; showPlan(); });
      planOpts.append(o.label);
    });
    productInputs.forEach((inp) => { inp.checked = inp.value === p.id; });
    if (keepFocus) { const cur = productInputs.find((inp) => inp.checked); if (cur) cur.focus({ preventScroll: true }); }
    showPlan();
  }
  productInputs.forEach((inp, i) => inp.addEventListener('change', () => showProduct(products[i])));

  // «… харах» links on the product cards open the picker on that product
  for (const a of document.querySelectorAll('[data-pick]')) {
    a.addEventListener('click', () => {
      const p = products.find((x) => x.id === a.dataset.pick);
      if (p) showProduct(p);
    });
  }

  showProduct(products[0]);
  return { products };
}
