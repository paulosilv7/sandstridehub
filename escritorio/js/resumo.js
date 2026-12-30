/* ---------- resumo do dia (etapa 4): abre sozinho na primeira visita do dia, depois da reunião; só lê o painel ---------- */
const diaSP=x=>new Date(x).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),horaSP=x=>quando(x).slice(6);
function resumoDia(){
 const R=v=>(+v).toLocaleString('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0}),menos=(dia,n)=>diaSP(new Date(dia+'T12:00:00-03:00').getTime()-n*864e5);
 const h=E.hoje,on=N.dias.find(x=>x.d===menos(h,1)),sem=N.dias.find(x=>x.d===menos(h,8)),agora=Date.now();
 const linha=(i,cor,t,s,dir,vai)=>'<button class="it" data-vai="'+vai+'">'+bola(i,cor)+'<span><b>'+t+'</b><small>'+s+'</small></span>'+(dir?'<span class="c" style="white-space:nowrap;color:'+cor+';font-weight:600;font-size:13px">'+dir+'</span>':'')+'</button>';
 const P=E.operacao.nossos.filter(x=>x.prazo),venc=P.filter(x=>Date.parse(x.prazo)<agora),hj=P.filter(x=>Date.parse(x.prazo)>=agora&&diaSP(x.prazo)===h),mk=l=>[...new Set(l.map(x=>MKN[x.mkt]))].join(' e ');
 const dv=E.devolucoes,ch=E.chats||[],hoje=[];
 if(venc.length)hoje.push(linha('caixa','#f0605a',plural(venc.length,'pedido nosso atrasado','pedidos nossos atrasados'),venc.length===1?nomeSku(venc[0].sku):mk(venc),brD2(venc[0].prazo),'oper'));
 if(hj.length)hoje.push(linha('caixa','#f2b544',plural(hj.length,'pedido nosso para sair','pedidos nossos para sair'),mk(hj),horaSP(hj[0].prazo),'oper'));
 if(+dv.vence24&&dv.primeiras[0])hoje.push(linha('volta','#f2b544',plural(+dv.vence24,'devolução vence','devoluções vencem')+' em 24 horas','Responder em Devoluções',(diaSP(dv.primeiras[0].prazo)===h?'':brD2(dv.primeiras[0].prazo)+' ')+horaSP(dv.primeiras[0].prazo),'/devolucoes/'));
 if(ch.length)hoje.push(linha('fala','#6e9bff',plural(ch.length,'conversa esperando','conversas esperando')+' vocês','A Sandy passou para a equipe','','/chat/'));
 const ger=(E.sugestoes||[]).filter(x=>x.status==='aberta').slice(0,4).map(s=>linha(ICSG[s.tipo]||'robo','#6e9bff',seg(s.titulo),G[s.gerente].nome+(s.tipo==='analise'?' · ver os números e a proposta':' · espera o seu sim'),'','sug:'+s.gerente));
 const F=E.operacao.fabrica,falha=E.problemas.length;
 if(+F.hoje||falha)ger.push(linha('fabrica',falha?'#f0605a':'#5cd08a',falha?'Deu problema nas etiquetas da fábrica':'Fábrica recebeu '+plural(+F.hoje,'pedido','pedidos'),falha?'Operação · ver o aviso':'Operação · etiquetas sem falha','','oper'));
 const hr=+new Date().toLocaleString('en-US',{timeZone:'America/Sao_Paulo',hour:'numeric',hourCycle:'h23'}),data=new Date(h+'T12:00:00Z').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
 const q=(i,t,l,cls)=>'<section class="qd'+cls+'"><h4>'+ic(i)+t+'</h4>'+l.join('')+'</section>';
 d.className='ficha';d.onpaste=d.ondrop=d.ondragover=null;
 d.innerHTML='<header class="fcab"><div style="display:block"><h2>'+(hr<12?'Bom dia':hr<18?'Boa tarde':'Boa noite')+', '+NOME+'</h2><small class="c">'+data.charAt(0).toUpperCase()+data.slice(1)+'</small></div><button class="x" aria-label="Fechar">✕</button></header><div class="fcorpo"><div class="fsai">'
  +(on?'<section class="palco1"><small>Ontem vocês faturaram</small><div class="gr">'+R(on.f)+'</div><small>Lucro '+R(on.l)+' · '+plural(on.p,'pedido','pedidos')+(sem?' · há uma semana: '+R(sem.f):'')+'</small></section>':'')
  +(hoje.length?q('relogio','Para resolver hoje',hoje,' atencao'):'')+(ger.length?q('robo','O que os gerentes viram',ger,''):'')
  +'</div></div><footer><button class="b1">Entrar no escritório</button></footer>';
 d.querySelector('.x').onclick=d.querySelector('footer .b1').onclick=()=>d.close();
 d.querySelectorAll('[data-vai]').forEach(b=>b.onclick=()=>{const v=b.dataset.vai;if(v[0]==='/')location.href=v;else if(v.startsWith('sug:'))abrir(v.slice(4),'sugestoes');else abrir(v,'avisos')});
 d.open||d.showModal();d.querySelector('.x').blur()}
const botaoResumo=document.createElement('button');botaoResumo.className='mostra res';botaoResumo.innerHTML=ic('relogio')+'Resumo do dia';botaoResumo.onclick=resumoDia;document.getElementById('moldura').append(botaoResumo);
// a reunião do dia vem primeiro (calendario.js a chama aos 2,5 s); o resumo entra quando ela acaba ou é pulada
const chaveResumo='esc_resumo_'+window.ESC_EU.uid;
if(guarda.le(chaveResumo,'')!==E.hoje)setTimeout(function espera(){if(reuniao!==null||d.open)return setTimeout(espera,500);guarda.poe(chaveResumo,E.hoje);resumoDia()},3000);
