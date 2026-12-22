// Abertura animada da logo: toca uma vez por dia (primeira abertura). ?abertura=1 força para testar.
const CHAVE = 'ss_abertura_dia';
const URL_LOGO = 'img/sandstride-vertical.png';

const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const deveTocar = () => {
  if (new URLSearchParams(location.search).get('abertura') === '1') return true;
  try { return localStorage.getItem(CHAVE) !== hoje(); } catch { return true; }
};
const marcar = () => { try { localStorage.setItem(CHAVE, hoje()); } catch { /* sem armazenamento */ } };

function onda() {
  let d = 'M-200 0 q50 -16 100 0';
  for (let i = 0; i < 12; i++) d += ' t100 0';
  return d + ' L1000 700 L-200 700 Z';
}

const carregar = (src) => new Promise((ok) => {
  const img = new Image();
  const fim = () => ok();
  img.onload = fim; img.onerror = fim; img.src = src;
  setTimeout(fim, 1500);
});

export async function abertura() {
  if (!deveTocar()) return;
  marcar();
  const reduz = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.className = 'abertura';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = reduz
    ? `<img class="ab-logo" src="${URL_LOGO}" alt="">`
    : `<svg class="ab-logo" viewBox="0 0 800 400" xmlns="http://www.w3.org/2000/svg">
        <defs><clipPath id="ab-onda"><g id="ab-y"><path id="ab-x" d="${onda()}"/></g></clipPath></defs>
        <image href="${URL_LOGO}" width="800" height="400" opacity=".16"/>
        <g clip-path="url(#ab-onda)"><image href="${URL_LOGO}" width="800" height="400"/></g>
      </svg>`;
  document.body.appendChild(el);

  let fechado = false;
  const fechar = () => {
    if (fechado) return;
    fechado = true;
    el.classList.add('sai');
    setTimeout(() => el.remove(), 400);
  };
  el.addEventListener('click', fechar);

  await carregar(URL_LOGO);
  if (fechado) return;
  if (reduz) {
    el.classList.add('entra');
    setTimeout(fechar, 900);
    return;
  }
  const NS = 'http://www.w3.org/2000/svg';
  const anima = (alvo, de, para, dur, extra = {}) => {
    const a = document.createElementNS(NS, 'animateTransform');
    a.setAttribute('attributeName', 'transform'); a.setAttribute('type', 'translate');
    a.setAttribute('from', de); a.setAttribute('to', para); a.setAttribute('dur', dur);
    a.setAttribute('begin', 'indefinite');
    Object.entries(extra).forEach(([k, v]) => a.setAttribute(k, v));
    alvo.appendChild(a); return a;
  };
  const sobe = anima(el.querySelector('#ab-y'), '0 440', '0 -40', '1.05s',
    { fill: 'freeze', calcMode: 'spline', keyTimes: '0;1', keySplines: '0.22 1 0.36 1' });
  const lado = anima(el.querySelector('#ab-x'), '0 0', '-200 0', '0.7s', { repeatCount: 'indefinite' });
  el.classList.add('entra');
  sobe.beginElement(); lado.beginElement();
  setTimeout(fechar, 1400);
}
