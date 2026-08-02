const path=require('path'), fs=require('fs');
const DB_PATH=path.join(__dirname,'..','data','test-admin.db');
fs.mkdirSync(path.dirname(DB_PATH),{recursive:true});
for (const sfx of ['','-wal','-shm']) { try { fs.rmSync(DB_PATH+sfx,{force:true}); } catch(e){} }
require('dotenv/config');
process.env.SQLITE_PATH=DB_PATH; process.env.SESSION_SECRET='t'; process.env.GOOGLE_CLIENT_ID='t';
const express=require('express'),cookieParser=require('cookie-parser'),jwt=require('jsonwebtoken');
const {pool}=require('../dist/db'); const {adminRouter}=require('../dist/routes/admin');
let fails=[]; const ok=(c,m)=>{ console.log((c?'  PASS  ':'  FAIL  ')+m); if(!c) fails.push(m); };

(async()=>{
  await pool.query(`INSERT INTO allowlist (email,role) VALUES ('boss@x','admin')`);
  const A=(await pool.query(`INSERT INTO users (google_sub,email,display_name,role,status) VALUES ('a','boss@x','Boss','admin','online') RETURNING id`)).rows[0].id;
  const P=(await pool.query(`INSERT INTO users (google_sub,email,display_name,role,status) VALUES ('p','pat@x','Pat','player','online') RETURNING id`)).rows[0].id;
  const app=express(); app.use(express.json()); app.use(cookieParser()); app.use('/api/admin',adminRouter);
  app.listen(4510);
  const H={'Content-Type':'application/json',Cookie:`sudoku_session=${jwt.sign({userId:A},'t')}`};
  const Hp={'Content-Type':'application/json',Cookie:`sudoku_session=${jwt.sign({userId:P},'t')}`};
  const AD='http://localhost:4510/api/admin';

  console.log('CREATE');
  let r=await fetch(`${AD}/allowlist`,{method:'POST',headers:H,body:JSON.stringify({email:'New.User@X.com ',role:'player'})});
  let j=await r.json();
  ok(r.status===201 && j.entry.email==='new.user@x.com','creates entry and normalises the email');
  r=await fetch(`${AD}/allowlist`,{method:'POST',headers:H,body:JSON.stringify({email:'not-an-email'})});
  ok(r.status===400,`rejects a malformed address (${r.status})`);
  r=await fetch(`${AD}/allowlist`,{method:'POST',headers:H,body:JSON.stringify({email:'new.user@x.com',role:'player'})});
  ok(r.status===200,'re-adding an existing address is idempotent, not an error');

  console.log('READ');
  r=await fetch(`${AD}/allowlist`,{headers:H}); j=await r.json();
  ok(Array.isArray(j.allowlist) && j.allowlist.length>=2,`lists entries (${j.allowlist.length})`);
  ok(typeof j.adminCount==='number','reports how many admins exist');
  const search=await fetch(`${AD}/allowlist?q=new.user`,{headers:H}).then(x=>x.json());
  ok(search.allowlist.length===1,'search narrows the list');
  const stats=await fetch(`${AD}/stats`,{headers:H}).then(x=>x.json());
  ok(stats.users>=2 && typeof stats.wins==='number',`stats summary works (${stats.users} users)`);

  console.log('UPDATE');
  const entry=(await pool.query("SELECT id FROM allowlist WHERE email='new.user@x.com'")).rows[0];
  r=await fetch(`${AD}/allowlist/${entry.id}`,{method:'PATCH',headers:H,body:JSON.stringify({role:'admin'})});
  ok(r.status===200,'promotes a player to admin');
  r=await fetch(`${AD}/allowlist/${entry.id}`,{method:'PATCH',headers:H,body:JSON.stringify({role:'bogus'})});
  ok(r.status===400,`rejects an invalid role (${r.status})`);

  console.log('GUARDS (these are what make it safe)');
  const mine=(await pool.query("SELECT id FROM allowlist WHERE email='boss@x'")).rows[0];
  r=await fetch(`${AD}/allowlist/${mine.id}`,{method:'PATCH',headers:H,body:JSON.stringify({role:'player'})});
  ok(r.status===409,`cannot demote yourself (${r.status})`);
  r=await fetch(`${AD}/allowlist/${mine.id}`,{method:'DELETE',headers:H});
  ok(r.status===409,`cannot revoke your own access (${r.status})`);

  // demote the other admin back so only one remains, then try to remove them
  await fetch(`${AD}/allowlist/${entry.id}`,{method:'PATCH',headers:H,body:JSON.stringify({role:'player'})});
  const only=(await pool.query("SELECT COUNT(*) n FROM allowlist WHERE role='admin'")).rows[0].n;
  ok(Number(only)===1,'exactly one admin remains for the lockout test');
  r=await fetch(`${AD}/allowlist/${mine.id}`,{method:'DELETE',headers:H});
  ok(r.status===409,`last admin is protected from deletion (${r.status})`);

  console.log('DELETE');
  r=await fetch(`${AD}/allowlist/${entry.id}`,{method:'DELETE',headers:H});
  ok(r.status===200,'revokes a normal player');
  const gone=(await pool.query("SELECT COUNT(*) n FROM allowlist WHERE email='new.user@x.com'")).rows[0].n;
  ok(Number(gone)===0,'entry removed from the allowlist');
  r=await fetch(`${AD}/allowlist/99999`,{method:'DELETE',headers:H});
  ok(r.status===404,`unknown id returns 404, not a silent success (${r.status})`);

  console.log('AUTHORISATION');
  r=await fetch(`${AD}/allowlist`,{headers:Hp});
  ok(r.status===403,`a player cannot read the admin API (${r.status})`);
  r=await fetch(`${AD}/allowlist`,{method:'POST',headers:Hp,body:JSON.stringify({email:'x@y.com'})});
  ok(r.status===403,`a player cannot approve anyone (${r.status})`);
  r=await fetch(`${AD}/allowlist`);
  ok(r.status===401,`unauthenticated is rejected (${r.status})`);

  console.log('');
  if(fails.length){console.error('FAILURES:',fails.join(' | '));process.exit(1);}
  console.log('ADMIN CRUD: COMPLETE AND GUARDED');
  process.exit(0);
})().catch(e=>{console.error('TEST ERROR',e.message);process.exit(1);});
