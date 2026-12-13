// Public aggregate GitLab activity only. No credentials or client repository access.
import {mkdir,writeFile} from 'node:fs/promises';
const DAY=86400000;
function parseDay(s){
  if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error("Invalid calendar date");
  const t=Date.parse(s+"T00:00:00Z");
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw Error("Invalid calendar date");
  return t;
}

function iso(t){return new Date(t).toISOString().slice(0,10);}

function prepare(raw,asOf){
  const end=parseDay(asOf),start=end-364*DAY;
  if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length===0||Object.keys(raw).length>400)throw Error("Unexpected or empty public calendar; retaining previous snapshot");
  const dates=new Map();
  for(const [d,n] of Object.entries(raw)){
    const t=parseDay(d);
    if(!Number.isSafeInteger(n)||n<0||n>100000)throw Error("Invalid contribution count");
    if(t>end+DAY)throw Error("Unexpected future date");
    if(t>=start&&t<=end)dates.set(d,n);
  }
  const days=Array.from({length:365},(_,i)=>{const d=iso(start+i*DAY);return {date:d,count:dates.get(d)??0};});
  return {start:iso(start),end:asOf,days,total:days.reduce((a,d)=>a+d.count,0),active:days.filter(d=>d.count>0).length,latest:days.filter(d=>d.count>0).at(-1)?.date??"None recorded"};
}

function render(s){
  const palette=["#eeeaf4","#d5c7f0","#b49be2","#9068cb","#6637a8"],offset=new Date(parseDay(s.start)).getUTCDay();
  const cell=11,step=14,x0=37,y0=109;
  const rects=s.days.map((d,i)=>{
    const p=i+offset,x=x0+Math.floor(p/7)*step,y=y0+(p%7)*step;
    const level=d.count===0?0:d.count===1?1:d.count<=3?2:d.count<=6?3:4;
    return `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2" fill="${palette[level]}"><title>${d.date}: ${d.count} contributions</title></rect>`;
  }).join("\n");
  const months=[];
  for(let i=0;i<s.days.length;i++){
    const d=s.days[i].date;
    if(d.slice(8)==="01"){
      const col=Math.floor((i+offset)/7);
      const name=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(d.slice(5,7))-1];
      if(col>1&&col<51)months.push(`<text x="${x0+col*step}" y="100" font-size="10">${name}</text>`);
    }
  }
  const legend=palette.map((c,i)=>`<rect x="${653+i*15}" y="223" width="11" height="11" rx="2" fill="${c}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="263" viewBox="0 0 800 263" role="img" aria-labelledby="title desc">
<title id="title">GitLab activity — ${s.total} contributions on ${s.active} days</title>
<desc id="desc">Public GitLab calendar, ${s.start} through ${s.end}. Latest recorded active day: ${s.latest}. Counts include contribution events, not only commits.</desc>
<rect x="0.5" y="0.5" width="799" height="262" rx="12" fill="#fff" stroke="#ddd6e8"/>
<g font-family="Arial, sans-serif" fill="#31264a">
<text x="22" y="28" font-size="15" font-weight="700">GITLAB · PUBLIC ENGINEERING ACTIVITY</text>
<text x="22" y="61" font-size="25" font-weight="700">${s.total}</text><text x="22" y="78" font-size="11">Contributions</text>
<text x="205" y="61" font-size="25" font-weight="700">${s.active}</text><text x="205" y="78" font-size="11">Active days</text>
<text x="390" y="59" font-size="17" font-weight="700">${s.latest}</text><text x="390" y="78" font-size="11">Latest active day</text>
<text x="22" y="128" font-size="10">M</text><text x="22" y="156" font-size="10">W</text><text x="22" y="184" font-size="10">F</text>
${months.join("\n")}
${rects}
<text x="22" y="231" font-size="11">${s.start} — ${s.end} · rolling 365 days</text>
<text x="620" y="232" font-size="10">Less</text>${legend}<text x="731" y="232" font-size="10">More</text>
<text x="22" y="249" font-size="10" fill="#645b76">Source: gitlab.com/webmaster184 · public aggregate activity · no client repository data</text>
</g>
</svg>\n`;
}

function selfTest(){
  const check=(ok,label)=>{if(!ok)throw Error("Test failed: "+label);};
  const rejected=(fn)=>{try{fn();return false;}catch{return true;}};
  const s=prepare({"2025-12-14":10,"2025-12-15":1,"2026-12-14":4},"2026-12-14");
  check(s.days.length===365&&s.start==="2025-12-15"&&s.total===5&&s.active===2,"rolling window");
  check(s.latest==="2026-12-14","latest date");
  check(rejected(()=>prepare({},"2026-12-14")),"empty response fails closed");
  check(rejected(()=>prepare({"2026-12-14":"4"},"2026-12-14")),"invalid count");
  check(rejected(()=>prepare({"2026-02-30":1},"2026-12-14")),"invalid date");
  check(rejected(()=>prepare({"2027-01-01":1},"2026-12-14")),"future date");
  check(render(s).includes("5 contributions on 2 days")&&((render(s).match(/<title>\d{4}-/g)||[]).length===365),"render data and 365 cells");
  return 7;
}

if(process.argv.includes('--self-test')){
  console.log('PASS: '+selfTest()+' offline checks');
}else{
  const url='https://gitlab.com/users/webmaster184/calendar.json';
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json'}});
  if(!response.ok)throw Error('Public GitLab calendar unavailable: HTTP '+response.status);
  const body=await response.text();
  if(body.length>100000)throw Error('Unexpected calendar size');
  const asOf=new Date(Date.now()+6*60*60*1000).toISOString().slice(0,10);
  const summary=prepare(JSON.parse(body),asOf);
  await mkdir('assets',{recursive:true});
  await writeFile('assets/gitlab-activity.svg',render(summary),'utf8');
  console.log('GitLab: '+summary.total+' contributions, '+summary.active+' active days, latest '+summary.latest);
}
