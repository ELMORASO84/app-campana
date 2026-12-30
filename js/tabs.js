// Pestañas: muestran un solo grupo de opciones a la vez.
export function createTabs(box) {
  const buttons = [...box.querySelectorAll('[data-tab]')];
  let current = buttons[0].dataset.tab;
  const tabs = {
    get current() { return current; },
    show(id = current) {
      current = id;
      for (const b of buttons) {
        b.setAttribute('aria-selected', b.dataset.tab === id);
        document.getElementById(b.dataset.tab).hidden = b.dataset.tab !== id;
      }
    },
  };
  for (const b of buttons) {
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', b.dataset.tab);
    document.getElementById(b.dataset.tab).setAttribute('role', 'tabpanel');
    b.onclick = () => tabs.show(b.dataset.tab);
  }
  tabs.show();
  return tabs;
}
