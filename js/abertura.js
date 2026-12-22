// Abertura animada da logo, uma vez por dia (primeira abertura).
// Logo aparece com brilho num "chip" de vidro, a escrita se recolhe, o símbolo vira disco e abre como íris.
// ?abertura=1 força a abertura; ?abertura=lento toca em câmera lenta (para conferir).
const CHAVE = 'ss_abertura_dia';
const SIMBOLO = 'img/sandstride-marca.png';
const ESCRITA = 'img/sandstride-escrita.png';
const ATIVA = false;                  // desativada até o Paulo aprovar o rascunho; ?abertura=1 ainda permite testar
const K = 0.85;                       // escala de tempo (1 = mais calma)

const param = new URLSearchParams(location.search).get('abertura');
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const deveTocar = () => {
  if (param === '1' || param === 'lento') return true;
  if (!ATIVA) return false;
  try { return localStorage.getItem(CHAVE) !== hoje(); } catch { return true; }
};
const marcar = () => { try { localStorage.setItem(CHAVE, hoje()); } catch { /* sem armazenamento */ } };

const carregar = (srcs) => Promise.race([
  Promise.all(srcs.map((src) => new Promise((ok) => { const i = new Image(); i.onload = i.onerror = ok; i.src = src; }))),
  new Promise((ok) => setTimeout(ok, 1500)),
]);

let irisOk = true;
try { CSS.registerProperty({ name: '--ab-r', syntax: '<length>', inherits: false, initialValue: '-80px' }); }
catch (e) { irisOk = /already/i.test(String(e)); }

export async function abertura() {
  if (!deveTocar()) return;
  marcar();
  const reduz = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.className = 'abertura';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<div class="ab-chip"></div><div class="ab-grupo"><img class="ab-simbolo" src="${SIMBOLO}" alt=""><img class="ab-escrita" src="${ESCRITA}" alt=""></div><div class="ab-disco"></div>`;
  document.body.appendChild(el);

  let fechado = false;
  const fechar = () => {
    if (fechado) return;
    fechado = true;
    el.getAnimations({ subtree: true }).forEach((a) => a.pause());
    el.animate({ opacity: [getComputedStyle(el).opacity, 0] }, { duration: 300, fill: 'forwards' }).onfinish = () => el.remove();
  };
  el.addEventListener('click', fechar);

  await carregar([SIMBOLO, ESCRITA]);
  if (fechado) return;

  if (reduz) {
    el.querySelector('.ab-escrita').style.display = 'none';
    el.querySelector('.ab-grupo').animate({ opacity: [0, 1] }, { duration: 300, fill: 'forwards' });
    setTimeout(fechar, 900);
    return;
  }

  const grupo = el.querySelector('.ab-grupo');
  const W = grupo.offsetWidth;
  const alvo = W * 0.1326;                       // desce o símbolo ao centro quando a escrita some
  const diag = Math.hypot(innerWidth, innerHeight);
  const S = (diag * 1.15) / 72;                  // disco de 72px cobre a tela
  const t = (ms) => ms * K;
  const ease = 'cubic-bezier(.22,1,.36,1)';
  const anima = (alvoEl, frames, delay, dur, easing = ease) =>
    alvoEl.animate(frames, { delay: t(delay), duration: t(dur), easing, fill: 'forwards' });
  const q = (s) => el.querySelector(s);

  anima(grupo, [
    { opacity: 0, filter: 'blur(10px)', transform: 'scale(.95)' },
    { opacity: 1, filter: 'blur(0)', transform: 'scale(1)' }], 80, 650);
  anima(q('.ab-chip'), [
    { opacity: 0, offset: 0 }, { opacity: 1, offset: .35 }, { opacity: .45, offset: .6 }, { opacity: 0, offset: 1 }], 450, 1300, 'linear');
  anima(q('.ab-escrita'), [
    { opacity: 1, filter: 'blur(0)', transform: 'scale(1)' },
    { opacity: 0, filter: 'blur(8px)', transform: 'scale(.8)' }], 1200, 300, 'ease-in-out');
  anima(q('.ab-simbolo'), [
    { transform: 'translateY(0) scale(1)', opacity: 1 },
    { transform: `translateY(${alvo}px) scale(1)`, opacity: 1 }], 1450, 450);
  anima(q('.ab-simbolo'), [
    { transform: `translateY(${alvo}px) scale(1)`, opacity: 1 },
    { transform: `translateY(${alvo}px) scale(.25)`, opacity: 0 }], 1900, 280, 'ease-in');
  anima(q('.ab-disco'), [
    { opacity: 0, transform: 'scale(.2)', offset: 0 },
    { opacity: 1, transform: 'scale(1)', offset: .42, easing: 'ease-in' },
    { opacity: 1, transform: `scale(${S})`, offset: 1 }], 1920, 770, ease);

  if (irisOk) {
    const max = diag / 2 + 120;
    el.animate({ '--ab-r': ['-80px', `${max}px`] }, { delay: t(2550), duration: t(620), easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' });
  } else {
    el.animate({ opacity: [1, 0] }, { delay: t(2550), duration: t(450), fill: 'forwards' });
  }
  if (param === 'lento') el.getAnimations({ subtree: true }).forEach((a) => { a.playbackRate = 0.12; });
  else setTimeout(() => { if (!fechado) { fechado = true; el.remove(); } }, t(3250));
}
