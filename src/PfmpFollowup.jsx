import React,{useEffect,useMemo,useRef,useState} from 'react'
import {supabase} from './supabase'
import './PfmpFollowup.css'
import {recoveryTotals} from './pfmpFollowupMath'

const SEARCH={none:'Aucune démarche engagée',search:'Recherche en cours',waiting:'En attente d’une réponse',found:'Entreprise trouvée',signing:'Convention en cours de signature',signed:'Convention signée'}
const SEARCH_TONE={none:'bad',search:'warn',waiting:'warn',found:'ok',signing:'ok',signed:'good'}
const SITUATION={pending:'Bilan à renseigner',complete:'PFMP réalisée intégralement',partial:'PFMP réalisée partiellement',company:'Interrompue par l’entreprise',student:'Interrompue par l’élève',other:'Interrompue pour un autre motif',none:'PFMP non réalisée'}
const SITUATION_TONE={pending:'muted',complete:'good',partial:'warn',company:'bad',student:'bad',other:'bad',none:'bad'}
const RECOVERY={draft:'À proposer',proposed:'Proposée',validated:'Validée',partial:'Partiellement effectuée',done:'Effectuée',refused:'Refusée',cancelled:'Annulée'}
const ABSENCE={justified:'Justifiée',unjustified:'Non justifiée',waiting:'En attente'}
const PROOF={none:'Aucun',medical:'Certificat médical',other:'Autre justificatif'}
const METHODS=['CV','Lettre de motivation','Déplacement en entreprise','Appel téléphonique','Envoi de mails','Candidature en ligne','Mobilisation de son entourage','Relance','Autres démarches']
const DOCS=['Convention signée','Attestation de PFMP reçue','Fiche de suivi du tuteur reçue']
const TABLES={search:'pp_pfmp_search_interviews',admin:'pp_pfmp_admin',absence:'pp_pfmp_absences',recovery:'pp_pfmp_recoveries',contact:'pp_pfmp_contacts'}
const INTERLOCUTORS=Object.fromEntries(['Élève','Famille','Tuteur','DDFPT','CPE','Direction','Autre'].map(x=>[x,x]))
const CHANNELS=Object.fromEntries(['Entretien','Téléphone','Mail','Pronote','Autre'].map(x=>[x,x]))

const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
const n=v=>Number(v)||0
const present=v=>v!==null&&v!==''&&v!==undefined
const round=v=>Math.round(v*1000)/1000
const sum=(list,field)=>round(list.reduce((t,r)=>t+n(r[field]),0))
const list=v=>Array.isArray(v)?v:[]
export const frDate=v=>{if(!v)return '';const [y,m,d]=String(v).slice(0,10).split('-');return d&&m&&y?`${d}/${m}/${y}`:String(v)}
export function workingDays(start,end){
 if(!start||!end||end<start)return null
 let count=0;const d=new Date(start+'T12:00:00'),last=new Date(end+'T12:00:00')
 while(d<=last){const w=d.getDay();if(w!==0&&w!==6)count++;d.setDate(d.getDate()+1)}
 return count
}
const periodText=p=>p?(p.start_date||p.end_date?`${frDate(p.start_date)||'?'} → ${frDate(p.end_date)||'?'}`:'Dates non définies'):''

const blankSearch=()=>({interview_date:today(),started:false,status:'none',methods:[],companies_count:0,results:'',difficulties:'',actions:'',objectives:'',next_date:'',notes:''})
const blankAdmin=()=>({company:'',tutor_name:'',situation:'pending',interruption_date:'',reason:'',planned_days:'',worked_days:'',required_recovery_days:'',waived_days:0,waiver_reference:'',late_count:0,documents:{},notes:'',closed:false})
const blankAbs=()=>({absence_date:'',duration_unit:'day',duration:1,equivalent_days:1,status:'waiting',proof:'none',proof_received:false,notes:''})
const blankRec=()=>({start_date:'',end_date:'',company:'',planned_days:0,completed_days:0,status:'draft',notes:''})
const blankContact=()=>({contact_date:today(),interlocutor:'Élève',channel:'Entretien',reason:'',summary:'',action:'',next_date:''})
const dateFields=['interview_date','next_date','interruption_date','absence_date','start_date','end_date','contact_date']
const numericFields=['companies_count','planned_days','worked_days','required_recovery_days','waived_days','late_count','duration','equivalent_days','completed_days']
function payload(form,base){
 const row={...form,...base};delete row.id;delete row.created_at;delete row.created_by
 for(const k of dateFields)if(k in row&&!row[k])row[k]=null
 for(const k of numericFields)if(k in row)row[k]=present(row[k])?Number(row[k]):null
 return row
}
function field(name,label,type='text',options=null,hint=''){return {name,label,type,options,hint}}
function Fields({items,value,onChange,disabled=false}){
 return <div className="pf-follow-fields">{items.map(f=><label key={f.name} className={f.type==='textarea'?'pf-follow-wide':f.type==='check'?'pf-follow-checkline':''}>{f.type==='check'?<><input type="checkbox" checked={!!value[f.name]} disabled={disabled} onChange={e=>onChange(f.name,e.target.checked)}/><span>{f.label}</span></>:<>{f.label}
 {f.type==='textarea'?<textarea rows={2} value={value[f.name]??''} disabled={disabled} onChange={e=>onChange(f.name,e.target.value)}/>:f.type==='select'?<select value={value[f.name]??''} disabled={disabled} onChange={e=>onChange(f.name,e.target.value)}>{Object.entries(f.options).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select>:<input type={f.type} min={f.type==='number'?0:undefined} step={f.type==='number'?'0.5':undefined} value={value[f.name]??''} disabled={disabled} onChange={e=>onChange(f.name,e.target.value)}/>}</>}
 {f.hint&&<small className="pf-hint">{f.hint}</small>}</label>)}</div>
}
const Pill=({tone='muted',children})=><span className={'pf-pill pf-pill-'+tone}>{children}</span>
const emptyData=()=>({search:[],admin:[],absence:[],recovery:[],contact:[]})

export default function PfmpFollowup({klass,students,periods,debriefs=[],readOnly=false,renderDebrief}){
 const [tab,setTab]=useState('search')
 const [periodId,setPeriodId]=useState(periods[0]?.id||''),[studentId,setStudentId]=useState(students[0]?.id||'')
 const [data,setData]=useState(emptyData),[loadedKey,setLoadedKey]=useState(''),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false)
 const [message,setMessage]=useState(null),[filter,setFilter]=useState(''),[dirty,setDirty]=useState(false)
 const [search,setSearch]=useState(blankSearch),[admin,setAdmin]=useState(blankAdmin),[absence,setAbsence]=useState(blankAbs),[recovery,setRecovery]=useState(blankRec),[contact,setContact]=useState(blankContact)
 const [absenceOpen,setAbsenceOpen]=useState(false),[recoveryOpen,setRecoveryOpen]=useState(false),[contactOpen,setContactOpen]=useState(false),[historyOpen,setHistoryOpen]=useState(false)
 const formRef=useRef(null)
 const key=klass.id+':'+periodId
 const ready=!!periodId&&!!studentId&&!loading&&loadedKey===key
 const disabled=readOnly||busy||!ready
 const period=periods.find(p=>p.id===periodId)
 const student=students.find(s=>s.id===studentId)
 const studentIndex=students.findIndex(s=>s.id===studentId)

 const notify=(text,tone='ok')=>setMessage(text?{text,tone}:null)
 useEffect(()=>{if(message?.tone!=='ok')return;const t=setTimeout(()=>setMessage(null),4000);return()=>clearTimeout(t)},[message])

 useEffect(()=>{setPeriodId(p=>periods.some(x=>x.id===p)?p:periods[0]?.id||'');setStudentId(s=>students.some(x=>x.id===s)?s:students[0]?.id||'')},[klass.id,periods.map(p=>p.id).join('|'),students.map(s=>s.id).join('|')])
 useEffect(()=>{let active=true;setLoading(true);setLoadedKey('');setMessage(null)
  if(!periodId){setLoading(false);return}
  Promise.all(Object.entries(TABLES).map(async ([k,t])=>[k,await supabase.from(t).select('*').eq('class_id',klass.id).eq('pfmp_period_id',periodId).order('created_at',{ascending:false})])).then(results=>{if(!active)return
   const err=results.find(([,r])=>r.error)
   if(err)notify('Chargement impossible : '+err[1].error.message,'error')
   else{setData(Object.fromEntries(results.map(([k,r])=>[k,r.data||[]])));setLoadedKey(key)}
   setLoading(false)})
  return()=>{active=false}},[key])

 const own=useMemo(()=>Object.fromEntries(Object.entries(data).map(([k,rows])=>[k,rows.filter(r=>r.student_id===studentId)])),[data,studentId])
 const lastSearch=own.search[0]
 useEffect(()=>{const saved=own.admin[0];const d=debriefs.find(x=>x.student_id===studentId&&x.pfmp_period_id===periodId)
  setAdmin(saved?{...blankAdmin(),...saved,documents:saved.documents||{}}:{...blankAdmin(),company:d?.company||'',tutor_name:d?.tutor_name||''})
  // Le nouvel entretien reprend la situation du précédent : on ne ressaisit que ce qui a changé.
  const prev=own.search[0]
  setSearch(prev?{...blankSearch(),status:prev.status||'none',companies_count:prev.companies_count||0,methods:list(prev.methods)}:blankSearch())
  setAbsence(blankAbs());setRecovery(blankRec());setContact(blankContact())
  setAbsenceOpen(false);setRecoveryOpen(false);setContactOpen(false);setHistoryOpen(false);setDirty(false)},[studentId,periodId,loadedKey])

 const totals=recoveryTotals(admin,own.recovery)
 const absTotal=sum(own.absence,'equivalent_days')
 const countAbs=s=>sum(own.absence.filter(a=>a.status===s),'equivalent_days')
 const track=setter=>(k,v)=>{setDirty(true);setter(old=>({...old,[k]:v}))}
 const plannedSuggestion=workingDays(period?.start_date,period?.end_date)

 function validation(kind,f){
  if(numericFields.some(k=>k in f&&present(f[k])&&(!Number.isFinite(Number(f[k]))||Number(f[k])<0)))return 'Vérifiez les nombres saisis (valeurs positives uniquement).'
  if(kind==='search'&&(!f.interview_date||!Number.isInteger(n(f.companies_count))))return 'La date de l’entretien et un nombre entier d’entreprises sont requis.'
  if(kind==='admin'){
   const needsDays=f.situation!=='pending'
   if(needsDays&&(!present(f.planned_days)||!present(f.worked_days)))return 'Pour cette situation, indiquez les jours prévus et les jours effectués.'
   if(present(f.planned_days)&&present(f.worked_days)&&n(f.worked_days)>n(f.planned_days))return 'Les jours effectués dépassent les jours prévus.'
   if(n(f.waived_days)>Math.max(0,n(f.planned_days)-n(f.worked_days))||n(f.waived_days)>0&&!String(f.waiver_reference||'').trim())return 'Vérifiez la dispense : elle ne peut pas dépasser les jours manquants et doit avoir une référence.'
   if(present(f.required_recovery_days)&&n(f.required_recovery_days)>Math.max(0,n(f.planned_days)-n(f.worked_days)-n(f.waived_days)))return 'Le rattrapage validé dépasse les jours manquants.'
   if(totals.missing!==null&&absTotal>totals.missing)return `Les absences saisies (${absTotal} j) dépassent les jours non effectués (${totals.missing} j).`
   if(f.closed){
    const why=[]
    if(totals.remaining===null||totals.remaining>0)why.push('rattrapage non soldé')
    if(!f.documents?.[DOCS[1]])why.push('attestation non reçue')
    if(countAbs('waiting')>0)why.push('justificatifs d’absence en attente')
    if(why.length)return 'Clôture impossible : '+why.join(', ')+'.'
   }
  }
  if(kind==='absence'){
   if(!f.absence_date||n(f.duration)<=0||n(f.equivalent_days)<=0||n(f.equivalent_days)>1)return 'Indiquez la date, la durée et un équivalent jour compris entre 0 et 1.'
   if(f.proof_received&&f.proof==='none')return 'Sélectionnez le type de justificatif reçu.'
   if(period?.start_date&&f.absence_date<period.start_date||period?.end_date&&f.absence_date>period.end_date)return `Cette date est en dehors de la période (${periodText(period)}).`
   const same=own.absence.filter(a=>a.id!==f.id&&a.absence_date===f.absence_date)
   if(sum(same,'equivalent_days')+n(f.equivalent_days)>1.00001)return 'Plus d’une journée d’absence serait enregistrée à cette date.'
  }
  if(kind==='recovery'){
   if(f.start_date&&f.end_date&&f.end_date<f.start_date)return 'La date de fin du rattrapage précède la date de début.'
   const active=['proposed','validated','partial','done']
   if(active.includes(f.status)&&(!f.start_date||!f.end_date||n(f.planned_days)<=0))return 'Indiquez les dates et le nombre de jours prévus.'
   if(n(f.completed_days)>n(f.planned_days)||f.status==='done'&&n(f.completed_days)!==n(f.planned_days)||f.status==='partial'&&!(n(f.completed_days)>0&&n(f.completed_days)<n(f.planned_days))||!['partial','done'].includes(f.status)&&n(f.completed_days)>0)return 'Vérifiez les jours réellement effectués par rapport au statut.'
   if(active.includes(f.status)&&own.recovery.some(r=>r.id!==f.id&&active.includes(r.status)&&r.start_date&&r.end_date&&r.start_date<=f.end_date&&r.end_date>=f.start_date))return 'Cette période chevauche une autre période de rattrapage.'
  }
  if(kind==='contact'&&(!f.contact_date||!String(f.summary||'').trim()))return 'La date et le compte rendu du contact sont requis.'
  return ''
 }
 async function save(kind,f){if(disabled)return
  const error=validation(kind,f);if(error){notify(error,'error');return}
  setBusy(true);setMessage(null)
  try{
   const base={class_id:klass.id,student_id:studentId,pfmp_period_id:periodId}
   const source=kind==='search'?{...f,started:f.status!=='none'}:f
   const row=payload(source,base)
   const result=f.id?await supabase.from(TABLES[kind]).update(row).eq('id',f.id).select('*').single():await supabase.from(TABLES[kind]).insert(row).select('*').single()
   if(result.error)throw result.error
   const saved=result.data
   setData(old=>({...old,[kind]:[saved,...old[kind].filter(r=>r.id!==saved.id)]}))
   if(kind==='admin'){setAdmin({...blankAdmin(),...saved,documents:saved.documents||{}});setDirty(false)}
   if(kind==='search'){setSearch({...blankSearch(),status:saved.status,companies_count:saved.companies_count||0,methods:list(saved.methods)});setDirty(false)}
   if(kind==='absence'){setAbsence(blankAbs());setAbsenceOpen(false)}
   if(kind==='recovery'){setRecovery(blankRec());setRecoveryOpen(false)}
   if(kind==='contact'){setContact(blankContact());setContactOpen(false)}
   notify({search:'Entretien enregistré.',admin:'Bilan enregistré.',absence:'Absence enregistrée.',recovery:'Période de rattrapage enregistrée.',contact:'Contact enregistré.'}[kind])
  }catch(e){notify('Enregistrement refusé : '+e.message,'error')}finally{setBusy(false)}
 }

 function guard(){return !dirty||readOnly||confirm('Des informations saisies pour cet élève ne sont pas enregistrées. Continuer sans enregistrer ?')}
 function selectStudent(id,scroll=false){if(id===studentId){if(scroll)formRef.current?.scrollIntoView({behavior:'smooth',block:'start'});return}if(!guard())return;setStudentId(id);if(scroll)setTimeout(()=>formRef.current?.scrollIntoView({behavior:'smooth',block:'start'}),50)}
 function selectPeriod(id){if(id===periodId||!guard())return;setPeriodId(id)}
 const jumpStudent=offset=>{const next=students[studentIndex+offset];if(next)selectStudent(next.id)}
 function switchTab(next){setTab(next);setFilter('')}

 function summary(s){const a=data.admin.find(r=>r.student_id===s.id)||blankAdmin(),r=data.recovery.filter(x=>x.student_id===s.id),t=recoveryTotals(a,r),abs=data.absence.filter(x=>x.student_id===s.id)
  return {a,t,aj:sum(abs.filter(x=>x.status==='justified'),'equivalent_days'),anj:sum(abs.filter(x=>x.status==='unjustified'),'equivalent_days'),waiting:sum(abs.filter(x=>x.status==='waiting'),'equivalent_days'),search:data.search.find(x=>x.student_id===s.id),debrief:debriefs.find(d=>d.student_id===s.id&&d.pfmp_period_id===periodId)}}
 const summaries=useMemo(()=>Object.fromEntries(students.map(s=>[s.id,summary(s)])),[data,students,debriefs,periodId])
 const filters=tab==='search'?{untracked:'Non renseigné',...SEARCH}:{...SITUATION,missing:'Rattrapage restant',attestation:'Attestation manquante',waiting:'Justificatifs en attente'}
 const shown=students.filter(s=>{const x=summaries[s.id];if(!filter)return true
  if(tab==='search')return (x.search?.status||'untracked')===filter
  return filter==='missing'?x.t.remaining>0:filter==='attestation'?!x.a.documents?.[DOCS[1]]:filter==='waiting'?x.waiting>0:x.a.situation===filter})

 const counters=useMemo(()=>{const all=Object.values(summaries)
  return {
   search:`${all.filter(x=>['found','signing','signed'].includes(x.search?.status)).length}/${students.length} avec entreprise`,
   admin:`${all.filter(x=>x.a.id&&x.a.situation!=='pending').length}/${students.length} bilans faits`,
   debrief:`${all.filter(x=>x.debrief).length}/${students.length} débriefs faits`}},[summaries,students.length])

 function csv(){
  const columns=tab==='search'?['Nom','Prénom','Statut','Entreprises contactées','Dernier entretien','Objectifs','Prochain entretien']:['Nom','Prénom','Situation','Entreprise','Prévus','Effectués','AJ','ANJ','En attente','Rattrapés','Restant à rattraper','Attestation']
  const rows=shown.map(s=>{const x=summaries[s.id]
   return tab==='search'?[s.last_name,s.first_name,SEARCH[x.search?.status]||'Non renseigné',x.search?.companies_count,frDate(x.search?.interview_date),x.search?.objectives,frDate(x.search?.next_date)]:[s.last_name,s.first_name,SITUATION[x.a.situation],x.a.company,x.a.planned_days,x.a.worked_days,x.aj,x.anj,x.waiting,x.t.completed,x.t.remaining,x.a.documents?.[DOCS[1]]?'Reçue':'Non reçue']})
  const esc=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
  const url=URL.createObjectURL(new Blob(['﻿'+[columns,...rows].map(r=>r.map(esc).join(';')).join('\n')],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a');a.href=url;a.download=`PFMP_${tab==='search'?'recherches':'bilan'}_${(klass.name||'classe').replace(/\s+/g,'_')}_${(period?.label||'').replace(/\s+/g,'_')}.csv`;a.click();URL.revokeObjectURL(url)
 }

 const synthSearch=lastSearch?`Entretien du ${frDate(lastSearch.interview_date)} : ${SEARCH[lastSearch.status]}. Entreprises contactées : ${lastSearch.companies_count??0}. Démarches : ${list(lastSearch.methods).join(', ')||'—'}. Résultats : ${lastSearch.results||'—'}. Difficultés : ${lastSearch.difficulties||'—'}. Actions prévues : ${lastSearch.actions||'—'}. Objectif : ${lastSearch.objectives||'—'}.`:''
 const savedAdmin=own.admin[0]
 const synthAdmin=savedAdmin?`${SITUATION[savedAdmin.situation]} : ${savedAdmin.worked_days??'—'} jour(s) effectué(s) sur ${savedAdmin.planned_days??'—'} prévu(s). Absences justifiées : ${countAbs('justified')} j, non justifiées : ${countAbs('unjustified')} j, en attente : ${countAbs('waiting')} j. Rattrapages effectués : ${recoveryTotals(savedAdmin,own.recovery).completed} j. Reste à rattraper : ${recoveryTotals(savedAdmin,own.recovery).remaining??'non renseigné'} j.`:''
 const [draftSummary,setDraftSummary]=useState('')
 useEffect(()=>setDraftSummary(tab==='search'?synthSearch:synthAdmin),[tab,synthSearch,synthAdmin])

 const adminChange=(k,v)=>{setDirty(true);setAdmin(old=>{const next={...old,[k]:v}
  if(k==='situation'&&v==='none')next.worked_days=0
  if((k==='situation'&&v==='complete'||k==='planned_days'&&old.situation==='complete')&&present(next.planned_days))next.worked_days=next.planned_days
  if(k==='situation'&&v==='complete'&&!present(next.planned_days)&&plannedSuggestion){next.planned_days=plannedSuggestion;next.worked_days=plannedSuggestion}
  return next})}
 const absenceChange=(k,v)=>setAbsence(old=>{const next={...old,[k]:v};if(k==='duration_unit'){next.duration=1;next.equivalent_days=v==='day'?1:v==='half'?0.5:''}if(k==='proof'&&v==='none')next.proof_received=false;return next})
 const recoveryChange=(k,v)=>setRecovery(old=>{const next={...old,[k]:v};if(next.status==='done')next.completed_days=next.planned_days;else if(!['partial','done'].includes(next.status))next.completed_days=0;return next})
 const openAbsence=()=>{setAbsence(blankAbs());setAbsenceOpen(true)}
 const openRecovery=()=>{setRecovery({...blankRec(),status:'proposed',company:admin.company||'',planned_days:totals.remaining===null?0:Math.min(totals.remaining,totals.unplanned??totals.remaining)});setRecoveryOpen(true)}
 const saveBtn=(kind,f,label)=><button type="button" className="btn primary" disabled={disabled} onClick={()=>save(kind,f)}>{busy?'Enregistrement…':label}</button>
 const cur=summaries[studentId]

 const tabs=[['search','1','Recherche de stage',counters.search],['admin','2','Bilan administratif',counters.admin],['debrief','3','Débrief & compétences',counters.debrief]]

 const overviewRows=shown.map(s=>{const x=summaries[s.id];const active=s.id===studentId
  return <tr key={s.id} className={active?'pf-row-active':''}><td><button type="button" className="pf-link" disabled={busy} onClick={()=>selectStudent(s.id,true)}>{s.last_name} {s.first_name}</button></td>
   {tab==='search'?<><td><Pill tone={x.search?SEARCH_TONE[x.search.status]:'muted'}>{SEARCH[x.search?.status]||'Non renseigné'}</Pill></td><td>{x.search?.companies_count??'—'}</td><td>{frDate(x.search?.interview_date)||'—'}</td><td>{frDate(x.search?.next_date)||'—'}</td></>
   :<><td><Pill tone={SITUATION_TONE[x.a.situation]}>{SITUATION[x.a.situation]}</Pill></td><td>{x.a.planned_days??'—'}</td><td>{x.a.worked_days??'—'}</td><td>{x.aj}</td><td>{x.anj}</td><td className={x.t.remaining>0?'pf-alert-text':''}>{x.t.remaining??'—'}</td><td>{x.a.documents?.[DOCS[1]]?'✓':'—'}</td></>}</tr>})

 const overview=<details className="pf-card pf-overview"><summary>Vue d’ensemble de la classe · {students.length} élève(s) — cliquez sur un nom pour l’ouvrir</summary>
  <div className="pf-overview-tools"><label>Filtrer<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Tous les élèves</option>{Object.entries(filters).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label><button type="button" className="btn" onClick={csv}>Exporter (Excel / CSV)</button></div>
  <div className="pf-follow-table"><table><thead><tr><th>Élève</th>{tab==='search'?<><th>Situation</th><th>Entreprises</th><th>Dernier entretien</th><th>Prochain point</th></>:<><th>Situation</th><th>Prévus</th><th>Faits</th><th>AJ</th><th>ANJ</th><th>À rattraper</th><th>Attestation</th></>}</tr></thead><tbody>{overviewRows}</tbody></table>{!shown.length&&<p className="pf-hint">Aucun élève ne correspond à ce filtre.</p>}</div>
 </details>

 const contacts=<details className="pf-card pf-fold"><summary>Contacts et relances ({own.contact.length})</summary>
  {own.contact.map(c=><details key={c.id} className="pf-history"><summary>{frDate(c.contact_date)} — {c.interlocutor} · {c.channel}{c.reason?' · '+c.reason:''}</summary><p>{c.summary}</p>{c.action&&<p><b>Action :</b> {c.action}</p>}<p><b>Relance :</b> {frDate(c.next_date)||'—'}</p></details>)}
  {!readOnly&&<button type="button" className="btn" disabled={disabled} onClick={()=>setContactOpen(v=>!v)}>{contactOpen?'Masquer le formulaire':'+ Ajouter un contact'}</button>}
  {contactOpen&&<div className="pf-subform"><Fields items={[field('contact_date','Date du contact','date'),field('interlocutor','Interlocuteur','select',INTERLOCUTORS),field('channel','Moyen','select',CHANNELS),field('reason','Motif'),field('summary','Compte rendu','textarea'),field('action','Action à entreprendre','textarea'),field('next_date','Date de relance','date')]} value={contact} onChange={(k,v)=>setContact(o=>({...o,[k]:v}))} disabled={disabled}/><div className="pf-actions">{saveBtn('contact',contact,'Ajouter le contact')}</div></div>}
 </details>

 const pronote=<details className="pf-card pf-fold"><summary>Synthèse pour Pronote</summary>
  {draftSummary?<><textarea rows={4} value={draftSummary} onChange={e=>setDraftSummary(e.target.value)}/><div className="pf-actions"><button type="button" className="btn" onClick={async()=>{try{await navigator.clipboard.writeText(draftSummary);notify('Synthèse copiée : collez-la dans Pronote.')}catch{notify('Copie impossible : sélectionnez le texte manuellement.','error')}}}>Copier la synthèse</button></div></>:<p className="pf-hint">{tab==='search'?'Enregistrez un premier entretien pour générer la synthèse.':'Enregistrez le bilan pour générer la synthèse.'}</p>}
 </details>

 return <section className={'panel pf-follow pf-follow-theme-'+tab}>
  <div className="pf-follow-tabs" role="tablist" aria-label="Étapes du suivi PFMP">
   {tabs.map(([k,num,label,count])=><button key={k} type="button" role="tab" className={'btn pf-tab-'+k+(tab===k?' primary':'')} aria-selected={tab===k} disabled={busy} onClick={()=>switchTab(k)}><span className="pf-tab-num">{num}</span><span className="pf-tab-label">{label}<small>{count}</small></span></button>)}
  </div>

  {(!students.length||!periods.length)?<div className="pf-empty" role="status">
   {!periods.length&&<p><b>Première étape :</b> créez une période PFMP avec le bouton « Nouvelle période » ci-dessus. Le suivi de la recherche, le bilan et le débrief s’activeront ensuite.</p>}
   {!students.length&&<p>Aucun élève dans cette classe : ajoutez-les depuis l’onglet <b>Élèves</b> (saisie ou import Pronote).</p>}
  </div>:<>
  <div className="pf-context" ref={formRef}>
   <label>Période<select value={periodId} disabled={busy} onChange={e=>selectPeriod(e.target.value)}>{periods.map(p=><option key={p.id} value={p.id}>{p.label} — {periodText(p)}</option>)}</select></label>
   <div className="pf-context-student">
    <button type="button" className="btn small" aria-label="Élève précédent" disabled={busy||studentIndex<=0} onClick={()=>jumpStudent(-1)}>‹</button>
    <label>Élève ({studentIndex+1}/{students.length})<select value={studentId} disabled={busy} onChange={e=>selectStudent(e.target.value)}>{students.map(s=><option key={s.id} value={s.id}>{s.last_name} {s.first_name}</option>)}</select></label>
    <button type="button" className="btn small" aria-label="Élève suivant" disabled={busy||studentIndex>=students.length-1} onClick={()=>jumpStudent(1)}>›</button>
   </div>
   {cur&&<div className="pf-context-status" aria-label="Situation de l’élève">
    <Pill tone={cur.search?SEARCH_TONE[cur.search.status]:'muted'}>Recherche : {cur.search?SEARCH[cur.search.status]:'non suivie'}</Pill>
    <Pill tone={SITUATION_TONE[cur.a.situation]}>Bilan : {cur.a.id?SITUATION[cur.a.situation]:'à faire'}</Pill>
    <Pill tone={cur.debrief?'good':'muted'}>Débrief : {cur.debrief?'fait':'à faire'}</Pill>
    {dirty&&<Pill tone="warn">Modifications non enregistrées</Pill>}
   </div>}
  </div>

  {tab==='debrief'?renderDebrief?.({studentId,periodId,selectStudent:id=>selectStudent(id),selectPeriod:id=>selectPeriod(id)}):<>
  {loading&&<p className="pf-hint">Chargement…</p>}
  {ready&&<>
   {overview}
   {tab==='search'?<>
    <section className="pf-card">
     <div className="pf-card-head"><h3>Où en est {student?.first_name||'l’élève'} ?</h3>{own.search.length>0&&<span className="pf-hint">{own.search.length} entretien(s)</span>}</div>
     {lastSearch?<div className="pf-recap">
      <div><span>Dernier entretien</span><strong>{frDate(lastSearch.interview_date)}</strong></div>
      <div><span>Statut</span><strong><Pill tone={SEARCH_TONE[lastSearch.status]}>{SEARCH[lastSearch.status]}</Pill></strong></div>
      <div><span>Entreprises contactées</span><strong>{lastSearch.companies_count??0}</strong></div>
      <div><span>Prochain point</span><strong className={lastSearch.next_date&&lastSearch.next_date<today()?'pf-alert-text':''}>{frDate(lastSearch.next_date)||'Non fixé'}</strong></div>
      {lastSearch.objectives&&<div className="pf-recap-wide"><span>Objectif fixé</span><p>{lastSearch.objectives}</p></div>}
     </div>:<p className="pf-hint">Aucun entretien pour le moment : le premier entretien permet de faire le point avec l’élève.</p>}
     {own.search.length>0&&<details className="pf-fold-inline" open={historyOpen} onToggle={e=>setHistoryOpen(e.currentTarget.open)}><summary>Historique des entretiens</summary>
      {own.search.map(x=><details key={x.id} className="pf-history"><summary>{frDate(x.interview_date)} — {SEARCH[x.status]} · {x.companies_count??0} entreprise(s)</summary>
       {list(x.methods).length>0&&<p><b>Démarches :</b> {list(x.methods).join(', ')}</p>}{x.results&&<p><b>Résultats :</b> {x.results}</p>}{x.difficulties&&<p><b>Difficultés :</b> {x.difficulties}</p>}{x.actions&&<p><b>Actions :</b> {x.actions}</p>}{x.objectives&&<p><b>Objectif :</b> {x.objectives}</p>}{x.notes&&<p><b>Conseils :</b> {x.notes}</p>}<p><b>Prochain point :</b> {frDate(x.next_date)||'Non fixé'}</p></details>)}
     </details>}
    </section>
    {!readOnly&&<section className="pf-card">
     <div className="pf-card-head"><h3>{own.search.length?'Nouvel entretien de suivi':'Premier entretien de suivi'}</h3>{own.search.length>0&&<span className="pf-hint">Pré-rempli avec la situation précédente</span>}</div>
     <Fields items={[field('interview_date','Date de l’entretien','date'),field('status','Où en es-tu ?','select',SEARCH),field('companies_count','Entreprises contactées (total)','number')]} value={search} onChange={track(setSearch)} disabled={disabled}/>
     <fieldset disabled={disabled}><legend>Démarches effectuées</legend><div className="pf-follow-checks">{METHODS.map(m=><label key={m} className={search.methods.includes(m)?'is-on':''}><input type="checkbox" checked={search.methods.includes(m)} onChange={e=>{setDirty(true);setSearch(old=>({...old,methods:e.target.checked?[...old.methods,m]:old.methods.filter(x=>x!==m)}))}}/>{m}</label>)}</div></fieldset>
     <Fields items={[field('results','Quels résultats as-tu obtenus ?','textarea'),field('difficulties','Quelles difficultés rencontres-tu ?','textarea'),field('actions','Que vas-tu faire d’ici le prochain point ?','textarea'),field('objectives','Objectif pour le prochain entretien','textarea'),field('next_date','Date du prochain entretien','date'),field('notes','Observations et conseils de l’enseignant','textarea')]} value={search} onChange={track(setSearch)} disabled={disabled}/>
     <div className="pf-actions">{saveBtn('search',search,'Enregistrer l’entretien')}</div>
    </section>}
   </>:<>
    <div className="pf-simple-metrics">
     {[['Jours prévus',present(admin.planned_days)?admin.planned_days:'—',''],['Jours effectués',present(admin.worked_days)?admin.worked_days:'—','done'],['Absences',absTotal+' j',absTotal>0?'warn':''],['Reste à rattraper',totals.remaining===null?'—':totals.remaining+' j',totals.remaining>0?'alert':totals.remaining===0?'done':'']].map(([label,value,tone])=><div key={label} className={'pf-simple-metric '+tone}><span>{label}</span><strong>{value}</strong></div>)}
    </div>
    <section className="pf-card">
     <div className="pf-card-head"><h3>1. Bilan du stage</h3><Pill tone={admin.id?(admin.closed?'good':'ok'):'muted'}>{admin.id?(admin.closed?'Bilan clôturé':'Fiche enregistrée'):'À renseigner'}</Pill></div>
     <p className="pf-hint">Période : {periodText(period)}{plannedSuggestion?` · ${plannedSuggestion} jours ouvrés (lundi-vendredi)`:''}</p>
     <Fields items={[field('situation','Situation du stage','select',SITUATION),field('company','Entreprise d’accueil'),field('tutor_name','Tuteur')]} value={admin} onChange={adminChange} disabled={disabled}/>
     <div className="pf-follow-fields">
      <label>Jours prévus<input type="number" min={0} step="0.5" value={admin.planned_days??''} disabled={disabled} onChange={e=>adminChange('planned_days',e.target.value)}/>{!readOnly&&plannedSuggestion&&String(admin.planned_days)!==String(plannedSuggestion)&&<button type="button" className="pf-link pf-suggest" disabled={disabled} onClick={()=>adminChange('planned_days',plannedSuggestion)}>Utiliser {plannedSuggestion} j (dates de la période)</button>}</label>
      <label>Jours effectués<input type="number" min={0} step="0.5" value={admin.worked_days??''} disabled={disabled||admin.situation==='complete'} onChange={e=>adminChange('worked_days',e.target.value)}/>{admin.situation==='complete'&&<small className="pf-hint">Égal aux jours prévus (PFMP intégrale).</small>}</label>
     </div>
     {['company','student','other','none'].includes(admin.situation)&&<Fields items={[field('interruption_date','Date d’interruption','date'),field('reason','Motif','textarea')]} value={admin} onChange={adminChange} disabled={disabled}/>}
     <fieldset disabled={disabled}><legend>Documents reçus</legend><div className="pf-follow-checks">{DOCS.map(d=><label key={d} className={admin.documents?.[d]?'is-on':''}><input type="checkbox" checked={!!admin.documents?.[d]} onChange={e=>{setDirty(true);setAdmin(old=>({...old,documents:{...old.documents,[d]:e.target.checked}}))}}/>{d}</label>)}</div></fieldset>
     <details className="pf-fold-inline"><summary>Plus d’options : retards, dispense, rattrapage validé, clôture</summary>
      <Fields items={[field('late_count','Nombre de retards','number'),field('waived_days','Jours dispensés (décision autorisée)','number'),...(n(admin.waived_days)>0?[field('waiver_reference','Référence de la décision')]:[]),field('required_recovery_days','Jours à rattraper validés','number',null,'Laisser vide : calcul automatique (jours manquants − dispense).'),field('notes','Observations','textarea'),field('closed','Clôturer le bilan administratif','check')]} value={admin} onChange={adminChange} disabled={disabled}/>
     </details>
     {!readOnly&&<div className="pf-actions">{saveBtn('admin',admin,'Enregistrer le bilan')}{dirty&&<span className="pf-hint">Pensez à enregistrer avant de changer d’élève.</span>}</div>}
    </section>
    <section className="pf-card">
     <div className="pf-card-head"><h3>2. Absences</h3>{!readOnly&&<button type="button" className="btn primary" disabled={disabled} onClick={openAbsence}>+ Ajouter une absence</button>}</div>
     <div className="pf-chips"><span>Justifiées : {countAbs('justified')} j</span><span>Non justifiées : {countAbs('unjustified')} j</span><span className={countAbs('waiting')>0?'warn':''}>En attente : {countAbs('waiting')} j</span></div>
     {own.absence.length===0&&<p className="pf-hint">Aucune absence enregistrée.</p>}
     {[...own.absence].sort((a,b)=>String(a.absence_date).localeCompare(String(b.absence_date))).map(a=><div className="pf-entry" key={a.id}><div><strong>{frDate(a.absence_date)} · {a.equivalent_days} j</strong><small>{ABSENCE[a.status]}{a.proof_received?' · '+PROOF[a.proof]+' reçu':' · Justificatif non reçu'}</small></div>{!readOnly&&<button type="button" className="btn small" disabled={disabled} onClick={()=>{setAbsence(a);setAbsenceOpen(true)}}>Modifier</button>}</div>)}
     {absenceOpen&&<div className="pf-subform"><h4>{absence.id?'Modifier l’absence':'Nouvelle absence'}</h4>
      <Fields items={[field('absence_date','Date','date'),field('duration_unit','Durée','select',{day:'1 journée',half:'½ journée',hour:'Quelques heures'}),...(absence.duration_unit==='hour'?[field('duration','Nombre d’heures','number'),field('equivalent_days','Équivalent en jours','number',null,'Ex. : 3 h sur une journée de 7 h ≈ 0,5')]:[]),field('status','Justification','select',ABSENCE),field('proof','Justificatif','select',PROOF),...(absence.proof!=='none'?[field('proof_received','Justificatif reçu','check')]:[]),field('notes','Observation (sans information médicale)','textarea')]} value={absence} onChange={absenceChange} disabled={disabled}/>
      <div className="pf-actions">{saveBtn('absence',absence,'Enregistrer l’absence')}<button type="button" className="btn" disabled={busy} onClick={()=>setAbsenceOpen(false)}>Annuler</button></div></div>}
    </section>
    <section className="pf-card">
     <div className="pf-card-head"><h3>3. Rattrapage</h3>{!readOnly&&<button type="button" className="btn primary" disabled={disabled} onClick={openRecovery}>+ Ajouter une période</button>}</div>
     <div className="pf-chips"><span>À rattraper : {totals.target??'—'} j</span><span>Effectués : {totals.completed} j</span><span className={totals.remaining>0?'warn':''}>Restants : {totals.remaining??'—'} j</span></div>
     {own.recovery.length===0&&<p className="pf-hint">{totals.remaining===0?'Aucun rattrapage nécessaire.':totals.remaining===null?'Renseignez et enregistrez le bilan pour calculer le rattrapage.':'Aucune période de rattrapage enregistrée.'}</p>}
     {own.recovery.map(r=><div className="pf-entry" key={r.id}><div><strong>{frDate(r.start_date)||'—'} → {frDate(r.end_date)||'—'} · {r.company||'Entreprise à préciser'}</strong><small>{RECOVERY[r.status]} · {r.completed_days}/{r.planned_days} j effectués</small></div>{!readOnly&&<button type="button" className="btn small" disabled={disabled} onClick={()=>{setRecovery(r);setRecoveryOpen(true)}}>Modifier</button>}</div>)}
     {recoveryOpen&&<div className="pf-subform"><h4>{recovery.id?'Modifier la période':'Nouvelle période de rattrapage'}</h4>
      <Fields items={[field('start_date','Du','date'),field('end_date','Au','date'),field('company','Entreprise de rattrapage'),field('planned_days','Jours prévus','number'),field('status','Statut','select',RECOVERY),...(recovery.status==='partial'?[field('completed_days','Jours effectués','number')]:[]),field('notes','Observation','textarea')]} value={recovery} onChange={recoveryChange} disabled={disabled}/>
      <div className="pf-actions">{saveBtn('recovery',recovery,'Enregistrer la période')}<button type="button" className="btn" disabled={busy} onClick={()=>setRecoveryOpen(false)}>Annuler</button></div></div>}
    </section>
   </>}
   {contacts}
   {pronote}
  </>}
  </>}
  </>}
  {message&&<div role={message.tone==='error'?'alert':'status'} className={'pf-toast pf-toast-'+message.tone}><span>{message.text}</span><button type="button" aria-label="Fermer" onClick={()=>setMessage(null)}>×</button></div>}
 </section>
}
