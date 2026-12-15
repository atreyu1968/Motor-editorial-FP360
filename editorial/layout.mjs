const W=210,H=297;
const finite=(v,min,max,d)=>Number.isFinite(Number(v))&&String(v).trim()!==''?Math.max(min,Math.min(max,Number(v))):d;
export function layoutOptions(config={}){
 const x=finite(config.margin,20,35,20), top=finite(config.vertical,25,40,25);
 return {x,right:W-x,top,bottom:H-top,width:W-2*x,cell:finite(config.cell,3,8,3),cellV:finite(config.cellV,2.5,8,2.5),box:finite(config.boxPad,4,10,4),font:finite(config.font,11,16,11)};
}
