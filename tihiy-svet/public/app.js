const $ = id => document.getElementById(id);
let configured = false, busy = false, count = 0;
let cardId = null;
let catalogReady = false, approval = null;
let pendingSave = null;
try { pendingSave = JSON.parse(localStorage.getItem('ts_pending_save') || 'null'); } catch { /* Storage unavailable */ }
function sync() {
  $('length').textContent = `${$('message').value.length} / 4000`;
  $('send').disabled = busy || !configured || !$('message').value.trim() || count >= 50;
  $('build').disabled = $('send').disabled;
  $('check-catalog').disabled = busy || !configured || !cardId || count > 48;
  $('save-draft').disabled = busy || !catalogReady || !cardId || count > 48;
  $('retry-save').hidden = !pendingSave;
  $('retry-save').disabled = busy;
  $('confirm-save').disabled = busy || !approval;
  $('load').disabled = busy;
  $('message').readOnly = busy;
  $('counter').textContent = `Запросов за запуск: ${count} / 50`;
}
async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (Number.isInteger(data.count)) count = data.count;
  if (!response.ok) throw Object.assign(new Error(data.error || 'Ошибка сервера.'), { trace: data.trace });
  return data;
}
function clear() { $('output').textContent = ''; $('metadata').replaceChildren(); }
function stale() {
  if (cardId) fetch('/api/invalidate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({card_id:cardId})}).catch(()=>{});
  catalogReady = false; approval = null;
  if ($('review-dialog').open) $('review-dialog').close();
  cardId = null;
  if ($('catalog-result').children.length) $('catalog-notice').textContent = 'Устарело: сообщение или карточка изменены. Выполните проверку заново.';
  $('catalog-result').classList.add('stale');
  if ($('output').textContent) $('notice').textContent = 'Устарело: исходное сообщение изменено. Получите новый ответ.';
  if ($('card-fields').children.length || $('card-json').textContent) $('card-notice').textContent = 'Устарело: исходное сообщение изменено. Соберите новую карточку.';
  $('card-fields').classList.add('stale');
}
$('message').addEventListener('input', () => { stale(); sync(); });
$('load').addEventListener('click', async () => {
  busy = true; sync();
  try { const data = await request('/api/example'); if ($('message').value !== data.text) stale(); $('message').value = data.text; if (!$('output').textContent) $('notice').textContent = 'Обращение загружено. Запрос к OpenAI ещё не отправлен.'; }
  catch { $('notice').textContent = 'Не удалось загрузить обращение.'; }
  finally { busy = false; sync(); }
});
$('send').addEventListener('click', async () => {
  busy = true; clear(); sync(); $('notice').className = ''; $('notice').textContent = 'Получаем ответ OpenAI…';
  try {
    const data = await request('/api/respond', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: $('message').value }) });
    $('output').textContent = data.text;
    $('notice').textContent = data.status === 'completed' && data.text ? 'Ответ получен. Проверьте его перед использованием.' : 'Ответ неполный или не содержит текста. Проверьте результат.';
    const fields = [['Модель ответа', data.model], ['ID ответа OpenAI', data.id], ['Статус ответа', data.status], ['Usage (токены)', data.usage ? `Вход: ${data.usage.input_tokens ?? '—'} · Выход: ${data.usage.output_tokens ?? '—'} · Всего: ${data.usage.total_tokens ?? '—'}` : null]];
    for (const [label, value] of fields) if (value != null) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label; dd.textContent = value; $('metadata').append(dt, dd); }
  } catch (error) { $('notice').className = 'error'; $('notice').textContent = error.message || 'Нет соединения с сервером. Исходный текст сохранён.'; }
  finally { busy = false; sync(); }
});
request('/api/health').then(data => {
  configured = data.configured;
  $('health').textContent = configured ? `Настройка загружена · Модель: ${data.model} · Доступ к API ещё не проверен` : `OpenAI не настроен · Модель: ${data.model}. Проверьте OPENAI_API_KEY в .env и установку openai; перезапустите сервер.`;
  sync();
}).catch(() => { $('health').textContent = 'Сервер недоступен. Перезапустите приложение.'; });

const labels = { product: 'Товар', color: 'Цвет', quantity: 'Количество', budget_rub: 'Бюджет', desired_date_text: 'Желаемый срок', contact: 'Контакт', delivery_address: 'Адрес', missing_fields: 'Что уточнить', status: 'Статус' };
$('build').addEventListener('click', async () => {
  stale();
  busy = true; sync();
  $('card-fields').replaceChildren(); $('card-fields').classList.remove('stale'); $('card-json').textContent = '';
  $('card-notice').textContent = 'Собираем карточку через OpenAI…';
  try {
    const data = await request('/api/card', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: $('message').value }) });
    $('card-json').textContent = JSON.stringify({ model: data.model, id: data.id, usage: data.usage, response_status: data.status, result_kind: data.kind, model_json: data.raw ?? null, validated_card: data.card ?? null }, null, 2);
    if (data.kind !== 'card') { $('card-notice').textContent = `${({refusal:'Отказ', incomplete:'Незавершённый ответ', schema_error:'Ошибка схемы', validation_error:'Ошибка проверки'})[data.kind] || 'Ошибка'}: ${data.error}`; return; }
    cardId = data.card.product ? data.card_id : null;
    $('card-notice').textContent = 'Карточка собрана и проверена сервером.';
    for (const [key, value] of Object.entries(data.card)) {
      const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = labels[key];
      dd.textContent = value === null ? 'Не указано' : key === 'status' ? (value === 'ready_for_review' ? 'Готово к проверке' : 'Нужно уточнить') : key === 'missing_fields' ? (value.map(x => labels[x] || x).join(', ') || 'Нет') : String(value);
      $('card-fields').append(dt, dd);
    }
  } catch (error) { $('card-notice').textContent = error.message || 'Ошибка соединения. Сообщение покупателя сохранено.'; }
  finally { busy = false; sync(); }
});

function showGroup(title, fields, target = 'catalog-result') {
  const section = document.createElement('section'), heading = document.createElement('h3'), dl = document.createElement('dl');
  heading.textContent = title; section.append(heading, dl);
  for (const [label, value] of fields) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label; dd.textContent = value == null ? 'Не указано' : String(value); dl.append(dt, dd); }
  $(target).append(section);
}
$('check-catalog').addEventListener('click', async () => {
  if (!cardId) return;
  catalogReady = false; approval = null;
  busy = true; sync(); $('catalog-result').replaceChildren(); $('catalog-result').classList.remove('stale'); $('catalog-trace').textContent = ''; $('catalog-notice').textContent = 'Проверяем каталог через функцию…';
  try {
    const data = await request('/api/check-catalog', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({text:$('message').value,card_id:cardId}) });
    catalogReady = true;
    $('catalog-trace').textContent = JSON.stringify(data.trace,null,2);
    showGroup('Из сообщения', Object.entries(data.source).filter(([key]) => !['status','missing_fields'].includes(key)).map(([key,value]) => [labels[key],value]));
    showGroup('Из каталога', data.catalog.found ? [['Товар',data.catalog.product],['Цвет',data.catalog.color],['Цена, ₽',data.catalog.price_rub],['Остаток, шт.',data.catalog.available_qty],['Дата поставки',data.catalog.delivery_date ?? 'Неизвестна']] : [['Результат','Товар не найден. Замена не выбрана.']]);
    const c = data.calculation;
    showGroup('Расчёт приложения', [['Расчётная сумма, ₽',c.total_rub],['Превышение бюджета, ₽',c.over_budget_rub],['Не хватает, шт.',c.shortage_qty],['Сравнение с бюджетом',c.budget_comparison === 'unavailable' ? 'Недоступно' : 'Выполнено']]);
    showGroup('Что уточнить', c.questions.map((q,i) => [`Вопрос ${i+1}`,labels[q] || q]));
    showGroup('Объяснение модели', [['Комментарий (расчёты выше выполнены сервером)',data.explanation]]);
    $('catalog-notice').textContent = 'Проверка завершена. Сумма не подтверждает возможность поставки. Ничего не записано и не зарезервировано.';
  } catch (error) { $('catalog-notice').textContent = error.message; if(error.trace) $('catalog-trace').textContent = JSON.stringify(error.trace,null,2); }
  finally { busy = false; sync(); }
});

function post(path, data) { return request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}); }
function renderReview(snapshot, duplicates = []) {
  $('review-snapshot').replaceChildren();
  if (duplicates.length) {
    const warning = document.createElement('aside'); warning.className = 'duplicate-warning'; warning.setAttribute('role','status');
    const title = document.createElement('h3'); title.textContent = 'Возможный дубль обращения'; warning.append(title);
    const message = document.createElement('p'); message.textContent = 'В CRM уже есть совпадающее сообщение или потребность. Проверьте записи ниже. «Подтверждаю сохранение» создаст отдельный черновик, а не обновит существующий.'; warning.append(message);
    const list = document.createElement('ul');
    for (const duplicate of duplicates) {
      const li = document.createElement('li'), button = document.createElement('button'); button.type = 'button'; button.className = 'secondary';
      const date = new Date(duplicate.created_at).toLocaleString('ru-RU');
      button.textContent = `Открыть ${duplicate.lead_id} · ${date}`;
      const detail = document.createElement('pre'); detail.hidden = true;
      button.addEventListener('click',async()=>{
        try { const data = await request('/api/leads/'+encodeURIComponent(duplicate.lead_id)); detail.textContent = JSON.stringify(data.lead,null,2); detail.hidden = false; }
        catch(error) { detail.textContent = error.message; detail.hidden = false; }
      });
      const note = document.createElement('p'); note.textContent = duplicate.customer_match === 'same_contact' ? 'Совпадает указанный контакт. Убедитесь, что это новое обращение.' : 'Контакт отсутствует в одной или обеих записях: определить, один ли это клиент, нельзя.';
      li.append(button,note,detail); list.append(li);
    }
    warning.append(list); $('review-snapshot').append(warning);
  }
  showGroup('Исходная потребность', [['Сообщение покупателя',snapshot.text],['ID карточки',snapshot.card_id],['Версия',snapshot.version]],'review-snapshot');
  showGroup('Из сообщения',Object.entries(snapshot.card).map(([key,value])=>[labels[key],Array.isArray(value)?value.map(x=>labels[x]||x).join(', '):value]),'review-snapshot');
  showGroup('Из каталога',Object.entries(snapshot.catalog).map(([key,value])=>[({found:'Товар найден',product:'Товар',color:'Цвет',price_rub:'Цена, ₽',available_qty:'Остаток',delivery_date:'Дата поставки'})[key]||key,value]),'review-snapshot');
  showGroup('Расчёт приложения',[['Сумма, ₽',snapshot.calculation.total_rub],['Превышение бюджета, ₽',snapshot.calculation.over_budget_rub],['Нехватка, шт.',snapshot.calculation.shortage_qty]],'review-snapshot');
  showGroup('Что уточнить',snapshot.calculation.questions.map((q,i)=>[`Вопрос ${i+1}`,labels[q]||q]),'review-snapshot');
}
$('save-draft').addEventListener('click',async()=>{
  busy=true; sync();
  try {
    approval=await post('/api/prepare-save',{card_id:cardId,text:$('message').value});
    renderReview(approval.snapshot, approval.duplicates); $('review-dialog').showModal();
  } catch(error) { $('save-notice').textContent=error.message; }
  finally { busy=false;sync(); }
});
$('cancel-save').addEventListener('click',()=>{approval=null;$('review-dialog').close();sync();});
$('review-dialog').addEventListener('cancel',()=>{approval=null;sync();});
async function performSave() {
  if (!pendingSave) return;
  busy=true;sync();$('save-notice').textContent='Проверяем подтверждение и сохраняем…';
  try {
    const data=await post('/api/save',pendingSave);
    if (!data.saved || !data.lead?.lead_id) throw new Error('Сервер не подтвердил запись. Проверьте список и повторите ту же операцию.');
    $('save-notice').textContent=`Черновик сохранён. ID: ${data.lead.lead_id}. ${data.warning||''}`;
    $('save-trace').textContent=JSON.stringify(data.trace||{replayed:data.replayed,lead_id:data.lead.lead_id},null,2);
    pendingSave=null; try {localStorage.removeItem('ts_pending_save');} catch {}
    approval=null;catalogReady=false;
    await refreshLeads();
  } catch(error) { $('save-notice').textContent=`${error.message} Для восстановления результата используйте «Повторить ту же операцию»; не создавайте новое намерение.`; }
  finally {busy=false;sync();}
}
$('confirm-save').addEventListener('click',()=>{
  if (!approval || busy) return;
  pendingSave={...approval,confirmed:true}; delete pendingSave.expires;
  try {localStorage.setItem('ts_pending_save',JSON.stringify(pendingSave));} catch {}
  $('review-dialog').close();performSave();
});
$('retry-save').addEventListener('click',performSave);
async function refreshLeads() {
  try {
    const data=await request('/api/leads');$('leads-list').replaceChildren();
    for (const lead of data.leads) {
      const button=document.createElement('button');button.className='secondary';
      button.textContent=`${lead.lead_id} · ${lead.snapshot.card.product||'Без товара'} · ${lead.created_at}`;
      button.addEventListener('click',async()=>{
        try { const data=await request('/api/leads/'+encodeURIComponent(lead.lead_id));$('lead-detail').textContent=JSON.stringify(data.lead,null,2); }
        catch(error){$('lead-detail').textContent=error.message;}
      });$('leads-list').append(button);
    }
    if(!data.leads.length) $('leads-list').textContent='Сохранённых обращений пока нет.';
  } catch(error) {$('leads-list').textContent=error.message;}
}
$('refresh-leads').addEventListener('click',refreshLeads);
refreshLeads();sync();
