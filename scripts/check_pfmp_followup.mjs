import assert from 'node:assert/strict'
import {recoveryTotals} from '../src/pfmpFollowupMath.js'
const base={planned_days:20,worked_days:15,required_recovery_days:null,waived_days:0}
assert.deepEqual(recoveryTotals(base,[]),{missing:5,target:5,proposed:0,validated:0,completed:0,unplanned:5,remaining:5})
const r=[{status:'done',planned_days:2,completed_days:2},{status:'proposed',planned_days:3,completed_days:0},{status:'cancelled',planned_days:10,completed_days:0}]
assert.deepEqual(recoveryTotals(base,r),{missing:5,target:5,proposed:3,validated:0,completed:2,unplanned:0,remaining:3})
assert.equal(recoveryTotals(base,[{status:'validated',planned_days:5,completed_days:0}]).remaining,5)
assert.equal(recoveryTotals(base,[{status:'partial',planned_days:3,completed_days:1}]).unplanned,4)
assert.equal(recoveryTotals({...base,waived_days:1},r).remaining,2)
assert.equal(recoveryTotals({...base,required_recovery_days:3},r).remaining,1)
assert.equal(recoveryTotals({planned_days:'',worked_days:''},[]).remaining,null)
assert.equal(recoveryTotals({planned_days:20,worked_days:20},[]).remaining,0)
console.log('Calculs PFMP : OK')
