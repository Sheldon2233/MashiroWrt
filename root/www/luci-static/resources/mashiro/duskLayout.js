'use strict';
'require baseclass';
'require mashiro.sharedUi as kit';

const icon=kit.icon;
function nav({el,link,chip,button,show,health}) {
    const region=el('div','mg-ref mg-refnav'), shell=document.querySelector('#mainmenu');
    if(!shell) return {update(){},select(){},remove(){}};
    const model=el('div','brand-sub','ImmortalWrt');
    const brand=el('div','brand',[el('div','brand-orb',icon('canopy')),el('div','brand-text',[el('h1','','MashiroWrt'),model])]);
    region.append(brand);
    const items={}, tags={};
    function group(label,records){
        const g=el('div','nav-group',el('div','nav-label',label));region.append(g);
        for(const [key,name,i,route,badge,col] of records){
            const inner=el('span','nav-item-left',[icon(i),el('span','',name)]);
            const a=route?link(null,key==='native'?'native':route,'nav-item'):button(null,'nav-item',()=>show(key));
            const tag=badge?chip(badge,col):null;
            a.append(inner);if(tag)a.append(tag);
            g.append(a);items[key]=a;tags[key]=tag;
        }
    }
    group('工作台',[['overview','网络总览',0],['settings','常用配置',1]]);
    group('网络与代理',[['speed','网络测速','speed'],['topology','设备拓扑','topology'],
        ['clash','OpenClash',2,'clash','—','pink'],['network','网络接口',3,'network'],
        ['wifi','无线网络',4,'wifi','—','pink'],['firewall','防火墙与 NAT',5,'firewall']]);
    group('系统维护',[['memory','内存与存储','disk'],['logs','系统日志','terminal','logs'],['native','全部 LuCI 功能','external','overview']]);
    const p=el('b','','—'), m=el('span','oom-mini-fill'), f=el('span','','—');
    const footer=el('div','sidebar-footer',[el('div','oom-mini-head',[el('span','','内存水位'),p]),el('div','oom-mini-bar',m),el('div','oom-mini-meta',[f,el('span','','可用内存')])]);
    region.append(footer);shell.append(region);shell.style.removeProperty('display');
    return {
        update(s,used){
            const name=s.model||s.host||'ImmortalWrt';
            if(name!==model.textContent){model.textContent=model.title=name;}
            p.textContent=used.toFixed(1)+'%';m.style.width=used+'%';f.textContent=(s.ram.available/1073741824).toFixed(2)+' GiB';
            kit.setChip(tags.clash,s.clash.running?'运行中':'未运行',s.clash.running?'pos':'neutral');
            const radioOn=s.radios.some(r=>r.up);kit.setChip(tags.wifi,radioOn?'ON':'OFF',radioOn?'pos':'neutral');
            footer.classList.toggle('mg-caution',used>=health());},
        select(key){for(const [name,item] of Object.entries(items)){const active=name===key;item.classList.toggle('active',active);item.setAttribute('aria-current',active?'page':'false');}},
        remove(){region.remove();}
    };
}
function topology({el,card,chip}) {
    const box=card('旁路由链路拓扑',chip('WAN → 主路由 · LAN → PC','sky'));
    box.classList.add('mg-topology');
    const wrap=el('div','topo-diagram'), rows=[];
    for(const [i,label,mark] of [[3,'主路由（上游网关）','sky'],[0,'旁路由（本机）','mint'],[6,'当前管理终端','sakura']]){
        const info=el('div','node-sub'),badge=chip('—',mark==='sakura'?'pink':mark);
        const n=el('div','topo-node glass-tile',[el('div','topo-node-left',[el('span','node-icon '+mark,icon(i)),el('div','',[el('div','node-title',label),info])]),badge]);
        const connector=el('div','topo-link');rows.push({info,badge,connector});wrap.append(n);
        if(rows.length<3)wrap.append(connector);
    }
    const mem=el('span'),clock=chip('5 s','mint');
    box.append(wrap,el('div','oom-shield-bar',[mem,clock]));
    return {box,update(s,interval){
        const w=s.networks.wan,l=s.networks.lan, src=document.querySelector('meta[name="mashiro-client"]')?.content;
        rows[0].info.textContent=w.gateway||'暂无默认路由';rows[0].badge.textContent=w.up?'已连接':'未连接';
        rows[0].connector.textContent='⋮　WAN 上联  /  '+(w.device||'—')+(w.speed?' · '+w.speed+' Mbit/s':'');
        rows[1].info.textContent=s.host+' · LAN '+(l.ip||'—');rows[1].badge.textContent=s.model;
        rows[1].connector.textContent='⋮　LAN 下联  /  '+(l.device||'—');
        rows[2].info.textContent=src||'当前 LuCI 会话';rows[2].badge.textContent='管理终端';
        mem.textContent='可用内存 '+(s.ram.available/1073741824).toFixed(2)+' GiB';clock.textContent='采样 '+interval+' s';
    }};
}

function config({el,chip,button,link,card,field,live,cfg,allowed,preferences,savePrefs,apply,back,size,alertText}) {
    const page=el('div','mg-ref mg-config-page'), grid=el('div','config-grid');
    const edits=[], locals=[];
    function section(name,badge,col,icon,tone){
        const c=card(name,chip(badge,col),{icon,tone});c.classList.add('cfg-card');const fields=el('div','cfg-fields');c.append(fields);grid.append(c);return fields;
    }
    function readonly(name,value){const i=el('input','lg-input');i.readOnly=true;i.value=value||'—';return el('label','field-box',[el('span','field-label',name),i]);}
    function input(name,value,group,id,key,opts,validate){
        const i=opts?el('select','lg-select'):el('input','lg-input');
        if(opts)for(const [v,t] of opts){const opt=el('option','',t);opt.value=v;i.append(opt);}
        i.value=value??'';i.disabled=group!=='local'&&!allowed[group];
        const rec={i,group,id,key,original:String(value??''),validate,read:()=>i.value};
        (group==='local'?locals:edits).push(rec);
        if(opts){
            i.setAttribute('aria-label',name);
            return el('div','field-box',[el('span','field-label',name),kit.selectWrap(i,'mg-config-select')]);
        }
        return el('label','field-box',[el('span','field-label',name),i]);
    }
    function toggleLine(title,desc,initial,col,group,id,key,on,off,mark){
        const t=button(el('span','toggle-knob'),'glass-toggle '+col,()=>{
            t.setAttribute('aria-checked',String(t.getAttribute('aria-checked')!=='true')); t.classList.toggle('is-on',t.getAttribute('aria-checked')==='true');state();
        });
        t.setAttribute('role','switch');t.setAttribute('aria-label',title);t.setAttribute('aria-checked',String(initial));t.classList.toggle('is-on',initial);t.disabled=group!=='local'&&!allowed[group];
        const rec={i:t,group,id,key,original:initial?on:off,read:()=>t.getAttribute('aria-checked')==='true'?on:off,mark};
        (group==='local'?locals:edits).push(rec);
        return el('div','cfg-switch-row glass-tile',[el('div','',[el('div','cfg-sw-title',title),el('div','cfg-sw-desc',desc)]),t]);
    }
    function inlineRow(title,desc,action){return el('div','cfg-switch-row glass-tile',[el('div','',[el('div','cfg-sw-title',title),el('div','cfg-sw-desc',desc)]),action]);}
    function threshold(label,key,min,max,step,unit){
        const slider=el('input','mg-range');slider.type='range';slider.min=min;slider.max=max;slider.step=step;slider.value=preferences[key];
        slider.setAttribute('aria-label',label);const value=el('output','');
        const paint=()=>{value.textContent=slider.value+unit;slider.style.setProperty('--range-pos',100*(+slider.value-min)/(max-min)+'%');};
        slider.addEventListener('input',paint);paint();
        locals.push({i:slider,group:'local',id:'',key,original:slider.value,read:()=>slider.value,paint});
        return el('div','glass-tile mg-range-row',[el('div','slider-head',[el('span','',label),value]),slider]);
    }
    const net=section('旁路由接口配置','WAN / LAN','sky','port','info');
    net.append(el('div','cfg-row-2col',[readonly('WAN 上游网关',live.networks.wan.gateway),readonly('LAN 本机地址',(live.networks.lan.ip||'—')+' / '+(live.networks.lan.mask??'—'))]));
    if(cfg.dhcp)net.append(el('div','cfg-row-2col',[readonly('上游 DNS',(live.networks.wan.dns||[]).slice(0,2).join(' · ')),input('LAN DHCP 租约',cfg.dhcp.lease,'dhcp',cfg.dhcp.id,'leasetime',null,v=>/^(?:[1-9][0-9]{0,5}[smhdw]|infinite)$/.test(v)||'租约格式示例：12h、30m。')]));
    if(cfg.system)net.append(input('设备主机名',cfg.system.hostname,'system',cfg.system.id,'hostname',null,v=>/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(v)||'主机名请使用字母、数字和连字符。'));
    net.append(inlineRow('网络与防火墙','接口、DHCP 和转发策略',link('接口设置 ↗','network','quick-chip')));
    const oc=section('OpenClash 核心与配置',live.clash.running?'运行中':'未运行',live.clash.running?'mint':'neutral','globe','violet');
    const levels=[['0','沿用配置文件'],['error','Error'],['warning','Warning'],['info','Info'],['debug','Debug'],['silent','Silent']];
    const log=cfg.oc?.log;
    if(log!=null && !levels.some(v=>v[0]===log))levels.push([log,log]);
    oc.append(el('div','cfg-row-2col',[readonly('运行模式',cfg.oc?.mode||'—'),log!=null?input('内核日志级别',log,'openclash','config','log_level',levels):readonly('内核日志级别','沿用配置文件')]));
    oc.append(inlineRow('Mihomo 内核',live.clash.installed?'内核文件已安装':'尚未检测到内核文件',link('内核设置 ↗','ocSettings','quick-chip')),
        inlineRow('配置与订阅','节点、策略组与订阅更新',link('配置订阅 ↗','ocSub','quick-chip')),
        threshold('核心 RSS 提醒水位','ocWarn',64,512,16,' MiB'));
    const wifi=section('无线 Wi-Fi 快速配置','双频控制','sky',kit.icon(4),'info');
    for(const r of [...live.radios].sort((a,b)=>b.band.localeCompare(a.band))){
        const bandName=({'2g':'2.4 GHz','5g':'5 GHz','6g':'6 GHz'})[r.band]||r.band;
        for(const ap of r.aps)wifi.append(el('div','cfg-row-2col',[input(bandName+' SSID 名称',ap.ssid,'wireless',ap.id,'ssid',null,v=>v && !/[\u0000-\u001f\u007f]/.test(v) && new TextEncoder().encode(v).length<=32 || 'SSID 需要 1–32 个 UTF-8 字节。'),readonly('信道',r.channel==='auto'?'自动':r.channel)]));
        wifi.append(toggleLine('启用 '+bandName+' 无线','关闭将断开此频段的无线终端',r.enabled,r.band==='5g'?'sakura':'sky','wireless',r.id,'disabled','0','1','radio'));
    }
    const memory=section('全局 RAM 与采样保护','内存水位','mint','memory','pos');
    memory.append(el('div','cfg-row-2col',[readonly('当前可用内存',size(live.ram.available)),readonly('系统交换空间',live.ram.swapTotal?size(live.ram.swapTotal):'未启用')]));
    memory.append(el('div','cfg-row-2col',[input('看板刷新间隔',preferences.interval,'local','','interval', [['3','3 秒'],['5','5 秒'],['10','10 秒']]),readonly('低内存采样间隔','15 秒 / 30 秒')]));
    memory.append(inlineRow('后台标签页暂停','浏览器只保留最近 60 个采样点',chip('已启用','mint')),
        toggleLine('精简界面动效','降低浏览器端动画开销',preferences.still==='1','mint','local','','still','1','0'),
        threshold('全局 RAM 使用率预警线','warn',60,95,1,'%'));
    const status=el('span','dock-info','当前没有待保存的更改');
    const reset=button('重置更改','lg-btn primary-sakura',()=>{for(const r of [...edits,...locals]){
        if(r.i.getAttribute('role')==='switch'){const yes=r.key==='disabled'?r.original==='0':r.original==='1';r.i.setAttribute('aria-checked',String(yes));r.i.classList.toggle('is-on',yes);}
        else if(r.i.tagName==='SELECT')kit.setSelect(r.i,r.original);
        else {r.i.value=r.original;r.paint?.();}
    }state();});
    const save=button('保存应用','lg-btn primary-mint',async()=>{
        const all=edits.filter(r=>r.read()!==r.original);
        for(const r of all){const valid=r.validate?r.validate(r.read()):true;if(valid!==true){alertText(valid||'请检查输入。');r.i.focus();return;}}
        const local=locals.filter(r=>r.read()!==r.original);
        save.disabled=true;
        try {
            if(all.length){const done=await apply(all.map(r=>({...r,value:r.read()})));if(!done)return;}
            if(local.length){const next={...preferences};for(const r of local)next[r.key]=r.read();savePrefs(next);for(const r of local)r.original=r.read();}
            if(!all.length)status.textContent='本浏览器偏好已保存';
        }finally{state();}
    });
    function state(){
        const n=[...edits,...locals].filter(r=>r.read()!==r.original).length;
        save.disabled=!n;reset.disabled=!n;status.textContent=n?'有 '+n+' 项待应用更改':'当前没有待保存的更改';
    }
    grid.addEventListener('input',state);grid.addEventListener('change',state);
    reset.dataset.variant='ghost';save.dataset.variant='primary';save.dataset.size='large';
    const dock=el('div','action-dock mg-glass',[status,el('div','dock-actions',[button('返回仪表盘','lg-btn',back),reset,save])]);
    page.append(grid,dock);state();return page;
}

function appearanceMenu(actions){
    const root=actions?.querySelector('#argon-appearance');
    if(!root)return ()=>{};
    let panel=null,trigger=null,changes=null,frame=0,listening=false;
    const observer=new MutationObserver(bind);
    function place(){
        if(!panel?.matches(':popover-open'))return;
        const a=trigger.getBoundingClientRect(),v=window.visualViewport;
        const vx=v?.offsetLeft||0,vy=v?.offsetTop||0,w=v?.width||innerWidth,h=v?.height||innerHeight;
        const pad=8,gap=6,bottom=vy+h-pad,top=vy+pad;
        panel.style.setProperty('--mg-menu-width',Math.min(192,w-2*pad)+'px');
        panel.style.setProperty('--mg-menu-max',Math.max(32,h-2*pad)+'px');
        const r=panel.getBoundingClientRect(),inSide=!!trigger.closest('.mg-nav-tools');
        const above=a.top-gap-top,below=bottom-a.bottom-gap;
        const up=inSide?(above>=r.height||above>below):(below<r.height&&above>below);
        const x=Math.max(vx+pad,Math.min(vx+w-pad-r.width,inSide?a.left:a.right-r.width));
        const y=Math.max(top,Math.min(bottom-r.height,up?a.top-gap-r.height:a.bottom+gap));
        panel.style.setProperty('--mg-menu-left',Math.round(x)+'px');panel.style.setProperty('--mg-menu-top',Math.round(y)+'px');
    }
    function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;place();});}
    function listen(on){
        if(on===listening)return;listening=on;
        const fn=on?'addEventListener':'removeEventListener';
        window[fn]('resize',schedule);document[fn]('scroll',schedule,true);
        window.visualViewport?.[fn]('scroll',schedule);window.visualViewport?.[fn]('resize',schedule);
    }
    function sync(){
        if(!panel||typeof panel.showPopover!=='function'||!panel.isConnected)return;
        if(panel.hidden){
            if(panel.matches(':popover-open'))panel.hidePopover();
            listen(false);return;
        }
        if(!panel.matches(':popover-open'))panel.showPopover();
        place();listen(true);
        if(document.activeElement===trigger||document.activeElement===document.body){
            panel.querySelector('input:checked:not(:disabled)')?.focus({preventScroll:true});
        }
    }
    let caption=null,arrow=null,indicator=null;
    function bind(){
        const f=root.querySelector('#argon-appearance-options'),b=root.querySelector('.argon-appearance-trigger');
        if(!f||!b||f===panel)return;
        changes?.disconnect();panel=f;trigger=b;caption=kit.el('span','mg-appearance-label','主题外观');arrow=kit.chevron();
        const ns='http://www.w3.org/2000/svg';indicator=document.createElementNS(ns,'svg');
        indicator.classList.add('mg-appearance-icon');indicator.setAttribute('viewBox','0 0 24 24');indicator.setAttribute('aria-hidden','true');
        const shapes={normal:'M3 4h18v13H3z M12 17v4m-5 0h10',light:'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',dark:'M19.7 15.2A8.6 8.6 0 0 1 9 4a8.5 8.5 0 1 0 10.7 11.2Z'};
        for(const [mode,path] of Object.entries(shapes)){const s=document.createElementNS(ns,'path');s.dataset.mode=mode;s.setAttribute('d',path);indicator.append(s);}
        b.append(indicator,caption,arrow);f.classList.add('mg-appearance-popup');
        if(typeof f.showPopover==='function'){
            f.setAttribute('popover','manual');changes=new MutationObserver(sync);
            changes.observe(f,{attributes:true,attributeFilter:['hidden']});sync();
        }
    }
    observer.observe(root,{childList:true});bind();
    return ()=>{
        observer.disconnect();changes?.disconnect();listen(false);cancelAnimationFrame(frame);
        if(panel){if(typeof panel.hidePopover==='function'&&panel.matches(':popover-open'))panel.hidePopover();panel.removeAttribute('popover');panel.classList.remove('mg-appearance-popup');}
        caption?.remove();arrow?.remove();indicator?.remove();
    };
}
function metricMorph(row, wireless, pane) {
    const motionPref=matchMedia('(prefers-reduced-motion: reduce)');
    const cards=Array.from(row.querySelectorAll(':scope > .mg-metric'),card=>{
        const parts={icon:'.mw-card-icon',title:'.mw-card-title',reading:'.mw-card-value',
            badge:'.mw-card-extra',rail:'.mg-card-rail',sub:'.mw-card-sub',foot:'.mg-metricfoot'};
        const found={};
        for(const [name,selector] of Object.entries(parts)){
            const element=card.querySelector(selector);
            if(element){element.dataset.foldPart=name;found[name]=element;}
        }
        return {card,parts:found};
    });
    const clamp=n=>Math.max(0,Math.min(1,n));
    function ease(t,start=0,end=1){
        const x=clamp((t-start)/(end-start));
        return x*x*x*(x*(6*x-15)+10);
    }
    const px=n=>n.toFixed(3)+'px';
    let active=false,dead=false,dirty=true,frame=0,lastTime=0,progress=0,start=0,travel=160;
    let rendered=-1,animating=false,paneTop=0,pinTop=0,compactBlock=0,paneWidth=0;
    const measured=new Map();
    // The GL masks use the same resolved layout as the four real hit targets.
    // Sampling each animated DOM rectangle would force style resolution at 240 Hz.
    row.mashiroCardRect=(card,scroll)=>{
        const g=measured.get(card);if(!g||dirty||!active)return null;
        const t=ease(progress),y=paneTop+Math.max(pinTop,start-scroll)+g.y+g.shift*t;
        return {x:g.x,y,width:g.w,height:g.h+g.dh*t};
    };
    function markAnimating(on){
        if(on===animating)return;
        animating=on;row.toggleAttribute('data-fold-active',on);
    }
    function clearPose(){
        for(const {card,parts} of cards){
            card.style.removeProperty('transform');
            card.style.removeProperty('height');
            for(const node of Object.values(parts)){
                node.style.removeProperty('transform');
                node.style.removeProperty('opacity');
            }
        }
    }
    function fitViewport(height){
        const room=Math.max(32,height-Math.min(56,height*.08));
        pinTop=Math.min(0,room-compactBlock);
        row.style.setProperty('--fold-pin',px(pinTop));
        pane.style.setProperty('--fold-scroll-inset',px(Math.min(compactBlock,room)+(height-compactBlock>=100?20:8)));
    }
    function readGeometry(){
        if(row.hasAttribute('data-fold'))clearPose();
        row.removeAttribute('data-fold');
        const reference=wireless.getBoundingClientRect();
        if(reference.height<=0||!pane.clientHeight)return false;
        const origin=row.parentElement.getBoundingClientRect().top,fullHeight=row.getBoundingClientRect().height;
        start=origin-pane.getBoundingClientRect().top+pane.scrollTop;
        // All geometry reads precede the writes. Every coordinate is relative to
        // the original card, so neither the sidebar nor its breakpoints are approximated.
        const snapshots=cards.map(({card,parts})=>{
            const rect=card.getBoundingClientRect(),boxes={};
            for(const [name,node] of Object.entries(parts)){
                const r=node.getBoundingClientRect();
                boxes[name]={node,x:r.left-rect.left,y:r.top-rect.top,w:r.width,h:r.height,
                    font:parseFloat(getComputedStyle(node).fontSize)};
            }
            return {card,rect,boxes};
        });
        const rows=[...new Set(snapshots.map(s=>Math.round(s.rect.top)))];
        // A phone's radios wrap to multiple lines. Keep the folded pair of
        // rows short enough for the content underneath to remain usable.
        const h=rows.length>1?Math.min(66,reference.height):reference.height;
        compactBlock=rows.length*h+(rows.length-1)*16;
        travel=Math.max(112,Math.min(420,fullHeight-compactBlock+38));
        paneTop=pane.getBoundingClientRect().top;paneWidth=pane.clientWidth;
        fitViewport(pane.clientHeight);
        // The page travels through the original row height. The next section
        // doesn't jump when a wheel gesture or a shortcut collapses the cards.
        row.parentElement.style.setProperty('--fold-flow-height',px(fullHeight));
        for(const {card,rect,boxes} of snapshots){
            const line=rows.indexOf(Math.round(rect.top))+1;
            const relativeY=rect.top-snapshots[0].rect.top,shift=(line-1)*(h+16)-relativeY;
            measured.set(card,{x:rect.x,y:relativeY,w:rect.width,h:rect.height,dh:h-rect.height,shift,boxes});
            const inset=Math.min(18,Math.max(12,rect.width*.052));
            const narrow=rect.width<225, iconSize=narrow?21:30, copyX=inset+iconSize+(narrow?6:10);
            const textSize=card.dataset.metric==='clash'?(narrow?14:18):(narrow?17:21);
            const textScale=textSize/boxes.reading.font, titleScale=12/boxes.title.font;
            const titleH=boxes.title.font*1.35*titleScale, valueH=textSize*(card.dataset.metric==='clash'?1.25:1.08);
            const railY=h-Math.min(18,Math.max(10,h*.14))-5;
            const top=Math.max(6,(railY-(titleH+valueH+2))/2);
            const badge=boxes.badge;
            const badgeScale=badge?.h?Math.min(1,18/badge.h):1;
            const badgeWidth=(badge?.w||0)*badgeScale;
            card.style.setProperty('--fold-open-h',px(rect.height));
            card.style.setProperty('--fold-dh',px(h-rect.height));
            function place(b,x,y,scale=1,finalWidth=b.w*scale){
                const s=b.node.style;
                b.dx=x-b.x;b.dy=y-b.y;b.ds=scale-1;b.widthRatio=b.w?finalWidth/b.w-1:0;
                s.setProperty('--part-x',px(b.x));
                s.setProperty('--part-w',px(b.w));s.setProperty('--part-dw',px(finalWidth/scale-b.w));
            }
            place(boxes.icon,inset,top+(titleH+valueH+2-iconSize)/2,iconSize/boxes.icon.w);
            place(boxes.title,copyX,top,titleScale,Math.max(38,rect.width-inset-copyX-(badgeWidth?badgeWidth+8:0)));
            place(boxes.reading,copyX,top+titleH+2,textScale,rect.width-inset-copyX);
            if(badge&&badge.w){
                const openRight=rect.width-badge.x-badge.w;
                place(badge,rect.width-inset-badgeWidth,Math.max(4,top-2),badgeScale);
                badge.node.style.setProperty('--part-right',px(openRight));
                badge.dx=openRight-inset;
            }
            place(boxes.rail,inset,railY,1,rect.width-inset*2);
            place(boxes.sub,boxes.sub.x,boxes.sub.y-8);
            place(boxes.foot,boxes.foot.x,railY+10);
        }
        rendered=-1;dirty=false;
        return true;
    }
    function transform(node,x,y,sx,sy){
        node.style.setProperty('transform','matrix('+sx.toFixed(5)+',0,0,'+sy.toFixed(5)+','+x.toFixed(3)+','+y.toFixed(3)+')','important');
    }
    function draw(p){
        if(rendered===p)return;
        rendered=p;
        if(p===0){
            if(row.hasAttribute('data-fold'))clearPose();
            row.removeAttribute('data-fold');
        }else{
            const shape=ease(p),icon=ease(p,0,.82),title=ease(p,.015,.85),rail=ease(p,.07,.97);
            const phases={icon,title,badge:title,reading:ease(p,.045,.95),rail,sub:ease(p,0,.48),foot:rail};
            const fade=1-ease(p,.015,.45),footFade=1-ease(p,.08,.70),arc=Math.sin(Math.PI*icon);
            const state=p===1?'compact':'moving';
            if(row.dataset.fold!==state)row.dataset.fold=state;
            // Transform only the elements that move. Inherited per-frame CSS
            // variables would invalidate text, legends and buttons in all four trees.
            for(const [card,g] of measured){
                card.style.removeProperty('transform');
                if(p===1)card.style.removeProperty('height');
                else card.style.setProperty('height',(g.h+g.dh*shape).toFixed(2)+'px','important');
                for(const name in g.boxes){
                    const b=g.boxes[name],t=phases[name];
                    if(b.ds===undefined)continue;
                    let sx=1+b.ds*t,vertical=sx,y=b.y+b.dy*t;
                    if(name==='icon'){sx+=.022*arc;vertical-=.028*arc;y-=2.5*arc;}
                    else if(name==='rail'){sx=1+b.widthRatio*t;vertical=1-t/6;}
                    else if(name==='sub'||name==='foot')b.node.style.opacity=String(name==='foot'?footFade:fade);
                    transform(b.node,b.dx*t,y,sx,vertical);
                }
            }
        }
    }
    function tick(now){
        frame=0;
        if(!active||dead||document.hidden||!row.isConnected)return;
        if(pane.scrollTop<=0&&!progress){lastTime=0;draw(0);return;}
        if(dirty&&!readGeometry())return;
        const target=pane.scrollTop<=0?0:clamp((pane.scrollTop-start)/travel);
        const still=motionPref.matches||document.documentElement.classList.contains('mg-still');
        if(still){
            progress=target>=.5?1:0;
        }else{
            const dt=lastTime?Math.min(140,now-lastTime):16.67;
            progress+=(target-progress)*(1-Math.exp(-dt/42));
            if(Math.abs(target-progress)<.0015)progress=target;
        }
        draw(progress);
        markAnimating(progress!==target&&!still);
        if(animating){lastTime=now;frame=requestAnimationFrame(tick);}
        else lastTime=0;
    }
    function schedule(){if(active&&!dead&&!frame&&!document.hidden)frame=requestAnimationFrame(tick);}
    function visibility(){
        if(document.hidden){cancelAnimationFrame(frame);frame=lastTime=0;markAnimating(false);}
        else schedule();
    }
    function resize(){dirty=true;schedule();}
    function scroll(){
        // Once fully expanded, the next gesture captures the current text, for
        // example a new proxy name or a legend that has wrapped since opening.
        if(!progress&&pane.scrollTop>start)dirty=true;
        if(!dirty&&((progress===1&&pane.scrollTop>=start+travel)||(!progress&&pane.scrollTop<=start)))return;
        schedule();
    }
    const size=new ResizeObserver(entries=>{
        if(!dirty&&compactBlock&&entries.every(e=>e.target===pane)&&pane.clientWidth===paneWidth){
            paneTop=pane.getBoundingClientRect().top;fitViewport(pane.clientHeight);
        }else resize();
    });
    size.observe(pane,{box:'border-box'});size.observe(wireless,{box:'border-box'});
    pane.addEventListener('scroll',scroll,{passive:true});
    motionPref.addEventListener('change',schedule);
    document.addEventListener('visibilitychange',visibility);
    document.fonts?.addEventListener('loadingdone',resize);
    return {
        enable(on){
            if(active===on)return;
            active=on;pane.classList.toggle('mg-scroll-metrics',on);
            if(on)resize();
            else{cancelAnimationFrame(frame);frame=0;lastTime=0;progress=0;markAnimating(false);draw(0);pane.style.removeProperty('--fold-scroll-inset');}
        },
        prepareJump(){
            if(active&&row.isConnected&&(dirty||!progress)&&readGeometry())draw(progress);
        },
        dispose(){
            dead=true;active=false;cancelAnimationFrame(frame);markAnimating(false);size.disconnect();
            pane.removeEventListener('scroll',scroll);motionPref.removeEventListener('change',schedule);
            document.removeEventListener('visibilitychange',visibility);document.fonts?.removeEventListener('loadingdone',resize);
            pane.classList.remove('mg-scroll-metrics');pane.style.removeProperty('--fold-scroll-inset');
            delete row.mashiroCardRect;measured.clear();
        }
    };
}
return baseclass.extend({nav,topology,config,appearanceMenu,metricMorph});

