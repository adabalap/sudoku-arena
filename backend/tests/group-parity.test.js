const path=require('path'), fs=require('fs');
const DB_PATH=path.join(__dirname,'..','data','test-parity.db');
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
  const B=(await pool.query(`INSERT INTO users (google_sub,email,display_name,role,status) VALUES ('b','b@x','Bob','player','online') RETURNING id`)).rows[0].id;
  const app=express(); app.use(express.json()); app.use(cookieParser()); app.use('/api/games',gamesRouter);
  const srv=http.createServer(app); createSocketServer(srv);
  await new Promise(r=>srv.listen(4530,r));
  const Ha={'Content-Type':'application/json',Cookie:`sudoku_session=${jwt.sign({userId:A},'t')}`};
  const Hb={'Content-Type':'application/json',Cookie:`sudoku_session=${jwt.sign({userId:B},'t')}`};
  const G='http://localhost:4530/api/games';

  const sa=C('http://localhost:4530',{extraHeaders:{Cookie:`sudoku_session=${jwt.sign({userId:A},'t')}`}});
  const sb=C('http://localhost:4530',{extraHeaders:{Cookie:`sudoku_session=${jwt.sign({userId:B},'t')}`}});
  await Promise.all([new Promise(r=>sa.on('connect',r)),new Promise(r=>sb.on('connect',r))]);

  const g=await new Promise(r=>sa.emit('group:create',{difficulty:'medium'},r));
  await new Promise(r=>sb.emit('group:join',{gameId:g.gameId},r));
  await new Promise(r=>sa.emit('group:start',{gameId:g.gameId},r));
  const {puzzle,solution}=(await pool.query('SELECT puzzle,solution FROM games WHERE id=$1',[g.gameId])).rows[0];
  const blanks=[]; puzzle.forEach((v,i)=>{if(v===0)blanks.push(i);});

  console.log('=== HINT works for a group participant ===');
  const hint=await fetch(`${G}/${g.gameId}/hint`,{method:'POST',headers:Ha,body:JSON.stringify({cellIndex:blanks[0]})}).then(r=>r.json());
  ok(hint.value===solution[blanks[0]],'hint returns the correct value in a group game');
  const hu=(await pool.query('SELECT hints_used FROM game_participants WHERE game_id=$1 AND user_id=$2',[g.gameId,A])).rows[0];
  ok(hu.hints_used===1,`hint is counted against the player (${hu.hints_used}) — it has a cost`);

  console.log('=== HINT is per-player, not shared ===');
  const hub=(await pool.query('SELECT hints_used FROM game_participants WHERE game_id=$1 AND user_id=$2',[g.gameId,B])).rows[0];
  ok(hub.hints_used===0,"another player's hint count is unaffected");

  console.log('=== CHECK works for a group participant ===');
  const board=[...puzzle];
  blanks.slice(0,2).forEach(i=>board[i]=solution[i]);
  const wrongAt=blanks[5]; board[wrongAt]=solution[wrongAt]===9?1:solution[wrongAt]+1;
  const chk=await fetch(`${G}/${g.gameId}/check`,{method:'POST',headers:Ha,body:JSON.stringify({boardState:board})}).then(r=>r.json());
  ok(chk.wrong.length===1 && chk.wrong[0]===wrongAt,'check flags exactly the wrong cell in a group game');

  console.log('=== A non-participant cannot hint or check someone else\u2019s game ===');
  const C2=(await pool.query(`INSERT INTO users (google_sub,email,display_name,role,status) VALUES ('c','c@x','Cara','player','online') RETURNING id`)).rows[0].id;
  const Hc={'Content-Type':'application/json',Cookie:`sudoku_session=${jwt.sign({userId:C2},'t')}`};
  const r=await fetch(`${G}/${g.gameId}/check`,{method:'POST',headers:Hc,body:JSON.stringify({boardState:board})});
  ok(r.status===403,`outsider blocked from check (${r.status})`);

  console.log('=== RESET keeps the clock (progress drops, elapsed does not) ===');
  sa.emit('group:progress',{gameId:g.gameId,boardState:board,mistakes:1,elapsedSeconds:120,notesState:{}});
  await wait(400);
  sa.emit('group:progress',{gameId:g.gameId,boardState:puzzle,mistakes:1,elapsedSeconds:125,notesState:{}});
  await wait(400);
  const afterReset=(await pool.query('SELECT cells_filled,elapsed_seconds FROM game_participants WHERE game_id=$1 AND user_id=$2',[g.gameId,A])).rows[0];
  ok(Number(afterReset.cells_filled)===0,`board cleared to 0 filled (${afterReset.cells_filled})`);
  ok(Number(afterReset.elapsed_seconds)>=125,`clock kept running through the reset (${afterReset.elapsed_seconds}s)`);

  console.log('=== HINTS carry into the final result as a tiebreaker ===');
  await new Promise(r=>sa.emit('group:complete',{gameId:g.gameId,boardState:solution,timeSeconds:130,mistakes:1,hintsUsed:1},r));
  const res=(await pool.query('SELECT hints_used,mistakes FROM results WHERE game_id=$1 AND user_id=$2',[g.gameId,A])).rows[0];
  ok(res.hints_used===1,`hints recorded in the result (${res.hints_used})`);
  ok(res.mistakes===1,`mistakes recorded in the result (${res.mistakes})`);

  console.log('');
  if(fails.length){console.error('FAILURES:',fails.join(' | '));process.exit(1);}
  console.log('GROUP PARITY: HINT, CHECK, RESET AND COUNTERS ALL WORK');
  process.exit(0);
})().catch(e=>{console.error('TEST ERROR',e.message);process.exit(1);});
