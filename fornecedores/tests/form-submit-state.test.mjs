import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
test('pagamento aberto depois de compra incompleta não herda botão bloqueado',async()=>{
 const source=await readFile(new URL('../quality.js',import.meta.url),'utf8');
 const reset=source.match(/const submitButton=form\.querySelector\('footer \.primary'\);submitButton\.disabled=false;submitButton\.setAttribute\('aria-busy','false'\);/);
 assert.ok(reset,'a abertura deve reiniciar o estado do botão');
 for(const disabled of [true,false]){
  const attributes={'aria-busy':'true'},button={disabled,setAttribute:(k,v)=>attributes[k]=v};
  vm.runInNewContext(reset[0],{form:{querySelector:()=>button}});
  assert.equal(button.disabled,false);assert.equal(attributes['aria-busy'],'false');
 }
 assert.ok(source.indexOf(reset[0])<source.indexOf('setupPurchaseBatch(form,workspaceSupplier)'),'nova compra ainda deve aplicar sua validação após o reset');
});
