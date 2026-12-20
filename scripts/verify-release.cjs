// Run every check in a separate process with synthetic fixtures and no production credentials.
const {readdirSync}=require("node:fs");
const {spawnSync}=require("node:child_process");
const {PATH,HOME,TMPDIR,SystemRoot}=process.env;
function check(...args){
  console.log("Checking",args.join(" "));
  const result=spawnSync(process.execPath,args,{stdio:"inherit",env:{PATH,HOME,TMPDIR,SystemRoot,TZ:"UTC",NODE_ENV:"test"}});
  if(result.error)throw result.error;
  if(result.status!==0)process.exit(result.status||1);
}
check("--test",...readdirSync("tests").filter(name=>/\.[cm]js$/.test(name)).map(name=>"tests/"+name));
for(const file of readdirSync("scripts").filter(file=>/^check-.*\.cjs$/.test(file)).sort())check("scripts/"+file);
check("node_modules/typescript/bin/tsc","--noEmit");
check("node_modules/eslint/bin/eslint.js","src","--max-warnings=0");
