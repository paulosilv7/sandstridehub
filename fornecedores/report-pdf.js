/* PDF vetorial independente do tema e da impressão da tela. */
(function(root){
 'use strict';
 function build({supplier,from='',to='',entries,detail=false,issued=new Date()},JsPDF=root.jspdf?.jsPDF){
  if(!JsPDF)throw new Error('Gerador de PDF indisponível. Atualize a página e tente novamente.');
  const F=root.FinanceCore,r=F.report(entries,supplier,from,to),money=F.formatMoney,date=s=>s.split('-').reverse().join('/');
  const doc=new JsPDF({unit:'mm',format:'a4'}),left=16,right=194,width=178;let y=0;
  const text=(s,x,yy,size=10,bold=false,color='#252b35',align='left')=>{doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(color);doc.text(String(s).replace(/[−–—]/g,'-').replace(/\u00a0/g,' '),x,yy,{align});};
  function header(){text('SANDSTRIDE',left,19,19,true);text('RELATÓRIO DO FORNECEDOR',right,18,8,false,'#596579','right');doc.setDrawColor('#dce1e9');doc.line(left,25,right,25);y=34;}
  function space(h){if(y+h>277){doc.addPage();header();}}
  function paragraph(s){const lines=doc.splitTextToSize(s,width);space(lines.length*4+5);lines.forEach(line=>{text(line,left,y,9,false,'#596579');y+=4;});y+=5;}
  header();const name=doc.splitTextToSize(supplier,width);name.forEach(line=>{text(line,left,y,18,true);y+=8;});
  paragraph('Período: '+(from?date(from):'Início dos registros')+' a '+(to?date(to):'último registro')+'.');
  doc.setFillColor('#edf1fc');doc.roundedRect(left,y,width,27,3,3,'F');text(r.closing<0?'CRÉDITO COM O FORNECEDOR':'RESTANTE A PAGAR NO FINAL DO PERÍODO',left+6,y+8,9,true);text(money(Math.abs(r.closing)),left+6,y+20,23,true,'#263d71');y+=36;
  const totals=[['Saldo anterior ao período',r.opening],['(+) Compras no período',r.purchases],['(-) Pagamentos realizados no período',-r.payments],['(-) Abatimentos no período',-r.credits],['(=) Saldo ao final do período',r.closing]];
  totals.forEach(([label,value],i)=>{const paid=i===2;if(paid){doc.setFillColor('#e7f4ec');doc.roundedRect(left-2,y-5,width+4,8,1,1,'F');}text(label,left,y,10,i===4||paid,paid?'#216341':'#252b35');text(money(value),right,y,11,i===4||paid,paid?'#216341':'#252b35','right');y+=8;});y+=3;
  paragraph('O saldo anterior inclui a dívida que já existia antes da data inicial. Os pagamentos são considerados pela data em que foram realizados, mesmo quando quitam compras de meses anteriores. Abatimentos reduzem a dívida e não representam dinheiro pago.');
  const grouped=new Map();r.rows.forEach(e=>{const key=detail?e.date:e.date.slice(0,7);if(!grouped.has(key))grouped.set(key,{purchase:0,payment:0,credit:0,qty:0});const row=grouped.get(key);row[e.type]+=e.value;if(e.type==='purchase')row.qty+=e.qty;});
  space(23);text(detail?'Movimentação por dia':'Resumo por mês',left,y,13,true);y+=8;
  function tableHeader(){doc.setFillColor('#f0f2f6');doc.rect(left,y-5,width,9,'F');text('Período',left,y,9,true);text('Movimento',55,y,9,true);text('Valor',right,y,9,true,'#46536a','right');y+=10;}
  tableHeader();let running=r.opening;
  for(const [key,row] of [...grouped].sort(([a],[b])=>a.localeCompare(b))){
   const height=26+(row.payment?9:0)+(row.credit?9:0);if(y+height>277){doc.addPage();header();tableHeader();}
   running+=row.purchase-row.payment-row.credit;const label=detail?date(key):key.slice(5)+'/'+key.slice(0,4);
   text(label,left,y,9,true);text('Compras (+)',55,y,9);text(money(row.purchase),right,y,9,false,'#252b35','right');y+=9;
   if(row.payment){doc.setFillColor('#e7f4ec');doc.roundedRect(left,y-5,width,9,1,1,'F');text('Pagamentos realizados (-)',55,y,9,true,'#216341');text(money(row.payment),right-2,y,10,true,'#216341','right');y+=9;}
   if(row.credit){text('Abatimentos (-)',55,y,9,false,'#856024');text(money(row.credit),right,y,9,false,'#856024','right');y+=9;}
   text('Saldo ao final do '+(detail?'dia':'mês'),55,y,9,true);text(money(running),right,y,9,true,'#252b35','right');y+=6;doc.setDrawColor('#e6e9ee');doc.line(left,y,right,y);y+=9;
  }
  if(!grouped.size){paragraph('Nenhuma movimentação no período selecionado.');}
  y+=6;paragraph('Conferência: saldo anterior + compras - pagamentos - abatimentos = saldo final. Valores em reais. Lançamentos cancelados não são considerados.');
  const pages=doc.getNumberOfPages(),stamp=issued.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
  for(let p=1;p<=pages;p++){doc.setPage(p);text('Emitido em '+stamp+' (Brasília)',left,289,8,false,'#647084');text(p+' / '+pages,right,289,8,false,'#647084','right');}
  doc.setProperties({title:'Relatório - '+supplier,subject:'Resumo financeiro do fornecedor',creator:'Sandstride'});return doc;
 }
 root.SupplierReportPDF={build};
})(typeof window!=='undefined'?window:globalThis);
