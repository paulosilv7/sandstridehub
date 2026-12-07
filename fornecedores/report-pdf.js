/* PDF independente da tela, com os mesmos cálculos do extrato. */
(function(root){
 'use strict';
 const clean=s=>String(s??'').replace(/[−–—]/g,'-').replace(/\u00a0/g,' ');
 function build({supplier,from='',to='',entries,detail=false,logo=null,issued=new Date()},JsPDF=root.jspdf?.jsPDF){
  if(!JsPDF)throw new Error('Gerador indisponível. Atualize a página e tente novamente.');
  const F=root.FinanceCore,r=F.report(entries,supplier,from,to),money=v=>clean(F.formatMoney(v)),date=s=>s.split('-').reverse().join('/');
  const doc=new JsPDF({unit:'mm',format:'a4'}),L=16,R=194,W=178,ink='#191b19',muted='#5e665f',green='#246849';let y=0;
  const text=(s,x,yy,size=10,bold=false,color=ink,align='left')=>{doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(color);doc.text(clean(s),x,yy,{align});};
  const line=yy=>{doc.setDrawColor('#dfe3dd');doc.line(L,yy,R,yy);};
  function header(){if(logo)doc.addImage(logo,'PNG',L,13,55,8.3);else text('SANDSTRIDE',L,20,18,true);text(detail?'EXTRATO DETALHADO':'RESUMO FINANCEIRO',R,17,8,true,muted,'right');text(supplier.length>42?supplier.slice(0,39)+'...':supplier,R,22,8,false,muted,'right');line(27);y=36;}
  function ensure(h){if(y+h>276){doc.addPage();header();}}
  function paragraph(s){doc.setFontSize(9);const lines=doc.splitTextToSize(clean(s),W);ensure(lines.length*4+5);lines.forEach(t=>{text(t,L,y,9,false,muted);y+=4;});y+=5;}
  function section(title,sub){ensure(28);y+=4;text(title,L,y,14,true);y+=7;if(sub)paragraph(sub);}
  function table(labels,widths,rows,{color=ink,totalLabel,totalValue}={}){
   const xs=[L];widths.slice(0,-1).forEach(w=>xs.push(xs.at(-1)+w));
   function th(){doc.setFillColor('#eef0eb');doc.rect(L,y-5,W,9,'F');labels.forEach((s,i)=>text(s,i?xs[i]+widths[i]-2:xs[i]+2,y,8,true,muted,i?'right':'left'));y+=9;}
   ensure(19);th();rows.forEach((cells,index)=>{doc.setFontSize(9);const lines=cells.map((c,i)=>doc.splitTextToSize(clean(c),widths[i]-5)),height=Math.max(8,...lines.map(a=>a.length*4+4));if(y+height>276){doc.addPage();header();th();}if(index%2===0){doc.setFillColor(color===green?'#f0f7f2':'#f8f9f6');doc.rect(L,y-4,W,height,'F');}lines.forEach((ls,i)=>ls.forEach((s,j)=>text(s,i?xs[i]+widths[i]-2:xs[i]+2,y+j*4,9,i===cells.length-1,color,i?'right':'left')));y+=height;});
   if(!rows.length){ensure(10);text('Nenhum lançamento no período.',L+2,y,9,false,muted);y+=10;}if(totalLabel){ensure(12);line(y-2);text(totalLabel,L+2,y+4,10,true,color);text(money(totalValue),R-2,y+4,11,true,color,'right');y+=15;}else y+=5;
  }
  header();text('FORNECEDOR',L,y,8,true,muted);y+=9;doc.setFontSize(21);doc.splitTextToSize(clean(supplier),W).forEach(n=>{text(n,L,y,21,true);y+=9;});paragraph('Período: '+(from?date(from):'início dos registros')+' a '+(to?date(to):'último registro incluído'));
  doc.setFillColor('#bdcaf6');doc.roundedRect(L,y,W,29,3,3,'F');text(r.closing<0?'CRÉDITO A FAVOR DA SANDSTRIDE':r.closing===0?'CONTA QUITADA NESTA POSIÇÃO':'VALOR QUE A SANDSTRIDE AINDA TEM A PAGAR',L+6,y+8,8,true);text(money(Math.abs(r.closing)),L+6,y+22,25,true);y+=39;
  text('Como chegamos a esse valor',L,y,12,true);y+=10;
  [['Dívida que veio de antes do período',r.opening,''],['Compras recebidas no período',r.purchases,'+'],['Pagamentos realizados no período',r.payments,'-'],['Descontos / abatimentos no período',r.credits,'-']].forEach(([label,value,sign],i)=>{if(i===2){doc.setFillColor('#e7f3eb');doc.roundedRect(L,y-5,W,10,1,1,'F');}text(label,L+3,y,10,i===2,i===2?green:ink);text(sign+' '+money(value),R-3,y,11,true,i===2?green:ink,'right');y+=11;});line(y-3);y+=4;text(r.closing<0?'Crédito ao final do período':'Restante a pagar ao final do período',L+3,y,10,true);text(money(Math.abs(r.closing)),R-3,y,12,true,ink,'right');y+=13;
  paragraph('Os pagamentos foram feitos nas datas informadas e podem quitar compras de meses anteriores. Por isso, compras e pagamentos de um mesmo mês não precisam ter o mesmo total.');
  if(!detail){const months=new Map();r.rows.forEach(e=>{const key=e.date.slice(0,7);if(!months.has(key))months.set(key,{purchase:0,payment:0,credit:0});months.get(key)[e.type]+=e.value;});section('Movimentação resumida por mês','Valores movimentados em cada mês do período selecionado.');table(['Mês','Compras','Pagamentos','Abatimentos'],[29,50,50,49],[...months].sort(([a],[b])=>a.localeCompare(b)).map(([m,v])=>[m.slice(5)+'/'+m.slice(0,4),money(v.purchase),money(v.payment),money(v.credit)]));
  }else{
   const purchases=r.rows.filter(e=>e.type==='purchase'),payments=r.rows.filter(e=>e.type==='payment'),credits=r.rows.filter(e=>e.type==='credit');section('Compras recebidas','Confira os produtos, as quantidades e o total recebido em cada data.');
   const days=new Map();purchases.forEach(e=>{if(!days.has(e.date))days.set(e.date,[]);days.get(e.date).push(e);});for(const [day,items] of [...days].sort(([a],[b])=>a.localeCompare(b))){ensure(32);text(date(day),L,y,11,true);y+=8;table(['Produto','Qtd.','Unitário','Total'],[90,18,32,38],items.map(e=>[e.product||'Mercadoria',String(e.qty),money(e.unit),money(e.value)]),{totalLabel:'Total de '+date(day),totalValue:items.reduce((s,e)=>s+e.value,0)});}if(!purchases.length)paragraph('Nenhuma compra recebida neste período.');ensure(16);text('TOTAL DAS COMPRAS',L,y,10,true);text(money(r.purchases),R,y,12,true,ink,'right');y+=14;
   section('Pagamentos realizados','Cada linha é um pagamento, na data em que foi realizado. Pagamentos na mesma data permanecem separados.');table(['Data do pagamento','Valor pago'],[110,68],payments.map(e=>[date(e.date),money(e.value)]),{color:green,totalLabel:'TOTAL PAGO NO PERÍODO',totalValue:r.payments});
   if(credits.length){section('Descontos e abatimentos','Reduções da dívida que não representam dinheiro pago.');table(['Data','Abatimento'],[110,68],credits.map(e=>[date(e.date),money(e.value)]),{totalLabel:'TOTAL ABATIDO',totalValue:r.credits});}
  }
  y+=4;paragraph('O valor restante considera a dívida anterior, acrescida das compras e reduzida pelos pagamentos e abatimentos. Registros cancelados são desconsiderados. Valores em reais.');
  const n=doc.getNumberOfPages(),stamp=issued.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});for(let p=1;p<=n;p++){doc.setPage(p);line(283);text('SANDSTRIDE  |  Emitido em '+stamp+' - Brasília',L,289,7,false,muted);text('Página '+p+' de '+n,R,289,8,false,muted,'right');}doc.setProperties({title:(detail?'Extrato detalhado':'Resumo financeiro')+' - '+supplier,creator:'Sandstride'});return doc;
 }
 root.SupplierReportPDF={build};
})(typeof window!=='undefined'?window:globalThis);
