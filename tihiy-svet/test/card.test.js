import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app.js';
import { cardSchema } from '../card.js';
const base = { product:'Луна 01', color:'белый', quantity:12, budget_rub:60000, desired_date_text:'20 ноября', contact:null, delivery_address:null, missing_fields:[], status:'ready_for_review' };
async function call(t, response) {
  const server = createApp({ configured:true, client:{ responses:{ create:async params => {
    assert.deepEqual(params.text.format, {type:'json_schema',name:'lead_card',strict:true,schema:cardSchema});
    assert.equal(params.store,false);
    return {model:'test-model',id:'test-response',status:'completed',output:[],...response};
  } } } });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const result = await fetch(origin+'/api/card',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({text:'Тестовый текст клиента'})});
  assert.equal(result.status,200);
  return result.json();
}
test('main text fields, date unchanged and missing fields recalculated',async t => {
  const result = await call(t,{output_text:JSON.stringify(base)});
  assert.equal(result.kind,'card');
  assert.equal(result.card.quantity,12);
  assert.equal(result.card.desired_date_text,'20 ноября');
  assert.deepEqual(result.card.missing_fields,['contact','delivery_address']);
  assert.equal(result.card.status,'needs_clarification');
});
test('unknown budget remains null and requires clarification',async t => {
  const result = await call(t,{output_text:JSON.stringify({...base,budget_rub:null})});
  assert.equal(result.card.budget_rub,null);
  assert.ok(result.card.missing_fields.includes('budget_rub'));
});
for (const quantity of [-1,0,1.5]) test(`invalid quantity ${quantity}`,async t => {
  const result = await call(t,{output_text:JSON.stringify({...base,quantity})});
  assert.equal(result.kind,'validation_error'); assert.equal(result.card,undefined);
});
test('negative budget rejected',async t => assert.equal((await call(t,{output_text:JSON.stringify({...base,budget_rub:-1})})).kind,'validation_error'));
test('refusal separated from card',async t => {
  const result = await call(t,{output:[{type:'message',content:[{type:'refusal',refusal:'test'}]}]});
  assert.equal(result.kind,'refusal'); assert.equal(result.card,undefined);
});
test('incomplete separated even if JSON looks valid',async t => {
  const result = await call(t,{status:'incomplete',output_text:JSON.stringify(base)});
  assert.equal(result.kind,'incomplete'); assert.equal(result.card,undefined);
});
for (const raw of [{...base,extra:true},{...base,quantity:'12'},'{invalid', {...base,status:'saved'}]) test('schema mismatch rejected',async t => {
  const result = await call(t,{output_text:typeof raw==='string'?raw:JSON.stringify(raw)});
  assert.equal(result.kind,'schema_error'); assert.equal(result.card,undefined);
});
test('complete draft and agreed date can be ready for review',async t => {
  const result = await call(t,{output_text:JSON.stringify({...base,contact:'телефон клиента',delivery_address:'точный адрес',desired_date_text:'по согласованию'})});
  assert.equal(result.card.status,'ready_for_review');
});
