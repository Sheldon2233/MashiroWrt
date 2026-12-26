'use strict';
'require baseclass';
'require mashiro.sharedUi as kit';

const NS='http://www.w3.org/2000/svg';
const symbol=kit.symbol;
function identify(p,h,client){
    if(p.label==='WAN')return ['router','上游网关'];
    const name=h?.name||'';
    if(/jetson|tegra|raspberry|orangepi|rockpi|radxa|nanopi|beaglebone/i.test(name))return ['board','开发板'];
    if(/iphone|ipad|android|pixel/i.test(name))return ['phone','移动终端'];
    if(/desktop|laptop|workstation|macbook|thinkpad/i.test(name))return ['pc','电脑'];
    if(h?.ips?.includes(client))return ['pc','管理终端'];
    return ['device','有线终端'];
}
const linkClass=kit.linkClass;
const partitions={'u-boot-env':'引导环境','factory':'出厂校准','fip':'引导程序','kernel':'系统内核','rootfs':'固件与可写层','permanent_config':'数据分区 /opt'};
const palette=['var(--mw-info)','var(--mw-accent)','var(--mw-violet)','var(--mw-neg)','var(--mw-warn)','var(--mw-pos)','var(--mg-idle)'];
function placeStripe(stripe,start,share){
    stripe.style.transform='translateX('+start+'%) scaleX('+(share/100)+')';
}
function storage({el,size,parts}){
    const meter=el('div','mg-composition mg-live-meter'),legend=el('div','mg-composition-key'),summary=el('span','mg-caption');
    const detail=el('div','mg-emmc-detail'),partMeter=el('div','mg-composition mg-live-meter mg-partition-bar'),list=el('dl','mg-part-list');
    meter.setAttribute('role','img');partMeter.setAttribute('role','img');partMeter.setAttribute('aria-label','按整盘容量计算的物理分区比例');
    detail.append(el('h3','','eMMC 物理分区'),partMeter,list);
    let definition='';
    function stripe(host,entries,total){
        while(host.children.length<entries.length)host.append(el('i'));
        let start=0;
        for(const [i,e] of entries.entries()){
            const item=host.children[i],percent=100*e.bytes/total;
            item.style.background=e.color;placeStripe(item,start,percent);start+=percent;
            item.title=e.name+' · '+size(e.bytes)+' · '+share(e.bytes,total);
        }
    }
    function share(n,total){const v=100*n/total;return v>0&&v<.01?'<0.01%':v.toFixed(v<1?2:1)+'%';}
    function captions(data,total,host){
        host.replaceChildren(...data.map(d=>{
            const mark=el('i');mark.style.background=d.color;
            return el('span','',[mark,d.name+' '+share(d.bytes,total)]);
        }));
    }
    const contentColors=['var(--mw-info)','var(--mw-accent)','var(--mw-violet)','var(--mw-faint)','var(--mg-idle)'];
    let keyNodes=[];
    function update(s){
        const total=s.emmc, v=s.volumes, usable=(v['/opt']&&v['/overlay'])?v['/opt'].available+v['/overlay'].available:null;
        if(!total||usable==null){
            const writable=v['/overlay']||v['/'];
            legend.hidden=true;
            meter.hidden=!writable;
            if(!writable){summary.textContent='文件系统统计暂不可用';return null;}
            const used=writable.used;
            stripe(meter,[{name:'已用',bytes:used,color:contentColors[1]},{name:'可用',bytes:writable.available,color:contentColors[4]}],writable.size);
            summary.textContent='可用 '+size(writable.available)+' / '+size(writable.size);
            return {used};
        }
        meter.hidden=false;legend.hidden=false;
        const rom=v['/rom']?.used||0, system=v['/overlay'].used, data=v['/opt'].used, used=rom+system+data;
        const items=[['只读固件',rom],['系统写入',system],['数据',data],['系统及保留',Math.max(0,total-used-usable)],['可用',usable]].map(([name,bytes],i)=>({name,bytes,color:contentColors[i]}));
        stripe(meter,items,total);meter.setAttribute('aria-label',items.map(d=>d.name+' '+share(d.bytes,total)).join('，'));
        if(!keyNodes.length){captions(items,total,legend);keyNodes=[...legend.children];}
        const ordered=items.map((d,i)=>i).sort((a,b)=>items[b].bytes-items[a].bytes||a-b);
        items.forEach((d,i)=>{
            const text=d.name+' '+share(d.bytes,total),node=keyNodes[i];
            if(node.lastChild.textContent!==text)node.lastChild.textContent=text;
            node.title=d.name+' '+size(d.bytes);rankLegend(node,ordered.indexOf(i));
        });
        summary.textContent='可用 '+size(usable)+' / 实测 '+size(total);
        const sig=total+':'+parts.map(p=>p.size).join(',');
        if(definition!==sig){
            definition=sig;const segments=parts.map((p,i)=>({name:'p'+p.index+' '+(partitions[p.name]||p.name),bytes:p.size,color:palette[i%6]}));
            segments.push({name:'表头、间隙与未分配',bytes:Math.max(0,total-segments.reduce((a,b)=>a+b.bytes,0)),color:palette[6]});
            stripe(partMeter,segments,total);list.replaceChildren(...segments.map(d=>{
                const dot=el('i');dot.style.background=d.color;
                return el('div','mg-pair',[el('dt','',[dot,d.name]),el('dd','',size(d.bytes)+' · '+share(d.bytes,total))]);
            }));
        }
        return {used,usable,total};
    }
    return {meter,legend,summary,detail,partMeter,update};
}
function topology({el,button,card,chip}){
    const box=card('旁路由链路拓扑',null,{icon:'globe',tone:'accent',subtitle:'拖动节点 · 点击详情'}),plane=el('div','mg-graph-plane'),detail=el('div','mg-graph-detail');
    box.classList.add('mg-topology-card');
    const svg=document.createElementNS(NS,'svg');svg.classList.add('mg-network-wires');svg.setAttribute('aria-hidden','true');
    const motionLayer=el('div','mg-graph-motion',svg);plane.append(motionLayer);box.append(plane,detail);
    let snap=null,ports=[],filter='',active='self',nodes=new Map(),wires=[],raf=0,visible=false,disposed=false,width=320,height=206;
    const mq=matchMedia('(prefers-reduced-motion: reduce)');
    function reduced(){return mq.matches||document.documentElement.classList.contains('mg-still');}
    const peer=document.querySelector('meta[name="mashiro-client"]')?.content||'';
    function specs(){
        if(!snap)return [];
        const w=snap.networks.wan,l=snap.networks.lan,live=ports.filter(p=>p.label!=='WAN' && (filter&&filter!==w.device?p.device===filter:p.up));
        const ends=[];
        for(const p of live)for(const h of (p.hosts?.length?p.hosts:[null])){
            const [kind,type]=h?identify(p,h,peer):['port',p.up?'等待学习':'未连接'];
            ends.push({key:p.device+':'+(h?.mac||''),kind,label:h?.name||type,sub:p.label,info:[p.label,p.up?(p.speed||'—')+' Mb/s':'未连接',h?.ips?.join(' / '),h?.mac].filter(Boolean).join(' · '),class:linkClass(p.up,p.speed)});
        }
        ends.sort((a,b)=>Number(b.info.includes(peer)&&!!peer)-Number(a.info.includes(peer)&&!!peer));
        if(!ends.length)ends.push({key:'session',kind:'device',label:'管理会话',sub:peer||'LAN',info:'管理地址 '+(peer||'—')+'，接口尚未关联',class:'unknown'});
        const shown=ends.slice(0,3);if(ends.length>3)shown[2]={key:'others',kind:'device',label:'其他 '+(ends.length-2)+' 台',sub:'见接口列表',info:'所有已学习到的终端均可在接口列表中查看',class:'unknown'};
        return [{key:'up',kind:'router',label:'主路由',sub:w.gateway||'无网关',info:'WAN · '+(w.device||'—')+' · '+(w.gateway||'无默认网关')+' · '+(w.speed||'—')+' Mb/s',class:linkClass(w.up,w.speed),x:.26,y:.24},
            {key:'self',kind:'router',label:snap.host,sub:l.ip||'LAN',info:snap.model+' · WAN '+(w.ip||'—')+' · LAN '+(l.ip||'—'),class:'multi',x:.68,y:.45},
            ...shown.map((n,i)=>({...n,x:(i+.5)/shown.length,y:.82}))];
    }
    function select(k){
        if(!nodes.has(k))k='self';active=k;for(const [id,n] of nodes)n.button.setAttribute('aria-pressed',String(id===k));
        for(const wire of wires){
            wire.path.classList.toggle('is-selected',wire.from===k || wire.to===k);
        }
        const d=nodes.get(k)?.data;detail.textContent=d?d.label+'　'+d.info:'';
    }
    function placeNodes(advance){
        let busy=false;const pts=new Map(),wide=width>=640;
        for(const [id,n] of nodes){
            if(advance&&!n.drag){n.vx=(n.vx-.085*n.dx)*.75;n.vy=(n.vy-.085*n.dy)*.75;n.dx+=n.vx;n.dy+=n.vy;if(Math.abs(n.dx)+Math.abs(n.dy)+Math.abs(n.vx)+Math.abs(n.vy)<.09)n.dx=n.dy=n.vx=n.vy=0;}
            const padX=Math.min(width/2,(n.width||80)/2+3),padY=Math.min(height/2,(n.height||42)/2+3);
            // Use the endpoint's fan position on the cross axis. Keep drag
            // offsets in screen pixels when the graph changes orientation.
            const x=wide?(id==='up' ? .15:id==='self' ? .5:.85):n.data.x;
            const y=wide?(id==='up'||id==='self' ? .5:n.data.x):n.data.y;
            const nx=Math.max(padX,Math.min(width-padX,x*width+n.dx)),ny=Math.max(padY,Math.min(height-padY,y*height+n.dy));
            n.button.style.transform='translate3d('+nx+'px,'+ny+'px,0) translate(-50%,-50%)';pts.set(id,[nx,ny]);busy=busy||(!n.drag&&(n.dx!==0||n.dy!==0));
        }
        for(const wire of wires){
            const a=pts.get(wire.from),b=pts.get(wire.to);if(!a||!b)continue;
            const mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2;
            const controls=wide?[mx,a[1],mx,b[1]]:[a[0],my,b[0],my];
            wire.path.setAttribute('d','M '+a.join(' ')+' C '+controls.join(' ')+' '+b.join(' '));
        }
        return busy;
    }
    function animate(){
        raf=0;if(disposed||!visible||document.hidden||!plane.isConnected)return;
        if(placeNodes(true))raf=requestAnimationFrame(animate);
    }
    function kick(){if(!disposed&&!raf&&visible&&!document.hidden)raf=requestAnimationFrame(animate);}
    function buildNode(data){
        const n={data,dx:0,dy:0,vx:0,vy:0,drag:false,moved:false};
        const title=el('b'),sub=el('small'),sym=symbol(data.kind),b=button(null,'mg-map-node',()=>{if(!n.moved)select(n.data.key);n.moved=false;});
        b.append(sym,el('span','',[title,sub]));motionLayer.append(b);Object.assign(n,{button:b,title,sub,sym});sizes.set(b,n);ro.observe(b);
        b.addEventListener('pointerdown',e=>{
            if(e.button!==0)return;
            n.drag=true;n.moved=false;n.vx=n.vy=0;
            n.sx=e.clientX-n.dx;n.sy=e.clientY-n.dy;
            b.setPointerCapture(e.pointerId);
        });
        b.addEventListener('pointermove',e=>{
            if(!n.drag)return;
            const xRange=Math.min(86,width*.2),yRange=Math.min(60,height*.19);
            n.dx=xRange*Math.tanh((e.clientX-n.sx)/xRange);
            n.dy=yRange*Math.tanh((e.clientY-n.sy)/yRange);
            if(Math.abs(n.dx)+Math.abs(n.dy)>4)n.moved=true;
            kick();
        });
        function release(){if(!n.drag)return;n.drag=false;if(n.moved)select(n.data.key);if(reduced())n.dx=n.dy=0;kick();}
        for(const ev of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(ev,release);
        return n;
    }
    function rebuild(){
        const data=specs(),keep=new Set(data.map(x=>x.key));
        for(const [id,n] of nodes)if(!keep.has(id)){ro.unobserve(n.button);n.button.remove();nodes.delete(id);}
        for(const d of data){
            let n=nodes.get(d.key);if(!n){n=buildNode(d);nodes.set(d.key,n);}
            if(n.data.kind!==d.kind){const s=symbol(d.kind);n.sym.replaceWith(s);n.sym=s;}
            n.data=d;n.title.textContent=d.label;n.sub.textContent=d.sub;n.button.title=d.label+' · '+d.info;n.button.setAttribute('aria-label',d.label+' · '+d.sub);n.button.dataset.speed=d.class;
        }
        const edges=data.filter(d=>d.key!=='up').map(d=>[d.key==='self'?'up':'self',d.key,d.key==='self'?data[0].class:d.class]);
        const sig=JSON.stringify(edges);
        if(svg.dataset.edges!==sig){
            svg.dataset.edges=sig;svg.replaceChildren();wires=edges.map(([from,to,key])=>{const path=document.createElementNS(NS,'path');path.dataset.speed=key;svg.append(path);return {from,to,path};});
        }
        plane.style.setProperty('--mg-map-cols',String(Math.max(2,data.length-2)));
        select(active);placeNodes(false);kick();
    }
    const sizes=new WeakMap();
    const ro=new ResizeObserver(entries=>{
        for(const e of entries){
            if(e.target===plane){width=e.contentRect.width;height=e.contentRect.height;
                if(width>0&&height>0)svg.setAttribute('viewBox','0 0 '+width+' '+height);}
            else{
                const n=sizes.get(e.target);
                if(n){
                    const size=e.borderBoxSize?.[0];
                    n.width=size?.inlineSize??e.target.offsetWidth;
                    n.height=size?.blockSize??e.target.offsetHeight;
                }
            }
        }
        if(visible){placeNodes(false);kick();}
    });ro.observe(plane);
    function visibility(){
        const awake=visible&&!document.hidden;
        motionLayer.classList.toggle('is-visible',awake);
        if(awake)rebuild();else{cancelAnimationFrame(raf);raf=0;}
    }
    const io=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;visibility();});io.observe(plane);
    document.addEventListener('visibilitychange',visibility);
    let signature='';
    return {box,update(s){
        snap=s;const w=s.networks.wan,l=s.networks.lan;
        const key=JSON.stringify([s.host,s.model,l.ip,w.device,w.ip,w.gateway,w.up,w.speed]);
        if(key!==signature){signature=key;if(visible&&!document.hidden)rebuild();}
    },setPorts(arr,selected){ports=arr;filter=selected||'';if(visible&&!document.hidden)rebuild();},
    destroy(){disposed=true;cancelAnimationFrame(raf);ro.disconnect();io.disconnect();document.removeEventListener('visibilitychange',visibility);}};
}
function rankLegend(key,rank){
    const value=String(rank);
    if(key.dataset.rank===value)return;
    key.dataset.rank=value;key.hidden=rank>=4;key.style.order=value;
}
function stacked(el,labels,colors,label){
    const root=el('div','mg-stackstat'),meter=el('div','mg-composition mg-live-meter'),legend=el('div','mg-composition-key');
    root.append(meter,legend);meter.setAttribute('role','img');
    const stripes=[],texts=[];
    labels.forEach((name,i)=>{
        const stripe=el('i'),dot=el('i'),text=el('span','','—');
        stripe.style.background=dot.style.background=colors[i];
        stripes.push(stripe);texts.push(text);meter.append(stripe);
        legend.append(el('span','',[dot,text]));
    });
    function set(values,describe){
        const ok=values.length===labels.length && values.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0);
        const total=ok?values.reduce((a,b)=>a+b,0):0, captions=[];
        const ordered=values.map((v,i)=>i).sort((a,b)=>(values[b]||0)-(values[a]||0)||a-b);
        let start=0;
        values.forEach((v,i)=>{
            const pc=total?100*v/total:null;
            const txt=labels[i]+' '+(pc===null?'—':pc.toFixed(1)+'%');
            if(texts[i].textContent!==txt)texts[i].textContent=txt;
            placeStripe(stripes[i],start,pc??0);start+=pc??0;
            stripes[i].title=texts[i].title=txt+(describe&&total?' · '+describe(v):'');
            rankLegend(texts[i].parentElement,ordered.indexOf(i));
            captions.push(txt);
        });
        meter.setAttribute('aria-label',label+' · '+captions.join('，'));
    }
    return {root,meter,legend,set};
}
function subscriptionTerm(days){
    if(days==='∞')return '长期有效';
    if(days==null||days===''||!Number.isFinite(Number(days)))return '';
    const n=Number(days);return n<0?'已到期':n===0?'今日到期':'剩余 '+n+' 天';
}
function quotaBytes(bytes){
    if(!Number.isFinite(bytes)||bytes<0)return '';
    if(bytes===0)return '0 B';
    for(const [unit,base] of [['TiB',1099511627776],['GiB',1073741824],['MiB',1048576],['KiB',1024]]){
        if(bytes>=base)return Number((bytes/base).toFixed(2))+' '+unit;
    }
    return bytes+' B';
}
function planBar(el){
    const root=el('div','mg-plan-stat'),meter=el('div','mg-composition mg-plan-meter'),remaining=el('i'),used=el('i'),left=el('span'),right=el('b');
    remaining.className='mg-plan-left';used.className='mg-plan-used';meter.append(remaining,used);meter.setAttribute('role','img');
    root.append(meter,el('div','mg-plan-label',[left,right]));
    function update(s){
        const known=Number.isFinite(s.remainingPercent),percent=known?Math.min(100,Math.max(0,s.remainingPercent)):0;
        meter.dataset.known=String(known);
        remaining.style.width=percent+'%';
        used.style.width=(known?100-percent:0)+'%';
        left.textContent=s.multiple?'多个用量来源 · 见下方':
            s.unlimited?'不限量':'剩余 '+(s.remaining||'待查询')+(s.total?' / '+s.total:'');
        right.textContent=known?percent.toFixed(1)+'%':'—';
        const caption=left.textContent+(known?' · '+right.textContent:'');
        meter.setAttribute('aria-label',caption);root.title=caption;
    }
    return {root,meter,update};
}

return baseclass.extend({stacked:stacked,planBar:planBar,quotaBytes,subscriptionTerm:subscriptionTerm,storage:storage,topology:topology,symbol:symbol,identify:identify,linkClass:linkClass});

