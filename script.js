// ==============================================
// 1. КОНФИГУРАЦИЯ
// ==============================================
const WEB_APP_URL = 'https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec';
const CACHE_KEY = 'salt_products_data';
// const CACHE_LIFETIME = 60 * 60 * 1000;
const CACHE_LIFETIME = 0; //

// -----------------------------------------------
// Порядок категорий в фильтре (кнопки слева направо)
// -----------------------------------------------
const CATEGORY_ORDER = [
    'Пищевая соль',
    'Таблетированная',
    'Для животноводства',
    'Техническая',
    'Реагенты',
];

// -----------------------------------------------
// Порядок товаров ВНУТРИ каждой категории.
// Товары не из этого списка добавляются в конец.
// -----------------------------------------------
const PRODUCT_ORDER = {
    'Пищевая соль': [
        'Соль Экстра выварочная',
        'Каменная пищевая',
        'Нитритная соль 0.6%',
    ],
    'Реагенты': [
        // Сначала UOKSA Актив (красные мешки)
        'UOKSA Актив (-30°C)',
        'UOKSA Актив Плюс (с ингибитором)',
        // Двойной контроль
        'UOKSA Двойной контроль (-25°C)',
        // Кристал
        'UOKSA Кристалл (-15°C)',
        // Фрост, Универсал
        'UOKSA Фрост (-35°C)',
        'UOKSA Универсал (-25°C)',
        // Потом насыпные / смеси
        'Пескосоль',
        'Гранитная крошка (2-5 мм)',
        'Противогололедный материал (-10°C)',
    ],
};

let productsData = [];
let cart = [];
let activeFilter = 'all'; // текущий активный фильтр

const productsContainer = document.getElementById('products-container');
const loader = document.getElementById('loader');

// ==============================================
// 2. ИНИЦИАЛИЗАЦИЯ
// ==============================================
document.addEventListener('DOMContentLoaded', () => {
    loadCart();
    fetchProducts();
    initMasks();
    const btn = document.getElementById('send-order-btn');
    if (btn) btn.addEventListener('click', sendOrder);
});

// ==============================================
// 3. МАСКА ТЕЛЕФОНА
// ==============================================
function initMasks() {
    document.querySelectorAll('input[type="tel"]').forEach(input => {
        IMask(input, { mask: '+{7} (000) 000-00-00' });
    });
}

// ==============================================
// 4. TOAST-УВЕДОМЛЕНИЯ
// ==============================================
function showToast(message, isError = false) {
    const toastEl = document.getElementById('liveToast');
    const toastBody = document.getElementById('toastMessage');
    const toastHeader = toastEl.querySelector('.toast-header');
    toastBody.innerText = message;
    toastHeader.classList.toggle('bg-success', !isError);
    toastHeader.classList.toggle('bg-danger', isError);
    new bootstrap.Toast(toastEl).show();
}

// ==============================================
// 5. ЗАГРУЗКА ТОВАРОВ С КЭШЕМ
// ==============================================
async function fetchProducts() {
    const now = Date.now();
    const cachedRaw = localStorage.getItem(CACHE_KEY);

    if (cachedRaw) {
        try {
            const cached = JSON.parse(cachedRaw);
            if (now - cached.timestamp < CACHE_LIFETIME) {
                productsData = cached.data;
                applyFilterAndRender();
                loader.classList.add('d-none');
                return;
            }
        } catch (e) { console.warn('Ошибка кэша'); }
    }

    try {
        const response = await fetch(WEB_APP_URL);
        if (!response.ok) throw new Error('Ошибка сети');
        const data = await response.json();
        productsData = data;
        localStorage.setItem(CACHE_KEY, JSON.stringify({ timestamp: now, data }));
        if (productsData.length === 0) {
            productsContainer.innerHTML = '<p class="text-center text-muted">Нет товаров.</p>';
        } else {
            initFilters();
            applyFilterAndRender();
        }
    } catch (error) {
        console.error('Ошибка загрузки:', error);
        if (cachedRaw) {
            try {
                const cached = JSON.parse(cachedRaw);
                productsData = cached.data;
                applyFilterAndRender();
                showToast('Нет связи с сервером. Показаны сохранённые цены.', true);
            } catch (e) {
                productsContainer.innerHTML = '<div class="alert alert-danger">Не удалось загрузить каталог.</div>';
            }
        } else {
            productsContainer.innerHTML = '<div class="alert alert-danger">Не удалось загрузить каталог.</div>';
        }
    } finally {
        loader.classList.add('d-none');
    }
}

// ==============================================
// 5б. СОРТИРОВКА И ФИЛЬТРАЦИЯ
// ==============================================

// Сортирует массив товаров согласно CATEGORY_ORDER и PRODUCT_ORDER
function sortProducts(products) {
    return [...products].sort((a, b) => {
        const catA = CATEGORY_ORDER.indexOf(a.category);
        const catB = CATEGORY_ORDER.indexOf(b.category);
        const ci = (catA === -1 ? 999 : catA) - (catB === -1 ? 999 : catB);
        if (ci !== 0) return ci;

        // Внутри категории — по PRODUCT_ORDER
        const order = PRODUCT_ORDER[a.category] || [];
        const pa = order.indexOf(a.title);
        const pb = order.indexOf(b.title);
        return (pa === -1 ? 999 : pa) - (pb === -1 ? 999 : pb);
    });
}

// Рисует кнопки-фильтры над каталогом
function initFilters() {
    // Удаляем старые фильтры если есть
    const existing = document.getElementById('category-filters');
    if (existing) existing.remove();

    // Собираем уникальные категории в правильном порядке
    const cats = [...new Set(productsData.map(p => p.category))]
        .sort((a, b) => {
            const ia = CATEGORY_ORDER.indexOf(a);
            const ib = CATEGORY_ORDER.indexOf(b);
            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
        });

    const wrapper = document.createElement('div');
    wrapper.id = 'category-filters';
    wrapper.className = 'category-filters mb-4';

    // Кнопка «Все»
    const allBtn = document.createElement('button');
    allBtn.className = 'filter-btn active';
    allBtn.textContent = 'Все';
    allBtn.dataset.cat = 'all';
    allBtn.addEventListener('click', () => setFilter('all', allBtn, wrapper));
    wrapper.appendChild(allBtn);

    cats.forEach(cat => {
        const btn = document.createElement('button');
        btn.className = 'filter-btn';
        btn.textContent = cat;
        btn.dataset.cat = cat;
        btn.addEventListener('click', () => setFilter(cat, btn, wrapper));
        wrapper.appendChild(btn);
    });

    // Вставляем перед сеткой товаров
    productsContainer.parentNode.insertBefore(wrapper, productsContainer);
}

function setFilter(cat, clickedBtn, wrapper) {
    activeFilter = cat;
    wrapper.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    clickedBtn.classList.add('active');
    applyFilterAndRender();
}

function applyFilterAndRender() {
    const sorted = sortProducts(productsData);
    const filtered = activeFilter === 'all'
        ? sorted
        : sorted.filter(p => p.category === activeFilter);
    renderProducts(filtered);
}

// ==============================================
// 6. ГРУППИРОВКА ТОВАРОВ ПО НАЗВАНИЮ
// ==============================================
// ==============================================
// 6. ГРУППИРОВКА ТОВАРОВ
// Структура после группировки:
// {
//   title, category, description, image,
//   pomols: [                     ← уникальные помолы (или [''] если помолов нет)
//     { label: 'Помол №1', weights: [ {id, weight, price}, ... ] },
//     ...
//   ]
// }
// ==============================================
function groupProducts(products) {
    const map = new Map();

    products.forEach(p => {
        if (!map.has(p.title)) {
            map.set(p.title, {
                title:       p.title,
                category:    p.category,
                description: p.description,
                image:       p.image,
                pomols:      new Map()   // pomolLabel → [{id, weight, price}]
            });
        }
        const group = map.get(p.title);
        const pomolKey = p.variant || ''; // пустая строка = нет помола

        if (!group.pomols.has(pomolKey)) {
            group.pomols.set(pomolKey, { image: '', weights: [] });
        }
        const pomolEntry = group.pomols.get(pomolKey);
        // Берём картинку из первой строки этого помола
        if (!pomolEntry.image && p.image) pomolEntry.image = p.image;
        pomolEntry.weights.push({
            id:     p.id,
            weight: p.weight || '—',
            price:  p.price
        });
    });

    // Превращаем Map в массив для удобства
    return Array.from(map.values()).map(g => ({
        ...g,
        pomols: Array.from(g.pomols.entries()).map(([label, entry]) => ({
            label,
            image:   entry.image || g.image, // своя картинка или fallback на группу
            weights: entry.weights
        }))
    }));
}

// ==============================================
// 7. ОТРИСОВКА КАРТОЧЕК
// ==============================================
function renderProducts(products) {
    productsContainer.innerHTML = '';
    const groups = groupProducts(products);

    groups.forEach(group => {
        const col = document.createElement('div');
        col.className = 'col-md-6 col-lg-4';

        const card = document.createElement('div');
        card.className = 'product-card h-100';

        // --- Картинка ---
        const imgWrapper = document.createElement('div');
        imgWrapper.className = 'card-img-wrapper';

        const badge = document.createElement('span');
        badge.className = 'category-badge-float';
        badge.textContent = group.category;

        const img = document.createElement('img');
        img.src   = group.pomols[0].image || group.image || 'https://placehold.co/300x200?text=Нет+фото';
        img.alt   = group.title;
        img.loading = 'lazy';
        imgWrapper.append(badge, img);

        // --- Тело ---
        const body = document.createElement('div');
        body.className = 'product-body';

        const titleEl = document.createElement('h5');
        titleEl.className = 'fw-bold text-dark mb-2';
        titleEl.textContent = group.title;

        const descEl = document.createElement('p');
        descEl.className   = 'text-muted small mb-3 flex-grow-1';
        descEl.style.lineHeight = '1.6';
        descEl.textContent = group.description || 'Описание уточняйте у менеджера.';

        // --- Блок выбора (помол + фасовка) ---
        const selectorsBlock = document.createElement('div');
        selectorsBlock.className = 'variants-block mb-3';

        const hasPomols  = group.pomols.length > 1 || group.pomols[0].label !== '';
        const hasWeights = group.pomols[0].weights.length > 1 || hasPomols;

        // Элементы цены — создаём заранее, кнопки будут их обновлять
        const weightNote = document.createElement('small');
        weightNote.className = 'text-muted d-block mb-1';
        weightNote.style.fontSize = '0.8rem';

        const priceEl = document.createElement('div');
        priceEl.className = 'price-tag';

        // Функция обновления цены по выбранному помолу + фасовке
        function updatePrice() {
            const activePomolBtn  = selectorsBlock.querySelector('.pomol-row .variant-btn.active');
            const activeWeightBtn = selectorsBlock.querySelector('.weight-row .variant-btn.active');

            const pomolLabel  = activePomolBtn  ? activePomolBtn.dataset.pomol  : group.pomols[0].label;
            const weightValue = activeWeightBtn ? activeWeightBtn.dataset.weight : group.pomols[0].weights[0].weight;

            const pomolGroup = group.pomols.find(p => p.label === pomolLabel) || group.pomols[0];
            const item       = pomolGroup.weights.find(w => w.weight === weightValue) || pomolGroup.weights[0];

            priceEl.textContent    = formatPrice(item.price) + ' ₽';
            weightNote.textContent = 'за ' + item.weight;

            // Меняем картинку при смене помола
            const newSrc = pomolGroup.image || group.image || 'https://placehold.co/300x200?text=Нет+фото';
            if (img.src !== newSrc) {
                img.style.opacity = '0';
                img.style.transition = 'opacity 0.2s';
                setTimeout(() => {
                    img.src = newSrc;
                    img.style.opacity = '1';
                }, 200);
            }
        }

        // --- Ряд ПОМОЛОВ (только если есть несколько помолов) ---
        if (hasPomols) {
            const pomolLabel = document.createElement('div');
            pomolLabel.className = 'variants-label';
            pomolLabel.textContent = 'Помол:';
            selectorsBlock.appendChild(pomolLabel);

            const pomolRow = document.createElement('div');
            pomolRow.className = 'variants-row pomol-row mb-2';

            group.pomols.forEach((pomol, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'variant-btn' + (idx === 0 ? ' active' : '');
                btn.textContent = pomol.label || pomol.weights[0].weight;
                btn.dataset.pomol = pomol.label;

                btn.addEventListener('click', () => {
                    pomolRow.querySelectorAll('.variant-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');

                    // Перестраиваем ряд фасовок под выбранный помол
                    rebuildWeightRow(pomol);
                    updatePrice();
                });

                pomolRow.appendChild(btn);
            });
            selectorsBlock.appendChild(pomolRow);
        }

        // --- Ряд ФАСОВОК ---
        const weightLabelEl = document.createElement('div');
        weightLabelEl.className = 'variants-label';

        const weightRow = document.createElement('div');
        weightRow.className = 'variants-row weight-row';

        function rebuildWeightRow(pomol) {
            weightRow.innerHTML = '';
            weightLabelEl.style.display = '';
            weightLabelEl.textContent = 'Фасовка:';

            pomol.weights.forEach((item, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'variant-btn' + (idx === 0 ? ' active' : '');
                btn.textContent = item.weight;
                btn.dataset.weight = item.weight;
                btn.dataset.id = item.id;

                btn.addEventListener('click', () => {
                    weightRow.querySelectorAll('.variant-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    updatePrice();
                });

                weightRow.appendChild(btn);
            });
        }

        // Инициализируем первым помолом
        rebuildWeightRow(group.pomols[0]);
        selectorsBlock.append(weightLabelEl, weightRow);

        // Инициализируем цену
        updatePrice();

        // --- Цена + кнопка ---
        const footer = document.createElement('div');
        footer.className = 'd-flex align-items-end justify-content-between border-top pt-3 mt-auto';

        const priceBlock = document.createElement('div');
        priceBlock.append(weightNote, priceEl);

        const addBtn = document.createElement('button');
        addBtn.className = 'btn btn-add-cart px-4';
        addBtn.innerHTML = '<i class="fa-solid fa-cart-plus me-1"></i> В заказ';

        addBtn.addEventListener('click', () => {
            // Берём активную фасовку
            const activeWeightBtn = selectorsBlock.querySelector('.weight-row .variant-btn.active');
            if (activeWeightBtn) {
                addToCart(activeWeightBtn.dataset.id);
            } else {
                addToCart(group.pomols[0].weights[0].id);
            }
        });

        footer.append(priceBlock, addBtn);
        body.append(titleEl, descEl, selectorsBlock, footer);
        card.append(imgWrapper, body);
        col.appendChild(card);
        productsContainer.appendChild(col);
    });
}

// ==============================================
// 8. КОРЗИНА
// ==============================================
function formatPrice(price) {
    return new Intl.NumberFormat('ru-RU').format(price);
}

function loadCart() {
    try {
        const saved = localStorage.getItem('salt_cart');
        if (saved) {
            cart = JSON.parse(saved);
            updateCartBadge();
        }
    } catch (e) { cart = []; }
}

function addToCart(id) {
    const product = productsData.find(p => p.id == id);
    if (!product) return;

    const existing = cart.find(item => item.id == id);
    if (existing) {
        existing.qty += 1;
    } else {
        cart.push({ ...product, qty: 1 });
    }

    saveCart();
    updateCartBadge();
    const label = product.weight ? ` (${product.weight})` : '';
    showToast(`Добавлено: ${product.title}${label}`);
}

function saveCart() {
    localStorage.setItem('salt_cart', JSON.stringify(cart));
    const cartModal = document.getElementById('cartModal');
    if (cartModal.classList.contains('show')) renderCartItems();
}

function updateCartBadge() {
    document.getElementById('cart-count').innerText = cart.reduce((s, i) => s + i.qty, 0);
}

document.getElementById('cartModal').addEventListener('show.bs.modal', renderCartItems);

function renderCartItems() {
    const container = document.getElementById('cart-items');
    const totalEl = document.getElementById('cart-total');
    const sendBtn = document.getElementById('send-order-btn');
    if (!sendBtn) return;

    if (cart.length === 0) {
        container.innerHTML = '<div class="text-center text-muted py-3">Корзина пуста</div>';
        totalEl.innerText = '0';
        sendBtn.disabled = true;
        return;
    }

    let total = 0;
    let html = '<ul class="list-group mb-3">';
    cart.forEach(item => {
        const sum = item.price * item.qty;
        total += sum;
        const weightLabel = item.weight ? ` <small class="text-muted">(${escapeHtml(item.weight)})</small>` : '';
        html += `
            <li class="list-group-item d-flex justify-content-between align-items-center">
                <div class="me-auto">
                    <h6 class="my-0">${escapeHtml(item.title)}${weightLabel}</h6>
                    <small class="text-muted">${formatPrice(item.price)} ₽ × ${item.qty}</small>
                </div>
                <div class="d-flex align-items-center">
                    <div class="btn-group btn-group-sm me-3">
                        <button type="button" class="btn btn-outline-secondary" onclick="changeQty('${item.id}', -1)">−</button>
                        <button type="button" class="btn btn-outline-secondary disabled" style="width:40px;color:#000">${item.qty}</button>
                        <button type="button" class="btn btn-outline-secondary" onclick="changeQty('${item.id}', 1)">+</button>
                    </div>
                    <span class="fw-bold" style="min-width:80px;text-align:right">${formatPrice(sum)} ₽</span>
                    <button class="btn btn-sm text-danger ms-2" onclick="removeFromCart('${item.id}')">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </li>`;
    });
    html += '</ul>';
    container.innerHTML = html;
    totalEl.innerText = formatPrice(total);
    sendBtn.disabled = false;
}

function changeQty(id, delta) {
    const item = cart.find(i => i.id == id);
    if (!item) return;
    item.qty += delta;
    if (item.qty <= 0) removeFromCart(id);
    else saveCart();
    updateCartBadge();
}

function removeFromCart(id) {
    cart = cart.filter(i => i.id != id);
    saveCart();
    updateCartBadge();
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ==============================================
// 9. ОТПРАВКА ЗАКАЗА
// ==============================================
async function sendOrder() {
    const nameInput  = document.getElementById('clientName');
    const phoneInput = document.getElementById('clientPhone');
    const sendBtn    = document.getElementById('send-order-btn');

    if (!nameInput.value.trim() || phoneInput.value.length < 18) {
        showToast('Пожалуйста, заполните имя и корректный телефон.', true);
        if (phoneInput.value.length < 18) phoneInput.focus();
        return;
    }

    const originalText = sendBtn.innerText;
    sendBtn.disabled = true;
    sendBtn.innerText = 'Отправка...';

    const orderData = {
        type:  'order',
        name:  nameInput.value,
        phone: phoneInput.value,
        cart:  cart.map(i => `${i.title}${i.weight ? ' (' + i.weight + ')' : ''} ×${i.qty}`).join(', '),
        total: cart.reduce((s, i) => s + i.price * i.qty, 0)
    };

    try {
        await fetch(WEB_APP_URL, {
            method: 'POST',
            mode:   'no-cors',
            body:   JSON.stringify(orderData)
        });
        showToast('Заказ успешно отправлен! Мы скоро свяжемся с вами.');
        // === НАЧАЛО: КОД ЯНДЕКС.МЕТРИКИ ===
        if (typeof ym !== 'undefined') {
            ym(55639936,'reachGoal','order_success') 
        }
        // === КОНЕЦ: КОД ЯНДЕКС.МЕТРИКИ ===
        cart = [];
        saveCart();
        updateCartBadge();
        bootstrap.Modal.getInstance(document.getElementById('cartModal')).hide();
        document.getElementById('order-form').reset();
    } catch (error) {
        console.error(error);
        showToast('Ошибка отправки. Позвоните нам напрямую.', true);
    } finally {
        sendBtn.disabled = false;
        sendBtn.innerText = originalText;
    }
}

// ==============================================
// 10. ФОРМА "НАПИШИТЕ НАМ"
// ==============================================
const contactForm = document.getElementById('contact-form');

if (contactForm) {
    contactForm.addEventListener('submit', function (e) {
        e.preventDefault();
        const btn = document.getElementById('contactSubmitBtn');
        const phoneInput = document.getElementById('contactPhone');

        if (phoneInput && phoneInput.value.length < 18) {
            showToast('Введите корректный номер телефона', true);
            return;
        }

        const originalBtnText = btn.innerText;
        btn.disabled = true;
        btn.innerText = 'Отправка...';

        fetch(WEB_APP_URL, {
            method:  'POST',
            mode:    'no-cors',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({
                type:    'feedback',
                name:    document.getElementById('contactName').value,
                phone:   phoneInput.value,
                email:   document.getElementById('contactEmail').value,
                message: document.getElementById('contactMessage').value
            })
        })
        .then(() => {
            contactForm.reset();
            showToast('Сообщение отправлено! Менеджер свяжется с вами.');
            // === НАЧАЛО: КОД ЯНДЕКС.МЕТРИКИ ===
            if (typeof ym !== 'undefined') {
                ym(55639936,'reachGoal','contact_success')
            }
            // === КОНЕЦ: КОД ЯНДЕКС.МЕТРИКИ ===
            setTimeout(() => { btn.disabled = false; btn.innerText = originalBtnText; }, 3000);
        })
        .catch(() => {
            showToast('Ошибка отправки. Пожалуйста, позвоните нам.', true);
            btn.disabled = false;
            btn.innerText = originalBtnText;
        });
    });
}

// ==============================================
// 11. GLASS-NAVBAR ПРИ СКРОЛЛЕ
// ==============================================
const navbar = document.querySelector('.navbar');
window.addEventListener('scroll', () => {
    navbar.classList.toggle('navbar-scrolled', window.scrollY > 50);
});