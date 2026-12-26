'use strict';
'require baseclass';
'require mashiro.sharedUi as kit';

const modes = {
    temp: {title:'处理器温度',keys:['temp'],names:['当前'],unit:'°C'},
    wan: { title: '实时网络流量', keys: ['down', 'up'], names: ['下行','上行'], unit: 'bps' },
    lan: { title: 'LAN 接口流量', keys: ['lanOut','lanIn'], names: ['发送','接收'], unit: 'bps' },
    cpu: { title: 'CPU 使用率', keys: ['cpu'], names: ['整机 CPU'], unit: '%' },
    resources: { title: 'CPU 与全局 RAM 使用率', keys: ['cpu','ram'], names: ['CPU','RAM'], unit: '%' },
    ram: { title: '内存使用率', keys: ['ram'], names: ['已用内存'], unit: '%' },
    disk: { title: '系统可写空间占用', keys: ['disk'], names: ['/overlay'], unit: '%' },
    clash: { title: 'OpenClash 核心内存', keys: ['ocMem'], names: ['核心 RSS'], unit: 'MiB' }
};
function valid(v) { return typeof v === 'number' && Number.isFinite(v); }
function format(v, kind) {
    if (!valid(v)) return '—';
    if (kind === 'bps') {
        const factor = v >= 1e9 ? 1e9 : v >= 1e6 ? 1e6 : v >= 1e3 ? 1e3 : 1;
        return (v / factor).toFixed(factor === 1 ? 0 : 1) + ' ' + ({1:'bit/s',1000:'kbit/s',1000000:'Mbit/s',1000000000:'Gbit/s'})[factor];
    }
    return v.toFixed(1) + (kind === '%' ? '%' : ' ' + kind);
}
const clock=new Intl.DateTimeFormat('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'});
function timeLabel(ms) {return clock.format(ms);}
function tangent(dx,p,q){return dx*(q[1]-p[1])/Math.max(.01,q[0]-p[0]);}
function path(ctx, points) {
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i=1;i<points.length;i++) {
        const a=points[i-1],b=points[i],before=points[i-2]||a,after=points[i+1]||b;
        const dx=(b[0]-a[0])/3,lo=Math.min(a[1],b[1]),hi=Math.max(a[1],b[1]);
        // Keep interpolated values between the adjacent real samples.
        ctx.bezierCurveTo(a[0]+dx,Math.min(hi,Math.max(lo,a[1]+tangent(dx,before,b))),
            b[0]-dx,Math.min(hi,Math.max(lo,b[1]-tangent(dx,a,after))),b[0],b[1]);
    }
}
function seriesColors(mode){
    if(mode==='temp')return ['--mg-plot-temp'];
    if(mode==='resources')return ['--mg-plot-down','--mg-plot-memory'];
    if(mode==='cpu')return ['--mg-plot-down'];
    if(mode==='clash')return ['--mg-plot-pink'];
    return ['--mg-plot-down','--mg-plot-up'];
}
const palettes=new WeakMap(),systemDark=matchMedia('(prefers-color-scheme: dark)');
function canvasTheme(){return document.documentElement.getAttribute('data-argon-mode')+'/'+systemDark.matches;}
function render(canvas, history, mode, seconds, bounds, size) {
    const w=size?.width??canvas.clientWidth,h=size?.height??canvas.clientHeight;
    if (w<72 || h<45) return null;
    const dpr=Math.min(window.devicePixelRatio || 1,2);
    const theme=canvasTheme()+'/'+w;
    let palette=palettes.get(canvas);
    if(!palette||palette.theme!==theme){
        const style=getComputedStyle(document.documentElement),values={};
        for(const k of [...seriesColors(mode),'--mg-dim','--mg-chartline','--mg-font-ui','--mg-axis-weight','--mg-axis-size']){
            values[k]=style.getPropertyValue(k).trim();}
        palette={theme,values};palettes.set(canvas,palette);
    }
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
        canvas.width=Math.round(w*dpr); canvas.height=Math.round(h*dpr);
    }
    const ctx=canvas.getContext('2d');
    ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h);
    const color=k=>palette.values[k];
    const colors=seriesColors(mode).map(color);
    const spec=modes[mode];
    const end=bounds?.[1] || history[history.length-1]?.time || Date.now();
    const start=bounds?.[0] ?? Math.min(end-1000,Math.max(end-seconds*1000,history[0]?.time??end));
    const span=Math.max(1,end-start);
    const points=history.filter(p=>valid(p.time)&&p.time>=start && p.time<=end);
    let max=0,min=Infinity;
    for(const p of points)for(const k of spec.keys)if(valid(p[k])){
        max=Math.max(max,p[k]);min=Math.min(min,p[k]);
    }
    const gridSteps=4;
    const floor=mode==='temp'&&valid(min)?Math.floor((min-2)/5)*5:0;
    const raw=(max-floor)/gridSteps||1,base=10**Math.floor(Math.log10(raw));
    const step=spec.unit==='%'?25:mode==='temp'?Math.max(2,Math.ceil((max+2-floor)/gridSteps)):
        base*([1,1.25,1.5,2,2.5,3,4,5,6,7.5,8,10].find(v=>v>=raw/base)||10);
    const scale=step*gridSteps;
    const left=w<350?39:45, right=w-10, top=9, bottom=h-25;
    const x=t=>left+(right-left)*(t-start)/span;
    const y=v=>bottom-(bottom-top)*Math.max(0,Math.min(1,(v-floor)/scale));
    const font=color('--mg-font-ui')||'system-ui,sans-serif';
    ctx.font=(color('--mg-axis-weight')||'450')+' '+(color('--mg-axis-size')||'11px')+' '+font;
    ctx.lineWidth=1;ctx.textBaseline='middle';
    for(let i=0;i<=gridSteps;i++){
        const val=floor+step*i, yy=y(val);
        let tick;
        if(spec.unit==='bps') tick=val>=1e9?+(val/1e9).toFixed(2)+' G':val>=1e6 ? +(val/1e6).toFixed(1)+' M' : val>=1000 ? +(val/1000).toFixed(1)+' k' : Math.round(val)+(val?' b':'');
        else tick=+(val.toFixed(1))+(spec.unit==='%'?'%':spec.unit==='°C'?'°':' M');
        ctx.fillStyle=color('--mg-dim');ctx.textAlign='left';ctx.fillText(tick,3,yy,left-8);
        ctx.strokeStyle=color('--mg-chartline');ctx.setLineDash(i?[3,4]:[]);ctx.beginPath();ctx.moveTo(left,Math.round(yy)+.5);ctx.lineTo(right,Math.round(yy)+.5);ctx.stroke();
    }
    ctx.setLineDash([]);
    const ticks=right-left<310?2:4;
    for(let i=0;i<=ticks;i++){
        ctx.textAlign=i===0?'left':i===ticks?'right':'center';ctx.fillStyle=color('--mg-dim');
        const xLabel=bounds?timeLabel(start+span*i/ticks).slice(0,5):(i===ticks?'现在':timeLabel(start+span*i/ticks));
        ctx.fillText(xLabel,left+(right-left)*i/ticks,h-7);
    }
    spec.keys.forEach((k,idx)=>{
        const segments=[]; let group=[], prev=0;
        for(const p of points){
            if(!valid(p[k]) || (prev && p.gap)){if(group.length)segments.push(group);group=[];}
            if(valid(p[k]))group.push([x(p.time),y(p[k])]);prev=p.time;
        }
        if(group.length)segments.push(group);
        for(const g of segments){
            const last=g[g.length-1];
            if(g.length>1){
                ctx.beginPath();path(ctx,g);ctx.lineTo(last[0],bottom);ctx.lineTo(g[0][0],bottom);ctx.closePath();
                let crest=bottom;
                for(const pt of g)crest=Math.min(crest,pt[1]);
                const grad=ctx.createLinearGradient(0,crest,0,bottom+1);
                grad.addColorStop(0,colors[idx]);
                grad.addColorStop(1,/^#[a-f0-9]{6}$/i.test(colors[idx])?colors[idx]+'00':'transparent');
                ctx.save();ctx.globalAlpha=.19;ctx.fillStyle=grad;ctx.fill();ctx.restore();
                ctx.beginPath();path(ctx,g);ctx.lineWidth=2.1;ctx.lineJoin='round';ctx.strokeStyle=colors[idx];ctx.stroke();
            }
            ctx.save();ctx.fillStyle=colors[idx];ctx.globalAlpha=.17;
            ctx.beginPath();ctx.arc(last[0],last[1],6.4,0,Math.PI*2);ctx.fill();
            ctx.globalAlpha=1;ctx.beginPath();ctx.arc(last[0],last[1],3.2,0,Math.PI*2);ctx.fill();
            ctx.restore();
        }
    });
    const samples=points.filter(p=>spec.keys.some(k=>valid(p[k])));
    if(!samples.length){
        ctx.fillStyle=color('--mg-dim');ctx.textAlign='center';ctx.font='400 12px '+font;
        ctx.fillText(bounds?'此区间暂无数据':mode==='clash'?'等待 OpenClash 核心运行':'等待下一次采样',(left+right)/2,(top+bottom)/2);
    }
    return {samples,spec,colors,x,y,left,right,top,bottom,start,end,span,w,h};
}
function nearest(samples,time){
    let lo=0,hi=samples.length-1;
    while(lo<hi){const mid=(lo+hi)>>>1;if(samples[mid].time<time)lo=mid+1;else hi=mid;}
    return lo>0&&time-samples[lo-1].time<=samples[lo].time-time?lo-1:lo;
}
function draw(canvas,history,mode,seconds,hover,bounds){
    const g=render(canvas,history,mode,seconds,bounds);
    if(!g?.samples.length||!valid(hover)||hover<g.left||hover>g.right)return null;
    const p=g.samples[nearest(g.samples,g.start+(hover-g.left)/(g.right-g.left)*g.span)],ctx=canvas.getContext('2d'),xx=g.x(p.time);
    ctx.save();ctx.strokeStyle=getComputedStyle(canvas).getPropertyValue('--mg-dim');ctx.lineWidth=1;ctx.setLineDash([4,4]);
    ctx.beginPath();ctx.moveTo(xx,g.top);ctx.lineTo(xx,g.bottom);ctx.stroke();ctx.setLineDash([]);
    g.spec.keys.forEach((k,i)=>{if(valid(p[k])){ctx.beginPath();ctx.arc(xx,g.y(p[k]),3.6,0,Math.PI*2);ctx.fillStyle=g.colors[i];ctx.fill();}});
    ctx.restore();return timeLabel(p.time)+' · '+g.spec.keys.map((k,i)=>g.spec.names[i]+' '+format(p[k],g.spec.unit)).join('　');
}

let nextId=0;
function mount(host,mode,label){
    const spec=modes[mode],el=kit.el,canvas=el('canvas'),rule=el('i','mg-probe-rule');
    const marks=spec.keys.map(key=>{const dot=el('i','mg-probe-dot');dot.dataset.key=key;return dot;});
    const overlay=el('div','mg-probe-overlay',[rule,...marks]);overlay.setAttribute('aria-hidden','true');
    const stamp=el('time'),tip=el('div','mg-probe-tip',stamp),values=[];
    spec.names.forEach((name,i)=>{
        const swatch=el('i'),value=el('b'),row=el('div','mg-probe-value',[swatch,el('span','',name),value]);
        row.dataset.key=spec.keys[i];tip.append(row);values.push({swatch,value});
    });
    tip.id='mg-probe-'+(++nextId);tip.setAttribute('role','tooltip');tip.hidden=overlay.hidden=true;
    host.classList.add('mg-plot-interactive');host.tabIndex=0;host.setAttribute('role','group');
    host.setAttribute('aria-label',(label||spec.title)+'。左右方向键逐点查询，Escape 关闭。');
    canvas.setAttribute('role','img');canvas.setAttribute('aria-label',label||spec.title);host.append(canvas,overlay,tip);
    let geometry=null,input=null,selection=null,shown=null,raf=0,touch=null,disposed=false,visible=false;
    const clamp=(v,lo,hi)=>Math.max(lo,Math.min(Math.max(lo,hi),v));
    function clear(){
        selection=shown=null;tip.hidden=overlay.hidden=true;host.removeAttribute('aria-describedby');
        if(raf){cancelAnimationFrame(raf);raf=0;}
    }
    function present(){
        const g=geometry;
        if(!selection||!g?.samples.length){clear();return;}
        const target=selection.time??(g.start+selection.fraction*g.span);
        if(selection.time!=null&&(target<g.start||target>g.end)){clear();return;}
        const p=g.samples[nearest(g.samples,target)];
        if(shown===p)return;shown=p;
        const xx=g.x(p.time);
        rule.style.left=xx+'px';rule.style.top=g.top+'px';rule.style.height=(g.bottom-g.top)+'px';
        const date=new Date(p.time);
        stamp.dateTime=date.toISOString();stamp.textContent=(date.getMonth()+1)+'月'+date.getDate()+'日 '+timeLabel(p.time);
        spec.keys.forEach((key,i)=>{
            const value=p[key],dot=marks[i];dot.hidden=!valid(value);
            if(!dot.hidden){dot.style.left=xx+'px';dot.style.top=g.y(value)+'px';dot.style.backgroundColor=g.colors[i];}
            values[i].swatch.style.backgroundColor=g.colors[i];values[i].value.textContent=format(value,spec.unit);
        });
        overlay.hidden=tip.hidden=false;host.setAttribute('aria-describedby',tip.id);
        const pad=6,tw=tip.offsetWidth,th=tip.offsetHeight;
        const left=xx+12+tw<=g.w-pad?xx+12:xx-tw-12;
        tip.style.left=clamp(left,pad,g.w-tw-pad)+'px';tip.style.top=clamp(g.top+1,pad,g.h-th-pad)+'px';
    }
    function schedule(){
        if(!raf)raf=requestAnimationFrame(()=>{raf=0;if(!disposed)present();});
    }
    function atPointer(e,pin){
        const g=geometry;if(!g?.samples.length){clear();return;}
        const r=canvas.getBoundingClientRect(),xx=(e.clientX-r.left)*g.w/r.width,yy=(e.clientY-r.top)*g.h/r.height;
        if(xx<g.left-1||xx>g.right+1||yy<g.top-4||yy>g.bottom+4){clear();return;}
        const f=clamp((xx-g.left)/(g.right-g.left),0,1);
        selection=pin?{time:g.samples[nearest(g.samples,g.start+f*g.span)].time}:{fraction:f};schedule();
    }
    function move(e){if(e.pointerType!=='touch'||e.pointerId===touch)atPointer(e,e.pointerType==='touch');}
    function down(e){if(e.pointerType==='touch'){touch=e.pointerId;atPointer(e,true);}else atPointer(e,false);}
    function up(e){if(e.pointerId===touch)touch=null;}
    function cancel(){touch=null;clear();}
    function leave(e){if(e.pointerType!=='touch')clear();}
    function outside(e){if(selection&&!host.contains(e.target))clear();}
    function focus(){if(host.matches(':focus-visible')&&geometry?.samples.length){selection={time:geometry.samples.at(-1).time};present();}}
    function key(e){
        if(e.key==='Escape'){clear();return;}
        const s=geometry?.samples;if(!s?.length||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        e.preventDefault();const i=shown?nearest(s,shown.time):s.length-1;
        const j=e.key==='Home'?0:e.key==='End'?s.length-1:clamp(i+(e.key==='ArrowRight'?1:-1),0,s.length-1);
        selection={time:s[j].time};present();
    }
    const events={pointermove:move,pointerdown:down,pointerup:up,pointercancel:cancel,pointerleave:leave,focus,blur:clear,keydown:key};
    for(const [name,fn] of Object.entries(events))host.addEventListener(name,fn);
    document.addEventListener('pointerdown',outside,true);
    let deferred=0,needsSize=false,lastTheme='',size=null,drawFrame=0;
    function requestDraw(){
        if(disposed||drawFrame||!input||!visible||document.hidden)return;
        drawFrame=requestAnimationFrame(()=>{
            drawFrame=0;
            redraw();
        });
    }
    function redraw(immediate=false){
        if(!input||disposed||!visible||document.hidden)return;
        const wait=kit.quietDelay();
        if(!immediate&&wait>0){if(!deferred)deferred=setTimeout(()=>{deferred=0;redraw();},Math.ceil(wait)+5);return;}
        clearTimeout(deferred);deferred=0;needsSize=false;lastTheme=canvasTheme();
        geometry=render(canvas,input.history,mode,input.seconds,input.bounds,size);shown=null;
        if(selection)present();
    }
    const observer=typeof ResizeObserver==='function'?new ResizeObserver(([e])=>{
        size={width:Math.round(e.contentRect.width),height:Math.round(e.contentRect.height)};
        if(input&&(size.width!==geometry?.w||size.height!==geometry?.h)){needsSize=true;requestDraw();}
    }):null;
    observer?.observe(host);
    document.fonts?.addEventListener('loadingdone',requestDraw);
    return {canvas,clear,
        setVisible(on){
            visible=on;
            if(!on)clear();
            else if(needsSize||lastTheme!==canvasTheme())requestDraw();
        },
        update(history,seconds=60,bounds=null){
            input={history,seconds,bounds};
            needsSize=true;
            requestDraw();
        },
        dispose(){
            cancelAnimationFrame(drawFrame);
            document.fonts?.removeEventListener('loadingdone',requestDraw);
            disposed=true;clearTimeout(deferred);clear();input=geometry=null;observer?.disconnect();
            for(const [name,fn] of Object.entries(events))host.removeEventListener(name,fn);
            document.removeEventListener('pointerdown',outside,true);canvas.remove();overlay.remove();tip.remove();
        }};
}
return baseclass.extend({modes,format,timeLabel,draw,mount,seriesColors});

