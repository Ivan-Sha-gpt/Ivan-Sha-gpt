import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findPossibleDuplicates} from '../crm.js';
const snapshot = {card_id:'new-card',version:'new-version',text:'Нужны 12 белых ламп «Луна 01» для отеля.\n',card:{product:'Луна 01',color:'белый',quantity:12,budget_rub:60000,desired_date_text:'к 20 ноября',contact:null,delivery_address:null},catalog:{price_rub:5900,available_qty:8},calculation:{total_rub:70800}};
const prior = {lead_id:'previous-lead',operation_id:'previous-operation',created_at:'2026-12-09T13:03:08.451Z',snapshot:{...structuredClone(snapshot),card_id:'old-card',version:'old-version'}};
test('same request on another day with different IDs warns without assuming customer identity',()=>{
  const matches=findPossibleDuplicates([prior],snapshot);
  assert.equal(matches.length,1);
  assert.equal(matches[0].lead_id,'previous-lead');
  assert.equal(matches[0].customer_match,'unknown_contact');
  assert.equal(matches[0].match,'same_message');
  assert.equal(matches[0].token,undefined);
});
test('formatting changes and changed stock/price do not hide duplicate request',()=>{
  const next=structuredClone(snapshot);next.text='Другими словами о той же покупке';next.card.product='лампы «Луна 01»';next.card.color=' БЕЛЫЙ ';next.catalog={price_rub:6500,available_qty:4};next.calculation.total_rub=78000;
  assert.equal(findPossibleDuplicates([prior],next)[0].match,'same_request_fields');
});
test('different known contacts are separate customers; same contact is reported',()=>{
  const first=structuredClone(prior);first.snapshot.card.contact='buyer@example.test';
  const next=structuredClone(snapshot);next.card.contact='other@example.test';
  assert.deepEqual(findPossibleDuplicates([first],next),[]);
  next.card.contact=' BUYER@example.test ';
  assert.equal(findPossibleDuplicates([first],next)[0].customer_match,'same_contact');
});
test('changed quantity or budget with different message is not identical need',()=>{
  for(const change of [{quantity:8},{budget_rub:50000},{product:'Луна 02'}]){
    const next=structuredClone(snapshot);Object.assign(next.card,change);next.text='Новое сообщение клиента';
    assert.deepEqual(findPossibleDuplicates([prior],next),[]);
  }
});
test('empty history and unrelated historic records do not warn',()=>{
  assert.deepEqual(findPossibleDuplicates([],snapshot),[]);
  assert.deepEqual(findPossibleDuplicates([{lead_id:'legacy'}],snapshot),[]);
});
