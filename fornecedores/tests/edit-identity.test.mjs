import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import F from '../finance-core.js';
test('editar valor não permite transferir pagamentos, abatimentos ou compras para outro fornecedor',()=>{
 for(const type of ['payment','credit','purchase']){
  const original={id:'original',supplier:'W-BOX',type,value:3405000};
  assert.doesNotThrow(()=>F.assertEntryIdentity(original,'W-BOX',type));
  assert.throws(()=>F.assertEntryIdentity(original,'DARUJ',type),/fornecedor/);
  assert.throws(()=>F.assertEntryIdentity(original,'W-BOX','outro'),/tipo/);
  assert.equal(original.value,3405000);
 }
});
test('edição restaura seleção após clonagem e envia identidade original em campo fixo',async()=>{
 const source=await readFile(new URL('../quality.js',import.meta.url),'utf8');
 const clone=source.indexOf('oldForm.cloneNode(true)'),restore=source.indexOf('supplier.value=editedEntry.supplier',clone);
 assert.ok(restore>clone);
 assert.match(source,/supplier.name='supplierDisplay';supplier.disabled=true/);
 assert.match(source,/fixed.value=editedEntry.supplier;form.querySelector\('#fields'\).append\(fixed\)/);
 assert.match(source,/F.assertEntryIdentity\(original,data.supplier,kind\)/);
});
