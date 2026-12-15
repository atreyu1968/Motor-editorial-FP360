// Structural stress fixture: identifiers/topics derived from RD 1631/2009, annex I,
// 0441. NOT official literal CE text, NOT classroom-ready material or an approved plan.
// https://www.boe.es/buscar/doc.php?id=BOE-A-2009-19148
export const units=[
 ['Patrimonio y actividad económica',14,['Ciclo económico','Inversión y financiación','Sectores','Patrimonio','Masas patrimoniales','Masas y ciclo','Clasificación']],
 ['Metodología contable',20,['Ciclo contable','Cuenta','Partida doble','Cargo y abono','Balance de comprobación','Ingresos y gastos','Resultado','Apertura y cierre','Estados contables']],
 ['PGC-PYME',14,['Normativa mercantil','Armonización','Estructura','Principios','Obligatoriedad','Codificación','Códigos patrimoniales','Cuentas anuales','Identificación de cuentas']],
 ['Hechos económicos básicos',32,['Cuentas patrimoniales','Cuentas de gestión','Códigos','Cargo y abono','Asientos','Ejercicio económico','Responsabilidad y confidencialidad']],
 ['Contabilidad informatizada',16,['Altas y bajas','Códigos predefinidos','Conceptos codificados','Bajas autorizadas','Asientos predefinidos','Campos del asiento','Incidencias','Copias de seguridad','Custodia']]
];
export function fullPilot(){
 const module='Técnica Contable (0441) - AUDITORÍA NO OFICIAL',created='2026-03-26T12:00:00Z';
 const students=Array.from({length:5},(_,i)=>({code:'FICTICIO_'+(i+1),group:'AUDITORIA'}));
 const outcomes=units.map(([topic,hours,labels],i)=>{
  const unit='UD'+(i+1)+' · '+topic,ra='RA'+(i+1);
  const criteria=labels.map((label,j)=>({id:ra+'.'+String.fromCharCode(97+j),text:'Indicador sintético: '+label+'.'}));
  return {id:ra,text:'Objetivo sintético: '+topic+'.',weight:100*labels.length/41,criteria:criteria.map(c=>({...c,weight:100/criteria.length,slots:[{unit,kind:'portfolio',weight:60},{unit,kind:'exam',weight:40}]}))};
 });
 const plan={schema:'fp360.grade.plan.v1',module,students,rules:{moduleMin:50,raMin:50,ceMin:50,requiredCEPercent:0,requireAllRA:true,recovery:'best'},outcomes};
 const m={id:'full-pilot',module,code:'0441',sources:'RD 1631/2009, anexo I, 0441. Indicadores sintéticos, no currículo literal.',gradeBook:{plan,records:[]},units:[]};
 for(const [i,[topic,hours,labels]] of units.entries()){
  const ra=outcomes[i],unit=ra.criteria[0].slots[0].unit;
  const criteria=ra.criteria.map(({id,text})=>({id,text}));
  const portfolio={schema:'fp360.portfolio.v1',module,unit,title:'AUDITORÍA - '+topic,instructions:'Datos ficticios para probar el motor, no material didáctico.',minimumPerCE:1,outcomes:[{id:ra.id,text:ra.text,criteria}],activities:criteria.map((c,j)=>({id:'p'+(j+1),ce:c.id,kind:'number',difficulty:'basic',prompt:'Ítem sintético '+c.id+': introduce '+(j+1)+' para probar el contraste.',points:5,answer:j+1,tolerance:0,unit:''}))};
  const bank={schema:'fp360.exam.bank.v1',module,unit,title:'AUDITORÍA - '+topic,policy:{attempts:2,minutes:20,penalty:.25,passPercent:50,noRepeat:true},criteria:criteria.map(c=>({...c,ra:ra.id,perAttempt:1})),questions:criteria.flatMap((c,j)=>[0,1].map(k=>({id:'q'+(j+1)+'-'+k,ce:c.id,prompt:'Ítem sintético '+c.id+' versión '+(k+1)+': selecciona '+(j+1)+'.',options:[String(j+1),String(j+2),String(j+3),String(j+4)],correct:0})))};
  m.units.push({id:'u'+(i+1),unit,hours,ra:ra.text,ce:criteria.map(c=>c.text).join('\n'),portfolioDocs:[{id:'p-ver-'+i,created,doc:portfolio}],examDocs:[{id:'e-ver-'+i,created,doc:bank}],editorialDocs:[],practiceDocs:[]});
 }
 return {m,plan,created};
}
