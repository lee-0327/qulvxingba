(() => {
  'use strict';

  const filters = {
    all: '全部',
    want: '想吃',
    scheduled: '已安排',
    visited: '吃过',
  };
  const {mark, tone} = globalThis.TravelCategories;
  const fields = [
    ['name', '餐馆名称', 48], ['city', '城市', 24], ['address', '地址', 120],
    ['dishes', '想点的菜', 160], ['notes', '备注', 400], ['link', '参考链接', 1000],
  ];
  let filter = 'all';
  let filterTripId;
  let sheet;
  let editor;
  const pendingVisits = new Set();

  function linkedItinerary(trip, id) {
    return (trip.itinerary ?? []).filter((item) => item.restaurantId === id);
  }

  function actionButton(action, label, id, appearance = 'quiet', subject = '') {
    const accessibleName = subject ? ` aria-label="${label} · ${subject}"` : '';
    return `<button type="button" class="button ${appearance}" data-action="food-${action}" data-id="${id}"${accessibleName}>${label}</button>`;
  }

  function restaurantCard(restaurant, status, plans, entryCount, ctx) {
    const escape = ctx.escapeHtml;
    const id = escape(restaurant.id);
    const name = escape(restaurant.name);
    const location = [restaurant.city, restaurant.address].filter(Boolean).map(escape).join(' · ');
    const link = ctx.readLink(restaurant.link);
    const details = plans.slice(0, 2).map(({ date, time }) => `${date}${time ? ` ${time}` : ''}`);
    if (plans.length > details.length) details.push(`另有 ${plans.length - details.length} 项`);
    const planned = details.length ? `<p class="travel-meta">日程 ${details.map(escape).join(' · ')}</p>` : '';
    return `<li class="food-card">
      <div class="food-card-head">
        <h3><span class="category-icon" data-tone="food">${mark("餐饮")}</span>${name}</h3>
        <span class="food-status category-chip" data-status="${status}" data-tone="${tone(filters[status])}">${mark(filters[status])}${filters[status]}</span>
      </div>
      ${location ? `<p class="travel-meta">${location}</p>` : ''}
      ${restaurant.dishes ? `<p class="food-copy"><strong>想点</strong> ${escape(restaurant.dishes)}</p>` : ''}
      ${restaurant.notes ? `<p class="food-copy">${escape(restaurant.notes)}</p>` : ''}
      ${planned}
      ${entryCount ? `<p class="travel-meta">已记 ${entryCount} 笔餐饮</p>` : ''}
      <div class="item-actions">
        ${actionButton('record', entryCount ? '再记一笔' : '记餐饮', id, 'tonal', name)}
        ${actionButton(plans.length ? 'view-plan' : 'plan', plans.length ? '查看行程' : '排进行程', id, 'quiet', name)}
        ${entryCount ? '' : actionButton('visited', restaurant.visited ? '撤销吃过' : '标为吃过', id, 'quiet', name)}
        ${actionButton('edit', '编辑', id, 'quiet', name)}
        ${link ? `<a class="button quiet" href="${escape(link)}" target="_blank" rel="noopener noreferrer" aria-label="打开参考 · ${name}">打开参考</a>` : ''}
      </div>
    </li>`;
  }

  function render(trip, ctx) {
    if (filterTripId !== trip.id) {
      filterTripId = trip.id;
      filter = 'all';
    }

    const entries = new Map();
    for (const expense of trip.expenses ?? []) {
      if (expense.scope !== "common" && expense.restaurantId) {
        entries.set(expense.restaurantId, (entries.get(expense.restaurantId) ?? 0) + 1);
      }
    }
    const restaurants = trip.restaurants ?? [];
    const cards = restaurants.map((restaurant) => {
      const plans = linkedItinerary(trip, restaurant.id);
      const entryCount = entries.get(restaurant.id) ?? 0;
      const status = restaurant.visited || entryCount ? 'visited' : plans.length ? 'scheduled' : 'want';
      return filter === 'all' || filter === status
        ? restaurantCard(restaurant, status, plans, entryCount, ctx)
        : '';
    }).filter(Boolean);
    const chips = Object.entries(filters).map(([status, label]) => `<button type="button"
      class="button ${status === filter ? 'tonal' : 'quiet'}" data-action="food-filter" data-status="${status}"
      aria-pressed="${status === filter}">${label}</button>`).join('');

    return `<section class="travel-panel food-panel" aria-labelledby="food-title">
      <div class="section-heading">
        <h2 id="food-title">吃什么</h2>
        ${actionButton('new', '＋ 加餐馆', '', 'primary')}
      </div>
      ${restaurants.length ? `<div class="food-filters" role="group" aria-label="按用餐状态筛选">${chips}</div>` : ''}
      ${cards.length ? `<ul class="food-list">${cards.join('')}</ul>` : `<div class="empty">
        <h3>${restaurants.length ? `还没有${filters[filter]}的餐馆` : '还没有收藏餐馆'}</h3>
        ${restaurants.length ? '<button type="button" class="button tonal" data-action="food-filter" data-status="all">查看全部</button>' : '<p>先收藏想吃的店，选好时间再排进行程。</p>'}
      </div>`}
    </section>`;
  }

  function showError(message = '') {
    const error = sheet.querySelector('#food-error');
    error.textContent = message;
    error.hidden = !message;
  }

  function closeEditor() {
    if (editor.pending) return;
    if (!editor.dirty || globalThis.confirm('关闭后，这次填写的内容不会保存。要关闭吗？')) {
      sheet.close();
    }
  }

  function buildSheet() {
    sheet = document.createElement('dialog');
    sheet.className = 'sheet';
    sheet.id = 'food-sheet';
    sheet.setAttribute('aria-labelledby', 'food-editor-title');
    sheet.innerHTML = `<form aria-describedby="food-error">
      <div class="sheet-head">
        <h2 id="food-editor-title"></h2>
        <button type="button" class="button icon-button quiet" data-food-close aria-label="关闭">×</button>
      </div>
      <div class="sheet-body">
        <label class="field">餐馆名称<input name="name" maxlength="48" placeholder="例如 三鲜米线" autofocus required></label>
        <div class="form-grid">
          <label class="field">城市 <span class="optional">选填</span><input name="city" maxlength="24" placeholder="例如 丽江"></label>
          <label class="field">地址 <span class="optional">选填</span><input name="address" maxlength="120"></label>
        </div>
        <label class="field">想点的菜 <span class="optional">选填</span><input name="dishes" maxlength="160"></label>
        <label class="field">备注 <span class="optional">选填</span><textarea name="notes" rows="2" maxlength="400"></textarea></label>
        <label class="field">参考链接 <span class="optional">选填</span><input name="link" type="url" maxlength="1000" placeholder="https://"></label>
        <p class="form-error" id="food-error" role="alert" hidden></p>
        <div class="food-delete-confirm" hidden>
          <p>从「吃什么」里删除这家店？已记的餐饮支出会保留。</p>
          <div class="row-actions">
            <button type="button" class="button quiet" data-food-keep>保留餐馆</button>
            <button type="button" class="button danger" data-food-confirm-delete>确认删除</button>
          </div>
        </div>
      </div>
      <div class="sheet-actions">
        <button type="button" class="button danger" data-food-delete hidden>删除餐馆</button>
        <button type="button" class="button quiet" data-food-close>取消</button>
        <button type="submit" class="button primary">保存餐馆</button>
      </div>
    </form>`;
    document.body.append(sheet);
    sheet.querySelector('form').addEventListener('submit', saveEditor);
    sheet.addEventListener('input', () => {
      editor.dirty = true;
      showError();
    });
    sheet.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeEditor();
    });
    sheet.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (button?.hasAttribute('data-food-close')) closeEditor();
      if (button?.hasAttribute('data-food-delete')) confirmDelete();
      if (button?.hasAttribute('data-food-keep')) {
        sheet.querySelector('.food-delete-confirm').hidden = true;
        sheet.querySelector('[data-food-delete]').focus();
      }
      if (button?.hasAttribute('data-food-confirm-delete')) void deleteRestaurant();
    });
  }

  function openEditor(trip, restaurant, ctx, draft) {
    if (!sheet) buildSheet();
    if (sheet.open || editor?.pending) return false;
    editor = { tripId: trip.id, id: restaurant?.id, ctx, dirty: false, pending: false };
    sheet.querySelector('h2').textContent = restaurant ? '编辑餐馆' : draft ? '核对餐馆草稿' : '加餐馆';
    const form = sheet.querySelector('form');
    const values = restaurant ?? draft ?? {};
    for (const [name] of fields) form.elements.namedItem(name).value = values[name] ?? '';
    sheet.querySelector('[data-food-delete]').hidden = !restaurant;
    sheet.querySelector('.food-delete-confirm').hidden = true;
    showError();
    sheet.showModal();
    form.elements.namedItem('name').focus();
    return true;
  }

  function open(ctx, draft) {
    const trip = ctx.getTrip();
    return Boolean(trip) && openEditor(trip, null, ctx, draft);
  }

  async function updateEditor(session, apply, failureMessage) {
    const error = sheet.querySelector('#food-error');
    const controls = sheet.querySelectorAll(':is(button, input, textarea):not(:disabled)');
    session.pending = true;
    sheet.setAttribute('aria-busy', 'true');
    for (const control of controls) control.disabled = true;
    showError();
    try {
      if (await session.ctx.update(session.tripId, apply, error)) return true;
    } catch {
      // The ledger adapter normally reports its own write failure.
    } finally {
      session.pending = false;
      sheet.removeAttribute('aria-busy');
      for (const control of controls) control.disabled = false;
    }
    if (error.hidden && sheet.open) showError(failureMessage);
    return false;
  }

  async function saveEditor(event) {
    event.preventDefault();
    const session = editor;
    if (!sheet.open || !session || session.pending) return;
    const { ctx, id } = session;
    const form = event.currentTarget;
    const values = {};
    for (const [name, label, limit] of fields) {
      const value = form.elements.namedItem(name).value.trim();
      if (value.length > limit) {
        showError(`${label}最多填写 ${limit} 个字符。`);
        form.elements.namedItem(name).focus();
        return;
      }
      values[name] = value;
    }
    if (!values.name) {
      showError('填写餐馆名称后再保存。');
      form.elements.namedItem('name').focus();
      return;
    }
    if (values.link && !ctx.readLink(values.link)) {
      showError('请填写以 https:// 或 http:// 开头的链接。');
      form.elements.namedItem('link').focus();
      return;
    }
    const previous = filter;
    if (!id) filter = 'all';
    const savedId = id ?? ctx.uid();
    const saved = await updateEditor(session, (trip) => {
      if (!id) {
        (trip.restaurants ??= []).unshift({ id: savedId, ...values });
        return;
      }
      const restaurant = (trip.restaurants ?? []).find((item) => item.id === id);
      if (!restaurant) throw new ctx.LedgerChangeError('这家餐馆已被移除。可以关闭后重新收藏。');
      Object.assign(restaurant, values);
    }, '暂时无法保存，请再试一次。');
    if (!sheet.open || editor !== session) return;
    if (!saved) {
      filter = previous;
      return;
    }
    sheet.close();
    const editButton = [...document.querySelectorAll('.food-list [data-action="food-edit"]')]
      .find((button) => button.dataset.id === savedId);
    (editButton ?? document.querySelector('[data-action="food-new"]'))?.focus();
    ctx.notify(id ? '已保存餐馆' : '已收藏餐馆');
  }

  function plannedDeleteMessage() {
    return '这家店还在行程里。请先到「行程」移除相关安排，再删除餐馆。';
  }

  function confirmDelete() {
    if (editor.pending) return;
    const trip = editor.ctx.getTrip();
    if (trip?.id === editor.tripId && linkedItinerary(trip, editor.id).length) {
      showError(plannedDeleteMessage());
      return;
    }
    sheet.querySelector('.food-delete-confirm').hidden = false;
    sheet.querySelector('[data-food-keep]').focus();
  }

  async function deleteRestaurant() {
    const session = editor;
    if (!sheet.open || !session?.id || session.pending) return;
    const { ctx, id } = session;
    const saved = await updateEditor(session, (trip) => {
      if (linkedItinerary(trip, id).length) throw new ctx.LedgerChangeError(plannedDeleteMessage());
      const restaurants = trip.restaurants ?? [];
      const next = restaurants.filter((item) => item.id !== id);
      if (next.length === restaurants.length) throw new ctx.LedgerChangeError('这家餐馆已被移除。');
      trip.restaurants = next;
    }, '暂时无法删除，请再试一次。');
    if (!saved || !sheet.open || editor !== session) return;
    sheet.close();
    document.querySelector('[data-action="food-new"]')?.focus();
    ctx.notify('已删除餐馆');
  }

  async function toggleVisited(tripId, restaurant, button, ctx) {
    const key = `${tripId}\0${restaurant.id}`;
    if (pendingVisits.has(key)) return;
    pendingVisits.add(key);
    button.disabled = true;
    const next = !restaurant.visited;
    try {
      const saved = await ctx.update(tripId, (current) => {
        const item = (current.restaurants ?? []).find((entry) => entry.id === restaurant.id);
        if (!item) throw new ctx.LedgerChangeError('这家餐馆已被移除。');
        item.visited = next;
      });
      if (saved) ctx.notify(next ? '已标为吃过' : '已撤销吃过标记');
    } catch {
      ctx.notify('暂时无法更新用餐状态，请再试一次。');
    } finally {
      button.disabled = false;
      pendingVisits.delete(key);
    }
  }

  function handle(action, button, ctx) {
    if (!action.startsWith('food-')) return false;
    const trip = ctx.getTrip();
    if (!trip) return true;
    if (action === 'food-filter') {
      const status = button.dataset.status;
      if (Object.hasOwn(filters, status)) {
        filter = status;
        ctx.setView('restaurants');
        document.querySelector(`.food-filters [data-status="${status}"]`)?.focus();
      }
      return true;
    }

    if (action === 'food-new') {
      openEditor(trip, null, ctx);
      return true;
    }

    const restaurant = (trip.restaurants ?? []).find((item) => item.id === button.dataset.id);
    if (!restaurant) return true;
    if (action === 'food-edit') openEditor(trip, restaurant, ctx);
    if (action === 'food-plan') ctx.planRestaurant(restaurant.id);
    if (action === 'food-view-plan') ctx.setView('itinerary');
    if (action === 'food-record') {
      const date = ctx.today();
      const itinerary = linkedItinerary(trip, restaurant.id).find((item) => item.date === date);
      ctx.record({
        title: restaurant.name, date, category: '餐饮', place: restaurant.city ?? '',
        restaurantId: restaurant.id, ...(itinerary ? { itineraryId: itinerary.id } : {}),
      });
    }
    if (action === 'food-visited') void toggleVisited(trip.id, restaurant, button, ctx);
    return true;
  }

  globalThis.TravelRestaurants = Object.freeze({ render, handle, open });
})();
