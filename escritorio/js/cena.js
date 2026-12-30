const LOGO=new Image();LOGO.src='../img/sandstride.png';const VERT=new Image();VERT.src='../img/sandstride-vertical.png';const MARCA=new Image();MARCA.onload=()=>itens.forEach(o=>{o.img=o.con=null});MARCA.src='../img/sandstride-marca.png';
const cv=document.getElementById('c'),tela=cv.getContext('2d'),palco=document.getElementById('palco');
let g=tela,reg=null;g.imageSmoothingEnabled=false;g.scale(2,2);
let H=13,OX=432,VW=1040,VH=660;const W=18,OY=148,calmo=matchMedia('(prefers-reduced-motion: reduce)').matches;
const P=(x,y,z=0)=>{const r=[Math.round(OX+(x-y)*32),Math.round(OY+(x+y)*16-z)];if(reg){reg[0]=Math.min(reg[0],r[0]);reg[1]=Math.min(reg[1],r[1]);reg[2]=Math.max(reg[2],r[0]);reg[3]=Math.max(reg[3],r[1])}return r};
const folha=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
function noutra(ctx,f){const v=g;g=ctx;try{f()}finally{g=v}}
function grava(f,t){reg=[1e9,1e9,-1e9,-1e9];noutra(folha(1,1).getContext('2d'),()=>f(t));const [a,b,c,d]=reg;reg=null;const r={x:a-44,y:b-76,w:c-a+88,h:d-b+100};
  r.img=folha(r.w*2,r.h*2);const m=r.img.getContext('2d');m.scale(2,2);m.translate(-r.x,-r.y);m.imageSmoothingEnabled=false;noutra(m,()=>f(t));return r}
// passar o mouse acende o próprio objeto: contorno claro que segue a forma dele
function contorno(o,t){semSombra=true;const r=grava(o.f,t);semSombra=false;const s=folha(r.img.width,r.img.height),m=s.getContext('2d');m.drawImage(r.img,0,0);m.globalCompositeOperation='source-in';m.fillStyle='#fff';m.fillRect(0,0,s.width,s.height);
  const f=folha(s.width,s.height),n=f.getContext('2d');for(let i=0;i<16;i++)n.drawImage(s,Math.cos(i*Math.PI/8)*4,Math.sin(i*Math.PI/8)*4);n.drawImage(r.img,0,0);r.img=f;return r}
const FLUTUA=new Set(['robo','ross','ross2','trofeu','cafe','papel-paulo','papel-lucas']);
function pinta(o,t){if(o.id){const liga=o.id===foco||revela;o.al=calmo?+liga:(o.al||0)+((liga?1:0)-(o.al||0))*.28;if(o.al<.02)o.al=0}
  if(o.vivo)o.f(t);else{o.img||Object.assign(o,grava(o.f,0));if(!o.al)g.drawImage(o.img,o.x,o.y,o.w,o.h)}
  if(o.al){const r=o.vivo?contorno(o,t):o.con||(o.con=contorno(o,0)),sobe=FLUTUA.has(o.id)?4*o.al:0;if(!o.vivo)g.drawImage(o.img,o.x,o.y-sobe,o.w,o.h);g.globalAlpha=o.al;g.drawImage(r.img,r.x,r.y-sobe,r.w,r.h);g.globalAlpha=1}}
function poly(pts,c,borda){g.beginPath();pts.forEach((p,i)=>i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1]));g.closePath();g.fillStyle=c;g.fill();if(borda){g.strokeStyle=borda;g.lineWidth=1;g.stroke()}}
const tom=(h,k)=>{const n=parseInt(h.slice(1),16),f=v=>Math.max(0,Math.min(255,Math.round(v*k)));return'#'+[n>>16,n>>8&255,n&255].map(v=>f(v).toString(16).padStart(2,'0')).join('')};
// caixa iso: cor base, sombreada nos lados, com contorno e brilho
function cx(x,y,w,d,h,c,z=0){const b=tom(c,.45);
  poly([P(x,y+d,z),P(x+w,y+d,z),P(x+w,y+d,z+h),P(x,y+d,z+h)],tom(c,.78),b);
  poly([P(x+w,y,z),P(x+w,y+d,z),P(x+w,y+d,z+h),P(x+w,y,z+h)],tom(c,.6),b);
  poly([P(x,y,z+h),P(x+w,y,z+h),P(x+w,y+d,z+h),P(x,y+d,z+h)],c,b);
  if(h>5){g.strokeStyle=tom(c,1.25);g.beginPath();let a=P(x,y+d,z+h),m=P(x+w,y+d,z+h),n=P(x+w,y,z+h);g.moveTo(...a);g.lineTo(...m);g.lineTo(...n);g.stroke()}}
const chapa=(x,y,w,d,c,z=0,borda)=>poly([P(x,y,z),P(x+w,y,z),P(x+w,y+d,z),P(x,y+d,z)],c,borda);
const paredeF=(x,w,z,h,c,borda)=>poly([P(x,0,z),P(x+w,0,z),P(x+w,0,z+h),P(x,0,z+h)],c,borda); // fundo direito
const paredeE=(y,d,z,h,c,borda)=>poly([P(0,y,z),P(0,y+d,z),P(0,y+d,z+h),P(0,y,z+h)],c,borda); // fundo esquerdo
function texto(t,x,y,z,c,lado=1,tam=11){const [a,b]=P(x,y,z);g.save();g.transform(1,.5*lado,0,1,a,b);g.font='bold '+tam+'px ui-monospace,monospace';g.fillStyle=c;g.fillText(t,0,0);g.restore()}
function img(im,x,y,z,larg,lado=1){if(!im.complete||!im.naturalWidth)return;const [a,b]=P(x,y,z),h=larg*im.naturalHeight/im.naturalWidth;g.save();g.imageSmoothingEnabled=true;g.transform(1,.5*lado,0,1,a,b);g.drawImage(im,0,0,larg,h);g.restore()}
/* ---------- relógio, feriados, datas e escala ---------- */
const Q=new URLSearchParams(location.search);let previa=Q.get('dia')||Q.get('hora')?{dia:Q.get('dia'),h:Q.get('hora')?+Q.get('hora'):null}:null,chuva=false;
const isoSP=x=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(x),hojeV=()=>previa?.dia||isoSP(new Date());
const D0=s=>new Date(s+'T12:00:00Z'),somaD=(s,n)=>{const x=D0(s);x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)},dow=s=>D0(s).getUTCDay(),difD=(a,b)=>Math.round((D0(b)-D0(a))/864e5),brD=s=>s.slice(8)+'/'+s.slice(5,7);
const DIAS=['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
function pascoa(a){const b=a%19,c=Math.floor(a/100),e=a%100,f=Math.floor((8*c+13)/25),h=(19*b+c-Math.floor(c/4)-f+15)%30,i=Math.floor(e/4),l=(32+2*(c%4)+2*i-h-e%4)%7,m=Math.floor((b+11*h+22*l)/451),n=h+l-7*m+114;return a+'-'+String(Math.floor(n/31)).padStart(2,'0')+'-'+String(n%31+1).padStart(2,'0')}
const nDom=(a,m,n)=>{const p=a+'-'+m+'-01';return somaD(p,(7-dow(p))%7+(n-1)*7)};
const blackF=a=>{const p=a+'-11-01';return somaD(p,(4-dow(p)+7)%7+22)}; // sexta depois da 4ª quinta
// [chave, nome, dia, enfeita de, até, é data de venda, ícone, cor]
function festas(a){const p=pascoa(a),m=nDom(a,'05',2),pai=nDom(a,'08',2),bf=blackF(a),D=TIME.datas||{},l=[['carnaval','Carnaval',somaD(p,-47),-7,1,0,'taca','#c98bff'],['pascoa','Páscoa',p,-10,0,0,'caixa','#ffb3c1'],['maes','Dia das Mães',m,-20,0,1,'saude','#ff8fab'],['namorados','Dia dos Namorados',a+'-06-12',-20,0,1,'saude','#f0605a'],['junina','Festa junina',a+'-06-24',-11,6,0,'loja','#f2b544'],['pais','Dia dos Pais',pai,-20,0,1,'nota','#6e9bff'],['criancas','Dia das Crianças',a+'-10-12',-20,0,1,'robo','#4dd0c8'],['onze','11.11',a+'-11-11',-20,0,1,'dinheiro','#f0605a'],['black','Black Friday',bf,-15,3,1,'dinheiro','#f2b544'],['doze','12.12',a+'-12-12',0,0,1,'dinheiro','#f0605a'],['natal','Natal',a+'-12-25',-24,1,1,'taca','#5cd08a'],['anonovo','Ano Novo',a+1+'-01-01',-5,2,0,'relogio','#ffd97a']];
 for(const [k,n] of [['empresa','Aniversário da Sandstride'],['paulo','Aniversário do Paulo'],['lucas','Aniversário do Lucas']])if(D[k]){const d=a+'-'+D[k];if(!isNaN(D0(d)))l.push([k,n,d,0,0,0,'taca','#ffc67a'])}
 return l}
const agenda=iso=>{const a=+iso.slice(0,4);return[...festas(a-1),...festas(a),...festas(a+1)]};
function festaDe(iso){const l=agenda(iso).filter(f=>iso>=somaD(f[2],f[3])&&iso<=somaD(f[2],f[4]));return l.find(f=>/empresa|paulo|lucas/.test(f[0]))||l.find(f=>f[0]!=='doze')||null}
const proxima=(iso,venda)=>agenda(iso).filter(f=>f[2]>=iso&&(!venda||f[5])).sort((a,b)=>a[2]<b[2]?-1:1)[0];
const FIXO={'01-01':'Ano Novo','04-21':'Tiradentes','05-01':'Dia do Trabalho','09-07':'Independência','10-12':'Nossa Senhora Aparecida','11-02':'Finados','11-15':'Proclamação da República','11-20':'Consciência Negra','12-25':'Natal'};
const EXTRAS=[['carnaval','Carnaval (seg. e ter.)'],['corpus','Corpus Christi'],['vesperas','24/12 e 31/12']];
function feriado(iso){const md=iso.slice(5),p=pascoa(+iso.slice(0,4)),F=TIME.folgas||{};if(FIXO[md])return FIXO[md];if(iso===somaD(p,-2))return'Sexta-feira Santa';if(F.carnaval&&(iso===somaD(p,-48)||iso===somaD(p,-47)))return'Carnaval';if(F.corpus&&iso===somaD(p,60))return'Corpus Christi';if(F.vesperas&&(md==='12-24'||md==='12-31'))return'Véspera';return(F.cidade||[]).includes(md)?'Feriado da cidade':''}
const util=iso=>dow(iso)>0&&dow(iso)<6&&!feriado(iso);
// férias de sócio: guarda o dia em que volta; no dia, ele reaparece sozinho
const deFerias=(id,iso)=>{const v=(TIME.ferias||{})[id];return!!v&&(iso||pres.iso)<v};
const proxUtil=iso=>{let x=somaD(iso,1);while(!util(x))x=somaD(x,1);return x},antUtil=iso=>{let x=iso;while(!util(x))x=somaD(x,-1);return x};
function fase(iso,h){return!util(iso)?'folga':h<8||h>=17?'casa':h>=11&&h<12?'almoco':'trabalho'}
const puxado=iso=>agenda(iso).some(f=>['black','onze','doze'].includes(f[0])&&Math.abs(difD(iso,f[2]))<=1);
// urgente com prazo nas próximas 48 horas
function urgente48(id,iso,h){const agora=new Date(iso+'T00:00:00-03:00').getTime()+h*36e5;return novos(G[id]).some(a=>{if(!a.urg||!a.fim)return false;const f=(new Date(a.fim)-agora)/36e5;return f>=0&&f<=48})}
let pres={fase:'',on:{},iso:'',h:0,festa:null},troca=null,emCasa=null,festejo=0;
function atual(t,seca){const h=hora(),iso=hojeV(),fa=fase(iso,h),on={};
 for(const id of [...EQ(),OUTRO])on[id]=fa==='trabalho'?'posto':fa==='almoco'?'almoco':fa==='casa'&&h>=17&&h<21&&G[id]&&(urgente48(id,iso,h)||puxado(iso)&&h<20)?'extra':'casa';for(const id of EQ())if(on[id]!=='posto'&&typeof ficaPorTrabalho==='function'&&ficaPorTrabalho(id,h))on[id]='extra';if(deFerias(OUTRO,iso))on[OUTRO]='ferias';if(typeof juntos!=='undefined'&&juntos.aqui[OUTRO])on[OUTRO]='posto';on[EU]='posto'; // sócio com o escritório aberto aparece na mesa, mesmo de férias
 const v=pres,mudou=v.fase&&v.fase!==fa,novoDia=v.iso!==iso;pres={fase:fa,on,iso,h,festa:festaDe(iso)};
 if(mudou&&!seca&&!calmo&&reuniao===null){const k=v.fase+'>'+fa,tp={'trabalho>casa':'sai','casa>trabalho':'entra','folga>trabalho':'entra','trabalho>almoco':'vai','almoco>trabalho':'volta'}[k];if(tp)trocar(tp)}
 if(novoDia)datasNoTime();
 for(const id in nos){const o=on[id],n=nos[id],fora2=o==='casa'||o==='almoco';n.rec.textContent=o==='almoco'?'Fui almoçar em casa. Volto às 12h.':fora2?bilhete(id):o==='extra'?'Fiquei até resolver o que é urgente.':cumpre(id)||'';n.rec.hidden=!n.rec.textContent}
 const el2=document.getElementById('nat');if(el2)el2.textContent=EQ().filter(k=>on[k]==='posto'||on[k]==='extra').length+'/'+EQ().length;}
const relogio=h=>String(Math.floor(h)).padStart(2,'0')+':'+String(Math.floor((h%1)*60+.01)).padStart(2,'0');
function volta8(iso){const p=proxUtil(iso),n=difD(iso,p);return util(iso)&&pres.h<8?'hoje às 8h':n===1?'amanhã às 8h':DIAS[dow(p)]+(n>6?', '+brD(p)+',':'')+' às 8h'}
function bilhete(id){const s=novos(G[id]).length,f=feriado(pres.iso),fim=dow(pres.iso)%6===0;return(f?'Folga: '+f+'. ':fim?'Folga de fim de semana. ':pres.h>=17?'Fui às '+(pres.h>=21&&urgente48(id,pres.iso,20)?'21h':'17h')+'. ':'Ainda não cheguei. ')+(s?'Deixei '+s+(s>1?' avisos':' aviso')+' para você. ':'')+'Volto '+volta8(pres.iso)+'.'}
// aniversário de contratação
const anos=id=>{const d=isoSP(new Date(DESDE[id]||1798554000000));return pres.iso.slice(5)===d.slice(5)?+pres.iso.slice(0,4)-+d.slice(0,4):0};
// aniversário do próprio funcionário; no fim de semana ou feriado, comemora no dia útil anterior
const nascimento=id=>{const p=PESSOAS[id]?.rosto?.niver;if(p)return p;let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))>>>0;return String(1+h%12).padStart(2,'0')+'-'+String(1+(h>>>4)%28).padStart(2,'0')};
const niver=id=>!!G[id]&&antUtil(pres.iso.slice(0,4)+'-'+nascimento(id))===pres.iso;
const cumpre=id=>{if(niver(id))return'Hoje é meu aniversário! Bolo às 15h.';const n=anos(id);return n<1?'':'Hoje faço '+n+(n>1?' anos':' ano')+' de casa.'};
// data de venda chegando: o Vendas cobra promoção e estoque
function datasNoTime(){const f=proxima(pres.iso,1),n=difD(pres.iso,f[2]),l=G.vendas.av,i=l.findIndex(a=>a.dataV);if(i>=0)l.splice(i,1);if(n<=20)l.push({id:'data:'+f[0]+f[2].slice(0,4),dataV:1,t:'Preparar: '+f[1],loja:n?'Faltam '+plural(n,'dia','dias'):'É hoje',prazo:brD(f[2]),fim:null,urg:n<8,an:'É data de venda. Quanto antes a promoção e a numeração estiverem prontas, melhor.',sol:['Programar os descontos da data','Conferir o estoque dos modelos que mais saem']});contar()}
function hora(){return previa&&previa.h!==null?previa.h:horaReal()}
function horaReal(){const p=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());return+p.find(x=>x.type==='hour').value+p.find(x=>x.type==='minute').value/60}
const CEU=[[0,'#070b1c','#141d3d'],[5,'#0d1330','#33315c'],[6,'#4a5a9c','#f3a06b'],[8,'#5fa8e8','#cfe8fa'],[12,'#3f97e6','#bfe2fb'],[16.5,'#5a9fe0','#e8e3cf'],[18,'#5b4f95','#ff9457'],[19,'#1d2350','#8a4a72'],[20,'#070b1c','#1a2348'],[24,'#070b1c','#141d3d']];
const mistura=(a,b,k)=>{const x=parseInt(a.slice(1),16),y=parseInt(b.slice(1),16);return'#'+[16,8,0].map(s=>Math.round((x>>s&255)*(1-k)+(y>>s&255)*k).toString(16).padStart(2,'0')).join('')};
function ceu(h){let i=0;while(h>=CEU[i+1][0])i++;const a=CEU[i],b=CEU[i+1],k=(h-a[0])/(b[0]-a[0]);return[mistura(a[1],b[1],k),mistura(a[2],b[2],k)]}
const noite=h=>h>=19||h<5.5?1:h>=17.5?(h-17.5)/1.5:h<6.5?6.5-h:0;
/* ---------- tênis e sprites ---------- */
function mapa(ctx,linhas,cores,x,y,s){const m=v=>Math.round(v*2)/2;linhas.forEach((l,j)=>[...l].forEach((ch,i)=>{if(cores[ch]){const a=m(x+i*s),b=m(y+j*s);ctx.fillStyle=cores[ch];ctx.fillRect(a,b,m(x+(i+1)*s)-a,m(y+(j+1)*s)-b)}}))}
// Ross, visto de lado: camurça, sola branca grossa, etiqueta de couro e alça no calcanhar
const TENIS=['..............kkkk......kkk.','.............kahhak....kakak','............kwwhaak...kkakak','...........kcaahaakkkkkaakk.','..........kaccaaakiiiiiaak..','.........kcaaccaakiiiiaaak..','........kaccaaaasaaaaaaaak..','......kkcaaccaaasatttaaaak..','....kkahaccaaaasaatttaaaaak.','..kkahhaaaaasssaaaaaaaaaaak.','.kahhaaaaaasaaaaaaaaaaaaaak.','.kaaaaaaaaasaaaaaaaaaaaaaak.','kwwwwwwwwwwwwwwwwwwwwwwwwwwk','kwwwwwwwwwwwwwwwwwwwwwwwwwwk','kgwgwgwgwwwwwwwwwwwwgwgwgwgk','.kkkkkkkkkkkkkkkkkkkkkkkkkk.'];
const ROSS={preto:{a:'#2b2b31',h:'#4b4b55',s:'#17171b',c:'#3d3d46',i:'#101013',k:'#050507'},cafe:{a:'#6e4a33',h:'#946a4c',s:'#4a2f1e',c:'#53361f',i:'#2c1b10',k:'#1d110a'}};
const rossFolha={};
function rossSprite(cor,escuro){const id=cor+escuro;if(rossFolha[id])return rossFolha[id];const c=folha(28*6,16*6),m=c.getContext('2d');m.translate(c.width,0);m.scale(-1,1);const p={...ROSS[cor],w:'#f7f5f0',g:'#c9c5bb',t:'#c07a4a'};if(escuro){const topo=tom(ROSS[cor].a,cor==='preto'?1.35:.92);for(const k in p)p[k]=topo;mapa(m,TENIS.slice(0,12),p,0,0,6);p.w=p.g='#d9d4c8';p.k='#8f8a7e';mapa(m,TENIS.slice(12),p,0,72,6)}else mapa(m,TENIS,p,0,0,6);return rossFolha[id]=c}
function tenis(x,y,z,cor,s=1.6){const [a,b]=P(x,y,z);mapa(g,TENIS.map(l=>[...l].reverse().join('')),{...ROSS[cor],w:'#f7f5f0',g:'#c9c5bb',t:'#c07a4a'},a-14*s,b-16*s+6,s)}
function rossGrande(cv,cor){const c=cv.getContext('2d');c.clearRect(0,0,560,300);const l=c.createRadialGradient(280,130,20,280,150,260);l.addColorStop(0,'#3a3f4c');l.addColorStop(1,'#16161600');c.fillStyle=l;c.fillRect(0,0,560,300);c.imageSmoothingEnabled=false;c.drawImage(rossSprite(cor,false),84,38,28*14,16*14)}
const TACA=['..kkkkkkkkk..','..kylyyyyok..','kkkylyyyyokkk','ky.kylyyyyok.','ky.kylyyyyok.','.kykylyyyyokk','..kkkylyyok..','....kylyok...','.....kyok....','.....kyok....','....kyyook...','...kkkkkkkk..','...kddddddk..','...kdwwwwdk..','...kkkkkkkk..'];
function trofeu(x,y,z,s=1.7){const [a,b]=P(x,y,z);mapa(g,['..kkkkkkkkk..','kkkylyyyyokkk','kykylyyyyokyk','kykylyyyyokyk','.kkylyyyyokk.','...kylyyok...','....kyyok....','.....kyk.....','.....kyk.....','....kyyok....','..kkkkkkkkk..','..kdddddddk..','..kdwwwwwdk..','..kkkkkkkkk..'],{k:'#4a3208',y:'#f2b93f',l:'#fff0b8',o:'#c4841a',d:'#3a2418',w:'#e8c26a'},a-6.5*s,b-14*s,s)}
// robozinho da casa (desenho próprio)
function robo(x,y,z,s=1.7){const [a,b]=P(x,y,z);mapa(g,['......r......','......k......','..kkkkkkkkk..','.kwwwwwwwwsk.','.kwnnnnnnnsk.','kkwncnnncnskk','kbwnnnnnnnsbk','kkwnncccnnskk','.kwwwwwwwwsk.','..kkkkkkkkk..','.kkbbbbbbokk.','kwkbbywbbokwk','kwkbbbbbbokwk','.k.kkkkkkk.k.','...kwk.kwk...','..kkkk.kkkk..'],{k:'#161a24',r:'#f2b544',w:'#f3f5fa',s:'#c3cad8',n:'#162544',c:'#7fe0ff',b:'#5b86e8',o:'#3a5fb8',y:'#f2b544'},a-6.5*s,b-16*s,s)}
const PESSOAS={
 lucas:{roupa:'#7a5cc4',pele:'#d9a078',cabelo:'#1c1512',calca:'#22232b',det:'gola'},
 paulo:{roupa:'#20242e',pele:'#c78c62',cabelo:'#241813',calca:'#171a22',det:'gola'},
 vendas:{roupa:'#3b6fe0',pele:'#e2ab81',cabelo:'#5a3218',calca:'#232b40',det:'fone'},
 atend:{roupa:'#2fae72',pele:'#a86b46',cabelo:'#17100c',calca:'#2b2f3a',det:'longo'},
 oper:{roupa:'#e59a2f',pele:'#d79a70',cabelo:'#2a2018',calca:'#3a3f4c',det:'bone'}};
const cache={};
// cabeça e roupa dos contratados: o mesmo cabelo, barba, óculos e traje do rosto do perfil
function cabeca(r,o,costas){const q=o.rosto,h=o.cabelo,H=q.pent,p=o.pele,luz=()=>r(7,2,4,1,tom(h,1.5)),lados=n=>{r(4,3,2,n,h);r(14,3,2,n,h)};
 if(q.traje==='listra')for(const y of [16,19])r(5,y,10,1,'#f4f4f4');
 if(!costas){if(q.traje==='gola'){r(7,13,2,2,'#f4f4f4');r(11,13,2,2,'#f4f4f4')}if(q.traje==='blazer'){r(8,13,4,6,'#f4f4f4');if(!q.w)r(9,14,2,5,q.fundo)}if(q.traje==='moletom'){r(7,13,6,2,tom(o.roupa,.7));r(8,15,1,3,'#f4f4f4');r(11,15,1,3,'#f4f4f4')}}
 if(H==='careca'){if(costas)r(5,8,10,3,h);else{r(4,6,1,2,h);r(15,6,1,2,h)}r(10,3,2,1,tom(p,1.25))}
 else if(H==='raspado'){r(5,2,10,2,tom(h,1.3));r(4,4,1,3,tom(h,1.3));r(15,4,1,3,tom(h,1.3));if(costas)r(5,3,10,6,tom(h,1.3))}
 else{r(5,1,10,4,h);
  if(H==='black'){r(3,0,14,5,h);r(2,2,3,8,h);r(15,2,3,8,h)}else if(H==='cachos'){r(3,1,14,4,h);r(3,4,2,8,h);r(15,4,2,8,h)}else if(H==='longo'){r(3,3,2,12,h);r(15,3,2,12,h)}else if(H==='chanel'){r(3,2,2,10,h);r(15,2,2,10,h);r(5,4,10,2,h)}else if(H==='trancas'){r(3,4,2,13,h);r(15,4,2,13,h);for(const y of [8,12,16]){r(3,y,2,1,tom(h,1.7));r(15,y,2,1,tom(h,1.7))}}else if(H==='rabo'){lados(3);r(15,2,3,4,h);r(16,5,2,7,h)}else if(H==='coque'){lados(4);r(8,0,4,2,h);r(7,0,6,1,h)}else if(H==='topete'){lados(3);r(7,0,8,2,h)}else if(H==='lado'){lados(4);r(5,4,5,2,h)}else lados(4);
  luz();if(costas){r(5,4,10,7,h);if(/longo|black|cachos|chanel/.test(H))r(4,4,12,H==='longo'?11:8,h);r(7,5,3,1,tom(h,1.5))}}
 if(!costas){r(7,7,2,2,'#1b1b22');r(11,7,2,2,'#1b1b22');r(7,7,1,1,'#fff');r(11,7,1,1,'#fff');
  if(q.barba==='cheia'){r(5,9,10,4,h);r(7,9,6,1,p)}if(q.barba==='cavanhaque')r(8,10,4,3,h);if(q.barba==='bigode')r(7,9,6,1,h);r(8,10,4,1,q.boca==='riso'?'#fff':tom(p,.6));
  if(q.oculos){r(6,6,4,1,q.oculos);r(10,6,4,1,q.oculos);r(6,9,3,1,q.oculos);r(11,9,3,1,q.oculos);r(6,7,1,2,q.oculos);r(9,7,1,2,q.oculos);r(13,7,1,2,q.oculos)}}
 const kx=q.corx||(q.extra==='fone'?'#f4f4f4':q.fundo);if(q.extra==='bone'){r(5,0,10,4,kx);if(!costas){r(4,3,12,2,tom(kx,.75));r(9,1,2,2,'#fff')}}if(q.extra==='fone'){r(3,6,2,5,kx);r(15,6,2,5,kx);r(5,0,10,1,kx)}if(q.extra==='brinco'){r(4,10,1,2,'#ffd97a');r(15,10,1,2,'#ffd97a')}if(q.extra==='faixa')r(5,4,10,1,q.fundo)}
function sprite(q,pose,f){const id=q+pose+f;if(cache[id])return cache[id];
  const o0=PESSOAS[q],o=o0.rosto?{...o0,roupa:o0.rosto.roupa,det:''}:o0,t=document.createElement('canvas');t.width=20;t.height=32;const c=t.getContext('2d');
  const r=(x,y,w,h,cor)=>{c.fillStyle=cor;c.fillRect(x,y,w,h)};
  const costas=pose==='costas'||pose==='tras',senta=pose==='costas'||pose==='sentado';
  if(!senta){const a=f===1?1:0,b=f===2?1:0;r(6,22,3,7-a,o.calca);r(11,22,3,7-b,o.calca);r(5,29-a,4,2,'#f4f4f4');r(11,29-b,4,2,'#f4f4f4')}
  else r(6,22,8,2,o.calca);
  r(5,13,10,10,o.roupa);r(5,13,2,10,tom(o.roupa,.75));r(13,13,2,10,tom(o.roupa,1.18));
  const da=f===1?1:0;r(3,14+da,2,6,tom(o.roupa,.85));r(15,14+(1-da)*(f?1:0),2,6,tom(o.roupa,1.05));r(3,20+da,2,2,o.pele);r(15,20+(f===2?1:0),2,2,o.pele);
  r(8,12,4,2,tom(o.pele,.85));r(5,3,10,10,o.pele);r(5,3,2,10,tom(o.pele,.86));r(4,7,1,3,o.pele);r(15,7,1,3,o.pele);
  if(o.rosto)cabeca(r,o,costas);else{r(5,1,10,4,o.cabelo);r(4,3,2,4,o.cabelo);r(14,3,2,4,o.cabelo);r(7,2,4,1,tom(o.cabelo,1.5))}
  if(o.rosto);else if(costas){r(5,4,10,7,o.cabelo);r(7,5,3,1,tom(o.cabelo,1.5))}
  else{r(7,7,2,2,'#1b1b22');r(11,7,2,2,'#1b1b22');r(7,7,1,1,'#fff');r(11,7,1,1,'#fff');r(8,10,4,1,tom(o.pele,.65));
    if(o.det==='gola'){r(8,13,4,5,'#fff');r(9,14,2,5,'#6e9bff')}
    if(o.det!=='gola'){r(7,16,6,1,'#fff');r(10,15,3,1,'#fff')}}
  if(o.det==='longo'||o.det==='solto'){r(3,3,2,12,o.cabelo);r(15,3,2,12,o.cabelo);if(costas)r(4,4,12,11,o.cabelo)}
  if(o.det==='bone'){r(5,0,10,4,'#121212');if(!costas){r(5,3,11,2,'#121212');r(9,1,2,2,'#fff')}}
  if(o.det==='fone'||o.det==='longo'){const k=o.det==='fone'?'#f2b544':'#fff';r(3,6,2,5,k);r(15,6,2,5,k);r(5,0,10,1,k);if(!costas)r(13,11,3,1,k)}
  // contorno
  const s=document.createElement('canvas');s.width=22;s.height=34;const m=s.getContext('2d');
  [[0,1],[2,1],[1,0],[1,2]].forEach(([x,y])=>m.drawImage(t,x,y));m.globalCompositeOperation='source-in';m.fillStyle='#0d0d12';m.fillRect(0,0,22,34);m.globalCompositeOperation='source-over';m.drawImage(t,1,1);
  return cache[id]=s}
function gente(x,y,z,q,pose,f=0){const [a,b]=P(x,y,z);if(pose==='pe'||pose==='tras'){g.fillStyle='#0004';g.beginPath();g.ellipse(a,b,15,6,0,0,7);g.fill()}g.imageSmoothingEnabled=false;g.drawImage(sprite(q,pose,f),a-22,b-(pose==='pe'||pose==='tras'?64:48),44,68);if(pres.festa)chapeu(a-22,b-(pose==='pe'||pose==='tras'?64:48),pres.festa[0])}
let fora=false;const itens=[];const obj=(k,f,vivo,id)=>itens.push({k,f,vivo,id});
let semSombra=false,foco=null,revela=false,clima=0;const sombra=(x,y,w,d)=>semSombra||chapa(x+.12,y+.12,w,d,'#0003');

/* ---------- cidade em camadas, com desfoque pela distância ---------- */
const guardadas={};
function predios(wpx,alt,h,n,esq){const id=(esq?'e':'d')+Math.round(h*12);if(guardadas[id])return guardadas[id];
  const [c1,c2]=ceu(h),nevoa=mistura(c2,c1,.25),horizonte=alt*.82;
  // [quanto se vê a cor, base, altura, larguras, resolução (menor = mais borrado), janelas]
  const F=[[.2,horizonte*.80,.34,5,9,.4,0],[.42,horizonte*.88,.36,8,11,.55,0],[.7,horizonte*.99,.42,12,16,.9,1],[1,alt+3,.44,19,24,2,2]];
  return guardadas[id]=F.map(([forca,chao,max,lmin,lvar,res,jan],c)=>{
    const t=document.createElement('canvas');t.width=Math.ceil(wpx*res);t.height=Math.ceil(alt*res);const m=t.getContext('2d');m.scale(res,res);
    const frente=mistura(nevoa,mistura('#4a5f7e','#0a0e1e',n),forca),lat=mistura(frente,'#000000',.28),R=(x,y,w,hh,k)=>{m.fillStyle=k;m.fillRect(x,y,w,hh)};
    let x=-10+c*6,i=c*13+(esq?5:0);
    while(x<wpx){const lw=lmin+(i*13)%(lvar-lmin+1),lh=alt*(.13+((i*37)%11)/11*max),prof=1+c*2,topo=chao-lh;
      R(x,topo,lw,lh+4,frente);R(x+lw,topo+prof*.6,prof,lh,lat);
      if(c>1){m.fillStyle=mistura(frente,'#ffffff',.2*(1-n));m.beginPath();m.moveTo(x,topo);m.lineTo(x+prof,topo-prof*.6);m.lineTo(x+lw+prof,topo-prof*.6);m.lineTo(x+lw,topo);m.fill();
        if(i%3===0){R(x+lw*.2,topo-6,lw*.45,6,frente);R(x+lw*.4,topo-12,1,7,frente)}}
      if(jan)for(let yy=topo+3;yy<chao-3;yy+=2+jan*2.5)for(let xx=x+2;xx<x+lw-2;xx+=2+jan*2){const on=(Math.round(xx*7+yy*3+i))%7<3;R(xx,yy,jan,jan*1.4,n>.35&&on?(jan>1?'#ffd27a':'#c79f62'):mistura(frente,c2,(jan>1?.4:.25)*(1-n)))}
      x+=lw+prof+(i%3)*(c<2?0:2);i++}
    if(c<3){const v=m.createLinearGradient(0,chao-alt*.22,0,chao);v.addColorStop(0,nevoa+'00');v.addColorStop(1,nevoa+'cc');R(0,chao-alt*.22,wpx,alt*.22+6,v)}
    return t})}
function janela(esq,pos,larg,lado,z,alt){const h=hora(),n=noite(h),wpx=Math.round(larg*32),T=calmo?0:performance.now();
  const [a,b]=esq?P(0,pos+larg,z+alt):P(pos,0,z+alt);
  g.save();g.transform(1,.5*lado,0,1,a,b);
  g.fillStyle='#4a3a2c';g.fillRect(-7,-7,wpx+14,alt+14);g.fillStyle='#120e0b';g.fillRect(-3,-3,wpx+6,alt+6);
  g.beginPath();g.rect(0,0,wpx,alt);g.clip();
  const [c1,c2]=ceu(h),gr=g.createLinearGradient(0,0,0,alt*.8);gr.addColorStop(0,c1);gr.addColorStop(1,c2);g.fillStyle=gr;g.fillRect(0,0,wpx,alt);
  const dia=h>=6&&h<18.5,f=dia?(h-6)/12.5:((h+5.5)%24)/11.5,sx=wpx*(.1+.8*f),sy=alt*(.42-.3*Math.sin(Math.PI*f));
  if(!esq){const halo=g.createRadialGradient(sx,sy,3,sx,sy,22);halo.addColorStop(0,dia?'#fff2b0aa':'#dfe6f877');halo.addColorStop(1,'#ffffff00');g.fillStyle=halo;g.fillRect(sx-22,sy-22,44,44);g.fillStyle=dia?'#ffe08a':'#e8edf8';g.beginPath();g.arc(sx,sy,6,0,7);g.fill()}
  if(n>.3)for(let i=0;i<wpx/9;i++){g.fillStyle='rgba(255,255,255,'+(n*(.2+(i%4)*.16))+')';g.fillRect((i*47)%wpx,(i*23)%(alt*.4),i%5?1:1.6,i%5?1:1.6)}
  if(n<.6)for(let i=0;i<(esq?2:4);i++){const x=(i*97+30+T/(1400+i*300))%(wpx+70)-45,y=10+(i*11)%20,nu=g.createRadialGradient(x+18,y,2,x+18,y,22);nu.addColorStop(0,'#ffffffcc');nu.addColorStop(1,'#ffffff00');g.fillStyle=nu;g.save();g.translate(0,y*.62);g.scale(1,.38);g.fillRect(x-8,y-24,54,48);g.restore()}
  g.imageSmoothingEnabled=true;for(const camada of predios(wpx,alt,h,n,esq))g.drawImage(camada,0,0,wpx,alt);
  g.fillStyle=mistura('#545a66','#0b0d14',n);g.fillRect(0,alt-7,wpx,7);
  for(let i=0;i<(esq?3:8);i++){const ida=i%2,v=(i*71+T/(ida?38:55))%(wpx+20)-10,x=ida?v:wpx-v;g.fillStyle=n>.4?(ida?'#ff6b60':'#ffe9a0'):['#f4f4f4','#d6524c','#6e9bff'][i%3];g.fillRect(x,alt-(ida?3:6),n>.4?3:7,n>.4?1.6:2.6)}
  g.fillStyle='#ffffff0e';g.beginPath();g.moveTo(10,alt);g.lineTo(46,0);g.lineTo(66,0);g.lineTo(30,alt);g.fill();
  ceuExtra(esq,wpx,alt);
  const passo=wpx/(esq?2:5);g.fillStyle='#1b1511';for(let x=passo;x<wpx-4;x+=passo)g.fillRect(x-2,0,4,alt);g.fillStyle='#ffd9a033';for(let x=passo;x<wpx-4;x+=passo)g.fillRect(x-2,0,1,alt);
  g.restore();
  g.save();g.transform(1,.5*lado,0,1,a,b);g.fillStyle='#d8c4a6';g.fillRect(-9,alt+7,wpx+18,4);g.fillStyle='#8d775c';g.fillRect(-9,alt+11,wpx+18,3);g.restore()}
/* ---------- logo e quadros de premiação ---------- */
// Logo central: o meio da parede livre entre o canto e a janela
const MEIO=3.85;
function arandela(y){const [a,b]=P(0,y,98);
  for(const [dy,alt] of [[-4,-34],[6,58]]){const l=g.createLinearGradient(0,b+dy,0,b+dy+alt);l.addColorStop(0,'rgba(255,200,128,.42)');l.addColorStop(1,'rgba(255,200,128,0)');g.fillStyle=l;g.beginPath();g.moveTo(a-4,b+dy+2);g.lineTo(a+4,b+dy-2);g.lineTo(a+20,b+dy+alt-10);g.lineTo(a-20,b+dy+alt+10);g.fill()}
  cx(0,y-.12,.16,.24,12,'#c9955c',92)}
function letreiro(){
  // banho de luz suave na parede, simétrico em volta da marca
  const [la,lb]=P(0,MEIO,84);g.save();g.beginPath();[P(0,0,7),P(0,7.6,7),P(0,7.6,127),P(0,0,127)].forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p));g.clip();
  g.translate(la,lb);g.transform(1,-.5,0,1,0,0);const l=g.createRadialGradient(0,0,10,0,0,120);l.addColorStop(0,'rgba(255,196,124,.26)');l.addColorStop(1,'rgba(255,196,124,0)');g.scale(1,.62);g.fillStyle=l;g.fillRect(-130,-130,260,260);g.restore();
  arandela(MEIO-2.5);arandela(MEIO+2.5);
  if(!VERT.complete||!VERT.naturalWidth)return;
  // tinta da marca no tom da luz do ambiente
  const t=folha(VERT.naturalWidth,VERT.naturalHeight),m=t.getContext('2d');m.drawImage(VERT,0,0);m.globalCompositeOperation='source-in';const q=m.createLinearGradient(0,0,0,t.height);q.addColorStop(0,'#fff3df');q.addColorStop(1,'#ecd3ae');m.fillStyle=q;m.fillRect(0,0,t.width,t.height);
  const larg=94,alt=larg*t.height/t.width,[a,b]=P(0,MEIO+larg/64,79+alt/2);
  g.save();g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.transform(1,-.5,0,1,a,b);g.drawImage(t,0,0,larg,alt);g.restore()}
/* Quadros de faturamento, desenhados de frente (300 x 400) e depois aplicados na parede */
const MARCOS=[['notas','R$ 100 mil','R$ 100.000,00'],['ouro','R$ 1 milhão','R$ 1.000.000,00'],['proximo','R$ 10 milhões','R$ 10.000.000,00']];
const macio=k=>1-(1-Math.max(0,Math.min(1,k)))**3;
function premio(tipo,curto,longo,perto,p=1){const t=folha(600,800),c=t.getContext('2d');c.scale(2,2);
  const R=(x,y,w,h,k)=>{c.fillStyle=k;c.fillRect(x,y,w,h)},grad=(x0,y0,x1,y1,...k)=>{const l=c.createLinearGradient(x0,y0,x1,y1);k.forEach((q,i)=>l.addColorStop(i/(k.length-1),q));return l};
  const caminho=(...p)=>{c.beginPath();p.forEach((q,i)=>i?c.lineTo(...q):c.moveTo(...q));c.closePath()};
  R(0,0,300,400,'#08080a');R(3,3,294,394,'#26262b');R(6,6,288,388,'#121215');R(20,20,260,360,'#050506');R(23,23,254,354,grad(23,23,277,377,'#26272c','#17181b','#1e1f23'));
  if(tipo==='notas'){c.save();c.beginPath();c.rect(52,50,196,240);c.clip();R(52,50,196,240,'#15262c');let nn=0;
    const nota=(x,y,w,h,vira,n)=>{const q=macio((p-(nn++)/23*.62)/.3);if(q<=0)return;c.save();c.translate(x+w/2+(1-q)*30*(n%2?1:-1),y+h/2-(1-q)*330);c.rotate((1-q)*(n%3-1)*.9);if(vira){c.rotate(Math.PI/2);[w,h]=[h,w]}const a=-w/2,b=-h/2;
      R(a,b,w,h,'#1f5467');R(a+1.8,b+1.8,w-3.6,h-3.6,grad(a,b,a+w,b+h,...[['#c4e8ef','#8fcbdb'],['#a9dbe6','#7fc0d2'],['#d6f0f3','#9bd2df']][n%3]));
      c.save();c.beginPath();c.rect(a+2,b+2,w-4,h-4);c.clip();c.strokeStyle='#ffffff55';c.lineWidth=.8;for(let r=6;r<w;r+=5){c.beginPath();c.arc(a+w*.42,b+h*.55,r,0,7);c.stroke()}
      const px=a+w*.4,py=b+h;c.fillStyle='#5f9fb3';c.beginPath();c.ellipse(px,py,h*.4,h*.32,0,0,7);c.fill();c.fillStyle='#d3ecf0';c.beginPath();c.ellipse(px,b+h*.5,h*.17,h*.23,0,0,7);c.fill();c.fillStyle='#4a879c';c.beginPath();c.ellipse(px,b+h*.33,h*.21,h*.15,0,Math.PI,0);c.fill();c.fillRect(px-h*.21,b+h*.32,h*.06,h*.2);c.fillRect(px+h*.15,b+h*.32,h*.06,h*.2);c.restore();
      c.fillStyle='#2f6f86';c.font='bold '+h*.36+'px system-ui,sans-serif';c.textAlign='right';c.fillText('100',a+w-5,b+h-6);c.font='bold '+h*.24+'px system-ui,sans-serif';c.textAlign='left';c.fillText('100',a+4,b+h*.28);
      if(n%2===0){R(a+w*.62,b,2.2,h,'#f0c23c');R(a+w*.68,b,2.2,h,'#f0c23c')}c.restore()};
    let n=0;for(let l=0;l<5;l++)for(let k=-1;k<3;k++)nota(52+k*98+(l%2?-44:0),50+l*48,98,48,false,n++);
    nota(200,50,48,96,true,2);nota(52,146,48,96,true,4);nota(152,194,48,96,true,1);c.restore();c.strokeStyle='#0009';c.lineWidth=2;c.strokeRect(52,50,196,240)}
  if(tipo==='ouro'){R(23,23,254,354,grad(23,23,277,377,'#8fa3bb','#c9d3de','#6d7c90','#2a2d34'));for(const [x,y,r] of [[80,70,50],[150,50,60],[230,110,55],[70,210,40]]){const l=c.createRadialGradient(x,y,4,x,y,r);l.addColorStop(0,'#ffffffa0');l.addColorStop(1,'#ffffff00');c.fillStyle=l;c.fillRect(23,23,254,270)}R(23,290,254,87,grad(0,280,0,377,'#1a1b1f00','#17181c','#141518'));
    c.save();{const q=Math.max(0,Math.min(1,p/.34)),cai=p<.34?-(1-q*q)*340:-Math.abs(Math.sin((p-.34)*18))*16*Math.max(0,1-(p-.34)*4);c.translate(150,170+cai);c.rotate(.1+(p<.34?(1-q)*.5:0))}c.fillStyle='#0006';caminho([-58,112],[62,112],[72,-80],[56,-96]);c.fill();
    caminho([-44,-104],[44,-104],[52,78],[-52,78]);c.fillStyle=grad(-50,-104,50,78,'#ffe48a','#f1b72c','#ffd966','#d8951a');c.fill();
    caminho([-52,78],[52,78],[60,112],[-60,112]);c.fillStyle=grad(0,78,0,112,'#c47f10','#8a5406');c.fill();caminho([44,-104],[54,-94],[60,112],[52,78]);c.fillStyle='#a86a0c';c.fill();
    c.strokeStyle='#fff2bd';c.lineWidth=2;caminho([-39,-98],[39,-98],[46,72],[-46,72]);c.stroke();
    c.textAlign='center';const g1=(q,y,f)=>{c.font='bold '+f+'px system-ui,sans-serif';c.fillStyle='#fff0b0';c.fillText(q,.8,y+1);c.fillStyle='#9a6208';c.fillText(q,0,y)};g1('999,9',-58,20);g1('FINE',-22,24);g1('GOLD',4,24);g1('1000 g',50,18);if(p>.42&&p<.95){caminho([-44,-104],[44,-104],[52,78],[-52,78]);c.clip();const u=-150+(p-.42)/.53*330;c.fillStyle='#ffffff99';caminho([u,-110],[u+26,-110],[u-24,90],[u-50,90]);c.fill()}c.restore()}
  if(tipo==='proximo'){const pr=PROG*macio(p);c.save();c.translate(150,perto?142:150);c.lineJoin='round';c.lineWidth=3;
    const FACES=[['#33353d','#4f7be0',[-46,-58],[46,-58],[80,-18],[0,82],[-80,-18]],['#3f424b','#8fb1ff',[-46,-58],[0,-58],[-28,-18],[-80,-18]],['#2b2d34','#3f66c4',[0,-58],[46,-58],[80,-18],[28,-18]],['#484b55','#c4d6ff',[-28,-18],[0,-58],[28,-18]],['#373a42','#6e9bff',[-28,-18],[28,-18],[0,82]]];
    const pinta2=n=>FACES.forEach(([a,b,...q])=>{caminho(...q);c.fillStyle=n?b:a;c.fill();c.strokeStyle=n?'#e4edff':'#5a5d68';c.stroke()});pinta2(0);c.save();c.beginPath();c.rect(-90,84-142*pr,180,150*pr+2);c.clip();pinta2(1);c.restore();c.fillStyle='#fff';c.fillRect(-Math.min(78,80*(pr<.7?pr/.7:1)),83-142*pr,2*Math.min(78,80*(pr<.7?pr/.7:1)),1.6);c.restore();
    const by=perto?282:262,bh=perto?7:16;c.fillStyle='#34363e';c.beginPath();c.roundRect(52,by,196,bh,bh/2);c.fill();c.fillStyle='#6e9bff';c.beginPath();c.roundRect(52,by,Math.max(bh,196*pr),bh,bh/2);c.fill();
    c.fillStyle='#fff';c.textAlign='left';if(perto){c.font='600 12px "Plus Jakarta Sans",sans-serif';c.fillText('Próximo marco',52,268);c.textAlign='right';c.fillText((pr*100).toFixed(1).replace('.',',')+'%',248,268);c.textAlign='left';c.fillStyle='#9a9daa';c.font='500 11px "Plus Jakarta Sans",sans-serif';c.fillText('R$ '+(TOTAL/1e6*macio(p)).toFixed(2).replace('.',',')+' mi',52,306);c.textAlign='right';c.fillText('R$ 10 mi',248,306)}}
  const cor=tipo==='proximo'&&!perto?'#d5d8e2':'#fff';c.fillStyle=cor;
  if(perto){c.font='600 12px system-ui,sans-serif';c.textAlign='right';c.fillText(longo,248,344);if(LOGO.naturalWidth){c.drawImage(LOGO,52,334.5,74,74*LOGO.naturalHeight/LOGO.naturalWidth);c.globalAlpha=1}}
  else{let f=36;c.textAlign='center';do c.font='700 '+f--+'px system-ui,sans-serif';while(c.measureText(curto).width>196);c.fillText(curto,150,346)}
  c.fillStyle='#ffffff0b';caminho([23,23],[120,23],[23,230]);c.fill();return t}
const PLACA={L:1.62,alto:69,z:44,x:[12.17,14.09,16.01]};
function placas(){g.save();g.beginPath();[P(11.2,0,7),P(W,0,7),P(W,0,127),P(11.2,0,127)].forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p));g.clip();MARCOS.forEach(([t,a,b],i)=>{const x=PLACA.x[i],w=PLACA.L*32;paredeF(x+.1,PLACA.L,PLACA.z-5,PLACA.alto,'#0006');
  const [px,py]=P(x,0,PLACA.z+PLACA.alto);
  // foco de luz em cima de cada quadro
  const [fa,fb]=P(x+PLACA.L/2,0,PLACA.z+PLACA.alto+9);g.save();g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.transform(1,.5,0,1,px,py);g.drawImage(premio(t,a,b),0,0,w,PLACA.alto);g.restore();
  const l=g.createRadialGradient(fa,fb,2,fa,fb,42);l.addColorStop(0,'rgba(255,206,140,.3)');l.addColorStop(1,'rgba(255,206,140,0)');g.fillStyle=l;g.fillRect(fa-42,fb-42,84,84);cx(x+PLACA.L/2-.2,0,.4,.14,3,'#c9955c',PLACA.z+PLACA.alto+8)});g.restore()}
/* ---------- luz quente ---------- */
function luz(x,y,raio,forca){const [a,b]=P(x,y),l=g.createRadialGradient(a,b,4,a,b,raio);l.addColorStop(0,'rgba(255,176,92,'+forca+')');l.addColorStop(1,'rgba(255,176,92,0)');g.save();g.translate(a,b);g.scale(1,.55);g.translate(-a,-b);g.fillStyle=l;g.fillRect(a-raio,b-raio,raio*2,raio*2);g.restore()}
function luminaria(x,y){const [a,b]=P(x,y,150),[c,d]=P(x,y,128);g.strokeStyle='#3a3029';g.beginPath();g.moveTo(a,b);g.lineTo(c,d);g.stroke();g.fillStyle='#2a221d';g.beginPath();g.moveTo(c-10,d+8);g.lineTo(c-4,d);g.lineTo(c+4,d);g.lineTo(c+10,d+8);g.fill();g.fillStyle='#ffd08a';g.fillRect(c-8,d+8,16,2)}
/* ---------- plantas ---------- */
const plantas={};
function folhagem(tipo){if(plantas[tipo])return plantas[tipo];const t=document.createElement('canvas');t.width=30;t.height=44;const c=t.getContext('2d');
  const el=(x,y,rx,ry,rot,cor)=>{c.fillStyle=cor;c.beginPath();c.ellipse(x,y,rx,ry,rot,0,7);c.fill()};
  if(tipo==='espada'){[[9,-.28,'#2f7a4a'],[21,.28,'#2f7a4a'],[12,-.12,'#3f9a5b'],[18,.14,'#46a864'],[15,0,'#58bd76']].forEach(([x,r,cor],i)=>{el(x,i===4?18:21,2.6,i===4?14:12,r,cor);el(x,i===4?18:21,.5,i===4?12:10,r,'#a8dc9a')})}
  else{[[8,24,6,4.5,-.5,'#2c6e43'],[22,23,6,4.5,.5,'#2c6e43'],[15,26,6,5,0,'#35804f'],[10,15,6,4.5,-.8,'#3f9a5b'],[21,14,6,4.5,.8,'#3f9a5b'],[15,19,6,5,0,'#4cae69'],[15,8,5,6,0,'#5fc07a']].forEach(([x,y,rx,ry,r,cor])=>{el(x,y,rx,ry,r,cor);c.strokeStyle='#a8dc9a';c.lineWidth=.8;c.beginPath();c.moveTo(x-Math.cos(r)*rx*.7,y-Math.sin(r)*rx*.7);c.lineTo(x+Math.cos(r)*rx*.7,y+Math.sin(r)*rx*.7);c.stroke()})}
  // vaso
  c.fillStyle='#d9d4c8';c.beginPath();c.moveTo(8,31);c.lineTo(22,31);c.lineTo(20,42);c.lineTo(10,42);c.fill();c.fillStyle='#b5afa1';c.fillRect(17,32,3,10);el(15,31,7.5,2.6,0,'#eeeae0');el(15,31,5.5,1.6,0,'#4a3526');
  // bordas duras e contorno
  const d=c.getImageData(0,0,30,44);for(let i=3;i<d.data.length;i+=4)d.data[i]=d.data[i]>110?255:0;c.putImageData(d,0,0);
  const s=document.createElement('canvas');s.width=32;s.height=46;const m=s.getContext('2d');[[0,1],[2,1],[1,0],[1,2]].forEach(([x,y])=>m.drawImage(t,x,y));m.globalCompositeOperation='source-in';m.fillStyle='#0f1a14';m.fillRect(0,0,32,46);m.globalCompositeOperation='source-over';m.drawImage(t,1,1);return plantas[tipo]=s}
function planta(x,y,tipo='folha'){obj(x+y+.6,()=>{if(x===.12&&y===.35&&pres.festa&&pres.festa[0]!=='doze')return;const [a,b]=P(x+.3,y+.3);g.fillStyle='#0004';g.beginPath();g.ellipse(a,b,15,7,0,0,7);g.fill();g.imageSmoothingEnabled=false;g.drawImage(folhagem(tipo),a-24,b-63,48,69)},x===.12&&y===.35)}
function fundo(){
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const n=(x*7+y*13)%5;chapa(x,y,1,1,['#946439','#9e6d40','#996a3e','#a47345','#905f36'][n]);
    g.strokeStyle='#6a4427';g.beginPath();g.moveTo(...P(x,y+.5));g.lineTo(...P(x+1,y+.5));g.moveTo(...P(x+((y%2)?.3:.7),y));g.lineTo(...P(x+((y%2)?.3:.7),y+.5));g.stroke()}
  const h=hora(),n=noite(h);if(n>0)chapa(0,0,W,H,'rgba(38,16,8,'+(.3*n)+')');
  const tap=(x,y,w,d,c)=>{chapa(x,y,w,d,tom(c,.7));chapa(x+.18,y+.18,w-.36,d-.36,c);chapa(x+.4,y+.4,w-.8,d-.8,tom(c,1.1))};
  tap(5.9,.6,5.4,4.7,'#24503d');tap(12.1,.6,5.5,4.7,'#2b3a66');
  tap(.35,7.65,5.8,5.15,'#53242a');tap(6.6,7.65,5.7,5.15,'#23304a');tap(12.9,7.8,4.8,4.9,'#5a4120');
  TIME.equipe.forEach(f=>tap(VAGA[f.vaga],13.95,4.1,3.85,tom(f.cor,.36)));
  const AL=132;
  poly([P(0,0),P(W,0),P(W,0,AL),P(0,0,AL)],'#3b322c');poly([P(0,0),P(0,H),P(0,H,AL),P(0,0,AL)],'#302925');
  paredeF(0,W,0,7,'#1d1612');paredeE(0,H,0,7,'#1d1612');
  paredeF(0,W,AL,6,'#6b5a4b');paredeE(0,H,AL,6,'#574a3f');paredeF(0,W,AL-4,2,'#ffc67a');paredeE(0,H,AL-4,2,'#d9a15e');
  letreiro();
  placas();
  const forca=.2+.14*n;[[2.8,2.9],[8.6,2.6],[14.8,2.6],[3.2,10.2],[9.4,10.2],[15.3,10.2]].forEach(([x,y])=>luz(x,y,120,forca));
}
function vidro(x,y,n,eixo){for(let i=0;i<n;i++){const X=eixo==='x'?x+i:x,Y=eixo==='y'?y+i:y,w=eixo==='x'?1:.1,d=eixo==='y'?1:.1;
  obj(X+Y+(w+d)/2,()=>{cx(X,Y,w,d,6,'#2b2e38');const a=eixo==='x'?[P(X,Y,6),P(X+1,Y,6),P(X+1,Y,30),P(X,Y,30)]:[P(X,Y,6),P(X,Y+1,6),P(X,Y+1,30),P(X,Y,30)];poly(a,'#a9c4ff1c','#a9c4ff66');cx(X,Y,w,d,2,'#c9d4ea',30)})}}
// divisórias: Vendas x Atendimento e as duas salas
vidro(11.65,.3,5,'y');
vidro(.2,7.35,4,'x');vidro(6.5,7.35,4,'x');vidro(6.4,7.45,5,'y');vidro(12.5,7.45,5,'y');
function mesa(x,y,c,_,extra){obj(x+y+2,t=>{const quem=donoMesa(x,y),ligada=!!(quem&&(pres.on[quem]==='posto'||pres.on[quem]==='extra'));sombra(x,y,2.6,1);
  cx(x+.1,y+.1,.15,.8,18,'#2b2e38');cx(x+2.35,y+.1,.15,.8,18,'#2b2e38');cx(x,y,2.6,1,5,c,18);
  for(const mx of [x+.2,x+1.4]){cx(mx+.35,y+.25,.25,.18,7,'#2b2e38',23);cx(mx,y+.18,.95,.12,26,'#22242c',29);
    poly([P(mx+.07,y+.31,32),P(mx+.88,y+.31,32),P(mx+.88,y+.31,52),P(mx+.07,y+.31,52)],ligada?'#0d1b33':'#111319');
    if(ligada)for(let i=0;i<5;i++){const l=((Math.floor(t/400)+i*3)%6)/11+.2;poly([P(mx+.14,y+.31,35+i*3.4),P(mx+.14+l,y+.31,35+i*3.4),P(mx+.14+l,y+.31,36.5+i*3.4),P(mx+.14,y+.31,36.5+i*3.4)],['#5cd08a','#6e9bff','#f2b544'][i%3])}}
  cx(x+.85,y+.62,.85,.24,2,'#dfe3ea',23);if(!ligada)for(const mx of [x+.2,x+1.4])poly([P(mx+.36+Math.sin(t/2300+mx)*.2,y+.31,41+Math.sin(t/1700+mx)*6),P(mx+.6+Math.sin(t/2300+mx)*.2,y+.31,41+Math.sin(t/1700+mx)*6),P(mx+.6+Math.sin(t/2300+mx)*.2,y+.31,43+Math.sin(t/1700+mx)*6),P(mx+.36+Math.sin(t/2300+mx)*.2,y+.31,43+Math.sin(t/1700+mx)*6)],'#4a5a80');cx(x+1.85,y+.65,.18,.2,2,'#dfe3ea',23);extra&&extra()},true)}
// cadeira de escritório: base com rodízios, pistão, assento, braços e encosto. lado 1 = encosto na frente (pessoa de costas)
function pes(x,y){const [a,b]=P(x+.31,y+.31);g.fillStyle='#0003';g.beginPath();g.ellipse(a,b+1,15,7,0,0,7);g.fill();g.strokeStyle='#23252d';g.lineWidth=2.4;for(let i=0;i<5;i++){const w=i*1.2566+.5,u=a+Math.cos(w)*12,v=b+Math.sin(w)*6;g.beginPath();g.moveTo(a,b-5);g.lineTo(u,v-1);g.stroke();g.fillStyle='#0f1015';g.fillRect(u-1.5,v-1,3,3)}g.strokeStyle='#6a7080';g.lineWidth=3;g.beginPath();g.moveTo(a,b-5);g.lineTo(a,b-12);g.stroke();g.lineWidth=1}
function assento(x,y,c){pes(x,y);cx(x,y,.62,.62,5,c,11);cx(x-.06,y+.12,.07,.4,3,'#23252d',23);cx(x-.05,y+.28,.05,.08,9,'#23252d',14);cx(x+.61,y+.12,.07,.4,3,'#23252d',23);cx(x+.62,y+.28,.05,.08,9,'#23252d',14)}
function costa(x,y,c){cx(x+.26,y+.02,.1,.06,8,'#23252d',13);cx(x+.03,y,.56,.11,23,c,19);cx(x+.13,y,.36,.11,4,tom(c,.8),42)}
function cadeira(x,y,c,k){obj(k??x+y+.5,()=>assento(x,y,c))}
function encosto(x,y,c){obj(x+y+1.55,()=>costa(x,y+.62,c))}
function caixaSapato(x,y,z,c){cx(x,y,.75,.5,8,c,z);cx(x-.02,y-.02,.79,.54,3,tom(c,1.15),z+8);poly([P(x+.2,y+.52,z+2),P(x+.55,y+.52,z+2),P(x+.55,y+.52,z+6),P(x+.2,y+.52,z+6)],'#f4f4f4')}
// REUNIÃO: mesa de madeira arredondada e seis cadeiras de escritório
const LUGAR=[1.9,3,4.1];
for(const x of LUGAR){obj(x+1.45+.5,()=>{costa(x,1.34,'#3a4152');assento(x,1.45,'#3a4152')});cadeira(x,3.95,'#3a4152',x+3.95+.85);encosto(x,3.95,'#3a4152')}
obj(6.6,()=>{const cxm=3.31,cym=2.98,ra=1.72,rb=.8,vol=(a,b,z)=>Array.from({length:48},(_,i)=>{const w=i*Math.PI/24,c=Math.cos(w),s=Math.sin(w),q=.42;return P(cxm+Math.sign(c)*Math.abs(c)**q*a,cym+Math.sign(s)*Math.abs(s)**q*b,z)});
  semSombra||poly(vol(ra+.1,rb+.1,0),'#0004');for(const x of [2.3,3.9]){cx(x-.15,2.65,.7,.7,3,'#23252d');cx(x+.05,2.82,.3,.34,14,'#2f323c',3)}
  poly(vol(ra,rb,16),'#4a2d1a');poly(vol(ra,rb,18),'#5d3a22');poly(vol(ra,rb,20),'#6b4529');poly(vol(ra,rb,22),'#a8713f','#c08a54');poly(vol(ra-.12,rb-.12,22),'#b57c48');
  g.strokeStyle='#9c6737';for(const d of [-.4,-.12,.18,.46]){g.beginPath();g.moveTo(...P(cxm-ra+.32,cym+d,22));g.lineTo(...P(cxm+ra-.32,cym+d,22));g.stroke()}
  cx(2.8,2.86,1,.24,1,'#23252d',22);
  if(clima>.02){g.save();g.globalAlpha=clima;for(const x of LUGAR)for(const y of [2.4,3.32])cx(3.15+(x+.1-3.15)*clima,2.86+(y-2.86)*clima,.4,.26,.8,'#fffdf6',22.5);g.restore()}
  const [a,b]=P(3.31,2.98,23);mapa(g,['..l.l..','.lglgl.','lgglggl','.gglgg.','..www..','..www..'],{l:'#6cc985',g:'#3f9a5b',w:'#f4efe6'},a-7,b-12,2)},true,'mesa');
// aparador sob a marca, no eixo dela
obj(2.3,()=>{sombra(.02,MEIO-1.55,.5,3.1);cx(.04,MEIO-1.55,.5,3.1,20,'#6b452a',2);for(const d of [-.52,.52]){const [a,b]=P(.55,MEIO+d,20),[c2,d2]=P(.55,MEIO+d,3);g.strokeStyle='#3e2616';g.beginPath();g.moveTo(a,b);g.lineTo(c2,d2);g.stroke()}
  for(let i=0;i<3;i++)cx(.18,MEIO-.55+i*.24,.13,.13,5,'#f4efe6',22);cx(.12,MEIO+.6,.32,.6,3,'#4c72c4',22);cx(.14,MEIO+.64,.28,.52,3,'#d9b98f',25)});
obj(2.31,()=>{cx(.14,MEIO-1.2,.32,.4,15,'#2b2e38',22);cx(.46,MEIO-1.12,.03,.22,5,'#c9d4ea',30);cx(.4,MEIO-1.06,.12,.12,4,'#f4efe6',22)},false,'cafe');
planta(.12,.35);planta(.12,6.62);
// ATENDIMENTO
mesa(7.3,2.2,'#e8e4da',false);cadeira(8.25,3.55,'#2fae72');encosto(8.25,3.55,'#2fae72');
obj(12,()=>{sombra(10.2,1,.8,2.4);cx(10.2,1,.8,2.4,18,'#e8e4da');[1.15,1.9,2.65].forEach(y=>caixaSapato(10.23,y,18,'#c9a579'))},false,'caixas');
planta(11,4.2);
// VENDAS
mesa(13.3,2.2,'#c9a579',true);cadeira(14.25,3.55,'#3b6fe0');encosto(14.25,3.55,'#3b6fe0');
obj(19.5,()=>{sombra(16.4,2.3,.8,.8);cx(16.4,2.3,.8,.8,16,'#e8e4da');cx(16.5,2.4,.6,.6,2,'#6e9bff',16)});
obj(19.51,()=>tenis(16.8,2.72,19,'cafe',1.6),false,'ross');
planta(17.25,5.15,'espada');
// SALAS DOS DONOS (Paulo e Lucas)
let ataNova=false;
function placaMesa(t,x,y){const [a,b]=P(x,y,18);g.save();g.transform(1,.5,0,1,a,b);g.fillStyle='#e8c26a';g.fillRect(-19,0,38,10);g.fillStyle='#fbe7b0';g.fillRect(-19,0,38,1);g.fillStyle='#2a1c10';g.font='bold 7.5px system-ui,sans-serif';g.textAlign='center';g.fillText(t,0,7.8);g.restore()}
// notebook de alumínio fino, aberto para o dono; vemos as costas da tampa
function notebook(x,y,z,cor,esp){const b=tom(cor,.5),luz=tom(cor,1.55);cx(x,y,.92,.56,esp,cor,z);chapa(x+.1,y+.08,.72,.24,'#15161b',z+esp);chapa(x+.3,y+.36,.32,.14,tom(cor,.85),z+esp);
  const t=[P(x,y+.56,z+esp),P(x+.92,y+.56,z+esp),P(x+.92,y+.66,z+esp+21),P(x,y+.66,z+esp+21)];poly(t,cor,b);{const l=g.createLinearGradient(0,t[2][1],0,t[0][1]);l.addColorStop(0,'#ffffff30');l.addColorStop(.55,'#ffffff08');l.addColorStop(1,'#00000038');poly(t,l)}
  g.strokeStyle=luz;g.lineWidth=1;g.beginPath();g.moveTo(...t[0]);g.lineTo(...t[3]);g.lineTo(...t[2]);g.stroke();
  // a marca no centro da tampa, tom sobre tom, polida no próprio metal
  if(MARCA.naturalWidth){const [o,q,,u]=[t[3],t[2],0,t[0]],k=.2,h=k*Math.hypot(q[0]-o[0],q[1]-o[1])*MARCA.naturalHeight/MARCA.naturalWidth/Math.hypot(u[0]-o[0],u[1]-o[1]);
    if(!notebook.marca){const m=notebook.marca=folha(MARCA.naturalWidth,MARCA.naturalHeight),c=m.getContext('2d');c.drawImage(MARCA,0,0);c.globalCompositeOperation='source-in';const l=c.createLinearGradient(0,0,0,m.height);l.addColorStop(0,'#1b1d24');l.addColorStop(1,'#000');c.fillStyle=l;c.fillRect(0,0,m.width,m.height)}
    g.save();g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.transform(q[0]-o[0],q[1]-o[1],u[0]-o[0],u[1]-o[1],o[0],o[1]);g.drawImage(notebook.marca,(1-k)/2,(1-h)/2,k,h);g.restore()}}
const MACS={paulo:['#3a4560',1.4],lucas:['#a9abb2',2.4]};
function papeis(x,y,z){chapa(x+.05,y+.06,.62,.72,'#0004',z);const folhaP=(dx,dy,h,c)=>cx(x+dx,y+dy,.56,.7,.8,c,z+h);folhaP(.1,-.02,0,'#ded8ca');folhaP(.03,.05,1.2,'#ebe6da');folhaP(0,0,2.4,'#fffdf6');
  const l=(a,b,w,h,c)=>chapa(x+a,y+b,w,h,c,z+3.4);l(.06,.07,.3,.08,'#3b6fe0');l(.06,.2,.44,.035,'#a9a498');l(.06,.28,.38,.035,'#a9a498');for(let i=0;i<4;i++)l(.07+i*.1,.56-i*.05,.07,.08+i*.05,['#6e9bff','#5cd08a','#f2b544','#f0605a'][i])}
function sala(x,quem,couro,nome,tampo){
  obj(x+2+8.2,()=>{cx(x+1.95,8.15,.9,.75,14,'#241a16');cx(x+1.95,8.05,.9,.16,46,couro);cx(x+1.85,8.2,.14,.6,8,couro,14);cx(x+2.8,8.2,.14,.6,8,couro,14)});
  obj(x+2.4+8.95,()=>fora||pres.on[quem]!=='posto'||troca?.ids.includes(quem)||gente(x+2.4,8.75+(festejo?-.05*Math.abs(Math.sin(performance.now()/160)):0),18,quem,'sentado'),true);
  obj(x+2.4+10.2,()=>{sombra(x+.8,9.35,3.2,1.15);cx(x+.85,9.4,.45,1,20,tampo);cx(x+3.45,9.4,.45,1,20,tampo);cx(x+1.3,10.3,2.15,.1,17,tom(tampo,.85),3);
    cx(x+.75,9.3,3.3,1.2,6,tom(tampo,1.25),20);
    notebook(x+1.95,9.42,26,...MACS[quem]);cx(x+3.5,9.95,.18,.18,6,'#f4efe6',26);cx(x+3.35,9.45,.45,.08,11,'#c9955c',26);placaMesa(nome,x+2.4,10.4)});
  obj(x+2.4+10.21,()=>{papeis(x+.92,9.52,26);if(ataNova&&!semSombra){const [a,b]=P(x+1.5,9.55,32);g.fillStyle='#160f0c';g.beginPath();g.arc(a,b,4.4,0,7);g.fill();g.fillStyle='#f0605a';g.beginPath();g.arc(a,b,3.2,0,7);g.fill()}},true,'papel-'+quem);
  cadeira(x+1.4,11.2,couro);encosto(x+1.4,11.2,couro);cadeira(x+3.3,11.2,couro);encosto(x+3.3,11.2,couro)}
// quem está de férias deixa guarda-sol, mala, coco e um cartaz com o dia da volta
function cartazFerias(x,quem){const [a,b]=P(x+2.45,9.9,40),v=TIME.ferias[quem];g.save();g.translate(a,b);
  g.fillStyle='#0d0d12';g.fillRect(-27,-13,54,27);g.fillStyle='#fbe7b0';g.fillRect(-25,-11,50,23);g.fillStyle='#2a1c10';g.textAlign='center';g.font='bold 9px system-ui,sans-serif';g.fillText('FÉRIAS',0,-1);g.font='600 7.5px system-ui,sans-serif';g.fillText('volta '+v.slice(8)+'/'+v.slice(5,7),0,9);g.restore()}
function praia(x){const px=x+1.55,py=8.5,[a,b]=P(px,py,0),[,t]=P(px,py,92);g.strokeStyle='#e8e4da';g.lineWidth=2;g.beginPath();g.moveTo(a,b);g.lineTo(a,t);g.stroke();
  for(let i=0;i<6;i++){g.fillStyle=i%2?'#fbf6e8':'#f0605a';g.beginPath();g.moveTo(a,t-16);g.lineTo(a-36+i*12,t+7);g.lineTo(a-24+i*12,t+7);g.fill()}
  cx(x+3.15,8.35,.7,.35,19,'#2a9d8f');cx(x+3.35,8.45,.3,.12,4,'#1d1f27',19);cx(x+3.27,8.35,.07,.36,20,'#e9c46a');cx(x+3.64,8.35,.07,.36,20,'#e9c46a');
  cx(x+1.05,9.95,.24,.24,8,'#6b452a',26);const [u,v]=P(x+1.17,10.07,34);g.strokeStyle='#f2b544';g.lineWidth=1.5;g.beginPath();g.moveTo(u,v);g.lineTo(u+5,v-9);g.stroke()}
function ferias(x,quem){obj(x+2.4+8.96,()=>{if(pres.on[quem]==='ferias')praia(x)},true);obj(x+2.4+10.22,()=>{if(pres.on[quem]==='ferias')cartazFerias(x,quem)},true)}
sala(.2,'paulo','#7a2f34','PAULO','#5a3622');ferias(.2,'paulo');
// aparador do Paulo, sob a janela: robô, tênis e troféu
obj(9.2,()=>{sombra(.1,8.15,.62,3.9);cx(.1,8.15,.62,3.9,20,'#6a4129',2);for(const y of [9.45,10.75]){const [a,b]=P(.73,y,20),[c,e]=P(.73,y,3);g.strokeStyle='#3a2215';g.beginPath();g.moveTo(a,b);g.lineTo(c,e);g.stroke()}
  cx(.2,9.72,.44,.8,3,'#f4efe6',22)});
obj(9.21,()=>robo(.42,8.8,22),false,'robo');obj(9.22,()=>tenis(.42,10.12,25,'preto',1.5),false,'ross2');obj(9.23,()=>trofeu(.42,11.45,22),false,'trofeu');
obj(19,()=>{sombra(5.35,10.4,.7,1.9);cx(5.35,10.4,.75,1.9,13,'#7a2f34');cx(5.95,10.4,.18,1.9,28,'#7a2f34');cx(5.35,10.4,.75,.18,19,'#8a3a40');cx(5.35,12.12,.75,.18,19,'#8a3a40')});
sala(6.4,'lucas','#2f3f66','LUCAS','#4a3426');ferias(6.4,'lucas');
obj(17.5,()=>{sombra(6.6,8,.8,1);cx(6.6,8,.8,1,30,'#4b515e');cx(7.4,8.2,.05,.6,18,'#6a7180',6);const [a,b]=P(7.46,8.5,17);g.fillStyle='#e8c26a';g.beginPath();g.arc(a,b,4,0,7);g.fill();
  for(let i=0;i<4;i++)cx(6.75,8.2+i*.18,.5,.12,3,'#5cd08a',30)},false,'cofre');
obj(22.6,()=>{sombra(11.55,9.6,.6,2);cx(11.6,9.6,.6,2,28,'#4a2f20');cx(11.65,9.75,.45,.5,16,'#2b2e38',28);cx(11.75,9.85,.25,.25,5,'#f4efe6',44);for(let i=0;i<3;i++)cx(11.7,10.5+i*.3,.4,.18,14,['#6e9bff','#f2b544','#5cd08a'][i],28)},false,'pastas');
planta(.3,12.25);planta(6.65,12.1,'espada');
// OPERAÇÃO
const PAINEL={x:15.02,y:8.25,w:2.55,z:9,h:66};
// cada tela: rótulo, número, legenda, cor, desenho
const TELAS=[]; // preenchidas em dados.js
obj(23.8,t=>{const {x,y,w,z,h}=PAINEL,px=w*32;sombra(x,y,w,.4);for(const u of [x+.25,x+w-.4])cx(u,y-.05,.15,.42,2,'#23252d'),cx(u,y+.05,.15,.12,z,'#2f323c');cx(x,y,w,.18,h,'#1b1d25',z);
  const [a,b]=P(x,y+.19,z+h),n=calmo?0:Math.floor(t/5200)%TELAS.length,k=calmo?1:Math.min(1,(t%5200)/420),[r,v,l,c,des]=TELAS[n];
  g.save();g.transform(1,.5,0,1,a,b);g.fillStyle='#0b1730';g.fillRect(3,3,px-6,h-6);g.beginPath();g.rect(3,3,px-6,h-6);g.clip();g.globalAlpha=k;g.translate((1-k)*10,0);
  g.fillStyle='#a9c4ff';g.font='600 7px "Plus Jakarta Sans",system-ui,sans-serif';g.fillText(r,8,13);g.fillStyle=c;g.font='600 '+(v.length>3?16:20)+'px "Plus Jakarta Sans",system-ui,sans-serif';g.fillText(v,8,32.5);g.fillStyle='#f4f6fb';g.font='500 6.5px "Plus Jakarta Sans",system-ui,sans-serif';g.fillText(l,8,40);des();
  g.translate(-(1-k)*10,0);g.globalAlpha=1;for(let i=0;i<4;i++){g.fillStyle=i===n?'#fff':'#ffffff44';g.fillRect(px-23+i*4.5,57.5,3,1.6)}g.restore()},true,'painel');
mesa(14,9.8,'#c9a579',false);cadeira(14.95,11.15,'#e59a2f');encosto(14.95,11.15,'#e59a2f');
planta(17.1,10.9,'espada');

/* ---------- retratos ---------- */
const COR={vendas:'#6e9bff',atend:'#5cd08a',oper:'#f2b544'};
function retrato(cv,q){const eu=PESSOAS[q]?.rosto;if(eu){const casa=G[q]&&(pres.on[q]==='casa'||pres.on[q]==='almoco');return GENTE.rosto(cv,casa?{...eu,lar:1,fundo:'#c08a62',roupa:'#7d8bb0',traje:'moletom',extra:''}:eu)}const lar=G[q]&&(pres.on[q]==='casa'||pres.on[q]==='almoco'),o=lar?{...PESSOAS[q],roupa:'#7d8bb0',det:/longo|solto/.test(PESSOAS[q].det)?'solto':''}:PESSOAS[q];cv.width=cv.height=32;const c=cv.getContext('2d'),r=(x,y,w,h,k)=>{c.fillStyle=k;c.fillRect(x,y,w,h)};
  const cf=COR[q]||{paulo:'#c4565e',lucas:'#7f93d6'}[q];r(0,0,32,32,tom(cf,.32));r(3,3,26,26,tom(cf,.4));if(lar){r(3,3,26,26,'#4a3527');r(20,5,8,9,'#141d3d');r(24,5,1,9,'#6b4a30');r(22,7,1,1,'#ffe9a0');r(3,19,26,10,'#6b4a3a')}
  if(o.det==='longo'||o.det==='solto'){r(7,8,18,20,o.cabelo)}
  r(6,26,20,6,o.roupa);r(8,24,16,3,o.roupa);r(6,26,4,6,tom(o.roupa,.75));if(lar)for(let i=11;i<25;i+=4)r(i,26,1,6,'#c9d4ea');r(13,23,6,4,tom(o.pele,.85));r(14,27,4,2,tom(o.pele,.85));
  r(9,8,14,14,o.pele);r(10,22,12,2,o.pele);r(9,8,2,14,tom(o.pele,.88));r(7,14,2,4,o.pele);r(23,14,2,4,o.pele);
  r(9,4,14,6,o.cabelo);r(8,6,3,8,o.cabelo);r(21,6,3,8,o.cabelo);r(12,5,8,1,tom(o.cabelo,1.6));r(11,10,5,1,o.cabelo);
  r(11,13,3,1,tom(o.cabelo,.9));r(18,13,3,1,tom(o.cabelo,.9));r(11,15,3,3,'#fff');r(18,15,3,3,'#fff');r(12,15,2,3,'#24242c');r(19,15,2,3,'#24242c');r(12,15,1,1,'#fff');r(19,15,1,1,'#fff');
  r(15,17,2,3,tom(o.pele,.82));r(13,21,6,1,tom(o.pele,.6));r(14,22,4,1,'#c9695f');r(10,19,2,1,'#e8907f66');r(20,19,2,1,'#e8907f66');
  if(o.det==='fone'||o.det==='longo'){const k=o.det==='fone'?'#f2b544':'#f4f4f4';r(9,3,14,1,k);r(6,12,3,7,k);r(23,12,3,7,k);r(20,22,5,1,k);r(24,19,1,3,k);r(18,21,3,3,'#2b2e38')}
  if(o.det==='bone'){r(8,3,16,6,'#1a1a20');r(7,8,18,2,'#1a1a20');r(14,5,4,2,'#f4f4f4')}}
