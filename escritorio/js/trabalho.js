/* ---------- o que foi aprovado está sendo feito? Ele trabalha na mesa, confere no Mercado Livre e volta para contar ---------- */
const PASSOS=[['enviando','Enviando'],['conferindo','Conferindo'],['feito','No ar']],FIM_TRAB=['feito','agendado','falhou'];
const emTrabalho=()=>(E.sugestoes||[]).filter(s=>s.andamento&&s.status==='aprovada'&&!FIM_TRAB.includes(s.andamento.passo));
const curto=s=>s.titulo.split(':')[0];
const chaveT=s=>s.id+':'+s.andamento.passo+(s.andamento.passo==='falhou'?s.andamento.em:''),ditos=()=>guarda.le('esc-trab-ditos',[]);
function passosHTML(s){const p=s.andamento.passo,ag=p==='agendado',n=p==='enviando'?0:p==='conferindo'?1:p==='falhou'?1:2;return'<ol class="passos'+(p==='falhou'?' ruim':'')+'">'+PASSOS.map(([k,t],i)=>'<li class="'+(i<n||n===2?'foi':i===n?'aqui':'')+'"><i></i>'+(i===2&&ag?'Agendado':i===1&&p==='falhou'?'Não confirmou':t)+'</li>').join('')+'</ol>'}
// na cena: digita mais rápido, solta cifrões e fala o que está fazendo
function trabalhando(s,t){const l=emTrabalho();if(!l.length)return false;for(const x of l){const a=s[x.gerente];if(!a||a.modo!=='posto')continue;a.digita=true;a.fala=x.andamento.passo==='enviando'?'Mudando o preço no Mercado Livre…':'Enviei. Conferindo se já está no ar…'}return true}
/* aviso fixo no escritório, até o sócio fechar */
const trampo=document.createElement('div');trampo.className='trampo';trampo.hidden=true;trampo.setAttribute('role','status');document.getElementById('moldura').append(trampo);let naTela='';
function pintaTrampo(){const ativo=emTrabalho()[0],fim=(E.sugestoes||[]).filter(s=>s.andamento&&FIM_TRAB.includes(s.andamento.passo)&&recente(s)&&!guarda.le('esc-trab-fechados',[]).includes(chaveT(s)))[0],s=ativo||fim;trampo.hidden=!s;if(!s){naTela='';return}
 const k=s.id+s.andamento.passo+s.andamento.texto;if(naTela===k)return;naTela=k;trampo.innerHTML='<canvas></canvas><button class="tx"><b>'+G[s.gerente].nome+' · '+seg(curto(s))+'</b><span>'+seg(s.andamento.texto)+'</span>'+passosHTML(s)+'</button>'+(ativo?'':'<button class="fx" aria-label="Fechar aviso">✕</button>');
 retrato(trampo.querySelector('canvas'),s.gerente);trampo.querySelector('.tx').onclick=()=>abrir(s.gerente,'sugestoes');const f=trampo.querySelector('.fx');if(f)f.onclick=()=>{guarda.poe('esc-trab-fechados',[...guarda.le('esc-trab-fechados',[]),chaveT(s)].slice(-60));naTela='';pintaTrampo()}}
const recente=s=>Date.now()-Date.parse(s.andamento.em||s.decidida)<864e5;
// terminou: ele vai até a mesa do sócio e conta
let filaT=[];
function acompanha(){pintaTrampo();for(const s of E.sugestoes||[])if(s.andamento&&FIM_TRAB.includes(s.andamento.passo)&&recente(s)&&!ditos().includes(chaveT(s))&&!filaT.some(x=>chaveT(x)===chaveT(s)))filaT.push(s)}
setInterval(()=>{const s=filaT[0];if(!s||d.open||document.hidden||calmo||visita||troca||chegada||entrega||festejo||reuniao!==null||pres.on[s.gerente]!=='posto'&&pres.on[s.gerente]!=='extra')return;filaT.shift();if(ditos().includes(chaveT(s)))return;guarda.poe('esc-trab-ditos',[...ditos(),chaveT(s)].slice(-60));
 const p=s.andamento.passo,m=/R\$ ?[\d.,]*\d/.exec(s.andamento.texto),v=m?m[0]:'';acao=null;const rl=document.getElementById('rola');rl.scrollTo({left:P(...POSTO[EU])[0]/VW*rl.scrollWidth-rl.clientWidth/2,behavior:'smooth'});visita={id:s.gerente,quem:EU,t:performance.now(),x:{id:'trab:'+s.id,fala:p==='feito'?'Pronto, '+NOME+'! '+curto(s)+' já está no ar a '+v+'.':p==='agendado'?NOME+', deu certo! '+curto(s)+' a '+v+' já está agendado.':NOME+', não consegui mudar o '+curto(s)+'. Vê comigo?'}}},900);
// aprovar preço: fecha a ficha para mostrar o trabalho e acompanha até o Mercado Livre confirmar
const achaS=id=>(E.sugestoes||[]).find(x=>x.id===id);
async function aplicarPreco(s){const id=s.id;Object.assign(s,{status:'aprovada',decidida:new Date().toISOString(),quem:NOME,andamento:{passo:'enviando',em:new Date().toISOString(),texto:'Mudando o preço no Mercado Livre.'}});contaSugestoes();d.close();acompanha();
 const r0=document.getElementById('rola');r0.scrollTo({left:P(...POSTO[s.gerente])[0]/VW*r0.scrollWidth-r0.clientWidth/2,behavior:calmo?'auto':'smooth'});if(calmo)quadro(0);
 const r=await SB.functions.invoke('gerente-preco',{body:{id}}).catch(()=>({error:{}})),v=achaS(id);
 if(r.error||!r.data?.andamento){await releSugestoes();const x=achaS(id);if(x?.status==='aberta')erroGeral('Nada mudou no Mercado Livre. Tente aprovar de novo.')}
 else if(v){v.andamento=r.data.andamento;v.motivo=r.data.resumo;if(r.data.nada){v.status='aberta';contaSugestoes()}if(typeof manda==='function')manda('mudou')}
 acompanha();for(let i=0;i<9&&achaS(id)?.andamento?.passo==='conferindo';i++){await new Promise(o=>setTimeout(o,15000));const c=await SB.functions.invoke('gerente-preco',{body:{conferir:id}}).catch(()=>({})),x=achaS(id);if(x&&c.data?.andamento){x.andamento=c.data.andamento;x.motivo=c.data.andamento.texto;acompanha()}}
 if(achaS(id)?.andamento?.passo!=='conferindo'&&typeof manda==='function')manda('mudou')}
const datasTrab=datasNoTime;datasNoTime=function(){datasTrab();acompanha()};
acompanha();setInterval(()=>{if(emTrabalho().length&&!document.hidden)releSugestoes()},6e4);
