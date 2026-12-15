import JSZip from 'jszip';
import {jsPDF} from 'jspdf';

const W=1920,H=1080,X=64,R=W-X,T=264,B=986,G=24,C=(R-X-G)/2,PAD=32;
const MAX=60, MAX_BYTES=48*1024*1024;
const NAVY='#103B62',TEAL='#008B98',GOLD='#D6A43B',INK='#193548',MUTED='#52697B';
const xml=s=>String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const rect=(x,y,w,h,fill,rx=0,stroke='none')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+rx+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="2"/>';
const txt=(s,x,y,fs,fill=INK,bold=false)=>'<text x="'+x+'" y="'+y+'" font-family="Arial, sans-serif" font-size="'+fs+'" font-weight="'+(bold?'700':'400')+'" fill="'+fill+'" xml:space="preserve">'+xml(s)+'</text>';
const line=(x,y,x2,y2,c)=>'<path d="M'+x+' '+y+' L'+x2+' '+y2+'" stroke="'+c+'" stroke-width="3"/>';
function measureFallback(s,fs){return Array.from(s).reduce((a,c)=>a+(/\s/.test(c)?.38:/[ilI.,:;!|']/u.test(c)?.48:/[MW@%]/u.test(c)?1:0.83)*fs,0)}
export function wrapText(value,width,fs,measure=measureFallback,bold=false){
 const cap=width-5;if(cap<fs*1.1)throw Error('Ancho de tarjeta insuficiente para el texto.');
 const result=[];
 for(const raw of String(value).replace(/\r\n?/g,'\n').replace(/\t/g,'    ').split('\n')){
  if(!raw.trim()){result.push('');continue}
  let l='';
  for(const word of raw.trim().split(/\s+/)){
   const next=l?l+' '+word:word;
   if(measure(next,fs,bold)<=cap){l=next;continue}
   if(l){result.push(l);l=''}
   if(measure(word,fs,bold)<=cap){l=word;continue}
   for(const c of Array.from(word)){
    if(measure(c,fs,bold)>cap)throw Error('Carácter más ancho que el espacio disponible.');
    if(l&&measure(l+c,fs,bold)>cap){result.push(l);l=c}else l+=c;
   }
  }
  if(l)result.push(l);
 }
 return result;
}
const draw=(arr,x,y,fs,step,c=INK,bold=false)=>arr.map((s,i)=>txt(s,x,y+fs+(i*step),fs,c,bold)).join('');
function image(img,x,y,w,h,cover=false,alt=''){
 if(!img||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(img.data)||!(img.width>0&&img.height>0))throw Error('Original gráfico preparado no válido.');
 return '<image x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" preserveAspectRatio="xMidYMid '+(cover?'slice':'meet')+'" href="'+img.data+'"><title>'+xml(alt)+'</title></image>';
}
export function composeInfographics(doc,images={},options={}){
 const a=images.roles||{},byName=images.byName||{},draft=!!options.draft,measure=options.measure||measureFallback;
 if(!draft&&(!a.wide||!a.header||!a.footer))throw Error('Falta la plantilla horizontal, cabecera o pie original.');
 const audience=doc.audience==='profesorado'?'RESERVADO AL PROFESORADO':'ALUMNADO';
 const pages=[],audit=[];let page=null,sec=null,used=0,y=T,col=0,rowH=0,part=0;
 const wrap=(v,w,fs,b=false)=>wrapText(v,w,fs,measure,b);
 function close(){
  if(!page)return;
  pages.push(page);page=null;
 }
 function start(){
  close();if(pages.length>=MAX)throw Error('Colección superior a 60 láminas; divide el documento.');
  part++;page={section:sec.title,part,content:'',index:pages.length+1};used=0;y=T;col=0;rowH=0;
 }
 function flush(){
  if(col){y+=rowH+G;col=0;rowH=0}
 }
 function place(w,h,kind,full=false){
  if(h>B-T+0.001||w>R-X+0.001)throw Error('Bloque demasiado grande: '+kind);
  if(full)flush();
  if(y+h>B+.001){flush();if(y+h>B+.001)start();}
  const x=full?X:X+col*(C+G);
  if(x<X||x+w>R+.001||y<T||y+h>B+.001)throw Error('Bloque fuera de zona segura: '+kind);
  audit.push({page:page.index,kind,x,y,width:w,height:h});
  used++;const at={x,y};
  if(full){y+=h+G}else{rowH=Math.max(rowH,h);col++;if(col===2)flush()}
  return at;
 }
 function card(kind,title,body,{full=false,number=null}={}){
  const w=full?R-X:C, fs=32, step=44,titleFs=28,titleStep=37;
  const titleArr=wrap(title,w-2*PAD,titleFs,true);
  const titleH=titleArr.length*titleStep+20;
  const cap=Math.floor((B-T-2*PAD-titleH)/step);
  if(cap<1)throw Error('Título de tarjeta demasiado largo.');
  const arr=wrap(body,w-2*PAD,fs);
  for(let i=0;i<arr.length;i+=cap){
   const lines=arr.slice(i,i+cap),tag=number!==null?'PASO '+String(number).padStart(2,'0'):(i?'CONTINUACIÓN':title);
   const h=2*PAD+titleH+lines.length*step;
   const {x,y:yy}=place(w,h,kind,full);
   const accent=kind==='callout'?GOLD:TEAL, bg=kind==='callout'?'#FFF5DF':'#F0F6F7';
   page.content+=rect(x,yy,w,h,bg,20,'#CEDDE2')+rect(x,yy,9,h,accent,4);
   const tags=number!==null?wrap(tag,w-2*PAD,titleFs,true):i?wrap(title+' · continuación',w-2*PAD,titleFs,true):titleArr;
   // For continuation labels keep the originally measured title; separate small marker if needed.
   const display=tags.length>titleArr.length?titleArr:tags;
   page.content+=draw(display,x+PAD,yy+PAD,titleFs,titleStep,NAVY,true);
   page.content+=draw(lines,x+PAD,yy+PAD+titleH,fs,step);
  }
 }
 function table(b){
  flush();
  const w=R-X,n=b.headers.length,cw=w/n,fs=26,step=35,px=22,py=18;
  const heads=b.headers.map(v=>wrap(v,cw-2*px,fs,true));
  const hh=Math.max(...heads.map(v=>v.length))*step+2*py;
  if(hh+2*py+step>B-T)throw Error('Cabecera de tabla demasiado extensa.');
  let tablePage=0;
  function row(cells,h,header,shade){
   const at=place(w,h,header?'table-header':'table-row',true);
   // Remove inter-row gap; cells form a contiguous grid.
   y-=G;
   for(let j=0;j<n;j++){
    const x=at.x+j*cw;
    page.content+=rect(x,at.y,cw,h,header?NAVY:shade?'#EDF4F6':'#FFFFFF',0,'#CBDCE2');
    page.content+=draw(cells[j],x+px,at.y+py,fs,step,header?'#FFFFFF':INK,header);
   }
   if(header)tablePage=page.index;
  }
  function head(){
   if(y+hh+2*py+step>B+.001)start();
   row(heads,hh,true,false);
  }
  head();
  for(let r=0;r<b.rows.length;r++){
   const cells=b.rows[r].map(v=>wrap(v,cw-2*px,fs)),total=Math.max(...cells.map(v=>v.length));let i=0;
   while(i<total){
    let fit=Math.floor((B-y-2*py+.001)/step);
    if(fit<1||tablePage!==page.index){start();head();fit=Math.floor((B-y-2*py+.001)/step)}
    if(fit<1)throw Error('No hay espacio para una fila.');
    const take=Math.min(fit,total-i);
    row(cells.map(v=>v.slice(i,i+take)),take*step+2*py,false,r%2===0);
    i+=take;if(i<total){start();head()}
   }
  }
  y+=G;
 }
 for(const s of doc.sections){
  sec=s;part=0;start();let blockNo=0;
  for(const b of s.blocks){
   blockNo++;
   switch(b.kind){
    case 'paragraph':card('paragraph','IDEA '+String(blockNo).padStart(2,'0'),b.text);break;
    case 'callout':card('callout',b.title,b.text);break;
    case 'list':b.items.forEach((v,i)=>card('step','PASO '+String(i+1).padStart(2,'0'),v,{number:i+1}));break;
    case 'table':table(b);break;
    case 'image':{
     const img=Object.hasOwn(byName,b.asset)?byName[b.asset]:null;
     if(!img){if(!draft)throw Error('Original no disponible: '+b.asset);card('callout','IMAGEN PENDIENTE',b.asset+' — '+b.alt);break}
     const cap=wrap(b.caption||b.alt,R-X-2*PAD,28),ch=cap.length*38;
     const h=Math.min(B-T-2*PAD-ch-12,450);
     if(h<140)throw Error('Leyenda gráfica demasiado extensa.');
     const {x,y:yy}=place(R-X,h+2*PAD+ch+12,'image',true);
     page.content+=rect(x,yy,R-X,h+2*PAD+ch+12,'#F0F6F7',20,'#CEDDE2')+image(img,x+PAD,yy+PAD,R-X-2*PAD,h,false,b.alt)+draw(cap,x+PAD,yy+PAD+h+12,28,38);
     break;
    }
    default:throw Error('Bloque no admitido.');
   }
  }
  close();
 }
 const result=pages.map((p,i)=>{
  const title=wrap(p.section+(p.part>1?' · continuación '+p.part:''),R-X-40,48,true);
  if(title.length>2)throw Error('Título de sección demasiado extenso; acórtalo en el JSON.');
  const module=wrap(doc.module+' | '+doc.unit,R-X-300,24,true);
  if(module.length>2)throw Error('Identificación de módulo/unidad demasiado extensa.');
  const header=rect(0,0,W,100,NAVY)+(a.header?image(a.header,0,0,W,100,true,'Cabecera original'):'');
  const footer=rect(0,1008,W,72,NAVY)+(a.footer?image(a.footer,0,1008,W,72,true,'Pie original'):'')+rect(0,1008,940,72,NAVY)+txt((draft?'BORRADOR | ':'REVISIÓN | ')+audience,64,1053,24,'#FFFFFF',true)+rect(1620,1008,300,72,NAVY)+txt(String(i+1).padStart(2,'0')+' / '+String(pages.length).padStart(2,'0'),1690,1053,28,'#FFFFFF',true);
  const titleBg=rect(0,100,W,146,NAVY)+(a.wide?image(a.wide,0,100,W,146,true,'Plantilla gráfica horizontal'):'')+rect(X,108,R-X,130,NAVY,14);
  const topLabel=draw(module,X+20,10,24,30,'#FFFFFF',true);
  return {index:i+1,section:p.section,svg:'<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080" role="img"><title>'+xml(p.section)+'</title><desc>'+xml(doc.module+' | '+doc.unit+' | '+audience+' | '+(draft?'Borrador':'Revisión docente pendiente'))+'</desc>'+rect(0,0,W,H,'#FFFFFF')+header+rect(X,8,R-X,84,NAVY,10)+topLabel+titleBg+draw(title,X+20,112,48,54,'#FFFFFF',true)+line(X,252,R,252,TEAL)+p.content+footer+'</svg>'};
 });
 return {pages:result,audit,width:W,height:H,draft};
}
export function browserMeasure(){
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('Canvas no disponible.');
 return (s,fs,bold)=>{ctx.font=(bold?'700 ':'400 ')+fs+'px Arial';return ctx.measureText(s).width};
}
export async function rasterizeSvg(svg){
 const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
 try{
  const img=new Image();
  await new Promise((ok,fail)=>{img.onload=ok;img.onerror=()=>fail(Error('No se pudo rasterizar el SVG'));img.src=url});
  const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas no disponible.');
  ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,W,H);ctx.drawImage(img,0,0,W,H);
  const blob=await new Promise(ok=>canvas.toBlob(ok,'image/png'));
  if(!blob)throw Error('No se pudo generar PNG.');
  return {png:new Uint8Array(await blob.arrayBuffer()),jpeg:canvas.toDataURL('image/jpeg',.91)};
 }finally{URL.revokeObjectURL(url)}
}
export async function generateInfographicPack(doc,config={},images={},options={}){
 const measure=options.measure||browserMeasure(),result=composeInfographics(doc,images,{...options,measure});
 const zip=new JSZip(),pdf=new jsPDF({orientation:'landscape',unit:'mm',format:[338.666667,190.5],compress:true});
 let total=0;
 const raster=options.rasterize||rasterizeSvg;
 for(const p of result.pages){
  const id=String(p.index).padStart(3,'0'),name='infografia_'+id;
  const {png,jpeg}=await raster(p.svg);
  total+=new TextEncoder().encode(p.svg).length+png.byteLength;
  if(total>MAX_BYTES)throw Error('Colección gráfica demasiado grande; divide el contenido.');
  zip.file('SVG/'+name+'.svg',p.svg);zip.file('PNG/'+name+'.png',png);
  if(p.index>1)pdf.addPage([338.666667,190.5],'landscape');
  pdf.addImage(jpeg,'JPEG',0,0,338.666667,190.5,'page_'+id,'FAST');
 }
 const pdfBytes=pdf.output('arraybuffer');
 zip.file('Coleccion_'+(result.draft?'BORRADOR':'REVISION')+'.pdf',pdfBytes);
 zip.file('contenido_editorial.json',JSON.stringify(doc,null,2));
 zip.file('auditoria_geometrica.json',JSON.stringify({width:W,height:H,pages:result.pages.length,draft:result.draft,blocks:result.audit,visualReview:'pendiente',curriculumReview:'pendiente'},null,2));
 zip.file('LEEME.txt','Motor Editorial FP360 — Colección de infografías\n'+(result.draft?'BORRADOR':'REVISIÓN DOCENTE PENDIENTE')+'\nDestinatario: '+doc.audience+'\nSVG vectoriales editables, PNG 1920 x 1080 y PDF recopilatorio rasterizado. El JSON es el original de contenido. Las imágenes se incorporan como copias JPEG; no se modifican los originales SQLite. Revisa visualmente todas las láminas y contrasta el currículo antes de distribuir. Los SVG incluyen textos editables; no contienen scripts ni referencias remotas.\n');
 const bytes=await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'});
 if(bytes.byteLength>MAX_BYTES)throw Error('ZIP superior a 48 MiB.');
 return {bytes,pages:result.pages.length,audit:result.audit};
}
