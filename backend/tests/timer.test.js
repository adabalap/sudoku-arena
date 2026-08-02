const path=require('path'), fs=require('fs');
const DB_PATH=path.join(__dirname,'..','data','test-timer.db');
fs.mkdirSync(path.dirname(DB_PATH),{recursive:true});
for (const sfx of ['','-wal','-shm']) { try { fs.rmSync(DB_PATH+sfx,{force:true}); } catch(e){} }
require('dotenv/config');
process.env.SQLITE_PATH=DB_PATH; process.env.SESSION_SECRET='t'; process.env.GOOGLE_CLIENT_ID='t';
const express=require('express'),cookieParser=require('cookie-parser'),jwt=require('jsonwebtoken');
const {pool}=require('../dist/db'); const {gamesRouter}=require('../dist/routes/games');
let fails=[]; const ok=(c,m)=>{ console.log((c?'  PASS  ':'  FAIL  ')+m); if(!c) fails.push(m); };

(async()=>{
  const A=(await pool.query(`INSERT INTO users (google_sub,email,display_name,role,status) VALUES ('a','a@x','Alice','player','online') RETURNING id`)).rows[0].id;
  const app=express(); app.use(express.json()); app.use(cookieParser()); app.use('/api/games',gamesRouter);
  app.listen(4500);
  const H={'Content-Type':'application/json',Cookie:`sudoku_session=${jwt.sign({userId:A},'t')}`};
  const G='http://localhost:4500/api/games';

  console.log('Scenario 1: play, close the app, reopen and resume');
  let st=await fetch(`${G}/solo/start`,{method:'POST',headers:H,body:JSON.stringify({difficulty:'easy',resume:false})}).then(r=>r.json());
  const gid=st.game.game_id;
  const {puzzle,solution}=(await pool.query('SELECT puzzle,solution FROM games WHERE id=$1',[gid])).rows[0];
  // played for 154 seconds, autosave recorded it
  await fetch(`${G}/${gid}/state`,{method:'PUT',headers:H,body:JSON.stringify({boardState:puzzle,mistakes:0,hintsUsed:0,elapsedSeconds:154})});
  // app closed, reopened, resume
  const res=await fetch(`${G}/solo/start`,{method:'POST',headers:H,body:JSON.stringify({difficulty:'easy',resume:true})}).then(r=>r.json());
  ok(res.game.elapsed_seconds===154,`resume returns the accumulated 154s (got ${res.game.elapsed_seconds}s) — not 0`);

  console.log('Scenario 2: a stale autosave must not wind the clock backwards');
  await fetch(`${G}/${gid}/state`,{method:'PUT',headers:H,body:JSON.stringify({boardState:puzzle,mistakes:0,hintsUsed:0,elapsedSeconds:12})});
  const after=(await pool.query('SELECT elapsed_seconds FROM game_participants WHERE game_id=$1',[gid])).rows[0];
  ok(after.elapsed_seconds===154,`late/stale save of 12s ignored, still ${after.elapsed_seconds}s`);

  console.log('Scenario 3: client under-reports at completion — persisted value wins');
  // Backdate the game so 154s of accumulated play is actually possible; otherwise
  // the wall-clock bound would (correctly) reject it as impossible.
  await pool.query("UPDATE games SET started_at = datetime('now','-10 minutes') WHERE id=$1",[gid]);
  const done=await fetch(`${G}/${gid}/complete`,{method:'POST',headers:H,body:JSON.stringify({boardState:solution,timeSeconds:3})}).then(r=>r.json());
  const rec=(await pool.query('SELECT time_seconds FROM results WHERE game_id=$1',[gid])).rows[0];
  ok(rec.time_seconds>=154,`recorded ${rec.time_seconds}s, not the claimed 3s — fake best times blocked`);

  console.log('Scenario 4: client over-reports — clamped to what was actually possible');
  const g2=await fetch(`${G}/solo/start`,{method:'POST',headers:H,body:JSON.stringify({difficulty:'easy',resume:false})}).then(r=>r.json());
  const s2=(await pool.query('SELECT solution FROM games WHERE id=$1',[g2.game.game_id])).rows[0].solution;
  await fetch(`${G}/${g2.game.game_id}/complete`,{method:'POST',headers:H,body:JSON.stringify({boardState:s2,timeSeconds:999999})}).then(r=>r.json());
  const rec2=(await pool.query('SELECT time_seconds FROM results WHERE game_id=$1',[g2.game.game_id])).rows[0];
  ok(rec2.time_seconds<60,`absurd 999999s clamped to ${rec2.time_seconds}s (wall-clock bound)`);

  console.log('Scenario 5: a long pause must not be counted as play time');
  const g3=await fetch(`${G}/solo/start`,{method:'POST',headers:H,body:JSON.stringify({difficulty:'medium',resume:false})}).then(r=>r.json());
  const p3=(await pool.query('SELECT puzzle,solution FROM games WHERE id=$1',[g3.game.game_id])).rows[0];
  await fetch(`${G}/${g3.game.game_id}/state`,{method:'PUT',headers:H,body:JSON.stringify({boardState:p3.puzzle,mistakes:0,hintsUsed:0,elapsedSeconds:20})});
  // simulate the game having been *started* well in the past (a long idle gap)
  await pool.query("UPDATE game_participants SET started_at = datetime('now','-3 hours') WHERE game_id=$1",[g3.game.game_id]);
  await pool.query("UPDATE games SET started_at = datetime('now','-3 hours') WHERE id=$1",[g3.game.game_id]);
  await fetch(`${G}/${g3.game.game_id}/complete`,{method:'POST',headers:H,body:JSON.stringify({boardState:p3.solution,timeSeconds:25})}).then(r=>r.json());
  const rec3=(await pool.query('SELECT time_seconds FROM results WHERE game_id=$1',[g3.game.game_id])).rows[0];
  ok(rec3.time_seconds<120,`3-hour gap NOT charged as play time (recorded ${rec3.time_seconds}s)`);

  console.log('');
  if(fails.length){console.error('FAILURES:',fails.join(' | '));process.exit(1);}
  console.log('TIMER SEMANTICS: CORRECT ACROSS RESTART, PAUSE, AND MISREPORTING');
  process.exit(0);
})().catch(e=>{console.error('TEST ERROR',e.message);process.exit(1);});
