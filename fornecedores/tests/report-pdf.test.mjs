import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
globalThis.FinanceCore=require('../finance-core.js');
require('../report-pdf.js');
const {jsPDF}=require('../vendor/jspdf.umd.min.js');
const supplier='FORNECEDOR EXEMPLO';
const entries=[{id:'a',supplier,date:'2026-10-01',type:'purchase',product:'Anterior',qty:1,unit:10000,value:10000},{id:'b',supplier,date:'2026-11-03',type:'purchase',product:'Produto exemplo',qty:10,unit:3700,value:37000},{id:'c',supplier,date:'2026-11-04',type:'payment',value:5000},{id:'d',supplier,date:'2026-11-04',type:'payment',value:2000},{id:'e',supplier,date:'2026-11-05',type:'purchase',product:'CANCELADO',qty:1,unit:999,value:999,cancelled:true}];
test('PDF resumido e detalhado preservam saldo anterior e final; pagamentos da mesma data não somem',()=>{
 for(const detail of [false,true]){
  const doc=SupplierReportPDF.build({supplier,entries,from:'2026-11-01',to:'2026-11-30',detail},jsPDF),pdf=doc.output();
  assert.match(pdf,/40.000,00|400,00/);assert.match(pdf,/100,00/);assert.doesNotMatch(pdf,/CANCELADO/);
  if(detail){assert.match(pdf,/Produto exemplo/);assert.match(pdf,/50,00/);assert.match(pdf,/20,00/);assert.ok(pdf.split('04/11/2026').length>=3);}else assert.doesNotMatch(pdf,/Produto exemplo/);
 }
});
test('PDF detalhado pagina listas longas e inclui rodapé em todas as páginas',()=>{
 const list=Array.from({length:150},(_,i)=>({...entries[1],id:String(i),product:'Produto de descrição longa para conferir quebra automática '+i}));
 const doc=SupplierReportPDF.build({supplier,entries:list,detail:true},jsPDF);assert.ok(doc.getNumberOfPages()>2);assert.equal(doc.output().split('SANDSTRIDE  |').length-1,doc.getNumberOfPages());
});
