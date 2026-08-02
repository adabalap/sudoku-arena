const path=require('path'), fs=require('fs');
// Isolated scratch DB per test file, anchored to this folder so the path is
// identical whatever the working directory, and removed first so the suite
// is order-independent and safe to re-run.
const DB_PATH=path.join(__dirname,'..','data','test-engine.db');
fs.mkdirSync(path.dirname(DB_PATH),{recursive:true});
for (const suffix of ['','-wal','-shm']) { try { fs.rmSync(DB_PATH+suffix,{force:true}); } catch (e) {} }
// Isolated scratch DB per test file, removed first so the suite is
// order-independent and safe to re-run.
require('dotenv/config');
process.env.SQLITE_PATH=DB_PATH; process.env.SESSION_SECRET='t'; process.env.GOOGLE_CLIENT_ID='t';
const {solve, countSolutions, isValidPlacement}=require('../dist/sudoku/solver');
const {generatePuzzle}=require('../dist/sudoku/generator');
let fails=[]; const ok=(c,m)=>{ console.log((c?'  PASS  ':'  FAIL  ')+m); if(!c) fails.push(m); };

console.log('=== A. PUZZLE ENGINE (the foundation — everything else is worthless if this is wrong) ===');
const clueCounts={easy:[],medium:[],tough:[]};
let allUnique=true, allValid=true, allSolvable=true;
for (const d of ['easy','medium','tough']) {
  for (let i=0;i<8;i++){
    const {puzzle,solution}=generatePuzzle(d);
    clueCounts[d].push(puzzle.filter(v=>v!==0).length);
    if(countSolutions(puzzle,2)!==1) allUnique=false;
    // solution must itself be a legal grid
    for(let idx=0;idx<81;idx++){
      const v=solution[idx]; const tmp=[...solution]; tmp[idx]=0;
      if(!isValidPlacement(tmp,idx,v)) allValid=false;
    }
    // puzzle must be consistent with its solution
    if(!puzzle.every((v,idx)=>v===0||v===solution[idx])) allSolvable=false;
  }
}
ok(allUnique,'every generated puzzle has exactly ONE solution (24 puzzles checked)');
ok(allValid,'every solution is a legal Sudoku grid (no row/col/box conflicts)');
ok(allSolvable,'every puzzle is consistent with its stated solution');
const avg=d=>Math.round(clueCounts[d].reduce((a,b)=>a+b,0)/clueCounts[d].length);
console.log(`         clue counts -> easy ~${avg('easy')}, medium ~${avg('medium')}, tough ~${avg('tough')}`);
ok(avg('easy')>avg('medium') && avg('medium')>avg('tough'),'difficulty tiers have strictly decreasing clue counts');
ok(avg('tough')>=17,'tough stays above the 17-clue theoretical minimum');

console.log('');
console.log('=== B. SOLVER CORRECTNESS ===');
const {puzzle:p2}=generatePuzzle('medium');
const work=[...p2];
ok(solve(work)===true,'solver can solve a generated puzzle');
ok(work.every(v=>v!==0),'solved board is fully filled');
const dup=[...p2]; // deliberately corrupt: place a duplicate in a row
let placed=false;
for(let r=0;r<9&&!placed;r++){ for(let c=0;c<9;c++){ const i=r*9+c;
  if(p2[i]===0){ const other=p2.slice(r*9,r*9+9).find(v=>v!==0); if(other){ dup[i]=other; placed=true; break; } } } }
ok(placed && countSolutions(dup,1)===0,'solver correctly reports an inconsistent board as unsolvable');

if(fails.length){console.error('\nENGINE FAILURES:',fails.join(' | '));process.exit(1);}
console.log('\nENGINE SANITY: OK');
