import fs from 'node:fs'; import path from 'node:path'; import ts from 'typescript';const files=[];function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(/\.tsx?$/.test(p)&&!p.includes('.test.')&&!p.includes('.spec.'))files.push(p);}}walk('src');
const queries=[], tables=new Set();const methods=new Set(['order','eq','neq','in','is','not','gte','gt','lte','lt','filter','match','like','ilike','contains','containedBy','overlaps','textSearch']);
function split(s){let depth=0,q='',result=[];for(const c of s){if(c==='(')depth++;if(c===')')depth--;if(c===','&&depth===0){result.push(q.trim());q='';}else q+=c;}if(q.trim())result.push(q.trim());return result;}
function parseSelect(s,table,refs,alias){for(const token of split(s)){if(token==='*')continue;const i=token.indexOf('(');if(i>=0){const rel=token.slice(0,i).trim(),actual=rel.split(':').at(-1).split('!')[0],an=rel.split(':')[0].split('!')[0];refs.push({type:'relation',table,field:actual,alias:an});parseSelect(token.slice(i+1,-1),actual,refs,an);continue;}const col=token.replace(/^[a-zA-Z_][a-zA-Z0-9_]*:(?!:)/,'').split('::')[0].split('->')[0].trim();if(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(col))refs.push({type:'select',table,field:col,alias});}}
for(const file of files){const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);const consts=new Map();function discover(n){if(ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.initializer&&(ts.isStringLiteral(n.initializer)||ts.isNoSubstitutionTemplateLiteral(n.initializer)))consts.set(n.name.text,n.initializer.text);ts.forEachChild(n,discover);}discover(source);
function literal(n){return n&&(ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n))?n.text:n&&ts.isIdentifier(n)?consts.get(n.text):undefined;}
function visit(n){if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&n.expression.name.text==='from'&&n.arguments.length&&ts.isStringLiteral(n.arguments[0])&&!n.expression.expression.getText(source).includes('.storage')){const table=n.arguments[0].text;if(/^[a-z][a-z0-9_]*$/.test(table)){tables.add(table);const refs=[],unknown=[];let node=n;while(ts.isPropertyAccessExpression(node.parent)&&node.parent.expression===node&&ts.isCallExpression(node.parent.parent)&&node.parent.parent.expression===node.parent){const call=node.parent.parent,method=node.parent.name.text,args=call.arguments;const v=literal(args[0]);if(method==='select'){if(v!==undefined)parseSelect(v,table,refs);else unknown.push('select:'+args[0]?.getText(source));}
else if(methods.has(method)&&v!==undefined&&v!=='*'){let t=table,f=v;const opts=args[1];if(method==='order'&&opts&&ts.isObjectLiteralExpression(opts)){let rel=opts.properties.find(p=>p.name?.getText(source)==='foreignTable'||p.name?.getText(source)==='referencedTable');if(rel&&ts.isPropertyAssignment(rel)&&literal(rel.initializer))t=literal(rel.initializer);}
if(f.includes('.')){const parts=f.split('.');t=parts[0];f=parts[1];}f=f.split('->')[0];if(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(f))refs.push({type:method,table:t,field:f});}
else if(['insert','update','upsert'].includes(method)&&args[0]&&ts.isObjectLiteralExpression(args[0]))for(const p of args[0].properties){const field=p.name?.getText(source)?.replace(/^['"]|['"]$/g,'');if(field)refs.push({type:method,table,field});}
node=call;}queries.push({table,refs,unknown,file,line:source.getLineAndCharacterOfPosition(n.getStart(source)).line+1});}}ts.forEachChild(n,visit);}visit(source);}
for(const q of queries)for(const r of q.refs)if(/^[a-z][a-z0-9_]*$/.test(r.table))tables.add(r.table);
// Source-only contract guard. The generated schema is the default offline
// contract; optionally supply CLI JSON metadata from a read-only staging query.
// It deliberately does not claim to validate dynamic query builders or runtime data.
function getMember(type,key){return type&&ts.isTypeLiteralNode(type)?type.members.find(m=>m.name?.getText().replace(/^['"]|['"]$/g,'')===key):undefined;}
function memberName(m){return m.name?.getText().replace(/^['"]|['"]$/g,'');}
const schemaSource=ts.createSourceFile('supabase-types.ts',fs.readFileSync('src/integrations/supabase/types.ts','utf8'),ts.ScriptTarget.Latest,true);
const database=schemaSource.statements.find(n=>ts.isTypeAliasDeclaration(n)&&n.name.text==='Database');
const pub=getMember(database?.type,'public')?.type;
const schema=new Map(), functions=new Map();
for(const section of ['Tables','Views']){
  const literalType=getMember(pub,section)?.type;
  if(!literalType||!ts.isTypeLiteralNode(literalType))continue;
  for(const t of literalType.members){
    const row=getMember(t.type,'Row')?.type;
    if(ts.isTypeLiteralNode(row??schemaSource))schema.set(memberName(t),new Set(row.members.map(memberName)));
  }
}
const functionTypes=getMember(pub,'Functions')?.type;
if(functionTypes&&ts.isTypeLiteralNode(functionTypes))for(const f of functionTypes.members){
 const args=getMember(f.type,'Args')?.type;
 if(args&&ts.isTypeLiteralNode(args))functions.set(memberName(f),[{all:args.members.map(memberName),required:args.members.filter(x=>!x.questionToken).map(memberName)}]);
 else functions.set(memberName(f),[]);
}
function argFile(flag){const i=process.argv.indexOf(flag);return i<0?null:process.argv[i+1];}
const columnsSnapshot='scripts/schema-contract-columns.json';
const columnFile=argFile('--columns')??(fs.existsSync(columnsSnapshot)?columnsSnapshot:null);
if(columnFile){
 schema.clear();const data=JSON.parse(fs.readFileSync(columnFile,'utf8'));
 for(const r of data.rows??data){if(!schema.has(r.table_name))schema.set(r.table_name,new Set());schema.get(r.table_name).add(r.column_name);}
}
const functionsSnapshot='scripts/schema-contract-functions.json';
const functionFile=argFile('--functions')??(fs.existsSync(functionsSnapshot)?functionsSnapshot:null);
if(functionFile){
 functions.clear();const data=JSON.parse(fs.readFileSync(functionFile,'utf8'));
 for(const f of data.rows??data){const args=(f.proargnames??[]).slice(0,f.pronargs);const sig={all:args,required:args.slice(0,f.pronargs-f.pronargdefaults),canExecute:f.auth_exec};if(!functions.has(f.proname))functions.set(f.proname,[]);functions.get(f.proname).push(sig);}
}
const defects=[],uncovered=[];
for(const q of queries){
 if(!schema.has(q.table)){(columnFile?defects:uncovered).push(q.file+':'+q.line+' unknown table '+q.table);continue;}
 const relationAliases=new Map(q.refs.filter(r=>r.type==='relation').map(r=>[r.alias,r.field]));
 for(const r of q.refs){
  if(r.type==='relation')continue;
  const table=relationAliases.get(r.table)??r.table;
  // Foreign-key names / embeds may not match a literal table; don't guess.
  if(schema.has(table)&&!schema.get(table).has(r.field))(columnFile?defects:uncovered).push(q.file+':'+q.line+' '+r.type+' '+table+'.'+r.field);
 }
}
let rpcCount=0;const rpcNames=new Set();
for(const file of files){
 const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
 function visit(n){
  if(ts.isCallExpression(n)&&n.arguments.length&&ts.isStringLiteral(n.arguments[0])){
   const callee=n.expression;const name=ts.isPropertyAccessExpression(callee)?callee.name.text:ts.isIdentifier(callee)?callee.text:'';
   if(/rpc$/i.test(name)){
    const fn=n.arguments[0].text;if(!/^[a-z][a-z0-9_]*$/.test(fn))return;
    rpcCount++;rpcNames.add(fn);const signature=functions.get(fn),arg=n.arguments[1];const location=file+':'+(source.getLineAndCharacterOfPosition(n.getStart(source)).line+1);
    if(!signature){(functionFile?defects:uncovered).push(location+' unknown RPC '+fn);}
    else if(signature.length&&arg&&ts.isObjectLiteralExpression(arg)){
     const keys=arg.properties.map(p=>p.name?.getText(source)?.replace(/^['"]|['"]$/g,'')).filter(Boolean);
     const spread=arg.properties.some(p=>ts.isSpreadAssignment(p));
     if(!signature.some(s=>keys.every(k=>s.all.includes(k))&&(spread||s.required.every(k=>keys.includes(k)))))defects.push(location+' wrong RPC arguments '+fn+' ('+keys.join(', ')+')');
    }
   }
  }
  ts.forEachChild(n,visit);
 }
 visit(source);
}
if(process.argv.includes('--refresh-snapshot')){
 if(!argFile('--columns')||!argFile('--functions'))throw new Error('Refresh requires both external metadata files');
 const columnsRaw=JSON.parse(fs.readFileSync(columnFile,'utf8'));const functionsRaw=JSON.parse(fs.readFileSync(functionFile,'utf8'));
 fs.writeFileSync(columnsSnapshot,JSON.stringify({rows:(columnsRaw.rows??columnsRaw).filter(r=>tables.has(r.table_name)).map(({table_name,column_name})=>({table_name,column_name}))},null,2)+'\n');
 fs.writeFileSync(functionsSnapshot,JSON.stringify({rows:(functionsRaw.rows??functionsRaw).filter(r=>rpcNames.has(r.proname)).map(({proname,signature,proargnames,pronargdefaults,pronargs,auth_exec})=>({proname,signature,proargnames,pronargdefaults,pronargs,auth_exec}))},null,2)+'\n');
}
for(const line of [...new Set(defects)])console.error(line);
console.log(JSON.stringify({literalTableQueries:queries.length,literalColumnReferences:queries.reduce((n,q)=>n+q.refs.length,0),literalRpcCalls:rpcCount,unresolvedSelects:queries.flatMap(t=>t.unknown).length,contract:columnFile?'verified column metadata':'generated database types',uncovered:uncovered.length,defects:[...new Set(defects)].length}));
if(defects.length)process.exitCode=1;
