(() => {
'use strict';
const defaults={
 header:'{firma}',title:'Resumen de colaboración · {año}',subtitle:'{empresa}',
 intro:'Gracias por la confianza que habéis depositado en mí durante este año.',
 training:'Actividad formativa',billing:'Servicios y facturación',
 note:'Si falta algún servicio o encontráis alguna diferencia, agradeceré que me lo comuniquéis.',
 footer:'{firma}  ·  {año}',signature:'',subject:'Resumen de nuestra colaboración en {año}',
 body:'Hola, {contacto}:\n\nGracias por contar conmigo este año. Adjunto el resumen de nuestra colaboración con {empresa} hasta el {fecha_cierre}. Si encontráis alguna diferencia o necesitáis otra copia de una factura, escribidme y lo revisamos.\n\nUn saludo,\n{firma}',
 color:'#106758',mode:'Completo',festive:false,avg:10,
 rules:'PPAA | 4 | ppaa,primeros auxilios,primeiros auxilios,primeros aux,pp.aa\nDESA | 5 | desa,desfibrila,svb,soporte vital básico\nEspalda | 4 | espalda,costas,higiene postural,hixiene postural\nOtra formación | 0 | curso,formación,formacion,impartición,impartir,transporte sanitario,tutorización,horas presenc,expediente,prevención,uf06,mf00,sant0208',
 expenses:'km,kms,kilometraje,quilometraxe,desplazamiento,desprazamento,viaje,dieta,peaje,peaxe,material,aparcamiento,parking,alojamiento,hotel,gastos,transporte de material,manutención'
};
const fields={header:'Cabecera',title:'Título',subtitle:'Subtítulo',intro:'Presentación',training:'Título de actividad',billing:'Título de facturación',note:'Nota de revisión',footer:'Pie del informe',signature:'Firma (vacía usa el nombre del emisor)',subject:'Asunto',body:'Mensaje del correo',color:'Color principal',mode:'Modelo de informe',festive:'Tarjeta de Navidad',avg:'Participaciones estimadas por curso',rules:'Reglas · tipo | horas | palabras separadas por comas',expenses:'Gastos y otros conceptos · palabras separadas por comas'};
const states=['Pendiente','Borrador','Enviado','Conforme','Discrepancia','Error','Cerrado','Comprobar Gmail'];
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const nif=s=>norm(s).replace(/[^a-z0-9]/g,'');
const id=f=>nif(f.NIF)||'nombre-'+norm(f.Cliente);
const money=x=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(x/100);
const num=v=>v==null||String(v).trim()===''?NaN:Number(String(v).trim().replace(/\s|€/g,'').replace(/\.(?=\d{3},)/g,'').replace(',','.'));
const cents=v=>Math.sign(num(v))*Math.round(Math.abs(num(v))*100+1e-7);
const sum=(a,k)=>a.reduce((s,x)=>s+(x[k]||0),0);
const esc=v=>facturaEscapeAttribute(v??'');
const possibleEmail=s=>/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(s);
const today=()=>new Date().toLocaleDateString('sv-SE');
const letters=s=>norm(s).split(',').map(x=>x.trim()).filter(Boolean);
const tokens=(text,words)=>words.filter(w=>new RegExp('(^|[^a-z0-9])'+w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+(w.length<=3?'(?![a-z])':'')).test(text));
// Invoices use a semicolon after a completed set of fields. A newline may
// be part of the description (for example a course with travel included).
function splitConcepts(raw){
 const chunks=String(raw||'').trim().split(/;|\r?\n/),lines=[];
 let buffer='';
 for(const part of chunks){
   if(buffer && /\|[^|]*\|[^|]*\|[^|]*$/.test(buffer)){lines.push(buffer.trim());buffer=''}
   buffer+=(buffer?' ':'')+part.trim();
 }
 if(buffer.trim())lines.push(buffer.trim());
 return lines;
}
const matchingName=s=>norm(s).replace(/[^a-z0-9]/g,'');
function directory(g){
 const matches=DB.clientes.filter(c=>nif(c.NIF)&&nif(c.NIF)===g.id);
 const named=DB.clientes.filter(c=>matchingName(c.NombreCliente)===matchingName(g.name)&&
   (!nif(c.NIF)||g.id.startsWith('nombre-')||nif(c.NIF)===g.id));
 const pool=matches.some(c=>c.Email)?matches:named;
 const addresses=[...new Set(pool.map(c=>norm(c.Email)).filter(possibleEmail))];
 return addresses.length===1?addresses[0]:'';
}
const stamp=f=>JSON.stringify([f.NoFactura,f.Concepto,f.BaseImponible,f.Total,f.Horas,f.Fecha]);
// Recover annual annotations after a date import correction or cent rounding.
function reviewedLines(f,fixes){
 if(!fixes)return;
 if(fixes[stamp(f)])return fixes[stamp(f)];
 const matching=Object.keys(fixes).filter(k=>{
   try{
    const [n,d,b,v,h,date]=JSON.parse(k);
    return n===f.NoFactura&&d===f.Concepto&&h===f.Horas&&cents(b)===cents(f.BaseImponible)&&cents(v)===cents(f.Total)&&
      [0,86400000].includes(Date.parse(f.Fecha)-Date.parse(date));
   }catch{return false}
 });
 if(matching.length===1)return fixes[matching[0]];
}
function parseRules(t){
 return t.rules.split('\n').filter(l=>l.trim()).map(l=>{
   const [name,h,words]=l.split('|').map(v=>v.trim());
   if(!name||!words||!(num(h)>=0)||!letters(words).length)throw Error('Corrige las reglas de formación.');
   return {name,h:num(h),words:letters(words)};
 });
}
const certs=['Transporte sanitario','Múltiples víctimas'];
const modes=['Sin confirmar','Presencial','Teleformación'];
const isCert=r=>certs.includes(r.kind);
const formatHours=h=>h.toLocaleString('es-ES',{maximumFractionDigits:2});
const labelFor=k=>({PPAA:'Primeros auxilios',DESA:'SVB y DESA',Espalda:'Cuidado de espalda'})[k]||k;
const unique=a=>[...new Set(a)];
function certificate(s){
 const kind=/sant\s*0108|multiples vi[c]?timas|vi[c]?timas multiples/.test(s)?certs[1]:
   /sant\s*0208|transporte sanitario/.test(s)?certs[0]:'';
 const course=s.match(/(?:n(?:umero|um|[º°o])?\.?\s*(?:de\s*)?curso|accion formativa|\baf)\s*[:.#-]?\s*([0-9][0-9./-]*\d)/)?.[1]||
   s.match(/\b(20\d{2}\/\d{5,7})\b(?!-)/)?.[1];
 const file=s.match(/(?:expediente|expte|exp)\.?\s*(?:n[º°o])?\s*[:.-]?\s*((?:[a-z]+\d[\w-]*|\d+)[\d./-]*)/)?.[1];
 const ref=(course||file||'').toUpperCase();
 const named=s.match(/modalidad[e]?\s*[:.-]?\s*(a distancia|teleformacion|online|presencial)/)?.[1];
 const mode=named?(named==='presencial'?modes[1]:modes[2]):
   /teleformacion|a distancia|online|en linea/.test(s)?modes[2]:/presencia[lí]/.test(s)?modes[1]:modes[0];
 return {kind,ref,mode};
}
function pupils(s){
 const n=s.match(/\b(\d{1,3})\s*(?:alumn[oa]s?|alumnado|participantes?|asistentes?|persoas|personas|discentes)\b/)?.[1]||
   s.match(/\b(?:alumn[oa]s|alumnado|participantes|asistentes)\s*[:=]\s*(\d{1,3})\b/)?.[1];
 return n==null?null:Number(n);
}
function analyze(f,t,fixes){
 const rules=parseRules(t),lines=splitConcepts(f.Concepto);
 if(!lines.length)lines.push('Sin concepto');
 const originalCount=lines.length;
 while(fixes?.[lines.length]?.added)lines.push('Reparto manual');
 const base=cents(f.BaseImponible),net=cents(f.Total),vat=cents(f.IVA||0),ret=Math.abs(cents(f.RetencionEUR||0))*(base<0?-1:1);
 const errors=[];
 let previous=null;
 const items=lines.map((l,i)=>{
   const [d,q,p,b]=l.split('|'),desc=d.trim(),s=norm(d);
   const matches=rules.filter(r=>tokens(s,r.words).length);
   const specific=matches.filter(r=>r.name!=='Otra formación');
   const match=specific.length?specific:matches;
   const cost=tokens(s,letters(t.expenses));
   const expense=cost.some(w=>s.startsWith(w))||(!matches.length&&cost.length&&!/\b(impart|taller|sesion|charla|xornada|formativ|curso)/.test(s));
   const meta=certificate(s);
   const continuation=previous&&!meta.kind&&!meta.ref&&!specific.length&&/\b(?:uf\d|mf\d|mp\d|horas?|titor|tutor|practica)/.test(s);
   const cert=continuation?previous:meta;
   const probable=cert.kind||cert.ref&&!specific.length;
   const kind=expense?'Gasto':cert.kind||(probable?'Revisar':match[0]?.name||'Revisar');
   if(!expense)previous=probable?cert:null;
   const explicit=unique([...s.matchAll(/\b(\d{1,3}(?:[.,]\d+)?)\s*(?:h|hrs?|horas?)\b(?:\s*(\d{1,2})\s*min)?/g)].map(m=>num(m[1])+(Number(m[2]||0)/60)));
   const stated=num(s.match(/horas?\s*(?:impartidas|totales|lectivas|de formacion)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/)?.[1]);
   const count=Number(s.match(/\b(\d+)\s*(?:sesiones|sesions|cursos|talleres|grupos)\b/)?.[1]||(/(?:dos|duas)\s+(?:sesiones|sesions|cursos|grupos)/.test(s)?2:1));
   const value=cents(b??p),amount=Number.isFinite(value)?value:lines.length===1?base:NaN;
   const fixed=fixes?.[i];
   const rawHours=lines.length===1?num(f.Horas):NaN;
   const perSession=/cada (?:curso|sesion|grupo)|por (?:curso|sesion|grupo)|(?:sesiones|sesions|cursos) de \d/.test(s);
   const explicitH=stated||((explicit[0]||0)*(perSession?count:1));
   const recorded=explicitH||(probable?(rawHours>1?rawHours:num(q)>1?num(q):0):0);
   const h=recorded||count*(match[0]?.h||0)||(rawHours>1?rawHours:0);
   const doubtful=kind==='Revisar'||(!expense&&(explicit.length>1||(!probable&&specific.length>1)||
     (rawHours>1&&explicitH&&rawHours!==explicitH)||/^20\d{9}$/.test(cert.ref)));
   const row={desc,kind,amount,extra:0,added:i>=originalCount,count:expense?0:count,h:expense?0:h,source:expense?'Económico':recorded?'Registrado':'Estimado',review:doubtful,
    ref:probable?cert.ref:'',mode:probable?cert.mode:modes[0],students:pupils(s),assign:'',...fixed};
   if(row.kind==='Gasto'){row.h=row.count=0;row.source='Económico'}
   if(isCert(row)){row.count=1;if(!row.ref)errors.push('Falta el número de curso o expediente')}
   if(!Number.isSafeInteger(row.amount))errors.push('Importe por desglosar');
   if(row.kind==='Revisar'||row.review||row.kind!=='Gasto'&&(!(row.h>0)||!Number.isInteger(row.count)||row.count<1))errors.push('Revisar concepto y horas');
   return row;
 });
 const diff=base-sum(items,'amount');
 if(![base,net,vat,ret].every(Number.isSafeInteger))errors.push('Dato económico incompleto');
 if(diff)errors.push('Diferencia en bruto '+money(diff));
 const delta=net-(base+vat-ret);
 const comparison=Number.isSafeInteger(delta)&&delta!==0?
   'Bruto '+money(base)+' + IVA ('+money(vat)+') − retención ('+money(ret)+') = '+money(base+vat-ret)+'. Neto registrado '+money(net)+'. Diferencia '+(delta>0?'+':'')+money(delta)+'.':'';
 if(Math.abs(delta)>1)errors.push(comparison+' Contrasta los cuatro importes con el PDF emitido y corrige el registro en Facturas antes de enviar.');
 if(!f.NoFactura||!f.Fecha)errors.push('Falta fecha o número');
 if(!['emitida','cobrada'].includes(norm(f.Estado||'Emitida')))errors.push('Estado sin confirmar');
 return {f,identity:JSON.stringify(f),rounding:Math.abs(delta)===1?comparison:'',base,net,vat,ret,items,errors:unique(errors),paid:norm(f.Estado)==='cobrada'};
}
function aggregate(g,t,totals={}){
 const map=new Map();
 for(const x of g.invoices){
  const targets=new Map();
  x.items.forEach((r,j)=>{
   if(r.kind==='Gasto')return;
   const cert=isCert(r),ref=cert?r.ref:'';
   const k=JSON.stringify([r.kind,cert?(norm(ref).replace(/\s/g,'')||'pendiente-'+x.f.NoFactura+'-'+j):'']);
   if(!map.has(k))map.set(k,{kind:r.kind,ref,cert,lines:[],gross:0,docs:new Set()});
   const group=map.get(k);
   r.invoice=x.f.NoFactura;targets.set(j,group);group.lines.push(r);group.gross+=r.amount||0;group.docs.add(x.f.NoFactura);
  });
  const distinct=unique([...targets.values()]);
  x.brief=distinct.map(z=>z.cert?[z.kind,z.ref].filter(Boolean).join(' · '):labelFor(z.kind)).join(' / ');
  if(distinct.length===1&&!distinct[0].cert&&!x.items.some(r=>r.added)){
   const desc=x.items.find(r=>r.kind!=='Gasto').desc.replace(/\s+/g,' ').replace(/\s*(?:[-–(,]\s*)?(?:\d+\s*km\b|kilometraje|desplazamiento|peajes).*/i,'').trim();
   if(desc)x.brief=desc.length>98?desc.slice(0,95)+'...':desc;
  }
  if(!x.brief)x.brief=x.items[0].desc.slice(0,98);
  if(distinct.length===1&&distinct[0].cert){
   const modules=unique(norm(x.f.Concepto).match(/\b(?:uf|mf|mp)\d{4}\b/g)||[]);
   const detail=modules.length?modules.join(', ').toUpperCase():/practicas/.test(norm(x.f.Concepto))?'Prácticas':'';
   if(detail)x.brief+=' · '+detail;
  }
  for(const r of x.items.filter(r=>r.kind==='Gasto')){
   const dest=distinct.length===1?distinct[0]:r.assign!==''?targets.get(Number(r.assign)):null;
   if(dest)dest.gross+=r.amount||0;
   else if(distinct.length)x.errors.push('Indica a qué curso corresponde el gasto');
   else{
    if(!map.has('otros'))map.set('otros',{kind:'Otros servicios',lines:[],gross:0,docs:new Set()});
    const group=map.get('otros');group.gross+=r.amount||0;group.docs.add(x.f.NoFactura);
   }
  }
 }
 g.summary=[...map.values()];
 for(const z of g.summary){
  z.hours=+sum(z.lines,'h').toFixed(2);
  z.count=z.cert?1:sum(z.lines,'count');
  z.mode='';
  if(z.cert){
   const amounts=unique(z.lines.map(i=>i.students).filter(v=>v!=null));
   const modalities=unique(z.lines.map(i=>i.mode).filter(v=>v&&v!==modes[0]));
   z.mode=modalities.length===1?modalities[0]:modes[0];
   z.key=JSON.stringify([z.kind,norm(z.ref).replace(/\s/g,'')]);
   const regular=unique(z.lines.filter(r=>!/(practic|mp0140|titoriza|tutoriza|alumno.hora)/.test(norm(r.desc))).map(r=>r.students).filter(v=>v!=null));
   const override=totals[z.key];
   z.manual=Number.isInteger(override)&&override>0;
   z.accepted=override==='estimate';
   z.students=z.manual?override:z.accepted?12:regular.length===1?regular[0]:12;
   z.estimated=!z.manual&&(z.accepted||regular.length!==1);
   z.advice=!z.manual&&!z.accepted&&(amounts.length>1||(!regular.length&&amounts.length>0));
   if(modalities.length!==1)g.errors.push(z.kind+' '+z.ref+' · '+(modalities.length?'Hay modalidades distintas ('+modalities.join(', ')+')':'Falta la modalidad')+'. Revisa la modalidad del curso en '+[...z.docs].join(', ')+'.');
  }else{
   z.students=z.lines.reduce((a,r)=>a+(r.students??r.count*t.avg),0);
   z.estimated=z.lines.some(r=>r.students==null);
  }
  if(z.lines.some(r=>r.review||r.kind==='Revisar'))z.estimated=true;
 }
 g.count=sum(g.summary,'count');g.est=sum(g.summary,'students');g.h=+sum(g.summary,'hours').toFixed(2);
 g.training=sum(g.summary.filter(x=>x.lines.length),'gross');g.fees=g.base-g.training;
 g.gross=sum(g.summary,'gross');
 if(g.gross!==g.base)g.errors.push('Diferencia de asignación '+money(g.base-g.gross));
}
function invoicesTable(g){
 return [['Nº factura','Emisión','Concepto','Bruto','Neto'],[
  ...g.invoices.map(x=>[String(x.f.NoFactura),fmtDate(x.f.Fecha),x.brief,money(x.base),money(x.net)]),
  ['TOTAL','','',money(g.base),money(g.net)]]];
}
function activityTable(g,economic=true){
 const certified=g.summary.some(x=>x.cert);
 const header=['Formación',...(certified?['Curso / exp.','Modalidad']:[]),'Cursos','Horas','Alumnos',...(economic?['Bruto']:[])];
 const rows=g.summary.map(z=>[labelFor(z.kind),...(certified?[z.ref||'—',z.mode||'—']:[]),z.count||'—',z.hours?formatHours(z.hours):'—',z.lines.length?z.students+(z.estimated?' *':''):'—',...(economic?[money(z.gross)]:[])]);
 rows.push(['TOTAL',...(certified?['','']:[]),g.count,formatHours(g.h),g.est,...(economic?[money(g.gross)]:[])]);
 return [header,rows];
}
function tableMarkup([head,rows]){
 return '<div class="scroll"><table><thead><tr>'+head.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function studentNote(g,t){
 const cert=g.summary.some(z=>z.cert&&z.estimated),other=g.summary.some(z=>!z.cert&&z.estimated);
 return cert||other?'* Alumnos estimados cuando falta el dato. '+[other?t.avg+' por curso':'',cert?'12 por certificado':''].filter(Boolean).join(' y ')+'. El total cuenta participaciones.':'El total de alumnos cuenta participaciones.';
}
const panel=document.createElement('dialog');
panel.id='annual';document.body.append(panel);
panel.innerHTML=`<style>
#annual{margin:auto;width:min(1150px,97vw);max-width:98vw;height:93vh;height:93dvh;max-height:96vh;overflow:auto;background:#f1f5f6;color:#193449;font:14px/1.48 system-ui;border:none;border-radius:16px;padding:0;box-shadow:0 12px 60px #10283850}
#annual::backdrop{background:#071d30bb}
#annual header{padding:15px 20px;background:#133749;color:#fff;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
#annual header b{font-size:20px;flex:1}
#annual main{padding:16px}
#annual :is(button,input,select,textarea){padding:9px;border:1px solid #bfd2d5;border-radius:8px;font:inherit;background:white;color:#193449;max-width:100%;min-width:0}
#annual button{cursor:pointer;font-weight:600}#annual button:hover{border-color:#087568}
#annual button:disabled{opacity:.5;cursor:default}
#annual .primary{background:#08695f;color:white;border-color:#08695f}
#annual .bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}
#annual .card{background:white;border:1px solid #dfe9ec;border-radius:12px;padding:15px;margin:12px 0;overflow-wrap:anywhere}
#annual .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(215px,100%),1fr));gap:10px}
#annual .grid label{display:flex;flex-direction:column;gap:4px}
#annual .grid strong{display:block;color:#076959;font-size:21px}
#annual .full{grid-column:1/-1}
#annual h2{font-size:19px}#annual h3{margin:8px 0}
#annual table{border-collapse:collapse;width:100%;font-size:13px}
#annual :is(td,th){border-bottom:1px solid #dee7ea;padding:9px 6px;text-align:left;white-space:normal;color:inherit;vertical-align:middle}
#annual tbody tr:last-child td{font-weight:650}#annual th{background:#eef5f6;white-space:nowrap}#annual .scroll{overflow:auto}
#annual .blocked,#annual .info,#annual .warn{margin:8px 0;padding:10px;border-radius:8px;overflow-wrap:anywhere}
#annual .blocked{background:#ffedef;color:#922131}
#annual .info{background:#e2f6ec;color:#115842}
#annual .warn{color:#914008;background:#fff2da;border-radius:7px;padding:8px}
#annual small{font-size:12px;color:#496171}#annual .row{padding:10px 0;border-bottom:1px solid #d4e3e5}
#annual textarea{width:100%;min-height:84px;resize:vertical}
#annual #notice{padding:8px 16px;background:#d9f0e9;position:sticky;top:0;z-index:2}
#annual .bar label{display:flex;align-items:center;gap:5px}
#annual input[type=checkbox]{width:17px;height:17px;accent-color:#08695f}
#annual summary{cursor:pointer;font-weight:650;padding:7px}
#annual pre{white-space:pre-wrap;font:inherit}
@media(max-width:600px){#annual main{padding:9px}#annual header{padding:10px}#annual .card{padding:10px}}
</style><header><b>Cierre anual</b><select id="year" aria-label="Ejercicio"></select><button id="connectSheets" hidden>Reconectar Sheets</button><button id="leave">Cerrar</button></header><div id="notice" role="status"></div><main></main>`;
const $=s=>panel.querySelector(s),all=s=>[...panel.querySelectorAll(s)],main=$('main');
const notice=s=>$('#notice').textContent=s;
const btn=(a,label,primary=false)=>`<button data-act="${a}" class="${primary?'primary':''}">${label}</button>`;
const options=(a,v)=>a.map(k=>`<option ${v===k?'selected':''}>${esc(k)}</option>`).join('');
const metrics=items=>`<div class="grid card">${items.map(([a,b])=>`<div><small>${esc(a)}</small><strong>${esc(b)}</strong></div>`).join('')}</div>`;
let year,store,groups,current,selection,tab,dirty=false,busy=false,source,revision,cloud=false,filter='',query='',cut,jobList=[];
const key=g=>year+'_'+g.id;
const prefs=g=>store[key(g)]||{};
const template=g=>({...defaults,...store.global,...store['perfil_'+g.id]});
const api=async(path,method='GET',body)=>{
 if(GS.SHEET_ID!==source)throw Error('Vuelve a conectar la hoja antes de guardar.');
 const res=await GS.request('https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(source)+path,{method,headers:{Authorization:'Bearer '+GS.token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 if(!res.ok)throw Error('Sheets ('+res.status+'). Revisa la conexión antes de continuar.');
 return res.json();
};
const sheet='CIERRE_ANUAL';
async function readStore(){
 const meta=await api('?fields=sheets(properties(title))');
 if(!meta.sheets.some(s=>s.properties.title===sheet))return {data:{},rev:0};
 const {values=[]}=await GS.apiGet(sheet+'!A:C');
 if(values.length&&values[0][0]!=='Registro FJA v1')throw Error('CIERRE_ANUAL tiene otro formato. No se ha modificado.');
 const data=Object.create(null);
 for(const [k,v] of values.slice(1))data[k]=JSON.parse(v);
 return {data,rev:values.length};
}
async function save(k,obj){
 if(!cloud||source!==GS.SHEET_ID)throw Error('Conecta Google Sheets y vuelve a abrir Cierre.');
 const json=JSON.stringify(obj);
 if(json.length>48000)throw Error('Reduce el tamaño de las notas o la plantilla.');
 const fresh=await readStore();
 if(fresh.rev!==revision)throw Error('Hay cambios en otra sesión. Vuelve a abrir Cierre.');
 if(!revision){
   const meta=await api('?fields=sheets(properties(title))');
   if(!meta.sheets.some(s=>s.properties.title===sheet))await api(':batchUpdate','POST',{requests:[{addSheet:{properties:{title:sheet}}}]});
   await GS.apiUpdate(sheet+'!A1',[['Registro FJA v1','Configuración y seguimiento','Actualización']]);
   revision=1;
 }
 await api('/values/'+sheet+'!A:C:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS','POST',{values:[[k,json,new Date().toISOString()]]});
 revision++;store[k]=obj;dirty=false;notice('Guardado en Google Sheets · '+sheet);
}
function collect(y){
 const map=new Map(),seq=new Set();
 for(const f of DB.facturas){
   if(+(f.Ano||getAno(f.Fecha))!==+y||norm(f.Estado)==='cancelada'||(y==year&&f.Fecha>cut))continue;
   const k=id(f),g=map.get(k)||{id:k,name:String(f.Cliente||'Sin nombre'),fs:[],errors:[]};
   if(seq.has(String(f.NoFactura)))g.errors.push('Número duplicado');
   seq.add(String(f.NoFactura));g.fs.push(f);map.set(k,g);
 }
 return [...map.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(g=>{
   const t=template(g),p=store[y+'_'+g.id]||{};
   g.directory=directory(g);
   g.email=String(t.email||g.directory).trim();
   g.state=p.state||localStorage.getItem('fja_cierre_'+y+'_'+g.id.toUpperCase())||'Pendiente';
   if(g.state==='Revisado')g.state='Cerrado';if(g.state==='Sin enviar')g.state='Pendiente';
   g.invoices=g.fs.sort((a,b)=>String(a.Fecha).localeCompare(String(b.Fecha))).map(f=>analyze(f,t,reviewedLines(f,p.fixes)));
   const items=g.invoices.flatMap(x=>x.items);
   for(const a of ['base','net','ret','vat'])g[a]=sum(g.invoices,a);
   aggregate(g,t,p.totals);
   g.paid=sum(g.invoices.filter(x=>x.paid),'net');g.due=g.net-g.paid;
   g.late=sum(g.invoices.filter(x=>!x.paid&&x.f.Vencimiento&&x.f.Vencimiento<today()),'net');
   g.errors.push(...g.invoices.flatMap(x=>x.errors.map(e=>x.f.NoFactura+' · '+e)));
   if(g.id.startsWith('nombre-')&&!p.checked)g.errors.push('Verifica el cliente sin NIF');
   if(!g.name||g.name==='Sin nombre')g.errors.push('Falta nombre de cliente');
   return g;
 });
}
function refresh(){groups=collect(year);if(current)current=groups.find(g=>g.id===current.id)}
function bar(){
 return `<div class="bar">${btn('list','Clientes',tab==='list')}${btn('stats','Balance interno',tab==='stats')}${btn('global','Plantilla y reglas',tab==='global')}${btn('security','Sesión y copia')}</div>`;
}
const types=['Todos','Para revisar','Sin correo válido','Con deuda','Listos',...states];
function dashboard(){
 tab='list';current=null;refresh();
 main.innerHTML=bar()+`<div class="bar"><label>Facturas emitidas hasta <input type="date" id="cut" min="${year}-01-01" max="${year}-12-31" value="${cut}"></label><small>Canceladas excluidas. Estado de cobro actual.</small></div>`+
 metrics([['Clientes',groups.length],['Cursos · provisional',sum(groups,'count')],['Horas · provisional',+sum(groups,'h').toFixed(2)],['Alumnos incl. est.',sum(groups,'est')],['Base facturada',money(sum(groups,'base'))],['Neto cobrado',money(sum(groups,'paid'))],['Pendiente',money(sum(groups,'due'))],['Del pendiente, vencido',money(sum(groups,'late'))]])+
 `<div class="card"><div class="bar"><input id="query" placeholder="Buscar cliente" value="${esc(query)}"><select id="filter">${options(types,filter||'Todos')}</select>${btn('select','Seleccionar visibles')}${btn('none','Quitar selección')}</div>
 <div id="clients" class="scroll"></div>
 <div class="bar"><b id="total"></b>${btn('batch','Preparar correos',true)}${btn('zip','ZIP de informes')}</div><small>Las selecciones se conservan al filtrar. Los totales formativos incluyen estimaciones hasta que revises los conceptos. Alumnos únicos no disponibles.</small></div>`;
 clients();
}
const ready=g=>!g.errors.length&&possibleEmail(g.email)&&['Pendiente','Discrepancia','Error'].includes(g.state);
function clients(){
 const visible=groups.filter(g=>norm(g.name).includes(norm(query))&&(!filter||filter==='Todos'||filter===g.state||filter==='Para revisar'&&(g.errors.length||g.summary.some(z=>z.advice))||filter==='Sin correo válido'&&!possibleEmail(g.email)||filter==='Con deuda'&&g.due>0||filter==='Listos'&&ready(g)));
 $('#clients').innerHTML=`<table><thead><tr><th></th><th>Cliente / modelo</th><th>Cursos</th><th>Horas</th><th>Alumnos</th><th>Base</th><th>Seguimiento</th></tr></thead><tbody>${visible.map(g=>{
 const i=groups.indexOf(g);return `<tr><td><input aria-label="Seleccionar ${esc(g.name)}" type="checkbox" data-sel="${i}" ${selection.has(g.id)?'checked':''}></td><td>${btn('open-'+i,esc(g.name))}<br><small>${esc(template(g).mode)} · ${esc(g.email||'Sin correo')}</small></td><td>${g.count}</td><td>${g.h}</td><td>${g.est}</td><td>${money(g.base)}</td><td>${esc(g.state)}${g.errors.length?'<div class="blocked">Bloqueado · '+g.errors.length+'</div>':g.summary.some(z=>z.advice)?'<div class="warn">Revisión recomendada</div>':g.invoices.some(x=>x.rounding)?'<div class="info">Redondeo aceptado</div>':''}</td></tr>`}).join('')}</tbody></table>`;
 $('#total').textContent=selection.size+' seleccionados';
}
function stats(){
 tab='stats';const old=collect(year-1),base=sum(groups,'base'),h=sum(groups,'h'),byType={};
 for(const x of groups.flatMap(g=>g.summary))byType[x.kind]=(byType[x.kind]||0)+x.gross;
 const bars=o=>Object.entries(o).map(([k,v])=>`<div class="bar"><span style="width:145px">${esc(k)}</span><meter style="width:42%" min="0" max="${Math.max(...Object.values(o),1)}" value="${v}"></meter>${money(v)}</div>`).join('');
 main.innerHTML=bar()+metrics([['Formación',money(sum(groups,'training'))],['Otros conceptos',money(sum(groups,'fees'))],['Base formativa / h',h?money(sum(groups,'training')/h):'—'],['Base año anterior',money(sum(old,'base'))]])+
 `<div class="card">Hasta ${esc(fmtDate(cut))} frente al ejercicio anterior completo. Importes sin impuestos. Las estimaciones y los conceptos sin revisar afectan a los indicadores.<h3>Base por concepto</h3>${bars(byType)}<h3>Base por mes</h3>${bars(Object.fromEntries(MESES_ORDER.map((m,i)=>[m,sum(groups.flatMap(g=>g.invoices).filter(x=>+String(x.f.Fecha).slice(5,7)===i+1),'base')])))}</div>
 <div class="card scroll"><table><tr><th>Cliente</th><th>${year-1}</th><th>${year}</th><th>Variación</th><th>Peso</th><th>Formación / h</th></tr>${[...groups,...old.filter(o=>!groups.some(g=>g.id===o.id))].map(x=>{const a=old.find(o=>o.id===x.id),b=groups.find(o=>o.id===x.id);return `<tr><td>${esc(x.name)}</td><td>${money(a?.base||0)}</td><td>${money(b?.base||0)}</td><td>${!a?'Nuevo':!b?'Sin actividad':money(b.base-a.base)}</td><td>${base?((b?.base||0)*100/base).toFixed(1)+'%':'—'}</td><td>${b?.h?money(b.training/b.h):'—'}</td></tr>`}).join('')}</table></div>`;
}
function editor(g){
 tab=g?'personal':'global';
 const t=g?template(g):{...defaults,...store.global};
 const editable=g?{contact:'Nombre de contacto',email:'Correo de destino',...fields}:fields;
 main.innerHTML=bar()+`<div class="card"><h2>${g?esc(g.name):'Plantilla general y reglas de cálculo'}</h2>
 <p>${g?'Deja vacío el correo para usar el de Clientes. Una dirección distinta se guarda solo en el cierre.':'Aplica a todos los ejercicios. Los cambios en reglas no sobrescriben correcciones manuales.'}</p>
 <p class="warn">Campos dinámicos · {contacto} {empresa} {año} {cursos} {horas} {alumnos_estimados} {importe} {fecha_cierre} {firma}. El importe es el neto. Evita datos económicos en el modelo formativo.</p>
 <div class="grid">${Object.entries(editable).map(([k,label])=>{
 let v=k==='email'?g.email:t[k]??'';
 const large=['intro','rules','expenses','body','note'].includes(k);
 return `<label class="${large?'full':''}">${label}${large?`<textarea rows="${['body','rules'].includes(k)?7:3}" data-field="${k}">${esc(v)}</textarea>`:k==='mode'?`<select data-field="mode">${options(['Completo','Formativo','Administrativo'],v)}</select>`:`<input data-field="${k}" type="${k==='festive'?'checkbox':k==='color'?'color':k==='avg'?'number':'text'}" value="${esc(v)}" ${k==='festive'&&v?'checked':''}>`}</label>`}).join('')}</div>
 <div class="bar">${btn('saveTpl','Guardar y revisar',true)}${g?btn('inherit','Restablecer plantilla general')+btn('back','Volver'):''}</div></div>`;
}
function readEditor(){
 const obj={};
 for(const e of all('[data-field]')){
 const k=e.dataset.field;
 obj[k]=e.type==='checkbox'?e.checked:e.type==='number'?num(e.value):e.value.trim();
 }
 if(!(obj.avg>=0&&Number.isInteger(obj.avg))||!obj.title||!obj.body||!obj.subject||!parseRules(obj).length)throw Error('Revisa la media, el título, el mensaje, el asunto y las reglas.');
 if(current&&norm(obj.email)===norm(current.directory))delete obj.email;
 if(current)for(const k of Object.keys(fields))if(obj[k]===({...defaults,...store.global})[k])delete obj[k];
 return obj;
}
function fill(g){
 const t=template(g),signature=t.signature||EMISOR?.nombre||'';
 const tags={empresa:g.name,contacto:t.contact||g.name,año:year,cursos:g.count,horas:g.h,alumnos_estimados:g.est,importe:money(g.net),fecha_cierre:fmtDate(cut),firma:signature};
 return Object.fromEntries(Object.entries(t).map(([k,v])=>[k,typeof v==='string'?v.replace(/\{(\w+|año)\}/g,(m,k)=>tags[k]??m):v]));
}
function loadGoogle(){
 if(!window.google?.accounts&&!document.getElementById('fja-gis')){
  const s=document.createElement('script');s.id='fja-gis';s.src='https://accounts.google.com/gsi/client';s.onerror=()=>{s.remove();notice('No se pudo cargar Google. Reintenta la conexión.')} ;document.head.append(s);
 }
}
function diagnostics(g){
 const errors=g.errors.length?'<div class="blocked"><b>Envío bloqueado · '+g.errors.length+'</b><p>Puedes ver el borrador y enviártelo. Corrige estos datos antes del envío al cliente.</p><ul>'+g.errors.map(e=>'<li>'+esc(e)+'</li>').join('')+'</ul></div>':'';
 const rounded=g.invoices.filter(x=>x.rounding);
 const info=rounded.length?'<div class="info"><b>Posible redondeo · no bloquea el envío</b><p>Se conserva el neto registrado en cada factura. Se admite hasta un céntimo por factura.</p>'+rounded.map(x=>'<p><b>'+esc(x.f.NoFactura)+'</b> · '+esc(x.rounding)+'</p>').join('')+'</div>':errors?'':'<div class="info">Importes conciliados · diferencia 0,00 €</div>';
 return errors+info+g.summary.map((z,i)=>{
   if(!z.cert||!z.ref)return '';
   const evidence=z.lines.filter(r=>r.students!=null).map(r=>r.invoice+' · '+r.students+' alum.');
   return `<section class="${z.advice?'warn':'info'}"><b>${z.advice?'Revisión recomendada · no bloquea el envío':'Alumnado'} · ${esc(z.kind+' '+z.ref)}</b>
    <p>${z.advice?'Las cifras pueden corresponder a grupos de prácticas o tutorías. Sumarlas podría contar varias veces a la misma persona. ':''}El informe cuenta ${z.students} alumnos ${z.estimated?'estimados':'registrados'} una sola vez para este certificado.</p>
    ${evidence.length?'<p>Alumnos por línea de factura · '+esc(evidence.join(' / '))+'</p>':''}
    <details><summary>Ver facturas afectadas (${z.docs.size})</summary>${z.lines.map(r=>'<p><b>'+esc(r.invoice)+'</b> · '+esc(r.desc)+'</p>').join('')}</details>
    <div class="bar">${btn('estimate-'+i,z.accepted?'Estimación aceptada':'Aceptar estimación de 12')}${btn('actual-'+i,'Introducir alumnado real')}${z.manual||z.accepted?btn('auto-'+i,'Volver al cálculo automático'):''}</div></section>`;
 }).join('');
}
function detail(){
 loadGoogle();
 tab='detail';const g=current,p=prefs(g),t=fill(g);
 const types=[...new Set([...parseRules(t).map(r=>r.name),...certs,'Otra formación','Gasto','Revisar'])];
 main.innerHTML=bar()+`<div class="card"><h2>${esc(g.name)}</h2><p>${esc(g.email||'Sin correo')} · ${esc(t.mode)} · Hasta ${esc(fmtDate(cut))}</p>
 <div class="bar">${btn('personal','Personalizar textos y contacto')}${btn('preview','Ver PDF')}${btn('pdf','Descargar PDF')}${btn('self','Enviarme prueba')}${btn('single','Preparar correo',true)}</div>
 ${diagnostics(g)}</div>`+
 metrics([['Cursos',g.count],['Horas',g.h],['Alumnos incl. est.',g.est],['Bruto',money(g.base)],['Neto',money(g.net)],['Pendiente',money(g.due)]])+
 `<div class="card"><h3>${esc(t.billing)}</h3>${tableMarkup(invoicesTable(g))}
 <h3>${esc(t.training)}</h3>${tableMarkup(activityTable(g))}<small>${esc(studentNote(g,t))}</small></div>
 <div class="card"><h3>Revisión de conceptos</h3><p>El informe muestra una fila por factura. Usa el mismo número para reunir mensualidades de un certificado o números distintos para separarlas. Indica la modalidad del curso, aunque incluya tutorías presenciales. Deja los alumnos en blanco para estimarlos. Los ajustes solo afectan al cierre.</p>
 ${g.id.startsWith('nombre-')?`<label><input id="checked" type="checkbox" ${p.checked?'checked':''}> He comprobado que todas las facturas son del mismo cliente sin NIF</label>`:''}
 ${g.invoices.map((x,i)=>`<details class="row" ${x.errors.length?'open':''}><summary>${esc(x.f.NoFactura)} · ${esc(fmtDate(x.f.Fecha))} · Base ${money(x.base)} · Neto ${money(x.net)} · ${x.items.length} conceptos ${x.errors.length?' · REVISAR':''}</summary>
 ${x.items.map((r,j)=>`<div class="row" data-line="${i}:${j}"><p>${esc(r.desc)}</p><small>${esc(r.source)} · Horas de la factura original ${esc(x.f.Horas??'—')}</small>
 <div class="bar"><select aria-label="Tipo">${options([...new Set([...types,r.kind])],r.kind)}</select>
 ${[['Cursos',r.count],['Horas',r.h],['Bruto €',Number.isFinite(r.amount)?r.amount/100:''],['Alumnos',r.students??'']].map(([label,v])=>`<label>${label}<input style="width:92px" type="number" step="any" value="${v}"></label>`).join('')}
 <label class="cert" style="display:${isCert(r)?'flex':'none'}">Curso / expediente<input value="${esc(r.ref)}" style="width:165px" placeholder="Solo certificados"></label>
 <label class="cert" style="display:${isCert(r)?'flex':'none'}">Modalidad<select>${options(modes,r.mode)}</select></label>
 <label class="assign" style="display:${r.kind==='Gasto'?'flex':'none'}">Imputar gasto<select><option value="">Automático</option>${x.items.map((v,k)=>k===j||v.kind==='Gasto'?'':`<option value="${k}" ${String(k)===String(r.assign)?'selected':''}>${esc(v.kind+' '+v.ref+' · línea '+(k+1))}</option>`).join('')}</select></label>
 <label><input type="checkbox" ${r.review||r.kind==='Revisar'?'':'checked'}> Revisado</label></div></div>`).join('')}
 <div class="bar">${btn('addpart-'+i,'Añadir otro curso al reparto')}${x.items.at(-1)?.added?btn('delpart-'+i,'Quitar último reparto'):''}</div></details>`).join('')}
 <div class="bar">${btn('fix','Guardar revisión',true)}${btn('reset','Recalcular con reglas')}</div></div>
 <div class="card"><h3>Vista previa del correo</h3><b>${esc(t.subject)}</b><pre>${esc(t.body)}</pre>${t.festive?'<img style="max-width:100%;width:450px" src="navidad.jpg" alt="Tarjeta navideña">':''}
 <div class="bar">${btn('eml','Descargar correo con PDF (.eml)')}${btn('mailto','Abrir correo sin adjunto')}</div></div>
 <div class="card"><h3>Seguimiento</h3><select id="state">${options(states,g.state)}</select><textarea id="notes" placeholder="Observaciones internas">${esc(p.notes||'')}</textarea>${btn('track','Guardar seguimiento')}
 ${(p.log||[]).slice(-12).reverse().map(v=>'<p>'+esc(v)+'</p>').join('')}</div>`;
}
function changes(){
 const fixes={...prefs(current).fixes};
 for(const row of all('[data-line]')){
  const [i,j]=row.dataset.line.split(':').map(Number),x=current.invoices[i],orig=x.items[j];
  const [kind,c,h,v,n,ref,mode,assign,ok]=row.querySelectorAll('select,input');
  const obj={added:orig.added,kind:kind.value,count:kind.value==='Gasto'?0:certs.includes(kind.value)?1:num(c.value),h:kind.value==='Gasto'?0:num(h.value),amount:cents(v.value),students:n.value===''?null:num(n.value),ref:ref.value.trim(),mode:mode.value,assign:assign.value,review:!ok.checked};
  if(!row.classList.contains('changed')&&!orig.added)continue;
  if(!Object.keys(obj).some(k=>obj[k]!==orig[k]))continue;
  if(obj.students!==null&&(!Number.isInteger(obj.students)||obj.students<0))throw Error('Indica un número entero de alumnos o deja el campo vacío.');
  if(!Number.isFinite(obj.amount)||!Number.isFinite(obj.count)||!Number.isFinite(obj.h))throw Error('Completa los importes, cursos y horas de las líneas modificadas.');
  if(obj.kind!=='Gasto'&&obj.count<=0)throw Error('Indica el número de cursos.');
  obj.source=obj.h===orig.h?orig.source:'Manual';
  const k=stamp(x.f);fixes[k]={...reviewedLines(x.f,fixes),[j]:obj};
 }
 return fixes;
}
let libs,imageData;
async function resources(card){
 if(!libs)libs=new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src='./pdf.js?v=1';s.onload=resolve;s.onerror=()=>{libs=null;reject(Error('No se pudo cargar el módulo PDF.'))};document.head.append(s);
 });
 await libs;
 if(card&&!imageData){
  const res=await fetch('./navidad.jpg');if(!res.ok)throw Error('No se pudo cargar la tarjeta.');
  imageData=new Uint8Array(await res.arrayBuffer());
 }
}
function verify(g,internal=false){
 if(!internal&&g.errors.length)throw Error(g.name+' · '+g.errors[0]);
 if(!internal&&!issuerReady())throw Error('Conecta Google y verifica el emisor antes de exportar.');
 if(template(g).mode==='Formativo'&&['header','title','subtitle','intro','training','note','footer','body','subject','signature'].some(k=>template(g)[k].includes('{importe}')))throw Error('Retira {importe} de la plantilla formativa antes de continuar.');
 if(source!==GS.SHEET_ID)throw Error('Vuelve a abrir el cierre con la hoja seleccionada.');
 if(!g.fs.every((f,i)=>DB.facturas.includes(f)&&id(f)===g.id&&g.invoices[i].identity===JSON.stringify(f)))throw Error('Los datos se han actualizado. Vuelve a abrir Cierre.');
}
function filename(g){return 'Resumen_'+year+'_'+norm(g.name).replace(/[^a-z0-9]+/g,'_').slice(0,48)+'_'+(groups.indexOf(g)+1)}
async function report(g,internal=false){
 verify(g,internal);const t=fill(g);await resources(t.festive);
 const {jsPDF,autoTable}=window.FjaPDF,doc=new jsPDF({unit:'mm',format:'a4',compress:true});
 let y=17;
 const tint=/^#[0-9a-f]{6}$/i.test(t.color)?t.color:'#106758';
 const next=()=>{doc.addPage();y=17};
 function text(v,size=10,bold=false,color='#20354a'){
  if(!v)return;
  doc.setFont('helvetica',bold?'bold':'normal').setFontSize(size).setTextColor(color);
  for(const l of doc.splitTextToSize(String(v).replace(/[\u202f\xa0]/g,' '),178)){
    if(y>274)next();doc.text(l,16,y);y+=size*.44;
  }y+=3;
 }
 function table(head,body,cols={}){
  if(y>250)next();
  autoTable(doc,{startY:y,margin:{left:16,right:16,top:15,bottom:22},head:[head],body,theme:'striped',styles:{fontSize:8,cellPadding:2.2,textColor:'#1f3747'},headStyles:{fillColor:tint,textColor:'#ffffff'},columnStyles:cols,rowPageBreak:'avoid',didParseCell:({section,row,cell})=>{if(section==='body'&&row.index===body.length-1)Object.assign(cell.styles,{fontStyle:'bold',fillColor:'#dceeea'})}});
  y=doc.lastAutoTable.finalY+8;
 }
 const draft=internal&&(g.errors.length||!EMISOR);
 if(draft)text('BORRADOR INTERNO · '+(g.errors.length?g.errors.length+(g.errors.length===1?' incidencia por revisar':' incidencias por revisar'):'Emisor sin verificar'),11,true,'#994000');
 text(t.header,11,true,tint);text(t.title,21,true);text(t.subtitle,14,true,tint);
 text('Hasta el '+fmtDate(cut)+'   /   '+g.invoices.length+(g.invoices.length===1?' factura':' facturas')+'   /   Generado el '+fmtDate(today()),9);text(t.intro);
 if(t.mode!=='Formativo'){
  if(y>239)next();
  text(t.billing,14,true,tint);
  const [head,body]=invoicesTable(g);
  table(head,body,{0:{cellWidth:26},1:{cellWidth:24},3:{halign:'right',cellWidth:26},4:{halign:'right',cellWidth:26}});
 }
 if(t.mode!=='Administrativo'&&g.summary.some(z=>z.lines.length)){
  if(y>228)next();
  text(t.training,14,true,tint);
  const [head,body]=activityTable(g,t.mode!=='Formativo');
  const cols={};
  if(head.includes('Modalidad')){cols[1]={cellWidth:29};cols[2]={cellWidth:27}}
  for(const name of ['Horas','Cursos','Alumnos','Bruto'])if(head.includes(name))cols[head.indexOf(name)]={halign:'right',cellWidth:name==='Bruto'?26:name==='Alumnos'?19:15};
  table(head,body,cols);
  text(studentNote(g,t),9);
  const estimatedHours=+sum(g.invoices.flatMap(x=>x.items.filter(r=>r.source==='Estimado')),'h').toFixed(2);
  if(estimatedHours)text('Se han estimado '+formatHours(estimatedHours)+' h a partir de la duración habitual de los cursos.',9);
 }
 text(t.note);
 if(t.festive){if(y>235)next();const width=Math.min(150,(273-y)*2);doc.addImage(imageData,'JPEG',16,y,width,width/2)}
 const n=doc.getNumberOfPages();
 for(let i=1;i<=n;i++){doc.setPage(i);if(draft)doc.setFontSize(8).setTextColor('#994000').text('BORRADOR INTERNO',194,10,{align:'right'});doc.setFontSize(8).setTextColor('#526677');doc.text(doc.splitTextToSize(t.footer,149)[0]||'',16,286);doc.text(i+' / '+n,194,286,{align:'right'})}
 return new Uint8Array(doc.output('arraybuffer'));
}
function download(data,name,type){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),120000)}
const base64=data=>{
 let s='';for(let i=0;i<data.length;i+=16000)s+=String.fromCharCode(...data.subarray(i,i+16000));return btoa(s);
};
const encode=s=>new TextEncoder().encode(s);
const wrapped=data=>base64(data).match(/.{1,76}/g)?.join('\r\n')||'';
function mime(g,to,pdf,eml=false,test=false){
 if(!possibleEmail(to))throw Error('Revisa el correo de '+g.name);
 const t=fill(g),b='fja_'+crypto.randomUUID(),r=b+'_body';
 const html='<div style="font:16px/1.6 Arial;color:#193449">'+esc(t.body).replace(/\n/g,'<br>')+(t.festive?'<br><img width="520" style="max-width:100%" src="cid:tarjeta" alt="Felices fiestas">':'')+'</div>';
 const subject=Array.from((test?'[PRUEBA] ':'')+t.subject.replace(/[\r\n]/g,' '));let lines=[];
 while(subject.length)lines.push('=?UTF-8?B?'+base64(encode(subject.splice(0,15).join('')))+'?=');
 return ['To: '+to,'Subject: '+lines.join('\r\n '),'MIME-Version: 1.0',...(eml?['X-Unsent: 1']:[]),'Content-Type: multipart/mixed; boundary="'+b+'"','','--'+b,'Content-Type: multipart/related; boundary="'+r+'"','','--'+r,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',wrapped(encode(html)),...(t.festive?['--'+r,'Content-Type: image/jpeg','Content-ID: <tarjeta>','Content-Transfer-Encoding: base64','Content-Disposition: inline','',wrapped(imageData)]:[]),'--'+r+'--','--'+b,'Content-Type: application/pdf','Content-Disposition: attachment; filename="'+filename(g)+'.pdf"','Content-Transfer-Encoding: base64','',wrapped(pdf),'--'+b+'--',''].join('\r\n');
}
let gmail=null;
function authorize(resumeTest=false){
 loadGoogle();
 const target=resumeTest&&jobList.length===1?jobList[0]:null;
 if(!window.google?.accounts?.oauth2)throw Error('Google no está cargado. Reintenta o descarga los correos .eml.');
 const expected=EMISOR?.contacto?.match(/[\w.+-]+@[\w.-]+\.[a-z]+/i)?.[0];
 if(!expected)throw Error('Revisa el correo del emisor en Configuración.');
 const client=google.accounts.oauth2.initTokenClient({client_id:GS.CLIENT_ID,scope:'openid email https://www.googleapis.com/auth/gmail.compose',hint:expected,include_granted_scopes:false,
 error_callback:()=>notice('Autorización cancelada o ventana bloqueada.'),
 callback:async r=>{
  try{
   if(!r.access_token)throw Error('Gmail no autorizado.');
   const user=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+r.access_token}}).then(x=>x.json());
   if(!user.email_verified||norm(user.email)!==norm(expected))throw Error('La cuenta no coincide con la del emisor.');
   gmail={email:user.email,token:r.access_token,expires:Date.now()+1000*(r.expires_in-60)};
   notice('Gmail conectado · '+user.email+'. Aún no se ha enviado nada.');
   if(target&&panel.open&&jobList[0]===target&&jobList.length===1&&['detail','jobs'].includes(tab)&&!dirty)await run(()=>gmailJob('test'));
  }catch(e){gmail=null;notice(e.message)}
 }});
 client.requestAccessToken();
}
function prepare(list){
 if(!list.length)throw Error('Selecciona al menos un cliente.');
 tab='jobs';jobList=list;
 loadGoogle();
 main.innerHTML=bar()+`<div class="card"><h2>Preparar correos · ${list.length}</h2><p>Un mensaje y un PDF por destinatario. Revisa cada dirección y la vista previa. Se excluyen los informes con incidencias, borradores previos y envíos registrados.</p>
 ${list.map((g,i)=>{const t=fill(g);return `<details class="row" ${list.length===1?'open':''}><summary>${esc(g.name)} → ${esc(g.email||'Sin dirección')} · ${esc(t.mode)} · ${ready(g)?'Listo':esc(g.errors[0]||(!possibleEmail(g.email)?'Correo pendiente':g.state))}</summary><p><b>${esc(t.subject)}</b></p><pre>${esc(t.body)}</pre>${btn('proof-'+i,'Ver PDF')} ${btn('open-'+groups.indexOf(g),'Editar cliente')}</details>`}).join('')}
 <p class="warn">${list.filter(ready).length} listos · ${list.filter(g=>!ready(g)).length} excluidos. Elige un solo cliente para la prueba. Autorizar Gmail permite gestionar borradores y enviar mensajes con tu cuenta. Solo se solicita al usar este botón. Si Gmail no está disponible, utiliza los archivos .eml con sus adjuntos.</p>
 <div class="bar">${btn('auth','Autorizar Gmail')}${btn('test','Prueba a mi dirección')}${btn('draft','Crear borradores',true)}${btn('send','Enviar ahora')}${btn('emails','ZIP de correos .eml')}</div><div id="results"></div></div>`;
}
async function record(g,state,notes,extra=''){
 const old=prefs(g);
 await save(key(g),{...old,state,notes:notes??old.notes,log:[...(old.log||[]),new Date().toLocaleString('es-ES')+' · '+state+' · '+g.email+' '+extra].slice(-60)});
 g.state=state;
}
async function gmailJob(action){
 if(!gmail||gmail.expires<Date.now()){if(action==='test'){authorize(true);return}throw Error('Pulsa Autorizar Gmail y verifica la cuenta.')}
 if(!issuerReady()||!norm(EMISOR.contacto).includes(norm(gmail.email)))throw Error('Comprueba la conexión del emisor antes de usar Gmail.');
 const test=action==='test',draft=action==='draft';
 if(test&&jobList.length!==1)throw Error('Abre un solo cliente para la prueba.');
 const list=test?jobList:jobList.filter(ready);
 if(!list.length)throw Error('No hay destinatarios listos.');
 list.forEach(g=>verify(g,test));
 if(!test&&(!cloud||source!==GS.SHEET_ID))throw Error('Conecta Sheets antes de continuar.');
 if(!test&&new Set(list.map(g=>norm(g.email))).size!==list.length)throw Error('Hay direcciones repetidas. Revisa y prepara esos clientes por separado.');
 const msg=test?'Enviar una prueba a '+gmail.email:draft?'Crear '+list.length+' borradores en Gmail':'ENVIAR AHORA '+list.length+' correos independientes desde '+gmail.email;
 if(!confirm(msg+' con el PDF correspondiente.\n'+list.map(g=>g.name+' → '+(test?gmail.email:g.email)).join('\n')))return;
 for(const g of list){
  const pdf=await report(g,test),to=test?gmail.email:g.email;
  const raw=base64(encode(mime(g,to,pdf,false,test))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  if(!test)await record(g,'Comprobar Gmail',null,draft?'Borrador en curso':'Envío en curso');
  const res=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/'+(draft?'drafts':'messages/send'),{method:'POST',headers:{Authorization:'Bearer '+gmail.token,'Content-Type':'application/json'},body:JSON.stringify(draft?{message:{raw}}:{raw})});
  if(!res.ok){
   if(!test&&[400,401,403,429].includes(res.status))await record(g,'Error',null,'Gmail '+res.status);
   throw Error('Gmail '+res.status+' · '+g.name+'. Comprueba la autorización, la API de Gmail y la cuota. Lote detenido. Revisa Gmail antes de reintentar.');
  }
  const response=await res.json();
  if(!test)await record(g,draft?'Borrador':'Enviado',null,response.id||'');
  if(test){notice('Prueba enviada solo a '+to+'. El estado del cliente no cambia.');return}
  const result=document.createElement('p');result.textContent=(test?'Prueba enviada':g.state)+' · '+to;$('#results').append(result);
  if(list.length>1)await new Promise(r=>setTimeout(r,2400));
 }
 notice('Proceso terminado. Revisa Gmail.');
 prepareAfter();
}
function prepareAfter(){for(const b of all('[data-act="draft"],[data-act="send"]'))b.disabled=true}
async function archive(list,email){
 const files={};let skipped=0;
 for(const g of list){
  if(g.errors.length||email&&!ready(g)){skipped++;continue}
  const pdf=await report(g);
  files[filename(g)+(email?'.eml':'.pdf')]=email?encode(mime(g,g.email,pdf,true)):pdf;
 }
 if(!Object.keys(files).length)throw Error('Nada para descargar. Revisa los clientes seleccionados.');
 download(FjaPDF.zipSync(files,{level:0}),'Cierre_'+year+(email?'_correos':'')+'.zip','application/zip');
 notice(Object.keys(files).length+' archivos · '+skipped+' excluidos.');
}
async function preview(g){
 const data=await report(g,true);
 const url=URL.createObjectURL(new Blob([data],{type:'application/pdf'}));
 const viewer=document.createElement('dialog');
 viewer.style.cssText='width:96vw;height:94vh;max-width:1060px;margin:auto;border:0;border-radius:12px;padding:12px;background:#eef5f6;color:#123;';
 const name=(g.errors.length||!EMISOR?'BORRADOR_':'')+filename(g)+'.pdf';
 viewer.innerHTML=`<div class="bar"><button>Cerrar PDF</button><a href="${url}" download="${esc(name)}">Descargar PDF</a><a href="${url}" target="_blank" rel="noopener">Abrir en otra pestaña</a></div><iframe title="Informe anual" style="border:0;width:100%;height:calc(100% - 85px)" src="${url}"></iframe>`;
 panel.append(viewer);
 viewer.querySelector('button').onclick=()=>viewer.close();
 viewer.oncancel=e=>e.stopPropagation();
 viewer.onclose=()=>{viewer.remove();setTimeout(()=>URL.revokeObjectURL(url),120000)};
 viewer.showModal();
}
function security(){
 tab='security';
 main.innerHTML=bar()+`<div class="card"><h2>Sesión y recuperación</h2><p>Antes de la primera escritura diaria en las facturas o clientes, Sheets conserva una copia oculta de ambas pestañas. Se retienen los tres últimos días con escrituras. La copia JSON contiene datos privados. Guárdala en un lugar seguro. Incluye facturas, clientes, plantillas y seguimiento disponibles, sin credenciales.</p>
 <div class="bar">${btn('backup','Descargar copia JSON')}</div>
 <label>Bloquear tras inactividad <select id="idle">${options(['Desactivado','15 min','30 min','60 min','120 min','240 min','480 min'],localStorage.getItem('fja_idle')||'480 min')}</select></label>
 <p>Bloquear pide de nuevo la contraseña y conserva el trabajo guardado. Cerrar sesión compara los registros con Sheets antes de limpiar la copia local. Guarda antes cualquier formulario abierto.</p><div class="bar">${btn('lock','Bloquear')}${btn('logout','Cerrar sesión y limpiar')}</div></div>`;
}
const projected=(rows,keys)=>JSON.stringify(rows.map(r=>keys.map(k=>String(r[k]??''))));
async function logout(){
 if(GS.syncing||!GS.isAuthed()||!cloud)throw Error('Conecta Google y espera a que termine la sincronización.');
 const remote=await GS.readAll();
 for(const k of ['facturas','clientes']){
  const keys=Object.keys(remote[k][0]||DB[k][0]||{});
  if(projected(remote[k],keys)!==projected(DB[k],keys))throw Error('Diferencias con Sheets. Conservamos la copia local. Descarga una copia y revisa la sincronización.');
 }
 if(confirm('¿Eliminar los datos locales ya sincronizados y cerrar sesión en esta pestaña? Cierra también las demás pestañas abiertas de Facturas.')){
  GS.disconnect();localStorage.removeItem('fja_facturas');localStorage.setItem('fja_closed',String(Date.now()));lock(true);
 }
}
function lock(reload=false){
 gmail=null;clearIssuer();sessionStorage.removeItem('fja_auth');sessionStorage.removeItem('fja_invoice_session');localStorage.removeItem('fja_invoice_session');
 if(reload){location.reload();return}
 if(panel.open){panel.close();dirty=false}
 const gate=document.getElementById('loginScreen');
 gate.classList.remove('hidden');
 document.getElementById('loginPass').value='';
 document.getElementById('loginPass').focus();
}
window.addEventListener('storage',e=>{
 if(e.key==='fja_closed'&&e.newValue){
  GS.disconnect();lock(true);
 }
});
let timer;
function resetTimer(){
 clearTimeout(timer);
 const n=parseInt(localStorage.getItem('fja_idle')||'480');
 if(sessionStorage.getItem('fja_auth')==='1')rememberInvoiceSession();
 if(n>0)timer=setTimeout(()=>{if(busy||dirty||GS.syncing)resetTimer();else if(sessionStorage.getItem('fja_auth')==='1')lock()},n*60000);
}
for(const ev of ['pointerdown','keydown','input'])window.addEventListener(ev,resetTimer,{passive:true});
resetTimer();
function selected(){return groups.filter(g=>selection.has(g.id))}
function discard(){if(dirty&&!confirm('¿Descartar los cambios sin guardar?'))return false;dirty=false;return true}
async function reconnect(){
 if(!await GS.resume())throw Error('Google no pudo renovar el acceso. Pulsa Reconectar Sheets y permite la ventana de Google.');
 if(!cloud){
  const fresh=await readStore();
  if(dirty&&fresh.rev!==revision)throw Error('El cierre se abrió sin conexión y hay datos en Sheets. Conserva tus cambios y revisa la versión guardada antes de continuar.');
  store=fresh.data;revision=fresh.rev;cloud=true;
  if(!dirty)dashboard();
 }
 notice('Conexión con Sheets recuperada.');
}
function connectionStatus(){
 const b=$('#connectSheets');
 b.hidden=GS.isAuthed()&&cloud;
 b.textContent=GS.renewal?'Renovando…':'Reconectar Sheets';
 b.disabled=!!GS.renewal||busy;
}
document.addEventListener('fja-sheets-status',connectionStatus);
$('#connectSheets').onclick=()=>run(reconnect);
async function act(a){
 if(['fix','reset','saveTpl','inherit','track','draft','send','self','test','auth','logout'].includes(a)||/^(addpart|delpart|estimate|actual|auto)-/.test(a)){
  if(!GS.isAuthed()||!cloud){
    const wasOffline=!cloud;
    await reconnect();
    if(wasOffline&&!dirty)return;
    if(['auth','test','self'].includes(a)){notice('Sheets conectado. Pulsa otra vez para abrir Gmail.');return}
  }
 }
 const g=current;
 if(['list','stats','global','personal','security','back'].includes(a)||a.startsWith('open-')){if(!discard())return}
 else if(dirty&&!['saveTpl','fix','track','reset','inherit'].includes(a))throw Error('Guarda los cambios antes de continuar.');
 if(a==='list')dashboard();
 if(a==='stats')stats();
 if(a==='security')security();
 if(a==='global'){current=null;editor(null)}
 if(/^(estimate|actual|auto)-/.test(a)){
   const z=g.summary[Number(a.split('-')[1])],totals={...prefs(g).totals};
   if(a.startsWith('auto-'))delete totals[z.key];
   else if(a.startsWith('estimate-'))totals[z.key]='estimate';
   else{
     const v=prompt('Alumnos distintos en todo el certificado '+z.ref+' (sin sumar mensualidades)',z.estimated?'':String(z.students));
     if(v===null)return;
     if(!/^[1-9]\d{0,4}$/.test(v.trim()))throw Error('Indica un número entero positivo.');
     totals[z.key]=Number(v);
   }
   await save(key(g),{...prefs(g),totals});refresh();detail();
 }
 if(a==='personal')editor(g);
 if(a==='back')detail();
 if(a.startsWith('open-')){current=groups[+a.split('-')[1]];detail()}
 if(a==='select'||a==='none'){if(a==='none')selection.clear();else for(const c of all('[data-sel]'))selection.add(groups[c.dataset.sel].id);clients()}
 if(a==='saveTpl'||a==='inherit'){
  if(a==='inherit'&&!confirm('¿Restablecer textos y opciones de este cliente?'))return;
  const data=a==='inherit'?{contact:template(g).contact||'',email:g.email}:readEditor();
  await save(g?'perfil_'+g.id:'global',data);refresh();g?detail():dashboard();
 }
 if(a.startsWith('addpart-')||a.startsWith('delpart-')){
  const index=Number(a.split('-')[1]),x=g.invoices[index],k=stamp(x.f),n=x.items.length;
  const fixes={...prefs(g).fixes,[k]:{...reviewedLines(x.f,prefs(g).fixes)}};
  if(a.startsWith('addpart-'))fixes[k][n]={added:true,kind:'Revisar',amount:0,h:0,count:1,review:true,source:'Manual'};
  else if(x.items[n-1].added)delete fixes[k][n-1];
  await save(key(g),{...prefs(g),fixes});refresh();detail();
  const box=all('details.row')[index];box.open=true;box.scrollIntoView({block:'center'});
  notice('Reparte el bruto original entre los cursos y guarda la revisión. El PDF conservará una sola fila por factura.');
 }
 if(a==='fix'||a==='reset'){
  if($('#state').value!==g.state)throw Error('Restablece el estado anterior y guarda los conceptos antes de cambiar el seguimiento.');
  if(a==='reset'&&!confirm('¿Quitar los ajustes manuales de este cliente y año?'))return;
  await save(key(g),{...prefs(g),checked:$('#checked')?.checked||false,fixes:a==='reset'?{}:changes(),notes:$('#notes').value});refresh();detail();
 }
 if(a==='track'){if(['Enviado','Borrador','Comprobar Gmail','Conforme','Cerrado'].includes(g.state)&&['Pendiente','Discrepancia','Error'].includes($('#state').value)&&!confirm('Este cambio permitirá preparar otro envío al mismo cliente. ¿Continuar?'))return;
 if(all('[data-line].changed').length)throw Error('Guarda primero las correcciones de conceptos.');await record(g,$('#state').value,$('#notes').value);detail()}
 if(a==='preview')await preview(g);
 if(a.startsWith('proof-'))await preview(jobList[+a.split('-')[1]]);
 if(a==='self'){jobList=[g];await gmailJob('test')}
 if(a==='pdf')download(await report(g,true),(g.errors.length||!EMISOR?'BORRADOR_':'')+filename(g)+'.pdf','application/pdf');
 if(a==='eml')download(mime(g,g.email,await report(g),true),filename(g)+'.eml','message/rfc822');
 if(a==='mailto'){verify(g);if(!possibleEmail(g.email))throw Error('Revisa el correo.');const t=fill(g);location.href='mailto:'+encodeURIComponent(g.email)+'?subject='+encodeURIComponent(t.subject)+'&body='+encodeURIComponent(t.body)}
 if(a==='batch'||a==='single')prepare(a==='batch'?selected():[g]);
 if(a==='auth')authorize();
 if(a==='zip'||a==='emails')await archive(a==='zip'?selected():jobList,a==='emails');
 if(['test','draft','send'].includes(a))await gmailJob(a);
 if(a==='backup')download(JSON.stringify({facturas:DB.facturas,clientes:DB.clientes,cierre:store}),'Copia_FJA_'+today()+'.json','application/json');
 if(a==='lock'||a==='logout'){if(a==='lock')lock();else await logout()}
 if(['list','global','personal','stats','security','single','batch','back'].includes(a)||a.startsWith('open-'))panel.scrollTop=0;
}
async function run(fn){
 if(busy)return;busy=true;main.inert=true;$('#year').disabled=true;
 try{await fn()}catch(e){notice(e.message||'Operación interrumpida. Revisa el estado antes de reintentar.');console.error(e.name)}
 finally{busy=false;main.inert=false;$('#year').disabled=false;connectionStatus()}
}
main.onclick=e=>{const b=e.target.closest('[data-act]');if(b)run(()=>act(b.dataset.act))};
main.oninput=e=>{
 const x=e.target;
 if(x.id==='query'){query=x.value;clients()}
 if(x.matches('[data-field],#state,#notes,#checked')||x.closest('[data-line]')){dirty=true;x.closest('[data-line]')?.classList.add('changed')}
};
main.onchange=e=>{
 const x=e.target;
 if(x.matches('[aria-label="Tipo"]')){
  const row=x.closest('[data-line]');
  row.querySelectorAll('.cert').forEach(l=>l.style.display=certs.includes(x.value)?'flex':'none');
  row.querySelector('.assign').style.display=x.value==='Gasto'?'flex':'none';
  const [c,h]=row.querySelectorAll('input');
  if(certs.includes(x.value)||!Number(c.value))c.value=1;
  if(!Number(h.value))h.value=parseRules(template(current)).find(r=>r.name===x.value)?.h||0;
 }
 if(x.id==='idle'){localStorage.setItem('fja_idle',x.value);resetTimer()}
 if(x.id==='filter'){filter=x.value;clients()}
 if(x.id==='cut'){if(!x.value||!x.validity.valid){x.value=cut;return}cut=x.value;selection.clear();dashboard()}
 if(x.hasAttribute('data-sel')){const k=groups[x.dataset.sel].id;x.checked?selection.add(k):selection.delete(k);$('#total').textContent=selection.size+' seleccionados'}
};
function choose(){
 year=+$('#year').value;selection=new Set();cut=year===new Date().getFullYear()?today():year+'-12-31';query=filter='';dashboard();
}
$('#year').onchange=()=>{if(discard())choose();else $('#year').value=year};
$('#leave').onclick=()=>{if(!busy&&discard())panel.close()};
panel.oncancel=e=>{if(busy||!discard())e.preventDefault()};
panel.onclose=()=>{gmail=null;main.innerHTML='';store={};groups=[];jobList=[];current=null};
async function open(){
 if(sessionStorage.getItem('fja_auth')!=='1')return;
 panel.showModal();notice('Leyendo configuración privada…');
 await run(async()=>{
  source=GS.SHEET_ID;cloud=false;store={};revision=0;
  if(!GS.isAuthed()&&GS.remembered())await GS.resume();
  try{
   const fresh=await readStore();store=fresh.data;revision=fresh.rev;cloud=true;
   notice('Google Sheets · '+(revision?'Plantillas y seguimiento disponibles':'La primera vez que guardes se creará CIERRE_ANUAL.'));
  }catch(e){notice(e.message+' Solo consulta local.')}
  const years=getYears().length?getYears():[new Date().getFullYear()];
  $('#year').replaceChildren(...years.map(v=>new Option(v,v)));
  $('#year').value=years.includes(informeYear)?informeYear:years[0];choose();
 });
}
document.getElementById('annualOpen').onclick=open;
document.getElementById('navAnnual').onclick=open;
})();
