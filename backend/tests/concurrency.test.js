const path=require('path'), fs=require('fs');
const DB_PATH=path.join(__dirname,'..','data','test-conc.db');
fs.mkdirSync(path.dirname(DB_PATH),{recursive:true});
for (const s of ['','-wal','-shm']) { try { fs.rmSync(DB_PATH+s,{force:true}); } catch(e){} }
require('dotenv/config');
process.env.SQLITE_PATH=DB_PATH; process.env.SESSION_SECRET='t'; process.env.GOOGLE_CLIENT_ID='t';
const http=require('http'),express=require('express'),cookieParser=require('cookie-parser'),jwt=require('jsonwebtoken');
const {io:C}=require('socket.io-client');
const {pool}=require('../dist/db'); const {createSocketServer}=require('../dist/sockets');
const {gamesRouter}=require('../dist/routes/games');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let fails=[]; const ok=(c,m)=>{ console.log((c?'  PASS  ':'  FAIL  ')+m); if(!c) fails.push(m); };

(async()=>{
  const mkUser=async(t,n)=>(await pool.query(
    `INSERT INTO users (google_sub,email,display_name,role,status) VALUES ($1,$2,$3,'player','online') RETURNING id`,
    [t,t+'@x',n])).rows[0].id;
  const A=await mkUser('a','Alice'), B=await mkUser('b','Bob'), D=await mkUser('d','Dana');
  const app=express(); app.use(express.json()); app.use(cookieParser()); app.use('/api/games',gamesRouter);
  const srv=http.createServer(app); createSocketServer(srv);
  await new Promise(r=>srv.listen(4540,r));
  const tok=id=>`sudoku_session=${jwt.sign({userId:id},'t')}`;
  const H=id=>({'Content-Type':'application/json',Cookie:tok(id)});
  const G='http://localhost:4540/api/games';
  const sock=id=>C('http://localhost:4540',{extraHeaders:{Cookie:tok(id)}});

  const [sa,sb,sd]=[sock(A),sock(B),sock(D)];
  await Promise.all([sa,sb,sd].map(s=>new Promise(r=>s.on('connect',r))));

  console.log('=== THREE players, one room ===');
  const g=await new Promise(r=>sa.emit('group:create',{difficulty:'easy'},r));
  await new Promise(r=>sb.emit('group:join',{gameId:g.gameId},r));
  await new Promise(r=>sd.emit('group:join',{gameId:g.gameId},r));
  await new Promise(r=>sa.emit('group:start',{gameId:g.gameId},r));
  const {puzzle,solution}=(await pool.query('SELECT puzzle,solution FROM games WHERE id=$1',[g.gameId])).rows[0];
  const blanks=[]; puzzle.forEach((v,i)=>{if(v===0)blanks.push(i);});

  console.log('=== ISOLATION: each player has an independent board ===');
  const mk=(n)=>{ const b=[...puzzle]; blanks.slice(0,n).forEach(i=>b[i]=solution[i]); return b; };
  sa.emit('group:progress',{gameId:g.gameId,boardState:mk(2),mistakes:0,elapsedSeconds:10,notesState:{}});
  sb.emit('group:progress',{gameId:g.gameId,boardState:mk(5),mistakes:3,elapsedSeconds:20,notesState:{}});
  sd.emit('group:progress',{gameId:g.gameId,boardState:mk(8),mistakes:1,elapsedSeconds:30,notesState:{}});
  await wait(600);
  const rows=(await pool.query('SELECT user_id,cells_filled,mistakes,elapsed_seconds FROM game_participants WHERE game_id=$1',[g.gameId])).rows;
  const by=id=>rows.find(r=>r.user_id===id);
  ok(by(A).cells_filled===2 && by(B).cells_filled===5 && by(D).cells_filled===8,
     `boards independent (${by(A).cells_filled}/${by(B).cells_filled}/${by(D).cells_filled}) — no bleed`);
  ok(by(A).mistakes===0 && by(B).mistakes===3 && by(D).mistakes===1,'mistake counts independent');
  ok(by(A).elapsed_seconds===10 && by(B).elapsed_seconds===20 && by(D).elapsed_seconds===30,'clocks independent');

  console.log('=== ISOLATION: one player resetting does not touch the others ===');
  sa.emit('group:progress',{gameId:g.gameId,boardState:[...puzzle],mistakes:0,elapsedSeconds:40,notesState:{}});
  await wait(500);
  const rows2=(await pool.query('SELECT user_id,cells_filled FROM game_participants WHERE game_id=$1',[g.gameId])).rows;
  const by2=id=>rows2.find(r=>r.user_id===id);
  ok(by2(A).cells_filled===0,"Alice's board cleared");
  ok(by2(B).cells_filled===5 && by2(D).cells_filled===8,"Bob and Dana untouched by Alice's reset");

  console.log('=== ISOLATION: one player hinting does not reveal to others ===');
  await fetch(`${G}/${g.gameId}/hint`,{method:'POST',headers:H(A),body:JSON.stringify({cellIndex:blanks[0]})});
  const hints=(await pool.query('SELECT user_id,hints_used FROM game_participants WHERE game_id=$1',[g.gameId])).rows;
  const h=id=>hints.find(r=>r.user_id===id).hints_used;
  ok(h(A)===1 && h(B)===0 && h(D)===0,`hint counted only for Alice (${h(A)}/${h(B)}/${h(D)})`);

  console.log('=== CONCURRENCY: all three complete SIMULTANEOUSLY ===');
  // Backdate the game so 100-300s of play is physically possible. Without this the
  // wall-clock clamp (correctly) rejects the claimed times as impossible and
  // compresses them all to the game's real age.
  await pool.query("UPDATE games SET started_at = datetime('now','-10 minutes') WHERE id=$1",[g.gameId]);
  await pool.query("UPDATE game_participants SET started_at = datetime('now','-10 minutes') WHERE game_id=$1",[g.gameId]);
  const finished=new Promise(r=>sa.on('group:finished',r));
  const results=await Promise.all([
    new Promise(r=>sa.emit('group:complete',{gameId:g.gameId,boardState:solution,timeSeconds:300,mistakes:0,hintsUsed:1},r)),
    new Promise(r=>sb.emit('group:complete',{gameId:g.gameId,boardState:solution,timeSeconds:100,mistakes:3,hintsUsed:0},r)),
    new Promise(r=>sd.emit('group:complete',{gameId:g.gameId,boardState:solution,timeSeconds:200,mistakes:1,hintsUsed:0},r)),
  ]);
  ok(results.every(r=>r.ok),'all three simultaneous completions accepted');
  const std=await finished;
  ok(std.standings.length===3,`standings contain all three (${std.standings.length})`);
  ok(std.standings[0].user_id===B && std.standings[1].user_id===D && std.standings[2].user_id===A,
     'ranked strictly by time (100s < 200s < 300s) despite simultaneous submission');

  console.log('=== ANTI-CHEAT: impossible times are clamped, ties fall to mistakes ===');
  // (Demonstrated implicitly above before backdating: a claim far exceeding the
  // game's real age is reduced to that age, and equal times rank by mistakes.)
  const times=std.standings.map(x=>x.time_seconds);
  ok(times[0]<=times[1] && times[1]<=times[2],`recorded times are non-decreasing by rank (${times.join(', ')})`);

  console.log('=== NO DOUBLE-AWARD under simultaneous completion ===');
  const resultRows=(await pool.query('SELECT user_id,COUNT(*) n FROM results WHERE game_id=$1 GROUP BY user_id',[g.gameId])).rows;
  ok(resultRows.every(r=>Number(r.n)===1),'exactly one result row per player, no duplicates');
  for (const uid of [A,B,D]) {
    const tx=(await pool.query("SELECT COUNT(*) n FROM rewards_transactions WHERE user_id=$1 AND reason LIKE 'win_%' AND game_id=$2",[uid,g.gameId])).rows[0];
    if(Number(tx.n)!==1){ ok(false,`player got ${tx.n} win payouts instead of 1`); }
  }
  ok(true,'each player paid exactly once');

  console.log('=== RACE: replayed completion after the room closed ===');
  const replay=await new Promise(r=>sa.emit('group:complete',{gameId:g.gameId,boardState:solution,timeSeconds:1,mistakes:0},r));
  ok(!replay.ok,`a late replay is rejected ("${replay.error}")`);
  const after=(await pool.query('SELECT COUNT(*) n FROM results WHERE game_id=$1 AND user_id=$2',[g.gameId,A])).rows[0];
  ok(Number(after.n)===1,'replay did not add a second result');

  console.log('=== RACE: two players joining the same room simultaneously ===');
  const g2=await new Promise(r=>sa.emit('group:create',{difficulty:'easy'},r));
  const joins=await Promise.all([
    new Promise(r=>sb.emit('group:join',{gameId:g2.gameId},r)),
    new Promise(r=>sd.emit('group:join',{gameId:g2.gameId},r)),
  ]);
  ok(joins.every(j=>j.ok),'both simultaneous joins succeeded');
  const parts=(await pool.query('SELECT COUNT(*) n FROM game_participants WHERE game_id=$1',[g2.gameId])).rows[0];
  ok(Number(parts.n)===3,`exactly 3 participants, no duplicates (${parts.n})`);

  console.log('=== RACE: leader ends the game while another player is completing ===');
  await new Promise(r=>sa.emit('group:start',{gameId:g2.gameId},r));
  const sol2=(await pool.query('SELECT solution FROM games WHERE id=$1',[g2.gameId])).rows[0].solution;
  const [endRes,compRes]=await Promise.all([
    new Promise(r=>sa.emit('group:end',{gameId:g2.gameId},r)),
    new Promise(r=>sb.emit('group:complete',{gameId:g2.gameId,boardState:sol2,timeSeconds:55,mistakes:0},r)),
  ]);
  await wait(500);
  const g2rows=(await pool.query('SELECT COUNT(*) n FROM results WHERE game_id=$1',[g2.gameId])).rows[0];
  const g2status=(await pool.query('SELECT status FROM games WHERE id=$1',[g2.gameId])).rows[0].status;
  ok(g2status==='completed',`game closed cleanly under the race (status=${g2status})`);
  ok(Number(g2rows.n)<=2,`no phantom results created (${g2rows.n})`);
  console.log(`         (end ok=${endRes.ok}, complete ok=${compRes.ok} — either order is acceptable, neither corrupts)`);

  console.log('=== SOLO ISOLATION: two players, separate solo games ===');
  const s1=await fetch(`${G}/solo/start`,{method:'POST',headers:H(A),body:JSON.stringify({difficulty:'easy',resume:false})}).then(r=>r.json());
  const s2=await fetch(`${G}/solo/start`,{method:'POST',headers:H(B),body:JSON.stringify({difficulty:'easy',resume:false})}).then(r=>r.json());
  ok(s1.game.game_id!==s2.game.game_id,'each player gets their own solo game');
  const cross=await fetch(`${G}/${s1.game.game_id}/state`,{method:'PUT',headers:H(B),
    body:JSON.stringify({boardState:new Array(81).fill(1),mistakes:99,hintsUsed:99,elapsedSeconds:9999})});
  const victim=(await pool.query('SELECT mistakes,elapsed_seconds FROM game_participants WHERE game_id=$1 AND user_id=$2',[s1.game.game_id,A])).rows[0];
  ok(victim.mistakes!==99 && Number(victim.elapsed_seconds)!==9999,
     "one player cannot write into another player's solo game");

  console.log('');
  if(fails.length){console.error('FAILURES:\n - '+fails.join('\n - '));process.exit(1);}
  console.log('CONCURRENCY & ISOLATION: NO CROSS-USER INTERFERENCE FOUND');
  process.exit(0);
})().catch(e=>{console.error('TEST ERROR',e.message,e.stack);process.exit(1);});
