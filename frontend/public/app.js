const root = document.getElementById('app');
const nav = document.getElementById('nav');
const toastEl = document.getElementById('toast');

const state = {
  token: localStorage.getItem('token'),
  user: JSON.parse(localStorage.getItem('user') || 'null'),
  cart: JSON.parse(localStorage.getItem('cart') || '[]').filter((l) => l.image), // [{ id, name, image, price_cents, stock, qty }]
};

const money = (cents) => `$${(cents / 100).toFixed(2)}`;

// Builds DOM nodes with textContent only, so user/product text is never parsed as HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') el.className = value;
    else if (value === true) el.setAttribute(key, '');
    else if (value !== false && value != null) el.setAttribute(key, value);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 2200);
}

async function api(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
    },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && state.token) logout();
    throw new Error(data?.error || res.statusText);
  }
  return data;
}

// ---- State helpers ----
const saveCart = () => {
  localStorage.setItem('cart', JSON.stringify(state.cart));
  renderNav();
};

function setSession({ token, user }) {
  state.token = token;
  state.user = user;
  localStorage.setItem('token', token);
  localStorage.setItem('user', JSON.stringify(user));
}

function logout() {
  state.token = null;
  state.user = null;
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  renderNav();
  location.hash = '#/';
}

function addToCart(product, qty = 1) {
  const line = state.cart.find((l) => l.id === product.id);
  const wanted = (line?.qty || 0) + qty;
  if (wanted > product.stock) return toast(`Only ${product.stock} in stock`);
  if (line) Object.assign(line, { qty: wanted, stock: product.stock, price_cents: product.price_cents });
  else {
    const { id, name, image, price_cents, stock } = product;
    state.cart.push({ id, name, image, price_cents, stock, qty });
  }
  saveCart();
  toast(`Added "${product.name}" to cart`);
}

const cartCount = () => state.cart.reduce((n, l) => n + l.qty, 0);
const cartTotal = () => state.cart.reduce((sum, l) => sum + l.price_cents * l.qty, 0);

const photo = (src, alt, cls) => h('img', { class: cls, src, alt, loading: 'lazy' });

// ---- Layout ----
function renderNav() {
  nav.replaceChildren(
    h('a', { href: '#/' }, 'Shop'),
    h('a', { href: '#/cart' }, 'Cart ', h('span', { class: 'badge' }, String(cartCount()))),
    ...(state.user
      ? [
          h('a', { href: '#/orders' }, 'My orders'),
          h('span', { class: 'muted' }, `Hi, ${state.user.name}`),
          h('button', { class: 'link', onClick: logout }, 'Logout'),
        ]
      : [h('a', { href: '#/login' }, 'Login'), h('a', { href: '#/register' }, 'Sign up')])
  );
}

function stockLabel(p) {
  if (p.stock === 0) return h('span', { class: 'stock-out' }, 'Out of stock');
  if (p.stock <= 5) return h('span', { class: 'stock-low' }, `Only ${p.stock} left`);
  return h('span', { class: 'muted' }, 'In stock');
}

// ---- Views ----
async function homeView() {
  let category = '';
  let search = '';
  const categories = await api('/api/categories');
  const grid = h('div', { class: 'grid' });
  const chips = h('div', { class: 'chips' });

  async function loadProducts() {
    const params = new URLSearchParams({ category, search });
    const products = await api(`/api/products?${params}`);
    grid.replaceChildren(
      ...(products.length
        ? products.map((p) =>
            h('div', { class: 'card' },
              h('a', { href: `#/product/${p.id}`, class: 'thumb' }, photo(p.image, p.name)),
              h('div', { class: 'card-body' },
                h('span', { class: 'category' }, p.category),
                h('h3', {}, h('a', { href: `#/product/${p.id}` }, p.name)),
                stockLabel(p),
                h('div', { class: 'spacer' }),
                h('div', { class: 'price' }, money(p.price_cents)),
                h('button', { disabled: p.stock === 0, onClick: () => addToCart(p) }, 'Add to cart')
              )
            )
          )
        : [h('p', { class: 'muted' }, 'No products found.')])
    );
  }

  function renderChips() {
    chips.replaceChildren(
      ...['', ...categories].map((c) =>
        h('button', {
          class: `chip${c === category ? ' active' : ''}`,
          onClick: () => {
            category = c;
            renderChips();
            loadProducts();
          },
        }, c || 'All')
      )
    );
  }

  let timer;
  const searchInput = h('input', {
    type: 'search',
    placeholder: 'Search products…',
    onInput: (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        search = e.target.value;
        loadProducts();
      }, 250);
    },
  });

  renderChips();
  await loadProducts();
  return h('div', {},
    h('section', { class: 'hero' },
      h('h1', {}, 'Quality products, delivered.'),
      h('p', {}, 'Electronics, clothing, home essentials and books at honest prices.')
    ),
    h('h2', {}, 'Shop all products'),
    h('div', { class: 'toolbar' }, searchInput, chips),
    grid
  );
}

async function productView(id) {
  const p = await api(`/api/products/${id}`);
  const qty = h('input', { type: 'number', min: '1', max: String(p.stock), value: '1' });
  return h('div', {},
    h('p', {}, h('a', { href: '#/' }, '← Back to shop')),
    h('div', { class: 'panel detail' },
      photo(p.image, p.name, 'detail-img'),
      h('div', {},
        h('h1', {}, p.name),
        h('p', { class: 'muted' }, p.category),
        h('p', {}, p.description),
        h('div', { class: 'price' }, money(p.price_cents)),
        stockLabel(p),
        h('div', { class: 'actions' },
          qty,
          h('button', {
            disabled: p.stock === 0,
            onClick: () => addToCart(p, Math.max(1, parseInt(qty.value, 10) || 1)),
          }, 'Add to cart')
        )
      )
    )
  );
}

function cartView() {
  if (state.cart.length === 0) {
    return h('div', {}, h('h1', {}, 'Your cart'), h('p', { class: 'muted' }, 'Your cart is empty. '), h('a', { class: 'btn', href: '#/' }, 'Start shopping'));
  }
  const change = (line, delta) => {
    const qty = line.qty + delta;
    if (qty < 1) state.cart = state.cart.filter((l) => l !== line);
    else if (qty > line.stock) return toast(`Only ${line.stock} in stock`);
    else line.qty = qty;
    saveCart();
    route();
  };
  return h('div', {},
    h('h1', {}, 'Your cart'),
    h('div', { class: 'panel' },
      state.cart.map((l) =>
        h('div', { class: 'row' },
          photo(l.image, l.name, 'thumb-sm'),
          h('div', { class: 'grow' }, h('a', { href: `#/product/${l.id}` }, l.name), h('div', { class: 'muted' }, money(l.price_cents))),
          h('div', { class: 'qty' },
            h('button', { class: 'secondary', onClick: () => change(l, -1) }, '−'),
            h('span', {}, String(l.qty)),
            h('button', { class: 'secondary', onClick: () => change(l, 1) }, '+')
          ),
          h('strong', {}, money(l.price_cents * l.qty))
        )
      ),
      h('div', { class: 'total' }, h('span', {}, 'Total'), h('span', {}, money(cartTotal()))),
      h('p', {}, h('a', { class: 'btn', href: '#/checkout' }, 'Checkout'))
    )
  );
}

function checkoutView() {
  if (!state.user) {
    sessionStorage.setItem('returnTo', '#/checkout');
    location.hash = '#/login';
    return null;
  }
  if (state.cart.length === 0) {
    location.hash = '#/cart';
    return null;
  }
  const error = h('div', { class: 'error' });
  const name = h('input', { required: true, value: state.user.name });
  const address = h('textarea', { required: true, rows: '3', placeholder: 'Street, city, postal code' });
  const submit = h('button', { type: 'submit' }, 'Place order');

  const form = h('form', {
    class: 'form',
    style: 'max-width:none',
    onSubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      submit.disabled = true;
      try {
        await api('/api/orders', {
          method: 'POST',
          body: {
            items: state.cart.map((l) => ({ productId: l.id, quantity: l.qty })),
            shippingName: name.value,
            shippingAddress: address.value,
          },
        });
        state.cart = [];
        saveCart();
        toast('Order placed! 🎉');
        location.hash = '#/orders';
      } catch (err) {
        error.textContent = err.message;
        submit.disabled = false;
      }
    },
  },
    h('label', {}, 'Full name', name),
    h('label', {}, 'Shipping address', address),
    error,
    submit
  );

  return h('div', {},
    h('h1', {}, 'Checkout'),
    h('div', { class: 'two-col' },
      h('div', { class: 'panel' }, form),
      h('div', { class: 'panel' },
        h('h3', {}, 'Order summary'),
        state.cart.map((l) =>
          h('div', { class: 'row' }, photo(l.image, l.name, 'thumb-sm'), h('span', { class: 'grow' }, `${l.name} × ${l.qty}`), h('span', {}, money(l.price_cents * l.qty)))
        ),
        h('div', { class: 'total' }, h('span', {}, 'Total'), h('span', {}, money(cartTotal())))
      )
    )
  );
}

async function ordersView() {
  if (!state.user) {
    sessionStorage.setItem('returnTo', '#/orders');
    location.hash = '#/login';
    return null;
  }
  const orders = await api('/api/orders');
  return h('div', {},
    h('h1', {}, 'My orders'),
    orders.length === 0
      ? h('p', { class: 'muted' }, 'No orders yet.')
      : orders.map((o) =>
          h('div', { class: 'panel order' },
            h('div', { class: 'order-head' },
              h('strong', {}, `Order #${o.id}`),
              h('span', { class: 'muted' }, new Date(o.created_at).toLocaleString()),
              h('span', { class: 'status' }, o.status)
            ),
            o.items.map((i) =>
              h('div', { class: 'row' }, photo(i.image, i.name, 'thumb-sm'), h('span', { class: 'grow' }, `${i.name} × ${i.quantity}`), h('span', {}, money(i.unit_price_cents * i.quantity)))
            ),
            h('div', { class: 'muted' }, `Ship to: ${o.shipping_name}, ${o.shipping_address}`),
            h('div', { class: 'total' }, h('span', {}, 'Total'), h('span', {}, money(o.total_cents)))
          )
        )
  );
}

function authView(mode) {
  const isRegister = mode === 'register';
  const error = h('div', { class: 'error' });
  const name = h('input', { required: true, autocomplete: 'name' });
  const email = h('input', { type: 'email', required: true, autocomplete: 'email' });
  const password = h('input', { type: 'password', required: true, minlength: '6', autocomplete: isRegister ? 'new-password' : 'current-password' });

  return h('div', { class: 'panel form' },
    h('h1', {}, isRegister ? 'Create account' : 'Login'),
    h('form', {
      class: 'form',
      onSubmit: async (e) => {
        e.preventDefault();
        error.textContent = '';
        try {
          const body = { email: email.value, password: password.value };
          if (isRegister) body.name = name.value;
          setSession(await api(`/api/auth/${mode}`, { method: 'POST', body }));
          renderNav();
          const returnTo = sessionStorage.getItem('returnTo') || '#/';
          sessionStorage.removeItem('returnTo');
          location.hash = returnTo;
        } catch (err) {
          error.textContent = err.message;
        }
      },
    },
      isRegister && h('label', {}, 'Name', name),
      h('label', {}, 'Email', email),
      h('label', {}, 'Password', password),
      error,
      h('button', { type: 'submit' }, isRegister ? 'Sign up' : 'Login')
    ),
    isRegister
      ? h('p', {}, 'Already have an account? ', h('a', { href: '#/login' }, 'Login'))
      : h('p', {}, 'New here? ', h('a', { href: '#/register' }, 'Create an account'))
  );
}

// ---- Router ----
const routes = [
  [/^#\/?$/, () => homeView()],
  [/^#\/product\/(\d+)$/, (id) => productView(id)],
  [/^#\/cart$/, () => cartView()],
  [/^#\/checkout$/, () => checkoutView()],
  [/^#\/orders$/, () => ordersView()],
  [/^#\/login$/, () => authView('login')],
  [/^#\/register$/, () => authView('register')],
];

async function route() {
  const hash = location.hash || '#/';
  renderNav();
  try {
    for (const [pattern, view] of routes) {
      const match = hash.match(pattern);
      if (!match) continue;
      const node = await view(...match.slice(1));
      if (node) root.replaceChildren(node);
      window.scrollTo(0, 0);
      return;
    }
    root.replaceChildren(h('h1', {}, 'Page not found'), h('a', { href: '#/' }, 'Back to shop'));
  } catch (err) {
    root.replaceChildren(h('h1', {}, 'Something went wrong'), h('p', { class: 'error' }, err.message), h('a', { href: '#/' }, 'Back to shop'));
  }
}

window.addEventListener('hashchange', route);
route();
