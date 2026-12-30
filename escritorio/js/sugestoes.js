/* ---------- sugestões (etapa 2): o gerente propõe, um sócio aprova ou recusa. Aprovar só cria tarefa. ---------- */
const sugs=(id,s)=>(E.sugestoes||[]).filter(x=>x.gerente===id&&x.status===(s||'aberta'));
const MOTIVOS=['Agora não','Já resolvemos','Não concordo'],ICSG={desconto:'dinheiro',visitas:'grafico',fabrica:'fabrica',contestar:'volta',conferir:'caixa'};
function contaSugestoes(){const l=(E.sugestoes||[]).filter(x=>x.status==='aberta'),c=document.getElementById('napr');c.textContent=l.length;const h=c.parentNode;h.hidden=!l.length;h.onclick=()=>l.length&&G[l[0].gerente]&&abrir(l[0].gerente,'sugestoes');h.onkeydown=e=>(e.key==='Enter'||e.key===' ')&&(e.preventDefault(),h.onclick())}
async function decidir(s,sim,motivo,botoes){botoes.forEach(b=>b.disabled=true);const r=await SB.rpc('esc_decidir',{p_id:s.id,p_aprovar:sim,p_motivo:motivo||null});
 if(r.error||!r.data){botoes.forEach(b=>b.disabled=false);erroGeral('Não consegui salvar. Tente de novo.');return false}
 if(r.data.ok)Object.assign(s,{status:sim?'aprovada':'recusada',motivo,decidida:new Date().toISOString(),quem:NOME});
 else{if(r.data.motivo!=='ja_decidida'){botoes.forEach(b=>b.disabled=false);return false}erroGeral('Essa sugestão já tinha sido decidida.');await atualiza()}
 contaSugestoes();return true}
function cartao(s,re){const e=el('<section class="qd sug1"><header>'+bola(ICSG[s.tipo]||'robo','#6e9bff')+'<div><h4>'+seg(s.titulo)+'</h4><p>'+seg(s.texto)+'</p></div></header><details class="vira"><summary>'+ic('nota')+'Vira tarefa para '+seg(s.para||'você')+'</summary><b>'+seg(s.tarefa)+'</b><p>'+seg(s.detalhe)+'</p></details><div class="dois"><button class="b2">'+ic('cancela')+'Recusar</button><button class="b1">'+ic('ok')+'Aprovar</button></div></section>'),[nao,sim]=e.querySelectorAll('.dois button');
 sim.onclick=async()=>{if(await decidir(s,true,'',[nao,sim]))re()};
 nao.onclick=()=>{const z=el('<div class="cx1"><b>Por que recusar?</b><div class="prz">'+MOTIVOS.map(m=>'<button>'+m+'</button>').join('')+'</div><div class="add"><input maxlength="200" aria-label="Outro motivo" placeholder="Outro motivo"><button class="b1" aria-label="Recusar com este motivo">'+ic('ok')+'</button></div><button class="lk">Voltar</button></div>'),d0=nao.parentNode,i=z.querySelector('input'),todos=()=>[...z.querySelectorAll('button')];
  const vai=async m=>{if(m.trim().length<3)return i.focus();if(await decidir(s,false,m.trim(),todos()))re()};
  z.querySelectorAll('.prz button').forEach(b=>b.onclick=()=>vai(b.textContent));z.querySelector('.add button').onclick=()=>vai(i.value);i.onkeydown=ev=>ev.key==='Enter'&&vai(i.value);z.querySelector('.lk').onclick=()=>z.replaceWith(d0);d0.replaceWith(z)};
 return e}
function resultado(s){if(s.status==='recusada')return seg(s.motivo||'');const fim=new Date(new Date(s.decidida).getTime()+s.dias*864e5);
 return s.depois===null||s.depois===undefined?'Resultado em '+dt(fim):seg(s.medida)+': '+(+s.antes)+' → '+(+s.depois)}
function mostraSugestoes(id,c,re){const ab=sugs(id),feitas=(E.sugestoes||[]).filter(x=>x.gerente===id&&x.status!=='aberta');
 if(!ab.length)c.append(vazio(id,'Nada para aprovar agora',G[id].setor?'Ele ainda está em treinamento.':'Quando tiver uma ideia, ela aparece aqui.'));
 ab.forEach(s=>c.append(cartao(s,re)));
 if(feitas.length)c.append(el('<section class="qd"><h4>'+ic('relogio')+'Já decididas</h4>'+feitas.map(s=>'<div class="it">'+bola(s.status==='aprovada'?'ok':'cancela',s.status==='aprovada'?'#5cd08a':'#9a9a9a')+'<span><b>'+seg(s.titulo)+'</b><small>'+(s.status==='aprovada'?'Aprovada':'Recusada')+' por '+seg(s.quem||'sócio')+' em '+dt(s.decidida)+'. '+resultado(s)+'</small></span></div>').join('')+'</section>'))}
