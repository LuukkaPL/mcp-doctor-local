import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {inspectEntry,locate,readConfig} from '../src/config.mjs';
import {probe} from '../src/probe.mjs';
const fixture=fileURLToPath(new URL('./fixtures/server.mjs',import.meta.url));
const cli=fileURLToPath(new URL('../src/cli.mjs',import.meta.url));
const entry=mode=>({command:process.execPath,args:[fixture,mode]});
const run=async(mode,options)=>probe(entry(mode),{timeoutMs:3000,...options});
test('validates stdio entries, rejects malformed fields, skips HTTP',()=>{
  assert.equal(inspectEntry(entry('modern')).status,'PASS');
  for(const item of [null,{}, {command:'x',args:'hello'},{command:'x',env:{X:1}},{command:'x',cwd:''},{command:'x\0y'}])assert.equal(inspectEntry(item).status,'FAIL');
  assert.equal(inspectEntry({url:'https://example.invalid'}).status,'SKIP');
});
test('resolves Node and missing command/cwd without executing',async()=>{
  assert.equal((await locate(entry('modern'))).check.code,'EXECUTABLE_FOUND');
  assert.equal((await locate({command:'definitely-missing-mcp-doctor-xyz'})).check.code,'COMMAND_NOT_FOUND');
  assert.equal((await locate({...entry('modern'),cwd:path.join(tmpdir(),'missing-mcp-doctor-xyz')})).check.code,'CWD_NOT_FOUND');
});
test('modern discover and list tools',async()=>{const r=await run('modern');assert.equal(r.code,'CONNECTED');assert.equal(r.toolCount,1);assert.equal(r.protocolVersion,'2026-07-28');});
test('legacy fallback and initialized notification',async()=>{const r=await run('legacy');assert.equal(r.code,'CONNECTED');assert.equal(r.protocolVersion,'2025-11-25');});
test('explicit legacy mode handles server that ignores discovery',async()=>{assert.equal((await run('legacy-silent',{mode:'legacy'})).code,'CONNECTED');});
test('no tools capability',async()=>{assert.equal((await run('no-tools')).code,'CONNECTED_NO_TOOLS');});
test('pagination reports first page only',async()=>{assert.equal((await run('paged')).code,'CONNECTED_TOOLS_FIRST_PAGE');});
test('unknown protocol',async()=>{assert.equal((await run('unsupported')).code,'UNSUPPORTED_PROTOCOL');});
test('malformed tools list',async()=>{assert.equal((await run('bad-tools')).code,'INVALID_TOOLS_LIST');});
test('stdout text is rejected',async()=>{assert.equal((await run('bad')).code,'NON_JSON_STDOUT');});
test('unexpected response id',async()=>{assert.equal((await run('wrong-id')).code,'UNEXPECTED_RESPONSE_ID');});
test('stdout is bounded',async()=>{assert.ok(['STDOUT_LIMIT','NON_JSON_STDOUT'].includes((await run('large')).code));});
test('early exit fails',async()=>{assert.ok(['SERVER_EXITED','STDIN_ERROR'].includes((await run('exit')).code));});
test('timeout stops hung subprocess',async()=>{const r=await run('timeout',{timeoutMs:500});assert.equal(r.code,'DISCOVERY_TIMEOUT_TRY_LEGACY');assert.ok(r.elapsedMs<2500);});
test('stderr content is not returned',async()=>{const r=await run('secret');assert.equal(r.status,'PASS');assert.ok(r.stderrBytes>0);assert.ok(!JSON.stringify(r).includes('FAKE_TOKEN'));});
test('CLI requires explicit execution permission and never prints env',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'mcp-doctor-'));
  try{
    const file=path.join(dir,'config.json');
    await writeFile(file,JSON.stringify({mcpServers:{local:{...entry('modern'),env:{PRIVATE_TOKEN:'DO_NOT_PRINT'}}}}));
    const read=await readConfig(file);assert.ok(read.local);
    const check=spawnSync(process.execPath,[cli,'check',file,'--json'],{encoding:'utf8',timeout:5000});
    assert.equal(check.status,0);assert.ok(!check.stdout.includes('DO_NOT_PRINT'));assert.equal(JSON.parse(check.stdout).results[0].code,'EXECUTABLE_FOUND');
    const denied=spawnSync(process.execPath,[cli,'probe',file,'local'],{encoding:'utf8',timeout:5000});
    assert.equal(denied.status,2);assert.match(denied.stderr,/allow-exec/);
    const allowed=spawnSync(process.execPath,[cli,'probe',file,'local','--allow-exec','--json'],{encoding:'utf8',timeout:5000});
    assert.equal(allowed.status,0);assert.equal(JSON.parse(allowed.stdout).results[0].code,'CONNECTED');
    assert.ok(!allowed.stdout.includes('DO_NOT_PRINT'));
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('invalid JSON and unknown root fail safely',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'mcp-doctor-'));
  try{const file=path.join(dir,'bad.json');await writeFile(file,'SECRET not json');
    await assert.rejects(readConfig(file),/Cannot read config/);
    await writeFile(file,'{}');await assert.rejects(readConfig(file),/mcpServers/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
