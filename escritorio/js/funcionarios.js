/* ---------- funcionários ---------- */
const dt=x=>new Date(x).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
function el(html){const t=document.createElement('template');t.innerHTML=html.trim();return t.content.firstChild}
const limpo=(t,n)=>String(t??'').replace(/[<>&"'`]/g,'').trimStart().slice(0,n);
const MEXE=/pre[çc]|descont|promo|\bads?\b|paus|public|alter|mud|troc|pag|compr|cancel|reembols|contest|estorn|dinheiro|frete|cup[oã]|sal[áa]ri|apag|exclu/i;
// folgas, aniversários e contratados vêm do banco e voltam para ele
const TIME={folgas:E.config.folgas||{},datas:E.config.datas||{},ferias:E.config.ferias||{},equipe:[]};
// quem é a pessoa: essência (muda as decisões), temperamento (muda a conversa), rosto e gostos
const perfilOk=p=>{if(!p||!GENTE.P[p.e]||!GENTE.T[p.t])return null;const o={};for(const k in p)o[k]=typeof p[k]==='string'?seg(p[k]):p[k];return o};
const doBanco=f=>({id:f.id,setor:f.setor,vaga:f.vaga,nome:limpo(f.nome,14).trim(),cargo:limpo(f.cargo,28),faz:limpo(f.faz,44),cor:f.cor,pele:f.pele,cabelo:f.cabelo,jeito:f.jeito||'',tarefas:(f.funcoes||[]).map(x=>[limpo(x[0],44),+x[1]||0,...(x[2]?[1]:[])]),acesso:f.acesso||[],em:f.contratado_em,perfil:perfilOk(f.perfil)});
for(const f of E.funcionarios)if(f.fixo&&PESSOAS[f.id]){const p=perfilOk(f.perfil);if(p?.pent)Object.assign(PESSOAS[f.id],{pele:p.pele,cabelo:p.cabelo,roupa:p.roupa,rosto:p})}
const corOk=c=>/^#[0-9a-f]{6}$/i.test(c||'');
TIME.equipe=E.funcionarios.filter(f=>!f.fixo&&f.vaga!==null&&corOk(f.cor)&&corOk(f.pele)&&corOk(f.cabelo)).map(doBanco);
function erroGeral(t){const e=document.getElementById('avisoerro');e.textContent=t;e.hidden=false;clearTimeout(erroGeral.t);erroGeral.t=setTimeout(()=>{e.hidden=true},6000)}
async function salva(){const r=await SB.from('esc_config').upsert([{chave:'datas',valor:TIME.datas||{}},{chave:'folgas',valor:TIME.folgas||{}},{chave:'ferias',valor:TIME.ferias||{}}].map(x=>({...x,atualizado_em:new Date().toISOString(),atualizado_por:window.ESC_EU.uid})),{onConflict:'chave'});if(r.error)erroGeral('Não consegui salvar. Tente de novo.')}
async function gravaFunc(f){const x={nome:f.nome.trim(),cargo:f.cargo,faz:f.faz,cor:f.cor,pele:f.pele,cabelo:f.cabelo,jeito:f.jeito,funcoes:f.tarefas,acesso:f.acesso},r=await SB.from('esc_funcionarios').update(x).eq('id',f.id).select('id');return !r.error&&r.data.length===1}
const FIXAS={vendas:[['Investigar o setor todo dia',0],['Responder suas perguntas',0],['Avisar desconto acabando',0],['Avisar anúncio perdendo visitas',0],['Renovar desconto',1,1],['Mudar preço',0,1],['Ligar ou pausar ads',0,1]],atend:[['Responder os clientes nos chats',0],['Responder suas perguntas',0],['Avisar devolução que vence em 24 h',0],['Avisar motivo que se repete',0],['Contestar devolução',1,1]],oper:[['Responder suas perguntas',0],['Conferir as etiquetas da fábrica',0],['Avisar o que a fábrica não mandou',0],['Avisar pedido nosso para embalar',0],['Avisar cancelado para abater',0],['Cancelar pedido',0,1]]};
const VE={vendas:['Vendas','Estoque','Ads'],atend:['Devoluções','Chat'],oper:['Vendas','Estoque','Devoluções']};
function vazio(id,t,s){const e=el('<section class="vz"><canvas></canvas><b>'+t+'</b><small>'+s+'</small></section>');retrato(e.querySelector('canvas'),id);return e}
function telaFicha(id,c){const f=TIME.equipe.find(x=>x.id===id),fn=f?f.tarefas:FIXAS[id],ve=f?f.acesso:VE[id];
 c.append(el('<section class="palco1 cracha"><div><small>Contratado em</small><b>'+dt(DESDE[id]||1798554000000)+'</b></div><div><small>Avisos</small><b>'+G[id].av.length+'</b></div><div><small>IA no mês, os três</small><b class="iam">…</b></div></section>'));
 c.append(el('<section class="qd"><h4>'+ic('cofre')+'O que faz</h4>'+fn.map(x=>'<div class="it">'+bola(x[2]?'cofre':'ok',x[2]?'#f2b544':'#5cd08a')+'<span><b>'+seg(x[0])+'</b><small>'+(x[2]?'Precisa do seu sim. Ainda não faz sozinho.':f?'Começa nas próximas etapas':'Já faz')+'</small></span></div>').join('')+'</section>'));
 c.append(blocoCarreira(id),personalidade(id,f));
 c.append(el('<section class="qd"><h4>'+ic('saude')+'O que pode ver</h4><div class="tags">'+ve.map(x=>tag('ok',seg(x))).join('')+'</div></section>'));
 custoIA(c.querySelector('.iam'));
 if(f){const z=el('<div class="dois"><button class="b2">'+ic('cancela')+'Desligar</button><button class="b2">'+ic('nota')+'Editar crachá</button></div>'),[a,b]=z.children;b.onclick=()=>cracha(id);a.onclick=()=>{const k=el('<div class="cx1"><b></b><small>A mesa dele fica livre para outra pessoa.</small><div class="dois"><button class="b2">Cancelar</button><button class="b1">Desligar</button></div></div>');k.querySelector('b').textContent='Desligar '+G[id].nome+'?';z.replaceWith(k);const [n,y]=k.querySelectorAll('button');n.onclick=()=>k.replaceWith(z);y.onclick=async()=>{y.disabled=true;if(await demite(id))d.close();else{y.disabled=false;k.querySelector('small').textContent='Não consegui desligar. Tente de novo.'}};n.focus();k.scrollIntoView({block:'nearest'})};c.append(z)}}
const icG=n=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+GENTE.D[n]+'</svg>',tagG=(o,p,k)=>'<span class="tagp" style="--k:'+k+'">'+icG(o.i)+GENTE.nome(o,p)+'</span>';
// contratado: a personalidade é dele. Nos três do começo, os sócios podem mudar
function personalidade(id,f){const {P:ES,T:TE}=GENTE,s=el('<section class="qd"><h4>'+ic('robo')+'Personalidade</h4><div class="pers"></div></section>'),z=s.querySelector('.pers');
 const vida=(p,setor)=>{const e=ES[p.e];return'<div class="tagsp">'+tagG(e,p,e.k)+tagG(TE[p.t],p,'#d5d5d5')+'</div><p>'+e.d[setor]+'.</p><small>'+p.idade+' anos, de '+p.cid+'. Faz aniversário em '+p.niver.slice(3)+'/'+p.niver.slice(0,2)+'.</small><small>Gosta de '+p.gosta+'. Não suporta '+p.odeia+'.</small><small>Sonho: '+p.sonho+'.</small>'};
 if(f){if(f.perfil)z.innerHTML=vida(f.perfil,f.setor);else s.hidden=true;return s}
 const x=E.funcionarios.find(q=>q.id===id)||{},pinta=erro=>{const p=x.perfil||{},aberto=z.querySelector('details')?.open,ok=perfilOk(p);z.innerHTML=(ok&&ok.niver?vida(ok,id)+'<details'+(aberto?' open':'')+'><summary>Mudar a personalidade</summary>':'<details open><summary>Escolher a personalidade</summary>')+'<div class="pers2"><b>Como decide</b><div class="tagsp">'+Object.entries(ES).map(([k,e])=>'<button data-e="'+k+'" aria-pressed="'+(p.e===k)+'" class="tagp" style="--k:'+e.k+'">'+icG(e.i)+GENTE.nome(e,p)+'</button>').join('')+'</div><b>Como conversa</b><div class="tagsp">'+Object.entries(TE).map(([k,t])=>'<button data-t="'+k+'" aria-pressed="'+(p.t===k)+'" class="tagp" style="--k:#d5d5d5">'+icG(t.i)+GENTE.nome(t,p)+'</button>').join('')+'</div><p class="erro" role="alert">'+(erro||'')+'</p></div></details>';
  z.querySelectorAll('button').forEach(b=>b.onclick=async()=>{const n={...p};if(b.dataset.e)n.e=b.dataset.e;else n.t=b.dataset.t;z.querySelectorAll('button').forEach(q=>q.disabled=true);const r=await SB.rpc('esc_personalidade',{p_id:id,p_e:n.e||null,p_t:n.t||null});if(!r.error){x.perfil=n;if(typeof manda==='function')manda('mudou')}pinta(r.error?'Não consegui salvar. Tente de novo.':'')})};
 pinta();return s}
async function custoIA(b){const ini=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date()).slice(0,7)+'-01T00:00:00-03:00';
 const r=await SB.from('sandy_uso').select('custo_usd').in('origem',['gerente_chat','gerente_investiga','gerente_revisao']).gte('criado_em',ini).limit(10000);
 b.textContent=r.error?'–':'US$ '+r.data.reduce((a,x)=>a+Number(x.custo_usd||0),0).toFixed(2).replace('.',',')+' de 5'}
/* conversa: consulta os dados do setor e responde; no máximo ajusta uma sugestão aberta, que ainda depende do sim dos sócios */
const PERGUNTAS={vendas:['Como foi a semana passada?','O que mais caiu nas vendas?'],atend:['Por que estão devolvendo?','Como foram os atendimentos?'],oper:['Tem algo parado hoje?','Como está a fábrica?']},PENDENTE={};
async function mostraConversa(id,c,pe,corpo){
 c.className='conv';const lista=el('<div class="conv"></div>'),ideias=el('<div class="prz">'+PERGUNTAS[id].map(p=>'<button>'+p+'</button>').join('')+'</div>'),barra=el('<div class="add falar"><input maxlength="1500" aria-label="Sua pergunta" placeholder="Escreva sua pergunta"><button class="b1" aria-label="Enviar">'+ic('fala')+'</button></div>'),i=barra.querySelector('input'),ok=barra.querySelector('button');
 pe.append(barra);c.append(lista,ideias);
 const fim=()=>{corpo.scrollTop=corpo.scrollHeight},bolha=(t,eu)=>{const m=el('<div class="m'+(eu?' eu':'')+'"></div>');m.textContent=t;lista.append(m);return m};
 const trava=v=>{ok.disabled=v;ideias.querySelectorAll('button').forEach(b=>b.disabled=v)};
 const espera=async p=>{trava(true);bolha(p.texto,1);const m=bolha('Olhando os dados…');fim();const erro=await p.feito;if(!m.isConnected)return;if(erro){m.textContent=erro;if(!i.value)i.value=p.texto}else{m.textContent=p.resposta;if(p.ajustou){const b=el('<button class="lk">'+ic('luz')+'Ver a sugestão ajustada</button>');b.onclick=()=>abrir(id,'sugestoes');m.append(document.createElement('br'),b)}}trava(false);fim()};
 const manda=texto=>{texto=texto.trim();if(!texto||ok.disabled)return;i.value='';const p=PENDENTE[id]={texto};
  p.feito=SB.functions.invoke('gerente-chat',{body:{gerente:id,texto}}).then(async r=>{if(r.error){const j=await r.error.context?.json?.().catch(()=>null);return j?.erro||'Não consegui responder agora. Tente de novo.'}p.resposta=r.data.resposta;p.ajustou=(r.data.ajustou||[]).length;if(p.ajustou)await releSugestoes();return''},()=>'Não consegui responder agora. Tente de novo.').finally(()=>{delete PENDENTE[id]});
  espera(p)};
 ok.onclick=()=>manda(i.value);i.onkeydown=e=>{e.key==='Enter'&&manda(i.value)};ideias.querySelectorAll('button').forEach(b=>b.onclick=()=>manda(b.textContent));
 trava(true);const r=await SB.from('esc_mensagens').select('de,texto').eq('gerente',id).order('id',{ascending:false}).limit(30);trava(false);if(!lista.isConnected)return;
 if(r.error)bolha('Não consegui abrir a conversa anterior.');else r.data.reverse().forEach(x=>bolha(x.texto,x.de==='socio'));
 if(PENDENTE[id])espera(PENDENTE[id]);fim()}
const ABAS=[['avisos','Avisos','sino'],['sugestoes','Sugestões','luz'],['conversa','Conversa','fala'],['ficha','Ficha','pessoa']];
function abrir(id,aba='avisos'){const o=G[id];d.className='ficha ger';d.style.setProperty('--c',COR[id]);
 d.innerHTML='<header class="gcab"><canvas></canvas><div><h2>'+o.nome+'</h2><b>'+o.cargo+'</b>'+tag(SITUACAO[id]==='Trabalhando'?'ok':'relogio',SITUACAO[id]||'Em treinamento',SITUACAO[id]==='Trabalhando'?'bom':'aten')+(pres.on[id]==='casa'?tag('casa','Em casa'):pres.on[id]==='extra'?tag('relogio','Hora extra','aten'):pres.on[id]==='almoco'?tag('cafe','Almoçando em casa'):'')+'<small>'+o.faz+'</small></div><button class="x" aria-label="Fechar">✕</button></header><div class="fabas" role="tablist"><i></i>'+ABAS.map(([k,n,i])=>'<button role="tab" data-a="'+k+'">'+ic(i)+n+'<b hidden></b></button>').join('')+'</div><div class="fcorpo"></div><footer></footer>';
 retrato(d.querySelector('.gcab canvas'),id);d.querySelector('.x').onclick=()=>d.close();const corpo=d.querySelector('.fcorpo'),pe=d.querySelector('footer');
 const vai=(k,rola)=>{const y=corpo.scrollTop;d.onpaste=d.ondrop=d.ondragover=null;corpo.innerHTML='<div class="'+(k==='avisos'?'conv':'fsai')+(rola?' ja':'')+'"></div>';pe.innerHTML='';const c=corpo.firstChild,re=()=>vai(k,1);
  if(k==='avisos')mostraAvisos(id,o,c,re);else if(k==='ficha')telaFicha(id,c);else if(k==='sugestoes')mostraSugestoes(id,c,re);else if(FIXAS[id])mostraConversa(id,c,pe,corpo);else c.append(vazio(id,'Ainda não conversa','Por enquanto, só '+FIXOS.map(k=>G[k].nome).join(', ').replace(/, ([^,]*)$/,' e $1')+' respondem.'));
  corpo.scrollTop=rola?y:0;const nb={avisos:novos(o).length,sugestoes:sugs(id).length};
  d.querySelectorAll('.fabas button').forEach(b=>{const n=nb[b.dataset.a],q=b.querySelector('b');q.hidden=!n;q.textContent=n||''});
  d.querySelectorAll('.fabas button').forEach(b=>{const s=b.dataset.a===k;b.setAttribute('aria-selected',s);if(s){const r=d.querySelector('.fabas i');r.style.width=b.offsetWidth+'px';r.style.transform='translateX('+b.offsetLeft+'px)'}})};
 d.querySelectorAll('.fabas button').forEach(b=>b.onclick=()=>vai(b.dataset.a));d.open||d.showModal();vai(aba);d.querySelector('.x').blur()}
let entrega=null;
