import { jsPDF } from 'jspdf';

const W=210,H=297, navy='#103b62', teal='#008b98', gold='#d6a43b', ink='#193548';
const finite=(v,min,max,d)=>Number.isFinite(Number(v))&&String(v).trim()!==''?Math.max(min,Math.min(max,Number(v))):d;
export function layoutOptions(config={}){
 const x=finite(config.margin,20,35,20), top=finite(config.vertical,25,40,25);
 return {x,right:W-x,top,bottom:H-top,width:W-2*x,cell:finite(config.cell,3,8,3),cellV:finite(config.cellV,2.5,8,2.5),box:finite(config.boxPad,4,10,4),font:finite(config.font,11,16,11)};
}
// Standard PDF fonts cover Spanish and a limited WinAnsi repertoire.
// Never silently replace unsupported characters with corrupt glyphs.
function text(s){
 s=String(s).replace(/\r\n?/g,'\n').replace(/\t/g,'    ');
 if(/[^\u0020-\u007e\u00a0-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013-\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122\n]/u.test(s))throw Error('El PDF alfa admite caracteres latinos de WinAnsi. Revisa símbolos, fórmulas o alfabetos no compatibles: '+s.slice(0,70));
 return s;
}
export function generatePdf(doc,config={},images={},options={}){
 const p=new jsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true,putOnlyUsedFonts:true});
 const l=layoutOptions(config),draft=!!options.draft;
 const a=images.roles||{}, byName=images.byName||{};
 if(!draft&&(!a.cover||!a.header||!a.footer))throw Error('Se requieren portada, cabecera y pie activos para una edición no marcada como borrador.');
 const headerHeight=15,footerHeight=12;
 const top=Math.max(l.top,headerHeight+5),bottom=Math.min(l.bottom,H-footerHeight-5);
 let y=top, page=1, audit=[];
 const size=(n,bold=false)=>{p.setFont('helvetica',bold?'bold':'normal');p.setFontSize(n);p.setTextColor(ink)};
 const lines=(s,w,n,bold=false)=>{
  if(w<=0)throw Error('Ancho de composición insuficiente.');
  size(n,bold);return text(s).split('\n').flatMap(line=>{
   if(!line)return [''];
   // splitTextToSize normally breaks long words; verify all measured widths.
   const result=p.splitTextToSize(line,w-0.3);
   return result.flatMap(part=>{
    if(p.getTextWidth(part)<=w+0.01)return [part];
    const out=[];let chunk='';
    for(const c of part){if(p.getTextWidth(chunk+c)>w-0.3&&chunk){out.push(chunk);chunk=c}else chunk+=c;}
    if(chunk)out.push(chunk);return out;
   });
  });
 };
 const lineHeight=n=>n*25.4/72*1.35;
 function record(kind,x,yy,w,h){
  if(x<l.x-0.01||x+w>l.right+0.01||yy<top-0.01||yy+h>bottom+0.01)throw Error('Bloque fuera del área útil: '+kind);
  audit.push({page,kind,x,y:yy,width:w,height:h});
 }
 function imageFit(img,x,yy,w,h,mode='contain'){
  if(!img||!img.data||!Number.isFinite(img.width)||!Number.isFinite(img.height)||img.width<=0||img.height<=0)throw Error('Imagen no válida.');
  const scale=mode==='cover'?Math.max(w/img.width,h/img.height):Math.min(w/img.width,h/img.height);
  const dw=img.width*scale,dh=img.height*scale;
  p.saveGraphicsState();
  p.rect(x,yy,w,h,null);p.clip();p.discardPath();
  p.addImage(img.data,'JPEG',x+(w-dw)/2,yy+(h-dh)/2,dw,dh,img.alias, 'FAST');
  p.restoreGraphicsState();
 }
 function drawLines(arr,x,yy,n,bold=false,color=ink){
  size(n,bold);p.setTextColor(color);
  const step=lineHeight(n);
  for(let i=0;i<arr.length;i++)p.text(arr[i],x,yy+(i+0.78)*step);
 }
 function newPage(){
  p.addPage();page++;y=top;
  p.setFillColor(navy);p.rect(0,0,W,headerHeight,'F');
  if(a.header)imageFit(a.header,0,0,W,headerHeight,'cover');
  p.setFillColor(navy);p.rect(0,H-footerHeight,W,footerHeight,'F');
  if(a.footer)imageFit(a.footer,0,H-footerHeight,W,footerHeight,'cover');
  // Opaque number tag protects contrast over any graphic.
  p.setFillColor(navy);p.rect(W-48,H-footerHeight,48,footerHeight,'F');
  size(10,true);p.setTextColor('#ffffff');p.text((draft?'BORRADOR | ':'')+String(page-1),W-6,H-4,{align:'right'});
  if(doc.audience==='profesorado'){size(8,true);p.setTextColor(navy);p.text('RESERVADO AL PROFESORADO',l.x,headerHeight+3.5)}
 }
 function ensure(h){if(h>bottom-top+0.01)throw Error('Un bloque no puede caber en una página.');if(y+h>bottom+0.001)newPage()}
 function paragraph(s,{font=l.font,bold=false,indent=0,gap=2.5,kind='paragraph'}={}){
  const arr=lines(s,l.width-indent,font,bold),step=lineHeight(font);
  let i=0;while(i<arr.length){
   ensure(step);const take=Math.min(arr.length-i,Math.floor((bottom-y+0.0001)/step));
   const hh=take*step;record(kind,l.x+indent,y,l.width-indent,hh);drawLines(arr.slice(i,i+take),l.x+indent,y,font,bold);y+=hh;i+=take;
   if(i<arr.length)newPage();
  }y=Math.min(bottom,y+gap);
 }
 function callout(title,body){
  const font=l.font, pad=l.box,w=l.width-2*pad,step=lineHeight(font);
  const headline=lines(title,w,font,true), rest=lines(body,w,font);
  let i=0, first=true;
  while(i<rest.length){
   const head=first?headline:lines(title+' (continuación)',w,font,true), overhead=2*pad+head.length*step+1.5;
   if(overhead+step>bottom-top)throw Error('Título del recuadro demasiado largo.');
   ensure(overhead+step);
   const take=Math.min(rest.length-i,Math.floor((bottom-y-overhead+0.0001)/step)), h=overhead+take*step;
   record('callout',l.x,y,l.width,h);p.setFillColor('#e8f4f4');p.setDrawColor(teal);p.roundedRect(l.x,y,l.width,h,2,2,'FD');
   drawLines(head,l.x+pad,y+pad,font,true,navy);
   drawLines(rest.slice(i,i+take),l.x+pad,y+pad+head.length*step+1.5,font);
   y+=h;i+=take;first=false;if(i<rest.length)newPage();
  }y=Math.min(bottom,y+3);
 }
 function table(headers,rows){
  const n=headers.length, col=l.width/n, font=10,step=lineHeight(font), px=l.cell,py=l.cellV, inner=col-2*px;
  const head=headers.map(h=>lines(h,inner,font,true)),headH=Math.max(...head.map(v=>v.length))*step+2*py;
  if(headH+2*py+step>bottom-top)throw Error('Cabecera de tabla demasiado alta; divide la tabla o amplía la página útil.');
  function rowDraw(cells,h,header,shade){
   record(header?'table-header':'table-row',l.x,y,l.width,h);
   for(let c=0;c<n;c++){const x=l.x+c*col;p.setFillColor(header?navy:shade?'#edf4f6':'#ffffff');p.setDrawColor('#b8cbd3');p.rect(x,y,col,h,'FD');drawLines(cells[c],x+px,y+py,font,header,header?'#ffffff':ink)}y+=h;
  }
  function headDraw(){ensure(headH+2*py+step);rowDraw(head,headH,true,false)}
  headDraw();
  for(let r=0;r<rows.length;r++){
   const cells=rows[r].map(v=>lines(v,inner,font)),total=Math.max(...cells.map(v=>v.length));let i=0;
   while(i<total){
    if(y+2*py+step>bottom+0.0001){newPage();headDraw()}
    const take=Math.min(total-i,Math.floor((bottom-y-2*py+0.0001)/step));
    if(take<1)throw Error('No hay espacio para una fila.');
    rowDraw(cells.map(v=>v.slice(i,i+take)),take*step+2*py,false,r%2===0);
    i+=take;if(i<total){newPage();headDraw()}
   }
  }y=Math.min(bottom,y+3);
 }
 // Cover is full bleed in the PDF, not a promise of borderless printer output.
 const cover=doc.audience==='profesorado'?(a.teacher||a.cover):a.cover;
 p.setFillColor(navy);p.rect(0,0,W,H,'F');
 if(cover)imageFit(cover,0,0,W,H,'cover');
 else{p.setFillColor(teal);p.triangle(0,H,0,145,W,H,'F');p.setFillColor(gold);p.rect(0,H-8,W,8,'F')}
 const titleLines=lines(doc.title, W-40,23,true),meta=lines(doc.module+' | '+doc.unit,W-40,12);
 const coverHeight=12+titleLines.length*lineHeight(23)+meta.length*lineHeight(12)+22;
 if(coverHeight>H-40)throw Error('Título de portada demasiado largo.');
 const coverY=H-20-coverHeight;
 p.setFillColor(navy);p.rect(15,coverY,W-30,coverHeight,'F');
 drawLines(titleLines,20,coverY+5,23,true,'#ffffff');
 drawLines(meta,20,coverY+7+titleLines.length*lineHeight(23),12,false,'#ffffff');
 size(10,true);p.setTextColor('#ffffff');p.text((draft?'BORRADOR PARA REVISIÓN | ':'')+(doc.audience==='profesorado'?'PROFESORADO':'ALUMNADO'),20,H-26);
 newPage();
 for(const s of doc.sections){
  const hh=lines(s.title,l.width,l.font+3,true).length*lineHeight(l.font+3);
  if(hh+lineHeight(l.font)<=bottom-top)ensure(hh+lineHeight(l.font));
  paragraph(s.title,{font:l.font+3,bold:true,kind:'heading',gap:2});
  if(s.criteria.length)paragraph('CE: '+s.criteria.join(', '),{font:10,gap:2,kind:'criteria'});
  for(const b of s.blocks){
   switch(b.kind){
    case 'paragraph':paragraph(b.text);break;
    case 'list':for(const item of b.items)paragraph('• '+item,{indent:3,gap:1.5,kind:'list'});break;
    case 'callout':callout(b.title,b.text);break;
    case 'table':table(b.headers,b.rows);break;
    case 'image':{
     const img=Object.hasOwn(byName,b.asset)?byName[b.asset]:null;
     if(!img){if(!draft)throw Error('Original gráfico no disponible: '+b.asset);callout('Imagen pendiente',b.asset+' — '+b.alt);break}
     const maxH=Math.min(110,bottom-top-15),h=Math.min(maxH,l.width*img.height/img.width);
     ensure(h);record('image',l.x,y,l.width,h);imageFit(img,l.x,y,l.width,h);y+=h+1;
     paragraph(b.caption||b.alt,{font:10,kind:'caption'});break;
    }
    default:throw Error('Bloque no admitido.');
   }
  }
  y=Math.min(bottom,y+3);
 }
 p.setProperties({title:text(doc.title),subject:text(doc.module+' | '+doc.unit),creator:'Motor Editorial FP360',keywords:draft?'BORRADOR':'REVISIÓN DOCENTE PENDIENTE'});
 return {bytes:p.output('arraybuffer'),pages:p.getNumberOfPages(),audit,layout:{...l,top,bottom}};
}
