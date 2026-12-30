/* ---------- funcionários ---------- */
const dt=x=>new Date(x).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
function el(html){const t=document.createElement('template');t.innerHTML=html.trim();return t.content.firstChild}
const limpo=(t,n)=>String(t??'').replace(/[<>&"'`]/g,'').trimStart().slice(0,n);
const MEXE=/pre[çc]|descont|promo|\bads?\b|paus|public|alter|mud|troc|pag|compr|cancel|reembols|contest|estorn|dinheiro|frete|cup[oã]|sal[áa]ri|apag|exclu/i;
// folgas, aniversários e contratados vêm do banco e voltam para ele
const TIME={folgas:E.config.folgas||{},datas:E.config.datas||{},equipe:[]};
const doBanco=f=>({id:f.id,setor:f.setor,vaga:f.vaga,nome:limpo(f.nome,14).trim(),cargo:limpo(f.cargo,28),faz:limpo(f.faz,44),cor:f.cor,pele:f.pele,cabelo:f.cabelo,jeito:f.jeito||'',tarefas:(f.funcoes||[]).map(x=>[limpo(x[0],44),+x[1]||0,...(x[2]?[1]:[])]),acesso:f.acesso||[],em:f.contratado_em});
const corOk=c=>/^#[0-9a-f]{6}$/i.test(c||'');
TIME.equipe=E.funcionarios.filter(f=>!f.fixo&&f.vaga!==null&&corOk(f.cor)&&corOk(f.pele)&&corOk(f.cabelo)).map(doBanco);
function erroGeral(t){const e=document.getElementById('avisoerro');e.textContent=t;e.hidden=false;clearTimeout(erroGeral.t);erroGeral.t=setTimeout(()=>{e.hidden=true},6000)}
async function salva(){const r=await SB.from('esc_config').upsert([{chave:'datas',valor:TIME.datas||{}},{chave:'folgas',valor:TIME.folgas||{}}].map(x=>({...x,atualizado_em:new Date().toISOString(),atualizado_por:window.ESC_EU.uid})),{onConflict:'chave'});if(r.error)erroGeral('Não consegui salvar. Tente de novo.')}
async function gravaFunc(f,novo){const x={setor:f.setor,vaga:f.vaga,nome:f.nome.trim(),cargo:f.cargo,faz:f.faz,cor:f.cor,pele:f.pele,cabelo:f.cabelo,jeito:f.jeito,funcoes:f.tarefas,acesso:f.acesso},t=SB.from('esc_funcionarios'),r=await(novo?t.insert({id:f.id,...x}):t.update(x).eq('id',f.id)).select('id');return !r.error&&r.data.length===1}
const FIXAS={vendas:[['Avisar desconto acabando',0],['Avisar anúncio perdendo visitas',0],['Renovar desconto',1,1],['Mudar preço',0,1],['Ligar ou pausar ads',0,1]],atend:[['Avisar devolução que vence em 24 h',0],['Avisar motivo que se repete',0],['Contestar devolução',1,1]],oper:[['Conferir as etiquetas da fábrica',0],['Avisar o que a fábrica não mandou',0],['Avisar pedido nosso para embalar',0],['Avisar cancelado para abater',0],['Cancelar pedido',0,1]]};
const VE={vendas:['Vendas','Estoque','Ads'],atend:['Devoluções','Chat'],oper:['Vendas','Estoque','Devoluções']};
function vazio(id,t,s){const e=el('<section class="vz"><canvas></canvas><b>'+t+'</b><small>'+s+'</small></section>');retrato(e.querySelector('canvas'),id);return e}
function telaFicha(id,c){const f=TIME.equipe.find(x=>x.id===id),fn=f?f.tarefas:FIXAS[id],ve=f?f.acesso:VE[id];
 c.append(el('<section class="palco1 cracha"><div><small>Contratado em</small><b>'+dt(DESDE[id]||1798554000000)+'</b></div><div><small>Avisos</small><b>'+G[id].av.length+'</b></div><div><small>Custo em IA</small><b>'+brl(0)+'</b></div></section>'));
 c.append(el('<section class="qd"><h4>'+ic('cofre')+'O que faz</h4>'+fn.map(x=>'<div class="it">'+bola(x[2]?'cofre':'ok',x[2]?'#f2b544':'#5cd08a')+'<span><b>'+seg(x[0])+'</b><small>'+(x[2]?'Sempre com o seu sim. Ainda não faz.':f?'Começa nas próximas etapas':'Já faz')+'</small></span></div>').join('')+'</section>'));
 c.append(el('<section class="qd"><h4>'+ic('saude')+'O que pode ver</h4><div class="tags">'+ve.map(x=>tag('ok',seg(x))).join('')+'</div></section>'));
 if(f){const z=el('<div class="dois"><button class="b2">'+ic('cancela')+'Desligar</button><button class="b2">'+ic('nota')+'Editar crachá</button></div>'),[a,b]=z.children;b.onclick=()=>contratar(id);a.onclick=()=>{const k=el('<div class="cx1"><b></b><small>A mesa dele fica livre para outra pessoa.</small><div class="dois"><button class="b2">Cancelar</button><button class="b1">Desligar</button></div></div>');k.querySelector('b').textContent='Desligar '+G[id].nome+'?';z.replaceWith(k);const [n,y]=k.querySelectorAll('button');n.onclick=()=>k.replaceWith(z);y.onclick=async()=>{y.disabled=true;if(await demite(id))d.close();else{y.disabled=false;k.querySelector('small').textContent='Não consegui desligar. Tente de novo.'}};n.focus();k.scrollIntoView({block:'nearest'})};c.append(z)}}
const ABAS=[['avisos','Avisos'],['sugestoes','Sugestões'],['conversa','Conversa'],['ficha','Ficha']];
function abrir(id,aba='avisos'){const o=G[id];d.className='ficha ger';d.style.setProperty('--c',COR[id]);
 d.innerHTML='<header class="gcab"><canvas></canvas><div><h2>'+o.nome+'</h2><b>'+o.cargo+'</b>'+tag(SITUACAO[id]==='Trabalhando'?'ok':'relogio',SITUACAO[id]||'Em treinamento',SITUACAO[id]==='Trabalhando'?'bom':'aten')+(pres.on[id]==='casa'?tag('casa','Em casa'):pres.on[id]==='extra'?tag('relogio','Hora extra','aten'):pres.on[id]==='almoco'?tag('cafe','Almoçando em casa'):'')+'<small>'+o.faz+'</small></div><button class="x" aria-label="Fechar">✕</button></header><div class="fabas" role="tablist"><i></i>'+ABAS.map(([k,n])=>'<button role="tab" data-a="'+k+'">'+n+'<b hidden></b></button>').join('')+'</div><div class="fcorpo"></div><footer></footer>';
 retrato(d.querySelector('.gcab canvas'),id);d.querySelector('.x').onclick=()=>d.close();const corpo=d.querySelector('.fcorpo'),pe=d.querySelector('footer');
 const vai=(k,rola)=>{const y=corpo.scrollTop;d.onpaste=d.ondrop=d.ondragover=null;corpo.innerHTML='<div class="'+(k==='avisos'?'conv':'fsai')+(rola?' ja':'')+'"></div>';pe.innerHTML='';const c=corpo.firstChild,re=()=>vai(k,1);
  if(k==='avisos')mostraAvisos(id,o,c,re);else if(k==='ficha')telaFicha(id,c);else c.append(k==='sugestoes'?vazio(id,'Sugestões entram na etapa 2','Por enquanto ele só observa e avisa.'):vazio(id,'Conversa entra na etapa 3','Aí ele responde com os dados do setor dele.'));
  corpo.scrollTop=rola?y:0;const nb={avisos:novos(o).length};
  d.querySelectorAll('.fabas button').forEach(b=>{const n=nb[b.dataset.a],q=b.querySelector('b');q.hidden=!n;q.textContent=n||''});
  d.querySelectorAll('.fabas button').forEach(b=>{const s=b.dataset.a===k;b.setAttribute('aria-selected',s);if(s){const r=d.querySelector('.fabas i');r.style.width=b.offsetWidth+'px';r.style.transform='translateX('+b.offsetLeft+'px)'}})};
 d.querySelectorAll('.fabas button').forEach(b=>b.onclick=()=>vai(b.dataset.a));d.open||d.showModal();vai(aba);d.querySelector('.x').blur()}
let entrega=null;
