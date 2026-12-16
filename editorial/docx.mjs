import JSZip from 'jszip';
import {layoutOptions} from './layout.mjs';

const W=210,H=297, tw=mm=>Math.round(mm*1440/25.4), emu=mm=>Math.round(mm*36000);
const nsW='http://schemas.openxmlformats.org/wordprocessingml/2006/main', nsR='http://schemas.openxmlformats.org/officeDocument/2006/relationships', nsP='http://schemas.openxmlformats.org/package/2006/relationships';
const namespaces='xmlns:w="'+nsW+'" xmlns:r="'+nsR+'" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const xml=s=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s;
function esc(s){
 return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
}
const flat=s=>String(s).replace(/\s+/g,' ').trim();
const rels=rows=>xml('<Relationships xmlns="'+nsP+'">'+rows.map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+nsR+'/'+type+'" Target="'+esc(target)+'"/>').join('')+'</Relationships>');
const run=(s,{bold=false,color='',size=0}={})=>'<w:r><w:rPr>'+(bold?'<w:b/>':'')+(color?'<w:color w:val="'+color+'"/>':'')+(size?'<w:sz w:val="'+Math.round(size*2)+'"/>':'')+'</w:rPr>'+String(s).replace(/\r\n?/g,'\n').split('\n').map((line,i)=>(i?'<w:br/>':'')+line.split('\t').map((p,j)=>(j?'<w:tab/>':'')+'<w:t xml:space="preserve">'+esc(p)+'</w:t>').join('')).join('')+'</w:r>';
const p=(s,opt={})=>'<w:p><w:pPr>'+(opt.style?'<w:pStyle w:val="'+opt.style+'"/>':'')+(opt.keep?'<w:keepNext/>':'')+(opt.page?'<w:pageBreakBefore/>':'')+'<w:widowControl/>'+(opt.shade?'<w:shd w:val="clear" w:color="auto" w:fill="'+opt.shade+'"/>':'')+(opt.indent?'<w:ind w:left="'+tw(opt.indent)+'"/>':'')+(opt.align?'<w:jc w:val="'+opt.align+'"/>':'')+'</w:pPr>'+run(s,opt)+'</w:p>';
function pXml(content,properties=''){return '<w:p><w:pPr>'+properties+'</w:pPr>'+content+'</w:p>'}
function styles(font){
 const style=(id,name,sz,extra='',pExtra='')=>'<w:style w:type="paragraph" w:styleId="'+id+'"><w:name w:val="'+name+'"/>'+(id==='Normal'?'':'<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>')+'<w:pPr>'+pExtra+'</w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="'+sz*2+'"/><w:lang w:val="es-ES"/>'+extra+'</w:rPr></w:style>';
 return xml('<w:styles xmlns:w="'+nsW+'">'+style('Normal','Normal',font,'<w:color w:val="193548"/>','<w:spacing w:after="120" w:line="276" w:lineRule="auto"/>')+style('Heading1','heading 1',font+3,'<w:b/><w:color w:val="103B62"/>','<w:keepNext/><w:spacing w:before="200" w:after="100"/><w:outlineLvl w:val="0"/>')+style('Cell','Celda',10,'','<w:spacing w:before="0" w:after="0" w:line="264" w:lineRule="auto"/>')+style('Caption','Leyenda',10,'<w:i/>','<w:spacing w:after="120"/>')+'</w:styles>');
}
function margins(x,y){return '<w:tblCellMar><w:top w:w="'+tw(y)+'" w:type="dxa"/><w:left w:w="'+tw(x)+'" w:type="dxa"/><w:bottom w:w="'+tw(y)+'" w:type="dxa"/><w:right w:w="'+tw(x)+'" w:type="dxa"/></w:tblCellMar>'}
function tableGrid(widths){return '<w:tblGrid>'+widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'}
function tableProperties(widths,padx,pady,color){
 return '<w:tblPr><w:tblW w:w="'+widths.reduce((a,b)=>a+b,0)+'" w:type="dxa"/><w:jc w:val="left"/><w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(k=>'<w:'+k+' w:val="single" w:sz="4" w:color="'+color+'"/>').join('')+'</w:tblBorders><w:tblLayout w:type="fixed"/>'+margins(padx,pady)+'</w:tblPr>';
}
function cell(content,width,shade=''){
 return '<w:tc><w:tcPr><w:tcW w:w="'+width+'" w:type="dxa"/>'+(shade?'<w:shd w:val="clear" w:fill="'+shade+'"/>':'')+'<w:vAlign w:val="top"/></w:tcPr>'+content+'</w:tc>';
}
function table(b,l){
 const total=tw(l.width),n=b.headers.length,base=Math.floor(total/n),widths=Array.from({length:n},(_,i)=>i===n-1?total-base*(n-1):base);
 if(l.width/n-2*l.cell<6)throw Error('Tabla demasiado estrecha para los márgenes de celda: reduce columnas o relleno dentro de los límites.');
 const row=(items,head,i)=>'<w:tr>'+(head?'<w:trPr><w:tblHeader/></w:trPr>':'')+items.map((s,j)=>cell(p(s,{style:'Cell',bold:head,color:head?'FFFFFF':'193548',align:!head&&/^-?[\d., ]+(?: ?[%€])?$/.test(s.trim())?'right':'left'}),widths[j],head?'103B62':i%2===0?'EDF4F6':'FFFFFF')).join('')+'</w:tr>';
 return '<w:tbl>'+tableProperties(widths,l.cell,l.cellV,'B8CBD3')+tableGrid(widths)+row(b.headers,true,0)+b.rows.map((r,i)=>row(r,false,i)).join('')+'</w:tbl>'+p('');
}
function callout(title,body,l){
 const widths=[tw(l.width)];
 return '<w:tbl>'+tableProperties(widths,l.box,l.box,'008B98')+tableGrid(widths)+'<w:tr>'+cell(p(title,{bold:true,color:'103B62',keep:true})+p(body),widths[0],'E8F4F4')+'</w:tr></w:tbl>'+p('');
}
function crop(img,w,h){
 const a=img.width/img.height,b=w/h;
 const x=a>b?Math.round((1-b/a)*50000):0,y=a<b?Math.round((1-a/b)*50000):0;
 return '<a:srcRect l="'+x+'" r="'+x+'" t="'+y+'" b="'+y+'"/>';
}
export async function generateDocx(doc,config={},images={},options={}){
 const l=layoutOptions(config),draft=!!options.draft,a=images.roles||{},byName=images.byName||{};
 if(!draft&&(!a.cover||!a.header||!a.footer))throw Error('Se requieren portada, cabecera y pie activos.');
 const zip=new JSZip(),docR=[['rStyles','styles','styles.xml'],['rSettings','settings','settings.xml']],media=new Map();
 let sequence=0;
 function image(img,relations,alt,w,h,{anchor=false,y=0,cropped=false}={}){
  if(!img||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(img.data)||!(img.width>0&&img.height>0))throw Error('Imagen JPEG preparada no válida.');
  let name=media.get(img.data);
  if(!name){name='graphic'+(media.size+1)+'.jpg';media.set(img.data,name);zip.file('word/media/'+name,img.data.split(',')[1],{base64:true});}
  const rid='rImage'+(++sequence),id=sequence;relations.push([rid,'image','media/'+name]);
  const cx=emu(w),cy=emu(h),graphic='<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="'+esc(name)+'" descr="'+esc(alt)+'"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="'+rid+'"/>'+(cropped?crop(img,w,h):'')+'<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>';
  const extent='<wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:effectExtent l="0" t="0" r="0" b="0"/>';
  const props='<wp:docPr id="'+id+'" name="Gráfico '+id+'" descr="'+esc(alt)+'"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>';
  const drawing=anchor?'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>'+emu(y)+'</wp:posOffset></wp:positionV>'+extent+'<wp:wrapNone/>'+props+graphic+'</wp:anchor>':'<wp:inline distT="0" distB="0" distL="0" distR="0">'+extent+props+graphic+'</wp:inline>';
  return '<w:r><w:drawing>'+drawing+'</w:drawing></w:r>';
 }
 const partTypes=[];
 function part(name,kind,content,relationships){
  zip.file('word/'+name,xml('<w:'+kind+' '+namespaces+'>'+content+'</w:'+kind+'>'));
  if(relationships.length)zip.file('word/_rels/'+name+'.rels',rels(relationships));
  partTypes.push(['word/'+name,kind==='hdr'?'header':'footer']);
 }
 const cover=a.teacher&&doc.audience==='profesorado'?a.teacher:a.cover;
 const cr=[],hr=[],fr=[];
 const compact='<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>';
 part('header1.xml','hdr',pXml(cover?image(cover,cr,'Portada gráfica del módulo',W,H,{anchor:true,cropped:true}):'',compact),cr);
 const label=doc.audience==='profesorado'?'RESERVADO AL PROFESORADO':'MATERIAL DEL ALUMNADO';
 part('header2.xml','hdr',pXml((a.header?image(a.header,hr,'Cabecera gráfica',W,15,{anchor:true,cropped:true}):''),compact),hr);
 const pageField='<w:fldSimple w:instr=" PAGE ">'+run('2',{color:'FFFFFF',size:10})+'</w:fldSimple>';
 part('footer1.xml','ftr',pXml('',compact),[]);
 part('footer2.xml','ftr',pXml((a.footer?image(a.footer,fr,'Pie gráfico',W,12,{anchor:true,y:H-12,cropped:true}):'')+run((draft?'BORRADOR | ':'')+label+' | ',{color:'FFFFFF',size:9})+pageField,'<w:spacing w:before="0" w:after="0"/><w:shd w:val="clear" w:fill="103B62"/><w:jc w:val="right"/>'),fr);
 docR.push(['rCover','header','header1.xml'],['rHeader','header','header2.xml'],['rFirstFooter','footer','footer1.xml'],['rFooter','footer','footer2.xml']);
 let body=pXml('', '<w:spacing w:before="0" w:after="0" w:line="'+tw(70)+'" w:lineRule="exact"/>');
 body+=p(flat(doc.title),{size:24,bold:true,color:'FFFFFF',shade:'103B62',keep:true});
 body+=p(flat(doc.module)+' · '+flat(doc.unit),{size:12,color:'FFFFFF',shade:'103B62',keep:true});
 body+=p((draft?'BORRADOR PARA REVISIÓN · ':options.reviewedProgramming?'REVISADA POR DOCENTE · ':'REVISIÓN DOCENTE PENDIENTE · ')+label,{size:11,bold:true,color:'FFFFFF',shade:'103B62'});
 let first=true;
 for(const s of doc.sections){
  body+=p(s.title,{style:'Heading1',page:first});first=false;
  if(s.criteria.length)body+=p('CE: '+s.criteria.join(', '),{size:10,color:'52697B',keep:true});
  for(const b of s.blocks){
   switch(b.kind){
    case 'paragraph':body+=p(b.text);break;
    case 'list':body+=b.items.map(t=>p('• '+t,{indent:3})).join('');break;
    case 'callout':body+=callout(b.title,b.text,l);break;
    case 'table':body+=table(b,l);break;
    case 'image':{
     const img=Object.hasOwn(byName,b.asset)?byName[b.asset]:null;
     if(!img){if(!draft)throw Error('Original gráfico no disponible: '+b.asset);body+=callout('Imagen pendiente',b.asset+' — '+b.alt,l);break;}
     const scale=Math.min(l.width/img.width,100/img.height);
     body+=pXml(image(img,docR,b.alt,img.width*scale,img.height*scale),'<w:keepNext/><w:jc w:val="center"/>')+p(b.caption||b.alt,{style:'Caption',align:'center'});break;
    }
    default:throw Error('Tipo de bloque no admitido.');
   }
  }
 }
 const section='<w:sectPr><w:headerReference w:type="first" r:id="rCover"/><w:headerReference w:type="default" r:id="rHeader"/><w:footerReference w:type="first" r:id="rFirstFooter"/><w:footerReference w:type="default" r:id="rFooter"/><w:pgSz w:w="'+tw(W)+'" w:h="'+tw(H)+'"/><w:pgMar w:top="'+tw(l.top)+'" w:right="'+tw(l.x)+'" w:bottom="'+tw(H-l.bottom)+'" w:left="'+tw(l.x)+'" w:header="0" w:footer="'+tw(3)+'" w:gutter="0"/><w:titlePg/></w:sectPr>';
 zip.file('word/document.xml',xml('<w:document '+namespaces+'><w:body>'+body+section+'</w:body></w:document>'));
 zip.file('word/_rels/document.xml.rels',rels(docR));
 zip.file('word/styles.xml',styles(l.font));
 zip.file('word/settings.xml',xml('<w:settings xmlns:w="'+nsW+'"><w:updateFields w:val="true"/></w:settings>'));
 zip.file('_rels/.rels',rels([['rDoc','officeDocument','word/document.xml']]));
 const overrides=[['word/document.xml','document.main'],['word/styles.xml','styles'],['word/settings.xml','settings'],...partTypes];
 zip.file('[Content_Types].xml',xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/>'+overrides.map(([name,type])=>'<Override PartName="/'+name+'" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.'+type+'+xml"/>').join('')+'</Types>'));
 return {bytes:await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'}),layout:l};
}
