import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../app.js';
import {catalogTool} from '../catalog.js';
import {normalizeProductName} from '../product-name.js';
const card = {product:'Луна 01',color:'белый',quantity:12,budget_rub:60000,desired_date_text:'20 ноября',contact:null,delivery_address:null,missing_fields:[],status:'needs_clarification'};
async function fixture(t, changes = {}, bad = null) {
  let calls = 0;
  const source = {...card,...changes};
  const client = {responses:{create:async params => {
    calls++;
    if (calls === 1) return {status:'completed',output_text:JSON.stringify(source)};
    if (calls === 2) {
      assert.deepEqual(params.tool_choice,{type:'function',name:'get_catalog_item'});
      assert.deepEqual(params.tools,[catalogTool]);
      assert.equal(params.parallel_tool_calls,false);
      return {id:'first-test-id',status:'completed',output:[{type:'function_call',name:bad?.name || 'get_catalog_item',call_id:'call-test',arguments:bad?.args || JSON.stringify({product_name:source.product})}]};
    }
    assert.equal(calls,3);
    assert.equal(params.tool_choice,'none');
    assert.deepEqual(params.tools,[]);
    const result = params.input.find(x => x.type === 'function_call_output');
    assert.equal(result.call_id,'call-test');
    assert.equal(params.input[1].type,'function_call');
    assert.equal(JSON.parse(result.output).found,normalizeProductName(source.product) === normalizeProductName('Луна 01'));
    return {id:'second-test-id',status:'completed',output_text:'Тестовое объяснение. Сумма 1 рубль не является источником расчёта.',output:[]};
  }}};
  const server = createApp({configured:true,client});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = async (path,data) => fetch(origin+path,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(data)});
  const built = await (await post('/api/card',{text:'Текст'})).json();
  return {origin,post,calls:() => calls,check:(text='Текст') => post('/api/check-catalog',{text,card_id:built.card_id})};
}
test('real local endpoint, normalized exact matching and hotel calculation',async t => {
  const app = await fixture(t);
  const endpoint = await (await fetch(app.origin+'/api/catalog?product_name='+encodeURIComponent('  ЛУНА   01  '))).json();
  assert.equal(endpoint.price_rub,5900);
  const data = await (await app.check()).json();
  assert.equal(data.calculation.total_rub,70800);
  assert.equal(data.calculation.over_budget_rub,10800);
  assert.equal(data.calculation.shortage_qty,4);
  assert.equal(data.source.quantity,12);
  assert.equal(data.catalog.delivery_date,null);
  assert.ok(data.calculation.questions.some(x => x.includes('не подтверждён')));
  assert.equal(data.count,3);
  assert.equal(data.trace.at(-1).response_id,'second-test-id');
});
test('absent item has no substitute or fabricated calculation',async t => {
  const app = await fixture(t,{product:'Луна 02'});
  const data = await (await app.check()).json();
  assert.deepEqual(data.catalog,{found:false});
  assert.equal(data.calculation.total_rub,null);
});
test('budget absent, total still calculated',async t => {
  const app = await fixture(t,{budget_rub:null});
  const data = await (await app.check()).json();
  assert.equal(data.calculation.total_rub,70800);
  assert.equal(data.calculation.over_budget_rub,null);
  assert.equal(data.calculation.budget_comparison,'unavailable');
});
test('color mismatch is explicit',async t => {
  const app = await fixture(t,{color:'чёрный'});
  assert.equal((await (await app.check()).json()).calculation.color_mismatch,true);
});
for (const bad of [{name:'create_lead'},{args:'{"product_name":"Другой товар"}'},{args:'{"product_name":"Луна 01","extra":true}'},{args:'not json'}]) test('invalid tool rejected before execution and second model request',async t => {
  const app = await fixture(t,{},bad);
  const result = await app.check(); assert.equal(result.status,502);
  assert.equal(app.calls(),2);
  assert.equal((await result.json()).catalog,undefined);
});
test('stale source rejected without model call',async t => {
  const app = await fixture(t);
  assert.equal((await app.check('Новый текст')).status,409);
  assert.equal(app.calls(),1);
});
test('regression: model returns lamps with quoted model name',async t => {
  const app = await fixture(t,{product:'лампы «Луна 01»'});
  const response = await app.check();
  assert.equal(response.status,200);
  const data = await response.json();
  assert.equal(data.source.product,'Луна 01');
  assert.equal(data.catalog.found,true);
  assert.equal(data.calculation.total_rub,70800);
  assert.equal(data.calculation.over_budget_rub,10800);
  assert.equal(data.calculation.shortage_qty,4);
  const local = await (await fetch(app.origin+'/api/catalog?product_name='+encodeURIComponent('лампы «Луна 01»'))).json();
  assert.equal(local.found,true);
});
for (const product of ['лампы «Луна 02»','Луна','Луна 01 Pro','другая лампа «Луна 01»','лампы «Луна 01» или «Луна 02»']) test(`no approximate substitution: ${product}`,async t => {
  const app = await fixture(t,{product});
  const data = await (await app.check()).json();
  assert.equal(data.catalog.found,false);
  assert.equal(data.calculation.total_rub,null);
});
