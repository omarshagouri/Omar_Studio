import test from 'node:test'
import assert from 'node:assert/strict'
import {costSummary,decodeOperator,decodeHealth,matchesFormat} from '../src/features/ampcorex/operator.ts'
import {sample,sampleHealth} from '../src/features/ampcorex/operatorSample.ts'
test('operator snapshot fixture and scoped formats',()=>{
 assert.equal(decodeOperator(sample).pipelines.length,2)
 assert.equal(decodeHealth({schema:1,health:sampleHealth}).cpu,24)
 assert.equal(matchesFormat('LF','f/ampcorex/Short_Form/agent'),false)
 assert.throws(()=>decodeOperator({...sample,pipelines:[null]}))
 assert.throws(()=>decodeHealth({schema:1,health:{...sampleHealth,disk:{percent:101}}}))
})
test('latest recorded cumulative costs are counted once and unknown remains unknown',()=>{
 const rows=sample.pipelines.flatMap(p=>p?.videos??[])
 const c=costSummary(rows)
 assert.equal(c.count,3);assert.equal(c.known,2);assert.equal(c.unknown,1);assert.equal(c.total,0.62)
 assert.equal(costSummary(rows.filter(v=>v.cost===null)).total,null)
})
