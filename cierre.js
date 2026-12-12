(() => {
  const panel = document.createElement('dialog');
  panel.id = 'annual';
  panel.innerHTML = `<style>
  #annual{margin:auto;border:0;border-radius:16px;background:#f1f5f5;color:#193449;width:min(940px,96vw);max-height:92dvh;overflow:auto;padding:18px;font:14px/1.5 system-ui}
  #annual::backdrop{background:#071d30bb}
  #annual :is(button,input,select,textarea,a){padding:9px;border:1px solid #bfd2d5;border-radius:8px;font:inherit;background:white;color:#193449;max-width:100%}
  #annual :is(button,a){cursor:pointer;text-decoration:none}
  #annual button.main{background:#096357;color:white}
  #annual .bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:12px 0}
  #annual label{font-weight:600}
  #annual select{min-width:0}
  #annual article{background:white;padding:16px;border-radius:12px}
  #annual textarea{width:100%;height:160px}
  #annual p{margin:10px 0}
  #annual h2{font-size:21px}
  </style>
  <button id="exit" style="float:right">Cerrar</button>
  <h2>Cierre anual</h2>
  <div class="bar"><select aria-label="Ejercicio" id="year"></select>
  <select aria-label="Cliente" id="client" style="flex:1"></select></div>
  <div id="work">
  <p id="issues"></p>
  <details><summary style="cursor:pointer">Revisar horas por factura</summary>
  <p>Las cantidades son propuestas. Comprueba si corresponden a horas. Deja en blanco las desconocidas. Los ajustes solo afectan a esta vista.</p>
  <div id="hours"></div></details>
  <div class="bar"><label><input id="festive" type="checkbox"> Felicitación navideña</label>
  <a download href="./navidad.jpg">Descargar tarjeta</a>
  <button class="main" id="pdf">Imprimir / Guardar PDF</button></div>
  <article id="report"></article>
  <h3 style="margin-top:16px">Correo para revisar</h3>
  <p>Comprueba el destinatario y adjunta el PDF manualmente. El correo se regenera al cambiar los filtros o la felicitación.</p>
  <textarea aria-label="Mensaje" id="body"></textarea>
  <div class="bar"><button id="copy">Copiar texto</button><button class="main" id="mail">Abrir correo</button></div>
  <label>Seguimiento manual en este navegador <select id="track"><option>Sin enviar</option><option>Enviado</option><option>Discrepancia</option><option>Revisado</option></select></label>
  <p>Solo incluye facturas registradas. Contrasta los cursos sin facturar con tu agenda.</p></div>`;
  document.body.append(panel);
  const el = id => panel.querySelector('#'+id);
  const esc = v => String(v ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const norm = n => String(n||'').toUpperCase().replace(/[-.\s]/g,'');
  const key = f => norm(f.NIF) || 'nombre:'+String(f.Cliente||'').trim().toUpperCase();
  const day = () => new Date().toLocaleDateString('sv-SE');
  const css = ` .annualDoc{color:#193449;font:14px/1.5 system-ui;overflow-wrap:anywhere}
  .annualDoc strong{color:#096357;letter-spacing:2px;font-size:12px}
  .annualDoc h1{font-size:23px;margin:6px 0}
  .annualDoc section{background:#e2f4ee;padding:12px;margin:14px 0;border-left:4px solid #096357;font-weight:600}
  .annualDoc table{border-collapse:collapse;width:100%;font-size:12px;text-align:left;min-width:565px}
  .annualDoc :is(td,th){padding:8px 4px;border-bottom:1px solid #d5e0e1;vertical-align:top;white-space:normal;color:#193449;text-align:left}
  .annualDoc :is(td,th):last-child{text-align:right;white-space:nowrap}
  .annualDoc tr,.annualDoc footer{break-inside:avoid}
  .annualDoc img{width:100%;max-width:490px;display:block;margin:16px auto}
  @page{size:A4;margin:15mm} @media print{.annualDoc .scroll{overflow:visible!important}}`;
  let rows, contact, trackKey, groups;
  const number = x => Number(String(x??'').trim().replace(',','.'));
  const valid = x => x!=null && String(x).trim()!=='' && Number.isFinite(number(x));
  const sum = (list,field) => list.reduce((s,f)=>s+Math.round(number(f[field])*100),0)/100;
  const state = f => String(f.Estado||'Emitida').trim().toLowerCase();
  function clients(){
    groups = new Map();
    for(const f of DB.facturas){
      if((f.Ano||getAno(f.Fecha))!=el('year').value) continue;
      if(!groups.has(key(f))) groups.set(key(f),[]);
      groups.get(key(f)).push(f);
    }
    el('client').replaceChildren();
    for(const [id,[f]] of [...groups].sort((a,b)=>String(a[1][0].Cliente).localeCompare(String(b[1][0].Cliente)))){
      el('client').add(new Option((f.Cliente||'Sin nombre')+' · '+(f.NIF||'Sin NIF'),id));
    }
    select();
  }
  function select(){
    const list = groups.get(el('client').value)||[];
    rows = list.filter(f=>state(f)!=='cancelada').sort((a,b)=>String(a.Fecha).localeCompare(String(b.Fecha)));
    const nif = norm(rows[0]?.NIF);
    contact = nif ? DB.clientes.find(c=>norm(c.NIF)===nif)?.Email : '';
    trackKey = 'fja_cierre_'+el('year').value+'_'+el('client').value;
    el('track').selectedIndex=0;
    try{el('track').value=localStorage.getItem(trackKey)||'Sin enviar'}catch{}
    el('hours').replaceChildren();
    let proposed=0;
    for(const f of rows){
      const parts=parseConcepto(f.Concepto);
      const input=document.createElement('input');
      input.type='number'; input.min=0; input.step='any'; input.style.width='92px';
      if(valid(f.Horas) && number(f.Horas)>0) input.value=number(f.Horas);
      else if(parts.length && parts.every(p=>valid(p.qty)&&number(p.qty)>0)){
        input.value=+parts.reduce((s,p)=>s+number(p.qty),0).toFixed(3);
        proposed++;
        input.dataset.guess='1';
      }
      const label=document.createElement('label');
      label.className='bar';
      label.append(input,document.createTextNode('h · '+f.NoFactura+' · '+parts.map(p=>p.desc).join(' / ')+(input.dataset.guess?' (cantidad propuesta)':'')));
      el('hours').append(label);
    }
    el('issues').textContent=[!nif?'Sin NIF. Verifica que todas las facturas sean del mismo cliente.':'',
      list.length-rows.length+' canceladas excluidas.',proposed?proposed+' con cantidades propuestas como horas. Revisa antes de imprimir.':''].join(' ');
    el('hours').parentElement.open=!!proposed;
    message(); render();
  }
  function render(){
    const year=el('year').value, today=day();
    const inputs=[...el('hours').querySelectorAll('input')];
    const hours=inputs.map(i=>i.value!==''&&i.validity.valid?Number(i.value):null);
    const paid=rows.filter(f=>state(f)==='cobrada');
    const due=rows.filter(f=>state(f)==='emitida');
    const overdue=due.filter(f=>/^\d{4}-\d\d-\d\d$/.test(f.Vencimiento)&&f.Vencimiento<today);
    const blocked=!rows.length||rows.some(f=>!valid(f.Total))||inputs.some(i=>!i.validity.valid);
    for(const id of ['pdf','mail','copy']) el(id).disabled=blocked;
    if(blocked){
      el('report').textContent=rows.length?'Revisa los importes y horas antes de continuar.':'Sin facturas activas en este grupo.';
      return;
    }
    const totalHours=hours.reduce((a,b)=>a+(b||0),0).toLocaleString('es-ES');
    const title=rows[0].Cliente||'Cliente';
    el('report').innerHTML=`<style>${css}</style><div class="annualDoc">
    <strong>GESTOS SALVADORES · ${esc(year)}</strong>
    <h1>${esc(title)}</h1>Resumen de colaboración · Actualizado el ${fmtDate(today)}
    <section>${rows.length} facturas &nbsp; · &nbsp; ${hours.every(h=>h===null)?'Horas sin confirmar':totalHours+' h'+(hours.includes(null)?' (parcial)':'')} &nbsp; · &nbsp; Neto ${eur(sum(rows,'Total'))}</section>
    <div class="scroll" style="overflow:auto"><table><thead><tr><th>Factura</th><th>Emisión</th><th>Curso / servicio</th><th>Horas</th><th>Estado</th><th>Neto</th></tr></thead><tbody>
    ${rows.map((f,i)=>`<tr><td>${esc(f.NoFactura)}</td><td>${esc(fmtDate(f.Fecha))}</td><td>${parseConcepto(f.Concepto).map(p=>esc(p.desc)).join('<br>')||'—'}</td><td>${hours[i]??'—'}</td><td>${paid.includes(f)?'Cobrada':overdue.includes(f)?'Vencida':due.includes(f)?(f.Vencimiento?'En plazo':'Sin vencimiento'):'Por revisar'}</td><td>${eur(number(f.Total))}</td></tr>`).join('')}
    </tbody></table></div>
    <footer><p>Base ${rows.every(f=>valid(f.BaseImponible))?eur(sum(rows,'BaseImponible')):'—'} · Retenciones ${eur(rows.reduce((s,f)=>s+Math.round(Math.abs(number(f.RetencionEUR||0))*100),0)/100)}</p>
    <p>Cobrado ${eur(sum(paid,'Total'))} · Pendiente ${eur(sum(due,'Total'))} · Del pendiente, vencido ${eur(sum(overdue,'Total'))}</p>
    ${paid.length+due.length!==rows.length?'Hay estados por revisar fuera de los subtotales de cobro.':''}
    <p>Gracias por confiar en Gestos Salvadores. Si encontráis alguna diferencia, os agradeceré que me lo comuniquéis.</p>
    ${el('festive').checked?'<img src="./navidad.jpg" alt="¡Feliz Navidad! Gestos Salvadores">':''}</footer></div>`;
  }
  function message(){
    el('body').value='Hola,\n\nGracias por contar conmigo durante '+el('year').value+'. Adjunto el resumen de las formaciones y facturas para que podáis contrastarlo con vuestros registros. Si falta algún servicio, hay alguna diferencia o necesitáis copia de una factura, escribidme y lo revisamos. Si todo coincide, no hace falta responder.\n\n'+(el('festive').checked?'Os deseo unas felices fiestas y un feliz '+(+el('year').value+1)+'.\n\n':'')+'Un saludo,\n'+(EMISOR?.nombre ? EMISOR.nombre+'\n' : '')+'Gestos Salvadores';
  }
  el('pdf').onclick=()=>{
    if(el('hours').querySelector('[data-guess]')&&!confirm('¿Has revisado las cantidades propuestas como horas?'))return;
    const w=window.open('','_blank');
    if(!w)return alert('Permite ventanas emergentes para imprimir.');
    w.document.title='Resumen '+el('year').value+' '+rows[0].Cliente;
    const copy=el('report').cloneNode(true);
    const img=copy.querySelector('img');
    if(img){
      const src=el("report").querySelector("img");
      if(!src.naturalWidth){w.close();alert("Espera a que se cargue la tarjeta.");return}
      const canvas=document.createElement("canvas");
      canvas.width=src.naturalWidth;canvas.height=src.naturalHeight;
      canvas.getContext("2d").drawImage(src,0,0);
      img.src=canvas.toDataURL("image/jpeg",0.9);
    }
    w.document.body.append(copy);
    if(img) {
      if(img.complete && img.naturalWidth) w.print();
      else {
        img.onload=()=>w.print();
        img.onerror=()=>w.alert('No se pudo cargar la tarjeta.');
      }
    }
    else w.print();
  };
  el('mail').onclick=()=>{
    const email=/^[\w.+-]+@[\w.-]+\.[a-z]+$/i.test(contact||'')?contact:'';
    location.href='mailto:'+encodeURIComponent(email)+'?subject='+encodeURIComponent('Resumen de colaboración '+el('year').value+' · Gestos Salvadores')+'&body='+encodeURIComponent(el('body').value);
  };
  el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(el('body').value)}catch{el('body').select();document.execCommand('copy')}};
  el('track').onchange=()=>{try{localStorage.setItem(trackKey,el('track').value)}catch{alert('No se pudo guardar el seguimiento.')}};
  el('festive').onchange=()=>{message();render()};
  el('hours').oninput=render;
  el('year').onchange=clients;
  el('client').onchange=select;
  el('exit').onclick=()=>panel.close();
  document.getElementById('annualOpen').onclick=()=>{
    el('year').replaceChildren(...getYears().map(y=>new Option(y,y)));
    el('year').value=informeYear;
    el('festive').checked=new Date().getMonth()===11;
    clients();panel.showModal();panel.scrollTop=0;
  };
})();
