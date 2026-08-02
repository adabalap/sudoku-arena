const path=require('path'), fs=require('fs');
// Isolated scratch DB per test file, anchored to this folder so the path is
// identical whatever the working directory, and removed first so the suite
// is order-independent and safe to re-run.
const DB_PATH=path.join(__dirname,'..','data','test-check.db');
fs.mkdirSync(path.dirname(DB_PATH),{recursive:true});
for (const suffix of ['','-wal','-shm']) { try { fs.rmSync(DB_PATH+suffix,{force:true}); } catch (e) {} }
// Isolated scratch DB per test file, removed first so the suite is
// order-independent and safe to re-run.
require('dotenv/config');
process.env.SQLITE_PATH=DB_PATH; process.env.SESSION_SECRET='t'; process.env.GOOGLE_CLIENT_ID='t';
const express=require('express'),cookieParser=require('cookie-parser'),jwt=require('jsonwebtoken');
const {pool}=require('../dist/db'); const {gamesRouter}=require('../dist/routes/games');
let fails=[]; const ok=(c,m)=>{ console.log((c?'  PASS  ':'  FAIL  ')+m); if(!c) fails.push(m); };
(async()=>{
  const A=(await pool.query(`INSERT INTO users (google_sub,email,display_name,role,status) VALUES ('a','a@x','Alice','player','online') RETURNING id`)).rows[0].id;
  const B=(await pool.query(`INSERT INTO users (google_sub,email,display_name,role,status) VALUES ('b','b@x','Bob','player','online') RETURNING id`)).rows[0].id;
  const app=express(); app.use(express.json()); app.use(cookieParser()); app.use('/api/games',gamesRouter);
  app.listen(4490);
  const Ha={'Content-Type':'application/json',Cookie:`sudoku_session=${jwt.sign({userId:A},'t')}`};
  const Hb={'Content-Type':'application/json',Cookie:`sudoku_session=${jwt.sign({userId:B},'t')}`};
  const G='http://localhost:4490/api/games';

  const st=await fetch(`${G}/solo/start`,{method:'POST',headers:Ha,body:JSON.stringify({difficulty:'easy',resume:false})}).then(r=>r.json());
  const gid=st.game.game_id;
  const {puzzle,solution}=(await pool.query('SELECT puzzle,solution FROM games WHERE id=$1',[gid])).rows[0];

  // 3 correct entries, 2 deliberately wrong
  const board=[...puzzle]; const blanks=[]; puzzle.forEach((v,i)=>{if(v===0)blanks.push(i);});
  blanks.slice(0,3).forEach(i=>board[i]=solution[i]);
  const wrongIdx=blanks.slice(3,5);
  wrongIdx.forEach(i=>board[i]=solution[i]===9?1:solution[i]+1);

  const res=await fetch(`${G}/${gid}/check`,{method:'POST',headers:Ha,body:JSON.stringify({boardState:board})}).then(r=>r.json());
  ok(res.wrong.length===2,`reports exactly the 2 wrong entries (got ${res.wrong.length})`);
  ok(wrongIdx.every(i=>res.wrong.includes(i)),'identifies the correct cells as wrong');
  ok(!res.wrong.some(i=>puzzle[i]!==0),'never flags a given clue as wrong');

  const clean=[...puzzle]; blanks.slice(0,3).forEach(i=>clean[i]=solution[i]);
  const res2=await fetch(`${G}/${gid}/check`,{method:'POST',headers:Ha,body:JSON.stringify({boardState:clean})}).then(r=>r.json());
  ok(res2.wrong.length===0,'reports nothing wrong when all entries are correct');

  ok(!JSON.stringify(res).includes('solution') && res.wrong.every(i=>typeof i==='number'),
     'response leaks only indices, never the answers — cannot be used as a solver');

  const r3=await fetch(`${G}/${gid}/check`,{method:'POST',headers:Hb,body:JSON.stringify({boardState:board})});
  ok(r3.status===403,`another user cannot check your board (${r3.status})`);

  const r4=await fetch(`${G}/${gid}/check`,{method:'POST',headers:Ha,body:JSON.stringify({boardState:[1,2,3]})});
  ok(r4.status===400,`malformed board rejected (${r4.status})`);

  if(fails.length){console.error('FAILURES:',fails.join(' | '));process.exit(1);}
  console.log('CHECK ENDPOINT: OK');
  process.exit(0);
})().catch(e=>{console.error('TEST ERROR',e.message);process.exit(1);});
