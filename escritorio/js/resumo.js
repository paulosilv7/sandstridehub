/* ---------- reunião do dia (etapa 4): os funcionários falam na mesa e a ata abre em seguida; só lê o painel ---------- */
const diaSP=x=>new Date(x).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),horaSP=x=>quando(x).slice(6);
function ataHoje(){
 const R=v=>(+v).toLocaleString('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0}),menos=(dia,n)=>diaSP(new Date(dia+'T12:00:00-03:00').getTime()-n*864e5);
 const h=E.hoje,on=N.dias.find(x=>x.d===menos(h,1)),sem=N.dias.find(x=>x.d===menos(h,8));
 const linha=(i,cor,t,s,dir,vai)=>'<button class="it" data-vai="'+vai+'">'+bola(i,cor)+'<span><b>'+t+'</b><small>'+s+'</small></span>'+(dir?'<span class="c" style="white-space:nowrap;color:'+cor+';font-weight:600;font-size:13px">'+dir+'</span>':ic('abre'))+'</button>';
 const {venc,hj}=prazosNossos(),mk=l=>[...new Set(l.map(x=>MKN[x.mkt]))].join(' e '),dv=E.devolucoes,ch=E.chats||[],hoje=[];
 if(venc.length)hoje.push(linha('caixa','#f0605a',plural(venc.length,'pedido nosso atrasado','pedidos nossos atrasados'),venc.length===1?nomeSku(venc[0].sku):mk(venc),brD2(venc[0].prazo),'oper'));
 if(hj.length)hoje.push(linha('caixa','#f2b544',plural(hj.length,'pedido nosso para sair','pedidos nossos para sair'),mk(hj),horaSP(hj[0].prazo),'oper'));
 if(+dv.vence24&&dv.primeiras[0])hoje.push(linha('volta','#f2b544',plural(+dv.vence24,'devolução vence','devoluções vencem')+' em 24 horas','Responder em Devoluções',(diaSP(dv.primeiras[0].prazo)===h?'':brD2(dv.primeiras[0].prazo)+' ')+horaSP(dv.primeiras[0].prazo),'/devolucoes/'));
 if(ch.length)hoje.push(linha('fala','#6e9bff',plural(ch.length,'conversa esperando','conversas esperando')+' vocês',G.atend.nome+' passou para a equipe','','/chat/'));
 const ger=(E.sugestoes||[]).filter(x=>x.status==='aberta').slice(0,4).map(s=>linha(ICSG[s.tipo]||'robo','#6e9bff',seg(s.titulo),G[s.gerente].nome+(s.tipo==='analise'?' · ver os números e a proposta':' · espera o seu sim'),'','sug:'+s.gerente));
 // avisos novos que ainda não apareceram em "resolver hoje"
 for(const q of EQ()){const a=novos(G[q]).find(x=>!/^(emb|dev|chat):/.test(x.id));if(a)ger.push(linha('alerta',COR[q],a.t,seg(G[q].nome)+' · aviso novo','',q))}
 const F=E.operacao.fabrica,falha=E.problemas.length;
 if(+F.hoje&&!falha)ger.push(linha('fabrica','#5cd08a','Fábrica recebeu '+plural(+F.hoje,'pedido','pedidos'),'Operação · etiquetas sem falha','','oper'));
 const q=(i,t,l,cls)=>'<section class="qd'+cls+'"><h4>'+ic(i)+t+'</h4>'+l.join('')+'</section>',u=N.dias.slice(-14);
 return(on?'<section class="palco1"><small>Ontem vocês faturaram</small><div class="gr">'+R(on.f)+'</div><small>Lucro '+R(on.l)+' · '+plural(on.p,'pedido','pedidos')+(sem?' · há uma semana: '+R(sem.f):'')+'</small></section>':'')
  +(hoje.length?q('relogio','Para resolver hoje',hoje,' atencao'):'')+(ger.length?q('robo','O que a equipe viu',ger,''):'')
  +(u.length?'<section class="qd"><h4>Últimos 14 dias</h4>'+barras(u.map((x,i)=>[brD2(x.d),x.f,brD2(x.d)+' · '+R(x.f),i===u.length-1?'foco':'']),104,4)+'</section>':'')}
Object.assign(FICHAS.relatorio,{faz:['Rever a reunião',()=>{d.close();reunir()},'mesa'],
 liga(c){c.querySelectorAll('[data-vai]').forEach(b=>b.onclick=()=>{const v=b.dataset.vai;if(v[0]==='/')location.href=v;else if(v.startsWith('sug:'))abrir(v.slice(4),'sugestoes');else abrir(v,'avisos')})}});
FICHAS.relatorio.abas[0]=['Hoje','relogio',ataHoje];
const botaoAta=document.createElement('button');botaoAta.className='mostra res';botaoAta.innerHTML=ic('mesa')+'Reunião do dia';botaoAta.onclick=()=>ficha('relatorio');document.getElementById('moldura').append(botaoAta);
// a reunião vem primeiro (no horário fixo, calendario.js); a ata abre quando ela acaba ou é pulada
const chaveAta='esc_resumo_'+window.ESC_EU.uid;
if(guarda.le(chaveAta,'')!==E.hoje)setTimeout(function espera(){const j=janelaReuniao();if(reuniao!==null||d.open||!calmo&&pres.fase!=='folga'&&j.s<j.fim)return setTimeout(espera,500);guarda.poe(chaveAta,E.hoje);ficha('relatorio')},3000);
