/* ---------- vagas: o sócio na frente do próprio notebook, num site de vagas. Tudo fica em esc_vagas, igual para os dois ---------- */
const VAGAS=((icone,ponto)=>{ // ic e P do escritório; aqui dentro esses nomes são outros
const {P,T,rosto,sorteia}=GENTE,D=GENTE.D,nomeT=GENTE.nome,ic=n=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+D[n]+'</svg>',tag=(i,t,k)=>'<span class="tag" style="--k:'+k+'">'+ic(i)+t+'</span>';
let raiz=null;const $=s=>raiz.querySelector(s);
/* vagas: os setores que já existem no Contratar do escritório */
const V={
ads:{n:'Assistente de Ads',i:'grafico',k:'#ff8fab',s:'Gasto, retorno e campanhas',f:['Avisar campanha que piorou','Sugerir orçamento por loja','Mudar ou pausar campanha, com o sim dos sócios'],e:'gestão de tráfego em loja de moda'},
compras:{n:'Assistente de Compras',i:'caixa',k:'#c98bff',s:'Reposição, grade e fornecedores',f:['Avisar numeração acabando','Montar pedido de reposição','Fechar compra, com o sim dos sócios'],e:'compras em atacado de calçados'},
fin:{n:'Assistente Financeiro',i:'cofre',k:'#4dd0c8',s:'Contas, caixa e lucro',f:['Lembrar conta a vencer','Fechar o resultado do mês','Pagar conta, com o sim dos sócios'],e:'financeiro de loja online'},
conteudo:{n:'Assistente de Anúncios',i:'papel',k:'#ff9f68',s:'Foto, título e descrição',f:['Apontar anúncio fraco','Escrever título e descrição','Publicar mudança, com o sim dos sócios'],e:'anúncios de marketplace'},
outro:{n:'Assistente geral',i:'pessoa',k:'#b5d95b',s:'O que vocês definirem',f:['Avisar quando algo mudar','O resto vocês escrevem na contratação'],e:'rotina administrativa'}};
const PERG=['Como você decide?','E se der errado?','O que faria primeiro?'];

const BASE=k=>SETOR[k].tarefas.map(t=>t[0]),MESAS=4,DESVIO=Date.parse(E.agora)-Date.now()||0;
let L={},vaga='ads',tela=1,sel={},dita=-1,vistos={},desligando=false,erro='',ocupado=false,rasc={},estreia=null;
for(const k in V)L[k]={ps:0,C:[],fora:[],extra:[]};
const donoDe=k=>{const f=E.funcionarios.find(x=>!x.fixo&&x.setor===k);return f?doBanco(f):null},donos=()=>E.funcionarios.filter(x=>!x.fixo).length;
// o que veio do banco vira texto seguro antes de ir para a tela
const limpa=c=>{const o={};for(const k in c)o[k]=typeof c[k]==='string'?seg(c[k]):c[k];o.cru=c.n;return P[o.e]&&T[o.t]?o:null};
async function le(){const r=await SB.from('esc_vagas').select('setor,publicada_em,candidatos,dispensados,tarefas');if(r.error||!Array.isArray(r.data))return false;
 for(const v of r.data)if(L[v.setor])L[v.setor]={ps:v.publicada_em?Date.parse(v.publicada_em):0,C:(v.candidatos||[]).map(limpa).filter(Boolean),fora:v.dispensados||[],extra:v.tarefas||[]};
 if(raiz)mostra();avisa();return true}
const chegados=k=>{const s=L[k];return s.ps?Math.max(0,Math.min(s.C.length,Math.floor((Date.now()+DESVIO-s.ps-1800)/1700)+1)):0};
/* o botão Contratar avisa quando há candidato que este sócio ainda não viu */
const lidas=()=>guarda.le('esc-vagas-vistas',{}),marca=k=>{const l=lidas(),v=L[k].ps+':'+chegados(k);if(L[k].ps&&l[k]!==v){l[k]=v;guarda.poe('esc-vagas-vistas',l);avisa()}};
function avisa(){const l=lidas(),n=Object.keys(V).reduce((a,k)=>{const [p,q]=String(l[k]||'').split(':');return a+(donoDe(k)?0:Math.max(0,chegados(k)-(+p===L[k].ps?+q||0:0)))},0);btc.innerHTML=icone('robo')+(n?plural(n,'candidato novo','candidatos novos'):'Contratar');btc.classList.toggle('novo',!!n)}
async function pede(fn,args,falha){if(ocupado)return null;ocupado=true;erro='';let r;try{r=await SB.rpc(fn,args)}catch{r={error:1}}ocupado=false;if(r.error||r.data?.ok===false){erro={preenchida:'Essa vaga já foi preenchida.',mesas:'As 4 mesas estão ocupadas.',candidato:'Essa pessoa não está mais disponível.'}[r.data?.motivo]||falha;if(r.data?.motivo)await Promise.all([le(),painel()]);mostra();return null}return r}
async function painel(){const r=await SB.rpc('esc_painel');if(!r.error)E.funcionarios=r.data.funcionarios}
const diz=()=>typeof manda==='function'&&manda('mudou');
function mostra(novo){if(!raiz)return;const s=L[vaga],f=donoDe(vaga);if(tela===2&&!s.ps&&!estreia)tela=1;$('#a1').setAttribute('aria-selected',tela===1);$('#a2').setAttribute('aria-selected',tela===2);$('#a2').disabled=!s.ps;
 $('#end').textContent='vagas / '+(tela===2?'candidatos / ':'')+V[vaga].n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ /g,'-');
 const onde=[tela,vaga,sel[vaga],f?.id].join();tela===1?telaVagas(f):telaCand(novo);if(onde!==mostra.onde)$('#det').scrollTop=0;mostra.onde=onde}
const vai=n=>{tela=n;desligando=false;erro='';estreia=null;$('.raiz').classList.remove('ver');mostra()};
function volta(){const b=document.createElement('button');b.className='volta';b.innerHTML=ic('volta')+'Voltar';b.onclick=()=>$('.raiz').classList.remove('ver');$('#det').prepend(b)}
function listaVagas(){const q=$('#lista');q.innerHTML='<div class="lt">Vagas da Sandstride</div>'+Object.entries(V).map(([k,v])=>{const s=L[k],n=chegados(k),f=donoDe(k),t=f?['ok','Preenchida']:s.ps?['n',n?plural(n,'candidato','candidatos'):'Divulgada']:['',''];return'<button class="li" data-k="'+k+'" aria-current="'+(k===vaga)+'"><span class="ico" style="--k:'+v.k+'">'+ic(v.i)+'</span><span><b>'+v.n+'</b><small>'+(f?seg(f.perfil?.n||f.nome):v.s)+'</small>'+(t[1]?'<span class="sit '+t[0]+'">'+t[1]+'</span>':'')+'</span></button>'}).join('');
 q.querySelectorAll('button').forEach(b=>b.onclick=()=>{vaga=b.dataset.k;dita=-1;desligando=false;erro='';$('.raiz').classList.add('ver');mostra()})}
function telaVagas(f){listaVagas();const x=V[vaga],s=L[vaga],d2=$('#det'),cheio=!f&&!s.ps&&donos()>=MESAS,p=f?.perfil,setor=vaga;
 d2.innerHTML='<div class="vaga"><div class="cv"><span class="ico" style="--k:'+x.k+'">'+ic(x.i)+'</span><div><h2>'+x.n+'</h2><span class="mut">Sandstride · Nova Serrana, MG · Presencial</span></div>'+(f||cheio?'':'<button class="b1" id="dv">'+(s.ps?'Ver candidatos':'Divulgar vaga')+'</button>')+'</div>'
 +(f?'<div class="dono"><canvas></canvas><div><b>'+seg(p?.n||f.nome)+'</b>'+(p?tag(P[p.e].i,nomeT(P[p.e],p),P[p.e].k):'')+'</div><button class="b2" id="dem">'+(desligando?'Confirmar desligamento':'Desligar')+'</button></div>':'')+'<p class="erro" role="alert">'+erro+'</p>'
 +'<div class="sec"><h3>O que vai fazer</h3><div id="tfs"></div><form class="add"><input id="nt" maxlength="44" autocomplete="off" aria-label="Nova tarefa" placeholder="Ex.: conferir a grade toda segunda"><button class="b2">Adicionar</button></form></div><div class="sec"><h3>Horário</h3><p class="mut">Segunda a sexta, das 8h às 17h, com reunião às 9h</p></div>'
 +(f?'<p class="mut" style="margin-top:20px">Vaga encerrada. Ela só reabre se '+seg(f.nome)+(p?.w?' for desligada.':' for desligado.')+'</p>':cheio?'<p class="mut" style="margin-top:20px">As 4 mesas estão ocupadas. Desligue alguém para abrir esta vaga.</p>':'')+'</div>';
 const base=BASE(vaga),lista=f?f.tarefas.map(t=>t[0]):[...base,...s.extra],grava=async l=>{ // com alguém na vaga, a tarefa é da pessoa; sem ninguém, é da vaga
   if(ocupado)return;ocupado=true;erro='';let ok;if(f){const vivo=TIME.equipe.find(q=>q.id===f.id),novo=l.map(t=>f.tarefas.find(q=>q[0]===t)||(MEXE.test(t)?[t,0,1]:[t,0]));ok=await gravaFunc({...f,tarefas:novo});if(ok){E.funcionarios.find(q=>q.id===f.id).funcoes=novo;if(vivo)vivo.tarefas=novo}}
   else{const e=l.filter(t=>!base.includes(t)),r=await SB.rpc('esc_tarefas_vaga',{p_setor:setor,p_tarefas:e});ok=!r.error;if(ok){L[setor].extra=e;diz()}}
   ocupado=false;if(!ok)erro='Não consegui salvar. Tente de novo.';mostra();return ok};
 const t=$('#tfs'),trava=f?new Set(f.tarefas.filter(q=>q[2]).map(q=>q[0])):new Set(SETOR[vaga].tarefas.filter(q=>q[2]).map(q=>q[0]));
 lista.forEach(q=>{const l=document.createElement('div');l.className='tf';l.innerHTML=ic('ok')+'<span></span>';const sp=l.querySelector('span');sp.textContent=q;if(trava.has(q)||!base.includes(q)&&MEXE.test(q)){const m=document.createElement('small');m.textContent='Sempre com o sim dos sócios';sp.append(m)}
  if(!base.includes(q)){const b=document.createElement('button');b.type='button';b.innerHTML=ic('fecha');b.setAttribute('aria-label','Tirar tarefa '+q);b.onclick=()=>grava(lista.filter(z=>z!==q));l.append(b)}t.append(l)});
 const nt=$('#nt');nt.value=rasc[vaga]||'';nt.oninput=()=>{rasc[setor]=nt.value};nt.form.onsubmit=async e=>{e.preventDefault();const v=limpo(nt.value,44).trim();if(!v)return nt.focus();if(!lista.some(q=>q.toLowerCase()===v.toLowerCase())&&!await grava([...lista,v]))return;rasc[setor]='';mostra();$('#nt')?.focus({preventScroll:true})};
 if(f){p?rosto(d2.querySelector('.dono canvas'),p):retrato(d2.querySelector('.dono canvas'),f.id);$('#dem').onclick=async()=>{if(!desligando){desligando=true;mostra();$('#dem').focus({preventScroll:true});return}if(ocupado)return;ocupado=true;const ok=await demite(f.id);ocupado=false;desligando=false;erro=ok?'':'Não consegui desligar. Tente de novo.';if(ok)estreiaFora(f.id);mostra()}}
 const dv=$('#dv');if(dv)dv.onclick=()=>s.ps?vai(2):divulga();volta()}
async function divulga(){const k=vaga,nomes=[...Object.values(L).flatMap(s=>s.C.map(c=>c.p)),...EQ().map(id=>G[id].nome)],b=raiz.activeElement;if(b)b.disabled=true;const r=await pede('esc_divulgar',{p_setor:k,p_candidatos:sorteia(nomes)},'Não consegui divulgar. Tente de novo.');if(!r)return;sel[k]=null;dita=-1;vistos[k]=0;await le();diz();vaga=k;vai(2)}
function telaCand(novo){if(estreia)return anuncio();const q=$('#lista'),x=V[vaga],s=L[vaga],n=chegados(vaga);marca(vaga);if(sel[vaga]==null&&n&&innerWidth>820)sel[vaga]=0;
 q.innerHTML='<div class="lt">'+x.n+'<small>'+(n?plural(n,'pessoa se candidatou','pessoas se candidataram'):'Vaga divulgada agora')+'</small></div>';
 s.C.slice(0,n).forEach((c,i)=>{const b=document.createElement('button'),e=P[c.e];b.className='li'+(i===novo?' entra':'')+(s.fora.includes(i)?' fora':'');b.setAttribute('aria-current',i===sel[vaga]);b.innerHTML='<canvas></canvas><span><b>'+c.n+'</b><small>'+c.idade+' anos · '+c.cid+'</small>'+tag(e.i,nomeT(e,c),e.k)+'</span>';rosto(b.querySelector('canvas'),c);b.onclick=()=>{sel[vaga]=i;dita=-1;erro='';$('.raiz').classList.add('ver');mostra()};q.append(b)});
 if(n<s.C.length)q.insertAdjacentHTML('beforeend','<div class="esp"><i></i>'+(n?'Pode chegar mais gente':'Esperando candidatos. Pode fechar, o botão Contratar avisa.')+'</div>');
 else if(s.fora.length>=s.C.length){const b=document.createElement('button');b.className='b2';b.style.margin='14px 20px 18px';b.textContent='Divulgar de novo';b.onclick=divulga;q.append(b)}
 if(novo===undefined||novo===sel[vaga]||sel[vaga]==null)perfil()}
function perfil(){const d=$('#det'),s=L[vaga],i0=sel[vaga];if(i0==null||!s.C[i0]){d.innerHTML='<div class="fim"><h2>A vaga está no ar</h2><p class="mut" style="margin-top:8px">Os perfis aparecem aqui assim que alguém se candidatar.</p></div>';volta();return}
 const c=s.C[i0],x=V[vaga],e=P[c.e],t=T[c.t],reg=(a,b,v)=>'<div class="reg"><span class="'+(v<42?'on':'')+'">'+a+'</span><div><i style="left:'+v+'%"></i></div><span class="'+(v>58?'on':'')+'">'+b+'</span></div>',li=(i,a,b)=>'<div class="dl">'+ic(i)+'<span><b>'+a+'</b>'+b+'</span></div>';
 d.innerHTML='<canvas class="capa"></canvas><div class="dt" style="--k:'+e.k+'"><div class="cab"><canvas class="foto"></canvas><div class="acoes"><button class="b2">'+(s.fora.includes(i0)?'Reconsiderar':'Dispensar')+'</button><button class="b1">Contratar</button></div></div><p class="erro" role="alert">'+erro+'</p><h2>'+c.n+'</h2><p class="sub">'+plural(c.anos,'ano','anos')+' em '+x.e+'</p><p class="mut">'+c.idade+' anos · '+c.cid+', MG</p><div class="tags">'+tag(e.i,nomeT(e,c),e.k)+tag(t.i,nomeT(t,c),'#d5d5d5')+'</div>'
 +'<div class="sec"><h3>Como trabalha</h3>'+li('mala','Na vaga',e.d[vaga])+'<div class="dois">'+li('mais','Ponto forte',e.forte)+li('alerta','Ponto fraco',e.fraco)+'</div><div style="margin-top:10px">'+reg('Cauteloso','Arriscado',c.r)+reg('Margem','Volume',c.f)+reg('Paciente','Rápido',c.v)+'</div></div>'
 +'<div class="sec"><h3>Entrevista</h3><div class="perg">'+PERG.map((q,i)=>'<button aria-pressed="'+(i===dita)+'">'+q+'</button>').join('')+'</div>'+(dita>=0?'<div class="fala"><canvas></canvas><p>'+e.q[dita]+t.x+'</p></div>':'')+'</div>'
 +'<div class="sec"><h3>Como pessoa</h3><div class="dois">'+li(t.i,'Jeito',t.a)+li('coracao','Gosta de',c.gosta)+li('nao','Não suporta',c.odeia)+li('estrela','Sonho',c.sonho)+'</div></div></div>';
 rosto(d.querySelector('.foto'),c);const f=d.querySelector('.fala canvas');if(f)rosto(f,c);capa(d.querySelector('.capa'),e.k,i0);
 d.querySelector('.acoes .b2').onclick=async()=>{const k=vaga;if(await pede('esc_dispensar',{p_setor:k,p_i:i0,p_sim:!s.fora.includes(i0)},'Não consegui salvar. Tente de novo.')){await le();diz()}};d.querySelector('.acoes .b1').onclick=()=>contrata(s.C[i0].cru);if(donos()>=MESAS){const b=d.querySelector('.acoes .b1');b.disabled=true;b.textContent='Sem mesa livre'}d.querySelectorAll('.perg button').forEach((b,i)=>b.onclick=()=>{dita=i;perfil();d.querySelectorAll('.perg button')[i].focus({preventScroll:true})});volta()}
function capa(cv,k,n){cv.width=190;cv.height=26;const g=cv.getContext('2d');g.fillStyle=tom(k,.3);g.fillRect(0,0,190,26);for(let i=0;i<30;i++){const a=5+((i*7+n*5)%15);g.fillStyle=tom(k,.38+(i%3)*.05);g.fillRect(i*7,26-a,6,a);g.fillStyle=tom(k,.85);for(let y=28-a;y<25;y+=3)if((i*3+y+n)%4<2)g.fillRect(i*7+1+(y%2)*2,y,1,1)}}
async function contrata(nome){const k=vaga,S=SETOR[k],fn=[...S.tarefas,...L[k].extra.map(t=>MEXE.test(t)?[t,0,1]:[t,0])],b=$('.acoes .b1');b.disabled=true;b.textContent='Contratando…';
 const r=await pede('esc_contratar',{p_setor:k,p_nome:nome,p_cargo:S.cargo,p_faz:S.faz,p_cor:S.cor,p_funcoes:fn,p_acesso:S.acesso},'Não consegui contratar. Tente de novo.');if(!r)return;
 const cr=r.data.funcionario,f=doBanco(cr);E.funcionarios.push(cr);TIME.equipe.push(f);admite(f);aposMudanca();L[k]={...L[k],ps:0,C:[],fora:[]};sel[k]=null;estreia=f;diz();avisa();mostra()}
const estreiaFora=id=>{if(estreia?.id===id)estreia=null;avisa()};
function anuncio(){listaVagas();const f=estreia,c=f.perfil,e=P[c.e],t=T[c.t];$('.raiz').classList.add('ver');$('#det').innerHTML='<div class="fim"><canvas></canvas><h2>'+f.nome+' começou na Sandstride</h2><p>'+seg(f.cargo)+'</p><div class="tags">'+tag(e.i,nomeT(e,c),e.k)+tag(t.i,nomeT(t,c),'#d5d5d5')+'</div><p class="mut">A vaga foi encerrada. Feche o notebook para ver '+(c.w?'ela':'ele')+' chegar.</p><button class="b1">Fechar o notebook</button></div>';rosto($('#det canvas'),c);$('#det .b1').onclick=()=>d.close();volta();$('.volta').onclick=()=>vai(1)}
/* a sala de quem abriu, vista da cadeira: parede, janela, tampo e as coisas da mesa */
const SALA={paulo:{al:'#2b3550',al2:'#4a5a86',parede:'#4a1f22',tapete:'#6b2a2e'},lucas:{al:'#8d8f96',al2:'#c9cbd2',parede:'#1c2a4a',tapete:'#2a3d6b'}};
function pintaSala(){const cv=$('#sala'),Z=4,w=Math.ceil(innerWidth/Z),h=Math.ceil(innerHeight/Z),g=cv.getContext('2d'),x=SALA[EU];cv.width=w;cv.height=h;cv.style.imageRendering='pixelated';const r=(a,b,c,d,k)=>{g.fillStyle=k;g.fillRect(Math.round(a),Math.round(b),Math.round(c),Math.round(d))};
 const m=h-34;r(0,0,w,m,x.parede);for(let i=0;i<w;i+=14)r(i,0,1,m,tom(x.parede,.86));r(0,m-6,w,6,tom(x.parede,.6));
 const nota=Math.min(1240,innerWidth-130)/Z,lado=(w-nota)/2;
 // janelas dos dois lados, com a cidade
 for(const s of [0,1]){const jw=Math.max(lado+16,30),jx=s?w-jw+6:-6;r(jx-2,8,jw+4,m-34,'#17110e');r(jx,10,jw,m-38,'#4f9be0');r(jx,10+(m-38)*.5,jw,(m-38)*.5,'#9ccdf3');for(let i=0;i<jw/7;i++){const a=(m-38)*(.25+((i*5+s*3)%7)/14);r(jx+i*7,m-28-a,6,a,['#5b6f93','#6d83a8','#4d6084'][i%3]);for(let y=m-26-a;y<m-30;y+=4)if((i+y|0)%3)r(jx+i*7+1+((y|0)%2)*2,y,1,2,'#cfe3f5')}r(jx+jw/2,10,2,m-38,'#17110e')}
 // tampo de madeira
 r(0,m,w,34,'#6b452a');r(0,m,w,2,'#8a5c38');for(let i=0;i<w;i+=23)r(i,m+6+(i*7)%24,15,1,'#5c3a22');
 const e=lado/2-4,d=w-lado/2-6;
 if(lado>13){ // caneca à esquerda; à direita, o tênis do Paulo ou as pastas do Lucas
  r(e-1,m+3,11,13,'#0d0d12');r(e,m+4,9,11,'#f4efe6');r(e+9,m+6,3,6,'#f4efe6');r(e+9,m+8,1,2,'#6b452a');r(e+1,m+4,7,2,'#5a3218');
  if(EU==='paulo'){r(d-4,m+6,17,8,'#0d0d12');r(d-3,m+7,9,5,'#d8d3c8');r(d+3,m+9,9,3,'#d8d3c8');r(d-3,m+12,15,2,'#fff');r(d,m+9,4,1,'#f0605a')}else[['#5cd08a',0],['#f2b544',5],['#6e9bff',10]].forEach(([k,q])=>{r(d-4+q,m-8,5,21,'#0d0d12');r(d-3+q,m-7,4,19,k);r(d-2+q,m-3,2,5,'#fff')})}
 r(0,h-4,w,4,'#4a2f1c');$('#note').style.setProperty('--al',x.al);$('#note').style.setProperty('--al2',x.al2)}

function abre(){d.className='compu';d.onpaste=d.ondrop=d.ondragover=null;d.innerHTML='<div style="height:100%"></div>';const h=d.firstChild;raiz=h.attachShadow({mode:'open'});tela=1;erro='';estreia=null;desligando=false;mostra.onde='';
 raiz.innerHTML='<link rel="stylesheet" href="vagas.css"><div class="raiz" hidden><canvas id="sala" aria-hidden="true"></canvas><div class="note" id="note"><div class="tampa"><div class="tela"><div class="nav"><span class="guia">'+ic('mala')+'Vagas</span><span class="end" id="end"></span><time id="hr"></time><button class="x" aria-label="Fechar o notebook">'+ic('fecha')+'</button></div><header class="topo"><button class="aba" id="a1">'+ic('mala')+'Vagas</button><button class="aba" id="a2">'+ic('pessoa')+'Candidatos</button><button class="x" aria-label="Fechar">'+ic('fecha')+'</button></header><main><section class="painel" id="lista" aria-label="Lista"></section><section class="painel" id="det"></section></main></div></div><div class="base"></div></div></div>';
 const css=$('link');css.onload=css.onerror=()=>{const r=$('.raiz');if(r)r.hidden=false};
 raiz.querySelectorAll('.x').forEach(b=>b.onclick=()=>d.close());$('#a1').onclick=()=>vai(1);$('#a2').onclick=()=>vai(2);
 // abre direto na vaga que tem gente nova
 const l=lidas(),nova=Object.keys(V).find(k=>!donoDe(k)&&chegados(k)&&l[k]!==L[k].ps+':'+chegados(k));if(nova){vaga=nova;tela=2}
 d.open||d.showModal();pintaSala();mostra();relogioTela();le();
 d.addEventListener('close',()=>{raiz=null;if(estreia&&!calmo&&pres.on[estreia.id]!=='ferias'){chegada={id:estreia.id,t:performance.now()};const r=document.getElementById('rola');r.scrollTo({left:ponto(...POSTO[estreia.id])[0]/VW*r.scrollWidth-r.clientWidth/2,behavior:'smooth'})}estreia=null;avisa();
  // o outro sócio mexeu na equipe enquanto o notebook estava aberto
  const ids=l=>l.map(f=>f.id).sort().join();if(ids(E.funcionarios.filter(f=>!f.fixo))!==ids(TIME.equipe))location.reload()},{once:true})}
const relogioTela=()=>{const h=raiz&&$('#hr');if(h)h.textContent=relogio(horaReal())};
addEventListener('resize',()=>raiz&&pintaSala());
setInterval(()=>{let mudou=false;for(const k in V){const n=chegados(k);if(n===(vistos[k]??-1))continue;vistos[k]=n;mudou=true;if(raiz&&!estreia){if(tela===1)listaVagas();else if(k===vaga)mostra(n-1)}}if(mudou)avisa();relogioTela()},400);
return{abre,le}})(ic,P);
btc.onclick=()=>VAGAS.abre();VAGAS.le();
