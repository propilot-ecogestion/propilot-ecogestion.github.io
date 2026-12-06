import React,{useEffect,useMemo,useState} from 'react'
import {supabase} from './supabase'
import './PfmpFollowup.css'
import {recoveryTotals} from './pfmpFollowupMath'

const SEARCH={none:'Aucune démarche engagée',search:'Recherche en cours',waiting:'En attente d’une réponse',found:'Entreprise trouvée',signing:'Convention en cours de signature',signed:'Convention signée'}
const SITUATION={pending:'Bilan à renseigner',complete:'PFMP réalisée intégralement',partial:'PFMP réalisée partiellement',company:'Interrompue par l’entreprise',student:'Interrompue par l’élève',other:'Interrompue pour un autre motif',none:'PFMP non réalisée'}
const RECOVERY={draft:'À proposer',proposed:'Proposée',validated:'Validée',partial:'Partiellement effectuée',done:'Effectuée',refused:'Refusée',cancelled:'Annulée'}
const ABSENCE={justified:'Justifiée',unjustified:'Non justifiée',waiting:'En attente'}
const PROOF={none:'Aucun',medical:'Certificat médical',other:'Autre justificatif'}
const METHODS=['CV','Lettre de motivation','Déplacement en entreprise','Appel téléphonique','Envoi de mails','Candidature en ligne','Mobilisation de son entourage','Relance','Autres démarches']
const DOCS=['Convention signée','Attestation de PFMP reçue','Fiche de suivi du tuteur reçue']
const TABLES={search:'pp_pfmp_search_interviews',admin:'pp_pfmp_admin',absence:'pp_pfmp_absences',recovery:'pp_pfmp_recoveries',contact:'pp_pfmp_contacts'}
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
const n=v=>Number(v)||0
const present=v=>v!==null&&v!==''&&v!==undefined
const round=v=>Math.round(v*1000)/1000
const sum=(list,field)=>round(list.reduce((t,r)=>t+n(r[field]),0))
const blankSearch=()=>({interview_date:today(),started:false,status:'none',methods:[],companies_count:0,results:'',difficulties:'',actions:'',objectives:'',next_date:'',notes:''})
const blankAdmin=()=>({company:'',tutor_name:'',situation:'pending',interruption_date:'',reason:'',planned_days:'',worked_days:'',required_recovery_days:'',waived_days:0,waiver_reference:'',late_count:0,documents:{},notes:'',closed:false})
const blankAbs=()=>({absence_date:today(),duration_unit:'day',duration:1,equivalent_days:1,status:'waiting',proof:'none',proof_received:false,notes:''})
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
function field(name,label,type='text',options=null){return {name,label,type,options}}
function Fields({items,value,onChange,disabled=false}){
 return <div className="pf-follow-fields">{items.map(f=><label key={f.name} className={f.type==='textarea'?'pf-follow-wide':''}>{f.label}
 {f.type==='textarea'?<textarea rows={2} value={value[f.name]??''} disabled={disabled} onChange={e=>onChange(f.name,e.target.value)}/>:f.type==='select'?<select value={value[f.name]??''} disabled={disabled} onChange={e=>onChange(f.name,e.target.value)}>{Object.entries(f.options).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select>:f.type==='check'?<input type="checkbox" checked={!!value[f.name]} disabled={disabled} onChange={e=>onChange(f.name,e.target.checked)}/>:<input type={f.type} min={f.type==='number'?0:undefined} step={f.type==='number'?'0.001':undefined} value={value[f.name]??''} disabled={disabled} onChange={e=>onChange(f.name,e.target.value)}/>}</label>)}</div>
}
const emptyData=()=>({search:[],admin:[],absence:[],recovery:[],contact:[]})
export default function PfmpFollowup({klass,students,periods,debriefs=[],readOnly=false,debriefContent}){
 const [showDebrief,setShowDebrief]=useState(false)
 const [tab,setTab]=useState('search'),[periodId,setPeriodId]=useState(periods[0]?.id||''),[studentId,setStudentId]=useState(students[0]?.id||''),[data,setData]=useState(emptyData),[loadedKey,setLoadedKey]=useState(''),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[filter,setFilter]=useState(''),[search,setSearch]=useState(blankSearch),[admin,setAdmin]=useState(blankAdmin),[absence,setAbsence]=useState(blankAbs),[recovery,setRecovery]=useState(blankRec),[contact,setContact]=useState(blankContact)
 const key=klass.id+':'+periodId
 const ready=!!periodId&&!!studentId&&!loading&&loadedKey===key
 const disabled=readOnly||busy||!ready
 const period=periods.find(p=>p.id===periodId)
 const load=async()=>{if(!periodId)return;setLoading(true);setLoadedKey('');setMessage('');const results=await Promise.all(Object.entries(TABLES).map(async ([k,t])=>[k,await supabase.from(t).select('*').eq('class_id',klass.id).eq('pfmp_period_id',periodId).order('created_at',{ascending:false})]));const err=results.find(([,r])=>r.error);if(err){setMessage('Chargement impossible : '+err[1].error.message);setLoading(false);return}setData(Object.fromEntries(results.map(([k,r])=>[k,r.data||[]])));setLoadedKey(key);setLoading(false)}
 useEffect(()=>{setPeriodId(p=>periods.some(x=>x.id===p)?p:periods[0]?.id||'');setStudentId(s=>students.some(x=>x.id===s)?s:students[0]?.id||'')},[klass.id,periods.map(p=>p.id).join('|'),students.map(s=>s.id).join('|')])
 useEffect(()=>{let active=true;setLoading(true);setLoadedKey('');setMessage('');if(!periodId){setLoading(false);return}Promise.all(Object.entries(TABLES).map(async ([k,t])=>[k,await supabase.from(t).select('*').eq('class_id',klass.id).eq('pfmp_period_id',periodId).order('created_at',{ascending:false})])).then(results=>{if(!active)return;const err=results.find(([,r])=>r.error);if(err)setMessage('Chargement impossible : '+err[1].error.message);else{setData(Object.fromEntries(results.map(([k,r])=>[k,r.data||[]])));setLoadedKey(key)}setLoading(false)});return()=>{active=false}},[key])
 const own=useMemo(()=>Object.fromEntries(Object.entries(data).map(([k,rows])=>[k,rows.filter(r=>r.student_id===studentId)])),[data,studentId])
 useEffect(()=>{const saved=own.admin[0];const d=debriefs.find(x=>x.student_id===studentId&&x.pfmp_period_id===periodId);setAdmin(saved?{...blankAdmin(),...saved}:{...blankAdmin(),company:d?.company||'',tutor_name:d?.tutor_name||''});setSearch(blankSearch());setAbsence(blankAbs());setRecovery(blankRec());setContact(blankContact())},[studentId,periodId,loadedKey,data])
 const totals=recoveryTotals(admin,own.recovery)
 const absTotal=sum(own.absence,'equivalent_days')
 const countAbs=s=>sum(own.absence.filter(a=>a.status===s),'equivalent_days')
 const medical=sum(own.absence.filter(a=>a.status==='justified'&&a.proof==='medical'&&a.proof_received),'equivalent_days')
 const change=(setter)=>(k,v)=>setter(old=>({...old,[k]:v}))
 function validation(kind,f){
  if(numericFields.some(k=>k in f&&present(f[k])&&(!Number.isFinite(Number(f[k]))||Number(f[k])<0)))return 'Vérifier les nombres saisis.'
  if(kind==='search'&&(!f.interview_date||!Number.isInteger(n(f.companies_count))))return 'Date et nombre entier d’entreprises requis.'
  if(kind==='admin'){
   if(!present(f.planned_days)||!present(f.worked_days))return 'Renseigner les jours prévus et effectués.'
   if(n(f.worked_days)>n(f.planned_days))return 'Les jours effectués dépassent les jours prévus.'
   if(n(f.waived_days)>n(f.planned_days)-n(f.worked_days)||n(f.waived_days)>0&&!f.waiver_reference.trim())return 'Vérifier la dispense et sa référence.'
   if(present(f.required_recovery_days)&&n(f.required_recovery_days)>Math.max(0,n(f.planned_days)-n(f.worked_days)-n(f.waived_days)))return 'Le rattrapage validé dépasse le solde.'
   if(absTotal>totals.missing)return 'Les absences dépassent les jours non effectués.'
   if(f.closed&&(totals.remaining===null||totals.remaining>0||!f.documents?.[DOCS[1]]||countAbs('waiting')>0))return 'Clôture impossible : vérifier les justificatifs, l’attestation et le rattrapage.'
  }
  if(kind==='absence'){
   if(!f.absence_date||n(f.duration)<=0||n(f.equivalent_days)<=0||n(f.equivalent_days)>1)return 'Date, durée et équivalent jour (0 à 1) requis.'
   if(f.proof_received&&f.proof==='none')return 'Sélectionner le justificatif reçu.'
   if(period?.start_date&&f.absence_date<period.start_date||period?.end_date&&f.absence_date>period.end_date)return 'Absence hors période initiale.'
   const same=own.absence.filter(a=>a.id!==f.id&&a.absence_date===f.absence_date)
   if(sum(same,'equivalent_days')+n(f.equivalent_days)>1.00001)return 'Plus d’une journée d’absence sur cette date.'
  }
  if(kind==='recovery'){
   if(f.start_date&&f.end_date&&f.end_date<f.start_date)return 'Dates de rattrapage incohérentes.'
   const active=['proposed','validated','partial','done']
   if(active.includes(f.status)&&(!f.start_date||!f.end_date||n(f.planned_days)<=0))return 'Renseigner les dates et les jours prévus.'
   if(n(f.completed_days)>n(f.planned_days)||f.status==='done'&&n(f.completed_days)!==n(f.planned_days)||f.status==='partial'&&!(n(f.completed_days)>0&&n(f.completed_days)<n(f.planned_days))||!['partial','done'].includes(f.status)&&n(f.completed_days)>0)return 'Vérifier les jours réellement effectués et le statut.'
   if(active.includes(f.status)&&own.recovery.some(r=>r.id!==f.id&&active.includes(r.status)&&r.start_date&&r.end_date&&r.start_date<=f.end_date&&r.end_date>=f.start_date))return 'Cette période chevauche une autre période active.'
  }
  if(kind==='contact'&&(!f.contact_date||!f.summary.trim()))return 'Date et compte rendu requis.'
  return ''
 }
 async function save(kind,f){if(disabled)return;const error=validation(kind,f);if(error){setMessage(error);return}setBusy(true);setMessage('');try{const base={class_id:klass.id,student_id:studentId,pfmp_period_id:periodId};const row=payload(f,base);const result=f.id?await supabase.from(TABLES[kind]).update(row).eq('id',f.id).select('id').single():await supabase.from(TABLES[kind]).insert(row).select('id').single();if(result.error)throw result.error;await load();setMessage('Enregistrement effectué.')}catch(e){setMessage('Enregistrement refusé : '+e.message)}finally{setBusy(false)}}
 function summary(s){const a=data.admin.find(r=>r.student_id===s.id)||blankAdmin(),r=data.recovery.filter(x=>x.student_id===s.id),t=recoveryTotals(a,r),abs=data.absence.filter(x=>x.student_id===s.id);return {a,t,aj:sum(abs.filter(x=>x.status==='justified'),'equivalent_days'),anj:sum(abs.filter(x=>x.status==='unjustified'),'equivalent_days'),waiting:sum(abs.filter(x=>x.status==='waiting'),'equivalent_days'),search:data.search.find(x=>x.student_id===s.id)}}
 const shown=students.filter(s=>{const x=summary(s);return !filter||tab==='search'&&((x.search?.status||'untracked')===filter)||tab==='admin'&&(filter==='missing'?x.t.remaining>0:filter==='attestation'?!!x.a.id&&!x.a.documents?.[DOCS[1]]:filter==='waiting'?x.waiting>0:x.a.situation===filter)})
 function csv(){const columns=tab==='search'?['Nom','Prénom','Statut','Dernier entretien','Objectifs','Prochain entretien']:['Nom','Prénom','Situation','Prévus','Effectués','AJ','ANJ','En attente','Rattrapés','Restant à rattraper'];const rows=shown.map(s=>{const x=summary(s);return tab==='search'?[s.last_name,s.first_name,SEARCH[x.search?.status]||'Non renseigné',x.search?.interview_date,x.search?.objectives,x.search?.next_date]:[s.last_name,s.first_name,SITUATION[x.a.situation],x.a.planned_days,x.a.worked_days,x.aj,x.anj,x.waiting,x.t.completed,x.t.remaining]});const esc=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};const url=URL.createObjectURL(new Blob(['\uFEFF'+[columns,...rows].map(r=>r.map(esc).join(';')).join('\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='PFMP_'+tab+'.csv';a.click();URL.revokeObjectURL(url)}
 const synthSearch=own.search[0]?('Entretien du '+own.search[0].interview_date+' : '+SEARCH[own.search[0].status]+'. Entreprises contactées : '+own.search[0].companies_count+'. Démarches : '+own.search[0].methods.join(', ')+'. Résultats : '+own.search[0].results+'. Difficultés : '+own.search[0].difficulties+'. Actions : '+own.search[0].actions+'. Objectifs : '+own.search[0].objectives):''
 const synthAdmin=own.admin[0]?SITUATION[own.admin[0].situation]+' : '+own.admin[0].worked_days+' jours effectués sur '+own.admin[0].planned_days+' prévus. Absences justifiées : '+countAbs('justified')+' j, non justifiées : '+countAbs('unjustified')+' j, en attente : '+countAbs('waiting')+' j. Rattrapages effectués : '+recoveryTotals(own.admin[0],own.recovery).completed+' j. Solde indicatif : '+(recoveryTotals(own.admin[0],own.recovery).remaining??'non renseigné')+' j.':''
 const [draftSummary,setDraftSummary]=useState('')
 useEffect(()=>setDraftSummary(tab==='search'?synthSearch:synthAdmin),[tab,synthSearch,synthAdmin])
 const saveBtn=(kind,f,label)=><button type="button" className="btn primary" disabled={disabled} onClick={()=>save(kind,f)}>{label}</button>

 return <section className={'panel pf-follow pf-follow-theme-'+(showDebrief?'debrief':tab)}><div className="pf-follow-tabs" role="group" aria-label="Rubriques PFMP">
 <button type="button" className={'btn pf-tab-search '+(!showDebrief&&tab==='search'?'primary':'')} aria-pressed={!showDebrief&&tab==='search'} disabled={busy} onClick={()=>{setShowDebrief(false);setTab('search');setFilter('')}}>Suivi des recherches PFMP</button>
 <button type="button" className={'btn pf-tab-admin '+(!showDebrief&&tab==='admin'?'primary':'')} aria-pressed={!showDebrief&&tab==='admin'} disabled={busy} onClick={()=>{setShowDebrief(false);setTab('admin');setFilter('')}}>Bilan administratif PFMP</button>
 <button type="button" className={'btn pf-tab-debrief '+(showDebrief?'primary':'')} aria-pressed={showDebrief} disabled={busy} onClick={()=>setShowDebrief(true)}>Débrief ta PFMP</button>
 </div>
 <div style={{display:showDebrief?'none':'contents'}}>
 <div className="pf-follow-fields"><label>PFMP<select value={periodId} disabled={busy} onChange={e=>setPeriodId(e.target.value)}>{periods.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label><label>Élève<select value={studentId} disabled={busy} onChange={e=>setStudentId(e.target.value)}>{students.map(s=><option key={s.id} value={s.id}>{s.last_name} {s.first_name}</option>)}</select></label></div>
 {(!students.length||!periods.length)&&<div className="small-empty" role="status">{!periods.length?'Aucune période PFMP configurée : utilisez « Nouvelle période » ci-dessous. ':''}{!students.length?'Aucun élève enregistré : ajoutez les élèves dans l’onglet Élèves.':''}</div>}
 {message&&<p role="status">{message}</p>}{loading&&<p>Chargement…</p>}
 {ready&&<><h3>Tableau de bord de la classe</h3><div className="row wrap"><label>Filtrer<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Tous</option>{Object.entries(tab==='search'?{untracked:'Non renseigné',...SEARCH}:{...SITUATION,missing:'Rattrapage restant',attestation:'Attestation manquante',waiting:'Justificatifs en attente'}).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label><button className="btn" onClick={csv}>Exporter CSV (Excel)</button></div>
 <div className="pf-follow-table"><table><thead><tr><th>Élève</th><th>Situation</th>{tab==='search'?<><th>Entreprises</th><th>Dernier entretien</th></>:<><th>Prévus</th><th>Faits</th><th>AJ</th><th>ANJ</th><th>À rattraper</th></>}</tr></thead><tbody>{shown.map(s=>{const x=summary(s);return <tr key={s.id}><td><button className="btn small" disabled={busy} onClick={()=>setStudentId(s.id)}>{s.last_name} {s.first_name}</button></td><td>{tab==='search'?SEARCH[x.search?.status]||'Non renseigné':SITUATION[x.a.situation]}</td>{tab==='search'?<><td>{x.search?.companies_count??'—'}</td><td>{x.search?.interview_date||'—'}</td></>:<><td>{x.a.planned_days??'—'}</td><td>{x.a.worked_days??'—'}</td><td>{x.aj}</td><td>{x.anj}</td><td>{x.t.remaining??'—'}</td></>}</tr>})}</tbody></table></div>
 {tab==='search'?<><h3>Nouvel entretien de suivi</h3><Fields items={[field('interview_date','Date de l’entretien','date'),field('started','Recherches commencées ?','check'),field('status','Où en es-tu ?','select',SEARCH),field('companies_count','Nombre d’entreprises contactées','number')]} value={search} onChange={change(setSearch)} disabled={disabled}/>
 <fieldset disabled={disabled}><legend>Démarches effectuées</legend><div className="pf-follow-checks">{METHODS.map(m=><label key={m}><input type="checkbox" checked={search.methods.includes(m)} onChange={e=>setSearch(old=>({...old,methods:e.target.checked?[...old.methods,m]:old.methods.filter(x=>x!==m)}))}/>{m}</label>)}</div></fieldset>
 <Fields items={[field('results','Quels résultats as-tu obtenus ?','textarea'),field('difficulties','Quelles difficultés rencontres-tu ?','textarea'),field('actions','Quelles démarches vas-tu entreprendre ?','textarea'),field('objectives','Quel objectif pour le prochain entretien ?','textarea'),field('next_date','Date du prochain entretien','date'),field('notes','Observations et conseils de l’enseignant','textarea')]} value={search} onChange={change(setSearch)} disabled={disabled}/>{saveBtn('search',search,'Enregistrer un nouvel entretien')}
 <h3>Historique des entretiens</h3>{own.search.map(x=><details key={x.id}><summary>{x.interview_date} — {SEARCH[x.status]}</summary><p>{x.companies_count} entreprise(s) · {x.methods.join(', ')}</p><p>Résultats : {x.results}</p><p>Difficultés : {x.difficulties}</p><p>Actions : {x.actions}</p><p>Objectifs : {x.objectives}</p><p>Conseils : {x.notes}</p><p>Prochain point : {x.next_date||'Non fixé'}</p></details>)}</>:<>
 <h3>Situation et durée effective</h3><p>{period?.start_date||'Date non définie'} → {period?.end_date||'Date non définie'} · Les jours prévus suivent le planning réel de l’entreprise.</p>
 <Fields items={[field('company','Entreprise d’accueil'),field('tutor_name','Tuteur'),field('situation','Situation finale','select',SITUATION),...(['company','student','other','none'].includes(admin.situation)?[field('interruption_date','Date d’interruption','date'),field('reason','Motif et démarches engagées','textarea')]:[]),field('planned_days','Jours prévus','number'),field('worked_days','Jours effectués','number'),field('late_count','Nombre de retards','number')]} value={admin} onChange={change(setAdmin)} disabled={disabled}/>
 <fieldset disabled={disabled}><legend>Documents administratifs</legend><div className="pf-follow-checks">{DOCS.map(d=><label key={d}><input type="checkbox" checked={!!admin.documents?.[d]} onChange={e=>setAdmin(old=>({...old,documents:{...old.documents,[d]:e.target.checked}}))}/>{d}</label>)}</div></fieldset>
 <Fields items={[field('waived_days','Jours dispensés sur décision autorisée','number'),field('waiver_reference','Référence de la décision'),field('required_recovery_days','Jours à rattraper validés (facultatif)','number'),field('notes','Observations du professeur principal','textarea'),field('closed','Clôturer le bilan administratif','check')]} value={admin} onChange={change(setAdmin)} disabled={disabled}/>{saveBtn('admin',admin,'Enregistrer le bilan')}
 <h3>Registre des absences</h3><p>Total : {absTotal} j · Justifiées : {countAbs('justified')} j (dont certificat médical : {medical} j) · Non justifiées : {countAbs('unjustified')} j · En attente : {countAbs('waiting')} j.</p>
 {own.absence.map(a=><div className="row wrap" key={a.id}><span>{a.absence_date} — {a.equivalent_days} j — {ABSENCE[a.status]} — {a.proof_received?PROOF[a.proof]:'Justificatif non reçu'}</span><button className="btn small" disabled={disabled} onClick={()=>setAbsence(a)}>Modifier</button></div>)}
 <Fields items={[field('absence_date','Date','date'),field('duration_unit','Unité','select',{day:'Journée',half:'Demi-journée',hour:'Heure'}),field('duration','Durée','number'),field('equivalent_days','Équivalent en jours selon les horaires','number'),field('status','Justification','select',ABSENCE),field('proof','Type de justificatif','select',PROOF),field('proof_received','Justificatif reçu','check'),field('notes','Observations (sans information médicale)','textarea')]} value={absence} onChange={change(setAbsence)} disabled={disabled}/>{saveBtn('absence',absence,absence.id?'Modifier l’absence':'Ajouter une absence')}<button className="btn" disabled={disabled} onClick={()=>setAbsence(blankAbs())}>Nouvelle absence</button>
 <h3>Gestion des rattrapages</h3><div className="pf-follow-metrics">{Object.entries({'Jours non effectués':totals.missing,'Jours à rattraper (indicatif ou validé)':totals.target,'Proposés':totals.proposed,'Validés à venir':totals.validated,'Effectués':totals.completed,'Restant à planifier':totals.unplanned,'Restant à rattraper':totals.remaining}).map(([k,v])=><div key={k}><span>{k}</span><strong>{v??'—'}</strong></div>)}</div>
 {own.recovery.map(r=><div className="row wrap" key={r.id}><span>{r.start_date||'—'} → {r.end_date||'—'} · {r.company||'Entreprise à préciser'} · {r.completed_days}/{r.planned_days} j · {RECOVERY[r.status]}</span><button className="btn small" disabled={disabled} onClick={()=>setRecovery(r)}>Modifier</button></div>)}
 <h4>{recovery.id?'Modifier la période':'Ajouter une période de rattrapage'}</h4>
 <Fields items={[field('start_date','Dates de rattrapage proposées — du','date'),field('end_date','Au','date'),field('company','Entreprise de rattrapage'),field('planned_days','Nombre de jours prévus','number'),field('status','Statut de la proposition','select',RECOVERY),field('completed_days','Nombre de jours effectivement rattrapés','number'),field('notes','Observations','textarea')]} value={recovery} onChange={change(setRecovery)} disabled={disabled}/>{saveBtn('recovery',recovery,recovery.id?'Modifier la période':'Enregistrer cette période')}<button className="btn" disabled={disabled} onClick={()=>setRecovery(blankRec())}>+ Ajouter une période de rattrapage</button></>}
 <h3>Historique des contacts</h3>{own.contact.map(c=><details key={c.id}><summary>{c.contact_date} — {c.interlocutor} · {c.channel}</summary><p>{c.reason}</p><p>{c.summary}</p><p>{c.action}</p><p>Relance : {c.next_date||'—'}</p></details>)}
 <Fields items={[field('contact_date','Date du contact','date'),field('interlocutor','Interlocuteur','select',Object.fromEntries(['Élève','Famille','Tuteur','DDFPT','CPE','Direction','Autre'].map(x=>[x,x]))),field('channel','Moyen','select',Object.fromEntries(['Entretien','Téléphone','Mail','Pronote','Autre'].map(x=>[x,x]))),field('reason','Motif'),field('summary','Compte rendu','textarea'),field('action','Action à entreprendre','textarea'),field('next_date','Date de relance','date')]} value={contact} onChange={change(setContact)} disabled={disabled}/>{saveBtn('contact',contact,'Ajouter le contact')}
 <h3>Synthèse pour Pronote</h3><textarea rows={4} value={draftSummary} onChange={e=>setDraftSummary(e.target.value)}/><button className="btn" disabled={!draftSummary} onClick={async()=>{try{await navigator.clipboard.writeText(draftSummary);setMessage('Synthèse copiée.')}catch{setMessage('Copie impossible : sélectionner le texte manuellement.')}}}>Copier vers Pronote</button>
 </>}
 </div>
 <div style={{display:showDebrief?'contents':'none'}}>{debriefContent}</div>
 </section>
}
