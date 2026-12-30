/* ---------- sugestões (etapa 2): o gerente propõe, um sócio aprova ou recusa. Aprovar só cria tarefa. ---------- */
const sugs=(id,s)=>(E.sugestoes||[]).filter(x=>x.gerente===id&&x.status===(s||'aberta'));
const MOTIVOS=['Agora não','Já resolvemos','Não concordo'],ICSG={desconto:'dinheiro',visitas:'grafico',fabrica:'fabrica',contestar:'volta',conferir:'caixa',ensinar:'nota',analise:'grafico',preco_ml:'dinheiro'};
function contaSugestoes(){const l=(E.sugestoes||[]).filter(x=>x.status==='aberta'),c=document.getElementById('napr');c.textContent=l.length;const h=c.parentNode;h.hidden=!l.length;h.onclick=()=>l.length&&G[l[0].gerente]&&abrir(l[0].gerente,'sugestoes');h.onkeydown=e=>(e.key==='Enter'||e.key===' ')&&(e.preventDefault(),h.onclick())}
async function decidir(s,sim,motivo,botoes){botoes.forEach(b=>b.disabled=true);const r=await SB.rpc('esc_decidir',{p_id:s.id,p_aprovar:sim,p_motivo:motivo||null});
 if(r.error||!r.data){botoes.forEach(b=>b.disabled=false);erroGeral('Não consegui salvar. Tente de novo.');return false}
 if(r.data.ok)Object.assign(s,{status:sim?'aprovada':'recusada',motivo,decidida:new Date().toISOString(),quem:NOME});
 else{if(r.data.motivo!=='ja_decidida'){botoes.forEach(b=>b.disabled=false);return false}erroGeral('Essa sugestão já tinha sido decidida.');await atualiza()}
 contaSugestoes();return true}
// preço: o "Aprovar" aqui muda o anúncio no Mercado Livre (função gerente-preco confere se é sócio)
async function aplicarPreco(s,botoes,aviso){botoes.forEach(b=>b.disabled=true);aviso.textContent='Aplicando no Mercado Livre…';
 const r=await SB.functions.invoke('gerente-preco',{body:{id:s.id}}),d=r.data;
 if(r.error||!d||d.nada){botoes.forEach(b=>b.disabled=false);aviso.textContent='Nada mudou. '+(d?.resumo||'Tente de novo.');return false}
 Object.assign(s,{status:'aprovada',motivo:d.resumo,decidida:new Date().toISOString(),quem:NOME});contaSugestoes();return true}
const RESPOSTA={visitas:['Ver a análise','Entendi'],fabrica:['Ver a mensagem pronta','Já mandei'],contestar:['Ver os casos','Já decidi'],analise:['Ver os números e a proposta','Entendi']};
function cartao(s,re){const r=RESPOSTA[s.tipo],e=el('<section class="qd sug1"><header>'+bola(ICSG[s.tipo]||'robo','#6e9bff')+'<div><h4>'+seg(s.titulo)+'</h4><p>'+seg(s.texto)+'</p></div></header><details class="vira"><summary>'+ic('nota')+(r?r[0]:s.tipo==='preco_ml'?'Ver os números':s.tipo==='ensinar'?'Ver o que ela vai aprender':'Vira tarefa para '+seg(s.para||'você'))+'</summary>'+(r||s.tipo==='ensinar'||s.tipo==='preco_ml'?'':'<b>'+seg(s.tarefa)+'</b>')+'<p>'+seg(s.detalhe)+'</p>'+(s.tipo==='fabrica'?'<button class="lk copia">Copiar mensagem</button>':s.tipo==='contestar'?'<a class="lk" href="/devolucoes/">Abrir devoluções</a>':'')+'</details><div class="dois"><button class="b2">'+ic('cancela')+(r?'Dispensar':'Recusar')+'</button><button class="b1">'+ic('ok')+(r?r[1]:s.tipo==='preco_ml'?'Aprovar preço':'Aprovar')+'</button></div>'+(s.tipo==='preco_ml'?'<small class="sit" role="status"></small>':'')+'</section>'),[nao,sim]=e.querySelectorAll('.dois button'),cp=e.querySelector('.copia');
 if(cp)cp.onclick=()=>navigator.clipboard.writeText(s.detalhe.replace(/^Mensagem pronta:\n/,'')).then(()=>cp.textContent='Copiada',()=>cp.textContent='Selecione o texto para copiar');
 sim.onclick=async()=>{if(await(s.tipo==='preco_ml'?aplicarPreco(s,[nao,sim],e.querySelector('.sit')):decidir(s,true,'',[nao,sim])))re()};
 nao.onclick=()=>{const z=el('<div class="cx1"><b>Por quê?</b><div class="prz">'+MOTIVOS.map(m=>'<button>'+m+'</button>').join('')+'</div><div class="add"><input maxlength="200" aria-label="Outro motivo" placeholder="Outro motivo"><button class="b1" aria-label="Confirmar este motivo">'+ic('ok')+'</button></div><button class="lk">Voltar</button></div>'),d0=nao.parentNode,i=z.querySelector('input'),todos=()=>[...z.querySelectorAll('button')];
  const vai=async m=>{if(m.trim().length<3)return i.focus();if(await decidir(s,false,m.trim(),todos()))re()};
  z.querySelectorAll('.prz button').forEach(b=>b.onclick=()=>vai(b.textContent));z.querySelector('.add button').onclick=()=>vai(i.value);i.onkeydown=ev=>ev.key==='Enter'&&vai(i.value);z.querySelector('.lk').onclick=()=>z.replaceWith(d0);d0.replaceWith(z)};
 return e}
function resultado(s){if(s.status==='recusada')return seg(s.motivo||'');if(s.tipo==='ensinar')return'A Sandy já está usando.';if(s.tipo==='analise')return'';if(s.tipo==='preco_ml')return seg(s.motivo||'');const fim=new Date(new Date(s.decidida).getTime()+s.dias*864e5);
 return s.depois===null||s.depois===undefined?'Resultado em '+dt(fim):seg(s.medida)+': '+(+s.antes)+' → '+(+s.depois)}
function mostraSugestoes(id,c,re){const ab=sugs(id),feitas=(E.sugestoes||[]).filter(x=>x.gerente===id&&x.status!=='aberta');
 if(!ab.length)c.append(vazio(id,'Nada novo agora',G[id].setor?'Ele ainda está em treinamento.':'Quando tiver uma ideia, ela aparece aqui.'));
 ab.forEach(s=>c.append(cartao(s,re)));
 if(feitas.length)c.append(el('<section class="qd"><h4>'+ic('relogio')+'Já decididas</h4>'+feitas.map(s=>'<div class="it">'+bola(s.status==='aprovada'?'ok':'cancela',s.status==='aprovada'?'#5cd08a':'#9a9a9a')+'<span><b>'+seg(s.titulo)+'</b><small>'+(s.status==='aprovada'?(RESPOSTA[s.tipo]?'Vista':'Aprovada'):(RESPOSTA[s.tipo]?'Dispensada':'Recusada'))+' por '+seg(s.quem||'sócio')+' em '+dt(s.decidida)+'. '+resultado(s)+'</small></span></div>').join('')+'</section>'))}
