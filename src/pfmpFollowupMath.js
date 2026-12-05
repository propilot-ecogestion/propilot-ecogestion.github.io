const n=v=>Number(v)||0
const present=v=>v!==null&&v!==''&&v!==undefined
const round=v=>Math.round(v*1000)/1000
const sum=(list,field)=>round(list.reduce((t,r)=>t+n(r[field]),0))
export function recoveryTotals(admin,rows){
 const known=present(admin.planned_days)&&present(admin.worked_days)
 const missing=known?Math.max(0,round(n(admin.planned_days)-n(admin.worked_days))):null
 const target=present(admin.required_recovery_days)?n(admin.required_recovery_days):known?Math.max(0,round(missing-n(admin.waived_days))):null
 const proposed=sum(rows.filter(r=>r.status==='proposed'),'planned_days')
 const validated=sum(rows.filter(r=>r.status==='validated'),'planned_days')
 const completed=sum(rows.filter(r=>['partial','done'].includes(r.status)),'completed_days')
 return {missing,target,proposed,validated,completed,unplanned:target===null?null:Math.max(0,round(target-proposed-validated-completed)),remaining:target===null?null:Math.max(0,round(target-completed))}
}
