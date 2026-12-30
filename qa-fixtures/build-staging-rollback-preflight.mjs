// Build a non-persistent staging DDL validation transaction.
// No database command is executed here. Explicit migration filenames only.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

function statements(src) {
  const out=[];let start=0,token="",i=0;
  while(i<src.length){
    if(src.startsWith("--",i)){const e=src.indexOf("\n",i+2);i=e<0?src.length:e+1;token+=" ";continue;}
    if(src.startsWith("/*",i)){let depth=1;i+=2;while(i<src.length&&depth){if(src.startsWith("/*",i)){depth++;i+=2;}else if(src.startsWith("*/",i)){depth--;i+=2;}else i++;}if(depth)throw Error("Unterminated block comment");token+=" ";continue;}
    const c=src[i];
    if(c==="'"||c==='"'){const quote=c,escape=quote==="'"&&/(?:^|[^A-Za-z0-9_])[Ee]$/.test(src.slice(0,i));i++;let closed=false;while(i<src.length){if(src[i]===quote){i++;if(src[i]===quote){i++;continue;}closed=true;break;}if(src[i]==="\\"&&escape&&src[i+1]!==undefined){i+=2;continue;}i++;}if(!closed)throw Error("Unterminated string");token+=" ? ";continue;}
    const tag=src.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/)?.[0];
    if(tag){const end=src.indexOf(tag,i+tag.length);if(end<0)throw Error("Unterminated dollar quote");i=end+tag.length;token+=" ? ";continue;}
    if(c===";"){out.push({start,end:i+1,text:token.trim().replace(/\s+/g," ").toLowerCase()});start=i+1;token="";i++;continue;}
    token+=c;i++;
  }
  if(token.trim())throw Error("SQL statement lacks final semicolon");
  return out.filter(s=>s.text);
}
const tx=/^(begin|start transaction|commit|end|rollback|abort|savepoint|release savepoint|prepare transaction|set transaction)\b/;
function stripMigration(src){
  const stmts=statements(src), controls=stmts.filter(s=>tx.test(s.text));
  if(!controls.length)return src;
  if(controls.length!==2||controls[0]!==stmts[0]||controls[1]!==stmts.at(-1)||controls[0].text!=="begin"||controls[1].text!=="commit")throw Error("Unexpected transaction control in migration: "+controls.map(s=>s.text).join(", "));
  return src.slice(controls[0].end,controls[1].start);
}
function assemble(files,smoke=""){
 if(smoke&&statements(smoke).some(s=>tx.test(s.text)))throw Error("Smoke must contain no transaction controls");
 const chunks=files.map(({file,sql})=>"\n-- Validation of "+file+"\n"+stripMigration(sql));
 const out="BEGIN;\n"+chunks.join("\n")+"\n"+smoke+"\nSELECT 'STAGING_STAGED_DDL_ROLLBACK_OK' AS verification;\nROLLBACK;\n";
 const controls=statements(out).filter(s=>tx.test(s.text)).map(s=>s.text);
 assert.deepEqual(controls,["begin","rollback"],"Exactly one outer BEGIN and ROLLBACK; no COMMIT");
 return out;
}
if(process.argv.includes("--self-test")){
 assert.doesNotThrow(()=>assemble([{file:"synthetic",sql:"begin; create function f() returns void language plpgsql as $$ begin perform 'COMMIT;'; end; $$; -- harmless comment\ncommit;"}]));
 assert.throws(()=>assemble([{file:"unsafe",sql:"begin; select 1; commit; begin; select 2; commit;"}]));
 assert.throws(()=>assemble([{file:"unsafe",sql:"start transaction; select 1; commit;"}]));
 assert.throws(()=>assemble([{file:"unsafe",sql:"select 1; commit and chain;"}]));
 assert.doesNotThrow(()=>assemble([{file:"unwrapped",sql:"select 'COMMIT;'; /* nested /* comment */ OK */ select 1;"}]));
 console.log("PASS transaction-boundary parser");process.exit(0);
}
const [output,...args]=process.argv.slice(2);
const smoke=args.includes("--smoke")?fs.readFileSync("qa-fixtures/audit-integral-staging-smoke.sql","utf8"):"";
const files=args.filter(a=>a!=="--smoke");
if(!output||!files.length||new Set(files).size!==files.length)throw Error("Usage: node qa-fixtures/build-staging-rollback-preflight.mjs OUTPUT VERSION_NAME.sql ...");
let previous="";
const inputs=files.map(file=>{
 if(!/^\d{14}_[a-z0-9_]+\.sql$/.test(file)||file<=previous)throw Error("Explicit ordered migration filenames only");
 previous=file;const full=path.join("supabase","migrations",file);return {file,sql:fs.readFileSync(full,"utf8").replace(/^\uFEFF/,"")};
});
const sql=assemble(inputs,smoke);fs.writeFileSync(output,sql,{encoding:"utf8",flag:"wx"});console.log(JSON.stringify({files,transactionControls:["begin","rollback"],bytes:Buffer.byteLength(sql)}));
