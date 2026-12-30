/* ---------- animação ---------- */
function trajeto(pts,f){const c=pts.slice(1).map((p,i)=>Math.hypot(p[0]-pts[i][0],p[1]-pts[i][1]));let q=Math.max(0,Math.min(1,f))*c.reduce((a,b)=>a+b,0);
  for(let i=0;i<c.length;i++){if(q<=c[i]){const k=q/c[i];return[pts[i][0]+(pts[i+1][0]-pts[i][0])*k,pts[i][1]+(pts[i+1][1]-pts[i][1])*k]}q-=c[i]}return pts[pts.length-1]}
const POSTO={vendas:[14.55,3.85],atend:[8.55,3.85],oper:[15.25,11.45],paulo:[2.6,8.75],lucas:[8.8,8.75]};
const RUMO={vendas:[POSTO.vendas,[15.4,4.6],[15.4,6.4],[5.5,6.4],[5.5,5],[2.21,5],[2.21,4.3]],atend:[POSTO.atend,[9.4,4.6],[9.4,6.4],[5.5,6.4],[5.5,5],[3.31,5],[3.31,4.3]],
  oper:[POSTO.oper,[13,11.4],[13,6.4],[5.5,6.4],[5.5,.9],[2.21,.9],[2.21,1.8]],paulo:[POSTO.paulo,[5,8.7],[5,6.4],[5.5,6],[5.5,.9],[3.31,.9],[3.31,1.8]],lucas:[POSTO.lucas,[11.2,8.7],[11.2,6.4],[5.5,6.2],[5.5,.9],[4.41,.9],[4.41,1.8]]};
const AO_PAULO=[POSTO.vendas,[15.4,4.6],[15.4,6.4],[5.1,6.4],[5.1,8.8],[4.9,11]];
let FALAS=[];
const HOJE=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date()),HORA_REUNIAO=8;
function marcaAta(){const nova=guarda.le('esc-ata','')!==HOJE;ataNova=nova&&hora()>=HORA_REUNIAO;atas.forEach(b=>b.hidden=hora()<HORA_REUNIAO)}
let inicio=null,reuniao=null;let IDA=8000,FIM=0;const CADA=4200;
/* ---------- molde único: tudo o que um funcionário tem vem daqui ---------- */
const EQ=()=>Object.keys(G),FIXOS=['vendas','atend','oper'],SITUACAO={vendas:'Trabalhando',atend:'Trabalhando',oper:'Trabalhando'},DESDE={};
const logoLoja=l=>l==='Chat'?'<span class="bola" style="--k:#d5d5d5">'+SVG.chat+'</span>':/^Shopee/.test(l)?mk('sh'):/^Mercado/.test(l)?mk('ml'):/^TikTok/.test(l)?mk('tk'):bola(/^(F.brica|Etiquetas)/.test(l)?'fabrica':/^Devolu/.test(l)?'volta':/^Embalar/.test(l)?'caixa':/^Estoque/.test(l)?'caixa':/^Financ/.test(l)?'dinheiro':/^Cancel/.test(l)?'cancela':'grafico','#d5d5d5');
/* setores que dá para contratar */
const SETOR={
compras:{n:'Compras',i:'caixa',cargo:'Gerente de Compras',faz:'Reposição, grade e fornecedores',cor:'#c98bff',acesso:['Vendas','Estoque'],tarefas:[['Avisar número acabando',0],['Montar pedido de reposição',1],['Fechar compra com fornecedor',0,1]]},
ads:{n:'Ads',i:'grafico',cargo:'Gestor de Ads',faz:'Gasto, retorno e campanhas',cor:'#ff8fab',acesso:['Vendas','Ads'],tarefas:[['Avisar campanha que piorou',0],['Sugerir orçamento por loja',1],['Mudar orçamento de campanha',0,1],['Pausar campanha',0,1]]},
fin:{n:'Financeiro',i:'dinheiro',cargo:'Gerente Financeiro',faz:'Contas, caixa e lucro',cor:'#4dd0c8',acesso:['Vendas','Financeiro'],tarefas:[['Lembrar conta a vencer',0],['Fechar o resultado do mês',1],['Pagar conta',0,1]]},
conteudo:{n:'Anúncios',i:'papel',cargo:'Criador de Anúncios',faz:'Foto, título e descrição',cor:'#ff9f68',acesso:['Vendas','Devoluções'],tarefas:[['Apontar anúncio fraco',0],['Escrever título e descrição',1],['Publicar mudança no anúncio',0,1]]},
outro:{n:'Outro',i:'robo',cargo:'Assistente',faz:'O que você definir',cor:'#b5d95b',acesso:['Vendas'],tarefas:[['Avisar quando algo mudar',0]]}};
const PELES=['#f0c6a0','#e2ab81','#c78c62','#a86b46','#7a4a30'],CABELOS=['#17100c','#5a3218','#a8622e','#d9b56a','#9a9a9a'],CORES=['#c98bff','#ff8fab','#4dd0c8','#ff9f68','#b5d95b','#e8e4da'],JEITOS=[['','Simples'],['gola','Social'],['fone','Fone'],['bone','Boné'],['solto','Cabelo longo'],['longo','Longo e fone']],DADOS=['Vendas','Estoque','Devoluções','Financeiro','Ads','Chat'];
/* lugar de cada um */
const SAIDA={vendas:[[15.4,4.7],[15.4,6.4]],atend:[[9.5,4.7],[9.5,6.4]],oper:[[13.75,11.5],[13,11.4],[13,6.4]]},VAGA=[.5,4.9,9.3,13.7],LUGAR_REU=[['mesa',[5.5,6.4],[5.5,5],[4.41,5],[4.41,4.3]],['para2',[5.5,6.4],[5.55,3.6]],['para2',[5.5,6.4],[5.5,5],[1.2,5],[1.2,3.2]],['para2',[5.5,6.4],[5.6,2.5]]],EM_PE={};
const comp=p=>p.slice(1).reduce((s,q,i)=>s+Math.hypot(q[0]-p[i][0],q[1]-p[i][1]),0);
function rota(a,b){const x=SAIDA[a].slice(),y=SAIDA[b].slice(),ig=(p,q)=>p&&q&&p[0]===q[0]&&p[1]===q[1];while(x.length>1&&y.length>1&&ig(x.at(-1),y.at(-1))&&x.at(-2)[1]===y.at(-2)[1]){x.pop();y.pop()}return[POSTO[a],...x,...y.reverse()]}
function medidas(){const g2=TIME.equipe.length>0;H=g2?18:13;OX=g2?592:432;VW=g2?1184:1040;VH=g2?736:660;cv.width=VW*2;cv.height=VH*2;tela.imageSmoothingEnabled=false;tela.scale(2,2);palco.style.aspectRatio=VW+'/'+VH;palco.style.minWidth=g2?'1020px':'';document.body.style.setProperty('--asp',VW/VH);
 base=null;itens.forEach(o=>{o.img=o.con=null});palco.querySelectorAll('button').forEach(b=>b._p&&pos(b,...b._p))}
function criaNo(id){const o=G[id];nos[id]=no(o.nome,SITUACAO[id]||'em treinamento',[botao('sino','Avisos de '+o.nome,()=>abrir(id,'avisos'),novos(o).length),botao('chat','Conversar com '+o.nome,()=>abrir(id,'conversa'))],COR[id])}
function admite(f){const S=SETOR[f.setor],id=f.id,x=VAGA[f.vaga],n0=itens.length;
 COR[id]=f.cor;PESSOAS[id]={roupa:tom(f.cor,.86),pele:f.pele,cabelo:f.cabelo,calca:'#262b38',det:f.jeito};for(const k in cache)if(k.startsWith(id))delete cache[k];
 G[id]={nome:f.nome,cargo:f.cargo,faz:f.faz,av:[],q:[],setor:f.setor,novo:1};SITUACAO[id]='Em treinamento';DESDE[id]=f.em;
 POSTO[id]=[x+2.05,16.55];SAIDA[id]=[[x+3.8,16.6],[x+3.8,13.4],[13,13.4],[13,6.4]];const l=LUGAR_REU[f.vaga];RUMO[id]=[POSTO[id],...SAIDA[id],...l.slice(1)];EM_PE[id]=l[0]==='para2';
 // mesa, cadeira e um canto do setor
 mesa(x+.8,14.9,['#c9a579','#e8e4da','#b98b62','#d9c3a0'][f.vaga],true);cadeira(x+1.75,16.25,f.cor);encosto(x+1.75,16.25,f.cor);mimo(x+.8,14.9);
 const cx0=x+.1,cy0=14.1,px=(d,...a)=>cx(cx0+a[0],cy0+a[1],a[2],a[3],a[4],a[5],a[6]||0);
 obj(cx0+cy0+.6,()=>{sombra(cx0,cy0,.7,.7);if(f.setor==='compras'){caixaSapato(cx0,cy0,0,'#c9a579');caixaSapato(cx0+.05,cy0+.03,11,'#d9b98f');caixaSapato(cx0,cy0,22,'#b8956b')}
  else if(f.setor==='ads'){px(0,.28,.28,.12,.12,18,'#2f323c');px(0,0,.25,.75,.14,30,'#1b1d25',18);[8,13,10,19].forEach((h,i)=>poly([P(cx0+.1+i*.15,cy0+.4,22),P(cx0+.2+i*.15,cy0+.4,22),P(cx0+.2+i*.15,cy0+.4,22+h),P(cx0+.1+i*.15,cy0+.4,22+h)],i===3?f.cor:'#4a5a80'))}
  else if(f.setor==='fin'){px(0,0,0,.65,.65,24,'#4b515e');px(0,.1,.1,.45,.45,3,'#5cd08a',24);const [a,b]=P(cx0+.32,cy0+.66,12);g.fillStyle='#e8c26a';g.beginPath();g.arc(a,b,3.4,0,7);g.fill()}
  else if(f.setor==='conteudo'){for(const [a,b] of [[.1,.5],[.5,.5],[.3,.1]])px(0,a,b,.06,.06,26,'#2f323c');px(0,.12,.2,.4,.3,13,'#22242c',26);const [a,b]=P(cx0+.32,cy0+.51,32);g.fillStyle='#a9c4ff';g.beginPath();g.arc(a,b,4,0,7);g.fill();g.fillStyle='#0b1730';g.beginPath();g.arc(a,b,2,0,7);g.fill()}
  else{px(0,0,0,.6,.6,16,'#6b452a');px(0,.12,.12,.34,.34,6,f.cor,16)}});
 planta(x+.1,17.1,f.vaga%2?'espada':'folha');
 itens.slice(n0).forEach(o=>o.dono=id);criaNo(id)}
function sai(id){for(let i=itens.length;i--;)if(itens[i].dono===id)itens.splice(i,1);nos[id].e.remove();for(const o of [nos,G,COR,PESSOAS,POSTO,SAIDA,RUMO,EM_PE,SITUACAO,DESDE])delete o[id]}
async function demite(id){const r=await SB.from('esc_funcionarios').update({desligado_em:new Date().toISOString()}).eq('id',id).select('id');if(r.error||!r.data.length)return false;sai(id);TIME.equipe=TIME.equipe.filter(f=>f.id!==id);aposMudanca();return true}
function aposMudanca(){medidas();chaveP='';atual(0,1);montaFalas();contar();if(calmo)quadro(0)}
let chegada=null;
function contratar(id){const ed=id&&TIME.equipe.find(f=>f.id===id),livre=[0,1,2,3].find(v=>!TIME.equipe.some(f=>f.vaga===v));d.className='ficha';d.style.setProperty('--c','#fff');d.onpaste=d.ondrop=d.ondragover=null;
 if(!ed&&livre===undefined){d.innerHTML='<header class="fcab"><span class="bola g">'+ic('robo')+'</span><div><h2>Andar cheio</h2></div><button class="x" aria-label="Fechar">✕</button></header><div class="fcorpo"><div class="fsai"><section class="vz"><b>As 4 vagas estão ocupadas</b><small>Desligue alguém na aba Ficha para abrir espaço.</small></section></div></div>';d.querySelector('.x').onclick=()=>d.close();d.open||d.showModal();return}
 const de=k=>{const S=SETOR[k];return{setor:k,nome:k==='outro'?'':S.n,cargo:S.cargo,faz:S.faz,cor:S.cor,tarefas:S.tarefas.map(t=>t.slice()),acesso:S.acesso.slice()}};
 const f=ed?JSON.parse(JSON.stringify(ed)):{...de('compras'),pele:PELES[1],cabelo:CABELOS[1],jeito:'gola'};
 d.innerHTML='<header class="gcab"><canvas></canvas><div><h2></h2><b></b><small></small></div><button class="x" aria-label="Fechar">✕</button></header><div class="fcorpo"><div class="fsai"></div></div><footer></footer>';const c=d.querySelector('.fsai'),pe=d.querySelector('footer');d.querySelector('.x').onclick=()=>d.close();
 const ver=()=>{COR._=f.cor;PESSOAS._={roupa:tom(f.cor,.86),pele:f.pele,cabelo:f.cabelo,calca:'#262b38',det:f.jeito};d.style.setProperty('--c',f.cor);retrato(d.querySelector('.gcab canvas'),'_');d.querySelector('.gcab h2').textContent=f.nome||'Sem nome';d.querySelector('.gcab b').textContent=f.cargo;d.querySelector('.gcab small').textContent=f.faz;delete COR._;delete PESSOAS._};
 const tela=()=>{c.innerHTML='';c.classList.add('ja');
  if(!ed){const s=el('<section class="qd"><h4>'+ic('loja')+'Setor</h4><div class="quem">'+Object.entries(SETOR).map(([k,S])=>'<button class="st" data-k="'+k+'" aria-pressed="'+(k===f.setor)+'" style="--k:'+S.cor+'">'+bola(S.i,S.cor)+S.n+'</button>').join('')+'</div></section>');s.querySelectorAll('button').forEach(b=>b.onclick=()=>{Object.assign(f,de(b.dataset.k));tela()});c.append(s)}
  const n=el('<section class="qd cad"><h4>'+ic('nota')+'Crachá</h4><label>Nome<input maxlength="14" data-c="nome"></label><label>Cargo<input maxlength="28" data-c="cargo"></label><label>O que cuida<input maxlength="44" data-c="faz"></label><p class="erro" role="alert"></p></section>');n.querySelectorAll('input').forEach(i=>{i.value=f[i.dataset.c];i.oninput=()=>{f[i.dataset.c]=limpo(i.value,+i.maxLength);ver()}});c.append(n);
  const am=(t,k,l)=>'<div class="am"><span>'+t+'</span>'+l.map(v=>'<button data-k="'+k+'" data-v="'+v+'" style="--k:'+v+'" aria-label="'+t+'" aria-pressed="'+(f[k]===v)+'"></button>').join('')+'</div>',a=el('<section class="qd"><h4>'+ic('robo')+'Aparência</h4>'+am('Pele','pele',PELES)+am('Cabelo','cabelo',CABELOS)+am('Cor','cor',CORES)+'<div class="sug">'+JEITOS.map(([k,t])=>'<button data-k="jeito" data-v="'+k+'" aria-pressed="'+(f.jeito===k)+'">'+t+'</button>').join('')+'</div></section>');a.querySelectorAll('button').forEach(b=>b.onclick=()=>{f[b.dataset.k]=b.dataset.v;a.querySelectorAll('[data-k='+b.dataset.k+']').forEach(x=>x.setAttribute('aria-pressed',x===b));ver()});c.append(a);
  const t=el('<section class="qd"><h4>'+ic('cofre')+'O que vai fazer</h4><div></div><div class="add"><input aria-label="Nova função" maxlength="44" placeholder="Ex.: conferir a grade toda segunda"><button class="b1" aria-label="Adicionar função">'+ic('ok')+'</button></div><p class="fino">O que mexe em dinheiro ou no anúncio trava sozinho: sempre com o seu sim.</p></section>'),lt=t.querySelector('div'),pinta=()=>{lt.innerHTML='';f.tarefas.forEach((x,i)=>{const l=el('<div class="it">'+bola(x[2]?'cofre':'ok',x[2]?'#f2b544':'#5cd08a')+'<span><b></b><small>'+(x[2]?'Sempre com o seu sim':x[1]?'Começa sugerindo':'Começa avisando')+'</small></span><button class="lk" aria-label="Tirar função">'+ic('cancela')+'</button></div>');l.querySelector('b').textContent=x[0];l.querySelector('button').onclick=()=>{f.tarefas.splice(i,1);pinta()};lt.append(l)})},mais=()=>{const i=t.querySelector('input'),v=limpo(i.value,44);if(!v)return i.focus();f.tarefas.push(MEXE.test(v)?[v,0,1]:[v,0]);i.value='';pinta()};t.querySelector('.add button').onclick=mais;t.querySelector('input').onkeydown=e=>e.key==='Enter'&&mais();pinta();c.append(t);
  const ac=el('<section class="qd"><h4>'+ic('saude')+'O que pode ver</h4><div class="sug">'+DADOS.map(x=>'<button aria-pressed="'+f.acesso.includes(x)+'">'+x+'</button>').join('')+'</div></section>');ac.querySelectorAll('button').forEach(b=>b.onclick=()=>{const x=b.textContent,on=!f.acesso.includes(x);f.acesso=on?[...f.acesso,x]:f.acesso.filter(y=>y!==x);b.setAttribute('aria-pressed',on)});c.append(ac);ver()};tela();
 const ok=el('<button class="b1">'+ic(ed?'ok':'robo')+(ed?'Salvar':'Contratar')+'</button>');pe.append(ok);ok.onclick=async()=>{const er=c.querySelector('.erro'),nm=f.nome.trim();const repete=EQ().some(k=>k!==id&&G[k].nome.toLowerCase()===nm.toLowerCase())||/^(paulo|lucas)$/i.test(nm);if(!nm||repete){er.textContent=nm?'Já existe alguém com esse nome.':'Dê um nome para ele.';er.scrollIntoView({block:'center'});return}
  f.nome=nm;ok.disabled=true;if(!ed){f.id='f'+Date.now().toString(36);f.vaga=livre;f.em=Date.now()}
  if(!await gravaFunc(f,!ed)){ok.disabled=false;er.textContent='Não consegui salvar. Tente de novo.';er.scrollIntoView({block:'center'});return}
  if(ed){const j=TIME.equipe.indexOf(ed);sai(id);TIME.equipe[j]=f;admite(f);aposMudanca();return abrir(id,'ficha')}
  TIME.equipe.push(f);admite(f);aposMudanca();d.close();if(!calmo)chegada={id:f.id,t:performance.now()};const r=document.getElementById('rola');r.scrollTo({left:P(...POSTO[f.id])[0]/VW*r.scrollWidth-r.clientWidth/2,behavior:calmo?'auto':'smooth'})};
 d.open||d.showModal();d.querySelector('.x').blur()}
const btc=document.createElement('button');btc.className='mostra contrata';btc.innerHTML=ic('robo')+'Contratar';btc.onclick=()=>contratar();document.getElementById('moldura').append(btc);
/* reunião: cada um traz o seu assunto */
// pedidos nossos com prazo: os já vencidos e os que vencem hoje
function prazosNossos(){const hoje=x=>new Date(x).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),P=E.operacao.nossos.filter(x=>x.prazo),agora=Date.now();return{venc:P.filter(x=>Date.parse(x.prazo)<agora),hj:P.filter(x=>Date.parse(x.prazo)>=agora&&hoje(x.prazo)===E.hoje)}}
function montaFalas(){const F=[],v=G.vendas.av,pr=v.filter(a=>a.tipo==='promocao_acabando'),np=pr.reduce((a,x)=>a+x.n,0),vi=v.filter(a=>a.tipo==='visitas_caindo'),x=N.hoje||N.dias.at(-1),l7=N.dias.slice(-7).map(q=>q.f);
 const an=(E.sugestoes||[]).find(s=>s.status==='aberta'&&s.tipo==='analise');if(an)F.push(['vendas',an.titulo.replace(/[<>&]/g,'')+'. Os números estão na ata.',['!','achado',l7]]);
 if(x)F.push(['vendas',(N.hoje?'Hoje já faturamos ':'Em '+brD2(x.d)+' faturamos ')+rs(x.f)+'.',[String(x.p),x.p===1?'pedido':'pedidos',l7]]);
 if(np)F.push(['vendas',plural(np,'anúncio perde','anúncios perdem')+' o desconto. O primeiro em '+pr.map(a=>a).sort((a,b)=>a.fim<b.fim?-1:1)[0].prazo+'.',[String(np),'descontos',pr.map(a=>a.n)]]);else if(vi.length)F.push(['vendas','Tem anúncio perdendo visitas em '+plural(vi[0].lojas,'loja','lojas')+'. Está nos meus avisos.',[String(vi[0].lojas),'lojas',[]]]);
 const P=prazosNossos();if(P.hj.length||P.venc.length)F.push(['oper',(P.hj.length?plural(P.hj.length,'pedido nosso sai','pedidos nossos saem')+' hoje até '+quando(P.hj[0].prazo).slice(6)+'.':'')+(P.venc.length?' '+plural(P.venc.length,'já está atrasado','já estão atrasados')+'.':''),[String(P.hj.length+P.venc.length),'com prazo',[]]]);else F.push(['oper',N.nossos?'Temos '+plural(N.pend,'pedido pendente','pedidos pendentes')+': '+N.nossos+' nossos e '+N.fab+' com a fábrica.':'Nossos pedidos já saíram todos.',[String(N.nossos),'para embalar',[]]]);{const q=E.operacao.fabrica;F.push(['oper',E.problemas.length?E.problemas[0].titulo.replace(/[<>&]/g,'')+'. Precisa olhar.':+q.antes?'A fábrica ainda não mandou '+plural(+q.antes,'pedido','pedidos')+' de outros dias.':E.operacao.etiquetas.length?'As etiquetas de hoje foram todas ligadas aos pedidos.':'A fábrica não deve nenhum pedido de outros dias.',[String(+q.hoje+ +q.antes),'na fábrica',[]]])}
 if(+E.cancelados.pares)F.push(['oper',plural(+E.cancelados.pares,'par cancelado','pares cancelados')+' para abater com a fábrica.',[String(E.cancelados.pares),'para abater',[]]]);
 const ch=(E.chats||[]).length;if(+E.devolucoes.vence24||ch)F.push(['atend',(+E.devolucoes.vence24?plural(+E.devolucoes.vence24,'devolução vence','devoluções vencem')+' em 24 horas. ':'')+(ch?plural(ch,'conversa espera','conversas esperam')+' vocês.':''),[String(+E.devolucoes.vence24+ch),'para hoje',[]]]);
 F.push(['atend',E.devolucoes.prazo7?plural(+E.devolucoes.prazo7,'devolução vence','devoluções vencem')+' nos próximos 7 dias.':'Nenhuma devolução vence nos próximos 7 dias.',[String(E.devolucoes.prazo7),'com prazo',E.devolucoes.abertas.map(q=>q[1]+q[2])]]);
 if(N.errado&&N.errado.n>=20)F.push(['atend',N.errado.n+' devoluções da '+N.errado.loja+', em 30 dias, foram por item errado.',[String(N.errado.n),'item errado',[]]]);
 for(const k of EQ().filter(k=>G[k].novo))F.push([k,'Estou em treinamento, aprendendo o serviço.',['Oi','em treinamento',[]]]);
 FALAS=F;IDA=Math.max(8000,...Object.values(RUMO).map(p=>comp(p)/3.1*1000));FIM=IDA+CADA*FALAS.length}

function reunir(){if(calmo||!EQ().some(id=>pres.on[id]==='posto'))return ficha('relatorio');acao=visita=troca=null;guarda.poe('esc-reuniao',HOJE);reuniao=performance.now();const q=document.getElementById('rola');q.scrollTo({left:q.scrollWidth*.4-q.clientWidth/2,behavior:'smooth'})}
let visita=null;
function cena(t){const s={};
  if(reuniao!==null){const c=t-reuniao;
    if(c<FIM+IDA){for(const id in RUMO){if(pres.on[id]==='ferias')continue;const andando=c<IDA||c>FIM,f=c<IDA?c/IDA:c>FIM?1-(c-FIM)/IDA:1;s[id]={p:trajeto(RUMO[id],f),modo:andando?'anda':EM_PE[id]?'pe2':'mesa'}}
      if(c>=IDA&&c<=FIM){const [q,txt]=FALAS[Math.min(FALAS.length-1,Math.floor((c-IDA)/CADA))];s[q].fala=txt}return s}
    reuniao=null;inicio=t}
  for(const id in POSTO){const o=pres.on[id];s[id]=o==='casa'||o==='almoco'||o==='ferias'?{p:POSTO[id],modo:'casa'}:{p:POSTO[id],modo:'posto'}}
  if(emCasa){if(t-emCasa.t<4500&&s[emCasa.id])s[emCasa.id].fala=emCasa.fala;else emCasa=null}
  if(chegada){const c=t-chegada.t,a=s[chegada.id];if(!a){chegada=null;return s}const cam=[[17.6,6.4],...SAIDA[chegada.id].slice().reverse(),POSTO[chegada.id]],V=comp(cam)/2.9*1000;if(c<V){a.p=trajeto(cam,c/V);a.modo='anda'}else if(c<V+4200){a.modo='posto';a.p=POSTO[chegada.id];a.fala='Cheguei! Por onde eu começo?'}else{const q=chegada.id;chegada=null;if(pres.on[q]==='casa'){troca={tipo:'sai',t,ids:[q]}}}inicio=t;return s}
  if(entrega){const e=entrega,c=t-e.t;if(!s[e.de]||!s[e.para]){entrega=null;return s}const cam=rota(e.de,e.para),a=s[e.de],V=comp(cam)/2.7*1000,F=2800;
    if(c<V){a.p=trajeto(cam,c/V);a.modo='anda';a.papel=1}else if(c<V+F){a.p=cam.at(-1);a.modo='chega';a.papel=c<V+900;a.fala=e.fala}else if(c<V*2+F){a.p=trajeto(cam,1-(c-V-F)/V);a.modo='anda';if(c<V+F+2200)s[e.para].fala='Pode deixar.'}else entrega=null;
    inicio=t;return s}
  if(troca){naTroca(s,t);return s}
  if(festejo||calmo)return s;
  if(acao){naAcao(s,t);return s}
  proxAcao=proxAcao||acaso(1,2.5);proxVisita=proxVisita||acaso(2,5);
  if(!visita&&!d.open&&silencio<Date.now()&&t>proxVisita){proxVisita=acaso(5,9);const v=podeVisitar();if(v){visita={...v,quem:EU,t};if(typeof manda==='function')manda('visita',{id:v.id,x:v.x,quem:EU})}}
  if(visita){const id=visita.id,a=s[id],c=t-visita.t;if(!a||a.modo!=='posto'){visita=null;return s}const cam=[POSTO[id],...SAIDA[id],...(visita.quem==='paulo'?[[5.1,6.4],[5.1,8.8],[4.9,11]]:[[11.2,6.4],[11.2,8.8],[11.1,11]])],V=comp(cam)/2.9*1000;
    if(c<V){a.p=trajeto(cam,c/V);a.modo='anda'}else if(c<V+5000){a.p=cam.at(-1);a.modo='para';a.fala=visita.x.fala}else if(c<V*2+5000){a.p=trajeto(cam,1-(c-V-5000)/V);a.modo='anda'}else{visita=null;proxAcao=acaso(3,7)}}
  else if(t>proxAcao&&!d.open&&pres.fase!=='almoco'){proxAcao=acaso(3,7);novaAcao(t)}
  return s}
function climaReuniao(t){if(clima<=.01)return;const [a,b]=P(3.31,2.98,24),n=Math.max(0,Math.min(FALAS.length-1,Math.floor((t-reuniao-IDA)/CADA))),cor=COR[FALAS[n][0]]||'#fff',q=Math.min(1,((t-reuniao-IDA)%CADA)/500);
  g.save();g.translate(a,b);g.scale(1,.66);let l=g.createRadialGradient(0,0,70,0,0,330);l.addColorStop(0,'rgba(5,4,12,0)');l.addColorStop(.42,'rgba(5,4,12,'+.5*clima+')');l.addColorStop(1,'rgba(5,4,12,'+.72*clima+')');g.fillStyle=l;g.fillRect(-1200,-900,2400,2200);g.restore();
  g.save();g.globalAlpha=clima;l=g.createLinearGradient(0,b-230,0,b+20);l.addColorStop(0,'rgba(255,214,150,0)');l.addColorStop(.7,'rgba(255,214,150,.17)');l.addColorStop(1,'rgba(255,214,150,0)');g.fillStyle=l;g.beginPath();g.moveTo(a-16,b-230);g.lineTo(a+16,b-230);g.lineTo(a+92,b+14);g.lineTo(a-92,b+14);g.fill();
  // projeção
  const w=92*clima,h=50,x=a+150-w/2,y=b-88-h/2;l=g.createLinearGradient(a,b,x,y+h);l.addColorStop(0,cor+'88');l.addColorStop(1,cor+'18');g.fillStyle=l;g.beginPath();g.moveTo(a,b-6);g.lineTo(a+6,b);g.lineTo(x+w,y+h);g.lineTo(x,y);g.fill();
  g.fillStyle='rgba(10,20,44,.92)';g.beginPath();g.roundRect(x,y,w,h,5);g.fill();g.strokeStyle=cor;g.lineWidth=1.2;g.stroke();g.beginPath();g.rect(x,y,w,h);g.clip();g.globalAlpha=clima*q;
  g.fillStyle=cor;g.font='600 17px "Plus Jakarta Sans",sans-serif';g.fillText(FALAS[n][2][0],x+8,y+22);g.fillStyle='#fff';g.font='500 7px "Plus Jakarta Sans",sans-serif';g.fillText(FALAS[n][2][1],x+8,y+41);const m=Math.max(...FALAS[n][2][2]);FALAS[n][2][2].forEach((v,i)=>{const k=v/m*20*Math.min(1,q*1.6-i*.12);if(k>0){g.fillStyle=i===FALAS[n][2][2].length-1?cor:cor+'88';g.fillRect(x+w-30+i*4.6,y+30-k,3.4,k)}});
  g.fillStyle=cor+'33';g.fillRect(x,y+(t/18)%h,w,1.5);g.restore();
  for(let i=0;i<10;i++){const k=((t/1600+i*.1)%1);g.globalAlpha=clima*(1-k)*.8;g.fillStyle=cor;g.fillRect(a+Math.sin(i*2.4+t/900)*26*(1-k*.4),b-k*30,1.4,1.4)}g.globalAlpha=1}
const antes={};
function desenha(id,a,t){const passo=1+Math.floor(t/170)%2,[x,y]=a.p;
  if(a.modo==='casa')return;
  if(a.modo==='posto'){const pula=festejo&&!calmo?Math.abs(Math.sin(t/170+x))*9:0,e=festejo?1:a.estica||0;gente(x,y,22+pula,id,'costas',!e&&!calmo?1+Math.floor(t/220)%2:0);if(e>0){const [u,v]=P(x,y,22+pula),o=PESSOAS[id],h=24*e;for(const q of [-19,13]){g.fillStyle='#0d0d12';g.fillRect(u+q,v-24-h,8,h+2);g.fillStyle=o.roupa;g.fillRect(u+q+2,v-22-h,4,h);g.fillStyle=o.pele;g.fillRect(u+q+2,v-22-h,4,4)}}return}
  if(a.modo==='fica'){gente(x,y,0,id,a.pose,0);const [u,v]=P(x,y);if(a.usa==='planta'){g.fillStyle='#0d0d12';g.fillRect(u-26,v-36,14,11);g.fillRect(u-34,v-38,10,4);g.fillStyle='#6e9bff';g.fillRect(u-24,v-34,10,7);g.fillRect(u-32,v-37,8,2);g.fillStyle='#bfe2fb';for(let i=0;i<4;i++)g.fillRect(u-34-(i%2)*3,v-33+((t/14+i*9)%26),2,3)}if(a.usa==='cafe'&&a.q>900){const [p,q]=P(.46,2.74,30);g.fillStyle='#6b3f22';g.fillRect(p-1,q-3,2,7);for(let i=0;i<3;i++){const k=(t/1300+i/3)%1;g.globalAlpha=.6*(1-k);g.fillStyle='#fff';g.fillRect(p+Math.sin(k*6+i)*3,q-8-k*16,2.5,2.5)}g.globalAlpha=1}return}
  if(a.modo==='pe2')return gente(x,y,0,id,'pe',0);
  if(a.modo==='mesa')return gente(x,y,19,id,y<3?'sentado':'costas',0);
  const v=antes[id]||[x,y,'pe'],sobe=x+y-v[0]-v[1],pose=a.modo==='para'?'tras':sobe<-.002?'tras':sobe>.002?'pe':v[2];antes[id]=[x,y,pose];
  gente(x,y,0,id,pose,a.modo==='anda'?passo:0);if(a.xic){const [u,v]=P(x,y,22);g.fillStyle='#0d0d12';g.fillRect(u+7,v-5,11,10);g.fillStyle='#fffdf6';g.fillRect(u+9,v-3,7,6);g.fillStyle='#6b3f22';g.fillRect(u+9,v-3,7,2)}if(a.papel&&pose==='pe'){const [u,v]=P(x,y,24);g.fillStyle='#0d0d12';g.fillRect(u-9,v-7,18,14);g.fillStyle='#fffdf6';g.fillRect(u-7,v-5,14,10);g.fillStyle='#6e9bff';g.fillRect(u-5,v-3,7,2);g.fillStyle='#b8b2a4';g.fillRect(u-5,v+1,10,1.5)}}
let base=null,ultimo=0;
function cenarioParado(h){const id=Math.floor(h*12)+'-'+LOGO.complete+VERT.complete;if(base?.id===id)return base.c;const c=folha(VW*2,VH*2),m=c.getContext('2d');m.scale(2,2);m.imageSmoothingEnabled=false;noutra(m,fundo);base={id,c};return c}
let relog=0;
function quadro(t){if(!calmo)requestAnimationFrame(quadro);if(t-ultimo<30&&!calmo)return;ultimo=t;if(calmo||t-relog>1000){relog=t;atual(t)}
  const hh=hora();document.getElementById('hr').textContent=String(Math.floor(hh)).padStart(2,'0')+':'+String(Math.floor((hh%1)*60+.01)).padStart(2,'0');
  g.clearRect(0,0,VW,VH);const s=cena(t);fora=reuniao!==null;t=t||performance.now();{const c=t-reuniao;clima=fora?macio(Math.min((c-IDA)/900,(FIM-c)/900)):0}pula.hidden=!fora;
  g.drawImage(cenarioParado(hh),0,0,VW,VH);janela(0,.8,10.3,1,24,92);janela(1,7.9,4.5,-1,28,86);if(H>13)janela(1,13.2,4.5,-1,28,86);
  quadrinhos();if(pres.festa)varal(pres.festa[0],t);
  MARCOS.forEach((m,i)=>{if(foco==='placa'+i||revela){const x=PLACA.x[i],q=[P(x,0,PLACA.z),P(x+PLACA.L,0,PLACA.z),P(x+PLACA.L,0,PLACA.z+PLACA.alto),P(x,0,PLACA.z+PLACA.alto)];g.beginPath();q.forEach((p,k)=>k?g.lineTo(...p):g.moveTo(...p));g.closePath();g.strokeStyle='#fff';g.lineWidth=2.4;g.lineJoin='round';g.stroke();g.lineWidth=1}});
  const l=itens.slice();for(const id in s){const a=s[id];if(a.modo==='posto'&&(id==='paulo'||id==='lucas'))continue;l.push({k:a.p[0]+a.p[1]+(a.modo==='posto'?.15:.3),f:t=>desenha(id,a,t),vivo:true})}
  l.sort((a,b)=>a.k-b.k).forEach(o=>pinta(o,t));penumbra();confete(t);if(fora)climaReuniao(t);
  for(const id in nos){const a=s[id],n=nos[id],sent=a.modo==='posto'||a.modo==='mesa';pos(n.e,a.p[0],a.p[1],0);n.e.classList.toggle('casa',a.modo==='casa');n.e.classList.toggle('dir',a.modo==='para');n.e.classList.toggle('baixo',a.modo==='pe2'&&a.p[0]>5);n.f.style.bottom=(sent?78:80)/VH*palco.clientHeight+'px';
    if(!a)continue;n.diz(a.fala,COR[id],()=>abrir(id,'avisos'));n.e.querySelector('.pil').style.display=fora||a.modo==='fica'?'none':'';if(fora)n.e.classList.remove('aberto');
    const o=pres.on[id],ac=acao?.id===id?{cafe:'pegando um café',planta:'regando a planta',janela:'olhando a cidade',estica:'esticando os braços',papo:'conversando'}[acao.tipo]:'';
    n.estado(a.modo==='casa'?(o==='almoco'?'almoçando em casa':'em casa'):ac||(a.modo==='para'?'esperando você':a.modo!=='posto'?'a caminho':o==='extra'?'fazendo hora extra':{vendas:'analisando as lojas',atend:'de olho nas devoluções',oper:'acompanhando os envios'}[id]||'em treinamento'),a.modo==='para'?'r':a.modo==='casa'?'':o==='extra'?'a':id==='vendas'?'g':'a')}}
document.fonts?.load('600 12px "Plus Jakarta Sans"').then(()=>{base=null;itens.forEach(o=>{o.img=o.con=null})});
