import test from 'node:test';
import assert from 'node:assert/strict';
import {lerPechincha} from '../../supabase/functions/wa-receber/parse.mjs';
import C from '../pendentes-core.js';
import F from '../finance-core.js';
const texto=cancelados=>`Data: 22/12/2026\n10 Pares de Vulcstar\n4 Pares de Mizon RMax\n53 Pares de Revelation\n${cancelados}\nTotal: R$ 924,00`;
test('cancelados sem a palavra pares são preservados sem inventar um modelo',()=>{
 for(const linha of ['-45 Cancelados','45 cancelados','−45 Cancelados','-45 Pares cancelados']){
  const r=lerPechincha(texto(linha));assert.equal(r.tipo,'ok');assert.deepEqual(r.itens.at(-1),{cancelados:45});assert.equal(r.total,92400);
 }
});
test('67 pares menos 45 cancelados só pode ser aprovado depois da escolha do modelo',()=>{
 const parsed=lerPechincha(texto('-45 Cancelados'));
 const products=['Vulcstar','Mizon RMax','Revelation'].map((name,i)=>({id:String(i),supplier:'PECHINCHA LIVRE',name,active:true,prices:[{date:'2026-01-01',value:4200}]}));
 const db={products},p={fornecedor:'PECHINCHA LIVRE',data:parsed.dia,total_declarado:parsed.total};
 const itens=parsed.itens.map(i=>i.cancelados?{tipo:'abate',produto_id:null,qtd:i.cancelados}:{tipo:'linha',produto_id:products.find(p=>p.name===i.modelo).id,qtd:i.qtd});
 let r=C.resolver(F,db,p,itens);assert.equal(r.ok,false);assert.match(r.problemas.join(' '),/45 pares cancelados/);
 itens.at(-1).produto_id='2';r=C.resolver(F,db,p,itens);assert.equal(r.ok,true);assert.equal(r.quantidade,22);assert.equal(r.total,92400);assert.equal(r.diferenca,0);assert.equal(r.linhas.find(l=>l.produtoId==='2').qtd,8);
 itens.at(-1).produto_id='0';assert.equal(C.resolver(F,db,p,itens).ok,false);
});
test('cancelamento ilegível exige revisão em vez de ser ignorado',()=>{
 assert.equal(lerPechincha(texto('-quarenta e cinco cancelados')).tipo,'revisao');
 assert.equal(lerPechincha(texto('-0 Cancelados')).tipo,'revisao');
});
