/* Урожайная долина — браузерная ферма. Чистый JS, без зависимостей. */
(() => {
  'use strict';

  const SAVE_KEY = 'urozhay_dolina_v1';
  const PLOT_COUNT = 12;
  const FREE_PLOTS = 6;
  const PLOT_COSTS = [0, 0, 0, 0, 0, 0, 120, 200, 320, 480, 700, 980, 1300];

  const CROPS = {
    wheat:      { name: 'Пшеница',   emoji: '🌾', cost: 5,   time: 12,  sell: 9,   xp: 3,  lvl: 1 },
    carrot:     { name: 'Морковь',   emoji: '🥕', cost: 12,  time: 30,  sell: 23,  xp: 6,  lvl: 1 },
    strawberry: { name: 'Клубника',  emoji: '🍓', cost: 24,  time: 60,  sell: 52,  xp: 11, lvl: 2 },
    pumpkin:    { name: 'Тыква',     emoji: '🎃', cost: 50,  time: 120, sell: 115, xp: 22, lvl: 3 },
    sunflower:  { name: 'Подсолнух', emoji: '🌻', cost: 100, time: 240, sell: 250, xp: 40, lvl: 4 },
    watermelon: { name: 'Арбуз',     emoji: '🍉', cost: 180, time: 420, sell: 480, xp: 70, lvl: 5 }
  };
  const CROP_IDS = Object.keys(CROPS);

  const UPGRADES = {
    water:  { name: 'Капельный полив', desc: 'Срок созревания −8% за уровень', emoji: '💧', max: 5, costs: [80, 200, 450, 900, 1800] },
    seed:   { name: 'Элитные семена',  desc: 'Цена продажи +12% за уровень',   emoji: '🌱', max: 5, costs: [100, 240, 520, 1000, 2000] },
    trader: { name: 'Торговый агент',  desc: 'Награда за заказы +15% за уровень', emoji: '🤝', max: 3, costs: [250, 600, 1400] }
  };

  const RANKS = ['Новичок', 'Огородник', 'Фермер', 'Хозяин полей', 'Магнат урожая', 'Легенда долины'];
  const CUSTOMERS = [
    { name: 'Тётя Валя', emoji: '👵' },
    { name: 'Кафе «Уют»', emoji: '☕' },
    { name: 'Пекарня', emoji: '🥐' },
    { name: 'Городской рынок', emoji: '🏪' },
    { name: 'Шеф-повар', emoji: '👨‍🍳' },
    { name: 'Школьная столовая', emoji: '🍽️' }
  ];

  const $ = (sel) => document.querySelector(sel);

  /* ---------------- Состояние ---------------- */
  function freshState() {
    const warehouse = {};
    CROP_IDS.forEach((id) => { warehouse[id] = 0; });
    return {
      coins: 40,
      level: 1,
      xp: 0,
      totalEarned: 0,
      totalHarvests: 0,
      ordersDone: 0,
      unlockedPlots: FREE_PLOTS,
      plots: Array.from({ length: PLOT_COUNT }, () => ({ crop: null, plantedAt: 0, watered: false })),
      warehouse,
      upgrades: { water: 0, seed: 0, trader: 0 },
      orders: [],
      sound: true,
      tutorialSeen: false,
      lastSeen: Date.now()
    };
  }

  let state = freshState();

  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || typeof d !== 'object' || !Array.isArray(d.plots)) return;
      const base = freshState();
      state = Object.assign(base, d);
      state.upgrades = Object.assign(base.upgrades, d.upgrades || {});
      state.warehouse = Object.assign(base.warehouse, d.warehouse || {});
      state.plots = base.plots.map((p, i) => Object.assign(p, (d.plots || [])[i] || {}));
      if (!Array.isArray(state.orders) || state.orders.length < 3) {
        state.orders = [makeOrder(), makeOrder(), makeOrder()];
      }
      if (!state.ordersDone) state.ordersDone = 0;
      state.unlockedPlots = Math.max(FREE_PLOTS, Math.min(PLOT_COUNT, Number(state.unlockedPlots) || FREE_PLOTS));
    } catch (e) { /* повреждённое сохранение — начинаем заново */ }
  }

  let saveTimer = 0;
  function save() {
    state.lastSeen = Date.now();
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) { /* приватный режим */ }
  }
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
  }

  /* ---------------- Звук ---------------- */
  let actx = null;
  function audio() {
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
    }
    return actx;
  }
  function tone(freq, dur, type, vol, delay, slideTo) {
    if (!state.sound) return;
    const c = audio();
    if (!c) return;
    if (c.state === 'suspended') c.resume();
    const t0 = c.currentTime + (delay || 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.1, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t0); o.stop(t0 + dur + 0.03);
  }
  const sfx = {
    tap:    () => tone(520, 0.06, 'triangle', 0.06),
    plant:  () => { tone(280, 0.1, 'triangle', 0.14, 0, 460); },
    water:  () => { tone(760, 0.12, 'sine', 0.09, 0, 420); tone(980, 0.1, 'sine', 0.05, 0.08, 700); },
    harvest:() => { tone(620, 0.09, 'triangle', 0.13); tone(880, 0.12, 'triangle', 0.13, 0.08); },
    coin:   () => { tone(1040, 0.07, 'square', 0.055); tone(1380, 0.1, 'square', 0.055, 0.06); },
    error:  () => tone(150, 0.18, 'sawtooth', 0.08, 0, 110),
    levelup:() => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.15, 'triangle', 0.11, i * 0.09)); },
    order:  () => { [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.13, 'triangle', 0.11, i * 0.08)); }
  };

  /* ---------------- Расчёты ---------------- */
  const xpNeed = (lvl) => 40 + (lvl - 1) * 35;
  const rankName = () => RANKS[Math.min(state.level - 1, RANKS.length - 1)];
  const sellPrice = (id) => Math.round(CROPS[id].sell * (1 + 0.12 * state.upgrades.seed));
  const growMs = (id) => CROPS[id].time * 1000 * (1 - 0.08 * state.upgrades.water);

  function plotDuration(p) {
    if (!p.crop) return 0;
    return growMs(p.crop) * (p.watered ? 0.7 : 1);
  }
  function plotProgress(p, now) {
    if (!p.crop) return 0;
    return Math.max(0, Math.min(1, (now - p.plantedAt) / plotDuration(p)));
  }

  function fmtNum(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
  function fmtTime(ms) {
    const s = Math.max(1, Math.ceil(ms / 1000));
    if (s < 60) return s + ' сек';
    return Math.floor(s / 60) + ' мин ' + String(s % 60).padStart(2, '0') + ' сек';
  }

  function makeOrder() {
    const pool = CROP_IDS.filter((id) => CROPS[id].lvl <= state.level);
    const shuffled = pool.slice().sort(() => Math.random() - 0.5);
    const count = Math.min(shuffled.length, state.level >= 3 ? 3 : 2, 1 + Math.floor(Math.random() * 2));
    const picked = shuffled.slice(0, count);
    // в каждом заказе должна быть хотя бы одна дешёвая культура
    if (!picked.some((id) => CROPS[id].cost <= 24)) {
      const cheap = pool.find((id) => CROPS[id].cost <= 24);
      if (cheap && !picked.includes(cheap)) picked[0] = cheap;
    }
    const items = {};
    let base = 0;
    let xp = 0;
    picked.forEach((id) => {
      const cheap = CROPS[id].cost <= 24;
      const qty = 1 + Math.floor(Math.random() * (cheap ? 4 : 2));
      items[id] = qty;
      base += CROPS[id].sell * qty;
      xp += CROPS[id].xp * qty;
    });
    const reward = Math.round(base * 1.6 * (1 + 0.15 * state.upgrades.trader));
    const xpReward = Math.round(xp * 0.55 + 8);
    const c = CUSTOMERS[Math.floor(Math.random() * CUSTOMERS.length)];
    return { customer: c.name, emoji: c.emoji, items, reward, xp: xpReward };
  }

  /* ---------------- Эффекты ---------------- */
  let toastTimer = 0;
  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }
  function popAt(el, text, color) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const s = document.createElement('span');
    s.className = 'pop';
    s.textContent = text;
    s.style.left = (r.left + r.width / 2) + 'px';
    s.style.top = (r.top + r.height * 0.25) + 'px';
    if (color) s.style.color = color;
    $('#pops').appendChild(s);
    setTimeout(() => s.remove(), 1000);
  }
  function bumpCoins() {
    const el = $('#coinsBox');
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  /* ---------------- Игровые действия ---------------- */
  function addCoins(n) {
    state.coins += n;
    if (n > 0) state.totalEarned += n;
    bumpCoins();
  }

  function gainXp(n) {
    state.xp += n;
    let leveled = false;
    while (state.xp >= xpNeed(state.level)) {
      state.xp -= xpNeed(state.level);
      state.level += 1;
      leveled = true;
    }
    if (leveled) {
      sfx.levelup();
      const unlocked = CROP_IDS.filter((id) => CROPS[id].lvl === state.level).map((id) => CROPS[id].name);
      setTimeout(() => {
        toast('🎉 Новый уровень: ' + state.level + '! Звание «' + rankName() + '»' +
          (unlocked.length ? '. Открыто: ' + unlocked.join(', ') : ''));
      }, 500);
    }
  }

  let pickIdx = -1;

  function openPicker(i) {
    pickIdx = i;
    const list = $('#pickerList');
    list.innerHTML = '';
    CROP_IDS.forEach((id) => {
      const c = CROPS[id];
      const unlocked = state.level >= c.lvl;
      const can = unlocked && state.coins >= c.cost;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pick-btn' + (can ? '' : ' disabled');
      btn.innerHTML =
        '<span class="emoji">' + c.emoji + '</span>' +
        '<span class="info"><b>' + c.name + '</b><span>' +
          (unlocked
            ? fmtTime(growMs(id)) + ' · продажа ' + fmtNum(sellPrice(id)) + ' 🪙 · +' + c.xp + ' опыта'
            : 'Откроется на ' + c.lvl + ' уровне') +
        '</span></span>' +
        '<span class="price">' + c.cost + ' 🪙<small>' + (unlocked ? 'семена' : '🔒') + '</small></span>';
      btn.addEventListener('click', () => {
        if (!unlocked) { sfx.error(); toast('Культура откроется на ' + c.lvl + ' уровне'); return; }
        if (state.coins < c.cost) { sfx.error(); toast('Не хватает монет: нужно ' + c.cost + ' 🪙'); return; }
        plant(id);
      });
      list.appendChild(btn);
    });
    $('#picker').hidden = false;
  }

  function closePicker() {
    $('#picker').hidden = true;
    pickIdx = -1;
  }

  function plant(id) {
    if (pickIdx < 0) return;
    const c = CROPS[id];
    if (state.coins < c.cost) { sfx.error(); return; }
    state.coins -= c.cost;
    state.plots[pickIdx] = { crop: id, plantedAt: Date.now(), watered: false };
    sfx.plant();
    closePicker();
    renderAll();
    save();
  }

  function waterPlot(i, el) {
    const p = state.plots[i];
    if (!p.crop || p.watered) return;
    if (plotProgress(p, Date.now()) >= 1) return harvestPlot(i, el);
    p.watered = true;
    sfx.water();
    popAt(el, '💧', '#bfe6ff');
    renderAll();
    save();
  }

  function harvestPlot(i, el) {
    const p = state.plots[i];
    if (!p.crop) return;
    if (plotProgress(p, Date.now()) < 1) { waterPlot(i, el); return; }
    const c = CROPS[p.crop];
    state.warehouse[p.crop] = (state.warehouse[p.crop] || 0) + 1;
    state.totalHarvests += 1;
    sfx.harvest();
    popAt(el, c.emoji + ' +1', '#fff6b0');
    state.plots[i] = { crop: null, plantedAt: 0, watered: false };
    gainXp(c.xp);
    renderAll();
    save();
  }

  function unlockPlot(i, el) {
    if (i !== state.unlockedPlots) {
      sfx.error();
      toast('Сначала откройте предыдущую грядку');
      return;
    }
    const cost = PLOT_COSTS[i] || 0;
    if (state.coins < cost) {
      sfx.error();
      toast('Не хватает монет: нужно ' + fmtNum(cost) + ' 🪙');
      return;
    }
    addCoins(-cost);
    state.unlockedPlots = Math.min(PLOT_COUNT, i + 1);
    sfx.coin();
    popAt(el, '−' + fmtNum(cost) + ' 🪙', '#ffd9a8');
    toast('Новая грядка открыта!');
    renderAll();
    save();
  }

  function sellCrop(id, count) {
    const have = state.warehouse[id] || 0;
    const n = Math.min(have, count);
    if (n <= 0) return;
    const sum = sellPrice(id) * n;
    state.warehouse[id] -= n;
    addCoins(sum);
    sfx.coin();
    if (state.warehouse[id] === 0) {
      state.warehouse[id] = 0;
    }
    toast('Продано: ' + CROPS[id].emoji + ' ×' + n + ' → +' + fmtNum(sum) + ' 🪙');
    renderAll();
    save();
  }

  function sellAll() {
    let total = 0;
    let count = 0;
    CROP_IDS.forEach((id) => {
      const n = state.warehouse[id] || 0;
      if (n > 0) {
        total += sellPrice(id) * n;
        count += n;
        state.warehouse[id] = 0;
      }
    });
    if (!count) { sfx.error(); toast('Склад пуст'); return; }
    addCoins(total);
    sfx.coin();
    toast('Продано ' + count + ' шт. → +' + fmtNum(total) + ' 🪙');
    renderAll();
    save();
  }

  function buyUpgrade(key) {
    const u = UPGRADES[key];
    const lvl = state.upgrades[key] || 0;
    if (lvl >= u.max) return;
    const cost = u.costs[lvl];
    if (state.coins < cost) { sfx.error(); toast('Не хватает монет: нужно ' + fmtNum(cost) + ' 🪙'); return; }
    addCoins(-cost);
    state.upgrades[key] = lvl + 1;
    sfx.coin();
    toast(u.emoji + ' ' + u.name + ': уровень ' + (lvl + 1));
    renderAll();
    save();
  }

  function canDeliver(order) {
    return Object.keys(order.items).every((id) => (state.warehouse[id] || 0) >= order.items[id]);
  }

  function deliverOrder(idx) {
    const order = state.orders[idx];
    if (!order || !canDeliver(order)) { sfx.error(); toast('Не хватает урожая для заказа'); return; }
    Object.keys(order.items).forEach((id) => {
      state.warehouse[id] -= order.items[id];
    });
    addCoins(order.reward);
    state.ordersDone += 1;
    sfx.order();
    toast('✅ ' + order.customer + ': +' + fmtNum(order.reward) + ' 🪙 и +' + order.xp + ' опыта');
    gainXp(order.xp);
    state.orders[idx] = makeOrder();
    renderAll();
    save();
  }

  function share() {
    const text = 'Я — ' + rankName() + ' в игре «Урожайная долина»! Уровень ' + state.level +
      ', ' + fmtNum(state.coins) + ' монет, собрано урожая: ' + state.totalHarvests +
      '. Попробуй и ты: ' + location.href;
    if (navigator.share) {
      navigator.share({ title: 'Урожайная долина', text, url: location.href }).catch(() => {});
      return;
    }
    const done = () => toast('Ссылка и результат скопированы — отправьте другу');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => {
        window.prompt('Скопируйте текст:', text);
      });
    } else {
      window.prompt('Скопируйте текст:', text);
    }
  }

  /* ---------------- Отрисовка ---------------- */
  function renderHud() {
    $('#lvl').textContent = state.level;
    $('#coins').textContent = fmtNum(state.coins);
    const need = xpNeed(state.level);
    $('#xpFill').style.width = Math.min(100, Math.round((state.xp / need) * 100)) + '%';
    $('#xpText').textContent = state.xp + ' / ' + need + ' опыта';
    $('#rankText').textContent = rankName() + ' · собрано ' + state.totalHarvests;
    $('#soundBtn').textContent = state.sound ? '🔊' : '🔇';
    $('#ordersDone').textContent = 'Выполнено: ' + state.ordersDone;
  }

  function renderPlots() {
    const wrap = $('#plots');
    const now = Date.now();
    wrap.innerHTML = '';
    for (let i = 0; i < PLOT_COUNT; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'plot';
      btn.dataset.i = String(i);
      const p = state.plots[i];

      if (i >= state.unlockedPlots) {
        const cost = PLOT_COSTS[i] || 0;
        btn.classList.add('locked');
        btn.innerHTML = '<span class="lock-box"><span class="lock-ic">🔒</span>' + fmtNum(cost) + ' 🪙</span>';
        btn.setAttribute('aria-label', 'Закрытая грядка, цена ' + cost + ' монет');
        wrap.appendChild(btn);
        continue;
      }

      if (!p.crop) {
        btn.classList.add('empty');
        btn.innerHTML = '<span class="plus">+</span>';
        btn.setAttribute('aria-label', 'Свободная грядка — посадить');
        wrap.appendChild(btn);
        continue;
      }

      const c = CROPS[p.crop];
      const prog = plotProgress(p, now);
      const ripe = prog >= 1;
      btn.classList.add(ripe ? 'ripe' : 'growing');
      const emoji = ripe || prog >= 0.35 ? c.emoji : '🌱';
      const scale = ripe ? 1 : (0.55 + 0.45 * prog);
      let badge = '';
      if (ripe) badge = '<span class="badge">Собрать</span>';
      else if (p.watered) badge = '<span class="badge water">💧</span>';
      else badge = '<span class="badge">Полить</span>';
      btn.innerHTML =
        '<span class="crop" style="transform:scale(' + scale.toFixed(2) + ')">' + emoji + '</span>' +
        badge +
        '<span class="bar"><i style="width:' + Math.round(prog * 100) + '%"></i></span>';
      btn.setAttribute('aria-label', ripe ? c.name + ': собрать урожай' : c.name + ': растёт, нажмите, чтобы полить');
      btn.dataset.st = ripe ? 'ripe' : 'growing';
      wrap.appendChild(btn);
    }
  }

  function tickPlots() {
    const now = Date.now();
    const nodes = document.querySelectorAll('#plots .plot');
    let needRebuild = false;
    nodes.forEach((btn) => {
      const i = Number(btn.dataset.i);
      if (!btn.dataset.st) return;
      const p = state.plots[i];
      if (!p || !p.crop) { needRebuild = true; return; }
      const prog = plotProgress(p, now);
      const st = prog >= 1 ? 'ripe' : 'growing';
      if (st !== btn.dataset.st) { needRebuild = true; return; }
      const bar = btn.querySelector('.bar i');
      if (bar) bar.style.width = Math.round(prog * 100) + '%';
      const crop = btn.querySelector('.crop');
      if (crop && st === 'growing') {
        const c = CROPS[p.crop];
        crop.textContent = prog >= 0.35 ? c.emoji : '🌱';
        crop.style.transform = 'scale(' + (0.55 + 0.45 * prog).toFixed(2) + ')';
      }
    });
    if (needRebuild) renderPlots();
  }

  function renderSeeds() {
    const wrap = $('#seeds');
    wrap.innerHTML = '';
    CROP_IDS.forEach((id) => {
      const c = CROPS[id];
      const locked = state.level < c.lvl;
      const d = document.createElement('div');
      d.className = 'seed' + (locked ? ' locked' : '');
      d.innerHTML =
        '<span class="emoji">' + c.emoji + '</span>' +
        '<span class="info"><b>' + c.name + '</b><span>' +
        (locked
          ? '<span class="lock-tag">🔒 с ' + c.lvl + ' уровня</span>'
          : c.cost + ' 🪙 · ' + fmtTime(growMs(id)) + '<br>продажа ' + fmtNum(sellPrice(id)) + ' 🪙 · +' + c.xp + ' опыта') +
        '</span></span>';
      wrap.appendChild(d);
    });
  }

  function renderUpgrades() {
    const wrap = $('#upgrades');
    wrap.innerHTML = '';
    Object.keys(UPGRADES).forEach((key) => {
      const u = UPGRADES[key];
      const lvl = state.upgrades[key] || 0;
      const max = lvl >= u.max;
      const cost = max ? 0 : u.costs[lvl];
      const afford = !max && state.coins >= cost;
      const d = document.createElement('div');
      d.className = 'upgrade' + (max ? ' max' : '');
      let dots = '';
      for (let k = 0; k < u.max; k++) dots += '<i class="' + (k < lvl ? 'on' : '') + '"></i>';
      d.innerHTML =
        '<span class="emoji">' + u.emoji + '</span>' +
        '<span class="info"><b>' + u.name + '</b><span>' + u.desc + '</span><span class="lvl-dots">' + dots + '</span></span>' +
        '<button type="button" class="buy-btn" ' + (afford ? '' : 'disabled') + '>' +
        (max ? 'Максимум' : fmtNum(cost) + ' 🪙') + '</button>';
      if (afford) d.querySelector('.buy-btn').addEventListener('click', () => buyUpgrade(key));
      wrap.appendChild(d);
    });
  }

  function renderWarehouse() {
    const wrap = $('#warehouse');
    wrap.innerHTML = '';
    let any = false;
    CROP_IDS.forEach((id) => {
      const n = state.warehouse[id] || 0;
      if (!n) return;
      any = true;
      const c = CROPS[id];
      const row = document.createElement('div');
      row.className = 'wh-row';
      row.innerHTML =
        '<span class="emoji">' + c.emoji + '</span>' +
        '<span class="wh-info"><b>' + c.name + ' ×' + n + '</b><span>' + fmtNum(sellPrice(id)) + ' 🪙 за шт.</span></span>' +
        '<span class="wh-actions">' +
        '<button type="button" class="sell-btn one">Продать 1</button>' +
        '<button type="button" class="sell-btn all">Продать всё · ' + fmtNum(sellPrice(id) * n) + ' 🪙</button>' +
        '</span>';
      row.querySelector('.one').addEventListener('click', () => sellCrop(id, 1));
      row.querySelector('.all').addEventListener('click', () => sellCrop(id, n));
      wrap.appendChild(row);
    });
    if (!any) {
      const p = document.createElement('div');
      p.className = 'wh-empty';
      p.textContent = 'Склад пуст. Соберите урожай на поле — его можно продать здесь или сдать по заказу.';
      wrap.appendChild(p);
    }
    $('#sellAllBtn').disabled = !any;
  }

  function renderOrders() {
    const wrap = $('#orders');
    wrap.innerHTML = '';
    state.orders.forEach((order, idx) => {
      const ok = canDeliver(order);
      const card = document.createElement('div');
      card.className = 'order';
      let itemsHtml = '';
      Object.keys(order.items).forEach((id) => {
        const need = order.items[id];
        const have = state.warehouse[id] || 0;
        itemsHtml += '<span class="oi' + (have >= need ? ' ok' : '') + '">' + CROPS[id].emoji +
          ' <span class="need">' + Math.min(have, need) + '/' + need + '</span></span>';
      });
      card.innerHTML =
        '<div class="order-top"><span class="ava">' + order.emoji + '</span>' +
        '<div><b>' + order.customer + '</b><span>Заказ №' + (state.ordersDone + idx + 1) + '</span></div></div>' +
        '<div class="order-items">' + itemsHtml + '</div>' +
        '<div class="order-bottom"><span class="order-reward">+' + fmtNum(order.reward) + ' 🪙 и +' + order.xp + ' опыта' +
        '<small>выгода больше, чем на рынке</small></span>' +
        '<button type="button" class="deliver-btn" ' + (ok ? '' : 'disabled') + '>Сдать заказ</button></div>';
      if (ok) card.querySelector('.deliver-btn').addEventListener('click', () => deliverOrder(idx));
      wrap.appendChild(card);
    });
  }

  function renderDots() {
    let shopDot = false;
    Object.keys(UPGRADES).forEach((key) => {
      const u = UPGRADES[key];
      const lvl = state.upgrades[key] || 0;
      if (lvl < u.max && state.coins >= u.costs[lvl]) shopDot = true;
    });
    $('#shopDot').hidden = !shopDot;
    $('#ordersDot').hidden = !state.orders.some(canDeliver);
  }

  function renderAll() {
    renderHud();
    renderPlots();
    renderSeeds();
    renderUpgrades();
    renderWarehouse();
    renderOrders();
    renderDots();
  }

  /* ---------------- События ---------------- */
  function bind() {
    $('#plots').addEventListener('click', (e) => {
      const btn = e.target.closest('.plot');
      if (!btn) return;
      const i = Number(btn.dataset.i);
      const p = state.plots[i];
      if (i >= state.unlockedPlots) { unlockPlot(i, btn); return; }
      if (!p.crop) {
        sfx.tap();
        openPicker(i);
        return;
      }
      const prog = plotProgress(p, Date.now());
      if (prog >= 1) harvestPlot(i, btn);
      else if (!p.watered) waterPlot(i, btn);
      else { sfx.tap(); toast('Урожай скоро поспеет — загляните чуть позже'); }
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab').forEach((t) => {
          const on = t.id === 'tab-' + tab;
          t.classList.toggle('active', on);
          t.hidden = !on;
        });
        sfx.tap();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    $('#picker').addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) closePicker();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closePicker();
    });

    $('#soundBtn').addEventListener('click', () => {
      state.sound = !state.sound;
      $('#soundBtn').textContent = state.sound ? '🔊' : '🔇';
      if (state.sound) sfx.tap();
      save();
    });

    $('#shareBtn').addEventListener('click', share);
    $('#sellAllBtn').addEventListener('click', sellAll);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) save();
      else { tickPlots(); saveSoon(); }
    });
    window.addEventListener('beforeunload', save);
    setInterval(() => { tickPlots(); }, 300);
    setInterval(save, 5000);

    let lastShopState = '';
    setInterval(() => {
      const k = state.coins + '|' + state.level + '|' + JSON.stringify(state.warehouse) + '|' + JSON.stringify(state.upgrades);
      if (k === lastShopState) return;
      lastShopState = k;
      // обновляем индикаторы и вкладки магазина/заказов без перерисовки поля
      renderSeeds();
      renderUpgrades();
      renderWarehouse();
      renderOrders();
      renderDots();
      renderHud();
    }, 1500);
  }

  /* ---------------- Старт ---------------- */
  function init() {
    load();
    const prevSeen = state.lastSeen || Date.now();
    const now = Date.now();
    // сколько грядок поспело, пока игрока не было
    let ripened = 0;
    state.plots.forEach((p) => {
      if (!p.crop) return;
      if (plotProgress(p, now) >= 1 && plotProgress(p, prevSeen) < 1) ripened += 1;
    });
    if (!state.orders || state.orders.length < 3) {
      state.orders = [makeOrder(), makeOrder(), makeOrder()];
    }
    bind();
    renderAll();
    save();

    if (now - prevSeen > 60000 && ripened > 0) {
      setTimeout(() => toast('Пока вас не было, поспело грядок: ' + ripened + '. Соберите урожай!'), 500);
    } else if (!state.tutorialSeen) {
      state.tutorialSeen = true;
      save();
      setTimeout(() => toast('👆 Нажмите на свободную грядку, чтобы посадить первую культуру'), 600);
    }
  }

  init();
})();
