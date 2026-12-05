/**
 * Enterprise Network CAD - vlastný výber bloku s SVG ikonami
 * Pôvodný <select id="deviceType"> zostáva (skrytý) a drží hodnotu, takže zvyšok kódu sa nemení.
 */

function initDevicePicker() {
  const select = document.getElementById('deviceType');
  if (!select || typeof getDeviceIconSvg !== 'function') return;

  const parse = (opt) => {
    const v = opt.value.split('|');
    const label = opt.textContent.replace(/^[^\p{L}\p{N}]+/u, '').trim();
    return { name: v[1] || label, model: v[2] || '', label };
  };
  const iconFor = (opt, size) => {
    const p = parse(opt);
    return getDeviceIconSvg({ name: p.name, model: p.model }, size) || `<span class="picker-emoji">${opt.value.split('|')[0]}</span>`;
  };

  const wrap = document.createElement('div');
  wrap.className = 'device-picker';

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'device-picker-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');

  const menu = document.createElement('div');
  menu.className = 'device-picker-menu';
  menu.setAttribute('role', 'listbox');

  const renderTrigger = () => {
    const opt = select.options[select.selectedIndex];
    if (!opt) return;
    trigger.innerHTML = `<span class="picker-icon">${iconFor(opt, 16)}</span><span class="picker-label">${parse(opt).label}</span><span class="picker-caret">▾</span>`;
  };

  [...select.children].forEach(group => {
    const opts = group.tagName === 'OPTGROUP' ? [...group.children] : [group];
    if (group.tagName === 'OPTGROUP') {
      const h = document.createElement('div');
      h.className = 'device-picker-group';
      h.textContent = group.label;
      menu.appendChild(h);
    }
    opts.forEach(opt => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'device-picker-item';
      item.setAttribute('role', 'option');
      item.innerHTML = `<span class="picker-icon">${iconFor(opt, 16)}</span><span class="picker-label">${parse(opt).label}</span>`;
      item.onclick = () => {
        select.value = opt.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        close();
      };
      item.dataset.value = opt.value;
      if (opt.title) item.title = opt.title;
      menu.appendChild(item);
    });
  });

  const markSelected = () => {
    menu.querySelectorAll('.device-picker-item').forEach(i => i.classList.toggle('selected', i.dataset.value === select.value));
  };
  const open = () => { markSelected(); wrap.classList.add('open'); trigger.setAttribute('aria-expanded', 'true'); };
  const close = () => { wrap.classList.remove('open'); trigger.setAttribute('aria-expanded', 'false'); };

  trigger.onclick = (e) => { e.stopPropagation(); wrap.classList.contains('open') ? close() : open(); };
  document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  select.addEventListener('change', renderTrigger);

  select.style.display = 'none';
  select.parentNode.insertBefore(wrap, select);
  wrap.appendChild(trigger);
  wrap.appendChild(menu);
  renderTrigger();
}

document.addEventListener('DOMContentLoaded', initDevicePicker);
