// Decodes a legacy CKB short address (bech32, format 0x01) and verifies the checksum. Run: node addr-check.js <address>
const CH='qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function polymod(v){const G=[0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3];let c=1;for(const x of v){const b=c>>25;c=((c&0x1ffffff)<<5)^x;for(let i=0;i<5;i++)if((b>>i)&1)c^=G[i];}return c;}
function expand(h){const r=[];for(const c of h)r.push(c.charCodeAt(0)>>5);r.push(0);for(const c of h)r.push(c.charCodeAt(0)&31);return r;}
const a=process.argv[2].toLowerCase(); const i=a.lastIndexOf('1'); const hrp=a.slice(0,i); const d=[...a.slice(i+1)].map(c=>CH.indexOf(c));
const p=polymod([...expand(hrp),...d]);
console.log({hrp,length:a.length,bech32:p===1,bech32m:p===0x2bc830a3,datalen:d.length-6});
const bits=d.slice(0,-6); let acc=0,n=0;const out=[];for(const x of bits){acc=(acc<<5)|x;n+=5;while(n>=8){n-=8;out.push((acc>>n)&255);acc&=(1<<n)-1;}}
console.log('payload hex',Buffer.from(out).toString('hex'),'format byte',out[0],'code_hash_index',out[1],'args20',Buffer.from(out.slice(2)).toString('hex'));
