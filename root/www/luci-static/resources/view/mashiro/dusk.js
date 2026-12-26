'use strict';
'require view';
'require rpc';
'require ui';
'require request';
'require mashiro.duskChart as plot';
'require mashiro.sharedUi as kit';
'require mashiro.telemetry as telemetry';
'require mashiro.hardware as hardware';
'require mashiro.proxyDesk as proxyDesk';
'require mashiro.measurements as measurements';
'require mashiro.duskLayout as skin';

const sample = rpc.declare({object:'mashiro.dashboard',method:'snapshot',reject:true});
const readSettings = rpc.declare({object:'mashiro.dashboard',method:'settings',reject:true});
const canWrite = rpc.declare({object:'session',method:'access',params:['scope','object','function'],expect:{access:false}});
const pending = rpc.declare({object:'uci',method:'changes',expect:{changes:{}},reject:true});
const setOptions = rpc.declare({object:'uci',method:'set',params:['config','section','values'],reject:true});
const getOption = rpc.declare({object:'uci',method:'get',params:['config','section','option'],reject:true});
const routes = {
    network:['admin','network','network'], wifi:['admin','network','wireless'], dhcp:['admin','network','dhcp'],
    clash:['admin','services','openclash'], system:['admin','system','system'], firewall:['admin','network','firewall'],
    overview:['admin','status','overview'], traffic:['admin','status','realtime','bandwidth'], theme:['admin','system','argon-config'],
    logs:['admin','status','logs'], ocSettings:['admin','services','openclash','settings'], ocSub:['admin','services','openclash','config-subscribe'], ocFiles:['admin','services','openclash','config'], ocLog:['admin','services','openclash','log']
};
const cap=(n,min,max)=>Math.max(min,Math.min(max,n));
const num=n=>typeof n==='number' && Number.isFinite(n);
const percent=(a,b)=>num(a)&&num(b)&&b>0 ? cap(100*a/b,0,100) : null;
const pct=n=>num(n)?n.toFixed(1)+'%':'—';
function size(n) {
    if(!num(n))return '—';
    if(n>=1073741824)return (n/1073741824).toFixed(2)+' GiB';
    if(n>=1048576)return (n/1048576).toFixed(1)+' MiB';
    return (n/1024).toFixed(0)+' KiB';
}
function duration(n) {
    if(!num(n))return '—';
    return (n>=86400?Math.floor(n/86400)+' 天 ':'')+Math.floor(n%86400/3600)+' 小时 '+Math.floor(n%3600/60)+' 分';
}
const {el,button,chip,card,glyph}=kit;
function link(label,route,cls) {
    const a=el('a',cls,label);
    if(a.matches('.mg-action,.quick-chip')){a.classList.add('mw-button');a.dataset.size='small';a.dataset.variant=a.classList.contains('quick-chip')?'tonal':'ghost';}
    a.href=route==='native'?L.url.apply(L,routes.overview)+'?mashiro_native=1':'#app/'+route;
    return a;
}
function rows(root,list) {
    const dl=el('dl','mg-data'), out={};
    for(const [key,name] of list){
        const v=el('dd','','—');out[key]=v;dl.append(el('div','mg-pair',[el('dt','',name),v]));
    }
    root.append(dl); return out;
}
function assign(elm,v) {const str=v==null?'—':String(v); if(elm.textContent!==str)elm.textContent=str;}
function bar(t) {
    const d=el('span','mg-bar',el('i'));d.style.setProperty('--tone',t);d.setAttribute('aria-hidden','true');return d;
}
function setFill(d,v) {d.style.setProperty('--pct',cap(num(v)?v:0,0,100)+'%');}
function apName(r) {return r.aps?.[0]?.ssid || '未配置接入点';}
function band(r) {return ({'2g':'2.4 GHz','5g':'5 GHz','6g':'6 GHz'})[r.band]||r.band;}
function compute(s,old,interval) {
    const dt=s.uptime-(old?.uptime??s.uptime), valid=old && old.boot===s.boot && dt>0 && dt<=Math.max(12,interval*2.3);
    const ticks=valid?s.cpu.total-old.cpu.total:0;
    function rate(n,k) {
        const a=s.networks[n], b=old?.networks[n];
        return valid && a?.up && b?.up && a.device===b.device && num(a[k]) && num(b[k]) && a[k]>=b[k] ? 8*(a[k]-b[k])/dt : null;
    }
    return {
        time:Date.now(), gap:!valid, cpu:ticks>0?percent(ticks-(s.cpu.idle-old.cpu.idle),ticks):null,
        ram:percent(s.ram.total-s.ram.available,s.ram.total), disk:percent(s.volumes['/overlay']?.used,s.volumes['/overlay']?.size),
        down:rate('wan','rx'),up:rate('wan','tx'),lanIn:rate('lan','rx'),lanOut:rate('lan','tx'),
        ocMem:s.clash.running&&num(s.clash.rss)?s.clash.rss/1048576:null,
        ocCpu:ticks>0&&s.clash.running&&old.clash.instance===s.clash.instance?percent(s.clash.ticks-old.clash.ticks,ticks):null
    };
}
function alertText(message) {ui.addNotification(null,el('p','',message),'warning');}

return view.extend({
    handleSave:null,handleSaveApply:null,handleReset:null,
    load:function() {
        // Let the two fonts used on the first screen arrive alongside the
        // dashboard data. The extended character set stays demand-loaded.
        if(document.fonts){
            document.fonts.load('600 14px Inter','0123456789').catch(()=>{});
            document.fonts.load('500 14px "Mashiro Interface Han"','内存').catch(()=>{});
        }
        return Promise.all([sample(),readSettings(),Promise.all(['wireless','system','dhcp','openclash'].map(c=>canWrite('uci',c,'write'))),
            canWrite('ubus','mashiro.measure','start_wan'),canWrite('ubus','mashiro.measure','start_nodes'),
            canWrite('ubus','mashiro.game','set_game')]);
    },
    render:function(data){
        const [initial,settings,grants,wanGranted,probeGranted,gameGranted]=data;
        const allowed={wireless:grants[0],system:grants[1],dhcp:grants[2],openclash:grants[3]};
        let preferences={interval:'3',warn:'80',ocWarn:'128',still:'0'};
        try {
            const saved=JSON.parse(localStorage.getItem('mashiro.display')||'{}');
            if(['3','5','10'].includes(saved.interval))preferences.interval=saved.interval;
            if(Number.isInteger(+saved.warn)&&+saved.warn>=60&&+saved.warn<=95)preferences.warn=String(+saved.warn);
            if(Number.isInteger(+saved.ocWarn)&&+saved.ocWarn>=64&&+saved.ocWarn<=512)preferences.ocWarn=String(+saved.ocWarn);
            if(saved.still==='1')preferences.still='1';
        }catch(e){}
        function savePrefs(next){preferences=next;try{localStorage.setItem('mashiro.display',JSON.stringify(next));}catch(e){}document.documentElement.classList.toggle('mg-still',next.still==='1');}
        function intervalOf(s){const used=percent(s.ram.total-s.ram.available,s.ram.total);return used>=95?30:used>=Number(preferences.warn)?15:Number(preferences.interval);}
        const root=el('div','mg-ui mg-ref mg-grid');
        const notice=el('div','mg-notice');notice.hidden=true; notice.setAttribute('role','status'); root.append(notice);
        const front=el('div','mg-grid mg-overview'), prefs=el('div','mg-grid'),workspace=el('section','mg-workspace');workspace.hidden=true;root.append(front,prefs,workspace);
        for(const id of ['mashiro-assets','mashiro-canopy']){
            const sheet=document.getElementById(id);if(sheet)sheet.disabled=false;
        }
        try{if(self===top)sessionStorage.removeItem('mashiro.native');}catch(e){}
        let live=initial, cfg=settings, history=[], point;
        let timer=0,frame=0,running=false,disposed=false,settingsTab=false,editing=false,failures=0;
        const cleanups=[];
        function listen(target,event,fn,opts) {
            target.addEventListener(event,fn,opts);cleanups.push(()=>target.removeEventListener(event,fn,opts));
        }
        root.setAttribute('role','region');
        function utility(label,art,action){
            const b=button(art,'mg-utility',action);
            b.setAttribute('aria-label',label);b.title=label;
            return b;
        }
        const refresh=utility('刷新状态',kit.refreshIcon(),()=>{
            const frame=workspace.querySelector('iframe');
            if(frame)frame.contentWindow.location.reload();
            else refreshNow();
        });
        refresh.classList.add('mg-refresh');
        const full=utility('全屏显示',kit.icon('expand'),async()=>{
            try{
                if(document.fullscreenElement)await document.exitFullscreen();
                else await document.documentElement.requestFullscreen();
            }catch(e){alertText('当前浏览器无法切换全屏');}
        });
        full.hidden=!document.fullscreenEnabled;
        listen(document,'fullscreenchange',()=>{
            const expanded=!!document.fullscreenElement;
            full.replaceChildren(kit.icon(expanded?'collapse':'expand'));
            full.title=expanded?'退出全屏':'全屏显示';
            full.setAttribute('aria-label',full.title);
        });
        const nativeHeader=document.querySelector('.main-right > header');
        const appearance=skin.appearanceMenu(nativeHeader?.querySelector('#argon-appearance'));
        cleanups.push(appearance.dispose);
        const toolsDock=el('div','mg-floating-tools',[appearance.button,refresh,full]);
        toolsDock.setAttribute('role','group');
        toolsDock.setAttribute('aria-label','外观与页面工具');
        const drawer=utility('打开导航',kit.icon('menu'),()=>nativeHeader?.querySelector('.showSide')?.click());
        drawer.classList.add('mg-drawer');
        drawer.setAttribute('aria-controls','mainmenu');
        const pageName=el('span','mg-view-label','网络总览');
        const crumbs=el('div','mg-view-path',[kit.icon('canopy'),el('strong','','MashiroWrt'),pageName]);
        const uplink=el('span','mg-uplink'),updated=el('span','mg-sample-time');
        toolsDock.prepend(drawer,crumbs,uplink,updated);
        toolsDock.append(appearance.menu);
        const shortcuts=el('nav','mg-mobile-shortcuts');
        shortcuts.setAttribute('aria-label','常用功能');
        const targets=[['speed','网络测速','speed'],['topology','设备拓扑','topology'],
            ['wireless','无线控制',4],['nodes','代理控制','globe']];
        for(const [key,label,art] of targets){
            const shortcut=button(null,'mg-shortcut',()=>{
                if(location.hash==='#'+key)changeTab();
                else location.hash=key;
            });
            shortcut.append(kit.icon(art),el('span','',label));
            shortcut.dataset.target=key;
            shortcuts.append(shortcut);
        }
        document.body.append(toolsDock,shortcuts);
        document.body.classList.add('mg-hub');
        document.documentElement.classList.toggle('mg-still',preferences.still==='1');
        const sidebar=skin.nav({el,link,chip,button,health:()=>+preferences.warn,show:k=>{
            const target=k==='memory'?'storage':k;
            if(location.hash==='#'+target)changeTab();
            else location.hash=target;
            const native=document.querySelector('.main-left.active');if(native&&innerWidth<1024)document.querySelector('header .showSide')?.click();
        }});
        const nav=document.querySelector('#mainmenu .mg-refnav');
        // Preserve LuCI's unsaved-change actions even with the native header hidden.
        const indicators=nativeHeader?.querySelector('#indicators');
        const previousParent=indicators?.parentElement;
        if(nav && indicators){
            nav.insertBefore(indicators,nav.querySelector('.sidebar-footer'));
            cleanups.push(()=>previousParent.prepend(indicators));
        }
        const stage=el('div','mg-screen'),belowCards=el('div','mg-grid mg-below-cards',stage);front.append(belowCards);
        const metricRow=el('div','mg-grid mg-metrics'), metrics={};
        const cardSpecs=[['cpu','CPU','cpu','info'],['ram','内存','memory','pos'],['disk','存储','disk','violet'],['clash','OpenClash','bolt','warn']];
        for(const [key,label,icon,color] of cardSpecs){
            const tag=chip('—','neutral'),sub=el('span');
            const d=card(label,key==='disk'?null:tag,{icon,tone:color,subtitle:sub,interactive:true});
            d.classList.add('mg-metric');d.dataset.metric=key;d.style.setProperty('--tone','var(--mw-'+color+')');
            d.tabIndex=0;d.setAttribute('role','button');
            d.setAttribute('aria-label',key==='disk'?'查看 eMMC 各分区容量与比例':key==='clash'?'打开 OpenClash 控制台':'查看'+label+'趋势');
            let longPress=false;
            d.addEventListener('click',event=>{
                if(longPress && event.detail){
                    // Touch release can light-dismiss an auto popover immediately
                    // before dispatching the synthetic click on its trigger.
                    longPress=false;
                    event.preventDefault();
                    proxy.quickModes(d);
                    return;
                }
                if(key==='clash' && (event.shiftKey||event.target.closest('.mw-card-sub')) && proxy.quickModes(d))return;
                chooseMode(key);
            });
            if(key==='clash'){
                d.title='点击模式文字、右键或长按快速切换 · 点击卡片进入控制台';
                d.setAttribute('aria-description','按向下键快速切换策略与接管方式');
                let holdTimer=0;
                const cancelHold=()=>clearTimeout(holdTimer);
                d.addEventListener('pointerdown',event=>{
                    cancelHold();
                    longPress=false;
                    if(event.isPrimary && event.pointerType==='touch'){
                        holdTimer=setTimeout(()=>{longPress=proxy.quickModes(d);},460);
                    }
                });
                for(const type of ['pointerup','pointerleave','pointercancel'])d.addEventListener(type,cancelHold);
                cleanups.push(cancelHold);
                d.addEventListener('contextmenu',event=>{
                    cancelHold();
                    if(proxy.quickModes(d)){
                        event.preventDefault();
                        longPress=true;
                    }
                });
                d.addEventListener('keydown',event=>{
                    if(event.key==='ArrowDown'&&proxy.quickModes(d))event.preventDefault();
                });
            }
            d.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();chooseMode(key);}});
            const value=el('strong','mw-card-value mg-value'),unit=el('small','',key==='clash'?'':'%'),text=el('span','','—');
            value.append(text,unit);
            const foot=el('span','mg-caption','—'),contents=el('div','mg-value-row',value);
            d.append(contents,el('div','mg-metricfoot',foot));
            metricRow.append(d);metrics[key]={d,text,value,unit,tag,sub,foot};
        }
        const cpuView=hardware.stacked(el,['用户','系统','I/O 等待','其他','空闲'],['var(--mw-info)','var(--mw-accent)','var(--mw-warn)','var(--mw-violet)','var(--mg-idle)'],'CPU 时间占比');
        const ramView=hardware.stacked(el,['已用','可回收估算','空闲可用'],['var(--mw-pos)','var(--mw-info)','var(--mg-idle)'],'RAM 容量占比');
        metrics.cpu.d.querySelector('.mg-metricfoot').prepend(cpuView.root);
        metrics.ram.d.querySelector('.mg-metricfoot').prepend(ramView.root);
        ramView.meter.classList.add('mg-ram-threshold');
        const diskView=hardware.storage({el,size,parts:cfg.partitions||[]});
        const df=metrics.disk.d.querySelector('.mg-metricfoot');df.replaceChildren(diskView.meter,diskView.legend,diskView.summary);
        const proxyName=el('b','mg-current-node mw-card-value','读取中');
        const proxyFoot=metrics.clash.d.querySelector('.mg-metricfoot'), cardQuota=hardware.planBar(el);
        const termName=el('span'),resetLabel=el('span','mg-reset');
        const termInfo=el('div','mg-plan-term',[termName,resetLabel]);termInfo.hidden=true;cardQuota.root.append(termInfo);
        proxyName.dataset.kind='text';proxyFoot.prepend(cardQuota.root);metrics.clash.d.querySelector('.mg-value-row').replaceChildren(proxyName);
        let gameMode=null;
        const gameLock=()=>gameMode ? !!gameMode.owned||['on','entering','leaving'].includes(gameMode.state) :
            ['entering','on','leaving'].includes(live.gamePhase);
        const ocRoute=k=>['clash','ocSub','ocFiles','ocSettings'].includes(k);
        function proxySummary(v){const mode=({rule:'规则',global:'全局',direct:'直连'})[(v.policy||'').toLowerCase()]||'—';
            const wasLocked=gameLock();
            gameMode=v.game;
            if(gameLock()&&ocRoute(frameRoute)&&destination==='app')location.hash='nodes';
            if(wasLocked!==gameLock()&&settingsTab&&!prefs.querySelector('.dock-actions button:last-child:enabled'))renderPrefs();
            if(gameMode?.state==='entering'||gameMode?.state==='leaving'){
                assign(proxyName,gameMode.state==='entering'?'切换直连…':'恢复代理…');
                proxyName.title=proxyName.textContent;
                assign(metrics.clash.sub,'等待路由器确认');
                kit.setChip(metrics.clash.tag,'切换中','neutral');
                return;
            }
            const direct=gameMode?.state==='on'&&!v.online;
            if(direct){
                assign(proxyName,'游戏直连');proxyName.title='OpenClash 已停止 · 全部 LAN 口';
                assign(metrics.clash.sub,'直连 · 接管关闭');
                kit.setChip(metrics.clash.tag,'游戏模式','pos');
                assign(metrics.clash.foot,'TCP / UDP · '+(gameMode.hnat?'硬件加速已开':'原生转发'));
                return;
            }
            const tun=v.run_mode?.endsWith('-mix')?'混合':v.run_mode?.endsWith('-tun')?'TUN':'常规';
            assign(proxyName,v.online?(v.leaf||'动态选路'):'核心未运行');proxyName.title=(v.scope||'当前节点')+' · '+(v.leaf||'—');
            assign(metrics.clash.sub,mode+' · '+tun);
            const term=hardware.subscriptionTerm(v.daysLeft),reset=v.resetDays==null?'':'距重置 '+v.resetDays+' 天';
            assign(termName,[v.airport,term].filter(Boolean).join(' · '));
            assign(resetLabel,reset&&termName.textContent?' · '+reset:reset);termInfo.hidden=!termInfo.textContent;
            termInfo.title=[v.airport,v.expires?'到期 '+v.expires:term,reset].filter(Boolean).join(' · ');
            cardQuota.update(v);}
        for(const [key,rail] of [['cpu',cpuView.meter],['ram',ramView.meter],['disk',diskView.meter],['clash',cardQuota.meter]]){
            const tile=metrics[key].d;rail.classList.add('mg-card-rail','mw-meter-track');tile.insertBefore(rail,tile.querySelector('.mg-metricfoot'));
        }
        front.insertBefore(metricRow,belowCards);
        const charts=telemetry.charts({el,button,chip,card,notify:alertText});
        stage.append(charts.root);
        const internet=measurements.internetCard(wanGranted);
        const boardCard=card('系统信息',chip(initial.arch?.split('/')[0]||'Linux','sky'),{icon:'cpu',tone:'info'});
        const boardRows=rows(boardCard,[['host','主机名称'],['model','设备型号'],['version','固件版本'],['kernel','内核版本'],['up','运行时间'],['ram','可用内存 / 总量'],['conn','跟踪连接']]);
        const topo=hardware.topology({el,button,card,chip});
        const ports=telemetry.portPanel({el,button,chip,card,onPorts:(rows,p)=>topo.setPorts(rows,p)});ports.box.id='mg-ports';
        const linkRow=el('div','mg-grid mg-link-row',[internet.box,topo.box,ports.box]);stage.append(linkRow);
        const networkCard=card('网络接口状态',link('接口设置 ↗','network','mg-action'),{icon:'port',tone:'pos'}), links=el('div','mg-interfaces'), ifaces={};
        for(const [k,t] of [['wan','WAN'],['lan','LAN']]){
            const v=el('div','mg-caption'), state=chip('—',k==='wan'?'mint':'sky');
            const tnode=el('b','',t),main=el('div','mg-tile-main',[glyph(k,k==='wan'?'mint':'sky'),el('div','',[tnode,v])]);
            const a=link(null,'network','');a.append(main,state);links.append(a);ifaces[k]={v,state};
        }
        networkCard.append(links);
        const wireless=card('无线控制',null,{icon:kit.icon(4),tone:'info'});
        const radioList=el('div','mg-wifi-bands'),emptyRadio=el('span','mg-caption','未检测到射频');
        const wifiSettings=link('无线设置','wifi','mg-action mg-wifi-settings');wifiSettings.append(kit.chevron());
        wireless.classList.add('mg-wifi-strip');wireless.id='mg-wireless';radioList.append(emptyRadio);wireless.append(radioList,wifiSettings);
        const scrollPane=document.querySelector('.main-right'),shell=scrollPane?.closest('.main');
        listen(scrollPane,'scroll',kit.markScroll,{passive:true});
        const metricMotion=skin.metricMorph(metricRow,wireless,scrollPane);
        const proxy=proxyDesk.panel({el,button,chip,card,link,allowed:allowed.openclash,probeAllowed:probeGranted,
            gameSupported:initial.gamePhase!=null,gameGranted,refreshSnapshot:refreshNow,notify:alertText,onSummary:proxySummary});
        listen(scrollPane,'scroll',proxy.closeModes,{passive:true});
        listen(window,'resize',proxy.closeModes);
        proxy.box.id='mg-proxy';
        const radioProxy=el('div','mg-grid mg-radio-proxy',[wireless,proxy.box]);stage.append(radioProxy);
        const storage=card('存储空间',chip('容量','violet'),{icon:'disk',tone:'violet'}), volumes=el('div','mg-volumes'), drives={};
        for(const [k,n,t] of [['/overlay','系统可写层','var(--mg-sky)'],['/opt','数据分区','var(--mg-mint)'],['/rom','固件只读镜像','var(--mg-pink)']]){
            const title=el('b','',n),fill=bar(t),info=el('span','mg-caption'),vol=el('div','mg-tile',[el('div','mg-pair',[title,el('span','mg-caption',k)]),fill,info]);
            volumes.append(vol);drives[k]={fill,info};
        }
        storage.append(volumes,diskView.detail);
        // Keep the first layout to the dashboard and visible charts. Reserve
        // space for lower panels until the first paint, including on reload.
        if((!location.hash || location.hash==='#overview') && innerHeight<1200){
            const deferred=[linkRow,proxy.box];
            for(const section of deferred)section.classList.add('mg-first-paint');
            let paintFrame=0;
            function mountNext(){
                if(disposed)return;
                deferred.shift()?.classList.remove('mg-first-paint');
                if(deferred.length)paintFrame=requestAnimationFrame(mountNext);
            }
            function finishMount(){
                cancelAnimationFrame(paintFrame);
                for(const section of deferred)section.classList.remove('mg-first-paint');
                deferred.length=0;
            }
            paintFrame=requestAnimationFrame(()=>{
                if(deferred.length)paintFrame=requestAnimationFrame(mountNext);
            });
            listen(scrollPane,'scroll',finishMount,{once:true,passive:true});
            cleanups.push(finishMount);
        }
        const extra=el('details','mg-glass mg-detail'),more=el('summary','','设备详情、接口与存储');
        extra.append(more,el('div','mg-extra',[boardCard,networkCard,storage]));belowCards.append(extra);
        const baseline=el('details','mg-glass mg-detail'), summary=el('summary','','初始状态对照');
        const table=el('table','mg-table'),thead=el('thead','',el('tr','',['指标','部署初始值','当前值'].map(x=>el('th','',x))));
        const tbody=el('tbody'); table.append(thead,tbody);baseline.append(summary,el('div','mg-tablewrap',table));belowCards.append(baseline);
        const baseFields={};for(const [k,n] of [['cpu','CPU 使用率'],['ram','可用内存'],['disk','系统可写层可用'],['data','数据分区可用'],['oc','OpenClash 核心']]){
            const first=el('td'),now=el('td');tbody.append(el('tr','',[el('td','',n),first,now]));baseFields[k]={first,now};
        }
        const statVal=(s,p,k)=>({cpu:pct(p?.cpu),ram:size(s?.ram?.available),disk:size(s?.volumes?.['/overlay']?.available),data:size(s?.volumes?.['/opt']?.available),oc:s?.clash?.running?'运行中':'未运行'})[k];
        if(cfg.initial)assign(summary,'初始状态对照 · '+new Date(cfg.initial.epoch*1000).toLocaleString('zh-CN',{hour12:false}));
        for(const k of Object.keys(baseFields))assign(baseFields[k].first,cfg.initial?statVal(cfg.initial,cfg.initial,k):'未采集');

        const radioNodes=new Map();
        function radioRow(r){
            const title=el('b','mg-wifi-band-name',band(r)),label=el('span','mg-wifi-ssid'),info=el('span','mg-wifi-state');
            const sw=button(null,'mg-switch',()=>askToggle(r.id));sw.setAttribute('role','switch');
            const d=el('div','mg-wifi-band',[title,label,info,sw]);
            radioList.append(d);return {d,title,label,info,sw};
        }
        function syncRadios(){
            const present=new Set();
            const order={'2g':0,'5g':1,'6g':2};
            for(const r of [...live.radios].sort((a,b)=>(order[a.band]??3)-(order[b.band]??3))){
                present.add(r.id);let n=radioNodes.get(r.id);
                if(!n){n=radioRow(r);radioNodes.set(r.id,n);}
                const ssid=apName(r);assign(n.title,band(r));assign(n.label,ssid);n.label.title=ssid;
                n.d.dataset.up=String(!!r.up);n.d.style.order=String(order[r.band]??3);
                const channel=r.channel==='auto'?'自动信道':r.channel?'信道 '+r.channel:'信道待分配';
                assign(n.info,(r.up==null?'状态未知':r.up?'运行中':'未运行')+' · '+channel);
                n.sw.dataset.band=r.band;n.sw.setAttribute('aria-label',band(r)+' 无线开关');n.sw.setAttribute('aria-checked',String(r.enabled));n.sw.disabled=!allowed.wireless||editing;
            }
            for(const [id,n] of radioNodes)if(!present.has(id)){n.d.remove();radioNodes.delete(id);}
            radioList.style.setProperty('--mw-band-count',String(Math.min(3,Math.max(1,present.size))));
            emptyRadio.hidden=present.size>0;
        }
        let forceCharts=false;
        function queueChart(force=false){
            forceCharts=forceCharts||force;
            if(!frame&&!document.hidden&&!disposed)frame=requestAnimationFrame(()=>{
                frame=0;if(destination==='overview'&&point)charts.draw(forceCharts);forceCharts=false;
            });
        }
        // Cards above the destination can populate after the first scroll.
        // Hold the requested position only while waiting for those initial sizes.
        let releaseJump=()=>{};
        cleanups.push(()=>releaseJump());
        function jumpTo(anchor){
            releaseJump();
            metricMotion.prepareJump();
            const align=()=>anchor.scrollIntoView({block:'start',behavior:'instant'});
            align();
            if(anchor===internet.box)return;
            let y=scrollPane.scrollTop;
            const observer=new ResizeObserver(()=>{
                if(!anchor.isConnected||Math.abs(scrollPane.scrollTop-y)>1){releaseJump();return;}
                align();y=scrollPane.scrollTop;
            });
            const timeout=setTimeout(()=>releaseJump(),1600);
            releaseJump=()=>{clearTimeout(timeout);observer.disconnect();releaseJump=()=>{};};
            observer.observe(internet.box);
            if(anchor!==linkRow)observer.observe(linkRow);
        }
        function chooseMode(k){
            releaseJump();
            if(k==='clash'){jumpTo(proxy.box);return;}
            metricMotion.prepareJump();
            if(k==='disk'){extra.open=true;diskView.detail.scrollIntoView({block:'start'});return;}
            charts.focus('resources');
        }
        function showSample(s) {
            proxy.syncGame(s.gamePhase);
            if(point&&s.boot===live.boot&&s.epoch===live.epoch&&s.monotime===live.monotime){
                updatePanels();return;
            }
            const coreChanged=point && (s.clash.running!==live.clash.running || s.clash.instance!==live.clash.instance);
            if(point && s.boot!==live.boot) history=[];
            point=compute(s,point?live:null,intervalOf(live));live=s;
            if(s.series?.length){
                const last=s.series[s.series.length-1];
                if(num(last[5]))point.cpu=last[5];
                if(num(last[8]))point.ocCpu=last[8];
                point.time=last[0]*1000;
            }
            if(history.length && history[history.length-1].time===point.time)history[history.length-1]=point;
            else history.push(point);
            const cutoff=point.time-300000;
            while(history.length>60 || history[0].time<cutoff)history.shift();
            const m=metrics;
            for(const k of ['cpu','ram'])assign(m[k].text,num(point[k])?point[k].toFixed(1):'—');
            kit.setChip(m.cpu.tag,num(s.cpu.temp)?s.cpu.temp.toFixed(1)+' °C':'温度 —',!num(s.cpu.temp)?'neutral':s.cpu.temp>=85?'neg':s.cpu.temp>=48?'warn':'info');assign(m.cpu.sub,(s.arch?.split('/')[0]||'Linux')+' · '+s.cpu.cores+' 核');
            kit.setChip(m.ram.tag,point.ram>=+preferences.warn?'内存预警':'正常',point.ram>=85?'neg':point.ram>=Math.min(65,+preferences.warn)?'warn':'pos',true);assign(m.ram.sub,size(s.ram.total)+' 总量');assign(m.ram.foot,'可用 '+size(s.ram.available)+' / '+size(s.ram.total));
            const lastRow=s.series?.[s.series.length-1]||[];
            let count=0,sum=0,peak=0;
            for(let i=(s.series?.length||0)-1;i>=0;i--){
                const row=s.series[i];
                if(row[0]<=lastRow[0]-60)break;
                if(num(row[5])){count++;sum+=row[5];peak=Math.max(peak,row[5]);}
            }
            assign(m.cpu.foot,count>1?'近 1 分钟均值 '+pct(sum/count)+' · 峰值 '+pct(peak):'');
            cpuView.set([lastRow[23],lastRow[24],lastRow[25],lastRow[27],lastRow[26]]);
            const available=s.ram.available,free=s.ram.free,totalRam=s.ram.total;
            if(num(free)&&num(available)&&num(totalRam)){
                const usableFree=cap(free,0,available);
                ramView.set([totalRam-available,available-usableFree,usableFree],size);
            }else ramView.set([null,null,null]);
            const em=diskView.update(s);const total=s.emmc||0;
            assign(m.disk.text,em?(em.used/1073741824).toFixed(1):'—');assign(m.disk.unit,' GiB 已用');
            assign(m.disk.sub,total&&s.volumes['/opt']?'eMMC · '+(total/1e9).toFixed(1)+' GB':'系统可写层');
            m.disk.d.title=em&&total?'查看同盘分区容量与比例':'查看系统可写层用量';
            m.clash.value.classList.add('mg-word');assign(m.clash.text,s.clash.running?'运行中':'未运行');
            kit.setChip(m.clash.tag,s.clash.running?(point.ocMem>=+preferences.ocWarn?'RSS 偏高':'运行中'):s.clash.installed?'已停止':'待装内核',s.clash.running?(point.ocMem>=+preferences.ocWarn?'warn':'pos'):'neutral',true);
            assign(m.clash.foot,s.clash.running?'RSS '+size(s.clash.rss)+' · CPU '+pct(point.ocCpu)+' · '+s.clash.threads+' 线程':'核心 RSS —　CPU —');
            if(!s.clash.running&&gameMode?.state==='on'){
                kit.setChip(m.clash.tag,'游戏模式','pos');
                assign(m.clash.foot,'TCP / UDP · '+(gameMode.hnat?'硬件加速已开':'原生转发'));
            }
            topo.update(s,intervalOf(s));sidebar.update(s,point.ram??0,gameMode?.state||s.gamePhase);
            charts.update(s,history);
            updatePanels(!!coreChanged);
            ramView.meter.style.setProperty('--mg-threshold',preferences.warn+'%');
            const vals={host:s.host,model:s.model,version:s.release,kernel:s.kernel,up:duration(s.uptime),ram:size(s.ram.available)+' / '+size(s.ram.total),conn:num(s.conntrack)?s.conntrack.toLocaleString()+(num(s.conntrackLimit)?' / '+s.conntrackLimit.toLocaleString():''):'—'};
            for(const k of Object.keys(boardRows))assign(boardRows[k],vals[k]);
            for(const [k,n] of Object.entries(ifaces)){
                const v=s.networks[k];assign(n.v,[v.ip||'暂无 IPv4',v.device||'—',(v.proto||'—').toUpperCase(),k==='wan'&&v.gateway?'上游 '+v.gateway:null].filter(Boolean).join(' · '));
                assign(n.state,v.up?'已连接':'未连接');
            }
            const wan=s.networks.wan;
            uplink.dataset.up=String(!!wan.up);
            assign(uplink,'WAN '+(wan.up?'已连接':'未连接')+(wan.up&&wan.speed?' · '+wan.speed+'M':''));
            assign(updated,s.epoch?'更新于 '+new Date(s.epoch*1000).toTimeString().slice(0,8):'');
            syncRadios();
            for(const [k,n] of Object.entries(drives)){
                const v=s.volumes[k];setFill(n.fill,percent(v?.used,v?.size));assign(n.info,!v?'未挂载':k==='/rom'?size(v.size)+' · 只读':size(v.available)+' 可用 / '+size(v.size));
            }
            for(const k of Object.keys(baseFields))assign(baseFields[k].now,statVal(s,point,k));
            notice.hidden=true;failures=0;queueChart();
        }
        function schedule(delay=5000){
            clearTimeout(timer);timer=0;
            if(document.hidden || disposed || settingsTab || destination==='app')return;
            timer=setTimeout(()=>{
                // A single short grace period gives a wheel gesture its next paint.
                const wait=kit.quietDelay();
                if(wait>0)timer=setTimeout(refreshNow,Math.ceil(wait));
                else refreshNow();
            },delay);
        }
        async function refreshNow(){
            if(disposed||running||document.hidden)return;
            if(!root.isConnected){teardown();return;}
            if(settingsTab && prefs.querySelector('.dock-actions button:last-child:enabled')){
                alertText('当前表单还有编辑，保存或重置后可刷新。');return;
            }
            running=true;refresh.disabled=true;
            try{
                const current=await Promise.all([sample(),settingsTab?readSettings():Promise.resolve(null)]);
                if(!disposed){
                    if(current[1])cfg=current[1];showSample(current[0]);
                    if(settingsTab && current[1] && !prefs.querySelector('.dock-actions button:last-child:enabled'))renderPrefs();
                }
            }
            catch(e){if(!disposed){notice.hidden=false;assign(notice,'采样暂时中断，已保留最近读数。');failures++;}}
            finally{running=false;refresh.disabled=false;if(!disposed)schedule(Math.min(30000,intervalOf(live)*1000*Math.max(1,failures)));}
        }
        let destination='overview',frameRoute='',loadMark=0;
        let portsNear=false,wanNear=false,wanConnected=false;
        const startedAt=performance.now();
        const deferredPanels=new Map();
        function whenVisible(name,initialDelay,needsUpdate,paint){
            if(deferredPanels.has(name))return;
            const queuedAt=performance.now();
            function run(){
                deferredPanels.delete(name);
                if(disposed||document.hidden||destination!=='overview'||!needsUpdate())return;
                const wait=kit.quietDelay();
                if(wait>0 && performance.now()-queuedAt<600){
                    deferredPanels.set(name,setTimeout(run,Math.ceil(wait)+10));
                    return;
                }
                paint();
            }
            const wait=Math.max(0,initialDelay-(queuedAt-startedAt));
            deferredPanels.set(name,setTimeout(run,wait));
        }
        function requestPorts(){
            whenVisible('ports',620,()=>portsNear,()=>ports.update(false));
        }
        function requestWan(){
            whenVisible('wan',520,()=>wanNear&&!wanConnected,()=>{
                internet.connect();
                wanConnected=true;
            });
        }
        function suspendWan(){
            internet.suspend();
            wanConnected=false;
        }
        cleanups.push(()=>{
            for(const job of deferredPanels.values())clearTimeout(job);
            deferredPanels.clear();
        });
        function updatePanels(force=false){
            if(destination!=='overview'||document.hidden)return;
            if(portsNear)requestPorts();
            if(force)proxy.update(true);
            else whenVisible('summary',900,()=>true,()=>proxy.update(false));
        }
        const sections=new IntersectionObserver(entries=>{
            for(const e of entries){
                if(e.target===linkRow){
                    portsNear=e.isIntersecting;
                    if(portsNear&&destination==='overview'&&!document.hidden)requestPorts();
                }else{
                    wanNear=e.isIntersecting;
                    if(wanNear&&destination==='overview')requestWan();else suspendWan();
                }
            }
        },{rootMargin:'120px 0px'});
        sections.observe(linkRow);sections.observe(internet.box);
        let gutterFraction=0;
        function scrollRightGutter(event){
            const outsidePane=event.target===shell;
            // Wheel events over cards, tables, the sidebar and the iframe keep their native behavior.
            if(!outsidePane&&(event.target!==scrollPane||destination!=='app'))return;
            if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
            const mode=event.deltaMode,dy=event.deltaY;
            if(!dy||Math.abs(event.deltaX)>Math.abs(dy)||event.clientX<root.getBoundingClientRect().right)return;
            if(!outsidePane&&event.cancelable)event.preventDefault();
            if(scrollPane.classList.contains('active')||document.body.classList.contains('modal-overlay-active'))return;
            const doc=destination==='app'?workspace.querySelector('iframe')?.contentDocument:null;
            if(doc?.body?.classList.contains('modal-overlay-active')||
                Array.from(doc?.querySelectorAll('dialog[open],[aria-modal="true"]')||[]).some(m=>m.getClientRects().length&&m.ownerDocument.defaultView.getComputedStyle(m).visibility!=='hidden'))return;
            const inner=doc?.querySelector('.main-right')||doc?.scrollingElement;
            const first=inner||scrollPane;
            const unit=mode===2?first.clientHeight:mode===1?(parseFloat(first.ownerDocument.defaultView.getComputedStyle(first).lineHeight)||16):1;
            if(Math.sign(dy)!==Math.sign(gutterFraction))gutterFraction=0;
            const pixels=dy*unit+gutterFraction;
            let left=Math.trunc(pixels);gutterFraction=pixels-left;
            for(const pane of inner?[inner,scrollPane]:[scrollPane]){
                if(!left)break;
                if(pane===scrollPane&&!outsidePane&&!event.cancelable)break;
                const from=pane.scrollTop,to=Math.max(0,Math.min(pane.scrollHeight-pane.clientHeight,from+left));
                if(to!==from){pane.scrollTo({top:to,behavior:'instant'});left-=to-from;}
            }
        }
        if(shell)listen(shell,'wheel',event=>{
            if(event.target===shell)scrollRightGutter(event);
        },{passive:true});
        cleanups.push(()=>scrollPane?.removeEventListener('wheel',scrollRightGutter));
        function fitFrameWallpaper(){
            const frame=workspace.querySelector('iframe'),outer=document.querySelector('.main');
            const frameRoot=frame?.contentDocument?.documentElement;
            if(!frameRoot||!outer||!frameRoot.classList.contains('mg-inside-shell'))return;
            const mode=document.documentElement.getAttribute('data-argon-mode');
            if(mode&&frameRoot.getAttribute('data-argon-mode')!==mode)frameRoot.setAttribute('data-argon-mode',mode);
            if(frameRoot.classList.contains('mg-garden-embed'))return;
            
            const view=outer.getBoundingClientRect(),pane=frame.getBoundingClientRect();
            const scale=Math.max(view.width/16,view.height/9),w=16*scale,h=9*scale;
            const style=frameRoot.style;
            style.setProperty('--mg-scene-size',w+'px '+h+'px');
            style.setProperty('--mg-scene-position',(view.left+(view.width-w)/2-pane.left-frame.clientLeft)+'px '+(view.top+(view.height-h)/2-pane.top-frame.clientTop)+'px');
        }
        function changeTab(){
            proxy.closeModes();
            releaseJump();
            kit.closeSelect(document);
            gutterFraction=0;
            const key=location.hash.slice(1)||'overview', app=key==='openclash'?'clash':key.startsWith('app/')?key.slice(4):null;
            if(ocRoute(app)&&(gameLock()||proxy.gameHeld())){
                location.hash='nodes';return;
            }
            const embedded=!!app && Object.prototype.hasOwnProperty.call(routes,app);
            // The iframe needs forwarding from the surrounding gutter. The ordinary
            // dashboard and settings can scroll entirely on the compositor.
            if(embedded&&destination!=='app')scrollPane?.addEventListener('wheel',scrollRightGutter,{passive:false});
            else if(!embedded&&destination==='app')scrollPane?.removeEventListener('wheel',scrollRightGutter);
            destination=embedded?'app':key==='storage'?'storage':key==='settings'?'settings':'overview';
            settingsTab=destination==='settings';const home=destination==='overview',compact=!settingsTab;
            const extraHost=extra.querySelector('.mg-extra');
            if(destination!=='storage'){
                if(storage.parentNode!==extraHost)extraHost.append(storage);
                if(boardCard.parentNode!==extraHost)extraHost.prepend(boardCard);
                if(baseline.parentNode!==belowCards){
                    baseline.open=baseline.dataset.wasOpen==='true';
                    belowCards.append(baseline);
                }
            }
            front.hidden=!home;prefs.hidden=!settingsTab;workspace.hidden=home||settingsTab;
            metricMotion.enable(home);
            if(home){if(wanNear)requestWan();proxy.resume();}else suspendWan();
            document.body.classList.toggle('mg-compact-view',compact);
            const titles={network:'网络接口',wifi:'无线网络',firewall:'防火墙与 NAT',logs:'系统日志',
                dhcp:'DHCP 与 DNS',clash:'OpenClash',ocSub:'订阅管理',ocSettings:'核心设置',ocLog:'运行日志',ocFiles:'配置文件'};
            root.setAttribute('aria-label',embedded?(titles[app]||'系统管理'):settingsTab?'常用配置':destination==='storage'?'内存与存储':'网络总览');
            pageName.textContent=targets.find(([k])=>k===key)?.[1]||root.getAttribute('aria-label');
            for(const item of shortcuts.children){
                if(item.dataset.target===key)item.setAttribute('aria-current','location');
                else item.removeAttribute('aria-current');
            }
            root.dataset.page=destination;
            refresh.title=embedded?'刷新当前管理页':'刷新状态';
            refresh.setAttribute('aria-label',refresh.title);
            const navKey=embedded?({network:'network',wifi:'wifi',firewall:'firewall',logs:'logs',dhcp:'network',clash:'clash',ocSub:'clash',ocSettings:'clash',ocLog:'clash',ocFiles:'clash',overview:'overview',theme:'settings',system:'settings'})[app]||'network':({settings:'settings',storage:'memory',overview:'overview'})[destination];
            sidebar.select(home&&['speed','topology','nodes'].includes(key)?(key==='nodes'?'clash':key):navKey);
            if(embedded){
                if(frameRoute!==app){
                    const labels={network:'旁路接口 WAN / LAN',wifi:'无线 Wi-Fi 控制',firewall:'防火墙 & NAT',logs:'系统日志',dhcp:'DHCP / DNS',clash:'OpenClash',ocSub:'订阅配置',ocSettings:'核心设置',ocLog:'OpenClash 日志',ocFiles:'配置管理',overview:'详细系统状态',theme:'主题外观',system:'系统设置',traffic:'实时流量'};
                    const f=el('iframe','mg-native-frame');f.title=labels[app]||'管理页面';f.dataset.mashiroEmbed='1';f.src=L.url.apply(L,routes[app]);
                    const mark=++loadMark;
                    f.addEventListener('load',()=>{if(mark!==loadMark||disposed)return;try{
                        const doc=f.contentDocument;if(!doc)return;
                        doc.documentElement.classList.add('mg-inside-shell');
                        fitFrameWallpaper();
                        if(doc.querySelector('.mg-ui')||f.contentWindow.location.pathname.endsWith('/status/glass'))location.hash='overview';
                        else kit.themeDocument(doc);
                        for(const a of doc.querySelectorAll('a[target="_top"],a[target="_parent"]'))if(a.origin===location.origin)a.target='_self';
                    }catch(e){}});
                    workspace.replaceChildren(f);frameRoute=app;
                }
            }else{
                loadMark++;frameRoute='';
                if(destination==='storage'){
                    if(baseline.parentNode!==workspace){
                        baseline.dataset.wasOpen=String(baseline.open);
                        baseline.open=true;
                    }
                    workspace.replaceChildren(storage,boardCard,baseline);
                }
                else workspace.replaceChildren();
            }
            if(root.isConnected)scrollPane.scrollTop=0;
            const anchor={wireless,nodes:proxy.box,speed:internet.box,topology:topo.box}[key];
            if(home&&anchor)requestAnimationFrame(()=>{
                if(!disposed&&location.hash==='#'+key&&anchor.isConnected){
                    jumpTo(anchor);
                }
            });
            if(innerWidth<1024 && nav?.closest('.main-left')?.classList.contains('active'))nativeHeader?.querySelector('.showSide')?.click();
            if(settingsTab){clearTimeout(timer);renderPrefs();}
            else if(embedded){clearTimeout(timer);}
            else {queueChart(true);schedule(history.length<2&&!(live.series?.length>1)?1300:intervalOf(live)*1000);}
        }

        async function guardedSave(config,id,values,original){
            if(editing||!allowed[config])return;
            const changed=Object.fromEntries(Object.entries(values).filter(([k,v])=>String(v)!==String(original[k]??'')));
            if(!Object.keys(changed).length){ui.addNotification(null,el('p','','设置与当前值相同。'),'info');return;}
            editing=true;syncRadios();
            try{
                const others=await pending();
                if(Object.values(others).some(a=>a?.length))throw Error('本次 LuCI 会话已有待应用更改，请先通过原生变更栏处理。');
                for(const [key] of Object.entries(changed)){
                    let cur;
                    if(config==='wireless' && key==='disabled'){
                        const fresh=(await sample()).radios.find(r=>r.id===id);
                        if(!fresh)throw Error('无线设备已变更，请刷新后重试。');
                        cur={value:fresh.enabled?'0':'1'};
                    }else cur=await getOption(config,id,key);
                    const actual=String(cur?.value??'');
                    if(actual!==String(original[key]??'') && !(key==='disabled'&&actual===''&&original[key]==='0'))throw Error('设置已被其他页面修改，请刷新后重试。');
                }
                await setOptions(config,id,changed);
                const changes=await pending();ui.changes.renderChangeIndicator(changes);
                ui.hideModal();ui.changes.apply(true);
            }catch(e){alertText(e.message||String(e));}
            finally{editing=false;syncRadios();}
        }
        function askToggle(id){
            const r=live.radios.find(v=>v.id===id);if(!r||!allowed.wireless)return;
            const action=r.enabled?'关闭':'开启';
            const confirm=button(action+'并应用','btn cbi-button cbi-button-apply',async()=>{confirm.disabled=true;await guardedSave('wireless',id,{disabled:r.enabled?'1':'0'},{disabled:r.enabled?'0':'1'});confirm.disabled=false;});
            ui.showModal(action+' '+band(r)+' Wi-Fi',[
                el('p','',r.enabled?'此频段的无线终端将断开连接。当前配置的 SSID 为 '+apName(r)+'。':'应用后启用此频段已配置的无线网络。'),
                el('div','right',[button('取消','btn',()=>ui.hideModal()),' ',confirm])
            ]);
        }
        function field(label,val,type='text'){
            const input=el('input');input.type=type;input.value=val??'';
            return {input,wrap:el('label','mg-field',[label,input])};
        }
async function applyAll(items) {
            if(editing || !items.length)return false;
            if(items.some(i=>i.group==='openclash')&&(gameLock()||proxy.gameHeld())){
                alertText('请先退出游戏模式，再修改 OpenClash。');return false;
            }
            if(items.some(x=>!allowed[x.group])){alertText('当前账号没有对应配置的写入权限。');return false;}
            if(items.some(x=>x.mark==='radio' && x.value==='1')){
                const confirmed=await new Promise(resolve=>{
                    const finish=ok=>{ui.hideModal();resolve(ok);};
                    ui.showModal('应用无线更改',[el('p','','关闭频段会断开连接到该频段的终端。'),
                        el('div','right',[button('取消','btn',()=>finish(false)),' ',button('继续应用','btn cbi-button-apply',()=>finish(true))])]);
                });
                if(!confirmed)return false;
            }
            editing=true;syncRadios();
            const staged=new Map();
            try{
                if(Object.values(await pending()).some(v=>v?.length))throw Error('LuCI 已有待应用更改。请先通过顶部的原生变更栏处理。');
                const groups=new Map(), radios=items.some(x=>x.mark==='radio')?(await sample()).radios:[];
                for(const it of items){
                    let actual;
                    if(it.mark==='radio'){
                        const radio=radios.find(r=>r.id===it.id);if(!radio)throw Error('无线设备已经变更。');
                        actual=radio.enabled?'0':'1';
                    }else actual=String((await getOption(it.group,it.id,it.key))?.value??'');
                    if(actual!==it.original)throw Error('有配置已被其他页面修改。请重新载入此页。');
                    const id=it.group+'/'+it.id;
                    if(!groups.has(id))groups.set(id,{group:it.group,id:it.id,values:{}});
                    groups.get(id).values[it.key]=it.value;
                }
                for(const entry of groups.values()){
                    await setOptions(entry.group,entry.id,entry.values);
                    if(!staged.has(entry.group))staged.set(entry.group,[]);
                    for(const [key,value] of Object.entries(entry.values))staged.get(entry.group).push([entry.id,key,value]);
                }
                ui.changes.renderChangeIndicator(await pending());ui.hideModal();ui.changes.apply(true);
                return true;
            }catch(e){
                const changes=await pending().catch(()=>({}));
                const groups=Object.entries(changes).filter(([,rows])=>rows?.length);
                const ours=groups.length>0 && groups.every(([group,rows])=>staged.has(group)&&rows.every(x=>x[0]==='set'&&staged.get(group).some(y=>x[1]===y[0]&&x[2]===y[1]&&String(x[3])===y[2])));
                if(ours)await request.request(L.url('admin/uci/revert'),{method:'post',query:{sid:L.env.sessionid,token:L.env.token}}).catch(()=>{});
                ui.changes.renderChangeIndicator(await pending().catch(()=>({})));alertText(e.message||String(e));return false;
            }finally{editing=false;syncRadios();}
        }
        function renderPrefs(){
            prefs.replaceChildren(skin.config({el,chip,button,link,card,field,live,cfg,allowed,gaming:gameLock()||proxy.gameHeld(),preferences,savePrefs,apply:applyAll,back:()=>{location.hash='overview';},size,alertText}));
        }

        function teardown(){
            kit.closeSelect(document);
            if(disposed)return;disposed=true;clearTimeout(timer);cancelAnimationFrame(frame);observer?.disconnect();sections.disconnect();metricMotion.dispose();topo.destroy();
            for(const fn of cleanups)fn();
            proxy.dispose();internet.dispose();ports.dispose();sidebar.remove();charts.dispose();
            shortcuts.remove();toolsDock.remove();document.body.classList.remove('mg-hub','mg-compact-view');history=[];
        }
        const screenFit=()=>{
            fitFrameWallpaper();
            queueChart();
        };
        const observer=typeof ResizeObserver==='function'?new ResizeObserver(screenFit):null;
        observer?.observe(charts.canvas);
        screenFit();
        listen(window,'resize',screenFit,{passive:true});listen(window,'hashchange',changeTab);
        if(nav)listen(nav,'click',e=>{
            if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||!e.target.closest('a[href="#app/clash"]')||frameRoute!=='clash')return;
            const f=workspace.querySelector('iframe'),url=L.url.apply(L,routes.clash);
            if(f?.contentDocument&&f.contentWindow.location.pathname!==url)f.src=url;
            if(innerWidth<1024&&nav.closest('.main-left')?.classList.contains('active'))nativeHeader?.querySelector('.showSide')?.click();
        });
        listen(document,'visibilitychange',()=>{
            clearTimeout(timer);
            if(document.hidden || settingsTab || destination==='app')return;
            if(wanNear && destination==='overview')requestWan();
            refreshNow();
        });
        listen(window,'pagehide',e=>{clearTimeout(timer);if(!e.persisted)teardown();});
        listen(window,'pageshow',e=>{if(e.persisted&&!settingsTab)refreshNow();});
        const themeObserver = new MutationObserver(()=>{fitFrameWallpaper();queueChart(true);});themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-argon-mode']});
        cleanups.push(()=>themeObserver.disconnect());
        listen(matchMedia('(prefers-color-scheme: dark)'),'change',()=>{
            if(document.documentElement.dataset.argonMode==='normal')queueChart(true);
        });
        changeTab();showSample(initial);return root;
    }
});

