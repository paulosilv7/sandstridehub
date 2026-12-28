import test from 'node:test';import assert from 'node:assert/strict';import F from '../finance-core.js';import C from '../pendentes-core.js';
const db=()=>({suppliers:['PECHINCHA LIVRE','W-BOX'],products:[
 {id:'vulc',supplier:'PECHINCHA LIVRE',name:'VulcStar',active:true,prices:[{date:'2026-01-01',value:4200}]},
 {id:'rmax',supplier:'PECHINCHA LIVRE',name:'Tênis Rmax 90',active:true,prices:[{date:'2026-01-01',value:4200}]},
 {id:'roomx',supplier:'PECHINCHA LIVRE',name:'Room X',active:true,prices:[{date:'2026-01-01',value:3100}]},
 {id:'velho',supplier:'PECHINCHA LIVRE',name:'Antigo',active:false,prices:[{date:'2026-01-01',value:1000}]},
 {id:'futuro',supplier:'PECHINCHA LIVRE',name:'Novo',active:true,prices:[{date:'2027-01-01',value:5000}]},
 {id:'wbox',supplier:'W-BOX',name:'Tênis W-Box',active:true,prices:[{date:'2026-01-01',value:3700}]}],entries:[],audit:[]});
const pend=(o={})=>({id:'3f9a1c2e-1111-4222-8333-444455556666',fornecedor:'PECHINCHA LIVRE',data:'2026-11-11',total_declarado:null,...o});
const linha=(modelo,produto_id,qtd)=>({tipo:'linha',modelo_texto:modelo,produto_id,qtd});
const abate=(produto_id,qtd)=>({tipo:'abate',modelo_texto:'Pares cancelados',produto_id,qtd});

test('apelido normaliza como o banco: minúsculas e espaços simples',()=>{assert.equal(C.norm('  Mizon   RMax '),'mizon rmax');assert.equal(C.norm(null),'');});
test('ordem de compra e IDs saem do pendente e passam na validação do financeiro',()=>{const id=pend().id;assert.equal(C.orderIdFor(id,'2026-11-11'),'OC-20261111-3F9A1C2E');assert.equal(C.entryId(id,0),'wa-'+id+'-1');assert.ok(C.entryId(id,11).length<=100);assert.throws(()=>C.orderIdFor('xyz','2026-11-11'));assert.throws(()=>C.orderIdFor(id,'11/11/2026'));});
test('pechincha: abatimento sai do modelo escolhido e o total confere com a mensagem',()=>{const r=C.resolver(F,db(),pend({total_declarado:(100+47)*4200}),[linha('VulcStar','vulc',100),linha('Mizon RMax','rmax',50),abate('rmax',3)]);assert.equal(r.ok,true);assert.deepEqual(r.linhas.map(l=>[l.nome,l.qtd,l.unit,l.value]),[['VulcStar',100,4200,420000],['Tênis Rmax 90',47,4200,197400]]);assert.equal(r.quantidade,147);assert.equal(r.total,617400);assert.equal(r.diferenca,0);});
test('divergência com o total da mensagem aparece como diferença em centavos',()=>{const r=C.resolver(F,db(),pend({total_declarado:1065700}),[linha('VulcStar','vulc',100),linha('Room X','roomx',1)]);assert.equal(r.total,423100);assert.equal(r.diferenca,423100-1065700);});
test('abatimento sem modelo escolhido bloqueia a aprovação',()=>{const r=C.resolver(F,db(),pend(),[linha('VulcStar','vulc',10),{...abate(null,3)}]);assert.equal(r.ok,false);assert.match(r.problemas[0],/Escolha de qual modelo/);});
test('abatimento maior que os pares do modelo vira abatimento no saldo, nunca compra negativa',()=>{
 let r=C.resolver(F,db(),pend(),[linha('VulcStar','vulc',10),abate('rmax',3)]);
 assert.equal(r.ok,true);assert.deepEqual(r.linhas.map(l=>[l.nome,l.qtd,l.value]),[['VulcStar',10,42000]]);
 assert.deepEqual(r.creditos.map(c=>[c.nome,c.pares,c.value]),[['Tênis Rmax 90',3,12600]]);
 assert.equal(r.compras,42000);assert.equal(r.credito,12600);assert.equal(r.total,29400);assert.equal(r.quantidade,7);
 r=C.resolver(F,db(),pend(),[linha('VulcStar','vulc',2),abate('vulc',3)]);
 assert.equal(r.ok,true);assert.equal(r.linhas.length,0);assert.equal(r.credito,4200);assert.equal(r.total,-4200);assert.equal(r.quantidade,-1);
});
test('modelo não reconhecido bloqueia até alguém escolher',()=>{const r=C.resolver(F,db(),pend(),[linha('Modelo Novo',null,20)]);assert.equal(r.ok,false);assert.match(r.problemas[0],/Escolha o modelo de "Modelo Novo"/);});
test('produto de outro fornecedor, inativo ou sem preço vigente na data é recusado',()=>{assert.equal(C.resolver(F,db(),pend(),[linha('x','wbox',5)]).ok,false);assert.match(C.resolver(F,db(),pend(),[linha('x','velho',5)]).problemas[0],/inativo/);assert.match(C.resolver(F,db(),pend(),[linha('x','futuro',5)]).problemas[0],/preço vigente/);});
test('quantidade inválida é recusada e linhas do mesmo modelo se somam',()=>{for(const qtd of ['0','-3','1,5','abc','',null,'1000000'])assert.equal(C.resolver(F,db(),pend(),[linha('v','vulc',qtd)]).ok,false);const r=C.resolver(F,db(),pend(),[linha('v','vulc',10),linha('v2','vulc',5)]);assert.equal(r.linhas.length,1);assert.equal(r.linhas[0].qtd,15);});
test('abatimento que zera o modelo remove a linha; se nada sobra, bloqueia',()=>{let r=C.resolver(F,db(),pend(),[linha('v','vulc',10),linha('r','rmax',5),abate('vulc',10)]);assert.equal(r.ok,true);assert.deepEqual(r.linhas.map(l=>l.produtoId),['rmax']);r=C.resolver(F,db(),pend(),[linha('v','vulc',3),abate('vulc',3)]);assert.equal(r.ok,false);assert.match(r.problemas[0],/não sobrou nada/);});
test('W-Box: soma do dia vira uma linha no produto padrão',()=>{const r=C.resolver(F,db(),pend({fornecedor:'W-BOX'}),[linha('Soma do dia','wbox',400)]);assert.equal(r.ok,true);assert.equal(r.total,400*3700);assert.equal(r.declarado,null);assert.equal(r.diferenca,null);});
test('sem linhas não aprova',()=>{const r=C.resolver(F,db(),pend(),[]);assert.equal(r.ok,false);});
test('compra gerada passa na validação do financeiro e é reconhecida como já lançada',()=>{const d=db(),p=pend(),r=C.resolver(F,d,p,[linha('VulcStar','vulc',100),linha('Room X','roomx',1)]);const orderId=C.orderIdFor(p.id,p.data),ids=r.linhas.map((_,i)=>C.entryId(p.id,i));const entries=F.purchaseEntries(d,p.fornecedor,p.data,r.linhas.map(l=>({product:l.produtoId,qty:l.qtd,unit:l.unit})),'WhatsApp',ids,orderId);d.entries.push(...entries);F.validateSnapshot(d);assert.equal(F.sum(d.entries,'purchase'),r.total);assert.equal(C.jaLancado(d.entries,p.id).length,2);assert.equal(C.jaLancado(d.entries,'outro-id').length,0);});

// Caso real de 23/12/2026: 50 pares, 52 abatidos e 54 cancelados. O certo é -56 pares, -R$ 2.352,00.
test('dia negativo 23/12: compra dos modelos que sobram + abatimento no saldo, conta exata',()=>{
 const d=db(),p=pend({data:'2026-12-23',total_declarado:-235200});
 const itens=[linha('Vulcstar','vulc',7),linha('Mizon RMax','rmax',3),linha('Revelation','roomx',40),{tipo:'abate',modelo_texto:'Pares abatidos',produto_id:'rmax',qtd:52},{tipo:'abate',modelo_texto:'Pares cancelados',produto_id:'rmax',qtd:54}];
 // Room X custa 31,00 no cadastro de teste: troca por um preço de 42,00 para reproduzir o dia real.
 d.products.find(x=>x.id==='roomx').prices=[{date:'2026-01-01',value:4200}];
 const r=C.resolver(F,d,p,itens);
 assert.equal(r.ok,true,r.problemas.join());
 assert.deepEqual(r.linhas.map(l=>[l.nome,l.qtd,l.value]),[['VulcStar',7,29400],['Room X',40,168000]]);
 assert.deepEqual(r.creditos.map(c=>[c.nome,c.pares,c.value]),[['Tênis Rmax 90',103,432600]]);
 assert.equal(r.compras,197400);assert.equal(r.credito,432600);assert.equal(r.total,-235200);assert.equal(r.quantidade,-56);assert.equal(r.diferenca,0);
 // Com o total errado que veio na mensagem (-1.932,00) a diferença aparece.
 assert.equal(C.resolver(F,d,pend({data:'2026-12-23',total_declarado:-193200}),itens).diferenca,-42000);
 // Gravação: compras + 1 abatimento passam na validação; saldo do fornecedor cai exatamente 2.352,00.
 const orderId=C.orderIdFor(p.id,p.data),ids=r.linhas.map((_,i)=>C.entryId(p.id,i));
 const entries=F.purchaseEntries(d,p.fornecedor,p.data,r.linhas.map(l=>({product:l.produtoId,qty:l.qtd,unit:l.unit})),'WhatsApp',ids,orderId);
 const cred=C.creditEntry(p,r,'WhatsApp');d.entries.push(...entries,cred);F.validateSnapshot(d);
 assert.equal(F.supplierView(d,'PECHINCHA LIVRE').balance,-235200);
 assert.equal(C.jaLancado(d.entries,p.id).length,3);assert.equal(cred.id,C.creditId(p.id));assert.equal(cred.type,'credit');
});
test('dia positivo continua igual: cancelados descontados do modelo, sem abatimento no saldo',()=>{
 const r=C.resolver(F,db(),pend({total_declarado:(10+4+8)*4200}),[linha('Vulcstar','vulc',10),linha('Mizon','rmax',4),linha('Rev','roomx',53),abate('roomx',45)]);
 assert.equal(r.ok,true);assert.equal(r.credito,0);assert.equal(r.creditos.length,0);assert.equal(C.creditEntry(pend(),r,'x'),null);assert.equal(r.compras,r.total);
});
test('somas em centavos não perdem precisão em dias grandes',()=>{
 const r=C.resolver(F,db(),pend(),[linha('v','vulc',99999),linha('r','rmax',99999),abate('vulc',100000)]);
 assert.equal(r.ok,true);assert.equal(r.compras,99999*4200);assert.equal(r.credito,4200);assert.equal(r.total,99998*4200);
});
