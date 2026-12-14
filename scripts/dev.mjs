import { execFileSync, spawn } from 'node:child_process';
import { watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const build=()=>execFileSync(process.execPath,['scripts/build.mjs'],{cwd:root,stdio:'inherit'});

build();

const runner=spawn(process.execPath,['node_modules/wrangler/bin/wrangler.js','dev','--config','wrangler.local.jsonc','--local'],{
  cwd:root,
  stdio:'inherit'
});

let timer;
let building=false;
let queued=false;
const scheduleBuild=()=>{
  clearTimeout(timer);
  timer=setTimeout(()=>{
    if(building){queued=true;return;}
    building=true;
    try{build();}catch(error){console.error('Build failed. The local server is still running its last successful build.');}
    building=false;
    if(queued){queued=false;scheduleBuild();}
  },250);
};

const watchers=[];
for(const directory of ['src','worker','scripts','.openai']){
  try{watchers.push(watch(path.join(root,directory),{recursive:true},scheduleBuild));}
  catch{console.warn(`Could not watch ${directory}; run npm run build after editing files there.`);}
}

let shuttingDown=false;
const closeWatchers=()=>{for(const watcher of watchers)watcher.close();};
const shutdown=()=>{
  if(shuttingDown)return;
  shuttingDown=true;
  clearTimeout(timer);
  closeWatchers();
  if(runner.exitCode===null&&runner.signalCode===null)runner.kill('SIGINT');
};
process.on('SIGINT',shutdown);
process.on('SIGTERM',shutdown);
runner.on('error',(error)=>{console.error(`Could not start Wrangler: ${error.message}`);shutdown();process.exitCode=1;});
runner.on('exit',(code,signal)=>{shuttingDown=true;clearTimeout(timer);closeWatchers();process.exitCode=code??(signal?1:0);});
