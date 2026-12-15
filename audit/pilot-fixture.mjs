// Synthetic pilot, not an official curriculum or a real student record.
export function pilot(){
 const module='Técnica Contable (0441)',unit='UD4. Registro de compraventa',created='2026-03-26T12:00:00Z';
 const ra={id:'PILOTO-RA',text:'Objetivo ficticio de auditoría: registrar operaciones de compraventa.'};
 const criteria=[{id:'PILOTO-CE1',text:'Calcular base, IGIC y total de una compra.'},{id:'PILOTO-CE2',text:'Registrar y justificar compra a crédito y pago.'}];
 const caseText='SP-TEB-UD04-001 v1.0. Distribuciones Teide, S. L. compra a crédito a Suministros Atlántico, S. L. el 10/03/2026: 10 unidades a 120 euros, base 1.200 euros, IGIC deducible 7 % = 84 euros, total 1.284 euros. Pago por transferencia el 25/03/2026.';
 const exerciseText='SP-TEB-UD04-001 v1.0. Distribuciones Teide, S. L. compra a crédito a Suministros Atlántico, S. L. el 10/03/2026: 10 unidades a 120 euros por unidad, IGIC deducible 7 %. El 25/03/2026 se paga íntegramente por transferencia bancaria.';
 const table={kind:'table',headers:['Fecha','Cuenta','Debe (EUR)','Haber (EUR)'],rows:[['10/03/2026','600 Compras','1.200,00',''],['10/03/2026','472 IGIC soportado','84,00',''],['10/03/2026','400 Proveedores','','1.284,00'],['25/03/2026','400 Proveedores','1.284,00',''],['25/03/2026','572 Bancos','','1.284,00']]};
 const titles={unit_plan:'Ficha curricular',manual:'Manual',guide:'Guía docente',presentation:'Presentación',infographic:'Infografías',activities:'Cuaderno de actividades',solutions:'Solucionario',case:'Supuesto profesional'};
 const editorialDocs=Object.keys(titles).map(type=>{
  const teacher=['unit_plan','guide','solutions'].includes(type),exercise=['activities','case'].includes(type);
  const blocks=[{kind:'paragraph',text:exercise?exerciseText:caseText},{kind:'callout',title:'Piloto técnico',text:'Material ficticio para auditoría. Los identificadores PILOTO no son RA ni CE oficiales.'}];
  if(!exercise)blocks.push(table,{kind:'list',items:['Calcula la base imponible.','Comprueba el IGIC y el total.','Registra la compra y el pago.']});
  else blocks.push({kind:'list',items:['Calcula los importes de la factura.','Registra los asientos de compra y pago.','Comprueba el saldo pendiente.']});
  if(teacher)blocks.push({kind:'paragraph',text:'MARCADOR_RESERVADO_PILOTO. El saldo pendiente de la deuda tras el pago es 0 euros.'});
  return {id:'doc-'+type,created,doc:{schema:'fp360.editorial.v1',type,audience:teacher?'profesorado':'alumnado',module,unit,title:'PILOTO NO OFICIAL - '+titles[type],criteria,sections:[{title:'Compra y pago',criteria:criteria.map(c=>c.id),blocks}]}};
 });
 const practice={schema:'fp360.practice.v1',module,unit,title:'PILOTO - práctica',intro:exerciseText,criteria,questions:[
  {id:'q1',kind:'number',prompt:'Importe del IGIC',criteria:[criteria[0].id],hint:'Base por tipo',feedback:'84 euros',answer:84,tolerance:.01,unit:'EUR'},
  {id:'q2',kind:'choice',prompt:'Cuenta de pago bancario',criteria:[criteria[1].id],hint:'Tesorería',feedback:'572 Bancos',options:['400','572','600'],correct:1}
 ]};
 const portfolio={schema:'fp360.portfolio.v1',module,unit,title:'PILOTO - portafolio',instructions:exerciseText,minimumPerCE:1,outcomes:[{...ra,criteria}],activities:[
  {id:'p1',ce:criteria[0].id,kind:'number',difficulty:'basic',prompt:'Calcula la cuota de IGIC.',points:5,answer:84,tolerance:.01,unit:'EUR'},
  {id:'p2',ce:criteria[0].id,kind:'number',difficulty:'basic',prompt:'Calcula el total de la factura.',points:5,answer:1284,tolerance:.01,unit:'EUR'},
  {id:'p3',ce:criteria[1].id,kind:'choice',difficulty:'intermediate',prompt:'Cuenta abonada al pagar por transferencia.',points:5,options:['400','572','600'],correct:1},
  {id:'p4',ce:criteria[1].id,kind:'open',difficulty:'advanced',prompt:'Justifica los dos asientos y el saldo pendiente.',points:5,solution:'SOLUCION_RESERVADA_PILOTO: Debe 600 1200, 472 84; Haber 400 1284. Debe 400 1284; Haber 572 1284. Saldo 0.',rubric:[{points:0,description:'No evidencia'},{points:3,description:'Parcial'},{points:5,description:'Completo'}]}
 ]};
 const questions=[
  ['e1',0,'Base imponible de la compra.',['1200','84','1284'],0],
  ['e2',0,'Cuota de IGIC.',['1200','84','1284'],1],
  ['e3',0,'Importe total de la factura.',['1200','84','1284'],2],
  ['e4',0,'Expresión que calcula la cuota tributaria.',['120 × 0,07','10 × 120 × 0,07','10 × 120 × 1,07'],1],
  ['e5',1,'Cuenta de compras de mercaderías.',['600','400','572'],0],
  ['e6',1,'Cuenta del proveedor.',['600','400','572'],1],
  ['e7',1,'Cuenta abonada al realizar el pago.',['600','400','572'],2],
  ['e8',1,'Saldo de la deuda después del pago.',['0','84','1284'],0]
 ].map(([id,c,prompt,options,correct])=>({id,ce:criteria[c].id,prompt:exerciseText+'\n'+prompt,options,correct}));
 const bank={schema:'fp360.exam.bank.v1',module,unit,title:'PILOTO - banco',policy:{attempts:2,minutes:20,penalty:.25,passPercent:50,noRepeat:true},criteria:criteria.map(c=>({...c,ra:ra.id,perAttempt:2})),questions};
 const plan={schema:'fp360.grade.plan.v1',module,students:Array.from({length:5},(_,i)=>({code:'FICTICIO_'+(i+1),group:'AUDITORIA'})),rules:{moduleMin:50,raMin:50,ceMin:50,requiredCEPercent:80,requireAllRA:true,recovery:'best'},outcomes:[{...ra,weight:100,criteria:criteria.map(c=>({...c,weight:50,slots:[{unit,kind:'portfolio',weight:60},{unit,kind:'exam',weight:40}]}))}]};
 const u={id:'pilot-u',unit,ra:ra.text,ce:criteria.map(c=>c.text).join('\n'),contents:'Compra, IGIC, pago',scenario:caseText,selected:['plan','manual','slides','info','activities','case','html','scorm','portfolio','test','grade'],editorialDocs,practiceDocs:[{id:'practice1',created,doc:practice}],portfolioDocs:[{id:'portfolio1',created,doc:portfolio}],examDocs:[{id:'bank1',created,doc:bank}],production:{choices:{...Object.fromEntries(editorialDocs.map(r=>[r.doc.type,r.id])),practice:'practice1',scorm:'practice1',portfolio:'portfolio1',exam:'bank1'},reviews:{},contextReview:''}};
 const m={id:'pilot-m',module,code:'0441',sources:'Fuentes sintéticas de auditoría, no currículo oficial',approved:true,identity:'existing',assetInventory:'Originales sintéticos generados por Canvas para auditoría',units:[u],gradeBook:{plan,records:[]}};
 return {m,u,portfolio,bank,plan,caseText};
}
