const path=require('path'), fs=require('fs');
const DB_PATH=path.join(__dirname,'..','data','test-persist.db');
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
  await new Promise(r=>srv.listen(4520,r));
  const ca=`sudoku_session=${jwt.sign({userId:A},'t')}`;
  const H={'Content-Type':'application/json',Cookie:ca};
  const G='http://localhost:4520/api/games';

  console.log('=== SOLO: the exact scenario reported — play, leave, come back ===');
  let st=await fetch(`${G}/solo/start`,{method:'POST',headers:H,body:JSON.stringify({difficulty:'tough',resume:false})}).then(r=>r.json());
  const gid=st.game.game_id;
  const {puzzle,solution}=(await pool.query('SELECT puzzle,solution FROM games WHERE id=$1',[gid])).rows[0];

  // Player fills 4 squares, makes 1 mistake, uses 2 hints, plays 61 seconds.
  const board=[...puzzle]; const blanks=[]; puzzle.forEach((v,i)=>{if(v===0)blanks.push(i);});
  blanks.slice(0,4).forEach(i=>board[i]=solution[i]);
  const notes={ [blanks[10]]: [1,4,7] };
  await fetch(`${G}/${gid}/hint`,{method:'POST',headers:H,body:JSON.stringify({cellIndex:blanks[20]})});
  await fetch(`${G}/${gid}/hint`,{method:'POST',headers:H,body:JSON.stringify({cellIndex:blanks[21]})});
  // ...this is what autosave / leaving the tab must send:
  await fetch(`${G}/${gid}/state`,{method:'PUT',headers:H,body:JSON.stringify({
    boardState:board, notesState:notes, mistakes:1, hintsUsed:2, elapsedSeconds:61})});

  // Player returns later and resumes.
  const back=await fetch(`${G}/solo/start`,{method:'POST',headers:H,body:JSON.stringify({difficulty:'tough',resume:true})}).then(r=>r.json());
  const filled=back.game.board_state.filter((v,i)=>puzzle[i]===0 && v!==0).length;
  ok(back.game.game_id===gid,'resumes the SAME game');
  ok(filled===4,`board keeps the 4 filled squares (got ${filled}) — not reset to empty`);
  ok(back.game.mistakes===1,`mistakes preserved (got ${back.game.mistakes}) — not reset to 0`);
  ok(back.game.hints_used===2,`hints preserved (got ${back.game.hints_used})`);
  ok(back.game.elapsed_seconds===61,`timer preserved at 61s (got ${back.game.elapsed_seconds}s) — not restarted`);
  ok(JSON.stringify(back.game.notes_state)===JSON.stringify(notes),'pencil marks preserved');

  const saved=await fetch(`${G}/solo/saved`,{headers:{Cookie:ca}}).then(r=>r.json());
  const card=saved.saved.find(x=>x.difficulty==='tough');
  ok(card && card.filled===4,`"saved puzzle" card reports 4 filled, not 0 (got ${card&&card.filled})`);

  console.log('=== GROUP: same round-trip, including notes ===');
  const sock=C('http://localhost:4520',{extraHeaders:{Cookie:ca}});
  await new Promise(r=>sock.on('connect',r));
  const g=await new Promise(r=>sock.emit('group:create',{difficulty:'easy'},r));
  await new Promise(r=>sock.emit('group:start',{gameId:g.gameId},r));
  const gp=(await pool.query('SELECT puzzle,solution FROM games WHERE id=$1',[g.gameId])).rows[0];
  const gblanks=[]; gp.puzzle.forEach((v,i)=>{if(v===0)gblanks.push(i);});
  const gboard=[...gp.puzzle]; gblanks.slice(0,3).forEach(i=>gboard[i]=gp.solution[i]);
  const gnotes={ [gblanks[5]]: [2,9] };
  sock.emit('group:progress',{gameId:g.gameId,boardState:gboard,mistakes:2,elapsedSeconds:88,notesState:gnotes});
  await wait(500);

  const row=(await pool.query('SELECT board_state,notes_state,mistakes,elapsed_seconds FROM game_participants WHERE game_id=$1 AND user_id=$2',[g.gameId,A])).rows[0];
  const gfilled=row.board_state.filter((v,i)=>gp.puzzle[i]===0 && v!==0).length;
  ok(gfilled===3,`group board persisted (${gfilled} filled)`);
  ok(row.mistakes===2,`group mistakes persisted (${row.mistakes})`);
  ok(row.elapsed_seconds===88,`group elapsed persisted (${row.elapsed_seconds}s)`);
  ok(JSON.stringify(row.notes_state)===JSON.stringify(gnotes),'group pencil marks persisted (previously always lost)');

  // Reconnect and confirm resync hands it all back
  sock.disconnect(); await wait(400);
  const sock2=C('http://localhost:4520',{extraHeaders:{Cookie:ca}});
  const resyncP=new Promise(r=>sock2.on('group:resync',r));
  await new Promise(r=>sock2.on('connect',r));
  const rs=await resyncP;
  const rfilled=rs.myBoardState.filter((v,i)=>gp.puzzle[i]===0 && v!==0).length;
  ok(rfilled===3,`resync restores the board (${rfilled} filled)`);
  ok(rs.myMistakes===2,`resync restores mistakes (${rs.myMistakes})`);
  ok(rs.myElapsedSeconds===88,`resync restores the clock at 88s (${rs.myElapsedSeconds}s)`);
  ok(JSON.stringify(rs.myNotesState)===JSON.stringify(gnotes),'resync restores pencil marks');

  console.log('');
  if(fails.length){console.error('FAILURES:',fails.join(' | '));process.exit(1);}
  console.log('PERSISTENCE: SOLO AND GROUP STATE SURVIVE LEAVING AND RETURNING');
  process.exit(0);
})().catch(e=>{console.error('TEST ERROR',e.message);process.exit(1);});
