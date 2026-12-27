// Single-user beta. Only the two chat clients can receive a grant.
// Bearer credentials are opaque, stored hashed and bound to this resource.
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{"Cache-Control":"no-store",...headers}});
const bad=()=>json({error:"invalid_request"},400);
const random=()=>crypto.randomUUID()+crypto.randomUUID();
async function digest(s){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
const callbacks=['https://claude.ai/api/mcp/auth_callback','https://chatgpt.com/connector_platform_oauth_redirect'];
const scope='learn:append';
const str={type:'string',minLength:1,maxLength:1800};
const properties={concepts:{...str,description:'Two or three concise concepts separated by commas'},title:str,body:str,question:str,choices:{type:'array',items:str,minItems:3,maxItems:3},correct:{type:'integer',minimum:0,maximum:2,description:'Zero-based answer index'},why:str,next:str};
const tool={name:'save_lesson',description:'Only on explicit request, save one concise lesson from this discussion to the user’s private Map of Ideas. Include an application quiz, explanation and follow-up question. Omit unrelated chat details.',inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}};
export async function grants(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS learn_grants (hash TEXT PRIMARY KEY, uid TEXT, kind TEXT, expires INTEGER, data TEXT)').run();
}
export async function connector(req,env,getUser){
 const url=new URL(req.url), root=url.origin, path=url.pathname, resource=root+'/learn/mcp';
 const issuer='/.well-known/oauth-authorization-server',meta='/.well-known/oauth-protected-resource';
 const db=env.DB, method=req.method;
 if(path===meta||path===meta+'/learn/mcp')return json({resource,authorization_servers:[root],scopes_supported:[scope]});
 if(path===issuer)return json({issuer:root,authorization_endpoint:root+'/learn/authorize',token_endpoint:root+'/learn/token',registration_endpoint:root+'/learn/register',response_types_supported:['code'],grant_types_supported:['authorization_code'],token_endpoint_auth_methods_supported:['none'],scopes_supported:[scope],code_challenge_methods_supported:['S256'],authorization_response_iss_parameter_supported:true});
 if(Number(req.headers.get('content-length'))>32000)return bad();
 const read=async()=>req.json().catch(()=>null);
 if(path==='/learn/register'&&method==='POST'){
  const b=await read(), r=b?.redirect_uris;
  if(!Array.isArray(r)||r.length!==1||!callbacks.includes(r[0]))return bad();
  return json({client_id:'learn-'+callbacks.indexOf(r[0]),redirect_uris:r,token_endpoint_auth_method:'none',grant_types:['authorization_code'],response_types:['code'],scope},201)
 }
 if(!env.LEARN_USER_ID)return json({error:'Learn is closed'},403);
 const uid=env.LEARN_USER_ID;
 const grant=async(kind,data,ttl)=>{
  const raw=random();
  await db.prepare('DELETE FROM learn_grants WHERE expires<=?').bind(Date.now()).run();
  await db.prepare('INSERT INTO learn_grants VALUES(?,?,?,?,?)').bind(await digest(raw),uid,kind,Date.now()+ttl,JSON.stringify(data)).run();
  return raw
 };
 if(path==='/learn/authorize'){
  const user=await getUser(req,env);
  if(user?.id!==uid)return new Response('Sign in to Map of Ideas in another tab with the Learn account, then reload this page.',{status:403});
  const q=url.searchParams, client=q.get('client_id'),redirect=q.get('redirect_uri'), challenge=q.get('code_challenge');
  if(!callbacks.includes(redirect)||client!=='learn-'+callbacks.indexOf(redirect)||q.get('response_type')!=='code'||q.get('code_challenge_method')!=='S256'||!/^[\w-]{43}$/.test(challenge||'')||(q.has('resource')&&q.get('resource')!==resource)||(q.get('scope')||scope)!==scope)return bad();
  if(method==='GET')return new Response('<meta name="viewport" content="width=device-width"><main style="max-width:460px;margin:12vh auto;font:18px/1.5 system-ui"><h1>Map of Ideas</h1><p>Allow '+new URL(redirect).hostname+' to add private lessons to Learn for 24 hours? It cannot read or change existing ideas. Revoke access from Connect at any time.</p><form method="post"><button name="allow" value="yes">Allow saving lessons</button> <a href="/learn">Cancel</a></form></main>',{headers:{'content-type':'text/html;charset=utf-8','Content-Security-Policy':"frame-ancestors 'none'; script-src 'none'; base-uri 'none'",'cache-control':'no-store','referrer-policy':'no-referrer'}});
  if(method!=='POST'||req.headers.get('origin')!==root||(await req.formData()).get('allow')!=='yes')return bad();
  await grants(db);
  const out=new URL(redirect);
  out.searchParams.set('code',await grant('code',{client,redirect,challenge,resource},90000));
  out.searchParams.set('iss',root);
  if(q.has('state'))out.searchParams.set('state',q.get('state'));
  return Response.redirect(out,303)
 }
 if(path==='/learn/token'&&method==='POST'){
  const b=await req.formData(),v=b.get('code_verifier');
  if(b.get('grant_type')!=='authorization_code'||!/^[-._~a-zA-Z0-9]{43,128}$/.test(v||'')||(b.has('resource')&&b.get('resource')!==resource))return bad();
  await grants(db);
  const row=await db.prepare("DELETE FROM learn_grants WHERE hash=? AND uid=? AND kind='code' AND expires>? RETURNING data").bind(await digest(b.get('code')),uid,Date.now()).first();
  const info=JSON.parse(row?.data||'{}');
  if(info.client!==b.get('client_id')||info.redirect!==b.get('redirect_uri')||info.resource!==resource||info.challenge!==await digest(v))return json({error:'invalid_grant'},400);
  return json({access_token:await grant('token',{resource},86400000),token_type:'Bearer',expires_in:86400,scope})
 }
 if(path!=='/learn/mcp')return bad();
 if(method!=='POST')return new Response(null,{status:405,headers:{Allow:'POST'}});
 if(req.headers.has('origin')&&![root,'https://chatgpt.com','https://claude.ai'].includes(req.headers.get('origin')))return bad();
 const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
 const denied=()=>json({error:'unauthorized'},401,{'WWW-Authenticate':'Bearer resource_metadata="'+root+meta+'/learn/mcp", scope="'+scope+'"'});
 if(!token)return denied();
 await grants(db);
 const row=await db.prepare("SELECT data FROM learn_grants JOIN users ON users.id=uid WHERE hash=? AND uid=? AND kind='token' AND expires>? AND users.role!='blocked'").bind(await digest(token),uid,Date.now()).first();
 if(!row||JSON.parse(row.data).resource!==resource)return denied();
 const b=await read();if(!b||b.jsonrpc!=='2.0')return bad();
 if(b.id===undefined)return new Response(null,{status:202});
 const result=r=>json({jsonrpc:'2.0',id:b.id,result:r});
 if(b.method==='initialize')return result({protocolVersion:['2025-11-25','2025-06-18','2025-03-26'].includes(b.params?.protocolVersion)?b.params.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'Map of Ideas Learn',version:'0.1.0'}});
 if(b.method==='ping')return result({});
 if(b.method==='tools/list')return result({tools:[tool]});
 if(b.method!=='tools/call'||b.params?.name!==tool.name)return json({jsonrpc:'2.0',id:b.id,error:{code:-32601,message:'Unknown method or tool'}});
 const a=b.params.arguments,reply=(text,isError=true)=>result({isError,content:[{type:'text',text}]});
 const ok=s=>typeof s==='string'&&s.trim()&&s.length<=1800;
 if(!a||Object.keys(a).length!==8||!['concepts','title','body','question','why','next'].every(k=>ok(a[k]))||!Array.isArray(a.choices)||a.choices.length!==3||!a.choices.every(ok)||![0,1,2].includes(a.correct))return reply('Check the lesson fields and three answer choices.');
 const item=JSON.stringify({...a,tag:'From chat',id:crypto.randomUUID()});
 await db.prepare('CREATE TABLE IF NOT EXISTS learn_state (uid TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL)').run();
 const saved=await db.prepare("INSERT INTO learn_state VALUES(?,1,json_array(json(?))) ON CONFLICT(uid) DO UPDATE SET data=json_insert(data,'$[#]',json(?)),rev=rev+1 WHERE length(CAST(data AS BLOB))+length(CAST(? AS BLOB))<895000").bind(uid,item,item,item).run();
 return saved.meta.changes?reply('Lesson saved. Open '+root+'/learn and select My map.',false):reply('Map is full.')
}
