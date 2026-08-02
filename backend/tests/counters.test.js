const path=require('path'), fs=require('fs');
const DB_PATH=path.join(__dirname,'..','data','test-counters.db');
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
  const A=(await pool.query(`INSERT INTO users (google_sub,email,display_name,role,status) VALUES ('a','a@x','Alice','player','online') RETURNING id`)).rows[0].id;
  const app=express(); app.use(express.json()); app.use(cookieParser()); app.use('/api/games',gamesRouter);
  const srv=http.createServer(app); createSocketServer(srv);
  await new Promise(r=>srv.listen(4550,r));
  const H={'Content-Type':'application/json',Cookie:`sudoku_session=${jwt.sign({userId:A},'t')}`};
  const G='http://localhost:4550/api/games';

  console.log('=== SOLO: a stale autosave cannot erase a hint ===');
  const st=await fetch(`${G}/solo/start`,{method:'POST',headers:H,body:JSON.stringify({difficulty:'easy',resume:false})}).then(r=>r.json());
  const gid=st.game.game_id;
  const {puzzle,solution}=(await pool.query('SELECT puzzle,solution FROM games WHERE id=$1',[gid])).rows[0];
  const blanks=[]; puzzle.forEach((v,i)=>{if(v===0)blanks.push(i);});

  await fetch(`${G}/${gid}/hint`,{method:'POST',headers:H,body:JSON.stringify({cellIndex:blanks[0]})});
  await fetch(`${G}/${gid}/hint`,{method:'POST',headers:H,body:JSON.stringify({cellIndex:blanks[1]})});
  let row=(await pool.query('SELECT hints_used FROM game_participants WHERE game_id=$1',[gid])).rows[0];
  ok(row.hints_used===2,`server recorded 2 hints (${row.hints_used})`);

  // An autosave built from state captured BEFORE the hints — the real race.
  await fetch(`${G}/${gid}/state`,{method:'PUT',headers:H,body:JSON.stringify({
    boardState:puzzle, mistakes:0, hintsUsed:0, elapsedSeconds:30})});
  row=(await pool.query('SELECT hints_used FROM game_participants WHERE game_id=$1',[gid])).rows[0];
  ok(row.hints_used===2,`stale autosave did NOT erase the hints (still ${row.hints_used})`);

  console.log('=== SOLO: mistakes cannot be talked down ===');
  await fetch(`${G}/${gid}/state`,{method:'PUT',headers:H,body:JSON.stringify({
    boardState:puzzle, mistakes:5, hintsUsed:2, elapsedSeconds:40})});
  await fetch(`${G}/${gid}/state`,{method:'PUT',headers:H,body:JSON.stringify({
    boardState:puzzle, mistakes:0, hintsUsed:2, elapsedSeconds:50})});
  row=(await pool.query('SELECT mistakes FROM game_participants WHERE game_id=$1',[gid])).rows[0];
  ok(row.mistakes===5,`mistakes stayed at 5 after a client reported 0 (${row.mistakes})`);

  console.log('=== SOLO: counters carry into the recorded result ===');
  await fetch(`${G}/${gid}/complete`,{method:'POST',headers:H,body:JSON.stringify({boardState:solution,timeSeconds:60})});
  const res=(await pool.query('SELECT mistakes,hints_used FROM results WHERE game_id=$1',[gid])).rows[0];
  ok(res.mistakes===5 && res.hints_used===2,`result records 5 mistakes / 2 hints (${res.mistakes}/${res.hints_used})`);

  console.log('=== SOLO: no coins are lost or gained by the counters ===');
  const w=(await pool.query('SELECT * FROM user_coin_balances WHERE user_id=$1',[A])).rows[0];
  ok(w.bronze===1,`easy win still paid exactly 1 bronze (${w.bronze})`);

  console.log('=== GROUP: same guarantees over sockets ===');
  const sock=C('http://localhost:4550',{extraHeaders:{Cookie:`sudoku_session=${jwt.sign({userId:A},'t')}`}});
  await new Promise(r=>sock.on('connect',r));
  const g=await new Promise(r=>sock.emit('group:create',{difficulty:'easy'},r));
  await new Promise(r=>sock.emit('group:start',{gameId:g.gameId},r));
  const gp=(await pool.query('SELECT puzzle,solution FROM games WHERE id=$1',[g.gameId])).rows[0];
  const gblanks=[]; gp.puzzle.forEach((v,i)=>{if(v===0)gblanks.push(i);});

  await fetch(`${G}/${g.gameId}/hint`,{method:'POST',headers:H,body:JSON.stringify({cellIndex:gblanks[0]})});
  sock.emit('group:progress',{gameId:g.gameId,boardState:gp.puzzle,mistakes:4,elapsedSeconds:60,notesState:{}});
  await wait(400);
  sock.emit('group:progress',{gameId:g.gameId,boardState:gp.puzzle,mistakes:0,elapsedSeconds:70,notesState:{}});
  await wait(400);
  const grow=(await pool.query('SELECT mistakes,hints_used FROM game_participants WHERE game_id=$1',[g.gameId])).rows[0];
  ok(grow.mistakes===4,`group mistakes held at 4 after a client reported 0 (${grow.mistakes})`);
  ok(grow.hints_used===1,`group hint survived subsequent progress updates (${grow.hints_used})`);

  console.log('=== GROUP: completion cannot under-report either counter ===');
  await pool.query("UPDATE games SET started_at = datetime('now','-5 minutes') WHERE id=$1",[g.gameId]);
  await pool.query("UPDATE game_participants SET started_at = datetime('now','-5 minutes') WHERE game_id=$1",[g.gameId]);
  await new Promise(r=>sock.emit('group:complete',{gameId:g.gameId,boardState:gp.solution,timeSeconds:90,mistakes:0,hintsUsed:0},r));
  await wait(400);
  const gres=(await pool.query('SELECT mistakes,hints_used FROM results WHERE game_id=$1',[g.gameId])).rows[0];
  ok(gres.mistakes===4,`result kept 4 mistakes despite a 0 claim (${gres.mistakes})`);
  ok(gres.hints_used===1,`result kept 1 hint despite a 0 claim (${gres.hints_used})`);

  console.log('');
  if(fails.length){console.error('FAILURES:',fails.join(' | '));process.exit(1);}
  console.log('COUNTERS: MONOTONIC AND ACCOUNTABLE IN BOTH MODES');
  process.exit(0);
})().catch(e=>{console.error('TEST ERROR',e.message);process.exit(1);});
