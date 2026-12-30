/* ---------- carreira: todos começam assistentes; o cargo sobe com sugestões que deram certo, e quem promove é um sócio ---------- */
const NIVEIS=[['Assistente'],['Analista',10,0],['Coordenador',30,.7],['Gerente',60,.8]];let CARR={};
const nomeNivel=(i,p)=>i===2&&p?.w?'Coordenadora':NIVEIS[i][0];
async function leCarreira(){const r=await SB.rpc('esc_carreira');if(r.error||!Array.isArray(r.data))return;CARR=Object.fromEntries(r.data.map(x=>[x.id,x]));avisaCarreira()}
// quem já merece subir avisa os sócios, uma vez por cargo
function avisaCarreira(){for(const id of EQ()){const c=CARR[id],l=G[id].av,i=l.findIndex(a=>a.carr);if(i>=0)l.splice(i,1);if(!c?.pronto)continue;const n=nomeNivel(c.nivel+1,PESSOAS[id]?.rosto);
  l.push({id:'carreira:'+id+':'+(c.nivel+1),carr:1,t:'Já posso ser '+n,loja:G[id].cargo,prazo:c.pontos+' pontos',fim:null,urg:false,an:'Tenho '+plural(c.acertos,'acerto','acertos')+' e '+plural(c.erros,'erro','erros')+', de '+c.medidas+' sugestões com resultado.',sol:['Abrir a aba Ficha e decidir a promoção']})}contar()}
const datasSo=datasNoTime;datasNoTime=function(){datasSo();avisaCarreira()};
function blocoCarreira(id){const c=CARR[id]||{nivel:0,medidas:0,acertos:0,erros:0,pontos:0},p=PESSOAS[id]?.rosto,px=NIVEIS[c.nivel+1],s=el('<section class="qd"><h4>'+ic('taca')+'Carreira</h4><div class="carr"><ol>'+NIVEIS.map((n,i)=>'<li class="'+(i<c.nivel?'foi':i===c.nivel?'aqui':'')+'"'+(i===c.nivel?' aria-current="step"':'')+'><i></i>'+nomeNivel(i,p)+'</li>').join('')+'</ol></div></section>'),z=s.querySelector('.carr');
 if(!px){z.append(el('<p>Chegou ao cargo mais alto.</p>'));return s}
 const n=nomeNivel(c.nivel+1,p),tx=c.medidas?Math.round(c.acertos/c.medidas*100):0,falta=Math.max(0,px[1]-c.pontos);
 z.append(el('<div class="linhac"><span>Pontos para '+n+'</span><b>'+c.pontos+' de '+px[1]+'</b></div>'),el('<div class="trilho"><i style="width:'+Math.min(100,c.pontos/px[1]*100)+'%"></i></div>'));
 z.append(el('<small>'+(c.pronto?'Já cumpriu o que precisava.':(c.medidas?plural(c.acertos,'acerto','acertos')+' e '+plural(c.erros,'erro','erros')+'.':'')+(falta?' Acerto soma 1 ponto, erro tira 1.':'')+(px[2]?' Precisa acertar '+px[2]*10+' de cada 10'+(c.medidas?', hoje está em '+tx+'%':'')+'.':'')+(c.proximo_resultado?' Próximo resultado em '+brD(c.proximo_resultado)+'.':''))+'</small>'));
 if(c.pronto){const b=el('<button class="b1">'+ic('taca')+'Promover a '+n+'</button>'),er=el('<p class="erro" role="alert"></p>');z.append(b,er);b.onclick=async()=>{b.disabled=true;const r=await SB.rpc('esc_promover',{p_id:id});if(r.error||!r.data?.ok){b.disabled=false;er.textContent='Não consegui promover. Tente de novo.';return}
  G[id].cargo=seg(r.data.cargo);const f=TIME.equipe.find(x=>x.id===id),e=E.funcionarios.find(x=>x.id===id);if(f)f.cargo=r.data.cargo;if(e)e.cargo=r.data.cargo;await leCarreira();if(typeof manda==='function')manda('mudou');comemora();emCasa={id,fala:'Fui promovid'+(p?.w?'a':'o')+'! Obrigad'+(p?.w?'a':'o')+'!',t:performance.now()}}}
 return s}
leCarreira();setInterval(leCarreira,36e5);
