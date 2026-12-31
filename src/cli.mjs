#!/usr/bin/env node
import { readConfig, locate } from './config.mjs';
import { probe } from './probe.mjs';
const help=`MCP Doctor Local 0.1.0
  node src/cli.mjs check <config.json> [--json]
  node src/cli.mjs probe <config.json> <server> --allow-exec [--timeout 5000] [--mode auto|legacy|modern] [--json]
Check never launches servers. Probe executes one trusted configured command,
without a shell, and performs MCP discovery/initialization and tools/list only.
`;
function parseFlags(args,allowed) {
  const out={};
  while(args.length){
    const key=args.shift();
    if(!allowed.includes(key)||Object.hasOwn(out,key))throw Error('Unknown or repeated option.');
    if(['--timeout','--mode'].includes(key)){
      const value=args.shift();if(!value||value.startsWith('--'))throw Error('Missing option value.');out[key]=value;
    }else out[key]=true;
  }
  return out;
}
function display(report,json) {
  if(json)console.log(JSON.stringify(report,null,2));
  else report.results.forEach(x=>console.log(JSON.stringify(x)));
}
async function main(args){
  if(!args.length||args[0]==='--help'||args[0]==='-h'){console.log(help);return 0;}
  const [action,file,...rest]=args;
  if(!file||!['check','probe'].includes(action))throw Error('Expected check or probe and config path.');
  if(action==='check'){
    const flags=parseFlags(rest,['--json']);
    const config=await readConfig(file);
    const results=[];
    let index=0;
    for(const entry of Object.values(config)){
      const {check}=await locate(entry);
      results.push({entry:++index,...check});
    }
    display({action,results},flags['--json']);
    return results.some(r=>r.status==='FAIL')?1:0;
  }
  const name=rest.shift();if(!name||name.startsWith('--'))throw Error('Specify one server by exact name.');
  const flags=parseFlags(rest,['--allow-exec','--json','--timeout','--mode']);
  if(!flags['--allow-exec'])throw Error('Probe requires --allow-exec. Only execute trusted configurations.');
  const config=await readConfig(file);
  if(!Object.hasOwn(config,name))throw Error('Server name not found.');
  const result=await probe(config[name],{timeoutMs:flags['--timeout']===undefined?5000:Number(flags['--timeout']),mode:flags['--mode']??'auto'});
  display({action,results:[result]},flags['--json']);
  return result.status==='PASS'?0:1;
}
try{process.exitCode=await main(process.argv.slice(2));}
catch(e){console.error('MCP Doctor: '+e.message);process.exitCode=2;}
