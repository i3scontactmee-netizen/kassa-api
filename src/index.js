// Kassa Cloud — API (Cloudflare Workers + D1). Les données sont synchronisées par enregistrements ;
// en cas de conflit, la modification la plus récente (champ « u ») l'emporte.
const DAY=864e5,ITER=50000,AL='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const COLS=['agents','products','cl','sales','pays','exps','reqs','closes','log','alerts','mv','set','shop','last'];
const te=new TextEncoder();
const b64=u=>{let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)};
const ub=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',te.encode(s)));
const rnd=n=>[...crypto.getRandomValues(new Uint8Array(n))].map(x=>AL[x%AL.length]).join('');
const tok=()=>b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
const norm=c=>String(c||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const J=(o,s,h)=>new Response(JSON.stringify(o),{status:s||200,headers:{'content-type':'application/json',...h}});
const Q=(env,sql,...a)=>env.DB.prepare(sql).bind(...a);
async function pbk(pin,salt){const k=await crypto.subtle.importKey('raw',te.encode(pin),'PBKDF2',false,['deriveBits']);return b64(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:ub(salt),iterations:ITER,hash:'SHA-256'},k,256)))}
async function blocked(env,k,max,win){const r=await Q(env,'SELECT n,t FROM attempts WHERE k=?',k).first();return !!r&&Date.now()-r.t<win*1000&&r.n>=max}
async function fail(env,k,win){const now=Date.now(),r=await Q(env,'SELECT n,t FROM attempts WHERE k=?',k).first();if(!r||now-r.t>=win*1000)await Q(env,'INSERT INTO attempts(k,n,t) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET n=1,t=excluded.t',k,now).run();else await Q(env,'UPDATE attempts SET n=n+1 WHERE k=?',k).run()}
async function owners(env,sid){const rs=(await Q(env,"SELECT data FROM records WHERE shop_id=? AND coll='agents' AND del=0",sid).all()).results,o=[];for(const r of rs){try{const a=JSON.parse(r.data);if(a.r=='owner'&&!a.off&&!a.del&&a.ps&&a.ph)o.push(a)}catch(e){}}return o}
async function ownerOk(env,sid,pin){pin=String(pin||'');if(!/^\d{5}$/.test(pin))return false;for(const a of await owners(env,sid))if(await pbk(pin,a.ps)===a.ph)return true;return false}
async function newDevice(env,shopId,label,tier,exp,fresh){
 const m=await Q(env,'SELECT COALESCE(MAX(dn),0) m FROM devices WHERE shop_id=?',shopId).first(),c=await Q(env,'SELECT COUNT(*) c FROM devices WHERE shop_id=? AND revoked=0',shopId).first();
 if(c.c>=(+env.MAX_DEVICES||8))return null;
 const id=rnd(12),t=tok(),dn=m.m+1,now=Date.now();
 await Q(env,'INSERT INTO devices(id,shop_id,dn,token_hash,label,created_at,last_seen) VALUES(?,?,?,?,?,?,?)',id,shopId,dn,await sha(t),String(label||'').slice(0,60),now,now).run();
 return{shop:shopId,device:id,token:t,dn,expires:exp,tier,fresh:!!fresh}}
async function auth(req,env){const a=req.headers.get('authorization')||'',d=req.headers.get('x-device')||'',t=a.startsWith('Bearer ')?a.slice(7):'';if(!t||!d)return null;
 const dv=await Q(env,'SELECT * FROM devices WHERE id=?',d).first();if(!dv||dv.revoked||await sha(t)!==dv.token_hash)return null;
 const sh=await Q(env,'SELECT * FROM shops WHERE id=?',dv.shop_id).first();if(!sh)return null;
 if(Date.now()-(dv.last_seen||0)>60000)await Q(env,'UPDATE devices SET last_seen=? WHERE id=?',Date.now(),dv.id).run();return{dv,sh}}
async function activate(env,b,ip){
 if(await blocked(env,'ip:'+ip,15,3600))return J({error:'locked'},429);
 const code=norm(b.code),h=await sha('kassa-pro|'+code),lic=code.length==16?await Q(env,'SELECT * FROM licenses WHERE code_hash=?',h).first():null;
 if(!lic){await fail(env,'ip:'+ip,3600);return J({error:'invalid_code'},404)}
 const now=Date.now();
 if(!lic.shop_id){const id=rnd(12),exp=now+lic.days*DAY;
  await env.DB.batch([Q(env,'INSERT INTO shops(id,tier,created_at,expires_at,license_hash) VALUES(?,?,?,?,?)',id,lic.tier,now,exp,h),Q(env,'UPDATE licenses SET shop_id=?,activated_at=? WHERE code_hash=? AND shop_id IS NULL',id,now,h)]);
  return J(await newDevice(env,id,b.label,lic.tier,exp,true))}
 const sh=await Q(env,'SELECT * FROM shops WHERE id=?',lic.shop_id).first();
 if((await owners(env,sh.id)).length){ // boutique déjà créée : le code du patron est exigé pour ajouter ce téléphone
  if(!b.pin)return J({error:'need_pin'},409);
  const k='pin:'+sh.id;if(await blocked(env,k,8,3600))return J({error:'locked'},429);
  if(!await ownerOk(env,sh.id,b.pin)){await fail(env,k,3600);return J({error:'bad_pin'},403)}}
 const d=await newDevice(env,sh.id,b.label,sh.tier,sh.expires_at,false);return d?J(d):J({error:'max_devices'},403)}
async function enrollCreate(env,A,b){const k='pin:'+A.sh.id;if(await blocked(env,k,8,3600))return J({error:'locked'},429);
 if(!await ownerOk(env,A.sh.id,b.pin)){await fail(env,k,3600);return J({error:'bad_pin'},403)}
 const code=rnd(8),exp=Date.now()+15*60000;await Q(env,'DELETE FROM enrollments WHERE expires_at<?',Date.now()).run();
 await Q(env,'INSERT INTO enrollments(code_hash,shop_id,expires_at) VALUES(?,?,?)',await sha('enr|'+code),A.sh.id,exp).run();return J({code,expires:exp})}
async function enrollUse(env,b,ip){if(await blocked(env,'ip:'+ip,15,3600))return J({error:'locked'},429);
 const code=norm(b.code),h=await sha('enr|'+code),e=code.length==8?await Q(env,'SELECT * FROM enrollments WHERE code_hash=?',h).first():null;
 if(!e||e.expires_at<Date.now()){await fail(env,'ip:'+ip,3600);return J({error:'invalid_code'},404)}
 const sh=await Q(env,'SELECT * FROM shops WHERE id=?',e.shop_id).first(),d=await newDevice(env,sh.id,b.label,sh.tier,sh.expires_at,false);
 if(!d)return J({error:'max_devices'},403);await Q(env,'DELETE FROM enrollments WHERE code_hash=?',h).run();return J(d)}
async function revoke(env,A,b){const k='pin:'+A.sh.id;if(await blocked(env,k,8,3600))return J({error:'locked'},429);
 if(!await ownerOk(env,A.sh.id,b.pin)){await fail(env,k,3600);return J({error:'bad_pin'},403)}
 await Q(env,'UPDATE devices SET revoked=1 WHERE id=? AND shop_id=?',String(b.id||''),A.sh.id).run();return J({ok:true})}
async function renew(env,A,b,ip){if(await blocked(env,'ip:'+ip,15,3600))return J({error:'locked'},429);
 const code=norm(b.code),h=await sha('kassa-pro|'+code),lic=code.length==16?await Q(env,'SELECT * FROM licenses WHERE code_hash=?',h).first():null;
 if(!lic){await fail(env,'ip:'+ip,3600);return J({error:'invalid_code'},404)}if(lic.shop_id)return J({error:'used'},409);
 const now=Date.now(),exp=Math.max(now,A.sh.expires_at)+lic.days*DAY;
 await env.DB.batch([Q(env,'UPDATE shops SET expires_at=?,tier=? WHERE id=?',exp,lic.tier,A.sh.id),Q(env,'UPDATE licenses SET shop_id=?,activated_at=? WHERE code_hash=? AND shop_id IS NULL',A.sh.id,now,h)]);
 return J({expires:exp,tier:lic.tier})}
async function status(env,A){const d=(await Q(env,'SELECT id,dn,label,created_at,last_seen,revoked FROM devices WHERE shop_id=? ORDER BY dn',A.sh.id).all()).results;
 return J({now:Date.now(),expires:A.sh.expires_at,tier:A.sh.tier,device:A.dv.id,devices:d})}
async function sync(env,A,b){const now=Date.now(),sid=A.sh.id,ops=Array.isArray(b.ops)?b.ops.slice(0,500):[],since=Math.max(0,+b.since||0);
 if(ops.length&&A.sh.expires_at<now)return J({error:'expired',expires:A.sh.expires_at},402);
 const st=[];
 for(const o of ops){if(!o||!COLS.includes(o.coll))continue;const id=String(o.id==null?'':o.id).slice(0,64);if(!id)continue;
  const data=JSON.stringify(o.data||{});if(data.length>65536)continue;const u=Math.min(Math.max(0,+o.u||0),now+60000);
  st.push(Q(env,'INSERT INTO records(shop_id,coll,id,data,u,del,ts) VALUES(?,?,?,?,?,?,?) ON CONFLICT(shop_id,coll,id) DO UPDATE SET data=excluded.data,u=excluded.u,del=excluded.del,ts=excluded.ts WHERE excluded.u>records.u',sid,o.coll,id,data,u,o.del?1:0,now))}
 for(let i=0;i<st.length;i+=50)await env.DB.batch(st.slice(i,i+50));
 const L=1000,rows=(await Q(env,'SELECT coll,id,data,u,del,ts FROM records WHERE shop_id=? AND ts>? ORDER BY ts LIMIT ?',sid,since,L+1).all()).results,more=rows.length>L;if(more)rows.pop();
 return J({now,expires:A.sh.expires_at,changes:rows.map(r=>({coll:r.coll,id:r.id,data:JSON.parse(r.data),u:r.u,del:r.del})),more,next:more?rows[rows.length-1].ts:now})}
async function route(req,env){const p=new URL(req.url).pathname;
 if(p=='/api/ping')return J({ok:true,v:1});
 if(req.method!='POST'&&p!='/api/status')return J({error:'not_found'},404);
 if(+req.headers.get('content-length')>2e6)return J({error:'too_large'},413);
 let b={};if(req.method=='POST'){try{b=await req.json()}catch(e){return J({error:'bad_json'},400)}}
 const ip=req.headers.get('cf-connecting-ip')||'?';
 if(p=='/api/activate')return activate(env,b,ip);
 if(p=='/api/enroll/use')return enrollUse(env,b,ip);
 const A=await auth(req,env);if(!A)return J({error:'auth'},401);
 if(p=='/api/status')return status(env,A);
 if(p=='/api/sync')return sync(env,A,b);
 if(p=='/api/renew')return renew(env,A,b,ip);
 if(p=='/api/enroll/create')return enrollCreate(env,A,b);
 if(p=='/api/device/revoke')return revoke(env,A,b);
 return J({error:'not_found'},404)}
export default{async fetch(req,env){
 const o=req.headers.get('origin')||'',al=(env.ALLOWED_ORIGIN||'*').split(',').map(s=>s.trim()),origin=al.includes('*')?'*':(al.includes(o)?o:al[0]);
 const C={'access-control-allow-origin':origin,'access-control-allow-headers':'content-type,authorization,x-device','access-control-allow-methods':'GET,POST,OPTIONS','access-control-max-age':'86400',vary:'origin'};
 if(req.method=='OPTIONS')return new Response(null,{status:204,headers:C});
 try{const r=await route(req,env),h=new Headers(r.headers);Object.entries(C).forEach(([k,v])=>h.set(k,v));return new Response(r.body,{status:r.status,headers:h})}
 catch(e){console.log('ERR',e&&e.message);return J({error:'server'},500,C)}}};
