// Checks for the Memories view inline editor, run in index.html against the real memory.js.
// Prints one PASS/FAIL line per check and a summary into #result (and window.result).
(async () => {
  const R = [];
  const ok = (c, m) => R.push((c ? 'PASS ' : 'FAIL ') + m);
  const wait = (t) => new Promise((r) => setTimeout(r, t));
  await wait(100);
  const L = document.getElementById('list');
  const card = (id) => document.getElementById('m-' + id);
  const search = document.getElementById('search');
  const type = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };

  ok(L.querySelectorAll('.mem-card').length === 2, 'W1 both memories rendered');
  card('p1').querySelector('[data-action=edit]').click();
  let f = L.querySelector('.mem-edit');
  ok(f && f.dataset.id === 'p1' && document.activeElement === f.content, 'W2 edit opens the editor with focus in the text');
  ok(f.category.value === 'tool' && f.importance.value === '7' && !f.rationale, 'W3 preference editor prefilled, no reason field');
  f.content.value = 'Use axios everywhere'; f.importance.value = '9'; f.category.value = 'constraint';
  hostSend(); await wait(50);
  f = L.querySelector('.mem-edit');
  ok(f && f.content.value === 'Use axios everywhere', 'W4 a background refresh keeps the unsaved text');
  type(search, 'axios'); await wait(20);
  f = L.querySelector('.mem-edit');
  ok(f && f.content.value === 'Use axios everywhere' && f.importance.value === '9' && f.category.value === 'constraint',
     'W5 a search re-render keeps the unsaved values');
  type(search, ''); await wait(20);
  f = L.querySelector('.mem-edit');
  f.importance.value = '11'; f.querySelector('button[type=submit]').click(); await wait(20);
  ok(!f.querySelector('.edit-error').hidden && /1 to 10/.test(f.querySelector('.edit-error').textContent)
     && !sent.some((m) => m.type === 'edit'), 'W6 importance 11 is refused with an inline message');
  type(f.importance, '9'); await wait(10);
  ok(f.querySelector('.edit-error').hidden, 'W7 the message clears when the user types');
  f.content.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); await wait(20);
  ok(f.classList.contains('saving') && f.content.disabled, 'W8 Ctrl+Enter saves and disables the form while saving');
  await wait(450);
  const e = sent.filter((m) => m.type === 'edit').pop();
  ok(e && e.content === 'Use axios everywhere' && e.importance === 9 && e.category === 'constraint', 'W9 the edit message carries the new values');
  ok(!L.querySelector('.mem-edit') && !card('p1') && card('new1') && card('new1').querySelector('.mem-content').textContent === 'Use axios everywhere',
     'W10 the card is replaced by the saved memory and the editor closes');
  card('d1').querySelector('[data-action=edit]').click(); f = L.querySelector('.mem-edit');
  ok(f.rationale && f.rationale.value === 'We need JSONB' && !f.category, 'W11 decision editor shows the reason, no category');
  f.rationale.value = '  '; f.querySelector('button[type=submit]').click(); await wait(20);
  ok(/reason/.test(f.querySelector('.edit-error').textContent), 'W12 an empty reason is refused');
  f.content.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(20);
  ok(!L.querySelector('.mem-edit') && card('d1').querySelector('.mem-content').textContent === 'Use PostgreSQL', 'W13 Esc cancels without a change');
  const before = sent.length;
  card('d1').querySelector('[data-action=edit]').click(); L.querySelector('.mem-edit button[type=submit]').click(); await wait(20);
  ok(sent.length === before && !L.querySelector('.mem-edit'), 'W14 saving with no change sends nothing and closes');
  card('d1').querySelector('[data-action=edit]').click(); f = L.querySelector('.mem-edit');
  f.content.value = 'fail please'; f.querySelector('button[type=submit]').click(); await wait(450);
  f = L.querySelector('.mem-edit');
  ok(f && !f.classList.contains('saving') && !f.content.disabled && /unchanged/.test(f.querySelector('.edit-error').textContent)
     && f.content.value === 'fail please', 'W15 a failed save shows the error, re-enables the form and keeps the text');

  const failed = R.filter((r) => r.startsWith('FAIL')).length;
  R.push(`${R.length} checks, ${failed} failed`);
  window.result = R.join('\n');
  document.getElementById('result').textContent = window.result;
})();
