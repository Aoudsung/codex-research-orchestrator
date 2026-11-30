import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { BridgeDatabase } from '../src/core/bridge-db.mjs';
import { McpStdioServer } from '../src/core/mcp-server.mjs';
import { ProjectReader, safePath, normalizeTask } from '../src/workbench/reader.mjs';
import { createWorkbench } from '../src/workbench/server.mjs';
import { DemoReader } from '../src/workbench/demo.mjs';
import { callBridgeTool } from '../src/workbench/mcp-client.mjs';

function workspace(t) {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'workbench-test-')));
  t.after(() => fs.rmSync(project,{recursive:true,force:true}));
  return project;
}
function bridge(project,t) {
  const db = new BridgeDatabase(path.join(project,'.agent-bridge/bridge.sqlite'));
  t.after(() => db.db.close());
  return db;
}
function task(db,project,extra={}) {
  return db.createTask({fromAgent:'codex',assignedTo:'claude-code',title:'Synthetic task',prompt:'Do not call a provider',cwd:project,requiredModel:'synthetic-model',permissions:{readRoots:['.'],writeRoots:[]},metadata:{role:'reviewer',deliveryMode:'read_only'},...extra});
}
function fileState(project) {
  const out = {};
  // SQLite WAL readers update shared-memory coordination, not persistent records.
  const walk = dir => { for (const e of fs.readdirSync(dir,{withFileTypes:true})) { const f=path.join(dir,e.name); if(e.isDirectory()) walk(f); else if(e.isFile()&&!e.name.endsWith('-shm')) out[path.relative(project,f)]=fs.readFileSync(f); } };
  walk(project); return out;
}
function assertSameFiles(project,before) {
  const after=fileState(project);
  assert.deepEqual(Object.keys(after).sort(),Object.keys(before).sort());
  for(const name of Object.keys(before)) assert.ok(after[name].equals(before[name]),`Unexpected persistent file change: ${name}`);
}
async function request(app,route,{method='GET',body,headers={}}={}) {
  const response = await fetch(app.origin+route,{method,headers:{Authorization:`Bearer ${app.token}`,...(method==='POST'?{Origin:app.origin,'Content-Type':'application/json'}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:response.status,body:await response.json()};
}
async function appFor(t,options) { const app=await createWorkbench(options); t.after(()=>app.close()); return app; }

test('missing sources and all GET routes never initialize a project',async t=>{
  const project=workspace(t), app=await appFor(t,{project});
  const before=fileState(project);
  const result=await request(app,'/api/snapshot');
  assert.equal(result.status,200); assert.equal(result.body.sources.bridge.status,'missing');
  assert.equal(result.body.totals.tasks,null); assert.equal(result.body.control.paused,null);
  assert.equal((await request(app,'/api/tasks')).status,404);
  assert.equal((await request(app,'/api/capabilities')).status,200);
  assertSameFiles(project,before);
});

test('read-only lists retain unread messages, paginate without duplicates, and report corrupt sources',async t=>{
  const project=workspace(t), db=bridge(project,t), record=task(db,project);
  for(let i=0;i<5;i++) db.sendMessage({fromAgent:'codex',toAgent:'claude-code',taskId:record.id,content:`message ${i} <script>alert(1)</script>`});
  fs.mkdirSync(path.join(project,'.research-memory')); fs.writeFileSync(path.join(project,'.research-memory/memory.sqlite3'),'invalid sqlite');
  const before=fileState(project), reader=new ProjectReader(project);
  const first=reader.list('messages',new URLSearchParams({taskId:record.id,limit:'2'}));
  const second=reader.list('messages',new URLSearchParams({taskId:record.id,limit:'2',cursor:first.nextCursor}));
  assert.equal(first.hasMore,true); assert.equal(new Set([...first.items,...second.items].map(m=>m.id)).size,4);
  assert.throws(()=>reader.list('messages',new URLSearchParams({taskId:'other',cursor:first.nextCursor})),/Cursor/);
  assert.equal(reader.task(record.id).limits.messages,0);
  const source=reader.source(new URLSearchParams({kind:'message',id:first.items[0].id,offset:'2',limit:'10'}));
  assert.equal(source.text.length,10); assert.equal(source.hasMore,true);
  assert.ok(reader.list('messages').items.every(m=>m.status==='unread'&&m.readAt===null));
  assert.equal(reader.snapshot().sources.memory.status,'error');
  assertSameFiles(project,before);
});

test('memory is observed without check/invalidation; document scope rejects escape and symlinks',t=>{
  const project=workspace(t); fs.writeFileSync(path.join(project,'controls.md'),'changed source');
  fs.mkdirSync(path.join(project,'.research-memory'));
  const memory=new DatabaseSync(path.join(project,'.research-memory/memory.sqlite3'));
  memory.exec('CREATE TABLE config(key TEXT,value TEXT); CREATE TABLE records(id INTEGER PRIMARY KEY,kind TEXT,title TEXT,summary TEXT,source TEXT,scope TEXT,claim_status TEXT,body TEXT,state TEXT,updated_at TEXT); CREATE TABLE dependencies(record_id INTEGER,dependency_id INTEGER)');
  memory.prepare('INSERT INTO config VALUES(?,?)').run('version','1'); memory.prepare('INSERT INTO config VALUES(?,?)').run('project',project); memory.prepare('INSERT INTO config VALUES(?,?)').run('controls','["controls.md"]');
  memory.prepare('INSERT INTO records VALUES(1,?,?,?,?,?,?,?,?,?)').run('claim','Fictional claim','Bounded summary','controls.md','synthetic','conjecture','original source','current','2026-01-01'); memory.close();
  const before=fileState(project), reader=new ProjectReader(project);
  assert.equal(reader.list('evidence').items[0].claimStatus,'conjecture');
  assert.equal(reader.list('evidence').items[0].recordState,'current');
  assert.equal(reader.source(new URLSearchParams({kind:'memory',id:'1'})).text,'original source');
  assert.equal(reader.source(new URLSearchParams({kind:'document',id:'controls.md'})).text,'changed source');
  assertSameFiles(project,before);
  assert.throws(()=>safePath(project,'../outside'),/escapes/);
  fs.symlinkSync(os.tmpdir(),path.join(project,'outside'));
  assert.throws(()=>safePath(project,'outside/new-file'),/escapes/);
  assert.throws(()=>reader.source(new URLSearchParams({kind:'document',id:'.agent-bridge/bridge.sqlite'})),/not a declared/);
  fs.unlinkSync(path.join(project,'controls.md')); fs.symlinkSync(path.join(os.tmpdir(),'outside-text'),path.join(project,'controls.md'));
  assert.throws(()=>reader.source(new URLSearchParams({kind:'document',id:'controls.md'})),/symlink|escapes/i);
});

test('HTTP bearer, Host, Origin, JSON and allowlists are enforced',async t=>{
  const project=workspace(t),app=await appFor(t,{project});
  assert.equal((await request(app,'/api/snapshot',{headers:{Authorization:'Bearer wrong'}})).status,401);
  const hostileHostStatus=await new Promise((resolve,reject)=>{
    const outgoing=http.get(app.origin+'/api/snapshot',{headers:{Host:'attacker.example',Authorization:`Bearer ${app.token}`}},response=>{response.resume();response.on('end',()=>resolve(response.statusCode));});
    outgoing.on('error',reject);
  });
  assert.equal(hostileHostStatus,403);
  assert.equal((await request(app,'/api/control',{method:'POST',body:{paused:true},headers:{Origin:'https://attacker.example'}})).status,403);
  assert.equal((await request(app,'/api/control',{method:'POST',body:{paused:true},headers:{'Content-Type':'text/plain'}})).status,415);
  assert.equal((await request(app,'/api/tasks',{method:'POST',body:{title:'x',prompt:'x',assignedTo:'codex',configOverrides:['x']}})).status,400);
  assert.equal((await request(app,'/api/tasks',{method:'POST',body:{title:'x',prompt:'x',assignedTo:'codex',writeRoots:['../x']}})).status,403);
  assert.equal((await request(app,'/api/control',{method:'POST',body:{paused:true,reason:'x'.repeat(140000)}})).status,413);
  const arbitrary=await fetch(app.origin+'/reader.mjs'); assert.equal(arbitrary.status,404);
  assert.equal(fs.existsSync(path.join(project,'.agent-bridge')),false);
});

test('creation reuses bridge preflight without dispatch; messages return actual receipt; dispatch is bounded and independent',async t=>{
  const project=workspace(t),calls=[];
  let unblock;
  const blocked=new Promise(resolve=>{unblock=resolve;});
  const app=await appFor(t,{project,toolClient:async options=>{
    calls.push(options);
    if(options.tool==='bridge_create_task'||options.tool==='bridge_send_message') return callBridgeTool(options);
    await blocked;
    return {ok:true,queuedInBridge:true,taskCompleted:false};
  }});
  const created=await request(app,'/api/tasks',{method:'POST',body:{title:'Synthetic <script>task</script>',prompt:'Do not call real providers',assignedTo:'claude-code',role:'reviewer'}});
  assert.equal(created.status,201); assert.equal(created.body.preflight.authorityGranted,false); assert.equal(calls.length,1);
  assert.deepEqual(created.body.task.readRoots,['.']); assert.deepEqual(created.body.task.writeRoots,[]);
  assert.equal((await request(app,`/api/tasks/${created.body.task.id}/dispatch`,{method:'POST',body:{}})).status,409);
  const modeled=await request(app,'/api/tasks',{method:'POST',body:{title:'Synthetic',prompt:'Fixture',assignedTo:'codex',requiredModel:'synthetic-model'}});
  const taskId=modeled.body.task.id;
  const sent=await request(app,'/api/messages',{method:'POST',body:{taskId,fromAgent:'codex',toAgent:'claude-code',content:'User initiated'}});
  assert.equal(sent.status,201); assert.equal(sent.body.receipt.messageId,sent.body.message.id); assert.equal(sent.body.message.status,'unread'); assert.equal(sent.body.message.origin,'workbench_user');
  const started=await request(app,`/api/tasks/${taskId}/dispatch`,{method:'POST',body:{effort:'low',timeoutSeconds:1}});
  assert.equal(started.status,202);
  assert.equal((await request(app,`/api/tasks/${taskId}/dispatch`,{method:'POST',body:{}})).status,409);
  await new Promise(resolve=>setImmediate(resolve));
  const dispatchCall=calls.find(c=>c.tool==='codex_exec');
  assert.equal(dispatchCall.args.completeTaskOnExit,false); assert.equal(dispatchCall.args.cwd,project); assert.equal(dispatchCall.args.model,'synthetic-model'); assert.equal(dispatchCall.args.configOverrides,undefined);
  assert.equal((await request(app,'/api/control',{method:'POST',body:{paused:true}})).status,200);
  unblock();
  await new Promise(resolve=>setImmediate(resolve));
  const ended=await request(app,`/api/operations/${started.body.id}`);
  assert.equal(ended.body.state,'succeeded'); assert.equal(ended.body.result.queuedInBridge,true);
});

test('pause persists across instances, preserves pending and routes, and lets admitted work finish',async t=>{
  const project=workspace(t),db=bridge(project,t),second=new BridgeDatabase(db.dbPath); t.after(()=>second.db.close());
  const record=task(db,project);
  db.configureWakeupRoute({taskId:record.id,toAgent:'codex',targetSessionId:'synthetic-session',driver:'manual',cwd:project});
  const before=db.getWakeupRoute(record.id);
  const admitted=db.admitExecution(); assert.equal(admitted.admitted,true);
  db.setControlState({paused:true,reason:'Synthetic pause'});
  assert.throws(()=>second.admitExecution(),e=>e.code==='BRIDGE_PAUSED');
  const msg=second.sendMessage({fromAgent:'claude-code',toAgent:'codex',taskId:record.id,content:'Keep pending'});
  assert.equal(msg.wakeup_status,'pending');
  assert.equal((await second.executeWakeupDelivery(record.id)).reason,'bridge_paused');
  assert.equal(second.getMessageById(msg.id).wakeup_status,'pending');
  db.updateTaskPhase({taskId:record.id,phase:'cli_turn_ended',result:'Admitted result survives pause'});
  assert.equal(db.getTaskById(record.id).result,'Admitted result survives pause');
  second.setControlState({paused:false});
  const after=second.getWakeupRoute(record.id);
  for(const key of ['enabled','driver','target_session_id']) assert.equal(after[key],before[key]);
  assert.equal(second.claimPendingWakeup(record.id).claimed,true);
});

test('provider execution entry guards include every execution tool and leave reads/writes available',async t=>{
  const project=workspace(t),db=bridge(project,t);
  const names=['codex_exec','codex_resume','codex_fork','codex_review','claude_exec','claude_resume','claude_review','antigravity_exec'];
  const server=new McpStdioServer({name:'synthetic'});
  server.executionAdmission={names:new Set(names),admit:()=>db.admitExecution()};
  let called=0;
  for(const name of [...names,'bridge_send_message']) server.registerTool({name,inputSchema:{}},()=>++called);
  db.setControlState({paused:true});
  for(const name of names) assert.throws(()=>server.tools.get(name).handler({}),e=>e.code==='BRIDGE_PAUSED');
  assert.equal(server.tools.get('bridge_send_message').handler({}),1);
  // Inspect actual provider registrations, without importing their executable top-level scripts.
  const serverExpected = {
    codex: ['codex_exec', 'codex_resume', 'codex_fork', 'codex_review', 'pi_exec', 'bridge_plan_dispatch'],
    'claude-code': ['claude_exec', 'claude_resume', 'claude_review', 'pi_exec', 'bridge_plan_dispatch'],
    antigravity: ['antigravity_exec', 'pi_exec', 'bridge_plan_dispatch'],
  };
  for(const [file,expected] of Object.entries(serverExpected)) {
    const source=fs.readFileSync(new URL(`../src/servers/${file}-mcp.mjs`,import.meta.url),'utf8');
    const guarded = JSON.parse(source.match(/names: new Set\((\[[^\]]+\])\)/)[1]);
    assert.deepEqual(guarded,expected);
    assert.match(source,/admit: \(\) => bridgeDb\.admitExecution\(\)/);
  }
  for (const [provider,tool] of [['codex','codex_exec'],['claude-code','claude_exec'],['antigravity','antigravity_exec']]) {
    await assert.rejects(callBridgeTool({project,dbPath:db.dbPath,provider,tool,args:{prompt:'Must never execute',model:'synthetic-model'}}),e=>e.code==='BRIDGE_PAUSED');
  }
  const record=task(db,project,{assignedTo:'antigravity'});
  db.configureWakeupRoute({taskId:record.id,toAgent:'antigravity',targetSessionId:'synthetic-session',driver:'manual',cwd:project});
  // Exercise the actual message-only MCP handler without widening the HTTP tool allowlist.
  const asked=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[fileURLToPath(new URL('../src/servers/antigravity-mcp.mjs',import.meta.url))],{
      cwd:project,env:{...process.env,AGENT_BRIDGE_DB:db.dbPath,MCP_CALLER_AGENT:'codex',MCP_ONE_SHOT_WORKER:'1'},stdio:['pipe','pipe','pipe'],
    });
    let done=false,buffer='';
    const timer=setTimeout(()=>finish(new Error('Paused ask MCP timeout')),10000);
    const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);child.kill();error?reject(error):resolve(value);};
    child.on('error',error=>finish(error));
    child.on('exit',code=>finish(new Error(`Paused ask MCP exited: ${code}`)));
    child.stdin.on('error',error=>finish(error));
    child.stderr.resume();
    child.stdout.on('data',chunk=>{
      buffer+=chunk;
      let end;
      while((end=buffer.indexOf('\n'))>=0){
        const line=buffer.slice(0,end);buffer=buffer.slice(end+1);
        try{
          const response=JSON.parse(line);
          if(response.id!==2)continue;
          if(response.error||response.result.isError)return finish(new Error('Paused ask MCP returned an error'));
          finish(null,JSON.parse(response.result.content.find(c=>c.type==='text').text));
        }catch(error){finish(error);}
      }
    });
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'paused-ask-test',version:'1'}}})+'\n');
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'antigravity_ask',arguments:{question:'Keep this question while paused',taskId:record.id}}})+'\n');
  });
  assert.equal(asked.ok,true);
  assert.equal(db.getMessageById(asked.receipt.messageId).content,'Keep this question while paused');
  assert.equal(db.getMessageById(asked.receipt.messageId).wakeup_status,'pending');
  assert.equal((await db.executeWakeupDelivery(record.id)).reason,'bridge_paused');
  assert.equal(normalizeTask({id:'x',metadata_json:'{"modelSource":"caller_declared"}',permissions_json:'{}',actual_model:'declared'}).modelSource,null);
});


test('demo actions stay in memory and never invoke providers or create a bridge',async t=>{
  const project=workspace(t), fixture=path.join(project,'fixture.json');
  fs.writeFileSync(fixture,JSON.stringify({project:{name:'Fictional',path:null,question:'Synthetic?',questionSource:'fixture',currentStatePreview:'Demo only'},tasks:[],messages:[],patches:[],validations:[],evidence:[],documents:[],routes:[]}));
  const before=fileState(project);
  const app=await appFor(t,{project,demo:true,fixture,toolClient:()=>{throw new Error('Demo must never call MCP');}});
  const created=await request(app,'/api/tasks',{method:'POST',body:{title:'Fictional task',prompt:'<img src=x onerror=alert(1)>',assignedTo:'codex',requiredModel:'fictional-model'}});
  assert.equal(created.status,201); assert.equal(created.body.simulated,true);
  const id=created.body.task.id;
  assert.equal((await request(app,'/api/control',{method:'POST',body:{paused:true}})).body.simulated,true);
  const sent=await request(app,'/api/messages',{method:'POST',body:{taskId:id,fromAgent:'codex',toAgent:'claude-code',content:'Held fictional message'}});
  assert.equal(sent.body.message.status,'unread'); assert.equal(sent.body.simulated,true);
  assert.equal((await request(app,`/api/tasks/${id}/dispatch`,{method:'POST',body:{}})).status,409);
  await request(app,'/api/control',{method:'POST',body:{paused:false}});
  const operation=await request(app,`/api/tasks/${id}/dispatch`,{method:'POST',body:{}});
  assert.equal(operation.status,202);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await request(app,`/api/operations/${operation.body.id}`)).body.result.simulated,true);
  assert.equal((await request(app,'/api/snapshot')).body.mode,'demo');
  assert.deepEqual(fileState(project),before);
});


test('source ranges use Unicode code points across SQLite, documents, and demo',t=>{
  const project=workspace(t),db=bridge(project,t);
  const longPrompt='😀ab'.repeat(401);
  const record=task(db,project,{prompt:longPrompt});
  db.db.prepare('UPDATE tasks SET result=? WHERE id=?').run('😀result',record.id);
  const text='😀ab';
  const message=db.sendMessage({fromAgent:'codex',toAgent:'claude-code',taskId:record.id,content:text});
  db.db.prepare('INSERT INTO patches(patch_id,task_id,from_agent,to_agent,raw_content,sha256,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
    .run('unicode-patch',record.id,'codex','claude-code',text,'synthetic','2026-01-01','2026-01-01');
  fs.writeFileSync(path.join(project,'controls.md'),text);
  fs.mkdirSync(path.join(project,'.research-memory'));
  const memory=new DatabaseSync(path.join(project,'.research-memory/memory.sqlite3'));
  memory.exec('CREATE TABLE config(key TEXT,value TEXT); CREATE TABLE records(id INTEGER PRIMARY KEY,body TEXT)');
  memory.prepare('INSERT INTO config VALUES(?,?)').run('version','1');
  memory.prepare('INSERT INTO config VALUES(?,?)').run('project',project);
  memory.prepare('INSERT INTO records VALUES(?,?)').run(1,text);
  memory.close();
  const fixture=path.join(project,'unicode-demo.json');
  fs.writeFileSync(fixture,JSON.stringify({project:{},tasks:[{id:record.id,prompt:longPrompt,result:'😀result'}],messages:[{id:message.id,content:text}],patches:[{id:'unicode-patch',content:text}],validations:[],evidence:[{id:1,body:text}],documents:[{id:'controls.md',text}],routes:[]}));
  const readers=[new ProjectReader(project),new DemoReader(fixture)];
  for(const reader of readers){
    const taskPages=[0,601,1202].map(offset=>reader.source(new URLSearchParams({kind:'task',id:record.id,offset:String(offset),limit:'601'})));
    assert.deepEqual(taskPages.map(page=>[page.offset,page.totalLength,page.hasMore]),[[0,1203,true],[601,1203,true],[1202,1203,false]]);
    assert.equal(taskPages.map(page=>page.text).join(''),longPrompt);
    assert.equal(Array.from(taskPages[0].text).length,601);
    assert.equal(reader.source(new URLSearchParams({kind:'task',id:record.id,field:'result',offset:'1'})).text,'result');
    const empty=reader.source(new URLSearchParams({kind:'task',id:record.id,field:'error'}));
    assert.equal(empty.text,''); assert.equal(empty.totalLength,0); assert.equal(empty.hasMore,false);
    for(const field of ['','cwd',"prompt) FROM tasks --"]){
      assert.throws(()=>reader.source(new URLSearchParams({kind:'task',id:record.id,field})),error=>error.code==='INVALID_FIELD');
    }
    for(const [kind,id] of [['message',message.id],['patch','unicode-patch'],['memory','1'],['document','controls.md']]){
      const pages=[0,1,2,3].map(offset=>reader.source(new URLSearchParams({kind,id,offset:String(offset),limit:'1'})));
      assert.deepEqual(pages.map(({text,offset,totalLength,hasMore})=>({text,offset,totalLength,hasMore})),[
        {text:'😀',offset:0,totalLength:3,hasMore:true},
        {text:'a',offset:1,totalLength:3,hasMore:true},
        {text:'b',offset:2,totalLength:3,hasMore:false},
        {text:'',offset:3,totalLength:3,hasMore:false},
      ],`${reader.constructor.name} ${kind}`);
      assert.equal(pages.map(page=>page.text).join(''),text);
    }
  }
});

test('v1.0.0 attention queue, router-mode, retry-delivery, decision approval, and handback resolution work in live and demo modes',async t=>{
  const project=workspace(t),db=bridge(project,t);
  const t1=task(db,project,{title:'Escalated task'});
  db.configureWakeupRoute({taskId:t1.id,toAgent:'claude-code',targetSessionId:'sess-1',driver:'manual',cwd:project});
  // Trip delivery circuit breaker (3 consecutive failures)
  db.store.putRoute({...db.getWakeupRoute(t1.id),consecutive_failures:3,last_error:'Simulated 3-strike timeout'});
  // Record a permission_delta handback on a second task
  const t2=task(db,project,{title:'Handback task'});
  db.handback({taskId:t2.id,fromAgent:'claude-code',reasonCode:'permission_delta',summary:'Need read access to external calibration archive',humanAction:{question:'Authorize archive read root?'}});
  // Record a shadow would_dispatch decision on a third task
  const t3=task(db,project,{title:'Shadow task'});
  const dec=db.store.putDecision({id:'dec-test-1',thread_id:`task-${t3.id}`,mode:'observe',outcome:'would_dispatch',target_task_id:t3.id,target_agent:'claude-code',reason_code:'SHADOW_OBSERVE_PROPOSAL',detail:'Shadow proposal',control_version:db.getControlState().controlVersion,created_at:new Date().toISOString()});

  const app=await appFor(t,{project});
  const before=fileState(project);
  const snap1=await request(app,'/api/snapshot');
  assert.equal(snap1.status,200);
  assert.equal(snap1.body.router.mode,'observe');
  assert.ok(Array.isArray(snap1.body.attention));
  assert.deepEqual(snap1.body.attention.map(a=>a.stage).slice(0,3),['person/delivery_failed','person/permission_delta','observe/would_dispatch']);
  assertSameFiles(project,before);

  // Router mode validation & update
  assert.equal((await request(app,'/api/router-mode',{method:'POST',body:{mode:'invalid'}})).status,400);
  const modeRes=await request(app,'/api/router-mode',{method:'POST',body:{mode:'auto',reason:'Enable auto fan-out'}});
  assert.equal(modeRes.status,200);
  assert.equal(modeRes.body.routerMode,'auto');

  // Retry delivery resets circuit breaker
  const retryRes=await request(app,`/api/tasks/${t1.id}/retry-delivery`,{method:'POST',body:{}});
  assert.equal(retryRes.status,200);
  assert.equal(db.getWakeupRoute(t1.id).consecutive_failures,0);

  // Approve shadow decision promotes would_dispatch -> dispatched
  const approveRes=await request(app,`/api/decisions/${dec.id}/approve`,{method:'POST',body:{}});
  assert.equal(approveRes.status,200);
  assert.equal(approveRes.body.decision.outcome,'dispatched');

  // Answer & resume clears handback from attention queue
  const answerRes=await request(app,'/api/messages',{method:'POST',body:{taskId:t2.id,fromAgent:'codex',toAgent:'claude-code',content:'Keep scope strictly inside charter.md',resolveHandback:true}});
  assert.equal(answerRes.status,201);

  const snap2=await request(app,'/api/snapshot');
  assert.equal(snap2.body.attention.length,0);
  assert.equal(snap2.body.router.mode,'auto');

  // Verify default demo-data.json showcase actions stay in memory
  const demoProject=workspace(t);
  const demoBefore=fileState(demoProject);
  const demoApp=await appFor(t,{project:demoProject,demo:true,toolClient:()=>{throw new Error('Demo must never call MCP');}});
  const demoSnap=await request(demoApp,'/api/snapshot');
  assert.equal(demoSnap.status,200);
  assert.ok(demoSnap.body.attention.some(a=>a.stage==='observe/would_dispatch'));
  assert.ok(demoSnap.body.attention.some(a=>a.stage==='person/permission_delta'));
  assert.equal((await request(demoApp,'/api/decisions/dec-501/approve',{method:'POST',body:{}})).status,200);
  assert.equal((await request(demoApp,'/api/messages',{method:'POST',body:{taskId:'task-107',fromAgent:'claude-code',toAgent:'codex',content:'Keep charter.md scope',resolveHandback:true}})).status,201);
  assert.equal((await request(demoApp,'/api/router-mode',{method:'POST',body:{mode:'off'}})).body.routerMode,'off');
  assert.deepEqual(fileState(demoProject),demoBefore);
});

test('frontend visualizations render safely across demo, multi-agent, parallel DAG, lineage, cycle, and XSS edge cases',async t=>{
  const project=workspace(t);
  const app=await appFor(t,{project,demo:true,toolClient:()=>{throw new Error('Demo must never call MCP');}});
  const [htmlRes,cssRes,jsRes]=await Promise.all(['/','/styles.css','/app.js'].map(p=>fetch(app.origin+p)));
  assert.equal(htmlRes.status,200); assert.equal(cssRes.status,200); assert.equal(jsRes.status,200);
  const [html,css,js]=[await htmlRes.text(),await cssRes.text(),await jsRes.text()];
  assert.match(htmlRes.headers.get('content-security-policy'),/style-src 'self'/);
  assert.equal(/style=/.test(html),false,'HTML must not use inline style attributes under strict CSP');
  assert.equal(/style=/.test(js),false,'JS markup must not use inline style attributes under strict CSP');
  assert.equal(/transition\s*:\s*all\b/.test(css),false,'CSS must not use transition: all');
  assert.equal(/(?:href|src)\s*=\s*['"]https?:\/\//i.test(html),false,'HTML must not load external remote assets');
  assert.equal(/url\(\s*['"]?https?:\/\//i.test(css),false,'CSS must not load external remote assets');
  assert.match(html,/<meta name="theme-color" content="#F3F6FA">/,'Theme color must match cool slate paper');
  for(const beige of ['#f6f5f1','#faf9f6','#f1efe9','#ebe8df']){
    assert.equal(css.toLowerCase().includes(beige),false,`CSS must not retain warm beige surface ${beige}`);
  }
  const rawFontSizes=[...css.matchAll(/font-size:\s*([^;]+);/g)].map(m=>m[1].trim()).filter(v=>!v.startsWith('var(--text-'));
  assert.deepEqual(rawFontSizes,[],'Every CSS font-size declaration must use the --text-* token scale');

  const sampleSvgPath=d=>{
    const pts=[];
    let cx=0,cy=0;
    for(const seg of d.match(/[MLC][^MLC]+/g)||[]){
      const nums=seg.slice(1).trim().split(/[\s,]+/).map(Number);
      if(seg[0]==='M'){cx=nums[0];cy=nums[1];pts.push([cx,cy]);}
      else if(seg[0]==='L'){for(let t=0.05;t<=1;t+=0.05)pts.push([cx+(nums[0]-cx)*t,cy+(nums[1]-cy)*t]);cx=nums[0];cy=nums[1];}
      else if(seg[0]==='C'){for(let t=0.05;t<=1;t+=0.05){const u=1-t;pts.push([u**3*cx+3*u**2*t*nums[0]+3*u*t**2*nums[2]+t**3*nums[4],u**3*cy+3*u**2*t*nums[1]+3*u*t**2*nums[3]+t**3*nums[5]]);}cx=nums[4];cy=nums[5];}
    }
    return pts;
  };
  const assertNoBoxCollisions=(edgesList,boxes,labelPrefix,vb=null)=>{
    for(const {from,to,d} of edgesList){
      const pts=sampleSvgPath(d);
      assert.ok(pts.length>=2,`${labelPrefix} edge ${from}->${to} must produce valid path points`);
      for(let i=1;i<pts.length-1;i++){
        const [px,py]=pts[i];
        assert.ok(Number.isFinite(px)&&Number.isFinite(py),`${labelPrefix} edge ${from}->${to} has non-finite coordinate`);
        if(vb)assert.ok(px>=0&&px<=vb[0]&&py>=0&&py<=vb[1],`${labelPrefix} edge ${from}->${to} escaped viewBox ${vb[0]}x${vb[1]} at (${px.toFixed(1)},${py.toFixed(1)})`);
        for(const nd of boxes){
          assert.equal(px>nd.x+2&&px<nd.x+nd.w-2&&py>nd.y+2&&py<nd.y+nd.h-2,false,`${labelPrefix} edge ${from}->${to} cut through node ${nd.id} at (${px.toFixed(1)},${py.toFixed(1)})`);
        }
      }
    }
  };

  const demoSnap=(await request(app,'/api/snapshot')).body;
  const demoTask103=(await request(app,'/api/tasks/task-103')).body;
  const browserFunctions=js.split("document.addEventListener('click',async event=>{")[0];
  const ctx=vm.createContext({location:{origin:app.origin,pathname:'/',hash:''},sessionStorage:{getItem:()=>''},demoSnap,demoTask103});
  vm.runInContext(browserFunctions,ctx);

  // 1. Collaboration graph & exchange matrix on demo dataset (3 agents, bidirectional curves, radial open-task rings)
  const demoGraph=vm.runInContext('state.snapshot = demoSnap; graph(false)',ctx);
  assert.match(demoGraph,/class="collaboration-graph /);
  assert.match(demoGraph,/class="node-ring-active slot-1"/);
  assert.match(demoGraph,/class="node-alert"/);
  assert.match(demoGraph,/data-action="exchange" data-from="codex" data-to="claude-code"/);
  assert.equal(/\bNaN\b/.test(demoGraph),false,'Demo graph must not contain NaN coordinates');

  const demoMatrix=vm.runInContext('exchangeMatrix()',ctx);
  assert.match(demoMatrix,/class="exchange-matrix"/);
  assert.match(demoMatrix,/data-action="exchange" data-from="codex" data-to="claude-code"/);
  assert.match(demoMatrix,/class="matrix-total grand">15</);

  // 2. Graph edge cases: 0 participants, 1 participant + self-loop, 2 participants, 5 participants + XSS label
  const emptyGraph=vm.runInContext('graph(false, {sources:{bridge:{status:"missing",detail:"No db"}},participants:[],exchanges:[],recentTasks:[],attention:[]})',ctx);
  assert.match(emptyGraph,/Collaboration records unavailable/);

  const singleSelfLoop=vm.runInContext('graph(false, {sources:{bridge:{status:"ready"}},participants:[{id:"codex",label:"codex",roles:["lead"],taskCount:2,activeTaskCount:1}],exchanges:[{from:"codex",to:"codex",count:3,lastAt:"2026-10-26T07:00:00Z"}],recentTasks:[],attention:[]})',ctx);
  assert.match(singleSelfLoop,/data-from="codex" data-to="codex"/);
  assert.equal(/\bNaN\b/.test(singleSelfLoop),false);

  const twoNodes=vm.runInContext('graph(false, {sources:{bridge:{status:"ready"}},participants:[{id:"codex",label:"codex",roles:[],taskCount:1,activeTaskCount:0},{id:"antigravity",label:"antigravity",roles:[],taskCount:1,activeTaskCount:1}],exchanges:[{from:"codex",to:"antigravity",count:2},{from:"antigravity",to:"codex",count:4}],recentTasks:[],attention:[]})',ctx);
  assert.match(twoNodes,/data-from="codex" data-to="antigravity"/);
  assert.match(twoNodes,/data-from="antigravity" data-to="codex"/);

  const fiveNodesXss=vm.runInContext(`graph(false, {sources:{bridge:{status:"ready"}},participants:[
    {id:"codex",label:"codex",roles:["<script>x</script>"],taskCount:3,activeTaskCount:2},
    {id:"claude-code",label:"claude-code",roles:["review"],taskCount:2,activeTaskCount:1},
    {id:"antigravity",label:"antigravity",roles:["build"],taskCount:4,activeTaskCount:1},
    {id:"custom-a",label:"Agent <img src=x onerror=alert(1)>",roles:["analyst"],taskCount:1,activeTaskCount:0},
    {id:"custom-b",label:"Agent B",roles:["observer"],taskCount:0,activeTaskCount:0}
  ],exchanges:[{from:"codex",to:"custom-a",count:1},{from:"custom-b",to:"codex",count:7}],recentTasks:[],attention:[]})`,ctx);
  assert.equal(fiveNodesXss.includes('<script>'),false,'Raw script tag must be escaped in SVG graph');
  assert.equal(fiveNodesXss.includes('<img '),false,'Raw img tag must be escaped in SVG graph');
  assert.equal(/\bNaN\b/.test(fiveNodesXss),false);
  for(const n of [5,6,7,8]){
    const multiSvg=vm.runInContext(`graph(false, {sources:{bridge:{status:"ready"}},participants:${JSON.stringify(Array.from({length:n},(_,i)=>({id:`a-${i}`,label:`Agent ${i}`,roles:['independent review','experiment planning'],taskCount:3,activeTaskCount:1})))},exchanges:${JSON.stringify(Array.from({length:n},(_,i)=>({from:`a-${i}`,to:`a-${(i+1)%n}`,count:i+2})))},recentTasks:[],attention:[]})`,ctx);
    const vb=multiSvg.match(/viewBox="0 0 (\d+) (\d+)"/);
    const vbW=Number(vb[1]),vbH=Number(vb[2]);
    const coords=[...multiSvg.matchAll(/class="graph-node [^"]*"[^>]*transform="translate\((-?\d+),(-?\d+)\)"/g)].map(m=>[Number(m[1]),Number(m[2])]);
    assert.equal(coords.length,n);
    for(let i=0;i<coords.length;i++){
      assert.ok(coords[i][1]>=95 && coords[i][1]<=vbH-95,`Expected ${n}-node y=${coords[i][1]} within 95..${vbH-95}`);
      assert.ok(coords[i][0]>=80 && coords[i][0]<=vbW-80,`Expected ${n}-node x=${coords[i][0]} within 80..${vbW-80}`);
      for(let j=i+1;j<coords.length;j++){
        const dist=Math.hypot(coords[i][0]-coords[j][0],coords[i][1]-coords[j][1]);
        assert.ok(dist>=110,`Expected ${n}-node spacing (${dist.toFixed(1)}px) >= 110px to avoid disc overlap and arrow inversion`);
      }
    }
  }

  // Filtered participant keeps direct exchange collaborators instead of stranding an isolated node
  const filteredGraph=vm.runInContext('state.snapshot = demoSnap; state.agent = "codex"; const g = graph(false); state.agent = ""; g',ctx);
  assert.match(filteredGraph,/data-from="codex" data-to="claude-code"/);
  assert.match(filteredGraph,/context-peer/);
  const filteredMatrix=vm.runInContext('state.snapshot = demoSnap; state.agent = "codex"; const m = exchangeMatrix(); state.agent = ""; m',ctx);
  assert.match(filteredMatrix,/data-from="codex" data-to="claude-code"/);

  // 3. Phase composition bar (no active-tone collision, ARIA role=group) & runtime telemetry null safety
  const phaseBar=vm.runInContext('state.phase = "completed"; const p = phaseCompositionMarkup(demoSnap.recentTasks); state.phase = ""; p',ctx);
  assert.match(phaseBar,/class="phase-bar-svg has-selection"/);
  assert.match(phaseBar,/role="group"/);
  assert.match(phaseBar,/class="phase-segment good is-selected"/);
  assert.equal(/class="phase-segment good active"/.test(phaseBar),false,'Selected completed segment must not reuse .active tone class');
  const segRects=[...phaseBar.matchAll(/x="(\d+)" y="0" width="(\d+)"/g)];
  assert.ok(segRects.length>=4);
  for(const [,xStr,wStr] of segRects){
    const x=Number(xStr),w=Number(wStr);
    assert.ok(w>=4 && x+w<=600,`Phase bar rect x=${x} w=${w} must stay within viewBox 0..600`);
  }
  assert.equal(vm.runInContext('phaseCompositionMarkup([])',ctx),'');

  const largeSlots=vm.runInContext('runtimeTelemetryMarkup({health:{overall:"healthy",components:[]},slots:{maxWorkers:24,humanReservedSlots:2,inFlightRoutes:5},effects:{queueDepth:3}})',ctx);
  assert.match(largeSlots,/\+12/);
  assert.match(largeSlots,/5\/24 \+2 human/);
  const nullTelemetry=vm.runInContext('runtimeTelemetryMarkup({health:{overall:"unavailable",components:[]},slots:{maxWorkers:null,inFlightRoutes:null,humanReservedSlots:1},effects:{queueDepth:null}})',ctx);
  assert.match(nullTelemetry,/slot-readout tabular">—</);
  assert.match(nullTelemetry,/telemetry-value tabular">—</);

  // 4. Work-run DAG: demo 3-step Milestone, 4-wide parallel Swarm diamond, CJK fit, cyclic/missing deps
  const demoWorkRun=vm.runInContext('workRunMarkup(demoTask103.task, demoTask103.workRun)',ctx);
  assert.match(demoWorkRun,/class="dag-svg"/);
  assert.match(demoWorkRun,/class="dag-edge satisfied"/);
  assert.match(demoWorkRun,/class="dag-edge blocked"/);
  assert.match(demoWorkRun,/class="dag-legend"/);

  const parallelDag=vm.runInContext(`workRunDagMarkup({
    steps:[
      {stepId:"plan",memberId:"m0",status:"delivered",dependsOn:[],blockedBy:[]},
      {stepId:"track-1",memberId:"m1",status:"ready",dependsOn:["plan"],blockedBy:[]},
      {stepId:"track-2",memberId:"m2",status:"ready",dependsOn:["plan"],blockedBy:[]},
      {stepId:"track-3",memberId:"m3",status:"waiting",dependsOn:["plan"],blockedBy:["plan"]},
      {stepId:"track-4",memberId:"m4",status:"waiting",dependsOn:["plan"],blockedBy:["plan"]},
      {stepId:"synth",memberId:"m0",status:"waiting",dependsOn:["track-1","track-2","track-3","track-4"],blockedBy:["track-3"]}
    ]
  }, new Map([["m0",{agent:"codex"}],["m1",{agent:"claude-code"}],["m2",{agent:"antigravity"}],["m3",{agent:"claude-code"}],["m4",{agent:"antigravity"}]]))`,ctx);
  const dagWidth=Number(parallelDag.match(/viewBox="0 0 (\d+) \d+"/)[1]);
  assert.ok(dagWidth>=660,`Expected 4-wide parallel DAG width (${dagWidth}) to expand without squishing step cards`);
  assert.equal(/\bNaN\b/.test(parallelDag),false);

  const cyclicDag=vm.runInContext(`workRunDagMarkup({
    steps:[
      {stepId:"a",memberId:"m1",status:"waiting",dependsOn:["b","missing-step"],blockedBy:["b"]},
      {stepId:"b",memberId:"m2",status:"waiting",dependsOn:["a"],blockedBy:["a"]}
    ]
  }, new Map())`,ctx);
  assert.match(cyclicDag,/class="dag-svg"/);
  assert.match(cyclicDag,/back-edge/);
  assert.equal(/\bNaN\b/.test(cyclicDag),false);

  // 5. Evidence lineage graph: demo 8 records + zero edge-through-node collisions + CJK wrap + external-dep disclosure + cycle/XSS safety
  const demoLineage=vm.runInContext('state.selection = {type:"evidence",id:108}; evidenceLineageMarkup(demoSnap.recentEvidence)',ctx);
  assert.match(demoLineage,/class="lineage-svg"/);
  assert.match(demoLineage,/class="lineage-node critical superseded/);
  assert.match(demoLineage,/class="lineage-edge active /);
  assert.match(demoLineage,/class="lineage-readout"/);
  const edgeMatches=[...demoLineage.matchAll(/class="lineage-edge [^"]*"[^>]*\sd="([^"]+)"/g)];
  const expectedLinks=demoSnap.recentEvidence.reduce((sum,item)=>sum+(item.dependsOn?.length||0),0);
  assert.equal(edgeMatches.length,expectedLinks,`Expected ${expectedLinks} explicit recorded dependsOn links`);
  assert.equal(expectedLinks,11);
  const lNodes=[...demoLineage.matchAll(/data-id="(\d+)"[^>]*transform="translate\((\d+),(\d+)\)"/g)].map(m=>({id:m[1],x:Number(m[2]),y:Number(m[3]),w:224,h:84}));
  for(const [,d] of edgeMatches){
    const pts=sampleSvgPath(d);
    assert.ok(pts.length>=2,'Demo lineage edge must yield sampled path coordinates');
    for(let i=1;i<pts.length-1;i++){
      const [px,py]=pts[i];
      for(const nd of lNodes)assert.equal(px>nd.x+2&&px<nd.x+nd.w-2&&py>nd.y+2&&py<nd.y+nd.h-2,false,`Lineage edge must not cut through node #${nd.id}`);
    }
  }

  const cjkFilteredLineage=vm.runInContext(`state.selection = null; evidenceLineageMarkup([
    {id:1,kind:"claim",title:"选择性缺失会导致总体漂移估计产生系统性偏差与不可识别问题",recordState:"current",claimStatus:"conjecture",dependsOn:[999]}
  ])`,ctx);
  const cjkSpans=[...cjkFilteredLineage.matchAll(/<tspan[^>]*>([^<]+)<\/tspan>/g)].map(m=>m[1]);
  assert.equal(cjkSpans.length,2,'Long CJK lineage title must wrap cleanly across 2 lines');
  assert.ok(cjkSpans.every(s=>s.length<=14),`Each CJK line must fit within box width: ${JSON.stringify(cjkSpans)}`);
  assert.match(cjkFilteredLineage,/1 outside current view/);

  const cyclicLineage=vm.runInContext(`state.selection = null; evidenceLineageMarkup([
    {id:1,kind:"claim",title:"<script>bad</script> Alpha",recordState:"current",claimStatus:"conjecture",dependsOn:[2,999]},
    {id:2,kind:"evidence",title:"Beta",recordState:"current",claimStatus:null,dependsOn:[1]}
  ])`,ctx);
  assert.equal(cyclicLineage.includes('<script>'),false);
  assert.match(cyclicLineage,/&lt;script&gt;bad&lt;\/script&gt;/);
  assert.match(cyclicLineage,/back-edge/);
  assert.equal(/\bNaN\b/.test(cyclicLineage),false);

  // 6. Activity kind filter never displays fake 0 counts on unqueried kinds, and self-loop exchange omits fake reverse button
  const fakeDom=new Map([['#content',{innerHTML:''}],['#inspector',{innerHTML:'',classList:{add(){},remove(){}},focus(){}}]]);
  const domCtx=vm.createContext({
    location:{origin:app.origin,pathname:'/',hash:''},sessionStorage:{getItem:()=>''},
    clearTimeout,URLSearchParams,
    document:{querySelector:sel=>fakeDom.get(sel)||null},
    fetch:async(route,opts)=>fetch(app.origin+route,{...opts,headers:{...(opts?.headers||{}),Authorization:'Bearer '+app.token}}),
    demoSnap,
  });
  vm.runInContext(browserFunctions,domCtx);
  const actHtml=vm.runInContext('state.snapshot = demoSnap; state.kind = "message"; state.items = demoSnap.recentActivity.filter(e=>e.kind==="message"); renderActivity(); document.querySelector("#content").innerHTML',domCtx);
  assert.equal(/Artifacts<\/span><strong[^>]*>0<\/strong>/.test(actHtml),false,'Filtered activity must not show fake 0 on unqueried kinds');
  const selfExchangeHtml=await vm.runInContext('selectExchange("codex","codex",false).then(()=>document.querySelector("#inspector").innerHTML)',domCtx);
  assert.equal(/in reverse/.test(selfExchangeHtml),false,'Self-loop exchange must not claim reverse messages');
  const pairExchangeHtml=await vm.runInContext('selectExchange("codex","claude-code",false).then(()=>document.querySelector("#inspector").innerHTML)',domCtx);
  assert.match(pairExchangeHtml,/4 recorded messages in this direction/);
  assert.match(pairExchangeHtml,/Inspect Claude Code → Codex/);

  // 7. Collaboration graph persistent selection, orbital ellipse backdrop & radial outward self-loops (N >= 4)
  const selectedGraph=vm.runInContext('(() => { state.snapshot = demoSnap; state.selection = {type:"participant",id:"codex"}; const out = graph(false); state.selection = null; return out; })()',ctx);
  assert.match(selectedGraph,/class="collaboration-graph[^"]*has-selection"/);
  assert.match(selectedGraph,/class="graph-node[^"]*selection-peer/);
  assert.equal(/class="field-axis"/.test(selectedGraph),false,'Graph backdrop must not draw crosshair axes cutting across edge pills');

  const sixSelfLoops=vm.runInContext(`graph(false, {sources:{bridge:{status:"ready"}},participants:${JSON.stringify(Array.from({length:6},(_,i)=>({id:`p-${i}`,label:`Peer ${i}`,roles:['analysis'],taskCount:2,activeTaskCount:1})))},exchanges:${JSON.stringify(Array.from({length:6},(_,i)=>({from:`p-${i}`,to:`p-${i}`,count:i+1,lastAt:'2026-10-26T07:00:00Z'})))},recentTasks:[],attention:[]})`,ctx);
  assert.match(sixSelfLoops,/<ellipse [^>]*class="field-ring"/,'N>=4 graph must align orbital guide to ellipse geometry');
  const sixVb=sixSelfLoops.match(/viewBox="0 0 (\d+) (\d+)"/);
  const sixW=Number(sixVb[1]),sixH=Number(sixVb[2]);
  const sixNodeCoords=[...sixSelfLoops.matchAll(/data-id="(p-\d)"[^>]*transform="translate\((-?\d+),(-?\d+)\)"/g)].map(m=>({id:m[1],x:Number(m[2]),y:Number(m[3])}));
  const sixPillCoords=[...sixSelfLoops.matchAll(/data-from="(p-\d)" data-to="(p-\d)"[\s\S]*?class="edge-pill[^"]*" transform="translate\((-?\d+),(-?\d+)\)"/g)].map(m=>({id:m[1],x:Number(m[3]),y:Number(m[4])}));
  assert.equal(sixPillCoords.length,6);
  for(const pill of sixPillCoords){
    assert.ok(pill.x>=16&&pill.x<=sixW-16&&pill.y>=16&&pill.y<=sixH-16,`Self-loop pill for ${pill.id} at (${pill.x},${pill.y}) must stay inside viewBox ${sixW}x${sixH}`);
    for(const other of sixNodeCoords){
      if(other.id===pill.id) continue;
      assert.ok(Math.hypot(pill.x-other.x,pill.y-other.y)>=60,`Self-loop pill for ${pill.id} must not collide with peer ${other.id}`);
    }
  }

  // 8. Exchange Matrix 4-step legend & filtered out-of-scope epistemic accuracy
  assert.match(demoMatrix,/class="matrix-scale-legend"/);
  assert.match(filteredMatrix,/class="matrix-out-of-scope"[^>]*data-row="claude-code"[^>]*data-col="antigravity"[^>]*aria-label="Outside active participant filter"[^>]*>—<\/td>/,'Filtered matrix must show — for pairs outside active participant filter');
  assert.equal(/class="matrix-zero"[^>]*data-row="claude-code"[^>]*data-col="antigravity"/.test(filteredMatrix),false,'Filtered matrix must not show misleading 0 for out-of-scope pairs');

  // 9. Participant Inspector self-loop deduplication
  const selfSnap={
    ...demoSnap,
    exchanges:[
      {from:'codex',to:'codex',count:3,lastAt:'2026-10-26T07:00:00Z'},
      {from:'codex',to:'claude-code',count:4,lastAt:'2026-10-26T07:00:00Z'},
      {from:'claude-code',to:'codex',count:2,lastAt:'2026-10-26T07:00:00Z'},
    ]
  };
  domCtx.selfSnap=selfSnap;
  const partInspHtml=vm.runInContext('state.snapshot = selfSnap; renderParticipantInspector("codex"); document.querySelector("#inspector").innerHTML',domCtx);
  const selfLoopEntries=[...partInspHtml.matchAll(/data-action="exchange" data-from="codex" data-to="codex"/g)];
  assert.equal(selfLoopEntries.length,1,'Participant inspector must not duplicate self-loop in Direct exchanges');

  // 10. Evidence Lineage shortcut exclusion, upstream/downstream distinction & hover marker-end sync
  const shortcutItems=[
    {id:101,kind:'evidence',title:'Root measurement',recordState:'current',claimStatus:null,dependsOn:[]},
    {id:102,kind:'claim',title:'Intermediate lemma',recordState:'current',claimStatus:'supported',dependsOn:[101]},
    {id:103,kind:'decision',title:'Final conclusion',recordState:'current',claimStatus:'derived',dependsOn:[101,102]},
  ];
  ctx.shortcutItems=shortcutItems;
  const selMidLineage=vm.runInContext('(() => { state.selection = {type:"evidence",id:102}; const out = evidenceLineageMarkup(shortcutItems); state.selection = null; return out; })()',ctx);
  assert.match(selMidLineage,/class="lineage-edge active chain-upstream " data-from="101" data-to="102"/);
  assert.match(selMidLineage,/class="lineage-edge active chain-downstream " data-from="102" data-to="103"/);
  assert.match(selMidLineage,/class="lineage-edge dimmed" data-from="101" data-to="103"[^>]*marker-end="url\(#lineage-arrow\)"/,'Bypass shortcut 101->103 must not light up when 102 is selected');
  assert.match(selMidLineage,/class="lineage-node[^"]*is-upstream"[^>]*data-id="101"/);
  assert.match(selMidLineage,/class="lineage-node[^"]*selected is-focus"[^>]*data-id="102"/);
  assert.match(selMidLineage,/class="lineage-node[^"]*is-downstream"[^>]*data-id="103"/);
  assert.match(selMidLineage,/1 upstream · 1 downstream/);

  // Test highlightLineageFocus dynamically syncing marker-end and excluding bypass shortcuts
  const mkClassList=(...init)=>{const set=new Set(init);return {add:(...xs)=>xs.forEach(x=>set.add(x)),remove:(...xs)=>xs.forEach(x=>set.delete(x)),contains:x=>set.has(x),_set:set};};
  const makeLineageTestDom=()=>{
    const readout={dataset:{defaultReadout:'Default lineage readout'},textContent:'Default lineage readout'};
    const nodes=[101,102,103].map(id=>{
      const n={dataset:{id:String(id),readout:`Record #${id} readout`},classList:mkClassList('lineage-node')};
      n.closest=sel=>sel==='.lineage-node'?n:sel==='.lineage-svg'?svg:null;
      return n;
    });
    const edges=[
      {from:'101',to:'102',def:'url(#lineage-arrow-active)',active:true},
      {from:'102',to:'103',def:'url(#lineage-arrow-active)',active:true},
      {from:'101',to:'103',def:'url(#lineage-arrow-active)',active:true},
    ].map(spec=>({
      dataset:{from:spec.from,to:spec.to,defaultMarker:spec.def},
      classList:mkClassList('lineage-edge',...(spec.active?['active']:[])),
      attrs:{'marker-end':spec.def},
      setAttribute(k,v){this.attrs[k]=v;},
      getAttribute(k){return this.attrs[k];},
    }));
    const panel={querySelector:sel=>sel==='.lineage-readout'?readout:null};
    const svg={
      dataset:{focusId:''},
      classList:mkClassList('lineage-svg'),
      closest:sel=>sel==='.lineage-svg'?svg:sel==='.lineage-panel'?panel:null,
      querySelectorAll:sel=>sel.includes('.lineage-node')?nodes:sel.includes('.lineage-edge')?edges:[...nodes,...edges],
    };
    return {svg,nodes,edges,readout};
  };
  const linDom=makeLineageTestDom();
  domCtx.shortcutItems=shortcutItems;
  domCtx.linDom=linDom;
  vm.runInContext('state.items = shortcutItems; highlightLineageFocus(linDom.nodes[1]);',domCtx);
  assert.equal(linDom.edges[0].classList.contains('is-hover-chain'),true);
  assert.equal(linDom.edges[0].getAttribute('marker-end'),'url(#lineage-arrow-active)');
  assert.equal(linDom.edges[1].classList.contains('is-hover-chain'),true);
  assert.equal(linDom.edges[1].getAttribute('marker-end'),'url(#lineage-arrow-active)');
  assert.equal(linDom.edges[2].classList.contains('is-hover-chain'),false,'Bypass shortcut 101->103 must not highlight on hover of 102');
  assert.equal(linDom.edges[2].getAttribute('marker-end'),'url(#lineage-arrow)','Dimmed previously-selected edge must drop active arrowhead on hover');
  assert.equal(linDom.nodes[0].classList.contains('is-hover-upstream'),true);
  assert.equal(linDom.nodes[1].classList.contains('is-hover-focus'),true);
  assert.equal(linDom.nodes[2].classList.contains('is-hover-downstream'),true);
  vm.runInContext('highlightLineageFocus(linDom.svg);',domCtx);
  assert.equal(linDom.edges[2].getAttribute('marker-end'),'url(#lineage-arrow-active)','Hover leave must restore default selected marker-end');
  assert.equal(linDom.readout.textContent,'Default lineage readout');

  // 11. Zero-collision multi-row cyclic Evidence Lineage routing
  const multiRowCyclicLineage=vm.runInContext(`state.selection = null; evidenceLineageMarkup([
    {id:1,kind:'evidence',title:'Col0 Row0',recordState:'current',claimStatus:null,dependsOn:[4]},
    {id:2,kind:'evidence',title:'Col0 Row1',recordState:'current',claimStatus:null,dependsOn:[]},
    {id:3,kind:'evidence',title:'Col0 Row2',recordState:'current',claimStatus:null,dependsOn:[1]},
    {id:4,kind:'claim',title:'Col1 Row0',recordState:'current',claimStatus:'conjecture',dependsOn:[1,2]},
    {id:5,kind:'claim',title:'Col1 Row1',recordState:'current',claimStatus:'supported',dependsOn:[2]},
    {id:6,kind:'claim',title:'Col1 Row2',recordState:'current',claimStatus:'supported',dependsOn:[2,4]}
  ])`,ctx);
  const mrLinVb=multiRowCyclicLineage.match(/viewBox="0 0 (\d+) (\d+)"/).slice(1).map(Number);
  const mrLinNodes=[...multiRowCyclicLineage.matchAll(/data-id="(\d+)"[^>]*transform="translate\((\d+),(\d+)\)"/g)].map(m=>({id:m[1],x:Number(m[2]),y:Number(m[3]),w:224,h:84}));
  const mrLinEdges=[...multiRowCyclicLineage.matchAll(/class="lineage-edge [^"]*" data-from="([^"]+)" data-to="([^"]+)"[^>]*\sd="([^"]+)"/g)].map(m=>({from:m[1],to:m[2],d:m[3]}));
  assert.ok(mrLinEdges.length>=6);
  assert.match(multiRowCyclicLineage,/back-edge/);
  assertNoBoxCollisions(mrLinEdges,mrLinNodes,'Multi-row cyclic lineage',mrLinVb);

  // Diagonal skip-column S-curve must detect cubic intersection with intermediate column node and route via bypass lane
  const diagSkipLineage=vm.runInContext(`state.selection = null; evidenceLineageMarkup([
    {id:1,kind:'evidence',title:'Col0 Row0',recordState:'current',claimStatus:null,dependsOn:[]},
    {id:2,kind:'evidence',title:'Col0 Row1',recordState:'current',claimStatus:null,dependsOn:[]},
    {id:3,kind:'evidence',title:'Col0 Row2',recordState:'current',claimStatus:null,dependsOn:[]},
    {id:4,kind:'claim',title:'Col1 Row0',recordState:'current',claimStatus:'supported',dependsOn:[1]},
    {id:5,kind:'claim',title:'Col2 Row0',recordState:'current',claimStatus:'supported',dependsOn:[4]},
    {id:6,kind:'claim',title:'Col2 Row1',recordState:'current',claimStatus:'supported',dependsOn:[4]},
    {id:7,kind:'decision',title:'Col2 Row2',recordState:'current',claimStatus:'derived',dependsOn:[1,4]}
  ])`,ctx);
  const dsVb=diagSkipLineage.match(/viewBox="0 0 (\d+) (\d+)"/).slice(1).map(Number);
  const dsNodes=[...diagSkipLineage.matchAll(/data-id="(\d+)"[^>]*transform="translate\((\d+),(\d+)\)"/g)].map(m=>({id:m[1],x:Number(m[2]),y:Number(m[3]),w:224,h:84}));
  const dsEdges=[...diagSkipLineage.matchAll(/class="lineage-edge [^"]*" data-from="([^"]+)" data-to="([^"]+)"[^>]*\sd="([^"]+)"/g)].map(m=>({from:m[1],to:m[2],d:m[3]}));
  assertNoBoxCollisions(dsEdges,dsNodes,'Diagonal skip-column lineage',dsVb);

  // 12. Work-Run DAG interactive readout, status glyph & zero-collision multi-column skip-row/cyclic routing
  assert.match(demoWorkRun,/class="dag-svg"[^>]*role="group"/);
  assert.match(demoWorkRun,/class="dag-node [^"]*" role="button" tabindex="0" aria-pressed="false"/);
  assert.match(demoWorkRun,/class="dag-status-icon /);
  assert.match(demoWorkRun,/class="dag-readout"/);
  assert.match(demoWorkRun,/Correlated gaps break the population-level argument\..*Receipt demo-gap-receipt \(1 ref\)/,'Demo DAG readout must preserve receipt.summary and singular ref count');

  // Verify N=4..8 self-loops and side labels stay inside viewBox without colliding with own/peer label blocks
  for(const n of [4,6,8]){
    const loopSvg=vm.runInContext(`graph(false, {sources:{bridge:{status:"ready"}},participants:${JSON.stringify(Array.from({length:n},(_,i)=>({id:`p${i}`,label:`Participant ${i}`,roles:['independent review'],taskCount:3,activeTaskCount:1})))},exchanges:${JSON.stringify(Array.from({length:n},(_,i)=>({from:`p${i}`,to:`p${i}`,count:i+2,lastAt:'2026-10-26T07:00:00Z'})))},recentTasks:[],attention:[]})`,ctx);
    const lVb=loopSvg.match(/viewBox="0 0 (\d+) (\d+)"/).slice(1).map(Number);
    const labelBoxes=[];
    for(const m of loopSvg.matchAll(/<g class="graph-node[^"]*"[^>]*data-id="(p\d+)"[^>]*transform="translate\((-?\d+),(-?\d+)\)"[\s\S]*?<text class="node-label" x="(-?\d+)" y="(-?\d+)" text-anchor="(\w+)">([^<]+)<\/text>[\s\S]*?<text class="node-record" x="(-?\d+)" y="(-?\d+)"/g)){
      const nx=Number(m[2]),ny=Number(m[3]),tx=Number(m[4]),ly=Number(m[5]),anchor=m[6],my=Number(m[9]);
      const x0=anchor==='start'?nx+tx:anchor==='end'?nx+tx-130:nx+tx-65;
      const y0=ny+ly-13,y1=ny+my+4;
      assert.ok(x0>=0&&x0+130<=lVb[0]&&y0>=0&&y1<=lVb[1],`N=${n} label for ${m[1]} clipped outside viewBox ${lVb}`);
      labelBoxes.push({id:m[1],x0,y0,x1:x0+130,y1});
    }
    for(const m of loopSvg.matchAll(/data-from="(p\d+)" data-to="(p\d+)"[\s\S]*?class="map-edge[^"]*" d="([^"]+)"[\s\S]*?class="edge-pill[^"]*" transform="translate\((-?\d+),(-?\d+)\)"/g)){
      const px=Number(m[4]),py=Number(m[5]);
      for(const lb of labelBoxes){
        assert.equal(px+14>lb.x0&&px-14<lb.x1&&py+12>lb.y0&&py-12<lb.y1,false,`N=${n} self-loop pill for ${m[1]} overlapped label ${lb.id}`);
        for(const [sx,sy] of sampleSvgPath(m[3])){
          assert.equal(sx>lb.x0&&sx<lb.x1&&sy>lb.y0&&sy<lb.y1,false,`N=${n} self-loop arc for ${m[1]} cut through label ${lb.id}`);
        }
      }
    }
  }

  // Stale evidence selection outside current filtered items must not ghost-dim the visible lineage
  const staleLin=vm.runInContext('(() => { state.selection = {type:"evidence",id:999}; const out = evidenceLineageMarkup(demoSnap.recentEvidence.filter(e => e.kind === "evidence")); state.selection = null; return out; })()',ctx);
  assert.equal(/class="lineage-node[^"]*dimmed"/.test(staleLin),false,'Stale evidence selection not in current items must not dim visible lineage nodes');

  // Collaboration stepper terminal states distinguish completed, failed, and cancelled
  const doneStepper=vm.runInContext('collaborationMarkup({task:{id:"t1"},collaboration:{taskId:"t1",mode:"teamwork",phase:"completed",leadAgent:"codex",leadBound:true,next:{action:"report"}}})',ctx);
  assert.match(doneStepper,/collab-step done current-final"><span class="collab-step-dot"[^>]*><\/span><span>Outcome<\/span>/);
  const cancelStepper=vm.runInContext('collaborationMarkup({task:{id:"t2"},collaboration:{taskId:"t2",mode:"teamwork",phase:"cancelled",leadAgent:"codex",leadBound:true,next:{action:"report"}}})',ctx);
  assert.match(cancelStepper,/collab-step cancelled"><span class="collab-step-dot"[^>]*><\/span><span>Outcome<\/span>/);

  // Verify highlightMatrixFocus row/column highlight and readout update/restoration
  const matReadout={dataset:{defaultReadout:'Default matrix readout'},textContent:'Default matrix readout'};
  const matRows=['codex','claude-code'].map(row=>({dataset:{row},classList:mkClassList()}));
  const matColHeaders=['codex','claude-code'].map(col=>({dataset:{col},classList:mkClassList()}));
  const matBtn={dataset:{readout:'Codex → Claude Code · 4 recorded messages'}};
  const matCell={
    dataset:{row:'codex',col:'claude-code',readout:'fallback'},
    classList:mkClassList(),
    querySelector:sel=>sel==='.matrix-cell'?matBtn:null,
  };
  const matPanel={querySelector:sel=>sel==='.map-readout'?matReadout:null};
  const matTable={
    dataset:{focusKey:''},
    closest:sel=>sel==='.exchange-matrix'?matTable:sel==='.map-panel'?matPanel:null,
    querySelectorAll:sel=>sel==='.is-matrix-row'?matRows.filter(r=>r.classList.contains('is-matrix-row'))
      :sel==='.is-matrix-col'?[...matColHeaders,matCell].filter(c=>c.classList.contains('is-matrix-col'))
      :sel==='tbody tr[data-row]'?matRows
      :sel==='[data-col]'?[...matColHeaders,matCell]
      :[],
  };
  matCell.closest=sel=>sel==='td[data-row][data-col]'?matCell:sel==='.exchange-matrix'?matTable:null;
  domCtx.matDom={matTable,matCell,matRows,matColHeaders,matReadout};
  vm.runInContext('highlightMatrixFocus(matDom.matCell);',domCtx);
  assert.equal(matRows[0].classList.contains('is-matrix-row'),true);
  assert.equal(matRows[1].classList.contains('is-matrix-row'),false);
  assert.equal(matColHeaders[1].classList.contains('is-matrix-col'),true);
  assert.equal(matCell.classList.contains('is-matrix-col'),true);
  assert.equal(matReadout.textContent,'Codex → Claude Code · 4 recorded messages');
  vm.runInContext('highlightMatrixFocus(matDom.matTable);',domCtx);
  assert.equal(matRows[0].classList.contains('is-matrix-row'),false);
  assert.equal(matColHeaders[1].classList.contains('is-matrix-col'),false);
  assert.equal(matReadout.textContent,'Default matrix readout');

  // Verify 5-column multi-interior-edge Work-Run DAG assigns distinct non-overlapping horizontal gap lanes
  const denseGapDag=vm.runInContext(`workRunDagMarkup({
    steps:[
      {stepId:"r0",memberId:"m0",status:"delivered",dependsOn:[],blockedBy:[]},
      {stepId:"r1-0",memberId:"m0",status:"delivered",dependsOn:["r0"],blockedBy:[]},
      {stepId:"r1-1",memberId:"m1",status:"delivered",dependsOn:["r0"],blockedBy:[]},
      {stepId:"r1-2",memberId:"m2",status:"delivered",dependsOn:["r0"],blockedBy:[]},
      {stepId:"r1-3",memberId:"m3",status:"delivered",dependsOn:["r0"],blockedBy:[]},
      {stepId:"r1-4",memberId:"m4",status:"delivered",dependsOn:["r0"],blockedBy:[]},
      {stepId:"r2-0",memberId:"m0",status:"ready",dependsOn:["r1-0"],blockedBy:[]},
      {stepId:"r2-1",memberId:"m1",status:"ready",dependsOn:["r1-1"],blockedBy:[]},
      {stepId:"r2-2",memberId:"m2",status:"ready",dependsOn:["r1-2"],blockedBy:[]},
      {stepId:"r2-3",memberId:"m3",status:"ready",dependsOn:["r1-3"],blockedBy:[]},
      {stepId:"r2-4",memberId:"m4",status:"ready",dependsOn:["r1-4"],blockedBy:[]},
      {stepId:"r3",memberId:"m0",status:"waiting",dependsOn:["r2-0","r1-1","r1-2","r1-3"],blockedBy:["r1-3"]}
    ]
  }, new Map())`,ctx);
  const dgVb=denseGapDag.match(/viewBox="0 0 (\d+) (\d+)"/).slice(1).map(Number);
  const dgNodes=[...denseGapDag.matchAll(/data-step-id="([^"]+)"[^>]*transform="translate\((\d+),(\d+)\)"[\s\S]*?<rect class="dag-box" width="(\d+)" height="(\d+)"/g)].map(m=>({id:m[1],x:Number(m[2]),y:Number(m[3]),w:Number(m[4]),h:Number(m[5])}));
  const dgEdges=[...denseGapDag.matchAll(/class="dag-edge [^"]*" data-from="([^"]+)" data-to="([^"]+)" d="([^"]+)"/g)].map(m=>({from:m[1],to:m[2],d:m[3]}));
  assertNoBoxCollisions(dgEdges,dgNodes,'5-column dense gap Work-Run DAG',dgVb);
  const skipYs=dgEdges.filter(e=>['r1-1','r1-2','r1-3'].includes(e.from)&&e.to==='r3').map(e=>Number(e.d.match(/C\d+,(\d+) \d+,\1/)[1]));
  assert.equal(new Set(skipYs).size,3,'Three simultaneous interior-column skip edges must get distinct horizontal gap tracks');

  const multiColDag=vm.runInContext(`workRunDagMarkup({
    steps:[
      {stepId:"plan",memberId:"m0",status:"delivered",description:"Frame protocol",receipt:{receiptId:"rcpt-1",evidenceRefs:["a.md"]},dependsOn:[],blockedBy:[]},
      {stepId:"left-a",memberId:"m1",status:"delivered",dependsOn:["plan","right-a"],blockedBy:[]},
      {stepId:"mid-a",memberId:"m2",status:"ready",dependsOn:["plan","mid-a"],blockedBy:[]},
      {stepId:"right-a",memberId:"m3",status:"waiting",dependsOn:["plan","left-a"],blockedBy:["left-a"]},
      {stepId:"mid-b",memberId:"m2",status:"waiting",dependsOn:["left-a","mid-a","right-a"],blockedBy:["right-a"]},
      {stepId:"synth",memberId:"m0",status:"waiting",dependsOn:["plan","left-a","mid-a","mid-b"],blockedBy:["mid-b"]}
    ]
  }, new Map([["m0",{agent:"codex"}],["m1",{agent:"claude-code"}],["m2",{agent:"antigravity"}],["m3",{agent:"claude-code"}]]))`,ctx);
  const mcDagVb=multiColDag.match(/viewBox="0 0 (\d+) (\d+)"/).slice(1).map(Number);
  const mcDagNodes=[...multiColDag.matchAll(/data-step-id="([^"]+)"[^>]*transform="translate\((\d+),(\d+)\)"[\s\S]*?<rect class="dag-box" width="(\d+)" height="(\d+)"/g)].map(m=>({id:m[1],x:Number(m[2]),y:Number(m[3]),w:Number(m[4]),h:Number(m[5])}));
  const mcDagEdges=[...multiColDag.matchAll(/class="dag-edge [^"]*" data-from="([^"]+)" data-to="([^"]+)" d="([^"]+)"/g)].map(m=>({from:m[1],to:m[2],d:m[3]}));
  assert.equal(mcDagNodes.length,6);
  assert.ok(mcDagEdges.length>=10);
  assertNoBoxCollisions(mcDagEdges,mcDagNodes,'Multi-column skip/cyclic DAG',mcDagVb);

  // Verify highlightDagFocus & toggleDagPin update readout, distinguish focused vs peer, and preserve pinned readout on leave
  const dagReadout={dataset:{defaultReadout:'Default DAG readout'},textContent:'Default DAG readout'};
  const dagNodes=['plan','synth'].map(stepId=>{
    const attrs={'aria-pressed':'false'};
    const n={dataset:{stepId,readout:`${stepId} readout details`},classList:mkClassList('dag-node'),setAttribute(k,v){attrs[k]=v;},getAttribute(k){return attrs[k];}};
    n.closest=sel=>sel==='.dag-node'?n:sel==='.dag-svg'?dagSvg:null;
    return n;
  });
  const dagEdges=[{dataset:{from:'plan',to:'synth'},classList:mkClassList('dag-edge')}];
  const dagPanel={querySelector:sel=>sel==='.dag-readout'?dagReadout:null};
  const dagSvg={
    dataset:{focusId:'',pinnedId:''},
    classList:mkClassList('dag-svg'),
    closest:sel=>sel==='.dag-svg'?dagSvg:sel==='.work-run-dag'?dagPanel:null,
    querySelectorAll:sel=>sel==='.dag-node'?dagNodes:sel==='.dag-edge'?dagEdges:[...dagNodes,...dagEdges],
  };
  domCtx.dagDom={dagSvg,dagNodes,dagEdges,dagReadout};
  vm.runInContext('highlightDagFocus(dagDom.dagNodes[0]);',domCtx);
  assert.equal(dagSvg.classList.contains('has-focus'),true);
  assert.equal(dagNodes[0].classList.contains('is-focused'),true);
  assert.equal(dagNodes[0].classList.contains('is-highlighted'),true);
  assert.equal(dagNodes[1].classList.contains('is-highlighted'),true);
  assert.equal(dagNodes[1].classList.contains('is-focused'),false);
  assert.equal(dagEdges[0].classList.contains('is-highlighted'),true);
  assert.equal(dagReadout.textContent,'plan readout details');
  vm.runInContext('highlightDagFocus(dagDom.dagSvg);',domCtx);
  assert.equal(dagSvg.classList.contains('has-focus'),false);
  assert.equal(dagReadout.textContent,'Default DAG readout');
  vm.runInContext('toggleDagPin(dagDom.dagNodes[0]); highlightDagFocus(dagDom.dagSvg);',domCtx);
  assert.equal(dagNodes[0].getAttribute('aria-pressed'),'true');
  assert.equal(dagSvg.classList.contains('has-focus'),true,'Pinned DAG step must persist when pointer leaves');
  assert.equal(dagReadout.textContent,'plan readout details');
  vm.runInContext('toggleDagPin(dagDom.dagNodes[0]);',domCtx);
  assert.equal(dagNodes[0].getAttribute('aria-pressed'),'false');
  assert.equal(dagSvg.classList.contains('has-focus'),false);
  assert.equal(dagReadout.textContent,'Default DAG readout');
});
