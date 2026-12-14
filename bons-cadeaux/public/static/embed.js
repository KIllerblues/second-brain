// Widget à coller sur n'importe quel site :
// <script src="https://VOTRE-DOMAINE/static/embed.js" data-boutique="mon-slug" data-texte="Offrir un bon cadeau" defer></script>
// data-mode="integre" affiche la boutique directement dans la page (dans #offrio-boutique si présent).
(function () {
  const script = document.currentScript;
  if (!script) return;
  const slug = script.dataset.boutique;
  const origin = new URL(script.src).origin;
  const url = `${origin}/s/${encodeURIComponent(slug)}?embed=1`;

  function frame(height) {
    const f = document.createElement('iframe');
    f.src = url; f.title = 'Boutique de bons cadeaux';
    f.style.cssText = `width:100%;border:0;height:${height};display:block;background:transparent`;
    f.setAttribute('allow', 'payment');
    window.addEventListener('message', (ev) => {
      if (ev.origin === origin && ev.data && ev.data.offrio === 'height' && height === 'auto-grow') f.style.height = ev.data.value + 'px';
    });
    return f;
  }

  if (script.dataset.mode === 'integre') {
    const host = document.getElementById('offrio-boutique') || script.parentNode.insertBefore(document.createElement('div'), script);
    const f = frame('auto-grow'); f.style.height = '1200px';
    host.appendChild(f);
    return;
  }

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = script.dataset.texte || 'Offrir un bon cadeau';
  btn.style.cssText = 'font:600 16px system-ui,sans-serif;padding:14px 26px;border-radius:999px;border:0;cursor:pointer;color:#fff;background:' + (script.dataset.couleur || '#b4234a');
  script.parentNode.insertBefore(btn, script);

  btn.addEventListener('click', () => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(20,10,15,.6);display:flex;align-items:center;justify-content:center;padding:16px';
    const box = document.createElement('div');
    box.style.cssText = 'position:relative;width:min(1000px,100%);height:min(92vh,900px);background:#faf6f1;border-radius:18px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.4)';
    const close = document.createElement('button');
    close.type = 'button'; close.setAttribute('aria-label', 'Fermer'); close.textContent = '×';
    close.style.cssText = 'position:absolute;top:10px;right:12px;z-index:2;width:36px;height:36px;border-radius:50%;border:0;background:#fff;font-size:22px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.2)';
    const f = frame('100%');
    box.append(close, f); overlay.appendChild(box); document.body.appendChild(overlay);
    const shut = () => { overlay.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') shut(); };
    close.onclick = shut; overlay.onclick = (e) => { if (e.target === overlay) shut(); };
    document.addEventListener('keydown', esc);
  });
})();
