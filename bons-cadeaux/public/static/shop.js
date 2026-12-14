// Aperçu en direct de la carte et affichage conditionnel des champs de la boutique.
(function () {
  const form = document.getElementById('shopForm');
  if (!form) return;
  const card = document.querySelector('[data-gc]');
  const amountEl = card.querySelector('[data-gc-amount]');
  const titleEl = card.querySelector('[data-gc-title]');
  const recipEl = card.querySelector('[data-gc-recipient]');
  const amountsBox = form.querySelector('[data-amounts]');
  const custom = form.querySelector('[name=custom_amount]');
  const recipientBox = form.querySelector('[data-recipient]');
  const fmt = (n) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: window.SHOP.currency }).format(n);
  const designs = {};
  form.querySelectorAll('[name=design]').forEach((i) => { designs[i.value] = i.nextElementSibling.style.background; });

  function update() {
    const product = form.querySelector('[name=product_id]:checked');
    const amountMode = !product || product.hasAttribute('data-amount-mode');
    if (amountsBox) amountsBox.hidden = !amountMode;
    let label = '—', title = '';
    if (!amountMode) { label = product.dataset.label; title = product.dataset.title; }
    else {
      const a = form.querySelector('[name=amount]:checked');
      if (custom) custom.hidden = !(a && a.value === 'custom');
      const raw = a && a.value === 'custom' ? custom.value : a && a.value;
      const n = Number(String(raw || '').replace(',', '.'));
      if (n > 0) label = fmt(n);
    }
    const qty = Number(form.quantity.value) || 1;
    amountEl.textContent = label;
    titleEl.textContent = title + (qty > 1 ? ` · × ${qty}` : '');
    const name = form.recipient_name.value.trim();
    recipEl.textContent = name ? `Pour ${name}` : '';
    const d = form.querySelector('[name=design]:checked');
    if (d) card.style.background = designs[d.value];
    const toRecipient = form.querySelector('[name=send_to]:checked').value === 'recipient';
    recipientBox.hidden = !toRecipient;
    form.recipient_email.required = toRecipient;
  }
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
  // Couleur du texte selon le design choisi.
  const inks = { rose: '#3a1420', nuit: '#fde8ee', or: '#2e2210', sauge: '#1f2c1b', ocean: '#0d2a35', minuit: '#f2efe9', fete: '#ffffff' };
  form.addEventListener('change', () => { const d = form.querySelector('[name=design]:checked'); if (d) card.style.color = inks[d.value] || ''; });
  // Hauteur de l'iframe quand la boutique est intégrée sur un autre site.
  if (document.body.classList.contains('embed') && window.parent !== window) {
    const post = () => window.parent.postMessage({ offrio: 'height', value: document.documentElement.scrollHeight }, '*');
    new ResizeObserver(post).observe(document.body); post();
  }
})();
