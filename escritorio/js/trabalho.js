/* ---------- o que foi aprovado está sendo feito? Ele trabalha na mesa, confere no Mercado Livre e volta para contar ---------- */
const PASSOS=[['enviando','Enviando'],['conferindo','Conferindo'],['feito','No ar']],FIM_TRAB=['feito','agendado','falhou'];
const emTrabalho=()=>(E.sugestoes||[]).filter(s=>s.andamento&&s.status==='aprovada'&&!FIM_TRAB.includes(s.andamento.passo));
const curto=s=>s.titulo.split(':')[0];
function passosHTML(s){const p=s.andamento.passo,ag=p==='agendado',n=p==='enviando'?0:p==='conferindo'?1:p==='falhou'?1:2;return'<ol class="passos'+(p==='falhou'?' ruim':'')+'">'+PASSOS.map(([k,t],i)=>'<li class="'+(i<n||n===2?'foi':i===n?'aqui':'')+'"><i></i>'+(i===2&&ag?'Agendado':i===2&&s.tipo==='pausar'?'Pronto':i===1&&p==='falhou'?'Não confirmou':t)+'</li>').join('')+'</ol>'}
// na cena: digita mais rápido, solta cifrões e fala o que está fazendo
function trabalhando(s,t){const l=emTrabalho();if(!l.length)return false;for(const x of l){const a=s[x.gerente];if(!a||a.modo!=='posto')continue;a.digita=true;a.fala=x.tipo==='pausar'?x.andamento.texto.replace(/\.$/,'…'):x.andamento.passo==='enviando'?'Mudando o preço no Mercado Livre…':'Enviei. Conferindo se já está no ar…'}return true}
/* aviso fixo no escritório, até o sócio fechar */
const trampo=document.createElement('div');trampo.className='trampo';trampo.hidden=true;trampo.setAttribute('role','status');document.getElementById('moldura').append(trampo);let naTela='';
const terminou=s=>s.andamento&&FIM_TRAB.includes(s.andamento.passo)&&!s.andamento.confirmado&&Date.now()-Date.parse(s.andamento.em||s.decidida)<7*864e5;
const esperandoSim=()=>(E.sugestoes||[]).filter(terminou).sort((a,b)=>a.id-b.id);
// quem está em casa não aparece do nada: manda mensagem, no meio da tela
const longe=id=>!['posto','extra'].includes(pres.on[id]),RECADO=document.createElement('div');RECADO.className='recado';RECADO.hidden=true;RECADO.setAttribute('role','status');document.getElementById('moldura').append(RECADO);const guardados=new Set();let recadoDe='';
function pintaRecado(fim){const l=fim.filter(s=>longe(s.gerente)&&!guardados.has(s.id)),s=l[0],k=s?[s.id,s.andamento.texto,l.length].join():'';if(k===recadoDe)return s;recadoDe=k;RECADO.hidden=!s;if(!s){RECADO.innerHTML='';return}
 const nao=s.andamento.passo==='falhou';RECADO.innerHTML='<header><canvas></canvas><span><b>'+G[s.gerente].nome+'</b><small>'+(pres.on[s.gerente]==='almoco'?'Almoçando':'Em casa')+' · '+horaSP(s.andamento.em)+'</small></span><button class="x" aria-label="Ver depois">✕</button></header><p>'+seg(falaFim(s))+'</p><footer><button class="b2">'+ic('fala')+'Responder</button><button class="b1">'+ic('ok')+(nao?'Entendi':'Confirmar')+'</button></footer>'+(l.length>1?'<small class="mais">Mais '+plural(l.length-1,'mensagem','mensagens')+'</small>':'');
 retrato(RECADO.querySelector('canvas'),s.gerente);const [x,r,c]=RECADO.querySelectorAll('button');x.onclick=()=>{guardados.add(s.id);naTela='';pintaTrampo()};r.onclick=()=>{guardados.add(s.id);naTela='';pintaTrampo();abrir(s.gerente,'conversa')};c.onclick=()=>confirma(s.id,c);return s}
function pintaTrampo(){const fim=esperandoSim().sort((a,b)=>(donoDoTrab(b)===EU)-(donoDoTrab(a)===EU)),msg=pintaRecado(fim),s=emTrabalho()[0]||(msg?null:fim[0]),ativo=s&&!terminou(s);trampo.hidden=!s;if(!s){naTela='';return}
 const k=[s.id,s.andamento.passo,s.andamento.texto,fim.length,pres.on[s.gerente]].join();if(naTela===k)return;naTela=k;trampo.innerHTML='<canvas></canvas><button class="tx"><b>'+G[s.gerente].nome+' · '+seg(curto(s))+'</b><span>'+seg(s.andamento.texto)+'</span>'+passosHTML(s)+'</button>'+(ativo?'':'<button class="b1 cf">'+ic('ok')+(s.andamento.passo==='falhou'?'Entendi':'Confirmar')+'</button>');
 retrato(trampo.querySelector('canvas'),s.gerente);trampo.querySelector('.tx').onclick=()=>abrir(s.gerente,'sugestoes');const f=trampo.querySelector('.cf');if(f)f.onclick=()=>confirma(s.id,f)}
async function confirma(id,b){b.disabled=true;const r=await SB.rpc('esc_confirmar_trabalho',{p_id:id});if(r.error){b.disabled=false;return erroGeral('Não consegui confirmar. Tente de novo.')}const s=achaS(id);if(s)s.andamento.confirmado=true;if(typeof manda==='function')manda('mudou');naTela='';acompanha()}
function acompanha(){if(pres.fase)atual(0,1);pintaTrampo();if(calmo&&typeof quadro==='function')quadro(0)}
/* terminou: vai até a mesa do sócio que aprovou e fica lá até ele confirmar */
const ESPERA={},donoDoTrab=s=>/^lucas/i.test(s.quem||'')?'lucas':/^paulo/i.test(s.quem||'')?'paulo':EU;
const falaFim=s=>{const n=DONOS[donoDoTrab(s)],p=s.andamento.passo;if(s.tipo==='pausar')return n+', '+s.andamento.texto.charAt(0).toLowerCase()+s.andamento.texto.slice(1)+(p==='falhou'?'':' Confirma?');const m=/R\$ ?[\d.,]*\d/.exec(s.andamento.texto),v=m?m[0]:'';return p==='feito'?'Pronto, '+n+'! '+curto(s)+' já está no ar a '+v+'. Confirma?':p==='agendado'?n+', '+curto(s)+' a '+v+' já está agendado. Confirma?':n+', não consegui mudar o '+curto(s)+'.'};
function naMesaDoSocio(s,t){const fim=esperandoSim(),vez={paulo:0,lucas:0};
 for(const id of EQ()){const x=fim.find(q=>q.gerente===id),a=s[id];let e=ESPERA[id];if(!a||a.modo!=='posto'||pres.on[id]!=='posto'&&pres.on[id]!=='extra'){delete ESPERA[id];continue}
  if(x&&!e&&!(visita?.id===id)&&!(acao&&(acao.id===id||acao.para===id))){const para=donoDoTrab(x);e=ESPERA[id]={t,para,lugar:vez[para]}}
  if(!e)continue;const n=vez[e.para]++,lado=n*1.1,cam=[POSTO[id],...SAIDA[id],...(e.para==='paulo'?[[5.1,6.4],[5.1,8.8],[4.9-lado,11]]:[[11.2,6.4],[11.2,8.8],[11.1-lado,11]])],V=comp(cam)/2.9*1000;
  if((!x||donoDoTrab(x)!==e.para)&&!e.volta)e.volta=t;
  if(e.volta){const c=t-e.volta-1400;if(c<0&&!calmo){a.p=cam.at(-1);a.modo='para';a.fala='Valeu! Vou voltar para a minha mesa.'}else if(c<V&&!calmo){a.p=trajeto(cam,1-c/V);a.modo='anda'}else delete ESPERA[id];continue}
  const c=t-e.t;if(c<V&&!calmo){a.p=trajeto(cam,c/V);a.modo='anda'}else{a.p=cam.at(-1);a.modo='para';a.fala=falaFim(x)}}}
// aprovar preço ou pausa: fecha a ficha para mostrar o trabalho e acompanha até o Mercado Livre confirmar
const achaS=id=>(E.sugestoes||[]).find(x=>x.id===id);
async function aplicar(s){const id=s.id;Object.assign(s,{status:'aprovada',decidida:new Date().toISOString(),quem:NOME,andamento:{passo:'enviando',em:new Date().toISOString(),texto:s.tipo==='pausar'?(/^Religar/.test(s.titulo)?'Religando':'Pausando')+' os anúncios.':'Mudando o preço no Mercado Livre.'}});contaSugestoes();d.close();acompanha();
 const r0=document.getElementById('rola');r0.scrollTo({left:P(...POSTO[s.gerente])[0]/VW*r0.scrollWidth-r0.clientWidth/2,behavior:calmo?'auto':'smooth'});if(calmo)quadro(0);
 const r=await SB.functions.invoke(s.tipo==='pausar'?'gerente-anuncios':'gerente-preco',{body:{id}}).catch(()=>({error:{}})),v=achaS(id);
 if(r.error||!r.data?.andamento){await releSugestoes();const x=achaS(id);if(x?.status==='aberta')erroGeral('Nada mudou nas lojas. Tente aprovar de novo.')}
 else if(v){v.andamento=r.data.andamento;v.motivo=r.data.resumo;if(r.data.nada){v.status='aberta';contaSugestoes()}if(typeof manda==='function')manda('mudou')}
 acompanha();for(let i=0;i<9&&achaS(id)?.andamento?.passo==='conferindo';i++){await new Promise(o=>setTimeout(o,15000));const c=await SB.functions.invoke('gerente-preco',{body:{conferir:id}}).catch(()=>({})),x=achaS(id);if(x&&c.data?.andamento){x.andamento=c.data.andamento;x.motivo=c.data.andamento.texto;acompanha()}}
 if(achaS(id)?.andamento?.passo!=='conferindo'&&typeof manda==='function')manda('mudou')}
const datasTrab=datasNoTime;datasNoTime=function(){datasTrab();acompanha()};
acompanha();setInterval(()=>{if(emTrabalho().length&&!document.hidden)releSugestoes()},6e4);
