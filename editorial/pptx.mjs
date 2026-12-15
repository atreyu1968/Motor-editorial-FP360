import PptxGenJS from 'pptxgenjs';
const W=13.333333,H=7.5,navy='103B62',teal='008B98',ink='193548',gold='D6A43B',white='FFFFFF';
const X=.6,R=W-.6,T=1.65,B=6.85,WIDTH=R-X,MAX_SLIDES=200;
const normal=s=>String(s).replace(/\r\n?/g,'\n').replace(/\t/g,'    ');
// Conservative em-based estimates; not a substitute for rendering with the installed font.
export function wrapText(value,width,pt){
 const cap=Math.floor((width-.16)*72/pt);
 if(cap<2)throw Error('Cuadro demasiado estrecho para la tipografía.');
 const out=[];
 for(const raw of normal(value).split('\n')){
  if(!raw.trim()){out.push('');continue}
  let line='';
  for(const word of raw.trim().split(/\s+/)){
   const chars=Array.from(word);
   if(chars.length>cap){
    if(line){out.push(line);line=''}
    while(chars.length>cap)out.push(chars.splice(0,cap).join(''));
    line=chars.join('');
   }else if(Array.from(line+(line?' ':'')+word).length<=cap)line+=(line?' ':'')+word;
   else{out.push(line);line=word}
  }
  if(line)out.push(line);
 }
 return out;
}
export async function generatePptx(doc,config={},images={},options={}){
 const pptx=new PptxGenJS();pptx.layout='LAYOUT_WIDE';pptx.author='Motor Editorial FP360';pptx.title=doc.title;
 pptx.subject=doc.module+' | '+doc.unit;
 const a=images.roles||{},names=images.byName||{},draft=!!options.draft;
 if(!draft&&(!a.wide||!a.header||!a.footer))throw Error('Se requieren plantilla horizontal gráfica, cabecera y pie activos.');
 const audit=[];let count=0;
 function add(){if(++count>MAX_SLIDES)throw Error('La presentación supera 200 diapositivas. Divide el contenido en documentos separados.');return pptx.addSlide()}
 function shape(s,x,y,w,h,color,line=color){s.addShape(pptx.ShapeType.rect,{x,y,w,h,fill:{color},line:{color:line,width:.7}})}
 function bounds(x,y,w,h){
  if(x<-.001||y<-.001||w<=0||h<=0||x+w>W+.002||y+h>H+.002)throw Error('Elemento fuera de diapositiva');
 }
 function box(s,x,y,w,h,kind){
  if(x<X-.001||y<T-.001||x+w>R+.001||y+h>B+.001)throw Error('Contenido fuera de zona segura: '+kind);
  audit.push({slide:count,x,y,w,h,kind});
 }
 function text(s,value,x,y,w,h,pt,opts={}){
  bounds(x,y,w,h);
  s.addText(value,{x,y,w,h,fontFace:'Arial',fontSize:pt,color:ink,margin:4,breakLine:false,valign:'mid',...opts});
 }
 function graphic(s,img,x,y,w,h,alt,cover=false){
  bounds(x,y,w,h);
  if(!img||!img.data||!Number.isFinite(img.width)||!Number.isFinite(img.height)||img.width<=0||img.height<=0)throw Error('Imagen preparada no válida');
  if(cover)s.addImage({data:img.data,x,y,w,h:w*img.height/img.width,sizing:{type:'cover',w,h},altText:alt});
  else{
   const scale=Math.min(w/img.width,h/img.height),iw=img.width*scale,ih=img.height*scale;
   s.addImage({data:img.data,x:x+(w-iw)/2,y:y+(h-ih)/2,w:iw,h:ih,altText:alt});
  }
 }
 const label=doc.audience==='profesorado'?'RESERVADO AL PROFESORADO':'ALUMNADO';
 const foot=(draft?'BORRADOR | ':'REVISIÓN | ')+label;
 function drawLines(s,lines,x,y,w,pt,step,opts={}){
  lines.forEach((v,i)=>text(s,v||' ',x,y+i*step,w,step,pt,opts));
 }
 const note=(sec,extra='')=>'Módulo: '+doc.module+'\nUnidad: '+doc.unit+'\nSección: '+sec.title+'\nCE declarados: '+(sec.criteria.join(', ')||'Sin CE declarados')+'\n'+extra+'\nVerificar rigor curricular y maquetación antes de usar.';
 function contentSlide(sec,continued=false,extra=''){
  const s=add();s.background={color:white};
  shape(s,0,0,W,.52,navy);if(a.header)graphic(s,a.header,0,0,W,.52,'Cabecera del módulo',true);
  shape(s,0,7.05,W,.45,navy);if(a.footer)graphic(s,a.footer,0,7.05,W,.45,'Pie del módulo',true);
  shape(s,0,7.05,5.4,.45,navy);text(s,foot,.12,7.075,5.15,.38,10,{color:white,bold:true});
  shape(s,W-1.0,7.05,1,.45,navy);text(s,String(count),W-.85,7.075,.7,.38,12,{color:white,align:'right'});
  const title=wrapText(sec.title+(continued?' (continuación)':''),WIDTH,24);
  if(title.length>2)throw Error('Título de sección demasiado extenso para una diapositiva. Acórtalo en el JSON.');
  drawLines(s,title,X,.63,WIDTH,24,.42,{bold:true,color:navy});
  shape(s,X,1.52,WIDTH,.04,teal);
  s.addNotes(note(sec,extra));
  return s;
 }
 function textBlock(sec,value,{bullet=false,callout=false,title=''}={}){
  const pt=20,step=.43,pad=callout?.26:.08,x=X+pad,w=WIDTH-2*pad;
  const lines=wrapText((bullet?'• ':'')+value,w,pt);
  const titleLines=callout?wrapText(title,w,21):[];
  const overhead=callout?titleLines.length*.45+.18:0;
  const capacity=Math.floor((B-T-2*pad-overhead)/step);
  if(capacity<1)throw Error('Recuadro o título demasiado extenso.');
  for(let i=0;i<lines.length;i+=capacity){
   const arr=lines.slice(i,i+capacity),s=contentSlide(sec,i>0,callout?'Concepto: '+title:'');
   const h=2*pad+overhead+arr.length*step;
   box(s,X,T,WIDTH,h,callout?'callout':'text');
   if(callout){shape(s,X,T,WIDTH,h,'E8F4F4',teal);drawLines(s,titleLines,x,T+pad,w,21,.45,{bold:true,color:navy})}
   drawLines(s,arr,x,T+pad+overhead,w,pt,step);
  }
 }
 function table(sec,b){
  // Editable cells as separate PowerPoint text objects over editable rectangle shapes.
  const n=b.headers.length,cw=WIDTH/n,px=.14,py=.11,pt=16,step=.33;
  const heads=b.headers.map(v=>wrapText(v,cw-2*px,pt));
  const hh=Math.max(...heads.map(v=>v.length))*step+2*py;
  const capacity=Math.floor((B-T-hh-2*py)/step);
  if(capacity<1)throw Error('Cabecera de tabla demasiado alta; divide columnas o simplifica títulos.');
  let s,y;
  function row(cells,h,header,shade){
   box(s,X,y,WIDTH,h,header?'table-header':'table-row');
   cells.forEach((arr,j)=>{
    const x=X+j*cw;shape(s,x,y,cw,h,header?navy:shade?'EDF4F6':white,'B8CBD3');
    drawLines(s,arr,x+px,y+py,cw-2*px,pt,step,{color:header?white:ink,bold:header});
   });
   y+=h;
  }
  function next(){s=contentSlide(sec,!!s,'Tabla: '+b.headers.join(' | '));y=T;row(heads,hh,true,false)}
  next();
  for(let r=0;r<b.rows.length;r++){
   const cells=b.rows[r].map(v=>wrapText(v,cw-2*px,pt)),total=Math.max(...cells.map(v=>v.length));let i=0;
   while(i<total){
    let fit=Math.floor((B-y-2*py+.00001)/step);
    if(fit<1){next();fit=capacity}
    const take=Math.min(fit,total-i);
    row(cells.map(v=>v.slice(i,i+take)),take*step+2*py,false,r%2===0);
    i+=take;if(i<total)next();
   }
  }
 }
 const cover=add();cover.background={color:navy};
 if(a.wide)graphic(cover,a.wide,0,0,W,H,'Imagen maestra horizontal',true);
 else if(a.cover)graphic(cover,a.cover,0,0,W,H,'Adaptación de portada',true);
 else{shape(cover,0,5.85,W,1.65,teal);shape(cover,0,7.28,W,.22,gold)}
 const ct=wrapText(doc.title,W-1.5,34),meta=wrapText(doc.module+' | '+doc.unit,W-1.5,20);
 const ch=ct.length*.59+meta.length*.37+.95;
 if(ch>6.25)throw Error('Título y metadatos de portada demasiado extensos.');
 const cy=(H-ch)/2;shape(cover,.65,cy,W-1.3,ch,navy);
 drawLines(cover,ct,.75,cy+.12,W-1.5,34,.59,{bold:true,color:white});
 drawLines(cover,meta,.75,cy+.12+ct.length*.59,W-1.5,20,.37,{color:white});
 text(cover,foot,.75,cy+ch-.55,W-1.5,.4,14,{color:white,bold:true});
 cover.addNotes('Presentación para revisión docente. '+label);
 for(const sec of doc.sections){
  for(const b of sec.blocks){
   switch(b.kind){
    case 'paragraph':textBlock(sec,b.text);break;
    case 'list':textBlock(sec,b.items.map(v=>'• '+v).join('\n'));break;
    case 'callout':textBlock(sec,b.text,{callout:true,title:b.title});break;
    case 'table':table(sec,b);break;
    case 'image':{
     const img=Object.hasOwn(names,b.asset)?names[b.asset]:null;
     if(!img){if(!draft)throw Error('Imagen no disponible: '+b.asset);textBlock(sec,b.asset+' — '+b.alt,{callout:true,title:'Imagen pendiente'});break}
     const cap=wrapText(b.caption||b.alt,WIDTH,16),step=.32,captionH=cap.length*step+.15;
     if(captionH>B-T-1.2)throw Error('Leyenda gráfica demasiado extensa.');
     const s=contentSlide(sec,false,b.alt);box(s,X,T,WIDTH,B-T,'image');
     graphic(s,img,X,T,WIDTH,B-T-captionH,b.alt);
     drawLines(s,cap,X,B-captionH+.1,WIDTH,16,step,{align:'center'});break;
    }
    default:throw Error('Tipo de bloque no admitido.');
   }
  }
 }
 return {bytes:await pptx.write({outputType:'arraybuffer',compression:true}),slides:count,audit};
}
