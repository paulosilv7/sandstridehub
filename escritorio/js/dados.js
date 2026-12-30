const TAM=[38,39,40,41,42,43],GRADE={};let VEND=[],SEMANAS=[];
/* ---------- dados ao vivo: tudo vem de esc_painel(), lido ao abrir e a cada 5 minutos ---------- */
const guarda={le(k,p){try{return JSON.parse(localStorage.getItem(k))??p}catch{return p}},poe(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const SB=window.ESC_SB,EU=window.ESC_EU.id,OUTRO=EU==='paulo'?'lucas':'paulo',NOME=EU==='paulo'?'Paulo':'Lucas',DONOS={paulo:'Paulo',lucas:'Lucas'};
const seg=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MKN={mercado_livre:'Mercado Livre',shopee:'Shopee',tiktok_shop:'TikTok'},MKC={mercado_livre:'ml',shopee:'sh',tiktok_shop:'tk'};
const quando=x=>{const p=Object.fromEntries(new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(x)).map(q=>[q.type,q.value]));return p.day+'/'+p.month+' '+p.hour+'h'+p.minute};
const plural=(n,a,b)=>n+' '+(n===1?a:b);
// "2 PR ROSS_STD | Preto | 40" vira "Ross preto 40"
const nomeSku=s=>{const [m,c,t]=String(s).split('|').map(x=>x.trim()),b=m.replace(/^\s*(KIT\s*)?\d+\s*PR\s+/i,'').split(/[_ -]/)[0].toLowerCase();return seg([b.charAt(0).toUpperCase()+b.slice(1),(c||'').toLowerCase(),(t||'').replace(/\s*BR$/i,'')].filter(Boolean).join(' '))};
let E=window.ESC;
const lidos=new Set(E.lidos),novos=o=>o.av.filter(a=>!lidos.has(a.id));
const oiDe=n=>'Ainda não converso por aqui. Meus avisos já são de verdade.';
const G={vendas:{nome:'Vendas',cargo:'Gerente de Vendas',faz:'Anúncios, preços, promoções e visitas'},atend:{nome:'Atendimento',cargo:'Gerente de Atendimento',faz:'Chats, perguntas e devoluções'},oper:{nome:'Operação',cargo:'Gerente de Operação',faz:'Fábrica, envios no prazo e cancelados'}};
for(const k in G)Object.assign(G[k],{av:[],q:[]});
// números já mastigados para as telas
const N={dias:[],hoje:null,meses:[],total:0,ritmo:0,chega:'',motivo:{}};
function mastiga(){
 N.dias=E.dias.map(([d,f,l,p])=>({d,f:+f,l:+l,p:+p}));N.hoje=N.dias.find(x=>x.d===E.hoje)||null;
 N.meses=E.meses.map(([m,v])=>[m,+v]);N.total=N.meses.reduce((a,x)=>a+x[1],0);
 const mes=E.hoje.slice(0,7),dia=+E.hoje.slice(8),fechados=N.meses.filter(x=>x[0]<mes||dia>=25).slice(-3);N.ritmo=fechados.reduce((a,x)=>a+x[1],0)/(fechados.length||1);
 const falta=1e7-N.total;if(falta>0&&N.ritmo>0){const x=new Date(E.hoje+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+Math.round(falta/N.ritmo*30.4));N.chega=x.toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'})}else N.chega='';
 N.motivo={};for(const [m,l,n] of E.devolucoes.motivos)(N.motivo[m]=N.motivo[m]||[]).push([l,+n]);
 G.vendas.av=E.avisos.map(a=>{const pr=a.tipo==='promocao_acabando';return{id:'gv:'+a.id,t:pr?plural(a.n,'anúncio perde','anúncios perdem')+' o desconto':seg(a.assunto),loja:(MKN[a.mkt]||'')+' · '+seg(a.loja),prazo:a.fim?quando(a.fim):'7 dias',fim:a.fim,urg:a.gravidade==='urgente',n:a.n,tipo:a.tipo,an:seg(a.analise),sol:(a.solucoes||[]).map(seg),lista:(a.itens||[]).map(seg)}});
 G.atend.av=E.devolucoes.primeiras.map(x=>({id:'dev:'+x.id,t:x.status==='EM_ANALISE'?'Devolução em análise':'Devolução com prazo',loja:MKN[x.mkt]+' · '+seg(x.loja),prazo:quando(x.prazo),fim:x.prazo,urg:new Date(x.prazo)-Date.now()<1728e5,an:'Pedido '+seg(x.pedido)+'. Depois do prazo, a loja perde a chance de responder.',sol:['Abrir o caso em Devoluções e responder antes do prazo']}));
 const we=(N.motivo.WRONG_ITEM||[])[0],soma=(N.motivo.WRONG_ITEM||[]).reduce((a,x)=>a+x[1],0);N.errado=we?{loja:seg(we[0]),n:we[1],soma}:null;
 if(we&&we[1]>=20)G.atend.av.push({id:'errado:'+we[0]+':'+E.hoje.slice(0,7),t:we[1]+' devoluções por item errado',loja:'Shopee · '+seg(we[0]),prazo:'30 dias',urg:false,an:'A loja concentra '+we[1]+' das '+soma+' devoluções da Shopee com este motivo.',sol:['Conferir a separação dos pedidos desta loja']});
 G.oper.av=E.enviar.map(x=>({id:'env:'+x.pago+x.sku,t:'Falta enviar '+nomeSku(x.sku),loja:MKN[x.mkt]+' · '+seg(x.loja),prazo:quando(x.pago),urg:Date.now()-new Date(x.pago)>864e5,an:plural(x.pares,'par','pares')+' da nossa marca, pago em '+quando(x.pago)+'.',sol:['Avisar a Ana pelo Quadro da Operação']}));
 const c=E.cancelados,nc=c.impresso+c.nao_impresso+c.sem_dado;N.canc=nc;if(nc)G.oper.av.push({id:'canc:'+E.hoje,t:plural(nc,'cancelado','cancelados')+' para abater',loja:'Cancelados',prazo:plural(+c.pares,'par','pares'),urg:false,an:c.impresso?plural(c.impresso,'já tem','já têm')+' etiqueta impressa e '+(c.impresso===1?'pode':'podem')+' estar embalados.':'Nenhum com etiqueta impressa.',sol:['Abater na próxima nota, em Cancelados']});
 GRADE.preto=TAM.map(t=>+(E.ross.grade||[]).find(x=>x[0]==='preto'&&x[1]===String(t))?.[2]||0);GRADE.cafe=TAM.map(t=>+(E.ross.grade||[]).find(x=>x[0]==='cafe'&&x[1]===String(t))?.[2]||0);VEND=TAM.map(t=>+(E.ross.numeros||{})[t]||0);SEMANAS=(E.ross.semanas||[]).map(([d,n])=>[brD2(d),+n]);
 N.contas=E.contas.filter(x=>x.mes.slice(0,7)===mes);N.prox=E.contas.filter(x=>x.mes.slice(0,7)>mes&&x.dia<=10);
 const f=E.fabrica,uf=f[f.length-1];TELAS.length=0;TELAS.push(['Nossos pedidos',String(E.enviar.length),'para enviar',E.enviar.length?'#f2b544':'#5cd08a',()=>{for(let i=0;i<5;i++){g.fillStyle=i<E.enviar.length?'#f2b544':'#24375c';g.fillRect(8+i*13,46,10,4)}}]);
 if(uf)TELAS.push(['Fábrica, '+brD2(uf[0]),String(uf[1]),'pares mandados','#a9c4ff',()=>{const m=Math.max(...f.map(x=>x[1]));f.forEach((x,i)=>{const h=Math.max(2,x[1]/m*18);g.fillStyle=i===f.length-1?'#a9c4ff':'#35507f';g.fillRect(8+i*13,54-h,10,h)})}]);
 TELAS.push(['Cancelados',String(c.pares),'pares para abater',+c.pares?'#f0605a':'#5cd08a',()=>{for(let i=0;i<5;i++){g.fillStyle=i<Math.min(5,nc)?'#f0605a':'#24375c';g.fillRect(8+i*13,46,10,4)}}],['Devoluções',String(E.devolucoes.prazo7),'com prazo em 7 dias','#5cd08a',()=>{const a=E.devolucoes.abertas.map(x=>x[1]+x[2]),t=a.reduce((x,y)=>x+y,0)||1;let x=8;a.sort((p,q)=>q-p).forEach((v,i)=>{const w=v/t*62;g.fillStyle=['#5cd08a','#3a8a5e','#24503d'][i];g.fillRect(x,46,Math.max(1,w-1.5),4);x+=w})}]);
}
const brD2=s=>s.slice(8,10)+'/'+s.slice(5,7);
mastiga();
const SVG={sino:'<svg viewBox="0 0 24 24"><path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0"/></svg>',chat:'<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.5 7.2L3 21l1.8-5.5A8 8 0 1 1 21 12z"/></svg>',clipe:'<svg viewBox="0 0 24 24"><path d="M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7L9.400 17a1.700 1.700 0 0 1-2.400-2.400L14.500 7"/></svg>',ok:'<svg viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>',volta:'<svg viewBox="0 0 24 24"><path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10"/></svg>',arq:'<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM14 3v4h4"/></svg>',play:'<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>',lista:'<svg viewBox="0 0 24 24"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>'};
