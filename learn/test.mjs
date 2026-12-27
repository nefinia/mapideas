import {DatabaseSync} from 'node:sqlite';
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {connector} from './connector.js';
const db=new DatabaseSync(':memory:');
db.exec("create table users(id text primary key,role text); insert into users values('owner','member')");
const env={LEARN_USER_ID:'owner',DB:{prepare(q){const stmt=db.prepare(q);return {run:()=>stmt.run(),bind:(...args)=>({first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})})}}}};
const root='https://mapideas.org';
function call(path,body,token,user='owner'){
 const headers={origin:root};
 if(token)headers.authorization='Bearer '+token;
 return connector(new Request(root+'/learn/'+path,{method:body?'POST':'GET',headers,body}),env,async()=>({id:user}))
}
const v='v'.repeat(48);
const redirect_uri='https://claude.ai/api/mcp/auth_callback';
const query=new URLSearchParams({response_type:'code',client_id:'learn-0',redirect_uri,code_challenge_method:'S256',code_challenge:createHash('sha256').update(v).digest('base64url'),state:'xyz'});
const auth='authorize?'+query;
const approval=new URLSearchParams({allow:'yes'});
assert.equal((await call('register',JSON.stringify({redirect_uris:['https://example.org']}))).status,400);
assert.equal((await call(auth,approval,null,'other')).status,403);
assert.equal((await call('mcp','{}')).status,401);
const url=new URL((await call(auth,approval)).headers.get('location'));
assert.equal(url.searchParams.get('state'),'xyz');
const form=new URLSearchParams({code:url.searchParams.get('code'),grant_type:'authorization_code',code_verifier:v,client_id:'learn-0',redirect_uri});
const token=(await (await call('token',form)).json()).access_token;
assert.ok(token);
assert.equal((await call('token',form)).status,400);
const rpc=(method,params)=>call('mcp',JSON.stringify({jsonrpc:'2.0',id:1,method,params}),token);
assert.equal((await (await rpc('tools/list')).json()).result.tools.length,1);
const lesson={concepts:'Harmonics, Sound',title:'Sound',body:'Overtones',question:'Which?',why:'Reason',next:'Next?',choices:['A','B','C'],correct:1};
for(let i=1;i<=2;i++){
 const response=await rpc('tools/call',{name:'save_lesson',arguments:lesson});
 assert.equal((await response.json()).result.isError,false);
 const row=db.prepare('SELECT * FROM learn_state').get();
 assert.equal(row.rev,i);assert.equal(JSON.parse(row.data).length,i);
}
db.exec('DELETE FROM learn_grants');
assert.equal((await rpc('tools/list')).status,401);
console.log('Passed grant, access, append, replay and revocation tests');
