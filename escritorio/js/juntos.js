/* ---------- o mesmo escritório para os dois sócios, ao vivo: quem está aqui, reunião, festa e o que os funcionários fazem ---------- */
// canal privado do Supabase (só sócios, pela regra em realtime.messages); se ele não conectar, cada tela segue sozinha
const juntos={aqui:{},lider:true,canal:null};
const nomeOutro=()=>G[OUTRO]?.nome||(OUTRO==='lucas'?'Lucas':'Paulo');
const manda=(event,payload)=>juntos.canal?.send?.({type:'broadcast',event,payload:payload||{}});
function quemEsta(){const st=juntos.canal.presenceState(),antes=!!juntos.aqui[OUTRO];juntos.aqui={};for(const k in st)juntos.aqui[k]=st[k].some(p=>p.visivel)?'vendo':'aberto';
 // quem sorteia as ações dos funcionários: o primeiro (em ordem) que está com a tela à vista
 juntos.lider=Object.keys(juntos.aqui).filter(k=>juntos.aqui[k]==='vendo').sort()[0]!==OUTRO;
 if(antes!==!!juntos.aqui[OUTRO]){atual(0,1);if(!antes)emCasa={id:OUTRO,fala:'Oi, '+NOME+'!',t:performance.now()};if(calmo)quadro(0)}}
// o que eu faço, o outro vê
const sozinho={reunir,comemora,novaAcao,salva,gravaFunc,demite};
reunir=function(automatica){if(!automatica)manda('reuniao');sozinho.reunir()};
comemora=function(){manda('festa');sozinho.comemora()};
salva=async function(){await sozinho.salva();manda('mudou')};
gravaFunc=async function(f){const ok=await sozinho.gravaFunc(f);if(ok)manda('mudou');return ok};
demite=async function(id){const ok=await sozinho.demite(id);if(ok)manda('mudou');return ok};
novaAcao=function(t,tipo){if(previa)return sozinho.novaAcao(t,tipo);if(!juntos.lider)return;sozinho.novaAcao(t,tipo);if(acao)manda('acao',{id:acao.id,tipo:acao.tipo,para:acao.para,f:acao.f})};
function ligaJuntos(){if(!SB.channel)return;const c=SB.channel('escritorio',{config:{private:true,presence:{key:EU}}});if(!c.track)return;juntos.canal=c;
 const livre=()=>!previa&&reuniao===null&&!troca;
 c.on('presence',{event:'sync'},quemEsta)
  .on('broadcast',{event:'reuniao'},()=>{if(!livre()||calmo)return;if(d.open)return erroGeral(nomeOutro()+' chamou uma reunião.');sozinho.reunir()})
  .on('broadcast',{event:'festa'},()=>{if(!livre())return;if(d.open)return erroGeral(nomeOutro()+' está comemorando no escritório.');sozinho.comemora()})
  .on('broadcast',{event:'visita'},({payload:p})=>{if(livre()&&!calmo&&!festejo&&!document.hidden){acao=null;visita={...p,t:performance.now()}}})
  .on('broadcast',{event:'mudou'},()=>{atualiza();VAGAS.le();leCarreira()})
  .on('broadcast',{event:'acao'},({payload:p})=>{if(livre()&&!calmo&&!visita&&!document.hidden)sozinho.novaAcao(performance.now(),p.tipo,p)})
  .subscribe(s=>{if(s==='SUBSCRIBED')c.track({visivel:!document.hidden})});
 document.addEventListener('visibilitychange',()=>c.track({visivel:!document.hidden}))}
(async()=>{const s=(await SB.auth.getSession()).data?.session;if(s?.access_token)SB.realtime?.setAuth?.(s.access_token);ligaJuntos()})().catch(e=>console.warn('escritório ao vivo',e));
