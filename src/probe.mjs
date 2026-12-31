import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { object, locate } from './config.mjs';

const modern = '2026-07-28';
const legacy = ['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const clientInfo = { name:'mcp-doctor-local', version:'0.1.0' };
const meta = { 'io.modelcontextprotocol/protocolVersion': modern,
  'io.modelcontextprotocol/clientInfo': clientInfo, 'io.modelcontextprotocol/clientCapabilities':{} };
const max = 1024 * 1024;

// Diagnostic output contains fixed codes and counts only; never raw messages or stderr.
export async function probe(entry,{timeoutMs=5000,mode='auto'}={}) {
  const found = await locate(entry);
  if (found.check.status !== 'PASS') return found.check;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000) throw Error('Timeout must be 100–60000 ms.');
  if (!['auto','legacy','modern'].includes(mode)) throw Error('Invalid protocol mode.');
  return new Promise(resolve => {
    let child, timer, force, finished = false, report, stage, id = 0, version, capabilities;
    let stderrBytes=0, bytes=0, buffer='', toolCount=null;
    const decoder=new StringDecoder('utf8');
    const start=Date.now();
    const settle = () => {
      clearTimeout(force);
      resolve({...report, elapsedMs:Date.now()-start, stderrBytes, ...((version)?{protocolVersion:version}:{}), ...(toolCount!==null?{toolCount}:{})});
    };
    function finish(status,code) {
      if (finished) return;
      finished=true; clearTimeout(timer);
      report={status,code};
      if (!child || child.exitCode!==null || child.signalCode!==null || !child.pid) { settle(); return; }
      child.stdin.destroy();
      child.kill();
      force=setTimeout(()=>{
        try{child.kill('SIGKILL');}catch{}
        child.stdout.destroy(); child.stderr.destroy(); child.unref();
        settle();
      },400);
    }
    function send(method,params,notify=false) {
      if(finished) return;
      const msg={jsonrpc:'2.0', ...(notify?{}:{id:++id}),method,...(params===undefined?{}:{params})};
      child.stdin.write(JSON.stringify(msg)+'\n', err=>{if(err)finish('FAIL','STDIN_ERROR');});
    }
    function initialize() {
      stage='initialize';
      send('initialize',{protocolVersion:legacy[0],capabilities:{},clientInfo});
    }
    function afterHandshake() {
      if (!object(capabilities)) return finish('FAIL','INVALID_CAPABILITIES');
      if (!Object.hasOwn(capabilities,'tools')) return finish('PASS','CONNECTED_NO_TOOLS');
      if (!object(capabilities.tools)) return finish('FAIL','INVALID_CAPABILITIES');
      stage='tools';
      send('tools/list',version===modern?{_meta:meta}:{});
    }
    function handle(line) {
      let m;
      try{m=JSON.parse(line);}catch{return finish('FAIL','NON_JSON_STDOUT');}
      if(!object(m)||m.jsonrpc!=='2.0')return finish('FAIL','INVALID_JSON_RPC');
      if(typeof m.method==='string') {
        if(Object.hasOwn(m,'id')) {
          // No sampling, elicitation, roots, or other server-initiated features.
          const reply=m.method==='ping'&&version!==modern?{result:{}}:{error:{code:-32601,message:'Method not supported'}};
          child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:m.id,...reply})+'\n');
        }
        return;
      }
      if(m.id!==id)return finish('FAIL','UNEXPECTED_RESPONSE_ID');
      if(Object.hasOwn(m,'error')){
        if(stage==='discover'&&mode==='auto'&&m.error?.code===-32601)return initialize();
        return finish('FAIL',stage==='discover'?'DISCOVERY_REJECTED':stage==='initialize'?'INITIALIZE_REJECTED':'TOOLS_LIST_REJECTED');
      }
      if(!object(m.result))return finish('FAIL','INVALID_RESULT');
      const r=m.result;
      if(stage==='discover'){
        if(!Array.isArray(r.supportedVersions)||!r.supportedVersions.includes(modern))return finish('FAIL','UNSUPPORTED_PROTOCOL');
        version=modern; capabilities=r.capabilities; return afterHandshake();
      }
      if(stage==='initialize'){
        if(!legacy.includes(r.protocolVersion)||!object(r.serverInfo)||typeof r.serverInfo.name!=='string'||typeof r.serverInfo.version!=='string')
          return finish('FAIL','INVALID_OR_UNSUPPORTED_INITIALIZE');
        version=r.protocolVersion; capabilities=r.capabilities;
        send('notifications/initialized',undefined,true);
        return afterHandshake();
      }
      if(stage==='tools'){
        if(!Array.isArray(r.tools)||!r.tools.every(t=>object(t)&&typeof t.name==='string'&&object(t.inputSchema)))return finish('FAIL','INVALID_TOOLS_LIST');
        toolCount=r.tools.length;
        return finish('PASS',r.nextCursor?'CONNECTED_TOOLS_FIRST_PAGE':'CONNECTED');
      }
      finish('FAIL','UNEXPECTED_STATE');
    }
    try{child=spawn(found.executable,entry.args??[],{cwd:found.cwd,env:found.env,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});}
    catch{return finish('FAIL','SPAWN_ERROR');}
    child.on('error',()=>finish('FAIL','SPAWN_ERROR'));
    child.stdin.on('error',()=>finish('FAIL','STDIN_ERROR'));
    child.stderr.on('data',chunk=>{stderrBytes+=chunk.length;if(stderrBytes>max)finish('FAIL','STDERR_LIMIT');});
    child.stdout.on('data',chunk=>{
      if(finished)return;
      bytes+=chunk.length;if(bytes>max)return finish('FAIL','STDOUT_LIMIT');
      buffer+=decoder.write(chunk);
      for(let pos;!finished&&(pos=buffer.indexOf('\n'))!==-1;){
        const line=buffer.slice(0,pos).replace(/\r$/,''); buffer=buffer.slice(pos+1); handle(line);
      }
    });
    child.on('close',()=>{if(finished){settle();}else{finish('FAIL','SERVER_EXITED');}});
    timer=setTimeout(()=>finish('FAIL',stage==='discover'?'DISCOVERY_TIMEOUT_TRY_LEGACY':'TIMEOUT'),timeoutMs);
    if(mode==='legacy')initialize();else{stage='discover';send('server/discover',{_meta:meta});}
  });
}
