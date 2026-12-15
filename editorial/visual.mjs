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
