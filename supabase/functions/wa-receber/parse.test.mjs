import test from 'node:test';
import assert from 'node:assert/strict';
import {lerPechincha,lerWbox,numero,diaSP,horaSP} from './parse.mjs';

const calc=(itens,preco)=>itens.reduce((a,i)=>a+(i.qtd?i.qtd*(preco[i.modelo]??4200):-i.cancelados*4200),0);

test('Pechincha 13/11: três modelos e total',()=>{
 const r=lerPechincha(`Data: 13/11/2026

———————

161 Pares de Vulcstar
165 Pares de Mizon RMax
26 Pares de Revelation
———————

Total: R$14.784,00`);
 assert.equal(r.tipo,'ok');assert.equal(r.dia,'2026-11-13');assert.equal(r.total,1478400);
 assert.deepEqual(r.itens,[{modelo:'Vulcstar',qtd:161},{modelo:'Mizon RMax',qtd:165},{modelo:'Revelation',qtd:26}]);
 assert.equal(r.itens.reduce((a,i)=>a+i.qtd*4200,0),r.total);
});

test('Pechincha 11/11: pares cancelados sem modelo',()=>{
 const r=lerPechincha(`Data: 11/11/2026
———————
113 Pares de Vulcstar
82 Pares de Mizon RMax
12 Pares de Revelation
-3 Pares Cancelados
———————
Total: R$ 8.568,00`);
 assert.equal(r.tipo,'ok');assert.equal(r.total,856800);
 assert.deepEqual(r.itens.at(-1),{cancelados:3});
 assert.equal(r.itens.length,4);
 assert.equal(calc(r.itens,{}),r.total);
});

test('Pechincha 09/11: "01 Par Room X" (singular, sem "de")',()=>{
 const r=lerPechincha(`Data: 09/11/2026
———————
84 Pares de Vulcstar
138 Pares de Mizon RMax
31 Pares de Revelation
01 Par Room X
———————
Total: R$ 10.657,00`);
 assert.equal(r.tipo,'ok');assert.equal(r.total,1065700);
 assert.deepEqual(r.itens.at(-1),{modelo:'Room X',qtd:1});
 // 253 pares a R$ 42 + 1 par Room X a R$ 31
 assert.equal(calc(r.itens,{'Room X':3100}),r.total);
});

test('Pechincha: conversa comum é ignorada, formato estranho vai para revisão',()=>{
 assert.equal(lerPechincha('Bom dia pessoal, tudo certo por aí?').tipo,'ignorar');
 assert.equal(lerPechincha('mandei hoje 100 pares').tipo,'ignorar');
 assert.equal(lerPechincha('Data: 11/11/2026\n113 Pares de Vulcstar\nmais uns 20 pares la').tipo,'revisao');
 assert.equal(lerPechincha('113 Pares de Vulcstar\nTotal: R$ 4.746,00').tipo,'revisao'); // sem data
 assert.equal(lerPechincha('Data: 31/02/2026\n1 Par Room X').tipo,'revisao');          // data impossível
});

test('W-Box: só a quantidade',()=>{
 assert.deepEqual(lerWbox('255 pares','2026-11-13'),{tipo:'ok',dia:'2026-11-13',itens:[{qtd:255}],total:null});
 assert.equal(lerWbox('150 Pares ','2026-11-13').itens[0].qtd,150);
 assert.equal(lerWbox('1 par','2026-11-13').itens[0].qtd,1);
 assert.equal(lerWbox('ok, recebido','2026-11-13').tipo,'ignorar');
 assert.equal(lerWbox('saiu 255 pares hoje','2026-11-13').tipo,'revisao');
});

test('Número do remetente e dia/hora em São Paulo',()=>{
 assert.equal(numero('5511999998888@c.us'),'5511999998888');
 assert.equal(numero('5511999998888:12@s.whatsapp.net'),'5511999998888');
 // 2026-11-17 02:30 UTC = 16/11 23:30 em São Paulo
 const t=Date.UTC(2026,10,17,2,30)/1000;
 assert.equal(diaSP(t),'2026-11-16');assert.equal(horaSP(t),23);
 assert.equal(horaSP(Date.UTC(2026,10,17,20,0)/1000),17);
});

test('Palavra "para" não é confundida com "par"',()=>{
 assert.equal(lerPechincha('Data: 11/11/2026\n113 Pares de Vulcstar\nobrigado, segue para vocês').tipo,'ok');
 assert.equal(lerWbox('vou ligar para 2 pessoas','2026-11-13').tipo,'ignorar');
});

test('Pechincha 18/11: total sem centavos e cancelados entre parênteses',()=>{
 const r=lerPechincha('Data: 18/11/2026\n\n———————\n49 Pares de Vulcstar\n84 Pares de Mizon RMax (-2 cancelados)\n13 Pares de Revelation\n———————\n\nTotal: R$6.048');
 assert.equal(r.tipo,'ok');assert.equal(r.total,604800);
 assert.deepEqual(r.itens,[{modelo:'Vulcstar',qtd:49},{modelo:'Mizon RMax',qtd:84},{cancelados:2,modelo:'Mizon RMax'},{modelo:'Revelation',qtd:13}]);
});
test('Pechincha 19/11: sem espaço antes do parêntese e "1 Par" no singular',()=>{
 const r=lerPechincha('Data: 19/11/2026\n22 Pares de Vulcstar\n84 Pares de Mizon RMax(-2 Cancelados)\n13 Pares de Revelation\n1 Par GR3\nTotal: R$4.956');
 assert.equal(r.tipo,'ok');assert.equal(r.total,495600);
 assert.deepEqual(r.itens.map(i=>i.cancelados?'ab:'+i.modelo:i.modelo),['Vulcstar','Mizon RMax','ab:Mizon RMax','Revelation','GR3']);
});
test('Total sem centavos: 11.088 e 6.342',()=>{
 for(const [t,c] of [['11.088',1108800],['6.342',634200]]){
  const r=lerPechincha(`Data: 23/11/2026\n69 Pares de Vulcstar\nTotal: R$${t}`);assert.equal(r.total,c);
 }
});
test('W-BOX: data escrita junto da quantidade (30/11 + 512 pares)',()=>{
 assert.deepEqual(lerWbox('30/11\n512 pares','2026-11-30'),{tipo:'ok',dia:'2026-11-30',itens:[{qtd:512}],total:null});
 assert.equal(lerWbox('512 pares','2026-11-30').dia,'2026-11-30');
 assert.equal(lerWbox('Dia 29/11 - 300 pares','2026-11-30').dia,'2026-11-29');
 assert.equal(lerWbox('30/11/2026\n512 Pares','2026-11-30').itens[0].qtd,512);
 assert.equal(lerWbox('31/12\n200 pares','2027-01-02').dia,'2026-12-31');
 assert.equal(lerWbox('31/02\n200 pares','2026-03-01').tipo,'revisao');
 assert.equal(lerWbox('ok 30/11','2026-11-30').tipo,'ignorar');
});
test('W-BOX: data + quantidade sem a palavra pares (02/12 340, 04-12 450)',()=>{
 assert.deepEqual(lerWbox('02/12 340','2026-12-02'),{tipo:'ok',dia:'2026-12-02',itens:[{qtd:340}],total:null});
 assert.equal(lerWbox('04-12 450','2026-12-04').itens[0].qtd,450);
 assert.equal(lerWbox('04/12 52','2026-12-04').itens[0].qtd,52);
 assert.equal(lerWbox('07/12 330','2026-12-07').dia,'2026-12-07');
 assert.equal(lerWbox('03/12\n410','2026-12-03').itens[0].qtd,410);
 assert.equal(lerWbox('340','2026-12-02').tipo,'ignorar'); // número solto, sem data, continua ignorado
 assert.equal(lerWbox('ok 02/12','2026-12-02').tipo,'ignorar');
});

// Casos reais de dezembro/2026: dia negativo com "Pares Abatidos" e modelo com 0 pares.
test('pechincha 23/12: abatidos e cancelados passam dos pares e o total vem negativo',()=>{
 const t='Data: 23/12/2026\n\n———————\n7 Pares de Vulcstar\n3 Pares de Mizon RMax\n40 Pares de Revelation\n\n\n-52 Pares Abatidos\n-54 Pares Cancelados\n\n———————\n\nTotal: *-R$1.932,00*';
 const r=lerPechincha(t);
 assert.equal(r.tipo,'ok');assert.equal(r.dia,'2026-12-23');assert.equal(r.total,-193200);
 assert.deepEqual(r.itens,[{modelo:'Vulcstar',qtd:7},{modelo:'Mizon RMax',qtd:3},{modelo:'Revelation',qtd:40},{cancelados:52,abatidos:true},{cancelados:54}]);
});
test('pechincha: total negativo com espaço depois do sinal e do R$',()=>{
 assert.equal(lerPechincha('Data: 23/12/2026\n4 Pares de Vulcstar\n-61 Pares Cancelados\nTotal: - R$ 2.394,00').total,-239400);
 assert.equal(lerPechincha('Data: 23/12/2026\n4 Pares de Vulcstar\nTotal: R$ 168,00').total,16800);
});
test('pechincha 21/12: modelo com 0 pares é ignorado, sem mandar para revisão',()=>{
 const r=lerPechincha('Data: 21/12/2026\n\n———————\n94 Pares de Vulcstar\n0 Pares de Mizon RMax\n132 Pares de Revelation\n———————\n\nTotal: R$ 9.492,00');
 assert.equal(r.tipo,'ok');assert.deepEqual(r.itens,[{modelo:'Vulcstar',qtd:94},{modelo:'Revelation',qtd:132}]);assert.equal(r.total,949200);
});
test('pechincha 22/12: cancelados soltos com espaço depois do traço',()=>{
 const r=lerPechincha('Data: 22/12/2026\n\n———————\n10 Pares de Vulcstar\n4 Pares de Mizon RMax\n48 Pares de Revelation\n\n-  45 Cancelados\n\n———————\n\nTotal: R$ 714,00');
 assert.equal(r.tipo,'ok');assert.deepEqual(r.itens.at(-1),{cancelados:45});assert.equal(r.total,71400);
});
test('pechincha: linha de abatidos escrita de outro jeito ainda manda para revisão',()=>{
 assert.equal(lerPechincha('Data: 23/12/2026\n7 Pares de Vulcstar\nAbatidos: 52 pares\nTotal: R$ 10,00').tipo,'revisao');
});
