'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {templateFor,membershipSchema,membershipMedia,safeSampleUrl}=require('./membership-media.cjs');
const E={WHATSAPP_WABA_ID:'waba',WHATSAPP_PHONE_NUMBER_ID:'phone'};
const sample='https://scontent.whatsapp.net/example';
const png=Buffer.from([137,80,78,71,13,10,26,10,1,2,3]);
test('only use the correct transition template',()=>{
 assert.equal(templateFor('BRONZE','SILVER').name,'soloflow_membership_silver_v1');
 assert.equal(templateFor('SILVER','GOLD').name,'soloflow_membership_upgrade_v1');
 assert.equal(templateFor('GOLD','PLATINUM').name,'soloflow_membership_platinum_v1');
 assert.equal(templateFor('SILVER','PLATINUM'),null);
});
test('fetch approved header example and reject static URL or wrong body',async()=>{
 const t={name:'soloflow_membership_upgrade_v1',language:'en',status:'APPROVED',components:[{type:'HEADER',format:'IMAGE',example:{header_handle:[sample]}},{type:'BODY',text:'Congratulations, {{1}}! Your membership has been upgraded from {{2}} to {{3}}.'},{type:'BUTTONS',buttons:[{type:'URL',url:'https://sourcing.center/c/{{1}}'}]}]};
 const fetcher=async()=>Response.json({data:[t]});
 assert.equal((await membershipSchema(E,{},'SILVER','GOLD',fetcher)).sampleUrl,sample);
 t.components[2].buttons[0].url='https://sourcing.center/c/%7B%7B1%7D%7D{{1}}';
 assert.equal((await membershipSchema(E,{},'SILVER','GOLD',fetcher)).sampleUrl,sample);
 t.components[2].buttons[0].url='https://sourcing.center';
 assert.equal(await membershipSchema(E,{},'SILVER','GOLD',fetcher),null);
});
test('send exact retrieved image bytes and never generate fallback',async()=>{
 let calls=0;
 const auth={Authorization:'Bearer private'};
 const fetcher=async(url,options)=>{
   calls++;
   if(calls===1){assert.equal(url,sample);assert.equal(options.headers,undefined);assert.equal(options.redirect,'error');return new Response(png,{headers:{'content-type':'image/png'}});}
   assert.equal(options.headers,auth);
   assert.deepEqual(Buffer.from(await options.body.get('file').arrayBuffer()),png);
   return Response.json({id:'media'});
 };
 assert.deepEqual(await membershipMedia(E,'GOLD',{sampleUrl:sample},auth,fetcher),{id:'media'});
 assert.equal(calls,2);
 await assert.rejects(membershipMedia(E,'GOLD',{},auth,()=>{throw Error('unexpected request');}),/sample image unavailable/);
 assert.equal(safeSampleUrl('https://scontent.whatsapp.net.evil.test/image'),null);
 assert.equal(safeSampleUrl('4::opaque'),null);
});
