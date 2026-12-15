import {validatePortfolio} from './portfolio.mjs';
import {validateBank} from './exam.mjs';
import {validatePlan} from './gradebook.mjs';
const schema=d=>d?.schema==='fp360.portfolio.v1'?['activities',validatePortfolio]:d?.schema==='fp360.exam.bank.v1'?['questions',validateBank]:(()=>{throw Error('Maestro no admitido')})();
export function editItem(doc,previousId,item){
 const [field,validate]=schema(doc);validate(doc);
 const d=structuredClone(doc),at=d[field].findIndex(x=>x.id===previousId);
 if(previousId!==null&&at<0)throw Error('Elemento no encontrado');
 if(previousId===null)d[field].push(structuredClone(item));else if(item===null)d[field].splice(at,1);else d[field][at]=structuredClone(item);
 return validate(d);
}
export function editPolicy(doc,policy,quotas){
 validateBank(doc);const d=structuredClone(doc);d.policy=structuredClone(policy);
 for(const c of d.criteria){if(!Object.hasOwn(quotas,c.id))throw Error('Falta cuota del CE '+c.id);c.perAttempt=quotas[c.id]}
 return validateBank(d);
}
export function editPlan(plan,rules,{equal=false,portfolioPercent=null}={}){
 validatePlan(plan);const p=structuredClone(plan);p.rules=structuredClone(rules);
 const count=p.outcomes.reduce((s,r)=>s+r.criteria.length,0);
 if(portfolioPercent!==null&&(!Number.isFinite(portfolioPercent)||portfolioPercent<=0||portfolioPercent>=100))throw Error('Peso del portafolio entre 0 y 100, excluidos los extremos');
 for(const r of p.outcomes){
  if(equal)r.weight=100*r.criteria.length/count;
  for(const c of r.criteria){
   if(equal)c.weight=100/r.criteria.length;
   if(portfolioPercent!==null){
    const pf=c.slots.filter(s=>s.kind==='portfolio'),ex=c.slots.filter(s=>s.kind==='exam');
    if(!pf.length||!ex.length)throw Error('El CE '+c.id+' no tiene ambos instrumentos; no se inventan asignaciones.');
    for(const s of pf)s.weight=portfolioPercent/pf.length;
    for(const s of ex)s.weight=(100-portfolioPercent)/ex.length;
   }
  }
 }
 return validatePlan(p);
}

export function normalizeCurriculum(c){
 if(c==null)return null;
 if(!c||Object.keys(c).length!==3||!Array.isArray(c.outcomes)||typeof c.source!=='string'||!c.source.trim()||c.source.length>30000||typeof c.module!=='string'||!c.module.trim()||c.module.length>250)throw Error('Currículo estructurado inválido');
 const ras=new Set(),ces=new Set(),id=s=>typeof s==='string'&&/^[A-Za-z0-9_.-]{1,60}$/.test(s),text=s=>typeof s==='string'&&s.trim()&&s.length<=3000&&!/[\u0000-\u001f]/.test(s);
 if(!c.outcomes.length||c.outcomes.length>30)throw Error('Introduce entre 1 y 30 RA');
 for(const r of c.outcomes){
  if(!r||Object.keys(r).length!==3||!id(r.id)||!text(r.text)||ras.has(r.id)||!Array.isArray(r.criteria)||!r.criteria.length||r.criteria.length>30)throw Error('RA inválido o duplicado; requiere CE');
  ras.add(r.id);
  for(const x of r.criteria){if(!x||Object.keys(x).length!==2||!id(x.id)||!text(x.text)||ces.has(x.id))throw Error('CE inválido o duplicado');ces.add(x.id)}
 }
 if(ces.size>120)throw Error('Máximo 120 CE por unidad');
 return structuredClone(c);
}
export function curriculumText(c){
 c=normalizeCurriculum(c);if(!c)throw Error('Confirma los RA y CE de la unidad');
 return {ra:c.outcomes.map(r=>r.id+' · '+r.text).join('\n'),ce:c.outcomes.flatMap(r=>r.criteria.map(x=>x.id+' · '+x.text)).join('\n')};
}
export function confirmedCurriculum(m,u){
 const c=normalizeCurriculum(u.curriculum),t=curriculumText(c);
 if(c.module!==String(m.module).trim()||c.source!==String(m.sources).trim()||t.ra!==u.ra||t.ce!==u.ce)throw Error('El currículo, módulo o fuentes han cambiado. Confirma nuevamente la ficha de esta unidad.');
 if(!String(u.unit).trim())throw Error('Identifica la unidad');
 return c.outcomes;
}
export function starter(m,u,kind,settings){
 const outcomes=confirmedCurriculum(m,u),module=String(m.module).trim(),unit=String(u.unit).trim(),title=settings.title.trim();
 if(!title||title.length>250)throw Error('Introduce un título válido');
 if(kind==='portfolio'){
  if(!settings.instructions.trim()||settings.instructions.length>6000||!Number.isInteger(settings.minimumPerCE)||settings.minimumPerCE<1||settings.minimumPerCE>20)throw Error('Instrucciones o mínimo de actividades inválidos');
  return {schema:'fp360.portfolio.v1',module,unit,title,instructions:settings.instructions,minimumPerCE:settings.minimumPerCE,outcomes,activities:[]};
 }
 if(kind==='exam')return {schema:'fp360.exam.bank.v1',module,unit,title,policy:{attempts:1,minutes:settings.minutes,penalty:settings.penalty,passPercent:settings.passPercent,noRepeat:true},criteria:outcomes.flatMap(r=>r.criteria.map(c=>({...c,ra:r.id,perAttempt:1}))),questions:[]};
 throw Error('Instrumento desconocido');
}
export function firstItem(d,item){
 if(d.schema==='fp360.portfolio.v1'&&d.activities.length===0)return validatePortfolio({...d,activities:[item]});
 if(d.schema==='fp360.exam.bank.v1'&&d.questions.length===0)return validateBank({...d,questions:[item]});
 throw Error('El instrumento ya tiene elementos');
}
export function planFromCurricula(m,students,rules,portfolioPercent){
 if(!Number.isFinite(portfolioPercent)||portfolioPercent<=0||portfolioPercent>=100)throw Error('Peso de portafolio entre 0 y 100, sin extremos');
 const outcomes=new Map(),ceMap=new Map(),unitNames=new Set();
 for(const u of m.units){
  const unit=String(u.unit).trim();if(unitNames.has(unit))throw Error('Títulos de unidad duplicados');unitNames.add(unit);
  for(const ra of confirmedCurriculum(m,u)){
   let r=outcomes.get(ra.id);
   if(!r){r={id:ra.id,text:ra.text,weight:0,criteria:[]};outcomes.set(ra.id,r)}else if(r.text!==ra.text)throw Error('Texto de RA incompatible: '+ra.id);
   for(const c of ra.criteria){
    let x=ceMap.get(c.id);
    if(!x){x={ra:ra.id,criterion:{id:c.id,text:c.text,weight:0,slots:[]}};ceMap.set(c.id,x);r.criteria.push(x.criterion)}
    if(x.ra!==ra.id||x.criterion.text!==c.text)throw Error('Texto o RA de CE incompatible: '+c.id);
    x.criterion.slots.push({unit,kind:'portfolio',weight:0},{unit,kind:'exam',weight:0});
   }
  }
 }
 for(const r of outcomes.values()){
  r.weight=100*r.criteria.length/ceMap.size;
  for(const c of r.criteria){c.weight=100/r.criteria.length;const n=c.slots.length/2;for(const s of c.slots)s.weight=(s.kind==='portfolio'?portfolioPercent:100-portfolioPercent)/n;}
 }
 return validatePlan({schema:'fp360.grade.plan.v1',module:String(m.module).trim(),students,rules,outcomes:[...outcomes.values()]});
}
