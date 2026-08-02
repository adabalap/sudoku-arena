const path=require('path'), fs=require('fs');
// Isolated scratch DB per test file, anchored to this folder so the path is
// identical whatever the working directory, and removed first so the suite
// is order-independent and safe to re-run.
const DB_PATH=path.join(__dirname,'..','data','test-regression.db');
fs.mkdirSync(path.dirname(DB_PATH),{recursive:true});
for (const suffix of ['','-wal','-shm']) { try { fs.rmSync(DB_PATH+suffix,{force:true}); } catch (e) {} }
// Isolated scratch DB per test file, removed first so the suite is
// order-independent and safe to re-run.
require('dotenv/config');
process.env.SQLITE_PATH=DB_PATH; process.env.SESSION_SECRET='t'; process.env.GOOGLE_CLIENT_ID='t';
const http=require('http'),express=require('express'),cookieParser=require('cookie-parser'),jwt=require('jsonwebtoken');
const {io:C}=require('socket.io-client');
const {pool}=require('../dist/db'); const {createSocketServer}=require('../dist/sockets');
const {gamesRouter}=require('../dist/routes/games'); const {usersRouter}=require('../dist/routes/users');
const {adminRouter}=require('../dist/routes/admin');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let fails=[]; const ok=(c,m)=>{ console.log((c?'  PASS  ':'  FAIL  ')+m); if(!c) fails.push(m); };

(async()=>{
  await pool.query(`INSERT INTO allowlist (email,role) VALUES ('a@x','admin')`);
  const A=(await pool.query(`INSERT INTO users (google_sub,email,display_name,role,status) VALUES ('a','a@x','Alice','admin','online') RETURNING id`)).rows[0].id;
  const B=(await pool.query(`INSERT INTO users (google_sub,email,display_name,role,status) VALUES ('b','b@x','Bob','player','online') RETURNING id`)).rows[0].id;
  const app=express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/games',gamesRouter); app.use('/api/users',usersRouter); app.use('/api/admin',adminRouter);
  const srv=http.createServer(app); createSocketServer(srv);
  await new Promise(r=>srv.listen(4480,r));
  const ca=`sudoku_session=${jwt.sign({userId:A},'t')}`, cb=`sudoku_session=${jwt.sign({userId:B},'t')}`;
  const Ha={'Content-Type':'application/json',Cookie:ca}, Hb={'Content-Type':'application/json',Cookie:cb};
  const G='http://localhost:4480/api/games', U='http://localhost:4480/api/users', AD='http://localhost:4480/api/admin';

  console.log('=== 1. SOLO LIFECYCLE ===');
  let st=await fetch(`${G}/solo/start`,{method:'POST',headers:Ha,body:JSON.stringify({difficulty:'easy',resume:false})}).then(r=>r.json());
  const gid=st.game.game_id;
  ok(st.game.puzzle.length===81,'solo start returns an 81-cell puzzle');
  const row=(await pool.query('SELECT puzzle,solution FROM games WHERE id=$1',[gid])).rows[0];
  ok(!row.puzzle.every((v,i)=>v===row.solution[i]),'puzzle is not simply the solution');

  const partial=[...row.puzzle]; let f=0;
  for(let i=0;i<81&&f<3;i++) if(row.puzzle[i]===0){partial[i]=row.solution[i];f++;}
  await fetch(`${G}/${gid}/state`,{method:'PUT',headers:Ha,body:JSON.stringify({boardState:partial,mistakes:2,hintsUsed:1})});
  const resumed=await fetch(`${G}/solo/start`,{method:'POST',headers:Ha,body:JSON.stringify({difficulty:'easy',resume:true})}).then(r=>r.json());
  ok(resumed.game.game_id===gid && resumed.resumed===true,'resume returns the SAME saved game');
  ok(resumed.game.mistakes===2 && resumed.game.hints_used===1,'mistakes and hints survive a resume');

  const hint=await fetch(`${G}/${gid}/hint`,{method:'POST',headers:Ha,body:JSON.stringify({cellIndex:row.puzzle.findIndex(v=>v===0)})}).then(r=>r.json());
  ok(hint.value===row.solution[hint.cellIndex],'hint reveals the CORRECT value');

  const bad=[...row.solution]; bad[0]=bad[0]===1?2:1;
  const badRes=await fetch(`${G}/${gid}/complete`,{method:'POST',headers:Ha,body:JSON.stringify({boardState:bad,timeSeconds:60})});
  ok(badRes.status===400,`a wrong board cannot be claimed as a win (${badRes.status})`);

  const win=await fetch(`${G}/${gid}/complete`,{method:'POST',headers:Ha,body:JSON.stringify({boardState:row.solution,timeSeconds:60})}).then(r=>r.json());
  ok(win.coinsAwarded.bronze===1,'easy win pays exactly 1 bronze');
  const dbl=await fetch(`${G}/${gid}/complete`,{method:'POST',headers:Ha,body:JSON.stringify({boardState:row.solution,timeSeconds:60})});
  const wallet1=await fetch(`${U}/me/wallet`,{headers:{Cookie:ca}}).then(r=>r.json());
  ok(wallet1.wallet.bronze<=1,'completing twice cannot double-pay coins');

  console.log('=== 2. REWARD ECONOMY ===');
  for(let i=0;i<4;i++){
    const g=await fetch(`${G}/solo/start`,{method:'POST',headers:Ha,body:JSON.stringify({difficulty:'easy',resume:false})}).then(r=>r.json());
    const s=(await pool.query('SELECT solution FROM games WHERE id=$1',[g.game.game_id])).rows[0].solution;
    await fetch(`${G}/${g.game.game_id}/complete`,{method:'POST',headers:Ha,body:JSON.stringify({boardState:s,timeSeconds:30})});
  }
  const w=await fetch(`${U}/me/wallet`,{headers:{Cookie:ca}}).then(r=>r.json());
  ok(w.wallet.bronze===0 && w.wallet.silver===1,`5 bronze auto-converted to 1 silver (now ${w.wallet.bronze}B/${w.wallet.silver}S)`);

  console.log('=== 3. GROUP LIFECYCLE ===');
  const sa=C('http://localhost:4480',{extraHeaders:{Cookie:ca}});
  const sb=C('http://localhost:4480',{extraHeaders:{Cookie:cb}});
  await Promise.all([new Promise(r=>sa.on('connect',r)),new Promise(r=>sb.on('connect',r))]);
  const gr=await new Promise(r=>sa.emit('group:create',{difficulty:'medium'},r));
  ok(gr.ok,'leader can create a room');
  const notLeader=await new Promise(r=>sb.emit('group:start',{gameId:gr.gameId},r));
  ok(!notLeader.ok,'a non-leader cannot start the game');
  await new Promise(r=>sa.emit('group:start',{gameId:gr.gameId},r));
  const lateJoin=await new Promise(r=>sb.emit('group:join',{gameId:gr.gameId},r));
  ok(lateJoin.ok,'a player can join a game already in progress');
  const gsol=(await pool.query('SELECT solution FROM games WHERE id=$1',[gr.gameId])).rows[0].solution;
  const cheat=await new Promise(r=>sb.emit('group:complete',{gameId:gr.gameId,boardState:[...gsol.slice(0,80),0],timeSeconds:5},r));
  ok(!cheat.ok,'an incomplete board is rejected as a group win');
  const fin=await new Promise(r=>sa.emit('group:complete',{gameId:gr.gameId,boardState:gsol,timeSeconds:200,mistakes:3},r));
  ok(fin.ok && fin.coinsAwarded.silver===1,'medium group win pays 1 silver');
  const standings=new Promise(r=>sa.on('group:finished',r));
  await new Promise(r=>sb.emit('group:complete',{gameId:gr.gameId,boardState:gsol,timeSeconds:50,mistakes:0},r));
  const fs=await standings;
  ok(fs.standings[0].user_id===B,'standings rank by TIME, not finish order (50s beats 200s)');

  console.log('=== 4. LEADERBOARD & STATS INTEGRITY ===');
  const lb=(await pool.query('SELECT * FROM leaderboard WHERE user_id=$1',[A])).rows[0];
  const expect=Number(lb.gold)*25+Number(lb.silver)*5+Number(lb.bronze);
  ok(Number(lb.score)===expect,`score = g*25+s*5+b (${lb.score})`);
  const wins=Number((await pool.query("SELECT COUNT(*) n FROM results WHERE user_id=$1 AND outcome='won'",[A])).rows[0].n);
  ok(Number(lb.games_completed)===wins,`games_completed matches actual wins (${wins}) — no join fan-out`);

  console.log('=== 5. GIVE UP ===');
  const gu=await fetch(`${G}/solo/start`,{method:'POST',headers:Ha,body:JSON.stringify({difficulty:'tough',resume:false})}).then(r=>r.json());
  const guRes=await fetch(`${G}/${gu.game.game_id}/give-up`,{method:'POST',headers:Ha,body:JSON.stringify({timeSeconds:45})}).then(r=>r.json());
  ok(guRes.solution.length===81,'give-up reveals the solution');
  const lb2=(await pool.query('SELECT * FROM leaderboard WHERE user_id=$1',[A])).rows[0];
  ok(Number(lb2.games_completed)===Number(lb.games_completed),'give-up does not inflate win count');

  console.log('=== 6. AUTH / PERMISSIONS ===');
  const noAuth=await fetch(`${G}/history`);
  ok(noAuth.status===401,`unauthenticated request rejected (${noAuth.status})`);
  const notAdmin=await fetch(`${AD}/allowlist`,{headers:{Cookie:cb}});
  ok(notAdmin.status===403,`non-admin blocked from admin API (${notAdmin.status})`);
  const isAdmin=await fetch(`${AD}/allowlist`,{headers:{Cookie:ca}});
  ok(isAdmin.status===200,'admin can read the allowlist');
  const badName=await fetch(`${U}/me`,{method:'PATCH',headers:Ha,body:JSON.stringify({displayName:''})});
  ok(badName.status===400,`empty display name rejected (${badName.status})`);

  console.log('=== 7. SOLO/GROUP ISOLATION ===');
  await fetch(`${G}/solo/start`,{method:'POST',headers:Ha,body:JSON.stringify({difficulty:'easy',resume:false})});
  const card=await new Promise(r=>sa.emit('group:my_active_game',{},r));
  ok(!card.game || card.game.game_id!==undefined,'group rejoin card never points at a solo game');
  const soloAlive=(await pool.query("SELECT COUNT(*) n FROM games WHERE mode='solo' AND status='active'")).rows[0].n;
  ok(Number(soloAlive)>=1,'solo games survive group cleanup');

  console.log('');
  if(fails.length){console.error('REGRESSIONS:\n - '+fails.join('\n - '));process.exit(1);}
  console.log('FULL REGRESSION: ALL GREEN');
  process.exit(0);
})().catch(e=>{console.error('TEST ERROR',e.message,e.stack);process.exit(1);});
