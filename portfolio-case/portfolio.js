(() => {
  'use strict';
  const menu = document.querySelector('.menu-toggle');
  const nav = document.querySelector('#site-nav');
  const closeMenu = () => { nav.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); };
  menu.addEventListener('click', () => {
    const expanded = menu.getAttribute('aria-expanded') !== 'true';
    menu.setAttribute('aria-expanded', String(expanded));
    nav.classList.toggle('open', expanded);
  });
  nav.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && nav.classList.contains('open')) { closeMenu(); menu.focus(); } });
  document.querySelectorAll('[data-print]').forEach(button => button.addEventListener('click', () => window.print()));

  const tabs = [...document.querySelectorAll('[data-tab]')];
  function selectTab(tab) {
    tabs.forEach(item => {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;
      document.getElementById(item.getAttribute('aria-controls')).hidden = !selected;
    });
    document.querySelector('#demo-page-title').textContent = tab.textContent;
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
      let next;
      if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
      if (event.key === 'ArrowLeft') next = tabs[(index - 1 + tabs.length) % tabs.length];
      if (event.key === 'Home') next = tabs[0];
      if (event.key === 'End') next = tabs.at(-1);
      if (next) { event.preventDefault(); selectTab(next); next.focus(); }
    });
  });

  let printState;
  window.addEventListener('beforeprint', () => {
    if (printState) return;
    const details = [...document.querySelectorAll('.technical-decisions details')];
    printState = { tab: tabs.find(tab => tab.getAttribute('aria-selected') === 'true'), details: details.map(detail => detail.open) };
    selectTab(tabs[0]);
    details.forEach(detail => { detail.open = true; });
    closeMenu();
  });
  window.addEventListener('afterprint', () => {
    if (!printState) return;
    selectTab(printState.tab);
    document.querySelectorAll('.technical-decisions details').forEach((detail, index) => { detail.open = printState.details[index]; });
    printState = undefined;
  });

  const filters = [...document.querySelectorAll('[data-filter]')];
  filters.forEach(button => button.addEventListener('click', () => {
    filters.forEach(item => { item.classList.toggle('selected', item === button); item.setAttribute('aria-pressed', String(item === button)); });
    let count = 0;
    document.querySelectorAll('#radar-rows tr').forEach(row => {
      const show = button.dataset.filter === 'todos' || row.dataset.status === button.dataset.filter;
      row.hidden = !show;
      if (show) count++;
    });
    document.querySelector('#radar-count').textContent = `${count} ${count === 1 ? 'pendência demonstrativa' : 'pendências demonstrativas'}`;
  }));

  const layers = {
    frontend: ['Interface.', 'Server Components e componentes interativos traduzem o processo em filas, indicadores e ações de cada papel.'],
    backend: ['Servidor.', 'Server Actions validam os dados com Zod e chamam as funções do PostgreSQL. O servidor verifica a sessão e encaminha operações autorizadas.'],
    database: ['PostgreSQL.', 'Funções, triggers e políticas de acesso sustentam as transições, os prazos e a trilha de auditoria. A ausência de registro também é calculada na visão de conformidade.'],
    services: ['Serviços.', 'Storage privado guarda documentos; rotinas agendadas geram pendências, leem o cadastro corporativo e enviam resumos pelo Resend.']
  };
  document.querySelectorAll('[data-layer]').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('[data-layer]').forEach(item => { item.classList.toggle('selected', item === button); item.setAttribute('aria-pressed', String(item === button)); });
    const [label, text] = layers[button.dataset.layer];
    const detail = document.querySelector('#architecture-detail');
    const strong = document.createElement('strong'); strong.textContent = label;
    detail.replaceChildren(strong, document.createTextNode(` ${text}`));
  }));
})();
