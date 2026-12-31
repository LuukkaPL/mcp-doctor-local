import readline from 'node:readline';
const mode=process.argv[2]??'modern';
const reply=(id,result)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\n');
const error=(id,code)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,error:{code,message:'fixture error'}})+'\n');
if(mode==='exit')process.exit(3);
if(mode==='bad')process.stdout.write('unexpected log\n');
if(mode==='large')process.stdout.write('x'.repeat(1024*1024+1));
if(mode==='secret')process.stderr.write('FAKE_TOKEN_SHOULD_NOT_APPEAR');
const rl=readline.createInterface({input:process.stdin});
let initialized=false;
rl.on('line',line=>{
  const m=JSON.parse(line);
  if(mode==='timeout')return;
  if(mode==='wrong-id'){reply(999,{});return;}
  if(m.method==='server/discover'){
    if(mode==='legacy'||mode==='legacy-silent'){
      if(mode==='legacy')error(m.id,-32601);
      return;
    }
    reply(m.id,{resultType:'complete',supportedVersions:mode==='unsupported'?['2099-01-01']:['2026-07-28'],
      capabilities:mode==='no-tools'?{}:{tools:{}},_meta:{'io.modelcontextprotocol/serverInfo':{name:'fixture',version:'1'}}});
  }else if(m.method==='initialize'){
    reply(m.id,{protocolVersion:'2025-11-25',serverInfo:{name:'fixture',version:'1'},capabilities:{tools:{}}});
  }else if(m.method==='notifications/initialized'){initialized=true;}
  else if(m.method==='tools/list'){
    if((mode==='legacy'||mode==='legacy-silent')&&!initialized)return error(m.id,-32603);
    if(mode==='modern'&&m.params?._meta?.['io.modelcontextprotocol/protocolVersion']!=='2026-07-28')return error(m.id,-32602);
    if(mode==='bad-tools')return reply(m.id,{tools:[{}]});
    reply(m.id,{tools:[{name:'noop',inputSchema:{type:'object'}}],...(mode==='paged'?{nextCursor:'page2'}:{})});
  }else if(m.method==='tools/call')process.exit(99);
});
