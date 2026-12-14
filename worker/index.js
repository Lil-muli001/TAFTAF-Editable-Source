const pageTemplate = __APP_PAGE__;
const pageAssets = __PAGE_ASSETS__;
const heroImagePath = __HERO_IMAGE_PATH__;
const logoImagePath = __LOGO_IMAGE_PATH__;
const allowedTypes = new Set(['sale','rent','short_stay']);
const allowedCategories = new Set(['apartment','house','villa','airbnb','land','plot','commercial','office']);
const countyCatalog = __COUNTY_CATALOG__;
const countyKey = (value) => typeof value==='string'?value.trim().toLowerCase().replace(/['’ -]/g,''):'';
const countyByKey = new Map(countyCatalog.counties.map(name=>[countyKey(name),name]));
const legacyCountyByTown = new Map(Object.entries(countyCatalog.legacyTowns));
const countyForCity = (city) => countyByKey.get(countyKey(city))||legacyCountyByTown.get(countyKey(city))||null;
const companyDomain = '@taftaf.co.ke';
const imageTypes = new Map([['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']]);
const maxImageBytes = 8 * 1024 * 1024;
const maxImagesPerListing = 8;

function json(body,status=200,extra){
  const headers=new Headers(extra);
  headers.set('cache-control','no-store');
  return Response.json(body,{status,headers});
}

async function readBytes(request,maxBytes){
  if(Number(request.headers.get('content-length')||0)>maxBytes)throw new Error('Request is too large.');
  const reader=request.body?.getReader();
  if(!reader)throw new Error('Request body is required.');
  const bytes=new Uint8Array(maxBytes);
  let size=0;
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      if(size+value.byteLength>maxBytes){
        await reader.cancel();
        throw new Error('Request is too large.');
      }
      bytes.set(value,size);
      size+=value.byteLength;
    }
  }finally{reader.releaseLock();}
  return bytes.subarray(0,size);
}

async function readJson(request,maxBytes=64000){
  const bytes=await readBytes(request,maxBytes);
  try{return JSON.parse(new TextDecoder().decode(bytes));}
  catch{throw new Error('Request body must be valid JSON.');}
}

function ensureSameOrigin(request){
  if(request.headers.get('origin')!==new URL(request.url).origin)throw new Error('Cross-origin requests are not allowed.');
}

const encoder = new TextEncoder();
const hex = (bytes) => Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
const fromHex = (value) => Uint8Array.from(value.match(/../g),byte=>parseInt(byte,16));
const randomHex = (size) => hex(crypto.getRandomValues(new Uint8Array(size)));
const digest = async (value) => hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
const isSecret = (value) => typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
async function networkKey(env,value){
  if(!isSecret(env.REQUEST_HASH_KEY))return digest(value);
  const key=await crypto.subtle.importKey('raw',fromHex(env.REQUEST_HASH_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(value)));
}
const normalized = (value) => typeof value==='string'?value.trim().toLowerCase():'';
const validUsername = (value) => /^[a-z0-9][a-z0-9._-]{2,39}$/.test(value);
const validPassword = (value) => typeof value==='string'&&value.length>=15&&value.length<=128;
const seconds = () => Math.floor(Date.now()/1000);
const sessionLifetime = 8*60*60;
const idleLifetime = 30*60;
const deviceLifetime = 90*24*60*60;
const limitWindow = 15*60;
const passwordVersion = 'pbkdf2-sha256-100000+hmac-sha256-v1';

function adminEntry(env,role){
  const key=role==='super_admin'?env.SUPER_ADMIN_ENTRY_KEY:env.ADMIN_ENTRY_KEY;
  return isSecret(key)&&env.ADMIN_ENTRY_KEY!==env.SUPER_ADMIN_ENTRY_KEY?`/staff/${key}`:'';
}

function cookiePolicy(request){
  const {protocol,hostname}=new URL(request.url);
  if(protocol==='https:')return {prefix:'__Host-taftaf-',secure:'; Secure'};
  if(protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(hostname))return {prefix:'taftaf-local-',secure:''};
  return null;
}

function adminCookie(request,type,token,maxAge){
  const {prefix,secure}=cookiePolicy(request);
  return `${prefix}${type}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure}`;
}

function cookieToken(request,type){
  const policy=cookiePolicy(request);
  if(!policy)return '';
  const prefix=`${policy.prefix}${type}=`;
  const token=request.headers.get('cookie')?.split(';').map(value=>value.trim()).find(value=>value.startsWith(prefix))?.slice(prefix.length);
  return isSecret(token)?token:'';
}

async function identityFor(request,env,touch=false){
  const token=cookieToken(request,'admin'),device=cookieToken(request,'device');
  if(!token||!device||!env.DB)return null;
  const [tokenHash,deviceHash]=await Promise.all([digest(token),digest(device)]);
  const time=seconds();
  if(touch){
    await env.DB.prepare(`UPDATE admin_sessions SET last_active_at=? WHERE token_hash=? AND device_hash=?
      AND expires_at>? AND last_active_at>? AND last_active_at<?`).bind(time,tokenHash,deviceHash,time,time-idleLifetime,time).run();
  }
  return env.DB.prepare(`SELECT a.id,a.name,a.username,a.email,a.role,a.must_change_password AS mustChangePassword,
      MIN(s.expires_at,s.last_active_at+?) AS expiresAt
    FROM admin_sessions s JOIN admin_accounts a ON a.id=s.account_id
    WHERE s.token_hash=? AND s.device_hash=? AND s.expires_at>? AND s.last_active_at>? AND a.status='active'`)
    .bind(idleLifetime,tokenHash,deviceHash,time,time-idleLifetime).first();
}

const hasAdminAccess = (user) => Boolean(user&&!user.mustChangePassword);

function adminSession(user){
  if(!user)return {authenticated:false,role:'customer'};
  const {name,username,email,role,mustChangePassword,expiresAt}=user;
  return {authenticated:true,name,username,email,role,mustChangePassword:Boolean(mustChangePassword),expiresAt,serverTime:seconds()};
}

async function passwordKey(password,salt,pepper){
  const [passwordMaterial,pepperKey]=await Promise.all([
    crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']),
    crypto.subtle.importKey('raw',fromHex(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
  ]);
  // The native Workers API caps each PBKDF2 operation at 100,000 iterations.
  const derived=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:fromHex(salt),iterations:100000},passwordMaterial,256);
  return {pepperKey,derived};
}

async function hashPassword(password,pepper){
  const salt=randomHex(16);
  const {pepperKey,derived}=await passwordKey(password,salt,pepper);
  const hash=hex(await crypto.subtle.sign('HMAC',pepperKey,derived));
  return `${passwordVersion}$${salt}$${hash}`;
}

async function verifyPassword(password,stored,pepper){
  const [version,salt,hash]=(stored||'').split('$');
  const valid=version===passwordVersion&&/^[a-f0-9]{32}$/.test(salt)&&isSecret(hash);
  const {pepperKey,derived}=await passwordKey(password,valid?salt:'0'.repeat(32),pepper);
  const matched=await crypto.subtle.verify('HMAC',pepperKey,fromHex(valid?hash:'0'.repeat(64)),derived);
  return valid&&matched;
}

async function setupCodeMatches(code,expectedHash){
  if(!isSecret(code)||!isSecret(expectedHash))return false;
  const actualHash=await digest(code);
  let difference=0;
  for(let index=0;index<64;index++)difference|=actualHash.charCodeAt(index)^expectedHash.charCodeAt(index);
  return difference===0;
}

function accountDetails(payload){
  const name=typeof payload?.name==='string'?payload.name.trim():'';
  const username=normalized(payload?.username);
  const submittedEmail=normalized(payload?.email);
  const handle=payload?.emailHandle===undefined&&submittedEmail.endsWith(companyDomain)?submittedEmail.slice(0,-companyDomain.length):normalized(payload?.emailHandle);
  const password=payload?.password;
  if(name.length<2||name.length>100)throw new Error('Enter a name between 2 and 100 characters.');
  if(!validUsername(username))throw new Error('Use a username of 3 to 40 letters, numbers, periods, underscores or hyphens. Start with a letter or number.');
  if(handle.length>64||!/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(handle))throw new Error('Enter the company email handle before @taftaf.co.ke. Use letters, numbers, periods, underscores, or hyphens.');
  if(!validPassword(password))throw new Error('Use a password between 15 and 128 characters.');
  return {name,username,email:`${handle}${companyDomain}`,password};
}

async function reserveAttempt(env,key,limit){
  const time=seconds();
  return env.DB.prepare(`INSERT INTO admin_login_limits (key,expires_at,attempts) VALUES (?,?,1)
    ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END,
    expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END
    WHERE expires_at<=? OR attempts<? RETURNING attempts`)
    .bind(key,time+limitWindow,time,time,time,limit).first();
}

async function limitAuthRequest(request,env,role){
  const ip=request.headers.get('cf-connecting-ip')||'unknown';
  const key=await networkKey(env,`${role}:network:${ip}`);
  return reserveAttempt(env,key,30);
}

const tooManyAttempts = () => json({error:'Too many attempts. Wait 15 minutes and try again.'},429,{'retry-after':String(limitWindow)});
const setupExists = (env) => env.DB.prepare("SELECT 1 FROM admin_accounts WHERE role='super_admin'").first();

async function createAccount(env,role,payload,actor=null){
  let details;
  let contact;
  try{details=accountDetails(payload);contact=contactDetails(payload,details.email);}catch(error){return {response:json({error:error.message},400)};}
  const {name,username,email,password}=details;
  const passwordHash=await hashPassword(password,env.ADMIN_PASSWORD_PEPPER);
  const id=crypto.randomUUID();
  const statements=[env.DB.prepare(`INSERT INTO admin_accounts (id,name,username,email,role,password_hash,must_change_password,created_by,contact_email,contact_phone)
    VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id,name,username,email,role,must_change_password AS mustChangePassword`)
    .bind(id,name,username,email,role,passwordHash,role==='admin'?1:0,actor,contact.email,contact.phone)];
  if(actor)statements.push(auditStatement(env,actor,'account.created',null,id,true));
  const [inserted]=await env.DB.batch(statements);
  const user=inserted.results?.[0];
  if(user)return {user};
  const message=role==='super_admin'?'Super admin setup is already complete.':'This username or email is already in use.';
  return {response:json({error:message},409)};
}

async function sessionCredentials(request){
  const token=randomHex(32),device=cookieToken(request,'device')||randomHex(32);
  const [tokenHash,deviceHash]=await Promise.all([digest(token),digest(device)]);
  return {token,device,tokenHash,deviceHash};
}

function sessionStatements(env,user,passwordHash,session,time,event){
  return [
    env.DB.prepare(`INSERT INTO admin_sessions (token_hash,account_id,expires_at,last_active_at,device_hash)
      SELECT ?,id,?,?,? FROM admin_accounts WHERE id=? AND password_hash=? AND status='active'`)
      .bind(session.tokenHash,time+sessionLifetime,time,session.deviceHash,user.id,passwordHash),
    auditStatement(env,user.id,event,null,null,true),
    env.DB.prepare(`INSERT INTO admin_devices (account_id,device_hash,first_sign_in_at,last_sign_in_at)
      SELECT account_id,device_hash,?,? FROM admin_sessions WHERE token_hash=?
      ON CONFLICT(account_id,device_hash) DO UPDATE SET last_sign_in_at=excluded.last_sign_in_at`)
      .bind(time,time,session.tokenHash)
  ];
}

function signedIn(request,user,session,time){
  const headers=new Headers();
  headers.append('set-cookie',adminCookie(request,'admin',session.token,sessionLifetime));
  headers.append('set-cookie',adminCookie(request,'device',session.device,deviceLifetime));
  return json(adminSession({...user,expiresAt:time+idleLifetime}),200,headers);
}

async function newSession(request,env,user,passwordHash){
  const session=await sessionCredentials(request);
  const time=seconds();
  const [inserted]=await env.DB.batch([
    ...sessionStatements(env,user,passwordHash,session,time,'auth.signed_in'),
    env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash IN (SELECT token_hash FROM admin_sessions WHERE expires_at<=? LIMIT 100)').bind(time),
    env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash IN (SELECT token_hash FROM admin_sessions WHERE last_active_at<=? LIMIT 100)').bind(time-idleLifetime),
    env.DB.prepare('DELETE FROM admin_devices WHERE rowid IN (SELECT rowid FROM admin_devices WHERE last_sign_in_at<=? LIMIT 100)').bind(time-deviceLifetime),
    env.DB.prepare('DELETE FROM admin_login_limits WHERE key IN (SELECT key FROM admin_login_limits WHERE expires_at<=? LIMIT 100)').bind(time)
  ]);
  if(!inserted.meta.changes)return json({error:'Your credentials changed. Sign in again.'},409);
  return signedIn(request,user,session,time);
}

async function changeTemporaryPassword(request,env,role,password){
  const user=await identityFor(request,env);
  if(!user||user.role!==role||!user.mustChangePassword)return json({error:'Sign in with your temporary password first.'},403);
  if(!validPassword(password))return json({error:'Use a password between 15 and 128 characters.'},400);
  const account=await env.DB.prepare('SELECT password_hash FROM admin_accounts WHERE id=? AND must_change_password=1').bind(user.id).first();
  if(!account)return json({error:'Your credentials changed. Sign in again.'},409);
  if(await verifyPassword(password,account.password_hash,env.ADMIN_PASSWORD_PEPPER))return json({error:'Choose a password different from your temporary password.'},400);
  const passwordHash=await hashPassword(password,env.ADMIN_PASSWORD_PEPPER);
  const session=await sessionCredentials(request),time=seconds();
  const [updated,,inserted]=await env.DB.batch([
    env.DB.prepare("UPDATE admin_accounts SET password_hash=?,must_change_password=0 WHERE id=? AND password_hash=? AND must_change_password=1 AND status='active'")
      .bind(passwordHash,user.id,account.password_hash),
    env.DB.prepare('DELETE FROM admin_sessions WHERE account_id IN (SELECT id FROM admin_accounts WHERE id=? AND password_hash=?)').bind(user.id,passwordHash),
    ...sessionStatements(env,user,passwordHash,session,time,'auth.password_changed')
  ]);
  if(!updated.meta.changes||!inserted.meta.changes)return json({error:'Your credentials changed. Sign in again.'},409);
  return signedIn(request,{...user,mustChangePassword:false},session,time);
}

async function handleAdminAuth(request,env,role,action){
  if(!env.DB||!isSecret(env.ADMIN_PASSWORD_PEPPER))return json({error:'Admin sign-in is unavailable.'},503);
  if(!cookiePolicy(request))return json({error:'Admin sign-in requires HTTPS.'},403);
  if(action==='status'&&request.method==='GET'&&role==='super_admin'){
    return json({setupRequired:isSecret(env.ADMIN_SETUP_CODE_SHA256)&&!await setupExists(env)});
  }
  if(request.method!=='POST')return json({error:'Endpoint unavailable.'},404);
  try{ensureSameOrigin(request);}catch(error){return json({error:error.message},403);}
  if(action==='logout'){
    const user=await identityFor(request,env);
    if(user)await env.DB.batch([
      env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash=?').bind(await digest(cookieToken(request,'admin'))),
      auditStatement(env,user.id,'auth.signed_out',null,null,true)
    ]);
    return json({authenticated:false},200,{'set-cookie':adminCookie(request,'admin','',0)});
  }
  if(!await limitAuthRequest(request,env,role))return tooManyAttempts();
  let payload;
  try{payload=await readJson(request,4096);}catch(error){return json({error:error.message},400);}
  if(action==='setup'&&role==='super_admin'){
    if(await setupExists(env))return json({error:'Super admin setup is already complete.'},409);
    if(!await setupCodeMatches(payload?.code,env.ADMIN_SETUP_CODE_SHA256))return json({error:'The setup code is invalid.'},403);
    const result=await createAccount(env,role,payload);
    return result.response||json({created:true},201);
  }
  if(action==='password')return changeTemporaryPassword(request,env,role,payload?.password);
  if(action!=='login')return json({error:'Endpoint unavailable.'},404);

  const username=normalized(payload?.username);
  const password=payload?.password;
  const invalid=()=>json({error:'The username or password is incorrect.'},401);
  if(!validUsername(username)||!validPassword(password))return invalid();
  const key=await digest(`${role}:account:${username}`);
  if(!await reserveAttempt(env,key,8))return tooManyAttempts();
  const user=await env.DB.prepare(`SELECT id,name,username,email,role,password_hash,must_change_password AS mustChangePassword
    FROM admin_accounts WHERE username=? AND role=? AND status='active'`).bind(username,role).first();
  if(!await verifyPassword(password,user?.password_hash,env.ADMIN_PASSWORD_PEPPER))return invalid();
  await env.DB.prepare('DELETE FROM admin_login_limits WHERE key=?').bind(key).run();
  return newSession(request,env,user,user.password_hash);
}

function contactDetails(payload,fallbackEmail=''){
  const email=normalized(payload?.contactEmail)||fallbackEmail;
  const rawPhone=typeof payload?.contactPhone==='string'?payload.contactPhone.trim():'',phone=rawPhone.replace(/[ ()-]/g,'');
  if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Enter a valid public contact email.');
  if(phone&&!/^\+[1-9][0-9]{6,14}$/.test(phone))throw new Error('Enter a phone number with its country code, for example +254 712 345 678.');
  return {email,phone:phone||null};
}

async function manageContact(request,env,user){
  if(request.method==='GET'){
    const contact=await env.DB.prepare('SELECT name,COALESCE(contact_email,email) AS email,contact_phone AS phone FROM admin_accounts WHERE id=?').bind(user.id).first();
    return json({contact});
  }
  if(request.method!=='PUT')return json({error:'Method not allowed.'},405,{allow:'GET, PUT'});
  let contact;
  try{contact=contactDetails(await readJson(request,4096));}catch(error){return json({error:error.message},400);}
  await env.DB.batch([
    env.DB.prepare("UPDATE admin_accounts SET contact_email=?,contact_phone=? WHERE id=? AND status='active'").bind(contact.email,contact.phone,user.id),
    auditStatement(env,user.id,'profile.contact_updated',null,null,true)
  ]);
  return json({contact:{name:user.name,...contact}});
}

async function manageAdmins(request,env,user){
  if(user.role!=='super_admin')return json({error:'Super admin access required.'},403);
  if(request.method==='GET'){
    const {results}=await env.DB.prepare(`WITH inventory AS (
      SELECT o.owner_id,COUNT(*) AS listings,SUM(l.status='active') AS activeListings FROM listing_ownership o
      JOIN listings l ON l.id=o.listing_id GROUP BY o.owner_id
    ), views AS (
      SELECT o.owner_id,COUNT(*) AS views30d FROM page_events e JOIN listing_ownership o ON o.listing_id=e.listing_id
      WHERE e.event_type='view' AND e.created_at>=datetime('now','-30 days') GROUP BY o.owner_id
    ), leads AS (
      SELECT o.owner_id,COUNT(*) AS inquiries30d FROM inquiries q JOIN listing_ownership o ON o.listing_id=q.listing_id
      WHERE q.created_at>=datetime('now','-30 days') GROUP BY o.owner_id
    ), sign_ins AS (
      SELECT actor_id,unixepoch(MAX(created_at)) AS lastSignIn FROM admin_audit WHERE action='auth.signed_in' GROUP BY actor_id
    )
    SELECT a.id,a.name,a.username,a.email,a.status,COALESCE(i.listings,0) AS listings,COALESCE(i.activeListings,0) AS activeListings,
      COALESCE(v.views30d,0) AS views30d,COALESCE(q.inquiries30d,0) AS inquiries30d,d.lastSignIn
    FROM admin_accounts a LEFT JOIN inventory i ON i.owner_id=a.id LEFT JOIN views v ON v.owner_id=a.id
    LEFT JOIN leads q ON q.owner_id=a.id LEFT JOIN sign_ins d ON d.actor_id=a.id
    WHERE a.role='admin' ORDER BY (a.status='deleted'),a.name,a.id`).all();
    return json({admins:results,entry:adminEntry(env,'admin')});
  }
  if(request.method!=='POST')return json({error:'Method not allowed.'},405,{allow:'GET, POST'});
  if(!isSecret(env.ADMIN_PASSWORD_PEPPER)||!adminEntry(env,'admin'))return json({error:'Admin account setup is unavailable.'},503);
  let payload;
  try{payload=await readJson(request,4096);}catch(error){return json({error:error.message},400);}
  const result=await createAccount(env,'admin',payload,user.id);
  if(result.response)return result.response;
  const {name,username,email}=result.user;
  return json({admin:{name,username,email}},201);
}

async function manageAdmin(request,env,user,id,section){
  if(user.role!=='super_admin')return json({error:'Super admin access required.'},403);
  const account=await env.DB.prepare("SELECT id,name,status FROM admin_accounts WHERE id=? AND role='admin'").bind(id).first();
  if(!account)return json({error:'Admin account not found.'},404);
  if(request.method==='GET'&&section==='performance')return json(await analytics(env,id));
  if(request.method==='GET'&&section==='activity'){
    const {results}=await env.DB.prepare(`SELECT log.action,log.created_at AS createdAt,log.actor_id=? AS performedByAdmin,
      l.title AS listingTitle,log.listing_id AS listingId
      FROM admin_audit log LEFT JOIN listings l ON l.id=log.listing_id
      WHERE log.actor_id=? OR log.target_account_id=? ORDER BY log.created_at DESC,log.rowid DESC LIMIT 100`).bind(id,id,id).all();
    return json({activities:results});
  }
  if(account.status==='deleted')return json({error:'This account has been deleted.'},409);

  let update,action,tempPassword;
  if(request.method==='POST'&&section==='password'){
    if(!isSecret(env.ADMIN_PASSWORD_PEPPER))return json({error:'Password reset is unavailable.'},503);
    tempPassword=randomHex(16);
    const passwordHash=await hashPassword(tempPassword,env.ADMIN_PASSWORD_PEPPER);
    update=env.DB.prepare("UPDATE admin_accounts SET password_hash=?,must_change_password=1 WHERE id=? AND role='admin' AND status<>'deleted'").bind(passwordHash,id);
    action='account.password_reset';
  }else if(request.method==='PATCH'&&!section){
    let payload;
    try{payload=await readJson(request,1024);}catch(error){return json({error:error.message},400);}
    const status=payload?.status;
    if(!['active','suspended','revoked'].includes(status))return json({error:'Choose a valid account status.'},400);
    const events={active:'account.restored',suspended:'account.suspended',revoked:'account.revoked'};
    update=env.DB.prepare("UPDATE admin_accounts SET status=? WHERE id=? AND role='admin' AND status<>'deleted' AND status<>?").bind(status,id,status);
    action=events[status];
  }else if(request.method==='DELETE'&&!section){
    update=env.DB.prepare(`UPDATE admin_accounts SET status='deleted',name='Deleted admin',username=?,email=?,password_hash='!',
      contact_email=NULL,contact_phone=NULL WHERE id=? AND role='admin' AND status<>'deleted'`)
      .bind(`~del-${id.replaceAll('-','')}`,`${id}@deleted.invalid`,id);
    action='account.deleted';
  }else{
    return json({error:'Endpoint unavailable.'},404);
  }
  const auditId=crypto.randomUUID();
  const statements=[update,auditStatement(env,user.id,action,null,id,true,auditId),
    env.DB.prepare('DELETE FROM admin_sessions WHERE account_id=? AND EXISTS (SELECT 1 FROM admin_audit WHERE id=?)').bind(id,auditId)];
  if(action==='account.deleted')statements.push(env.DB.prepare("DELETE FROM admin_devices WHERE account_id=? AND EXISTS (SELECT 1 FROM admin_accounts WHERE id=? AND status='deleted')").bind(id,id));
  const [result]=await env.DB.batch(statements);
  if(!result.meta.changes)return json({error:'That account has already changed. Refresh and try again.'},409);
  return json(tempPassword?{temporaryPassword:tempPassword}:{updated:true});
}

function parseAmenities(value){try{const list=JSON.parse(value||'[]');return Array.isArray(list)?list:[];}catch{return [];}}
const asListing = (row) => {
  if(!row)return null;
  const {owner_id,description,...listing}=row;
  return {...listing,county:row.county||countyForCity(row.city),desc:description,price:Number(row.price),beds:Number(row.beds||0),baths:Number(row.baths||0),views:Number(row.views||0),featured:Boolean(row.featured),amenities:parseAmenities(row.amenities),...(row.inquiryCount!==undefined?{inquiryCount:Number(row.inquiryCount)}:{}),...(row.imageCount!==undefined?{imageCount:Number(row.imageCount)}:{})};
};
function publicListing(row){
  const {id,title,type,category,price,period,place,city,county,address,beds,baths,size,img,desc,featured,amenities}=asListing(row);
  return {id,title,type,category,price,period,place,city,county,address,beds,baths,size,img,desc,featured,amenities};
}
function validId(value){return /^[A-Za-z0-9_-]{1,80}$/.test(value||'');}
function text(value,max){return typeof value==='string'?value.trim().slice(0,max):'';}
function normalizeListing(input,existing=null){
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Enter valid property details.');
  const town=text(input.city,100);
  const county=input.county===undefined?existing?.county||countyForCity(town||existing?.city):countyByKey.get(countyKey(input.county));
  if(!county&&(input.county!==undefined||!existing))throw new Error('Select a county in Kenya.');
  const place=text(input.place,100),city=town||county||existing?.city||'';
  const address=text(input.address||[...new Set([place,city,county].filter(Boolean))].join(', '),220);
  const item={title:text(input.title,160),type:text(input.type,20),category:text(input.category,30),price:Number(input.price),period:text(input.period,12),place,city,county:county||null,address,beds:Number(input.beds||0),baths:Number(input.baths||0),size:text(input.size,60),img:text(input.img,500),desc:text(input.desc,5000),amenities:Array.isArray(input.amenities)?input.amenities.map(value=>text(value,60)).filter(Boolean).slice(0,20):[],featured:Boolean(input.featured),status:text(input.status||'active',20)};
  if(!item.title||!allowedTypes.has(item.type)||!allowedCategories.has(item.category)||!Number.isFinite(item.price)||item.price<1||item.price>100000000000||!item.place||!item.city||!item.desc)throw new Error('Check the required fields, category and price.');
  if(!['','month','night'].includes(item.period)||!['active','draft','archived'].includes(item.status)||!Number.isInteger(item.beds)||item.beds<0||item.beds>100||!Number.isInteger(item.baths)||item.baths<0||item.baths>100)throw new Error('Check the listing status, price period and room counts.');
  if(item.img&&!item.img.startsWith('/media/')){let url;try{url=new URL(item.img);}catch{throw new Error('Photo URL must be valid.');}if(url.protocol!=='https:')throw new Error('Photo URL must use HTTPS.');}
  return item;
}
function auditStatement(env,actorId,action,listingId=null,targetId=null,ifChanged=false,id=crypto.randomUUID()){
  return env.DB.prepare(`INSERT INTO admin_audit (id,actor_id,action,listing_id,target_account_id,created_at)
    SELECT ?,?,?,?,?,CURRENT_TIMESTAMP${ifChanged?' WHERE changes()>0':''}`).bind(id,actorId,action,listingId,targetId);
}

const officeContact={name:'TAFTAF Commercial Agency',email:'info@taftaf.co.ke',phone:'+254726548454'};
const ownerCondition=(ownerId,column)=>ownerId?` AND ${column} IN (SELECT listing_id FROM listing_ownership WHERE owner_id=?)`:'';
const listingScope=(user)=>user.role==='super_admin'?null:user.id;
const canAccessListing=(user,ownerId)=>hasAdminAccess(user)&&(user.role==='super_admin'||user.id===ownerId);

function scopedStatement(env,sql,ownerId,column,tail=''){
  const statement=env.DB.prepare(`${sql}${ownerCondition(ownerId,column)}${tail}`);
  return ownerId?statement.bind(ownerId):statement;
}

function accessibleListing(env,user,id){
  const ownerId=listingScope(user);
  const sql=`SELECT id,img,city,county FROM listings WHERE id=?${ownerCondition(ownerId,'id')}`;
  return env.DB.prepare(sql).bind(...(ownerId?[id,ownerId]:[id])).first();
}

async function listingContact(env,listingId){
  return await env.DB.prepare(`SELECT a.name,COALESCE(a.contact_email,a.email) AS email,a.contact_phone AS phone
    FROM listing_ownership o JOIN admin_accounts a ON a.id=o.owner_id WHERE o.listing_id=? AND a.status='active'`).bind(listingId).first()||officeContact;
}
function imageUrl(row){return {...row,url:`/media/${row.id}`,sizeBytes:Number(row.byte_size),byte_size:undefined};}
async function imagesFor(env,listingId){const rows=await env.DB.prepare('SELECT id,content_type,byte_size,sort_order,created_at FROM property_images WHERE listing_id=? ORDER BY sort_order,created_at').bind(listingId).all();return (rows.results||[]).map(imageUrl);}
const adminListingSelect=`SELECT l.*,
  (SELECT COUNT(*) FROM inquiries i WHERE i.listing_id=l.id) AS inquiryCount,
  (SELECT COUNT(*) FROM property_images p WHERE p.listing_id=l.id) AS imageCount
  FROM listings l`;
async function publicListings(env,url,limit=250){
  const where=["status='active'"];const values=[];
  for(const key of ['type','category']){const value=text(url.searchParams.get(key),100);if(value){where.push(`${key} = ?`);values.push(value);}}
  const city=text(url.searchParams.get('city'),100).toLowerCase();
  if(city){where.push('(lower(city)=? OR lower(place)=?)');values.push(city,city);}
  const countyParam=url.searchParams.get('county');
  if(countyParam){
    const county=countyByKey.get(countyKey(countyParam));
    if(!county)return [];
    const legacyKeys=[countyKey(county),...Object.keys(countyCatalog.legacyTowns).filter(town=>legacyCountyByTown.get(town)===county)];
    const cityKey="lower(replace(replace(replace(replace(trim(city),char(8217),''),char(39),''),'-',''),' ',''))";
    where.push(`(county=? OR (county IS NULL AND ${cityKey} IN (${legacyKeys.map(()=>'?').join(',')})))`);
    values.push(county,...legacyKeys);
  }
  const min=Number(url.searchParams.get('min')),max=Number(url.searchParams.get('max'));
  if(Number.isFinite(min)&&min>0){where.push('price >= ?');values.push(min);}if(Number.isFinite(max)&&max>0){where.push('price <= ?');values.push(max);}
  const query=(url.searchParams.get('q')||'').trim().slice(0,100);
  if(query){where.push("instr(lower(title||' '||place||' '||city||' '||coalesce(county,'')||' '||category||' '||description),lower(?))>0");values.push(query);}
  const sort=url.searchParams.get('sort'),order=sort==='low'?'price ASC':sort==='high'?'price DESC':'created_at DESC';
  const result=await env.DB.prepare(`SELECT * FROM listings WHERE ${where.join(' AND ')} ORDER BY featured DESC, ${order} LIMIT ?`).bind(...values,limit).all();
  return (result.results||[]).map(publicListing);
}

const publishedListing=(env,id)=>env.DB.prepare("SELECT * FROM listings WHERE id=? AND status='active'").bind(id).first();

async function recordPublicView(request,env,id){
  try{ensureSameOrigin(request);}catch(error){return json({error:error.message},403);}
  const interval=Math.floor(seconds()/900);
  const ip=request.headers.get('cf-connecting-ip')||'unknown';
  const eventId=await networkKey(env,`public-view:${interval}:${id}:${isSecret(env.REQUEST_HASH_KEY)?ip:'unconfigured'}`);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO page_events (id,event_type,listing_id,created_at)
      SELECT ?,'view',id,CURRENT_TIMESTAMP FROM listings WHERE id=? AND status='active' ON CONFLICT(id) DO NOTHING`).bind(eventId,id),
    env.DB.prepare('UPDATE listings SET views=views+1 WHERE id=? AND changes()>0').bind(id)
  ]);
  return new Response(null,{status:204});
}
async function rateLimitInquiry(env,request,scope=''){
  const ip=request.headers.get('cf-connecting-ip')||'unknown',day=new Date().toISOString().slice(0,10);
  const key=await networkKey(env,`${scope}${day}:${ip}`);
  return env.DB.prepare(`INSERT INTO request_limits (key,day,requests) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET requests=requests+1 WHERE request_limits.requests<8 RETURNING requests`).bind(key,day).first();
}

const contactEmailPattern=/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const contactValue=(value)=>typeof value==='string'?value.trim():'';
function contactRelayUrl(env){
  if(!isSecret(env.CONTACT_RELAY_TOKEN))return null;
  try{
    const url=new URL(env.CONTACT_RELAY_URL);
    return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;
  }catch{return null;}
}

async function emailContactMessage(env,relayUrl,item){
  let status='failed';
  try{
    const response=await fetch(relayUrl,{
      method:'POST',signal:AbortSignal.timeout(8000),redirect:'error',
      headers:{'x-taftaf-relay-key':env.CONTACT_RELAY_TOKEN,'content-type':'application/json'},
      body:JSON.stringify(item)
    });
    if(response.ok&&(await response.json()).accepted===true)status='accepted';
  }catch{}
  await env.DB.prepare('UPDATE contact_messages SET email_status=? WHERE id=?').bind(status,item.id).run();
}

async function submitContactMessage(request,env,ctx){
  try{ensureSameOrigin(request);}catch(error){return json({error:error.message},403);}
  let payload;
  try{payload=await readJson(request,16000);}catch(error){return json({error:error.message},400);}
  const id=contactValue(payload?.submissionId),name=contactValue(payload?.name).replace(/\s+/g,' ');
  const email=contactValue(payload?.email),subject=contactValue(payload?.subject).replace(/\s+/g,' '),message=contactValue(payload?.message);
  if(contactValue(payload?.website))return json({received:true},201);
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))return json({error:'Reopen the contact form and try again.'},400);
  if(name.length<2||name.length>100)return json({error:'Enter your name.'},400);
  if(email.length>254||!contactEmailPattern.test(email))return json({error:'Enter a valid email address.'},400);
  if(subject.length<3||subject.length>120||message.length<5||message.length>3000)return json({error:'Enter a subject and a message within the form limits.'},400);
  const existing=await env.DB.prepare('SELECT id FROM contact_messages WHERE id=?').bind(id).first();
  if(existing)return json({received:true},200);
  if(!await rateLimitInquiry(env,request,'contact/'))return json({error:'This connection has reached today’s contact message limit. Try again tomorrow.'},429);
  const relayUrl=contactRelayUrl(env);
  const inserted=await env.DB.prepare(`INSERT INTO contact_messages (id,name,email,subject,message,email_status)
    VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id,name,email,subject,message,relayUrl?'pending':'dashboard').first();
  if(inserted&&relayUrl){
    const delivery=emailContactMessage(env,relayUrl,{id,name,email,subject,message});
    if(ctx?.waitUntil)ctx.waitUntil(delivery);
    else await delivery;
  }
  return json({received:true},inserted?201:200);
}
async function analytics(env,ownerId=null){
  const [listingRow,inquiryRow,viewRow,dailyRows,categoryRows,topRows]=await Promise.all([
    scopedStatement(env,"SELECT COUNT(*) AS total,SUM(status='active') AS active FROM listings WHERE 1",ownerId,'id').first(),
    scopedStatement(env,"SELECT COUNT(*) AS total,SUM(status='new') AS fresh FROM inquiries WHERE created_at>=datetime('now','-30 days')",ownerId,'listing_id').first(),
    scopedStatement(env,"SELECT COUNT(*) AS total FROM page_events WHERE event_type='view' AND created_at>=datetime('now','-30 days')",ownerId,'listing_id').first(),
    scopedStatement(env,"SELECT date(created_at) AS day,COUNT(*) AS views FROM page_events WHERE event_type='view' AND created_at>=date('now','-13 days')",ownerId,'listing_id',' GROUP BY date(created_at) ORDER BY day').all(),
    scopedStatement(env,"SELECT category,COUNT(*) AS count FROM listings WHERE status='active'",ownerId,'id',' GROUP BY category ORDER BY count DESC').all(),
    scopedStatement(env,`${adminListingSelect} WHERE 1`,ownerId,'l.id',' ORDER BY l.views DESC,l.created_at DESC LIMIT 5').all()
  ]);
  const dailyMap=new Map((dailyRows.results||[]).map(row=>[row.day,Number(row.views)]));
  const dailyViews=Array.from({length:14},(_,index)=>{const date=new Date();date.setUTCDate(date.getUTCDate()-13+index);const day=date.toISOString().slice(0,10);return {day,dayLabel:new Intl.DateTimeFormat('en-KE',{day:'numeric',month:'short',timeZone:'UTC'}).format(date),views:dailyMap.get(day)||0};});
  const views30d=Number(viewRow?.total||0),inquiries30d=Number(inquiryRow?.total||0);
  return {metrics:{totalListings:Number(listingRow?.total||0),activeListings:Number(listingRow?.active||0),newInquiries:Number(inquiryRow?.fresh||0),inquiries30d,views30d,conversionRate:views30d?Math.round((inquiries30d/views30d)*1000)/10:0},dailyViews,categories:categoryRows.results||[],topListings:(topRows.results||[]).map(asListing)};
}
function imageFormat(bytes){
  if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return 'image/jpeg';
  if(bytes.length>=8&&bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47&&bytes[4]===0x0d&&bytes[5]===0x0a&&bytes[6]===0x1a&&bytes[7]===0x0a)return 'image/png';
  if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
  return '';
}
async function uploadImage(request,env,listingId,user){
  if(!env.BUCKET)return json({error:'Image storage is not connected.'},503);
  if(Number(request.headers.get('content-length')||0)>maxImageBytes+65536)return json({error:'Choose an image smaller than 8 MB.'},413);
  const listing=await accessibleListing(env,user,listingId);if(!listing)return json({error:'Listing not found.'},404);
  const current=await env.DB.prepare('SELECT id,sort_order FROM property_images WHERE listing_id=? ORDER BY sort_order,created_at').bind(listingId).all();
  if((current.results||[]).length>=maxImagesPerListing)return json({error:'A listing can have up to 8 images.'},400);
  const contentType=request.headers.get('content-type')||'';
  if(!/^multipart\/form-data\s*;/i.test(contentType))return json({error:'Choose a valid image file.'},400);
  let payload;
  try{payload=await readBytes(request,maxImageBytes+65536);}
  catch(error){return json({error:'Choose an image smaller than 8 MB.'},error.message==='Request is too large.'?413:400);}
  let form;
  try{form=await new Response(payload,{headers:{'content-type':contentType}}).formData();}
  catch{return json({error:'Choose a valid image file.'},400);}
  const files=form.getAll('image'),file=files[0];
  if(files.length!==1)return json({error:'Choose one image per upload.'},400);
  if(!file||typeof file.arrayBuffer!=='function'||!file.size)return json({error:'Choose an image file.'},400);
  if(file.size>maxImageBytes)return json({error:'Each image must be 8 MB or smaller.'},413);
  const bytes=new Uint8Array(await file.arrayBuffer()),format=imageFormat(bytes);
  if(!imageTypes.has(format)||format!==file.type)return json({error:'Use a valid JPEG, PNG, or WebP image.'},415);
  const used=new Set((current.results||[]).map(item=>Number(item.sort_order)));
  let sortOrder=0;while(used.has(sortOrder)&&sortOrder<maxImagesPerListing)sortOrder++;
  const id=crypto.randomUUID(),objectKey=`properties/${listingId}/${id}.${imageTypes.get(format)}`;
  await env.BUCKET.put(objectKey,bytes,{httpMetadata:{contentType:format},customMetadata:{listingId,imageId:id}});
  const first=(current.results||[]).length===0,replaceCover=first||!listing.img||!listing.img.startsWith('/media/');
  try{
    const statements=[env.DB.prepare('INSERT INTO property_images (id,listing_id,object_key,content_type,byte_size,sort_order,created_at) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP)').bind(id,listingId,objectKey,format,bytes.byteLength,sortOrder)];
    if(replaceCover)statements.push(env.DB.prepare('UPDATE listings SET img=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(`/media/${id}`,listingId));
    statements.push(auditStatement(env,user.id,'image.uploaded',listingId));
    await env.DB.batch(statements);
  }catch(error){await env.BUCKET.delete(objectKey).catch(()=>{});throw error;}
  return json({image:{id,url:`/media/${id}`,contentType:format,sizeBytes:bytes.byteLength,sortOrder}},201);
}
async function handleApi(request,env,ctx){
  const url=new URL(request.url),path=url.pathname,method=request.method;
  if(!env.DB)return json({error:'The TAFTAF database is not connected yet.'},503);
  if(path==='/api/session'&&method==='GET')return json(adminSession(await identityFor(request,env)));
  if(path==='/api/session/activity'&&method==='POST'){
    try{ensureSameOrigin(request);}catch(error){return json({error:error.message},403);}
    return json(adminSession(await identityFor(request,env,true)));
  }
  if(path==='/api/listings'&&method==='GET'){try{return json({listings:await publicListings(env,url)});}catch{return json({error:'Unable to load properties.'},500);}}
  const listingView=path.match(/^\/api\/listings\/([A-Za-z0-9_-]{1,80})\/view$/);
  if(listingView&&method==='POST')return recordPublicView(request,env,listingView[1]);
  if(path.startsWith('/api/listings/')&&method==='GET'){
    const id=path.slice('/api/listings/'.length);if(!validId(id))return json({error:'Listing not found.'},404);
    const row=await publishedListing(env,id);if(!row)return json({error:'Listing not found.'},404);
    const listing=publicListing(row);
    [listing.images,listing.contact]=await Promise.all([imagesFor(env,id),listingContact(env,id)]);
    return json({listing});
  }
  if(path.startsWith('/media/')&&['GET','HEAD'].includes(method)){
    const id=path.slice('/media/'.length);if(!validId(id)||!env.BUCKET)return new Response('Not found',{status:404});
    const row=await env.DB.prepare(`SELECT p.object_key,p.content_type,p.byte_size,l.status,o.owner_id FROM property_images p
      JOIN listings l ON l.id=p.listing_id JOIN listing_ownership o ON o.listing_id=l.id WHERE p.id=?`).bind(id).first();
    if(!row||!imageTypes.has(row.content_type)||(row.status!=='active'&&!canAccessListing(await identityFor(request,env),row.owner_id)))return new Response('Not found',{status:404});
    const publicImage=row.status==='active';
    const ifNoneMatch=publicImage?request.headers.get('if-none-match'):null;
    const object=method==='HEAD'?await env.BUCKET.head(row.object_key):await env.BUCKET.get(row.object_key,ifNoneMatch?{onlyIf:new Headers({'if-none-match':ifNoneMatch})}:undefined);
    if(!object)return new Response('Not found',{status:404});
    const headers={'content-type':row.content_type,'cache-control':publicImage?'public, no-cache':'private, no-store','content-disposition':'inline',etag:object.httpEtag};
    if(method==='GET'&&!('body' in object))return new Response(null,{status:304,headers});
    headers['content-length']=String(object.size);
    return new Response(method==='HEAD'?null:object.body,{headers});
  }
  if(path==='/api/inquiries'&&method==='POST'){
    try{ensureSameOrigin(request);}catch(error){return json({error:error.message},403);}
    let payload;
    try{payload=await readJson(request,12000);}catch(error){return json({error:error.message},400);}
    if(!payload||typeof payload!=='object'||Array.isArray(payload))return json({error:'Enter valid inquiry details.'},400);
    try{
      if(text(payload.website,200))return json({received:true},201);
      const item={listingId:text(payload.listingId,80),name:text(payload.name,100),email:text(payload.email,254).toLowerCase(),phone:text(payload.phone,30),message:text(payload.message,2000)};
      if(!/^\+?[0-9 ()-]+$/.test(item.phone)||!/^\d{7,15}$/.test(item.phone.replace(/\D/g,'')))return json({error:'Enter a valid phone number to send your inquiry.'},400);
      if(!validId(item.listingId)||item.name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email)||item.message.length<5)return json({error:'Enter your name, a valid email address, and a short message.'},400);
      const property=await env.DB.prepare("SELECT id FROM listings WHERE id=? AND status='active'").bind(item.listingId).first();if(!property)return json({error:'This property is no longer available.'},404);
      if(!await rateLimitInquiry(env,request))return json({error:'Too many inquiries from this connection today. Please contact TAFTAF directly.'},429);
      const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO inquiries (id,listing_id,name,email,phone,message,status,created_at) VALUES (?,?,?,?,?,?,'new',CURRENT_TIMESTAMP)").bind(id,item.listingId,item.name,item.email,item.phone,item.message).run();
      return json({received:true,id},201);
    }catch{return json({error:'Unable to send inquiry. Please try again.'},503);}
  }
  if(path==='/api/contact'&&method==='POST'){
    try{return await submitContactMessage(request,env,ctx);}
    catch{return json({error:'TAFTAF could not receive your message. Please try again.'},503);}
  }
  if(path.startsWith('/api/admin/')){
    if(method!=='GET'){try{ensureSameOrigin(request);}catch(error){return json({error:error.message},403);}}
    const user=await identityFor(request,env,method!=='GET');
    if(!hasAdminAccess(user))return json({error:'Admin access required.'},403);
    const ownerId=listingScope(user);
    if(path==='/api/admin/contact-messages'&&method==='GET'){
      if(user.role!=='super_admin')return json({error:'Super admin access required.'},403);
      const {results}=await env.DB.prepare(`SELECT id,name,email,subject,message,email_status AS emailStatus,created_at AS createdAt
        FROM contact_messages ORDER BY created_at DESC,id DESC LIMIT 250`).all();
      return json({messages:results,emailEnabled:Boolean(contactRelayUrl(env))});
    }
    if(path==='/api/admin/accounts')return manageAdmins(request,env,user);
    const accountMatch=path.match(/^\/api\/admin\/accounts\/([A-Za-z0-9_-]+)(?:\/(activity|performance|password))?$/);
    if(accountMatch)return manageAdmin(request,env,user,accountMatch[1],accountMatch[2]);
    if(path==='/api/admin/contact')return manageContact(request,env,user);
    if(path==='/api/admin/overview'&&method==='GET')return json(await analytics(env,ownerId));
    if(path==='/api/admin/listings'&&method==='GET'){
      const result=await scopedStatement(env,`${adminListingSelect} WHERE 1`,ownerId,'l.id',' ORDER BY l.created_at DESC LIMIT 500').all();
      const listings=(result.results||[]).map(asListing);
      return json({listings});
    }
    const imagesMatch=path.match(/^\/api\/admin\/listings\/([A-Za-z0-9_-]+)\/images$/);
    if(imagesMatch&&method==='GET'){
      const listing=await accessibleListing(env,user,imagesMatch[1]);if(!listing)return json({error:'Listing not found.'},404);
      return json({images:await imagesFor(env,imagesMatch[1])});
    }
    if(imagesMatch&&method==='POST'){
      try{return await uploadImage(request,env,imagesMatch[1],user);}catch{return json({error:'Image upload failed. Please try again.'},500);}
    }
    const imageDeleteMatch=path.match(/^\/api\/admin\/listings\/([A-Za-z0-9_-]+)\/images\/([A-Za-z0-9_-]+)$/);
    if(imageDeleteMatch&&method==='DELETE'){
      const [,listingId,imageId]=imageDeleteMatch;
      const listing=await accessibleListing(env,user,listingId);if(!listing)return json({error:'Listing not found.'},404);
      const image=await env.DB.prepare('SELECT id,object_key FROM property_images WHERE id=? AND listing_id=?').bind(imageId,listingId).first();if(!image)return json({error:'Image not found.'},404);
      const next=await env.DB.prepare('SELECT id FROM property_images WHERE listing_id=? AND id<>? ORDER BY sort_order,created_at LIMIT 1').bind(listingId,imageId).first();
      const statements=[env.DB.prepare('DELETE FROM property_images WHERE id=? AND listing_id=?').bind(imageId,listingId)];
      if(listing?.img===`/media/${imageId}`)statements.push(env.DB.prepare('UPDATE listings SET img=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(next?`/media/${next.id}`:'',listingId));
      statements.push(auditStatement(env,user.id,'image.deleted',listingId));
      await env.DB.batch(statements);await env.BUCKET?.delete(image.object_key);
      const images=await imagesFor(env,listingId);
      return json({images,cover:listing?.img===`/media/${imageId}`?(images[0]?.url||''):listing?.img});
    }
    if(path==='/api/admin/listings'&&method==='POST'){
      let item;
      try{item=normalizeListing(await readJson(request));}catch(error){return json({error:error.message},400);}
      try{
        const id=crypto.randomUUID();
        await env.DB.batch([env.DB.prepare(`INSERT INTO listings (id,title,type,category,price,period,place,city,address,beds,baths,size,img,description,amenities,featured,status,owner_id,county,views,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`).bind(id,item.title,item.type,item.category,item.price,item.period,item.place,item.city,item.address,item.beds,item.baths,item.size,item.img,item.desc,JSON.stringify(item.amenities),item.featured?1:0,item.status,user.id,item.county),auditStatement(env,user.id,'listing.created',id)]);
        return json({listing:{id,...item,views:0,images:[]}},201);
      }catch{return json({error:'Unable to create property. Please try again.'},503);}
    }
    const listingMatch=path.match(/^\/api\/admin\/listings\/([A-Za-z0-9_-]+)$/);
    if(listingMatch&&method==='GET'){
      if(!await accessibleListing(env,user,listingMatch[1]))return json({error:'Listing not found.'},404);
      const row=await env.DB.prepare(`${adminListingSelect} WHERE l.id=?`).bind(listingMatch[1]).first();if(!row)return json({error:'Listing not found.'},404);
      const [views30d,inquiries30d]=await Promise.all([env.DB.prepare("SELECT COUNT(*) AS total FROM page_events WHERE listing_id=? AND event_type='view' AND created_at>=datetime('now','-30 days')").bind(row.id).first(),env.DB.prepare("SELECT COUNT(*) AS total FROM inquiries WHERE listing_id=? AND created_at>=datetime('now','-30 days')").bind(row.id).first()]);
      return json({listing:{...asListing(row),createdAt:row.created_at,updatedAt:row.updated_at,views30d:Number(views30d?.total||0),inquiries30d:Number(inquiries30d?.total||0),images:await imagesFor(env,row.id)}});
    }
    if(listingMatch&&['PUT','DELETE'].includes(method)){
      const id=listingMatch[1];
      const existing=await accessibleListing(env,user,id);if(!existing)return json({error:'Listing not found.'},404);
      if(method==='DELETE'){
        const result=await env.DB.batch([env.DB.prepare("UPDATE listings SET status='archived',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(id),auditStatement(env,user.id,'listing.archived',id,null,true)]);
        if(!result[0]?.meta?.changes)return json({error:'Listing not found.'},404);return json({archived:true});
      }
      let item;
      try{item=normalizeListing(await readJson(request),existing);}catch(error){return json({error:error.message},400);}
      try{
        const result=await env.DB.batch([env.DB.prepare('UPDATE listings SET title=?,type=?,category=?,price=?,period=?,place=?,city=?,address=?,beds=?,baths=?,size=?,img=?,description=?,amenities=?,featured=?,status=?,county=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(item.title,item.type,item.category,item.price,item.period,item.place,item.city,item.address,item.beds,item.baths,item.size,item.img,item.desc,JSON.stringify(item.amenities),item.featured?1:0,item.status,item.county,id),auditStatement(env,user.id,'listing.updated',id,null,true)]);
        if(!result[0]?.meta?.changes)return json({error:'Listing not found.'},404);return json({listing:{id,...item}});
      }catch{return json({error:'Unable to update property. Please try again.'},503);}
    }
    if(path==='/api/admin/inquiries'&&method==='GET'){
      const result=await scopedStatement(env,`SELECT i.id,i.name,i.email,i.phone,i.message,i.status,i.created_at AS createdAt,l.id AS listingId,l.title AS listingTitle FROM inquiries i LEFT JOIN listings l ON l.id=i.listing_id WHERE 1`,ownerId,'i.listing_id',' ORDER BY i.created_at DESC LIMIT 250').all();
      return json({inquiries:result.results||[]});
    }
    const inquiryMatch=path.match(/^\/api\/admin\/inquiries\/([A-Za-z0-9_-]+)$/);
    if(inquiryMatch&&method==='PATCH'){
      let payload;
      try{payload=await readJson(request,1024);}catch(error){return json({error:error.message},400);}
      try{
        const status=text(payload?.status,20);if(!['new','resolved'].includes(status))return json({error:'Choose a valid inquiry status.'},400);
        const id=inquiryMatch[1];
        const row=await env.DB.prepare(`SELECT listing_id FROM inquiries WHERE id=?${ownerCondition(ownerId,'listing_id')}`).bind(...(ownerId?[id,ownerId]:[id])).first();
        if(!row)return json({error:'Inquiry not found.'},404);
        await env.DB.batch([env.DB.prepare('UPDATE inquiries SET status=? WHERE id=?').bind(status,id),auditStatement(env,user.id,`inquiry.${status}`,row.listing_id,null,true)]);
        return json({updated:true});
      }
      catch{return json({error:'Unable to update inquiry. Please try again.'},503);}
    }
    return json({error:'Admin endpoint not found.'},404);
  }
  return json({error:'Endpoint not found.'},404);
}
const siteName='TAFTAF Commercial Agency';
const homeDescription='Find homes, land, plots, short stays and commercial property across Kenya with TAFTAF Commercial Agency.';
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const safeJson=value=>JSON.stringify(value).replace(/</g,'\\u003c');
const propertyUrl=id=>`/properties/${encodeURIComponent(id)}`;
const marketAddress={ '@type':'PostalAddress',streetAddress:'Uhuru Plaza, 5th Floor',addressLocality:'Kisii Town',addressCountry:'KE' };

function publicOrigin(url,env){
  if(env.PUBLIC_ORIGIN){
    const configured=new URL(env.PUBLIC_ORIGIN);
    if(configured.protocol!=='https:'||configured.username||configured.password||configured.href!==`${configured.origin}/`)throw new Error('Invalid public origin configuration');
    return configured.origin;
  }
  return url.origin;
}

function publicImageUrl(image,origin){
  if(/^\/media\/[A-Za-z0-9_-]{1,80}$/.test(image||''))return `${origin}${image}`;
  try{
    const url=new URL(image);
    if(url.protocol==='https:'&&!url.username&&!url.password)return url.href;
  }catch{}
  return `${origin}${heroImagePath}`;
}

function initialPublicView(path,listings,listing){
  const nav='<header class="topbar"><nav class="wrap nav" aria-label="Marketplace"><a class="brand" href="/">TAFTAF</a><a href="/properties">All properties</a></nav></header>';
  const links=listings.length?`<ul>${listings.map(item=>`<li><a href="${propertyUrl(item.id)}">${escapeHtml(item.title)}</a> · ${escapeHtml(item.county||item.city)}</li>`).join('')}</ul>`:'<p>Browse the marketplace for available properties.</p>';
  if(listing)return `${nav}<main class="wrap detail"><p><a href="/properties">All properties</a></p><h1>${escapeHtml(listing.title)}</h1><p>${escapeHtml(listing.address)}</p><p>KES ${Number(listing.price).toLocaleString('en-KE')}${listing.period?` per ${escapeHtml(listing.period)}`:''}</p><p class="detail-copy">${escapeHtml(listing.description)}</p></main>`;
  if(path==='/')return `${nav}<main><section class="hero"><div class="wrap hero-inner"><p class="eyebrow">Kenya's property marketplace</p><h1>Find it. Own it.<br><em>Live it.</em></h1><p class="hero-copy">${homeDescription}</p><a class="btn primary" href="/properties">Browse properties</a></div></section><section class="wrap section"><h2>Available properties</h2>${links}</section></main>`;
  if(path==='/properties')return `${nav}<main class="wrap section"><h1>Find your next property in Kenya</h1><p>${homeDescription}</p>${links}</main>`;
  return `${nav}<main class="wrap section"><h1>Page not found</h1><a class="btn primary" href="/properties">Browse properties</a></main>`;
}

function structuredListing(origin,row,image){
  const url=`${origin}${propertyUrl(row.id)}`;
  return {'@context':'https://schema.org','@type':'RealEstateListing',url,name:row.title,description:row.description,
    image,datePosted:String(row.created_at).slice(0,10),about:{'@type':'Place',address:{'@type':'PostalAddress',
      streetAddress:row.address,addressLocality:row.city,addressRegion:row.county||countyForCity(row.city),addressCountry:'KE'}}};
}

async function publicPage(url,env){
  const path=url.pathname,origin=publicOrigin(url,env);
  let row=null,listings=[],title,description=homeDescription,image=`${origin}${heroImagePath}`,structured,status=200;
  if(path==='/'){
    title='TAFTAF Kenya Property Marketplace | Find it. Own it. Live it.';
    if(env.DB)listings=await publicListings(env,new URL('/',origin),8);
    structured={'@context':'https://schema.org','@graph':[
      {'@type':'Organization','@id':`${origin}/#organization`,name:siteName,url:`${origin}/`,logo:`${origin}${logoImagePath}`,
        address:marketAddress,email:officeContact.email,telephone:[officeContact.phone,'+254762548454'],
        sameAs:['https://www.facebook.com/tech.by.lm','https://www.instagram.com/taftaf_commercialke/']},
      {'@type':'WebSite',url:`${origin}/`,name:'TAFTAF Kenya Property Marketplace',publisher:{'@id':`${origin}/#organization`}}
    ]};
  }else if(path==='/properties'){
    title='Properties for Sale, Rent & Short Stay in Kenya | TAFTAF';
    description='Browse property listings across Kenya and filter by county, property category, or listing type.';
    if(env.DB)listings=await publicListings(env,url,30);
    else status=503;
  }else{
    const propertyMatch=path.match(/^\/properties\/([A-Za-z0-9_-]{1,80})$/);
    if(propertyMatch&&env.DB)row=await publishedListing(env,propertyMatch[1]);
    if(row){
      title=`${row.title} in ${row.place} | TAFTAF`;
      description=String(row.description||'').trim().replace(/\s+/g,' ').slice(0,155)||homeDescription;
      image=publicImageUrl(row.img,origin);
      structured=structuredListing(origin,row,image);
    }else{
      status=propertyMatch&&!env.DB?503:404;
      title=status===503?'Properties temporarily unavailable | TAFTAF':'Page not found | TAFTAF';
      description='This page is unavailable. Browse available properties on TAFTAF.';
    }
  }
  return {title,description,image,structured,status,canonical:status===200?`${origin}${path}`:'',
    preload:path==='/'?heroImagePath:'',noindex:status!==200||env.SITE_NOINDEX==='true'||(path==='/properties'&&Boolean(url.search)),
    view:status===503?'<main class="wrap section"><h1>Properties temporarily unavailable</h1><p>Please try again shortly.</p></main>':initialPublicView(path,listings,row)};
}

function pageMeta(page,nonce){
  const meta=(key,value,attribute='name')=>`<meta ${attribute}="${key}" content="${escapeHtml(value)}">`;
  return `<title>${escapeHtml(page.title)}</title>${meta('description',page.description)}${page.noindex?meta('robots','noindex, follow'):''}${page.canonical?`<link rel="canonical" href="${escapeHtml(page.canonical)}">`:''}
    ${meta('og:title',page.title,'property')}${meta('og:description',page.description,'property')}${meta('og:type','website','property')}${meta('og:site_name',siteName,'property')}
    ${page.canonical?meta('og:url',page.canonical,'property'):''}${page.image?meta('og:image',page.image,'property')+meta('twitter:card','summary_large_image'):''}
    ${page.preload?`<link rel="preload" href="${page.preload}" as="image" fetchpriority="high">`:''}
    ${page.structured?`<script type="application/ld+json" nonce="${nonce}">${safeJson(page.structured)}</script>`:''}`;
}

const urlsPerSitemap=1000;
async function siteMap(request,env,url){
  if(env.SITE_NOINDEX==='true')return new Response('Not found',{status:404});
  if(!env.DB)return new Response('Temporarily unavailable',{status:503});
  const origin=publicOrigin(url,env);
  const result=await env.DB.prepare("SELECT COUNT(*) AS total FROM listings WHERE status='active'").first();
  const pages=Math.max(1,Math.ceil(Number(result.total)/urlsPerSitemap));
  const ns='http://www.sitemaps.org/schemas/sitemap/0.9';
  const headers={'content-type':'application/xml; charset=utf-8','cache-control':'public, max-age=300'};
  const root=url.pathname==='/sitemap.xml';
  if(root&&pages>1){
    const index=Array.from({length:pages},(_,n)=>`<sitemap><loc>${escapeHtml(`${origin}/sitemaps/listings-${n+1}.xml`)}</loc></sitemap>`).join('');
    return new Response(request.method==='HEAD'?null:`<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="${ns}">${index}</sitemapindex>`,{headers});
  }
  const page=root?1:Number(url.pathname.match(/\d+/)?.[0]);
  if(!Number.isInteger(page)||page<1||page>pages)return new Response('Not found',{status:404});
  const {results}=await env.DB.prepare("SELECT id,updated_at FROM listings WHERE status='active' ORDER BY id LIMIT ? OFFSET ?").bind(urlsPerSitemap,(page-1)*urlsPerSitemap).all();
  const entry=(path,updated)=>`<url><loc>${escapeHtml(`${origin}${path}`)}</loc>${updated?`<lastmod>${escapeHtml(updated)}</lastmod>`:''}</url>`;
  const links=(page===1?entry('/')+entry('/properties'):'')+results.filter(row=>validId(row.id)).map(row=>entry(propertyUrl(row.id),String(row.updated_at).slice(0,10))).join('');
  return new Response(request.method==='HEAD'?null:`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="${ns}">${links}</urlset>`,{headers});
}

function securityHeaders(nonce){return {'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':`default-src 'self'; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' https: data: blob:; font-src 'self' https://fonts.gstatic.com; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests`,'x-frame-options':'DENY','referrer-policy':'strict-origin-when-cross-origin','permissions-policy':'camera=(), microphone=(), geolocation=()'};}

async function route(request,env,ctx){
    const url=new URL(request.url);
    const path=url.pathname;
    const readOnly=['GET','HEAD'].includes(request.method);
    if(url.protocol==='http:'&&!cookiePolicy(request)){
      if(!readOnly)return json({error:'HTTPS is required.'},403);
      url.protocol='https:';
      return new Response(null,{status:308,headers:{location:url.href}});
    }
    if(!readOnly&&env.WRITE_PAUSED==='true')return json({error:'TAFTAF is temporarily read-only. Please try again shortly.'},503,{'retry-after':'300'});
    if(path.startsWith('/assets/')&&readOnly){
      if(!Object.hasOwn(pageAssets,path))return new Response('Not found',{status:404});
      const asset=pageAssets[path];
      const body=request.method==='HEAD'?null:asset.binary?Uint8Array.from(atob(asset.data),char=>char.charCodeAt(0)):asset.data;
      return new Response(body,{headers:{'content-type':asset.type,'cache-control':'public, max-age=31536000, immutable'}});
    }
    if(path==='/robots.txt'&&readOnly){
      const robots=env.SITE_NOINDEX==='true'?'User-agent: *\nDisallow: /\n':`User-agent: *\nDisallow: /staff/\nDisallow: /admin\nSitemap: ${publicOrigin(url,env)}/sitemap.xml\n`;
      return new Response(request.method==='HEAD'?null:robots,{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'public, max-age=300'}});
    }
    if((path==='/sitemap.xml'||/^\/sitemaps\/listings-[1-9][0-9]{0,5}\.xml$/.test(path))&&readOnly)return siteMap(request,env,url);
    if(path.startsWith('/api/')||path.startsWith('/media/'))return handleApi(request,env,ctx);
    const nonce=crypto.randomUUID().replaceAll('-','');
    const headers=securityHeaders(nonce);
    const notFound=()=>new Response(request.method==='HEAD'?null:'Page not found',{status:404,headers:{...headers,'content-type':'text/plain; charset=utf-8'}});
    let area='';
    if(path==='/staff'||path.startsWith('/staff/')||path==='/admin'||path.startsWith('/admin/')){
      headers['referrer-policy']='no-referrer';
      headers['x-robots-tag']='noindex, nofollow';
      if(path==='/admin'&&['GET','HEAD'].includes(request.method)){
        const user=await identityFor(request,env);
        const entry=hasAdminAccess(user)&&adminEntry(env,user.role);
        if(entry)return new Response(null,{status:302,headers:{...headers,location:entry}});
      }
      const match=path.match(/^(\/staff\/[a-f0-9]{64})(.*)$/);
      if(!match)return notFound();
      const [,entry,suffix]=match;
      area=['super_admin','admin'].find(role=>adminEntry(env,role)===entry);
      if(!area)return notFound();
      const auth=suffix.match(/^\/auth\/(status|setup|login|logout|password)$/);
      if(auth)return handleAdminAuth(request,env,area,auth[1]);
      const sections=['','/listings','/inquiries','/contact'];
      if(area==='super_admin')sections.push('/accounts');
      if(!sections.includes(suffix))return notFound();
    }
    if(!readOnly)return new Response('Method not allowed',{status:405,headers:{allow:'GET, HEAD'}});
    if(!area&&path!=='/'&&/^\/properties(?:\/[A-Za-z0-9_-]{1,80})?\/$/.test(path)){
      return new Response(null,{status:308,headers:{location:`${path.slice(0,-1)}${url.search}`}});
    }
    const content=area?{status:200,title:'TAFTAF Admin',description:'TAFTAF administration',noindex:true,view:''}:await publicPage(url,env);
    if(content.noindex)headers['x-robots-tag']='noindex, follow';
    const page=pageTemplate.replaceAll('__NONCE__',nonce).replace('__ADMIN_AREA__',area)
      .replace(/__PAGE_META__|__INITIAL_VIEW__/g,key=>key==='__PAGE_META__'?pageMeta(content,nonce):content.view);
    return new Response(request.method==='HEAD'?null:page,{status:content.status,headers});
}

export default {
  async fetch(request,env,ctx){
    const {pathname,protocol}=new URL(request.url);
    let response;
    try{response=await route(request,env,ctx);}
    catch{response=json({error:'TAFTAF is temporarily unavailable. Please try again.'},503);}
    const headers=response.headers;
    headers.set('x-content-type-options','nosniff');
    headers.set('x-frame-options','DENY');
    if(!headers.has('referrer-policy'))headers.set('referrer-policy','strict-origin-when-cross-origin');
    if(!headers.has('cache-control'))headers.set('cache-control','no-store');
    if(protocol==='https:')headers.set('strict-transport-security','max-age=31536000');
    if(/^\/(api|staff|admin)(\/|$)/.test(pathname)){
      headers.set('x-robots-tag','noindex, nofollow');
      headers.set('referrer-policy','no-referrer');
      headers.set('cross-origin-resource-policy','same-origin');
    }
    return response;
  }
};
