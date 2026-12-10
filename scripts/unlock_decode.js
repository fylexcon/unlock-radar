// Decode Streamflow contracts for the tokens found by unlock_probe.py; compute what unlocks next 30 days.
const fs=require('fs');const {decodeStream,Contract,PROGRAM_ID}=require('@streamflow/stream');
const probe=JSON.parse(fs.readFileSync(process.argv[2]));
const RPC=process.env.SOLANA_RPC_URL||'https://api.mainnet-beta.solana.com';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function rpc(method,params){for(let a=0;a<5;a++){try{const r=await fetch(RPC,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});if(r.status===429){await sleep(4000*(a+1));continue}return (await r.json()).result}catch(e){await sleep(4000*(a+1))}}return null}
(async()=>{const out=[];const now=Math.floor(Date.now()/1000);
for(const t of probe.rows.filter(r=>r.streamflow_contracts>0)){
  const accs=await rpc('getProgramAccounts',['strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m',{encoding:'base64',filters:[{memcmp:{offset:177,bytes:t.mint}}]}]);
  const sup=await rpc('getTokenSupply',[t.mint]);const dec=sup?sup.value.decimals:0;const supply=sup?Number(sup.value.uiAmount):null;
  let rows=[];for(const a of accs||[]){try{const raw=decodeStream(Buffer.from(a.account.data[0],'base64'));const c=new Contract(raw);
    const u0=Number(c.unlocked(now).toString?c.unlocked(now).toString():c.unlocked(now))/10**dec;const u30=Number(c.unlocked(now+30*86400).toString?c.unlocked(now+30*86400).toString():c.unlocked(now+30*86400))/10**dec;
    const dep=Number(c.depositedAmount.toString())/10**dec;
    rows.push({acct:a.pubkey,closed:c.closed,canceled:!!c.canceledAt,start:c.start,end:c.end,cliff:c.cliff,deposited:dep,unlocked_now:u0,unlock_next30d:Math.max(0,u30-u0),locked_remaining:Math.max(0,dep-u0),recipient:c.recipient,sender:c.sender,name:c.name})}catch(e){rows.push({acct:a.pubkey,err:String(e).slice(0,80)})}}
  const live=rows.filter(r=>!r.err&&!r.closed&&!r.canceled&&r.locked_remaining>0);
  out.push({id:t.id,rank:t.rank,mint:t.mint,decimals:dec,supply,contracts:rows.length,live:live.length,locked_remaining:live.reduce((s,r)=>s+r.locked_remaining,0),unlock_next30d:live.reduce((s,r)=>s+r.unlock_next30d,0),next_end:Math.min(...live.map(r=>r.end).filter(x=>x>now),Infinity),errs:rows.filter(r=>r.err).length,contracts_detail:rows});
  await sleep(1500);}
fs.writeFileSync(process.argv[3],JSON.stringify(out,null,1));
for(const o of out)console.log(o.id.padEnd(22),'rank',o.rank,'contracts',o.contracts,'live',o.live,'locked%',o.supply?(100*o.locked_remaining/o.supply).toFixed(2):'-','next30d%',o.supply?(100*o.unlock_next30d/o.supply).toFixed(3):'-','errs',o.errs);
})();
