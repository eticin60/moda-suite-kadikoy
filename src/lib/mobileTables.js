// Telefonda sığmayan tablolar yana kaymak yerine kart gibi alt alta dizilir (stil: yonetim.css, data-dar / data-kart).
// Önce boşluklar daraltılır; yine sığmazsa her satır "başlık: değer" listesine döner.
const PHONE = '(max-width: 640px)';

const overflows = (t) => {
  if (t.scrollWidth > t.clientWidth + 1) return true;
  const box = t.parentElement;
  return box ? box.scrollWidth > box.clientWidth + 1 : false;
};

function labelCells(table) {
  const heads = [...table.querySelectorAll(':scope > thead th')].map((h) => h.textContent.trim());
  table.querySelectorAll(':scope > tbody > tr, :scope > tfoot > tr').forEach((tr) => {
    let col = 0;
    [...tr.children].forEach((td) => {
      const label = td.colSpan > 1 || col === 0 ? '' : heads[col] || '';
      if (td.dataset.label !== label) td.dataset.label = label;
      col += td.colSpan || 1;
    });
  });
}

export function fitTables(root = document) {
  const phone = window.matchMedia(PHONE).matches;
  root.querySelectorAll('table').forEach((t) => {
    if (!phone) { delete t.dataset.dar; delete t.dataset.kart; return; }
    if (!t.offsetParent || !t.tHead || t.dataset.kart === 'yok') return;
    if (t.dataset.kart) { labelCells(t); return; }
    if (!overflows(t)) return;
    t.dataset.dar = '1';
    if (overflows(t)) { t.dataset.kart = '1'; labelCells(t); }
  });
}

export function watchTables() {
  let timer = 0;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => fitTables(), 120); };
  // Yalnız eleman ekleme/çıkarma izlenir; kendi yazdığımız data-* özellikleri yeniden tetiklemez
  new MutationObserver(later).observe(document.getElementById('root') || document.body, { childList: true, subtree: true });
  window.addEventListener('resize', later);
  later();
}
