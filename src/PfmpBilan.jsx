import React,{useEffect,useMemo,useState} from 'react'
import * as XLSX from 'xlsx'
import {supabase} from './supabase'
import {recoveryTotals} from './pfmpFollowupMath'

// Bilan administratif PFMP : tableau express pour la classe + fiche détaillée pour l'élève sélectionné.
// Les absences sont gérées en totaux (justifiées / non justifiées / en attente), stockés dans pp_pfmp_admin.documents.absences.

const DOCS=['Convention signée','Attestation de PFMP reçue','Fiche de suivi du tuteur reçue']
const ATTESTATION=DOCS[1]
const SITU=[['complete','✓','Complète'],['partial','⚠','Incomplète'],['interrupted','⏸','Interrompue'],['none','✗','Non réalisée']]
const INTERRUPTED=['company','student','other']
const INTERRUPT_REASON={company:'Par l’entreprise',student:'Par l’élève',other:'Autre motif'}
const SITUATION_LABEL={pending:'À faire',complete:'Complète',partial:'Incomplète',company:'Interrompue par l’entreprise',student:'Interrompue par l’élève',other:'Interrompue (autre motif)',none:'Non réalisée'}
const REC_STATUS={draft:'À programmer',validated:'Programmé',done:'Fait'}
const REC_LEGACY={proposed:'Proposée',partial:'Partiellement effectuée',refused:'Refusée',cancelled:'Annulée'}

const n=v=>Number(v)||0
const present=v=>v!==null&&v!==''&&v!==undefined
const round=v=>Math.round(v*1000)/1000
const frDate=v=>{if(!v)return '';const [y,m,d]=String(v).slice(0,10).split('-');return d?`${d}/${m}/${y}`:String(v)}
const situKey=s=>INTERRUPTED.includes(s)?'interrupted':s
const blankAdmin=()=>({company:'',tutor_name:'',situation:'pending',interruption_date:'',reason:'',planned_days:'',worked_days:'',required_recovery_days:'',waived_days:0,waiver_reference:'',late_count:0,documents:{},notes:'',closed:false})

export function absenceTotals(admin,rows=[]){
 const a=admin?.documents?.absences
 if(a&&typeof a==='object')return {justified:n(a.justified),unjustified:n(a.unjustified),waiting:n(a.waiting)}
 const s=st=>round(rows.filter(r=>r.status===st).reduce((t,r)=>t+n(r.equivalent_days),0))
 return {justified:s('justified'),unjustified:s('unjustified'),waiting:s('waiting')}
}
const absSum=t=>round(t.justified+t.unjustified+t.waiting)

export function bilanStatus(admin,absRows,recRows){
 if(!admin?.id||admin.situation==='pending')return {tone:'muted',label:'À faire',missing:[]}
 const abs=absenceTotals(admin,absRows),t=recoveryTotals(admin,recRows),missing=[]
 if(admin.situation!=='none'&&!admin.documents?.[ATTESTATION])missing.push('attestation')
 if(abs.waiting>0)missing.push(`${abs.waiting} j sans justificatif`)
 if(t.remaining>0)missing.push(`${t.remaining} j à rattraper`)
 if(admin.situation==='none')return {tone:'bad',label:'Non réalisée',missing}
 return missing.length?{tone:'warn',label:'À régulariser',missing}:{tone:'good',label:'Bilan complet',missing}
}

// Construit la ligne à enregistrer : les jours effectués sont calculés, jamais ressaisis.
function buildRow(form,planned){
 const p=present(form.planned_days)?n(form.planned_days):planned
 const abs=form.documents?.absences||{justified:0,unjustified:0,waiting:0}
 let worked
 if(form.situation==='complete')worked=p
 else if(form.situation==='none')worked=0
 else if(INTERRUPTED.includes(form.situation))worked=present(form.worked_days)?n(form.worked_days):Math.max(0,p-absSum(abs))
 else if(form.situation==='partial')worked=Math.max(0,round(p-absSum(abs)))
 else worked=present(form.worked_days)?n(form.worked_days):null
 const documents={...(form.documents||{})}
 if(form.situation==='complete')documents.absences={justified:0,unjustified:0,waiting:0}
 return {...form,planned_days:present(p)?p:null,worked_days:worked,documents}
}

export default function PfmpBilan({klass,students,period,periodId,data,setData,studentId,selectStudent:pick,readOnly,debriefs,notify,setDirty,plannedSuggestion}){
 const selectStudent=(id,scroll)=>{pick(id);if(scroll)setTimeout(()=>document.getElementById('pb-detail')?.scrollIntoView({behavior:'smooth',block:'start'}),80)}
 const [busyRow,setBusyRow]=useState(''),[filter,setFilter]=useState(''),[form,setForm]=useState(blankAdmin()),[saving,setSaving]=useState(false)
 const [recOpen,setRecOpen]=useState(false),[rec,setRec]=useState(null),[overrideRec,setOverrideRec]=useState(false)
 const adminOf=id=>data.admin.find(r=>r.student_id===id)
 const rowsOf=(kind,id)=>data[kind].filter(r=>r.student_id===id)
 const student=students.find(s=>s.id===studentId)

 const base=id=>({class_id:klass.id,student_id:id,pfmp_period_id:periodId})
 function clean(row){const r={...row};delete r.id;delete r.created_at;delete r.created_by
  for(const k of ['interruption_date'])if(!r[k])r[k]=null
  for(const k of ['planned_days','worked_days','required_recovery_days','waived_days','late_count'])r[k]=present(r[k])?Number(r[k]):(k==='waived_days'||k==='late_count'?0:null)
  return r}
 async function writeAdmin(id,row){
  const existing=adminOf(id),payload=clean({...row,...base(id)})
  const res=existing?await supabase.from('pp_pfmp_admin').update(payload).eq('id',existing.id).select('*').single():await supabase.from('pp_pfmp_admin').insert(payload).select('*').single()
  if(res.error)throw res.error
  setData(old=>({...old,admin:[res.data,...old.admin.filter(r=>r.id!==res.data.id)]}))
  return res.data
 }
 function defaultsFor(id){const d=debriefs.find(x=>x.student_id===id&&x.pfmp_period_id===periodId);return {...blankAdmin(),company:d?.company||'',tutor_name:d?.tutor_name||''}}
 function withClosed(row,id){const st=bilanStatus({...row,id:'x'},rowsOf('absence',id),rowsOf('recovery',id));return {...row,closed:st.tone==='good'}}

 // Actions rapides du tableau
 async function quickSituation(id,key){
  if(readOnly)return
  const current={...defaultsFor(id),...(adminOf(id)||{})}
  const situation=key==='interrupted'?(INTERRUPTED.includes(current.situation)?current.situation:'other'):key
  current.documents={...(current.documents||{}),absences:absenceTotals(current,rowsOf('absence',id))}
  setBusyRow(id)
  try{
   let row=buildRow({...current,situation},plannedSuggestion)
   row=withClosed(row,id)
   await writeAdmin(id,row)
   if(key==='partial'||key==='interrupted'){selectStudent(id,true);notify('Complétez la fiche détaillée ci-dessous.')}
  }catch(e){notify('Enregistrement refusé : '+e.message,'error')}finally{setBusyRow('')}
 }
 async function quickAttestation(id){
  if(readOnly)return
  const current=adminOf(id);if(!current){notify('Indiquez d’abord si la PFMP est complète.','error');return}
  setBusyRow(id)
  try{const documents={...current.documents,[ATTESTATION]:!current.documents?.[ATTESTATION]};await writeAdmin(id,withClosed({...current,documents},id))}
  catch(e){notify('Enregistrement refusé : '+e.message,'error')}finally{setBusyRow('')}
 }
 async function markAllComplete(){
  const todo=students.filter(s=>!adminOf(s.id)||adminOf(s.id).situation==='pending')
  if(!todo.length||!confirm(`Marquer ${todo.length} élève(s) « PFMP complète » (${plannedSuggestion??'?'} jours, sans absence) ? Vous pourrez corriger chaque élève ensuite.`))return
  setBusyRow('all')
  let ok=0
  try{for(const s of todo){await writeAdmin(s.id,withClosed(buildRow({...defaultsFor(s.id),...(adminOf(s.id)||{}),situation:'complete'},plannedSuggestion),s.id));ok++}notify(`${ok} élève(s) marqué(s) PFMP complète.`)}
  catch(e){notify(`${ok} enregistré(s), puis erreur : `+e.message,'error')}finally{setBusyRow('')}
 }

 // Fiche détaillée de l'élève sélectionné
 useEffect(()=>{const saved=adminOf(studentId)
  const f=saved?{...blankAdmin(),...saved,documents:{...(saved.documents||{})}}:defaultsFor(studentId)
  if(!present(f.planned_days)&&plannedSuggestion)f.planned_days=plannedSuggestion
  const abs=absenceTotals(f,rowsOf('absence',studentId));f.documents={...f.documents,absences:abs}
  setForm(f);setOverrideRec(present(f.required_recovery_days));setRecOpen(false);setRec(null);setDirty(false)
 },[studentId,periodId,JSON.stringify(adminOf(studentId)||null)])
 const change=(k,v)=>{setDirty(true);setForm(o=>({...o,[k]:v}))}
 const changeAbs=(k,v)=>{setDirty(true);setForm(o=>({...o,documents:{...o.documents,absences:{...o.documents.absences,[k]:v}}}))}
 const changeDoc=(k,v)=>{setDirty(true);setForm(o=>({...o,documents:{...o.documents,[k]:v}}))}
 const preview=useMemo(()=>buildRow({...form,documents:{...form.documents,absences:Object.fromEntries(Object.entries(form.documents.absences||{}).map(([k,v])=>[k,n(v)]))}},plannedSuggestion),[form,plannedSuggestion])
 const recRows=rowsOf('recovery',studentId)
 const totals=recoveryTotals({...preview,required_recovery_days:overrideRec?form.required_recovery_days:null},recRows)
 const formAbs=absenceTotals(preview)
 const formStatus=bilanStatus({...preview,id:form.id||'draft',required_recovery_days:overrideRec?form.required_recovery_days:null},[],recRows)

 function validate(row){
  if(row.situation==='pending')return 'Choisissez la situation de la PFMP.'
  if(!present(row.planned_days)||n(row.planned_days)<=0)return 'Indiquez le nombre de jours prévus.'
  const a=row.documents.absences
  if([a.justified,a.unjustified,a.waiting].some(v=>n(v)<0))return 'Les absences ne peuvent pas être négatives.'
  if(absSum(a)>n(row.planned_days))return 'Le total des absences dépasse les jours prévus.'
  if(n(row.worked_days)>n(row.planned_days))return 'Les jours effectués dépassent les jours prévus.'
  if(n(row.waived_days)>Math.max(0,n(row.planned_days)-n(row.worked_days)))return 'La dispense dépasse les jours manquants.'
  if(n(row.waived_days)>0&&!String(row.waiver_reference||'').trim())return 'Indiquez la référence de la décision de dispense.'
  if(present(row.required_recovery_days)&&n(row.required_recovery_days)>Math.max(0,n(row.planned_days)-n(row.worked_days)-n(row.waived_days)))return 'Les jours à rattraper dépassent les jours manquants.'
  return ''
 }
 async function saveForm(){
  if(readOnly||saving)return
  let row={...preview,required_recovery_days:overrideRec&&present(form.required_recovery_days)?n(form.required_recovery_days):null}
  const err=validate(row);if(err){notify(err,'error');return}
  row=withClosed(row,studentId)
  setSaving(true)
  try{await writeAdmin(studentId,row);setDirty(false);notify('Bilan enregistré.')}catch(e){notify('Enregistrement refusé : '+e.message,'error')}finally{setSaving(false)}
 }

 // Rattrapage simplifié : À programmer / Programmé / Fait
 function openRec(r){setRec(r?{...r}:{start_date:'',end_date:'',company:form.company||'',planned_days:Math.max(0,totals.unplanned??totals.remaining??0),completed_days:0,status:'draft',notes:''});setRecOpen(true)}
 async function saveRec(){
  const r={...rec,planned_days:n(rec.planned_days)}
  if(r.planned_days<=0)return notify('Indiquez le nombre de jours à rattraper.','error')
  if(['validated','done'].includes(r.status)&&(!r.start_date||!r.end_date))return notify('Indiquez les dates du rattrapage.','error')
  if(r.start_date&&r.end_date&&r.end_date<r.start_date)return notify('La date de fin précède la date de début.','error')
  r.completed_days=r.status==='done'?r.planned_days:0
  if(!r.start_date)r.start_date=null;if(!r.end_date)r.end_date=null
  const payload={...r,...base(studentId)};delete payload.id;delete payload.created_at;delete payload.created_by
  setSaving(true)
  try{const res=rec.id?await supabase.from('pp_pfmp_recoveries').update(payload).eq('id',rec.id).select('*').single():await supabase.from('pp_pfmp_recoveries').insert(payload).select('*').single()
   if(res.error)throw res.error
   setData(old=>({...old,recovery:[res.data,...old.recovery.filter(x=>x.id!==res.data.id)]}))
   setRecOpen(false);setRec(null);notify('Rattrapage enregistré.')
   const saved=adminOf(studentId);if(saved){const next=withClosed(saved,studentId);if(next.closed!==saved.closed)await writeAdmin(studentId,next)}
  }catch(e){notify('Enregistrement refusé : '+e.message,'error')}finally{setSaving(false)}
 }

 // Sorties : synthèse Pronote, Excel, fiche PDF
 function synth(s){const a=adminOf(s.id);if(!a||a.situation==='pending')return ''
  const abs=absenceTotals(a,rowsOf('absence',s.id)),t=recoveryTotals(a,rowsOf('recovery',s.id)),st=bilanStatus(a,rowsOf('absence',s.id),rowsOf('recovery',s.id))
  const parts=[`${period?.label||'PFMP'}${a.company?' chez '+a.company:''} : ${SITUATION_LABEL[a.situation].toLowerCase()}, ${a.worked_days??'—'} jour(s) effectué(s) sur ${a.planned_days??'—'}.`]
  if(absSum(abs)>0)parts.push(`Absences : ${abs.justified} j justifiée(s), ${abs.unjustified} j non justifiée(s)${abs.waiting?`, ${abs.waiting} j en attente de justificatif`:''}.`)
  if(t.target>0)parts.push(`Rattrapage : ${t.completed} j effectué(s) sur ${t.target} j${t.remaining>0?`, reste ${t.remaining} j`:''}.`)
  parts.push(st.tone==='good'?'Bilan administratif complet.':st.missing.length?'À régulariser : '+st.missing.join(', ')+'.':'')
  return parts.filter(Boolean).join(' ')}
 async function copySynth(){const text=synth(student);if(!text)return notify('Enregistrez d’abord le bilan.','error');try{await navigator.clipboard.writeText(text);notify('Synthèse copiée : collez-la dans Pronote.')}catch{notify('Copie impossible : sélectionnez le texte manuellement.','error')}}
 function rowFor(s){const a=adminOf(s.id)||blankAdmin(),abs=absenceTotals(a,rowsOf('absence',s.id)),t=recoveryTotals(a,rowsOf('recovery',s.id)),st=bilanStatus(adminOf(s.id),rowsOf('absence',s.id),rowsOf('recovery',s.id))
  return {a,abs,t,st}}
 function exportExcel(){
  const head=['Nom','Prénom','Entreprise','Tuteur','Situation','Jours prévus','Jours effectués','Abs. justifiées','Abs. non justifiées','Abs. en attente','Convention','Attestation','Fiche tuteur','À rattraper','Rattrapés','Reste à rattraper','Statut','À régulariser','Observations','Synthèse Pronote']
  const rows=students.map(s=>{const {a,abs,t,st}=rowFor(s);return [s.last_name,s.first_name,a.company,a.tutor_name,SITUATION_LABEL[a.situation],a.planned_days??'',a.worked_days??'',abs.justified,abs.unjustified,abs.waiting,a.documents?.[DOCS[0]]?'Oui':'Non',a.documents?.[ATTESTATION]?'Oui':'Non',a.documents?.[DOCS[2]]?'Oui':'Non',t.target??'',t.completed,t.remaining??'',st.label,st.missing.join(', '),a.notes,synth(s)]})
  const ws=XLSX.utils.aoa_to_sheet([[`Bilan administratif ${period?.label||'PFMP'} — ${klass.name} (${frDate(period?.start_date)} → ${frDate(period?.end_date)})`],[],head,...rows])
  ws['!cols']=head.map((h,i)=>({wch:i>=17?40:Math.max(10,h.length+2)}))
  ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:8}}]
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Bilan PFMP')
  XLSX.writeFile(wb,`Bilan_${(period?.label||'PFMP').replace(/\s+/g,'_')}_${klass.name.replace(/\s+/g,'_')}.xlsx`)
 }
 function printFiches(list){
  const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))
  const fiche=s=>{const {a,abs,t,st}=rowFor(s);const recs=rowsOf('recovery',s.id)
   return `<section class="fiche"><header><div><h1>Bilan administratif de PFMP</h1><p>${esc(klass.name)} · ${esc(klass.school_year||'')} · ${esc(period?.label||'')} (${frDate(period?.start_date)} → ${frDate(period?.end_date)})</p></div><div class="status ${st.tone}">${esc(st.label)}</div></header>
   <h2>${esc(s.last_name)} ${esc(s.first_name)}</h2>
   <table><tr><th>Entreprise d’accueil</th><td>${esc(a.company)||'—'}</td><th>Tuteur</th><td>${esc(a.tutor_name)||'—'}</td></tr>
   <tr><th>Situation</th><td>${esc(SITUATION_LABEL[a.situation])}${INTERRUPTED.includes(a.situation)&&a.interruption_date?' le '+frDate(a.interruption_date):''}</td><th>Jours effectués</th><td>${a.worked_days??'—'} / ${a.planned_days??'—'}</td></tr>
   ${a.reason?`<tr><th>Motif</th><td colspan="3">${esc(a.reason)}</td></tr>`:''}</table>
   <h3>Absences</h3><table><tr><th>Justifiées</th><th>Non justifiées</th><th>En attente de justificatif</th><th>Total</th></tr><tr><td>${abs.justified} j</td><td>${abs.unjustified} j</td><td>${abs.waiting} j</td><td>${absSum(abs)} j</td></tr></table>
   <h3>Documents</h3><table><tr>${DOCS.map(d=>`<th>${esc(d)}</th>`).join('')}</tr><tr>${DOCS.map(d=>`<td>${a.documents?.[d]?'✓ Oui':'✗ Non'}</td>`).join('')}</tr></table>
   <h3>Rattrapage</h3>${t.target>0?`<table><tr><th>À rattraper</th><th>Effectués</th><th>Reste</th></tr><tr><td>${t.target} j</td><td>${t.completed} j</td><td>${t.remaining??'—'} j</td></tr></table>${recs.length?`<ul>${recs.map(r=>`<li>${frDate(r.start_date)||'—'} → ${frDate(r.end_date)||'—'} · ${esc(r.company)||'Entreprise à préciser'} · ${r.planned_days} j · ${esc(REC_STATUS[r.status]||REC_LEGACY[r.status]||r.status)}</li>`).join('')}</ul>`:''}`:'<p>Aucun rattrapage nécessaire.</p>'}
   ${st.missing.length?`<p class="todo"><b>À régulariser :</b> ${esc(st.missing.join(', '))}</p>`:''}
   ${a.notes?`<h3>Observations</h3><p>${esc(a.notes)}</p>`:''}
   <div class="sign"><div>Le professeur référent</div><div>Le DDFPT</div></div></section>`}
  const html=`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Bilan PFMP ${esc(klass.name)}</title><style>
   @page{size:A4;margin:16mm}body{font-family:Arial,sans-serif;color:#142640;font-size:11pt}.fiche{page-break-after:always}.fiche:last-child{page-break-after:auto}
   header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #FF8A00;padding-bottom:8px}h1{font-size:16pt;margin:0}header p{margin:4px 0 0;color:#475569}
   h2{font-size:15pt;margin:14px 0 8px}h3{font-size:12pt;margin:14px 0 6px;color:#713200}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;font-size:10.5pt}th{background:#fff4e6;width:22%}
   .status{font-weight:bold;padding:6px 12px;border-radius:999px;border:1px solid}.good{color:#166534;border-color:#166534}.warn{color:#92400e;border-color:#92400e}.bad{color:#991b1b;border-color:#991b1b}.muted{color:#475569}
   .todo{background:#fff7ed;border-left:4px solid #FF8A00;padding:8px}.sign{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:28px}.sign div{border-top:1px solid #94a3b8;padding-top:6px;height:60px;color:#475569}
   </style></head><body>${list.map(fiche).join('')}</body></html>`
  const frame=document.createElement('iframe');frame.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(frame);frame.contentDocument.open();frame.contentDocument.write(html);frame.contentDocument.close()
  setTimeout(()=>{frame.contentWindow.focus();frame.contentWindow.print();setTimeout(()=>frame.remove(),2000)},300)
  notify('Fenêtre d’impression ouverte : choisissez « Enregistrer au format PDF ».')
 }

 const all=students.map(s=>({s,...rowFor(s)}))
 const count=tone=>all.filter(x=>x.st.tone===tone).length
 const todoCount=count('muted')
 const shown=all.filter(x=>!filter||(filter==='todo'?x.st.tone==='muted':filter==='warn'?x.st.tone==='warn'||x.st.tone==='bad':x.st.tone==='good'))
 const locked=readOnly||!!busyRow

 return <>
  <section className="pf-card pb-class">
   <div className="pb-class-head">
    <div><h3>Bilan de la classe</h3><p className="pf-hint">Un clic par élève. Les cas particuliers s’ouvrent dans la fiche détaillée.</p></div>
    <div className="pb-counters">
     {[['','Tous',all.length,''],['good','Complets',count('good'),'good'],['warn','À régulariser',count('warn')+count('bad'),'warn'],['todo','À faire',todoCount,'muted']].map(([k,l,c,tone])=><button type="button" key={l} className={'pb-counter pf-pill-'+(tone||'ok')+(filter===k?' active':'')} onClick={()=>setFilter(k)} aria-pressed={filter===k}><strong>{c}</strong><span>{l}</span></button>)}
    </div>
   </div>
   <div className="pb-toolbar">
    {!readOnly&&todoCount>0&&<button type="button" className="btn primary" disabled={locked} onClick={markAllComplete}>{busyRow==='all'?'Enregistrement…':`✓ Marquer « complète » les ${todoCount} élève(s) à faire`}</button>}
    <span className="pb-spacer"/>
    <button type="button" className="btn" onClick={exportExcel}>Export Excel</button>
    <button type="button" className="btn" onClick={()=>printFiches(students.filter(s=>adminOf(s.id)))} disabled={!data.admin.length}>Fiches PDF de la classe</button>
   </div>
   <div className="pf-follow-table pb-table"><table><thead><tr><th>Élève</th><th>PFMP</th><th>Absences</th><th>Attestation</th><th>Statut</th><th></th></tr></thead><tbody>
    {shown.map(({s,a,abs,st})=>{const cur=situKey(a.situation),active=s.id===studentId
     return <tr key={s.id} className={active?'pf-row-active':''}>
      <td><button type="button" className="pf-link" onClick={()=>selectStudent(s.id,true)}>{s.last_name} {s.first_name}</button>{a.company&&<div className="cell-sub">{a.company}</div>}</td>
      <td><div className="pb-seg" role="group" aria-label={'Situation de '+s.first_name}>{SITU.map(([k,icon,label])=><button type="button" key={k} className={'pb-seg-'+k+(cur===k?' on':'')} aria-pressed={cur===k} title={label} disabled={locked} onClick={()=>quickSituation(s.id,k)}><span aria-hidden="true">{icon}</span>{label}</button>)}</div></td>
      <td>{adminOf(s.id)?<button type="button" className="pf-link" onClick={()=>selectStudent(s.id,true)}>{absSum(abs)} j{abs.waiting>0?' ⚠':''}</button>:'—'}</td>
      <td><button type="button" className={'pb-toggle'+(a.documents?.[ATTESTATION]?' on':'')} aria-pressed={!!a.documents?.[ATTESTATION]} disabled={locked||a.situation==='none'||!adminOf(s.id)} onClick={()=>quickAttestation(s.id)}>{a.documents?.[ATTESTATION]?'✓ Reçue':'Non reçue'}</button></td>
      <td><span className={'pf-pill pf-pill-'+st.tone}>{st.label}</span>{st.missing.length>0&&<div className="cell-sub">{st.missing.join(' · ')}</div>}</td>
      <td><button type="button" className="btn small" onClick={()=>selectStudent(s.id,true)}>Fiche</button></td>
     </tr>})}
   </tbody></table>{!shown.length&&<p className="pf-hint">Aucun élève dans cette catégorie.</p>}</div>
  </section>

  {student&&<section className="pf-card pb-detail" id="pb-detail">
   <div className="pf-card-head"><h3>Fiche de {student.first_name} {student.last_name}</h3><span className={'pf-pill pf-pill-'+formStatus.tone}>{form.situation==='pending'?'À faire':formStatus.label}</span></div>
   {form.situation!=='pending'&&formStatus.missing.length>0&&<p className="pb-todo">À régulariser : {formStatus.missing.join(' · ')}</p>}

   <div className="pb-step"><span className="pb-step-num">1</span><div className="pb-step-body">
    <h4>Le stage</h4>
    <div className="pb-seg pb-seg-big" role="group" aria-label="Situation">{SITU.map(([k,icon,label])=><button type="button" key={k} className={'pb-seg-'+k+(situKey(form.situation)===k?' on':'')} aria-pressed={situKey(form.situation)===k} disabled={readOnly} onClick={()=>change('situation',k==='interrupted'?(INTERRUPTED.includes(form.situation)?form.situation:'other'):k)}><span aria-hidden="true">{icon}</span>{label}</button>)}</div>
    <div className="pf-follow-fields">
     <label>Entreprise d’accueil<input value={form.company||''} disabled={readOnly} onChange={e=>change('company',e.target.value)}/></label>
     <label>Tuteur<input value={form.tutor_name||''} disabled={readOnly} onChange={e=>change('tutor_name',e.target.value)}/></label>
     <label>Jours prévus<input type="number" min={0} step="0.5" value={form.planned_days??''} disabled={readOnly} onChange={e=>change('planned_days',e.target.value)}/>{plannedSuggestion&&<small className="pf-hint">{plannedSuggestion} jours ouvrés selon les dates de la période</small>}</label>
    </div>
    {INTERRUPTED.includes(form.situation)&&<div className="pf-follow-fields">
     <label>Interrompue<select value={form.situation} disabled={readOnly} onChange={e=>change('situation',e.target.value)}>{Object.entries(INTERRUPT_REASON).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
     <label>Date d’interruption<input type="date" value={form.interruption_date||''} disabled={readOnly} onChange={e=>change('interruption_date',e.target.value)}/></label>
     <label>Jours effectués avant l’arrêt<input type="number" min={0} step="0.5" value={form.worked_days??''} disabled={readOnly} onChange={e=>change('worked_days',e.target.value)}/></label>
     <label className="pf-follow-wide">Motif<textarea rows={2} value={form.reason||''} disabled={readOnly} onChange={e=>change('reason',e.target.value)}/></label>
    </div>}
   </div></div>

   {['partial',...INTERRUPTED].includes(form.situation)&&<div className="pb-step"><span className="pb-step-num">2</span><div className="pb-step-body">
    <h4>Les absences <small>(en jours, ½ journée = 0,5)</small></h4>
    <div className="pb-abs">
     {[['justified','Justifiées','avec justificatif reçu'],['unjustified','Non justifiées',''],['waiting','En attente','justificatif attendu']].map(([k,l,h])=><label key={k} className={'pb-abs-'+k}><span>{l}</span><input type="number" min={0} step="0.5" value={form.documents.absences?.[k]??0} disabled={readOnly} onChange={e=>changeAbs(k,e.target.value)}/>{h&&<small>{h}</small>}</label>)}
    </div>
    <p className="pb-calc">Jours effectués : <b>{preview.worked_days??'—'}</b> sur {preview.planned_days??'—'} · total absences {absSum(formAbs)} j{form.situation==='partial'?' (calculé automatiquement)':''}</p>
   </div></div>}

   {form.situation!=='pending'&&<div className="pb-step"><span className="pb-step-num">{['partial',...INTERRUPTED].includes(form.situation)?3:2}</span><div className="pb-step-body">
    <h4>Les documents</h4>
    <div className="pf-follow-checks">{DOCS.map(d=><label key={d} className={form.documents?.[d]?'is-on':''}><input type="checkbox" checked={!!form.documents?.[d]} disabled={readOnly} onChange={e=>changeDoc(d,e.target.checked)}/>{d}</label>)}</div>
   </div></div>}

   {form.situation!=='pending'&&form.situation!=='complete'&&<div className="pb-step"><span className="pb-step-num">{['partial',...INTERRUPTED].includes(form.situation)?4:3}</span><div className="pb-step-body">
    <div className="pf-card-head"><h4>Le rattrapage</h4>{!readOnly&&form.id&&<button type="button" className="btn" disabled={saving} onClick={()=>openRec(null)}>+ Programmer un rattrapage</button>}</div>
    <div className="pf-chips"><span>À rattraper : {totals.target??'—'} j</span><span>Faits : {totals.completed} j</span><span className={totals.remaining>0?'warn':''}>Reste : {totals.remaining??'—'} j</span></div>
    {!form.id&&<p className="pf-hint">Enregistrez d’abord le bilan pour programmer un rattrapage.</p>}
    {recRows.map(r=><div className="pf-entry" key={r.id}><div><strong>{r.planned_days} j · {r.company||'Entreprise à préciser'}</strong><small>{REC_STATUS[r.status]||REC_LEGACY[r.status]||r.status}{r.start_date?` · du ${frDate(r.start_date)} au ${frDate(r.end_date)}`:''}</small></div>{!readOnly&&<button type="button" className="btn small" onClick={()=>openRec(r)}>Modifier</button>}</div>)}
    {recOpen&&rec&&<div className="pf-subform">
     <div className="pb-seg" role="group" aria-label="État du rattrapage">{Object.entries(REC_STATUS).map(([k,l])=><button type="button" key={k} className={rec.status===k?'on':''} aria-pressed={rec.status===k} onClick={()=>setRec(o=>({...o,status:k}))}>{l}</button>)}</div>
     <div className="pf-follow-fields">
      <label>Jours<input type="number" min={0} step="0.5" value={rec.planned_days} onChange={e=>setRec(o=>({...o,planned_days:e.target.value}))}/></label>
      <label>Entreprise<input value={rec.company} onChange={e=>setRec(o=>({...o,company:e.target.value}))}/></label>
      {rec.status!=='draft'&&<><label>Du<input type="date" value={rec.start_date||''} onChange={e=>setRec(o=>({...o,start_date:e.target.value}))}/></label><label>Au<input type="date" value={rec.end_date||''} onChange={e=>setRec(o=>({...o,end_date:e.target.value}))}/></label></>}
     </div>
     <div className="pf-actions"><button type="button" className="btn primary" disabled={saving} onClick={saveRec}>Enregistrer le rattrapage</button><button type="button" className="btn" onClick={()=>setRecOpen(false)}>Annuler</button></div>
    </div>}
    <details className="pf-fold-inline"><summary>Ajuster : jours à rattraper, dispense</summary>
     <div className="pf-follow-fields">
      <label className="pf-follow-checkline"><input type="checkbox" checked={overrideRec} disabled={readOnly} onChange={e=>{setOverrideRec(e.target.checked);setDirty(true);if(!e.target.checked)change('required_recovery_days','')}}/><span>Fixer moi-même les jours à rattraper</span></label>
      {overrideRec&&<label>Jours à rattraper<input type="number" min={0} step="0.5" value={form.required_recovery_days??''} disabled={readOnly} onChange={e=>change('required_recovery_days',e.target.value)}/></label>}
      <label>Jours dispensés (décision)<input type="number" min={0} step="0.5" value={form.waived_days??0} disabled={readOnly} onChange={e=>change('waived_days',e.target.value)}/></label>
      {n(form.waived_days)>0&&<label>Référence de la décision<input value={form.waiver_reference||''} disabled={readOnly} onChange={e=>change('waiver_reference',e.target.value)}/></label>}
     </div>
    </details>
   </div></div>}

   {form.situation!=='pending'&&<label className="pb-notes">Observations<textarea rows={2} value={form.notes||''} disabled={readOnly} onChange={e=>change('notes',e.target.value)}/></label>}

   <div className="pf-actions pb-actions">
    {!readOnly&&<button type="button" className="btn primary" disabled={saving||form.situation==='pending'} onClick={saveForm}>{saving?'Enregistrement…':'Enregistrer le bilan'}</button>}
    <button type="button" className="btn" disabled={!adminOf(studentId)} onClick={copySynth}>Copier la synthèse Pronote</button>
    <button type="button" className="btn" disabled={!adminOf(studentId)} onClick={()=>printFiches([student])}>Fiche PDF</button>
   </div>
   {adminOf(studentId)&&<p className="pb-synth"><b>Synthèse Pronote :</b> {synth(student)}</p>}
  </section>}
 </>
}
