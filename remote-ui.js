(async function(){
  'use strict';
  const status=document.getElementById('status'),nav=document.getElementById('sections'),controls=document.getElementById('controls');
  const api=window.schwungRemote, widgets=new Map(), pending=new Map();
  let schema,sections=[],active=0,renderId=0;
  try{schema=await (await fetch('./remote-ui-schema.json')).json();}
  catch(_){status.textContent='Unable to load parameter definitions';return;}
  document.getElementById('title').textContent=schema.title;
  document.body.dataset.theme=schema.theme||'gem';
  const modId=document.getElementById('module-id');
  if(modId)modId.textContent=(api&&api.component)||schema.title;
  for(const [id,level] of Object.entries(schema.levels)){
    const params=(level.params||[]).filter(p=>p.key);
    for(let i=0;i<params.length;i+=8)sections.push({name:(level.label||id)+(params.length>8?' · '+(Math.floor(i/8)+1):''),params:params.slice(i,i+8)});
  }
  const fullKey=k=>(api?.component||'synth')+':'+k;
  function decode(p,v){
    if(v===null||v===undefined||v==='')return null;
    if(p.type==='enum'){
      const named=p.options.indexOf(String(v));if(named>=0)return named;
      const n=Number(v);return Number.isFinite(n)?Math.max(0,Math.min(p.options.length-1,Math.round(n))):null;
    }
    const n=Number(v);return Number.isFinite(n)?n:null;
  }
  function send(p,v){
    pending.set(p.key,{v,until:Date.now()+900});
    const encoded=p.type==='enum'&&schema.enumEncoding==='name'?p.options[v]:v;
    api?.setParam(fullKey(p.key),String(encoded));
  }
  function update(key,v,force=false){
    const w=widgets.get(key);if(!w)return;
    const n=decode(w.p,v);if(n===null)return;
    const q=pending.get(key);
    if(q&&!force){if(n===q.v)pending.delete(key);else if(Date.now()<q.until)return;else pending.delete(key);}
    w.input.value=String(n);w.out.textContent=w.p.type==='enum'?w.p.options[n]:String(n);
  }
  function render(){
    renderId++;const id=renderId;widgets.clear();controls.replaceChildren();nav.replaceChildren();
    sections.forEach((section,i)=>{
      const b=document.createElement('button');b.type='button';b.textContent=section.name;b.setAttribute('aria-selected',String(i===active));
      b.onclick=()=>{active=i;render();};nav.append(b);
    });
    const section=sections[active];if(!section)return;
    document.getElementById('section-title').textContent=section.name;
    for(const p of section.params){
      const card=document.createElement('div');card.className='control';
      const label=document.createElement('label'),input=document.createElement(p.type==='enum'?'select':'input'),out=document.createElement('output');
      input.id='param-'+p.key;label.htmlFor=input.id;label.textContent=p.name||p.label||p.key;out.textContent='—';
      if(p.type==='enum'){
        p.options.forEach((name,i)=>{const o=document.createElement('option');o.value=i;o.textContent=name;input.append(o);});
      }else{
        input.type='range';input.min=p.min??0;input.max=p.max??1;input.step=p.step??(p.type==='int'?1:.01);
      }
      input.disabled=!api||(schema.readOnly||[]).includes(p.key)||p.readOnly||p.readonly;
      input.addEventListener('input',()=>{
        const n=Number(input.value);out.textContent=p.type==='enum'?p.options[n]:String(n);send(p,n);
      });
      card.append(label,out,input);controls.append(card);widgets.set(p.key,{p,input,out});
      if(api)Promise.resolve(api.getParam(fullKey(p.key))).then(v=>{if(id===renderId)update(p.key,v);}).catch(()=>{});
    }
  }
  render();
  if(!api){status.textContent='Open in Schwung to control this module';return;}
  api.onParamChange(params=>{
    for(const [key,v] of Object.entries(params||{})){
      const prefix=fullKey('');if(key.startsWith(prefix))update(key.slice(prefix.length),v);
    }
  });
  status.textContent='Bridge open · '+(api.component||schema.title);
})();
