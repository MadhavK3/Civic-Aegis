// Dashboard web page for the NIRIKSHA Pole 3 gateway.
// Kept in its own file so the Arduino IDE preprocessor never touches it.
#pragma once
#include <Arduino.h>

const char PAGE[] PROGMEM = R"HTML(<!DOCTYPE html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>NIRIKSHA Mesh</title>
<style>
:root{--bg:#0b1220;--card:#131c2e;--line:#223049;--ink:#e6ecf5;--mut:#8b9ab3;--ok:#22c55e;--bad:#ef4444;--warn:#f59e0b;--acc:#38bdf8}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
header{padding:16px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line)}
h1{font-size:20px;margin:0;font-weight:600}.sub{color:var(--mut);font-size:13px}
.pill{padding:6px 12px;border-radius:99px;font-weight:600;font-size:13px}
.ok{background:#14532d;color:#bbf7d0}.bad{background:#7f1d1d;color:#fecaca}.warn{background:#78350f;color:#fde68a}
main{padding:14px;display:grid;gap:14px;max-width:1200px;margin:0 auto}
.poles{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(100%,520px),1fr))}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px}
.ph{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px}
.ph h2{margin:0;font-size:18px}.al{border-radius:10px;padding:10px;margin:8px 0;font-weight:600;text-align:center}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px}
.m{background:#0e1626;border-radius:10px;padding:9px}.m .l{font-size:12px;color:var(--mut)}.m .v{font-size:20px;font-weight:600;margin-top:2px}
.bar{height:8px;background:#0e1626;border-radius:6px;overflow:hidden;margin-top:6px}.bar i{display:block;height:100%}
canvas{width:100%;height:90px;display:block;margin-top:8px;background:#0e1626;border-radius:10px}
.btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
button{background:#1e2a42;color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:10px 12px;font:inherit;min-height:44px;cursor:pointer}
button:active{background:#2b3a59}.foot{color:var(--mut);font-size:12px;margin-top:8px}
.ev{font-size:13px;display:grid;gap:4px;max-height:240px;overflow:auto}.ev div{border-bottom:1px solid var(--line);padding:5px 0}
</style></head><body>
<header><div><h1>NIRIKSHA mesh dashboard</h1><div class="sub" id="gw">connecting...</div></div>
<div class="pill warn" id="net">Connecting</div></header>
<main>
<div class="poles" id="poles"></div>
<div class="card"><div class="ph"><h2>Events</h2><button onclick="cmd(0,'mute')">Mute all 5 min</button></div><div class="ev" id="ev">No events yet</div></div>
</main>
<script>
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hist={};
const fmt=(v,u,d=1)=>v===null||v===undefined?'--':(typeof v==='number'?v.toFixed(d):v)+(u?' '+u:'');
function up(s){const h=Math.floor(s/3600),m=Math.floor(s%3600/60);return h+'h '+m+'m';}
function cmd(t,c){fetch('/api/cmd?target='+t+'&cmd='+c).catch(()=>{});}
function metric(l,v){return '<div class="m"><div class="l">'+esc(l)+'</div><div class="v">'+esc(v)+'</div></div>';}
function draw(cv,arr,color,label){
  const w=cv.clientWidth,h=cv.clientHeight;cv.width=w;cv.height=h;const g=cv.getContext('2d');
  g.fillStyle='#8b9ab3';g.font='12px system-ui';g.fillText(label,8,15);
  const v=arr.filter(x=>x!==null);if(v.length<2)return;
  let mn=Math.min(...v),mx=Math.max(...v);if(mx-mn<1){mx+=0.5;mn-=0.5;}
  g.fillText(mx.toFixed(1),w-40,15);g.fillText(mn.toFixed(1),w-40,h-6);
  g.strokeStyle=color;g.lineWidth=2;g.beginPath();let st=false;
  arr.forEach((x,i)=>{if(x===null){st=false;return;}const px=i/(arr.length-1)*(w-10)+5,py=h-8-(x-mn)/(mx-mn)*(h-28);st?g.lineTo(px,py):g.moveTo(px,py);st=true;});
  g.stroke();
}
function render(d){
  $('gw').textContent='Gateway '+d.gateway_id+' | up '+up(d.uptime_s)+' | mesh nodes '+d.mesh_nodes;
  const box=$('poles');
  d.poles.forEach(p=>{
    let el=$('p'+p.pole_id);
    if(!el){el=document.createElement('div');el.className='card';el.id='p'+p.pole_id;box.appendChild(el);hist[p.pole_id]={w:[],v:[]};}
    const x=p.data||{},H=hist[p.pole_id];
    H.w.push(p.online&&x.water_depth!=null?x.water_depth:null);H.v.push(p.online&&x.voltage!=null?x.voltage:null);
    if(H.w.length>90){H.w.shift();H.v.shift();}
    const st=!p.online?'<span class="pill bad">OFFLINE</span>':(p.alert?'<span class="pill bad">ALERT</span>':'<span class="pill ok">Online</span>');
    const al=!p.online?'<div class="al bad">No data for '+fmt(p.last_seen_s,'s',0)+(p.packets?'':' (never connected)')+'</div>':(p.alert?'<div class="al bad">ALERT: '+esc(x.alert_text||'')+(x.muted?' (muted)':'')+'</div>':'<div class="al ok">All normal</div>');
    const b=p.battery_pct<0?0:p.battery_pct,bc=b<20?'var(--bad)':b<40?'var(--warn)':'var(--ok)';
    let m=metric('Water depth',x.water_depth==null?'FAULT':fmt(x.water_depth,'cm'))+metric('Distance',fmt(x.distance,'cm'))+
      metric('Rise rate',fmt(x.rise_rate,'cm/min'))+metric('Echo confidence',fmt(x.us_quality,'%',0))+
      metric('AC voltage',fmt(x.voltage,'V'))+metric('Pole',x.is_upright===undefined?'--':(x.is_upright?'Upright':'FALLEN'));
    if(x.current!==undefined) m+=metric('Current',fmt(x.current,'A',3))+metric('Power',fmt(x.power,'W'))+metric('Energy',fmt(x.energy,'kWh',3))+metric('Frequency',fmt(x.frequency,'Hz'))+metric('Power factor',fmt(x.pf,'',2));
    m+=metric('Spikes rejected',x.spikes_rejected==null?'--':x.spikes_rejected);
    el.innerHTML='<div class="ph"><h2>Pole '+p.pole_id+'</h2>'+st+'</div>'+al+
      '<div class="grid">'+m+'</div>'+
      '<div class="m" style="margin-top:8px"><div class="l">Battery '+fmt(x.battery_v,'V',2)+' | '+(p.battery_pct<0?'--':p.battery_pct+' %')+'</div><div class="bar"><i style="width:'+b+'%;background:'+bc+'"></i></div></div>'+
      '<canvas id="cw'+p.pole_id+'"></canvas><canvas id="cv'+p.pole_id+'"></canvas>'+
      '<div class="btns"><button onclick="cmd('+p.pole_id+',\'test\')">Test alarm</button><button onclick="cmd('+p.pole_id+',\'mute\')">Mute 5 min</button><button onclick="cmd('+p.pole_id+',\'unmute\')">Unmute</button>'+
      (x.current!==undefined?'<button onclick="if(confirmBox(this))cmd('+p.pole_id+',\'reset_energy\')">Reset energy</button>':'')+'</div>'+
      '<div class="foot">node '+p.node_id+' | last seen '+fmt(p.last_seen_s,'s')+' ago | packets '+p.packets+' | lost '+p.lost+(x.uptime_s?' | pole up '+up(x.uptime_s):'')+'</div>';
    draw($('cw'+p.pole_id),H.w,'#38bdf8','Water depth (cm)');
    draw($('cv'+p.pole_id),H.v,'#f59e0b','AC voltage (V)');
  });
  const anyAlert=d.poles.some(p=>p.alert&&p.online);
  $('net').className='pill '+(anyAlert?'bad':d.all_online?'ok':'warn');
  $('net').textContent=anyAlert?'Alert active':d.all_online?'All poles online':'Pole offline';
  $('ev').innerHTML=d.events.length?d.events.map(e=>'<div>'+esc(up(e.uptime_s))+' | Pole '+esc(e.pole_id)+' | '+esc(e.event.replace(/_/g,' '))+'</div>').join(''):'No events yet';
}
function confirmBox(btn){if(btn.dataset.c){delete btn.dataset.c;return true;}btn.dataset.c=1;btn.textContent='Tap again to reset';setTimeout(()=>{delete btn.dataset.c;btn.textContent='Reset energy';},3000);return false;}
async function tick(){
  try{const r=await fetch('/api/state',{cache:'no-store'});render(await r.json());}
  catch(e){$('net').className='pill bad';$('net').textContent='Gateway unreachable';}
  setTimeout(tick,1500);
}
tick();
</script></body></html>)HTML";
