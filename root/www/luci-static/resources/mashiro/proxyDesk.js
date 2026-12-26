'use strict';
'require baseclass';
'require rpc';
'require request';
'require ui';
'require mashiro.hardware as hardware';
'require mashiro.nodeCatalog as nodes';
'require mashiro.telemetry as telemetry';
'require mashiro.sharedUi as kit';
'require mashiro.measurements as measurements';

const method=(m,p=[])=>rpc.declare({object:'mashiro.proxy',method:m,params:p,reject:true});
const gameStatus=rpc.declare({object:'mashiro.game',method:'game_status',reject:true});
const gameSwitch=rpc.declare({object:'mashiro.game',method:'set_game',params:['enabled'],reject:true});
const pendingEdits=rpc.declare({object:'uci',method:'changes',expect:{changes:{}},reject:true});
const note=method('quota_note',['file']),priorTests=method('last_delays',['group']);
const refreshProvider=method('refresh_provider',['file']);
const state=method('state'), groups=method('groups'), choices=method('choices',['group','offset','query']), choose=method('choose',['group','name','before','activate']);
const groupPreference='mashiro.proxy.selected-group';
async function native(action,params,timeout=15000){
    const r=await request.request(L.url('admin/services/openclash',action),{method:'post',query:{...params,token:L.env.token},timeout});
    if(r.status<200 || r.status>=300)throw Error('OpenClash 请求失败（HTTP '+r.status+'）');
    const text=r.text().trim();return text?JSON.parse(text):{};
}
function panel({el,button,chip,card,link,allowed,probeAllowed,gameSupported,gameGranted,refreshSnapshot,notify,onSummary}){
    // A UI-only upgrade may still be paired with the 1.1 RPC service.
    if(!gameSupported)gameGranted=false;
    const deskQuota=hardware.planBar(el),summary={},quotaByFile=new Map(),quotaRequests=new Map();
    let game=null,watchGame=0,changingGame=false,gameSerial=0,gameRetries=0;
    const gameButtons=[];
    const gameBusy=()=>changingGame||game?.state==='entering'||game?.state==='leaving';
    const gameHeld=()=>gameBusy()||!!game?.owned;
    function publish(data){
        if('online' in data){summary.leaf=data.leaf||null;summary.scope=data.scope||null;}
        for(const k of ['leaf','scope','policy','run_mode','online'])if(k in data)summary[k]=data[k];
        const accounts=Array.isArray(cfg?.subs)?cfg.subs:[];
        const active=accounts.find(s=>s.active);
        deskQuota.update(quotaByFile.get(currentSub)||{});
        onSummary?.({...summary,...quotaByFile.get(active?.file),airport:active?.name,game});
        for(const o of subs.options){
            if(!o.value)continue;
            const term=hardware.subscriptionTerm(quotaByFile.get(o.value)?.daysLeft);
            const label=(accounts.find(s=>s.file===o.value)?.name||o.value)+(term?' · '+term:'');
            if(o.textContent!==label){o.textContent=label;o.title=label;}
        }
    }
    const restartHint='切换接管方式会重启内核';
    const modeNotice=el('span','mg-mode-feedback',restartHint);
    modeNotice.setAttribute('role','status');
    const badge=chip('读取中','neutral'),box=card('OpenClash 控制台',[badge,makeGameButton(),link('完整管理 ↗','clash','mg-action mg-full-plugin')],{icon:'globe',tone:'violet',subtitle:modeNotice});
    box.classList.add('mg-proxy-desk','mg-oc-studio');
    const msg=el('p','mg-oc-status');msg.setAttribute('role','status');
    const group=el('select'),subs=el('select');
    const list=el('div','mg-node-list');list.tabIndex=0;list.setAttribute('role','region');list.setAttribute('aria-label','策略组节点表');
    const header=el('tr'),body=el('tbody'),table=el('table','mg-node-table',[el('thead','',header),body]);
    table.setAttribute('aria-label','策略组节点');list.append(table);
    const selection=el('span','mg-selection-note'),groupInfo=el('span','mg-caption mg-node-count'),compactCount=el('span','mg-caption mg-filter-count');
    const rowButtons=new Map(),strips=[];
    let applyingMode=null, noticeTimer=0, syncTimer=0;
    let cfg=null,last=0,loading=false,busy=false,dead=false,online=false,nodeEpoch=0,quotaEpoch=0,quotaTime=0,groupStamp=0;
    let now='',pendingName='',currentSub='',fetching=false,stateGeneration=0,logStamp=0,logBusy=false,paused=false,inView=false,logSig='';
    let detailsNear=false,quotaNear=false,resetReads=true,needGroups=true;
    const gameInfo=el('div','mg-game-info');
    gameInfo.setAttribute('role','status');
    gameInfo.hidden=true;
    const gameErrors={
        pending:'请先应用或撤销待保存的配置',profile:'本地代理配置不完整，请先在 OpenClash 中检查配置文件',
        conflict:'OpenClash 状态刚刚变动，请稍后重试',unsupported:'当前路由环境不支持安全切换',
        busy:'已有切换任务，请稍后重试',wan:'未检测到 WAN 默认路由',dns:'直连 DNS 检查未通过',
        intercept:'仍检测到代理接管',stop:'OpenClash 未完全停止',start:'OpenClash 尚未恢复，请重试退出',
        interrupted:'上次切换未完成，请重试',write:'无法保存恢复信息',recover:'恢复未完成，请重试退出',
        changed:'原生设置已变动，请核对再退出',unknown:'暂时无法核实路由状态，请刷新'
    };
    function makeGameButton(){
        if(!gameSupported)return null;
        const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
        svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
        path.setAttribute('d','M8 5.5h8c3.1 0 4.2 2.2 4.9 5.7l.9 5.1c.5 3.1-2.2 4.1-4.1 2l-2.2-2.6h-7l-2.2 2.6c-1.9 2.1-4.6 1.1-4.1-2l.9-5.1C3.8 7.7 4.9 5.5 8 5.5ZM6 10.7h4m-2-2v4m7-1h.15m2.1-2.2h.15');
        svg.append(path);
        const b=button(null,'mg-switch mg-game-switch',toggleGame);
        b.disabled=true;b.setAttribute('role','switch');b.setAttribute('aria-checked','false');
        b.setAttribute('aria-label','游戏模式');gameButtons.push(b);
        return el('div','mg-game-control',[svg,el('span','','游戏模式'),b]);
    }
    function paintGame(){
        const waiting=gameBusy(),on=game?.state==='on',held=gameHeld(),problem=game?.state==='error';
        const label=game?.state==='leaving'?'正在恢复代理':waiting?'正在切至直连':problem?'切换需检查':on?'游戏直连':'';
        const info=on?[game.v6?'IPv4 + IPv6':'IPv4','TCP / UDP 直连',game.hnat?'硬件加速':'原生转发',game.priority?'小包优先':''].filter(Boolean):[];
        for(const b of gameButtons){
            b.disabled=!gameGranted||!game||waiting||busy||launching||testing||v6Running||queryingQuota;
            b.setAttribute('aria-checked',String(on));b.setAttribute('aria-busy',String(waiting));
            b.setAttribute('aria-label',problem&&held?'游戏模式 · 重试恢复':'游戏模式');
            b.title=!gameGranted?'需要游戏模式管理权限':waiting?label:held?'退出游戏模式，恢复原有网络设置':'全机直连，暂停 OpenClash 和 DNS 接管。已有代理连接会中断';
        }
        box.classList.toggle('mg-in-game',on||waiting);
        box.classList.toggle('mg-game-lock',held);
        const manage=box.querySelector('.mg-full-plugin');
        if(manage){
            manage.inert=held;
            manage.setAttribute('aria-disabled',String(held));
        }
        const note=problem?(gameErrors[game.reason]||gameErrors.unknown)+(game.rolledBack?'，已自动回退':held?'，点游戏模式恢复':''):
            waiting?(game.state==='leaving'?'正在恢复原有 DNS 和 OpenClash 配置…':'正在停止 OpenClash，检查直连和 DNS…'):on?info.join(' · '):'';
        if(gameInfo.dataset.note!==note){
            if(on)gameInfo.replaceChildren(...info.map(text=>el('span','',text)));
            else gameInfo.textContent=note;
            gameInfo.dataset.note=note;
        }
        gameInfo.hidden=!note;gameInfo.dataset.state=game?.state||'';
        if(!noticeTimer||held||problem)for(const n of [modeNotice,popupNotice]){
            const udp=cfg?.udp4||cfg?.udp6?'UDP 接管':'UDP 关闭';
            const text=on?'UDP 直连 · 接管关闭':label||(online?(gameSupported?'核心在线 · '+udp:'核心在线'):'核心停止');
            if(n.textContent!==text)n.textContent=text;
            n.dataset.tone=problem?'error':on?'success':waiting?'busy':'';
        }
    }
    function observeGame(value){
        if(!value||!['off','on','entering','leaving','error'].includes(value.state))throw Error('未收到游戏模式状态');
        game=value;gameRetries=0;
        clearTimeout(watchGame);
        if(!dead&&gameBusy()){
            publish({});
            watchGame=setTimeout(pollGame,820);
        }
    }
    async function pollGame(){
        if(dead||changingGame)return;
        const serial=gameSerial;
        try{
            const next=await gameStatus();if(dead||serial!==gameSerial)return;
            if(next.state==='entering'||next.state==='leaving'){
                observeGame(next);paint();return;
            }
            // Keep both control bars locked until the *new* running mode has
            // come back. A successful HTTP reply is not a completed switch.
            const actual=await state();if(dead||serial!==gameSerial)return;
            if(!actual||actual.error||(next.state==='on'&&actual.online))throw Error('状态同步中');
            observeGame(next);
            last=0;needGroups=true;
            assimilate(actual);paint();
            await update(true,actual);if(!dead)refreshSnapshot?.();
        }catch(_){
            if(!dead&&serial===gameSerial){
                gameInfo.textContent='正在重新连接管理页…';
                delete gameInfo.dataset.note;
                watchGame=setTimeout(pollGame,Math.min(30000,2000*2**Math.min(++gameRetries,4)));
            }
        }
    }
    async function toggleGame(){
        if(!gameGranted||dead||gameBusy()||busy||!game||testing||launching||v6Running||queryingQuota)return;
        const enter=!game.owned;
        const old=game;
        changingGame=true;gameSerial++;stateGeneration++;clearTimeout(syncTimer);clearTimeout(noticeTimer);noticeTimer=0;
        game={...old,state:enter?'entering':'leaving'};paint();publish({});
        try{
            const edits=await pendingEdits();
            if(['openclash','dhcp','network','firewall'].some(name=>edits?.[name]?.length)){
                game={...old,state:'error',reason:'pending'};return;
            }
            if(dead)return;
            const result=await gameSwitch(enter);
            if(dead)return;
            changingGame=false;
            if(result?.state==='entering'||result?.state==='leaving')observeGame(result);
            else await pollGame();
        }catch(_){
            // A lost HTTP reply must never retry a write. Read the router's job instead.
            if(!dead)watchGame=setTimeout(pollGame,1200);
        }finally{changingGame=false;if(!dead){paint();if(!gameBusy())publish({});}}
    }
    const paintedRows=new WeakMap();
    let rememberedGroup='';
    try{rememberedGroup=localStorage.getItem(groupPreference)||'';}catch(e){}
    function option(sel,value,label){const o=el('option','',label);o.value=value;o.title=label;sel.append(o);}
    function row(label,control){control.setAttribute('aria-label',label);return el('div','mg-proxy-field',[el('span','',label),kit.selectWrap(control,'mg-sub-select')]);}
    function tunValue(s){return s?.run_mode?.endsWith('-mix')?'-mix':s?.run_mode?.endsWith('-tun')?'-tun':'';}
    function groupOnRoute(){
        return Array.isArray(cfg?.route)?cfg.route.includes(group.value):cfg?.main===group.value;
    }
    function canApply(name){
        return !!name&&(name!==now||(cfg?.policy!=='direct'&&!groupOnRoute()));
    }
    function paint(){
        paintGame();
        const changed=canApply(pendingName);
        const direct=game?.state==='on'||game?.state==='leaving';
        for(const b of strips){
            const policy=b.dataset.kind==='policy';
            if(!policy&&b.dataset.value===''){
                const label=direct?'关闭':'常规';
                if(b.textContent!==label)b.textContent=label;
            }
            const active=direct?b.dataset.value===(policy?'direct':''):
                !gameHeld()&&!!cfg&&b.dataset.value===(policy?(cfg.policy||'').toLowerCase():tunValue(cfg));
            if(b.getAttribute('aria-pressed')!==String(active))b.setAttribute('aria-pressed',String(active));
            const disabled=gameHeld()||busy||!allowed||!cfg||(gameGranted&&!game);
            if(b.disabled!==disabled)b.disabled=disabled;
            const pending=applyingMode && applyingMode.dataset.kind===b.dataset.kind &&
                applyingMode.dataset.value===b.dataset.value;
            b.toggleAttribute('data-applying',!!pending);
        }
        const disableGroups=gameHeld()||busy||launching||!online||!group.options.length;
        if(group.disabled!==disableGroups)group.disabled=disableGroups;
        applyNode.disabled=busy||fetching||!online||!allowed||!changed;reload.disabled=busy||!online;
        const job=nodeMonitor.state,otherTest=testing&&job.group!==group.value;
        bench.disabled=busy||!probeAllowed||!online||launching||v6Running||otherTest||
            (!testing&&(!group.value||group.value!==catalogGroup||fetching))||(testing&&stopping===job.id);
        bench.textContent=testing?(otherTest?'另组测速中':stopping===job.id?'正在停止…':'停止测试'):'一键测延迟';
        bench.title=otherTest?'正在测试 '+nodes.groupLabel(job.group):
            '通过 Mihomo 测试 '+(group.value?nodes.groupLabel(group.value):'当前组')+' 的延迟和 IPv6 TCP';
        paintTestSummary();
        refreshSub.disabled=busy||queryingQuota||!allowed||!currentSub||!cfg?.guarded;
        reQuota.disabled=busy||queryingQuota||!currentSub||!allowed||!cfg?.guarded;
        const disableSubs=busy||!cfg?.subs?.length;
        if(gameHeld()){refreshSub.disabled=true;reQuota.disabled=true;bench.disabled=true;applyNode.disabled=true;}
        if(subs.disabled!==disableSubs)subs.disabled=disableSubs;
        const ownExit=now&&(exitFor.get(now)||now);
        const inUse=ownExit&&ownExit===cfg?.leaf&&groupOnRoute();
        for(const [name,b] of rowButtons){
            const live=name===now,egress=name===ownExit&&name!==now,staged=changed&&name===pendingName;
            const blocked=busy||fetching||!allowed||!online,pressed=name===(changed?pendingName:now);
            const status=staged?'待应用':live?(inUse?'已生效':'组内已选'):egress?'组内出口':'';
            const appearance=[live,egress,staged,pressed,blocked,status].join('|');
            if(paintedRows.get(b)===appearance)continue;
            paintedRows.set(b,appearance);
            const tr=b.closest('tr');
            tr.dataset.live=String(live);tr.dataset.egress=String(egress);tr.dataset.pending=String(staged);
            b.setAttribute('aria-pressed',String(pressed));b.disabled=blocked;
            const stateLabel=b.querySelector('.mg-node-state');stateLabel.textContent=status;stateLabel.hidden=!status;
        }
        locate.disabled=fetching||!catalog.includes(now);
        locate.title=now?'在表格中定位 '+now:'当前组暂无选择';
        selection.textContent=changed?'待应用 · '+pendingName:(now?'组内已选 · '+now:'暂无节点选择');selection.title=selection.textContent;
        outlet.textContent=ownExit&&ownExit!==now?'组内出口 · '+ownExit:'';outlet.hidden=!outlet.textContent;
    }
    async function operation(fn){
        if(gameHeld()||busy||!allowed||dead)return;
        busy=true;stateGeneration++;paint();msg.textContent='正在处理…';
        try{await fn();}catch(e){if(!dead)msg.textContent=e.message||'操作失败';last=0;}
        finally{busy=false;if(!dead)paint();}
    }
    function assimilate(s){
        if(!s||s.error)throw Error(s?.error||'状态读取失败');
        const previousAccount=cfg?.subs?.find(x=>x.active),activeAccount=s.subs?.find(x=>x.active);
        cfg=s;online=!!s.online;
        if(delayProfile!==(s.profile||'')){
            if(delayProfile)saveDelayCache();resetTestView();
            delayProfile=s.profile||'';delays=readDelayCache(delayProfile);exitFor.clear();benchInfo.textContent='';
            v6Labels.clear();v6Active.clear();v6Key='';v6Info.textContent='';
            resetReads=true;needGroups=true;
            if(detailsNear&&online)connectDetails();
        }
        publish(s);kit.setChip(badge,online?'核心在线':'核心停止',online?'pos':'neutral',true);
        if(previousAccount&&activeAccount&&previousAccount.file!==activeAccount.file)readQuota(activeAccount);
    }
    function modeFeedback(text,tone){
        clearTimeout(noticeTimer);
        for(const label of [modeNotice,popupNotice]){
            label.textContent=text;
            label.dataset.tone=tone;
        }
        if(tone!=='busy')noticeTimer=setTimeout(()=>{noticeTimer=0;paintGame();},tone==='error'?5000:2250);
    }
    function syncAfterMode() {
        // The status reply already contains the selectors. Let the controls
        // unlock before any optional node list work, preserving the scroll position.
        clearTimeout(syncTimer);
        needGroups=true;
        syncTimer=setTimeout(()=>{
            if(dead||busy||!online||!detailsNear||document.hidden||!needGroups||fetching)return;
            needGroups=false;
            groupStamp=Date.now();
            loadGroups(false,cfg?.selectors);
        },200);
    }
    function strip(kind,caption,values){
        const bar=el('div','mg-mode-tabs mg-mode-choices');
        bar.setAttribute('role','group');
        bar.setAttribute('aria-label',caption);
        for(const [value,label] of values){
            const b=button(label,'mw-button',()=>{
                if(gameHeld()||dead||busy||!allowed||!cfg||b.getAttribute('aria-pressed')==='true')return;
                applyingMode=b;
                clearTimeout(syncTimer);
                modeFeedback('正在切换至'+label+'…','busy');
                operation(async()=>{
                    try{
                        const was=online;
                        if(kind==='policy')await native('switch_rule_mode',{rule_mode:value});
                        else await native('switch_run_mode',{run_mode:value},90000);
                        let s=await state();
                        if(kind==='tun'&&was&&!s.online){
                            modeFeedback('等待内核重新启动…','busy');
                            for(let i=0;i<6&&!s.online&&!dead;i++){
                                await new Promise(resolve=>setTimeout(resolve,1400));
                                if(!dead)s=await state();
                            }
                        }
                        if(dead)return;
                        assimilate(s);
                        const actual=kind==='policy'?(s.policy||'').toLowerCase():tunValue(s);
                        if(actual!==value)throw Error('模式回读不一致，请刷新');
                        modeFeedback(label+(online?'已生效':'已保存，内核未运行'),'success');
                        msg.textContent='';
                        last=online?Date.now():0;
                        syncAfterMode();
                    }catch(error){
                        modeFeedback('切换失败，请检查内核状态','error');
                        throw error;
                    }finally{
                        applyingMode=null;
                    }
                });
            });
            b.dataset.kind=kind;
            b.dataset.value=value;
            b.setAttribute('aria-pressed','false');
            if(kind==='tun'){
                b.title=restartHint;
                b.setAttribute('aria-description',restartHint);
            }
            bar.append(b);
            strips.push(b);
        }
        return el('div','mg-mode-field',[el('span','mg-panel-label',caption),bar]);
    }
    function applyChoice(name){
        if(gameHeld()||!canApply(name)||busy||fetching||!online||!allowed||!catalog.includes(name))return;
        const chosenGroup=group.value,previous=now;
        pendingName=name;
        return operation(async()=>{
            const result=await choose(chosenGroup,name,previous,true);
            if(!result.ok){await loadChoices(true);throw Error(result.error||'节点切换失败');}
            now=result.now;pendingName='';
            const latest=await state().catch(()=>null);
            if(latest&&!latest.error)assimilate(latest);else last=0;
            alignGroupSubscription();
            msg.textContent=result.active?'当前出口 · '+result.leaf:'直连模式 · 已保存组内节点 '+now;
        });
    }
    const applyNode=button('应用节点','mg-action mg-node-apply',()=>applyChoice(pendingName));
    applyNode.title='应用所选节点，也可直接双击节点行';
    const collate=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
    const compare=(a,b)=>collate.compare(a,b);
    const columns=[['name','名称'],['ipv6','IPv6 状态'],['latency','延迟'],['port','端口'],['kind','类型'],['net','传输'],['tls','TLS'],['sub','来源']];
    const headers=new Map(),outlet=el('span','mg-outlet-name');
    let sortKey='name',direction=1,catalog=[],targets=[],catalogGroup='',metadata=new Map(),delays=new Map(),delayProfile='',exitFor=new Map(),testing=false;
    for(const [key,label] of columns){
        const arrow=el('span','mg-sort-arrow');arrow.setAttribute('aria-hidden','true');
        const caption=el('span','mg-sort-label',key==='ipv6'?[el('span','mg-sort-long',label),el('span','mg-sort-short','IPv6')]:label);
        caption.append(arrow);
        const b=button(caption,'mg-sort-key',()=>{
            direction=sortKey===key?-direction:1;sortKey=key;renderList();
        });
        b.setAttribute('aria-label',label);
        const th=el('th','mg-col-'+key,b);th.scope='col';header.append(th);headers.set(key,{th,b,arrow,label});
    }
    const benchInfo=el('small','mg-caption');benchInfo.setAttribute('role','status');
    const v6Labels=new Map(),v6Active=new Set(),v6Info=el('small','mg-caption mg-v6-info');
    let v6Key='',v6Running=false;
    v6Info.setAttribute('role','status');
    let classes=new Map(),region='',plan='',ordered=[],drawn=0;
    let jobReadAt=0;
    const filters=el('div','mg-country-panel');filters.id='mg-country-options';filters.hidden=true;
    const filterLabel=el('span','mg-control-label','国家 / 方案');
    const quick=el('div','mg-country-quick'),filterToggle=button([filterLabel,kit.chevron()],'mg-action mg-country-toggle',()=>{
        filters.hidden=!filters.hidden;filterToggle.setAttribute('aria-expanded',String(!filters.hidden));
    });
    filterToggle.setAttribute('aria-expanded','false');filterToggle.setAttribute('aria-controls',filters.id);
    function matches(name,r=region,p=plan){
        const c=classes.get(name);return (!r||c?.region===r)&&(!p||c?.plans.includes(p));
    }
    function setFilter(r,p){
        region=r;plan=p;if(pendingName&&!matches(pendingName))pendingName='';
        const wasOpen=!filters.hidden;filters.hidden=true;filterToggle.setAttribute('aria-expanded','false');
        renderFilters();renderList();if(wasOpen)filterToggle.focus({preventScroll:true});
    }
    function renderFilters(){
        const places=new Map(),plans=new Map();
        for(const n of catalog){
            const c=classes.get(n);if(!c)continue;
            if(c.region&&(!plan||c.plans.includes(plan)))places.set(c.region,(places.get(c.region)||0)+1);
            if(!region||c.region===region)for(const p of c.plans)plans.set(p,(plans.get(p)||0)+1);
        }
        if((region&&!places.has(region))||(plan&&!plans.has(plan))){region='';plan='';return renderFilters();}
        function chipButton(label,active,fn,count){
            const b=button(label,'mg-filter-chip',fn);b.setAttribute('aria-pressed',String(active));
            if(count!=null)b.append(el('small','',String(count)));return b;
        }
        function filterGroup(label,options,value,select){
            if(!options.size)return null;
            const buttons=el('div','mg-filter-set',[chipButton('全部',!value,()=>select(''))]);
            buttons.setAttribute('role','group');buttons.setAttribute('aria-label',label);
            for(const [key,count] of [...options].sort((a,b)=>compare(a[0],b[0])))
                buttons.append(chipButton(key,key===value,()=>select(key),count));
            return el('div','mg-filter-section',[el('b','',label),buttons]);
        }
        filters.replaceChildren(...[filterGroup('国家 / 地区',places,region,r=>setFilter(r,plan)),
            filterGroup('线路方案',plans,plan,p=>setFilter(region,p))].filter(Boolean));
        filterToggle.disabled=!catalog.length;
        filterLabel.textContent=[region,plan].filter(Boolean).join(' · ')||'国家 / 方案';
        const common=[...places.keys()].sort((a,b)=>a.localeCompare(b,'zh-CN'));
        const shortcuts=[...new Set(common)].filter(r=>places.has(r)).slice(0,5);
        quick.replaceChildren(chipButton('全部',!region&&!plan,()=>setFilter('','')));
        for(const r of shortcuts)quick.append(chipButton(r,r===region,()=>setFilter(r,plan)));
    }
    function family(name){
        const n=name.normalize('NFKC').trim().replace(/^[\s·|_-]+/u,'');
        const prefix=n.split(/\s+[|｜/·]\s+|[｜|]/u)[0].replace(/[\s_-]*\d+(?:\s*(?:号|線|线|节点|节点机))?$/u,'').trim();
        return prefix||n||'其他';
    }
    function readDelayCache(profile){
        try{
            const o=JSON.parse(sessionStorage.getItem('mashiro.profile-delays')||'{}');
            if(o.profile===profile&&Array.isArray(o.values))return new Map(o.values.slice(0,1024).filter(([,v])=>v&&Date.now()-v.at>=0&&Date.now()-v.at<86400000));
        }catch(e){}return new Map();
    }
    function saveDelayCache(){
        try{sessionStorage.setItem('mashiro.profile-delays',JSON.stringify({profile:delayProfile,values:[...delays].filter(x=>x[1].status!=='pending').slice(0,1024)}));}catch(e){}
    }
    function renderDelay(name,b){
        const leaf=exitFor.get(name)||name,v=pendingTests.has(leaf)?{status:'pending'}:delays.get(leaf),tag=b.closest('tr')?.querySelector('.mg-delay-tag');if(!tag)return;
        const policy=nodes.policyLabel(leaf);
        if(policy){tag.textContent=policy;tag.dataset.latency='policy';tag.title='内置策略 · '+leaf;return;}
        tag.textContent=v?.ms>0?v.ms+' ms':({pending:'测量中',timeout:'超时',failed:'不可达',removed:'已移除',offline:'未测'})[v?.status]||'未测';
        tag.dataset.latency=v?.ms>0?(v.ms<200?'fast':v.ms<500?'medium':'high'):(v?.status||'na');
        tag.title=(leaf!==name?'组内线路 '+leaf+' · ':'')+(v?.at?new Date(v.at).toLocaleTimeString('zh-CN')+' · HTTPS 204':tag.textContent);
    }
    let expandedName='';
    function fieldValue(name,key){
        if(key==='name')return name;
        if(key==='ipv6'){
            const cap=capability(name);return cap?.rank??null;
        }
        if(key==='latency'){
            const leaf=exitFor.get(name)||name;return nodes.policyLabel(leaf)?null:delays.get(leaf)?.ms||null;
        }
        if(key==='kind'&&(name==='DIRECT'||name==='REJECT'))return name;
        return metadata.get(name)?.[key]||null;
    }
    function sortedCatalog(){
        return catalog.filter(n=>matches(n)).sort((a,b)=>{
            if(sortKey==='name')return direction*(compare(family(a),family(b))||compare(a,b));
            const x=fieldValue(a,sortKey),y=fieldValue(b,sortKey);
            if(x==null||y==null)return x==null&&y==null?compare(a,b):x==null?1:-1;
            const cmp=sortKey==='latency'||sortKey==='port'||sortKey==='ipv6'?x-y:compare(x,y);
            return direction*cmp||compare(a,b);
        });
    }
    function showDetails(name,tr,toggle){
        const old=body.querySelector('.mg-node-details');
        if(old){
            old.previousElementSibling?.querySelector('.mg-detail-toggle')?.setAttribute('aria-expanded','false');
            old.remove();
        }
        expandedName=expandedName===name?'':name;
        if(!expandedName)return;
        const values=el('dl','mg-node-properties');
        for(const [key,label] of [['host','服务器地址'],...columns.filter(([key])=>!['ipv6','latency','name'].includes(key))]){
            const value=fieldValue(name,key);
            values.append(el('div','',[el('dt','',label),el('dd','',value??'—')]));
        }
        const cap=capability(name);
        if(cap){
            values.append(el('div','',[el('dt','','节点入口'),el('dd','',entryFamily(name))]),
                el('div','',[el('dt','','IPv6 出口'),el('dd','',cap.description)]));
        }
        const td=el('td','',values);td.colSpan=columns.length;
        tr.after(el('tr','mg-node-details',td));toggle.setAttribute('aria-expanded','true');
    }
    function renderList(keepScroll=false){
        if(dead)return;
        const scroll=keepScroll?list.scrollTop:0,limit=keepScroll?Math.max(24,drawn):24,reopen=expandedName;
        ordered=sortedCatalog();drawn=0;
        for(const [key,{th,b,arrow,label}] of headers){
            const active=sortKey===key;
            th.setAttribute('aria-sort',active?(direction===1?'ascending':'descending'):'none');
            arrow.textContent=active?(direction===1?'↑':'↓'):'↕';
            b.title='按'+label+(active&&direction===1?'降序':'升序')+'排列';
        }
        expandedName='';rowButtons.clear();body.replaceChildren();appendRows(limit);
        if(!ordered.length){
            const empty=el('td','mg-empty-nodes',!online?'核心启动后显示节点':fetching?'正在读取节点…':'没有符合条件的节点');
            empty.colSpan=columns.length;body.append(el('tr','',empty));
        }
        groupInfo.textContent=(region||plan?ordered.length+' / ':'')+catalog.length+' 项';
        compactCount.textContent=groupInfo.textContent;
        if(reopen&&rowButtons.has(reopen)){
            const tr=rowButtons.get(reopen).closest('tr');showDetails(reopen,tr,tr.querySelector('.mg-detail-toggle'));
        }
        list.scrollTop=scroll;
    }
    function appendRows(limit){
        const end=Math.min(ordered.length,limit),frag=document.createDocumentFragment();
        for(const name of ordered.slice(drawn,end)){
            const tr=el('tr','mg-node-record');
            const pick=()=>{
                if(busy||fetching||!online||!allowed)return;
                pendingName=canApply(name)?name:'';paint();
            };
            const b=button(null,'mg-node-choice',pick);
            b.setAttribute('aria-label',name);b.title=name+' · 单击选择，双击应用';
            tr.dataset.name=name;
            const marker=el('i','mg-node-dot');marker.setAttribute('aria-hidden','true');
            b.append(marker,el('span','mg-node-copy',[el('span','mg-node-name',name),el('small','mg-node-state')]));
            const more=button('···','mg-detail-toggle',()=>showDetails(name,tr,more));more.title='连接信息';
            more.setAttribute('aria-label','查看 '+name+' 的连接信息');more.setAttribute('aria-expanded','false');
            tr.append(el('td','mg-col-name',el('div','mg-node-identity',[b,more])));
            for(const [key] of columns.slice(1)){
                if(key==='ipv6'){
                    tr.append(el('td','mg-col-ipv6',[el('small','mg-v6-tag',el('span','')),el('span','mg-v6-placeholder','—')]));
                    renderCapability(name,b);continue;
                }
                if(key==='latency'){
                    tr.append(el('td','mg-col-latency',el('span','mg-delay-tag')));continue;
                }
                const value=fieldValue(name,key),cell=el('td','mg-col-'+key,value??'—');
                if(value!=null)cell.title=String(value);
                tr.append(cell);
            }
            tr.addEventListener('click',e=>{if(!e.target.closest('button')&&!window.getSelection()?.toString())pick();});
            frag.append(tr);rowButtons.set(name,b);renderDelay(name,b);
        }
        body.append(frag);drawn=end;paint();
    }
    function rowAt(target){
        if(target.closest('.mg-detail-toggle'))return null;
        return target.closest('tr.mg-node-record');
    }
    body.addEventListener('dblclick',event=>{
        const row=rowAt(event.target);
        if(row&&event.button===0){event.preventDefault();applyChoice(row.dataset.name);}
    });
    // Touch browsers do not consistently synthesize dblclick. Count only two
    // nearby taps on the same row and discard gestures that turn into scrolls.
    let lastTap=null;
    body.addEventListener('pointercancel',()=>{lastTap=null;});
    body.addEventListener('pointerup',event=>{
        if(event.pointerType!=='touch'||!event.isPrimary)return;
        const row=rowAt(event.target),time=event.timeStamp;
        if(!row){lastTap=null;return;}
        if(lastTap?.row===row&&time-lastTap.time<=360&&Math.hypot(event.clientX-lastTap.x,event.clientY-lastTap.y)<=18){
            lastTap=null;applyChoice(row.dataset.name);
        }else lastTap={row,time,x:event.clientX,y:event.clientY};
    });
    function locateNow(focus=false){
        if(!catalog.includes(now))return;
        if(!matches(now)){region='';plan='';renderFilters();}
        renderList();const i=ordered.indexOf(now);if(i>=drawn)appendRows(i+16);
        const b=rowButtons.get(now),tr=b.closest('tr');
        list.scrollTop+=tr.getBoundingClientRect().top-list.getBoundingClientRect().top-header.getBoundingClientRect().height-3;
        if(focus)b.focus({preventScroll:true});
    }
    const locate=button('定位已选','mg-action mg-locate',()=>locateNow(true));
    list.addEventListener('scroll',()=>{
        if(drawn<ordered.length&&list.scrollHeight-list.clientHeight-list.scrollTop<list.clientHeight/2)appendRows(drawn+24);
    },{passive:true});
    const pendingTests=new Set(),groupTests=new Map(),testErrors=new Map();
    let launching=false,stopping='',finishedJob='';
    const nodeMonitor=measurements.watch('nodes',acceptProbeState,text=>{
        if(!dead){testErrors.set(nodeMonitor.state.group||group.value,text);paintTestSummary();}
    });
    const v6Monitor=measurements.watch('ipv6',acceptCapabilities,text=>{if(!dead)v6Info.textContent=text;});
    function entryFamily(name){
        const m=metadata.get(name)||{},h=m.host||'',r=v6Labels.get(exitFor.get(name)||name);
        const type=h.includes(':')?'IPv6 地址':/^\d+\.\d+\.\d+\.\d+$/.test(h)?'IPv4 地址':h?'域名':'未知';
        const family={ip4:'IPv4 地址',ip6:'IPv6 地址',a:'DNS 仅 A',aaaa:'DNS 仅 AAAA',dual:'DNS 有 A 和 AAAA',unknown:'DNS 未确认'}[r?.entry]||type;
        const pref={dual:'双栈',ipv4:'仅 IPv4',ipv6:'仅 IPv6','ipv4-prefer':'优先 IPv4','ipv6-prefer':'优先 IPv6'}[r?.preference||m.ip_preference]||(h?'随核心设置':'');
        return [family,pref].filter(Boolean).join(' · ');
    }
    function capability(name){
        if(nodes.policyLabel(name))return null;
        const leaf=exitFor.get(name)||name;
        if(nodes.policyLabel(leaf)||(!exitFor.has(name)&&/^(select(or)?|url-?test|fallback|load-?balance|smart|relay)$/i.test(metadata.get(name)?.kind||'')))return null;
        const r=v6Labels.get(leaf),tcp=r?.status==='ok',udp=r?.udp6==='ok';
        const status=v6Active.has(leaf)||testing&&pendingTests.has(leaf)?'pending':tcp&&udp?'both':tcp?'tcp':udp?'udp':r?.status||'unknown';
        const labels={both:['TCP + UDP','TCP+UDP'],tcp:['TCP','TCP'],udp:['UDP','UDP'],v6_failed:['未通过','未通过'],offline:['离线','离线'],removed:['已移除','移除'],pending:['检测中','检测中'],unknown:['待测','待测']};
        const [label,short]=labels[status]||labels.unknown;
        const tc=r?tcp?'IPv6 HTTPS 已通过'+(r.evidence?'（'+r.evidence+'）':''):r.status==='offline'?'常规和 IPv6 HTTPS 都未通过':'IPv6 HTTPS 本轮未通过':'';
        const uc=r?{ok:'IPv6 UDP 已收到有效回包',no_reply:'IPv6 UDP 快测窗口内未收到回包',v6_failed:'IPv4 UDP 可用，IPv6 UDP 本轮未通过',unreachable:'两种地址的 UDP 探测都未收到回包',disabled:'节点配置关闭 UDP',untested:'IPv6 UDP 尚未验证'}[r.udp6||'untested']:'';
        const description=[leaf!==name?'组内出口 '+leaf:'',tc,uc,r?.at?new Date(r.at).toLocaleString('zh-CN',{hour12:false}):status==='pending'?'正在检测':'当前订阅尚无检测记录'].filter(Boolean).join(' · ');
        const rank={both:0,tcp:1,udp:2,v6_failed:3,offline:4,removed:5}[status]??null;
        return {label,short,status,description,rank};
    }
    function renderCapability(name,b){
        const cell=b.closest('tr')?.querySelector('.mg-col-ipv6'),tag=cell?.querySelector('.mg-v6-tag');if(!tag)return;
        const cap=capability(name);tag.hidden=!cap;cell.querySelector('.mg-v6-placeholder').hidden=!!cap;
        if(!cap)return;
        tag.dataset.state=cap.status;tag.dataset.short=cap.short;tag.firstElementChild.textContent=cap.label;
        tag.title=cap.description+' · 入口 '+entryFamily(name);tag.setAttribute('aria-label','IPv6 '+cap.label+'，'+cap.description);
    }
    function acceptCapabilities(s,rows){
        if(dead||!cfg||s.profile&&s.profile!==delayProfile)return;
        const key=[s.profile,s.revision].join('|');
        if(key!==v6Key){v6Labels.clear();v6Key=key;}
        v6Active.clear();for(const n of s.active||[])v6Active.add(n);
        for(const r of rows)if(typeof r.name==='string'&&r.at>=(v6Labels.get(r.name)?.at||0))v6Labels.set(r.name,r);
        v6Running=s.status==='running';
        for(const [name,b] of rowButtons)renderCapability(name,b);
        if(sortKey==='ipv6'&&!v6Running)renderList(true);else paint();
    }
    function resetTestView(){
        testing=false;pendingTests.clear();groupTests.clear();testErrors.clear();stopping='';finishedJob='';
    }
    function paintTestSummary(){
        const g=group.value, job=nodeMonitor.state;
        const matching=job.profile===delayProfile&&job.group===g;
        const looking=g&&g===catalogGroup&&(!fetching||targets.length>0);
        const snapshot=v6Monitor.state;
        const latest=matching&&job.status==='done'?job:groupTests.get(g);
        const sameRun=latest?.total===targets.length&&(!snapshot.revision||latest.revision===snapshot.revision);
        const matchRun=matching&&testing;
        const nowTime=Date.now();
        const recent=row=>Number.isFinite(row?.at)&&nowTime-row.at>=-60000&&nowTime-row.at<86400000;
        let latency='',ipv6='';
        if(looking){
            if(matchRun){
                latency=job.total?'测速 '+job.done+' / '+job.total:'正在读取本组节点…';
                if(job.quick_ipv6&&job.tcp_done!=null)ipv6='IPv6 检测 '+job.tcp_done+' / '+job.total;
            }else if(sameRun){
                const timing=latest.elapsed?' · '+(latest.elapsed/1000).toFixed(1)+' 秒':'';
                latency='已测 '+latest.done+' / '+latest.total+' · '+latest.success+' 可用'+timing;
            }else if(targets.length){
                const tested=targets.map(n=>delays.get(n)).filter(row=>recent(row)&&row.status!=='removed');
                const available=tested.filter(row=>row.ms>0).length;
                latency=tested.length?'已测 '+tested.length+' / '+targets.length+' · '+available+' 可用':'延迟待测';
            }
            const checked=targets.map(n=>v6Labels.get(n)).filter(row=>recent(row)&&['ok','v6_failed','offline'].includes(row.status));
            const udp=checked.filter(row=>['ok','v6_failed','no_reply','unreachable'].includes(row.udp6));
            if(!ipv6&&checked.length)ipv6='IPv6 TCP '+checked.filter(row=>row.status==='ok').length+' / '+checked.length;
            if(!ipv6&&sameRun&&latest.quick_ipv6&&latest.tcp_done)ipv6='IPv6 TCP '+(latest.tcp_success||0)+' / '+latest.tcp_done;
            if(!ipv6&&targets.length)ipv6='IPv6 待测';
            if(!matchRun&&udp.length)ipv6+=' · UDP 历史 '+udp.filter(row=>row.udp6==='ok').length+' / '+udp.length;
        }
        if(testErrors.has(g))latency=testErrors.get(g);
        else if(matching&&job.status==='stopped')latency='测速已停止 · '+job.done+' / '+(job.total||0);
        else if(matching&&job.status==='error'&&job.error)latency=job.error;
        if(!launching&&benchInfo.textContent!==latency)benchInfo.textContent=latency;
        if(v6Info.textContent!==ipv6)v6Info.textContent=ipv6;
        benchInfo.title=sameRun&&latest.started?'测试于 '+new Date(latest.started+(latest.elapsed||0)).toLocaleString('zh-CN'):'';
    }
    function acceptProbeState(s,items,caughtUp){
        if(dead||!cfg||s.profile&&s.profile!==delayProfile)return;
        jobReadAt=performance.now();
        const wasTesting=testing,affected=new Set(pendingTests);pendingTests.clear();testing=s.status==='running';
        if(s.group){
            testErrors.delete(s.group);
            if(s.status==='done')groupTests.set(s.group,s);
        }
        if(s.revision){
            const key=[s.profile,s.revision].join('|');
            if(key!==v6Key){v6Labels.clear();v6Key=key;}
        }
        for(const name of s.active||[]){pendingTests.add(name);affected.add(name);}
        for(const r of items){
            if(typeof r.name!=='string'||!Number.isFinite(r.at)||Date.now()-r.at>86400000)continue;
            if(r.at>=(delays.get(r.name)?.at||0))delays.set(r.name,{ms:r.ms||null,status:r.status,at:r.at});
            if(r.tcp6&&r.at>=(v6Labels.get(r.name)?.at||0))
                v6Labels.set(r.name,{...r,status:r.tcp6});
            affected.add(r.name);
        }
        for(const [name,b] of rowButtons)if(affected.has(exitFor.get(name)||name)){renderDelay(name,b);renderCapability(name,b);}
        if(!testing&&s.id&&caughtUp&&finishedJob!==s.id){
            finishedJob=s.id;
            saveDelayCache();
            if(wasTesting&&detailsNear)v6Monitor.connect(true);
            if(sortKey==='latency'||sortKey==='ipv6')renderList(true);
            else paint();
        }
        else paint();
    }
    const bench=button('一键测延迟','mg-action mg-bench',async()=>{
        if(!probeAllowed||!online||dead||launching)return;
        const selectedGroup=group.selectedOptions[0]?.value;
        if(testing&&nodeMonitor.state.group!==selectedGroup)return;
        if(!testing&&(!selectedGroup||selectedGroup!==catalogGroup||fetching))return;
        launching=true;testErrors.delete(selectedGroup);paint();
        try{
            if(testing){stopping=nodeMonitor.state.id;await nodeMonitor.stop();return;}
            benchInfo.textContent='正在请求 Mihomo 测试 '+nodes.groupLabel(selectedGroup)+'…';
            stopping='';await nodeMonitor.start({group:selectedGroup,profile:delayProfile});
        }catch(e){if(!dead){stopping='';testErrors.set(selectedGroup,e.message||'策略组测速失败');}}
        finally{launching=false;if(!dead)paint();}
    });
    const reload=button([kit.refreshIcon(),el('span','mg-refresh-label','刷新节点')],'mg-action mg-reload-nodes',async()=>{msg.textContent='';await loadGroups(false);});
    async function loadChoices(first){
        const serial=++nodeEpoch,g=group.value;
        const changed=g!==catalogGroup;
        if(changed){
            catalogGroup=g;catalog=[];targets=[];classes.clear();metadata.clear();exitFor.clear();region='';plan='';expandedName='';
            selectSubscription(cfg?.subs?.find(s=>s.group===g)?.file||'');
        }
        if(!online||!g){catalog=[];targets=[];fetching=false;renderFilters();renderList();return;}
        fetching=true;if(!catalog.length){renderFilters();renderList();}else paint();
        try{
            const collected=new Set(),details=new Map();let i=0,reported='';
            do{
                const data=await choices(g,i,'');if(dead||serial!==nodeEpoch||g!==group.value)return;
                if(!data.ok)throw Error(data.error||'读取节点失败');
                for(const n of Array.isArray(data.items)?data.items:[])collected.add(n);
                for(const [name,info] of Object.entries(data.details||{}))if(collected.has(name))details.set(name,info);
                reported=data.now||'';
                if(data.next>=data.total)break;
                if(data.next<=i)throw Error('节点页游标无效');i=data.next;
            }while(true);
            {
                const currentJob=nodeMonitor.state;
                const hasSummary=jobReadAt>0 && performance.now()-jobReadAt<2000 &&
                    currentJob.group===g && currentJob.profile===delayProfile && currentJob.status==='done';
                const [previous,summary]=await Promise.all([
                    priorTests(g).catch(()=>null),
                    hasSummary ? {ok:true,state:currentJob} : measurements.groupSummary(g).catch(()=>null)
                ]);
                if(dead||serial!==nodeEpoch||g!==group.value)return;
                if(summary?.ok&&summary.state?.group===g&&summary.state.started>=(groupTests.get(g)?.started||0))
                    groupTests.set(g,summary.state);
                exitFor=new Map(Object.entries(previous?.refs||{}));
                for(const x of Array.isArray(previous?.rows)?previous.rows:[]){
                    const at=Date.parse(x.time),age=Date.now()-at,leaf=exitFor.get(x.name)||x.name;
                    if(Number.isFinite(age)&&age>=-60000&&age<86400000&&collected.has(x.name)&&(!delays.has(leaf)||at>(delays.get(leaf).at||0))){
                        delays.set(leaf,{at,ms:x.ms>0?x.ms:null,status:x.ms>0?'ok':'failed'});
                    }
                }
            }
            catalog=[...collected].filter(n=>!nodes.isNotice(n,details.get(n)));metadata=details;
            targets=catalog.filter(n=>!nodes.isPolicy(n,details.get(n))&&!exitFor.has(n));
            classes=new Map(catalog.map(n=>[n,nodes.classify(n,details.get(n))]));
            const changedExit=now!==reported;
            now=reported;if(!catalog.includes(pendingName)||!canApply(pendingName))pendingName='';
            if(changed||changedExit)alignGroupSubscription();
            renderFilters();
            if(first&&catalog.includes(now))locateNow();
            else renderList(!first);
        }catch(e){if(serial===nodeEpoch){msg.textContent=e.message||'读取节点失败';}}
        finally{if(serial===nodeEpoch&&!dead){fetching=false;paint();}}
    }


    async function loadGroups(reset,knownGroups){
        if(!online||dead)return;const serial=++nodeEpoch,old=group.value;
        try{
            const data=Array.isArray(knownGroups)?{ok:true,groups:knownGroups}:await groups();
            if(dead||serial!==nodeEpoch)return;if(!data.ok)throw Error(data.error);
            const available=Array.isArray(data.groups)?data.groups:[];
            group.replaceChildren();for(const g of available)option(group,g.name,nodes.groupLabel(g.name));
            const values=available.map(x=>x.name);
            const preferred=values.includes(old)?old:values.includes(rememberedGroup)?rememberedGroup:'';
            const next=preferred||(cfg?.policy==='global'&&values.includes('GLOBAL')?'GLOBAL':
                values.includes(cfg?.main)?cfg.main:values.find(v=>v!=='GLOBAL')||values[0]||'');
            kit.setSelect(group,next);
            const changed=group.value!==old||reset;
            if(changed){pendingName='';now='';}
            await loadChoices(changed);
        }catch(e){if(!dead){needGroups=true;msg.textContent=e.message||'无法读取策略组';}}
    }
    group.addEventListener('change',()=>{
        if(group.value){
            rememberedGroup=group.value;
            try{localStorage.setItem(groupPreference,rememberedGroup);}catch(e){}
        }
        pendingName='';now='';testErrors.delete(group.value);loadChoices(true);
    });

    const quotaBox=el('div','mg-quotas'),scheduleLabel=el('span','mg-sub-schedule');
    const quotaFeedback=el('p','mg-oc-status');quotaFeedback.setAttribute('role','status');
    let queryingQuota=false;
    function selectSubscription(file){
        if(file===currentSub||!subs.options.length)return;
        currentSub=file;kit.setSelect(subs,file);quotaFeedback.textContent='';quota();
    }
    function alignGroupSubscription(){
        const accounts=cfg?.subs||[],leaf=exitFor.get(now)||now;
        const source=metadata.get(leaf)?.sub||'';
        const profile=cfg?.profile?.replace(/\.ya?ml$/i,'');
        const account=accounts.find(s=>s.group===group.value)||
            (group.value&&group.value===cfg?.main&&accounts.find(s=>s.file===profile))||
            (source&&accounts.find(s=>s.file===source||s.name===source||s.provider===source))||
            accounts.find(s=>s.group===now);
        selectSubscription(account?.file||'');
    }
    const quotaLifetime=15*60*1000,quotaCacheKey='mashiro.quota.v2';
    let sessionQuotas=[];
    try{
        const stored=JSON.parse(sessionStorage.getItem(quotaCacheKey)||'[]');
        if(Array.isArray(stored))sessionQuotas=stored.filter(r=>r&&Number.isFinite(r.attemptedAt)&&
            Date.now()>=r.attemptedAt&&Date.now()-r.attemptedAt<86400000).slice(0,8);
    }catch(e){}
    function known(value){
        return value!=null&&value!==''&&value!=='null'&&value!=='—';
    }
    function number(value){
        if(typeof value!=='number'&&!(typeof value==='string'&&/^-?\d+(?:\.\d+)?$/.test(value.trim())))return null;
        const n=Number(value);
        return Number.isFinite(n)?n:null;
    }
    function nativeAmount(exact,formatted){
        const value=number(exact);
        if(value!==null)return value;
        // OpenClash's filesize() uses 1024, although its labels say GB and MB.
        const m=/^(-?\d+(?:\.\d+)?)\s*([KMGTP]?)(?:i)?B$/i.exec(String(formatted||'').trim());
        return m?Number(m[1])*1024**(['','K','M','G','T','P'].indexOf(m[2].toUpperCase())):null;
    }
    function fromNotes(q){
        const plan=number(q?.plan_gb);
        const total=known(q?.total)?q.total:plan>0?plan+' GB':null;
        const capacity=nativeAmount(null,total), balance=nativeAmount(null,q?.remaining);
        const hasBalance=capacity>0&&balance!==null&&balance>=0&&balance<=capacity;
        return {remaining:known(q?.remaining)?q.remaining:null,total,
            used:hasBalance?hardware.quotaBytes(capacity-balance):null,
            remainingPercent:hasBalance?100*balance/capacity:null,
            daysLeft:q?.days_left??null,expires:q?.expire??null,resetDays:q?.reset??null,
            updatedAt:q?.updated_at?Number(q.updated_at)*1000:null};
    }
    function providerQuota(raw,fallback){
        if(raw.quota_note){
            const q=raw.quota_note;
            const age=q.updated_at?Math.max(0,Math.floor((Date.now()-q.updated_at*1000)/86400000)):0;
            return {...fromNotes({...q,total:q.total??fallback.total,remaining:q.remaining??fallback.remaining,
                expire:q.expire??fallback.expires,days_left:q.days_left==null?fallback.daysLeft:q.days_left-age,
                reset:q.reset==null?fallback.resetDays:q.reset>=age?q.reset-age:null}),fromRemark:true,name:raw.provider_name};
        }
        const remoteCapacity=nativeAmount(raw.total_bytes,raw.total);
        const capacity=remoteCapacity??nativeAmount(null,fallback.total);
        const used=nativeAmount(raw.used_bytes,raw.used);
        const available=used!==null||number(raw.remaining_bytes)!==null?nativeAmount(raw.remaining_bytes,raw.surplus):null;
        const balance=available??(capacity>0&&used!==null?capacity-used:nativeAmount(null,fallback.remaining));
        const unlimited=raw.total==='∞'||raw.surplus==='∞';
        let remainingPercent=null;
        if(!unlimited&&capacity>0&&balance!==null){
            // The native percentage is calculated before the displayed byte values are rounded.
            const fromAPI=number(raw.percent);
            const exactTotal=number(raw.total_bytes);
            const exactUsed=number(raw.used_bytes);
            const exactRemaining=number(raw.remaining_bytes)??(exactTotal!==null&&exactUsed!==null?exactTotal-exactUsed:null);
            if(exactTotal>0&&exactRemaining!==null)remainingPercent=100*exactRemaining/exactTotal;
            else if(available!==null&&fromAPI!==null&&fromAPI>=0&&fromAPI<=100)remainingPercent=fromAPI;
            else remainingPercent=100*balance/capacity;
            remainingPercent=Math.max(0,Math.min(100,remainingPercent));
        }
        const display=hardware.quotaBytes;
        const expiry=known(raw.expire)?raw.expire:fallback.expires;
        const days=raw.day_left==='∞'?'∞':number(raw.day_left)??fallback.daysLeft;
        const name=typeof raw.provider_name==='string'&&!/[/?#@]/.test(raw.provider_name)?raw.provider_name.slice(0,96):null;
        return {name,unlimited,remainingPercent,remaining:unlimited?null:balance!==null?display(Math.max(0,balance)):fallback.remaining,
            total:capacity>0&&!unlimited?(remoteCapacity>0?display(capacity):fallback.total):null,
            used:used!==null?display(used):capacity>0&&balance!==null&&balance<=capacity?display(capacity-balance):null,
            resetDays:number(raw.reset_days)??number(raw.reset)??fallback.resetDays,expires:expiry,daysLeft:days};
    }
    function readQuota(account,force=false,reload=false){
        const file=account.file,rev=account.quota_revision||'',now=Date.now(),key=JSON.stringify([file,rev]);
        let previous=quotaByFile.get(file);
        if(previous?.revision!==rev){
            previous=rev?sessionQuotas.find(r=>r.file===file&&r.revision===rev):null;
            if(previous)quotaByFile.set(file,previous);else quotaByFile.delete(file);
            publish({});
        }
        const pending=quotaRequests.get(key);
        if(pending){
            if((force&&!pending.force)||(reload&&!pending.reload))
                return pending.promise.then(()=>readQuota(account,force,reload));
            return pending.promise;
        }
        if(!force&&!reload&&previous&&now>=previous.attemptedAt&&now-previous.attemptedAt<quotaLifetime)return Promise.resolve(previous);
        const stillCurrent=()=>!dead&&cfg?.subs?.some(s=>s.file===file&&(s.quota_revision||'')===rev);
        const work=(async()=>{
            const localNote=note(file).then(q=>{
                if(q?.ok&&!previous?.checkedAt&&stillCurrent()){
                    const preview={...fromNotes(q),file,revision:rev};
                    quotaByFile.set(file,preview);publish({});
                    if(currentSub===file&&quotaNear)showQuota(account,preview);
                }
                return q;
            });
            const nativeQuota=()=>cfg?.guarded?native('sub_info_get',{filename:file,refresh:force?'1':'0'},45000):Promise.resolve({providers:[]});
            const request=force?nativeQuota():localNote.then(q=>q?.native_empty||nativeQuota(),nativeQuota);
            const [live,local]=await Promise.allSettled([request,localNote]);
            const info=fromNotes(local.status==='fulfilled'?local.value:null);
            const raw=live.status==='fulfilled'&&Array.isArray(live.value?.providers)?live.value.providers:[];
            const usable=raw.filter(r=>r&&typeof r==='object'&&
                (r.quota_note?.ok||[r.total,r.total_bytes,r.surplus,r.remaining_bytes,r.used,r.expire,r.day_left].some(known)));
            let record;
            if(usable.length){
                const checkedAt=live.value.checked_at?Number(live.value.checked_at)*1000:null;
                const providers=usable.slice(0,16).map(r=>providerQuota(r,usable.length===1?info:{}));
                record=providers.length===1?{...info,...providers[0],checkedAt,providers}:
                    {multiple:true,checkedAt,providers};
            }else{
                record=previous?.checkedAt?{...previous,stale:true}:{...info,stale:true};
            }
            const response=live.status==='fulfilled'?live.value:{};
            const latest={...record,stale:!!record.stale||!!response.stale,
                queryReason:response.reason||(force&&live.status==='rejected'?'query_failed':''),
                retryAt:Number(response.retry_at||0)*1000,
                file,revision:rev,attemptedAt:now};
            if(stillCurrent()){
                quotaByFile.set(file,latest);
                if(rev){
                    sessionQuotas=[latest,...sessionQuotas.filter(r=>r.file!==file)].slice(0,8);
                    try{sessionStorage.setItem(quotaCacheKey,JSON.stringify(sessionQuotas));}catch(e){}
                }
                publish({});
            }
            return latest;
        })().finally(()=>quotaRequests.delete(key));
        quotaRequests.set(key,{promise:work,force,reload});
        return work;
    }
    function showQuota(account,record){
        const details=record.providers||[record],items=[];
        for(const row of details){
            const name=typeof row.name==='string'&&!row.name.includes('://')?row.name:account.name;
            const line=[el('b','',name)];
            if(row.unlimited)line.push(el('span','','不限量'));
            else if(row.remaining){
                line.push(el('span','','剩余 '+row.remaining));
                if(!row.total)line.push(el('span','mg-caption','总量未提供'));
            }
            for(const [label,value] of [['已用',row.used],['总量',row.total],['到期',row.expires]]){
                if(known(value))line.push(el('span','',label+' '+value));
            }
            const term=hardware.subscriptionTerm(row.daysLeft);
            if(term)line.push(el('span','',term));
            if(row.resetDays!=null)line.push(el('span','','距重置 '+row.resetDays+' 天'));
            if(record.multiple){
                const providerBar=hardware.planBar(el);
                providerBar.update(row);line.push(providerBar.root);
            }
            items.push(el('div','mg-quota-line',line));
        }
        const timestamp=t=>new Date(t).toLocaleString('zh-CN',{hour12:false});
        const source=record.checkedAt?(record.stale?'上次成功查询 · ':record.fromRemark?'机场订阅备注 · 查询于 ':'OpenClash 查询于 ')+timestamp(record.checkedAt):
            record.updatedAt?'订阅备注 · 配置更新于 '+timestamp(record.updatedAt):'OpenClash 尚未提供用量';
        items.push(el('p','mg-caption',source));
        quotaBox.replaceChildren(...items);
    }
    function requestFeedback(reason,retryAt,httpCode){
        const message={provider_notice:'本地临时冷却',http_429:'机场返回 HTTP 429，已暂停重试',
            http_401:'机场要求重新授权',http_403:'机场拒绝访问',http_503:'机场暂时不可用',
            daily_budget:'此订阅已达滚动 24 小时请求上限',quota_cache:'刚查询过，已显示最近记录',
            duplicate_download:'刚尝试过下载，重复刷新已合并',in_progress:'已有请求在进行',
            query_failed:'用量查询失败，已保留之前的记录',no_usage_header:'机场未返回用量，已显示本地记录',
            config_rejected:'已下载，但 OpenClash 校验未通过，已保留原配置',
            download_failed:'下载失败，已保留原配置'}[reason];
        const time=retryAt>Date.now()?' · 可再次尝试于 '+new Date(retryAt).toLocaleString('zh-CN',{hour12:false}):'';
        const status=httpCode||(/^http_\d{3}$/.test(reason||'')?Number(reason.slice(5)):0);
        return (message||(status?'机场返回 HTTP '+status:''))+time;
    }
    async function quota(force=false,reload=false){
        const gen=++quotaEpoch,sub=subs.value;quotaTime=Date.now();
        const accounts=cfg?.subs||[],account=accounts.find(s=>s.file===sub);
        if(!account){
            scheduleLabel.textContent='';
            quotaBox.replaceChildren(el('span','mg-caption',accounts.length?'选择订阅查看用量':'尚未配置订阅'));
            publish({});return;
        }
        scheduleLabel.textContent=!cfg?.guarded?'本地用量 · 远程查询需安装订阅扩展':account.auto_update?
            Number.isInteger(account.update_hour)?'每天 '+String(account.update_hour).padStart(2,'0')+':00 自动更新':
            account.interval_min===2880?'每 2 天自动更新':account.interval_min?'每 '+account.interval_min+' 分钟更新':'已定时更新':'仅手动更新';
        publish({});
        const cached=quotaByFile.get(sub);
        if(cached)showQuota(account,cached);
        else quotaBox.replaceChildren(el('span','mg-caption','读取 OpenClash 订阅用量…'));
        const active=accounts.find(s=>s.active);
        if(active&&active.file!==sub)readQuota(active);
        const snapshot=await readQuota(account,force,reload);
        if(!dead&&gen===quotaEpoch&&sub===subs.value)showQuota(account,snapshot);
        return snapshot;
    }
    const refreshSub=button('刷新订阅','mg-action mg-sub-refresh',()=>operation(async()=>{
        if(!currentSub||!cfg?.guarded)return;
        const file=currentSub, account=cfg?.subs?.find(s=>s.file===file);
        const secondary=cfg?.profile?.replace(/\.ya?ml$/i,'')!==file;
        quotaFeedback.textContent='正在向 OpenClash 请求刷新订阅…';
        let response;
        try{response=await native('update_config',{filename:file,intent:'refresh_subscription',no_restart:!online||secondary?'1':'0'},190000);}
        catch(e){quotaFeedback.textContent=e.message||'订阅刷新请求失败';throw e;}
        if(response.status!=='success'){
            await quota(false,true);
            const note=quotaByFile.get(file);
            quotaFeedback.textContent=requestFeedback(response.reason,(Number(response.retry_at)||0)*1000||note?.retryAt,response.http_code)||
                response.message||'OpenClash 订阅更新失败';
            throw Error(quotaFeedback.textContent);
        }
        quotaFeedback.textContent=response.http_code===304?'机场确认订阅内容未变化':'订阅下载完成，正在同步 OpenClash 状态…';
        if(account?.provider&&online&&secondary){
            const result=await refreshProvider(file);
            if(!result.ok){quotaFeedback.textContent=result.error;throw Error(result.error);}
        }
        assimilate(await state());
        await quota(false,true);
        if(online)await loadGroups(false,cfg.selectors);
        quotaFeedback.textContent=response.http_code===304?'机场确认订阅内容未变化':'OpenClash 订阅刷新完成';
        msg.textContent='OpenClash 已完成订阅更新';
    }));
    subs.addEventListener('change',()=>{currentSub=subs.value;quotaFeedback.textContent='';quota();lock(busy);});
    const reQuota=button('查询用量','mg-action',async()=>{
        if(busy||queryingQuota||!currentSub||!cfg?.guarded)return;
        queryingQuota=true;paint();quotaFeedback.textContent='正在向 OpenClash 请求查询用量…';
        try{
            const snapshot=await quota(true);
            if(snapshot?.file===currentSub)quotaFeedback.textContent=requestFeedback(snapshot.queryReason,snapshot.retryAt)||
                (snapshot.checkedAt?'用量已更新':'机场未返回用量，已显示本地记录');
        }catch(e){quotaFeedback.textContent=e.message||'用量查询失败';}
        finally{queryingQuota=false;if(!dead)paint();}
    });
    function modePair(){
        const policy=strip('policy','流量策略',[['rule','规则'],['global','全局'],['direct','直连']]);
        const control=strip('tun','接管方式',[['','常规'],['-tun','TUN'],['-mix','混合']]);
        return el('div','mg-mode-pair',[policy,control]);
    }
    const modeSlot=el('div','mg-mode-slot',modePair());
    const heading=box.querySelector('.mg-head');
    const identity=el('div','mg-console-name',[heading.querySelector('.mw-card-icon'),heading.querySelector('.mw-card-heading')]);
    const gameControl=heading.querySelector('.mg-game-control');
    modeSlot.prepend(badge);
    if(gameControl)modeSlot.append(gameControl);
    heading.prepend(identity);
    heading.append(modeSlot);
    const popupNotice=el('span','mg-mode-feedback',restartHint);
    popupNotice.setAttribute('role','status');
    const popup=el('div','mg-mode-popup');
    popup.setAttribute('popover','auto');
    popup.setAttribute('role','group');
    popup.setAttribute('aria-label','OpenClash 快速切换');
    function closeModes(){
        if(popup.hidePopover && popup.matches(':popover-open'))popup.hidePopover();
    }
    function quickModes(anchor){
        if(!popup.showPopover||dead)return false;
        if(popup.matches(':popover-open'))return true;
        if(!cfg)update(false);
        const rect=anchor.getBoundingClientRect();
        if(!popup.hasChildNodes()){
            popup.append(modePair(),el('div','mg-game-quick',[popupNotice,makeGameButton()]));
            paint();
        }
        popup.showPopover();
        const width=popup.offsetWidth,height=popup.offsetHeight;
        const x=Math.max(8,Math.min(innerWidth-width-8,rect.right-width));
        const y=Math.max(8,Math.min(innerHeight-height-8,rect.bottom+8));
        popup.style.left=x+'px';
        popup.style.top=y+'px';
        popup.querySelector('[aria-pressed=true]:enabled')?.focus({preventScroll:true});
        return true;
    }
    group.setAttribute('aria-label','策略组');reload.setAttribute('aria-label','刷新节点');reload.title='刷新节点';
    const chooseArea=el('section','mg-studio-card mg-node-area',[
        el('div','mg-node-toolbar',[el('h3','',['策略组',el('span','mg-toolbar-suffix','节点')]),kit.selectWrap(group,'mg-group-control'),groupInfo,reload,bench]),
        el('div','mg-filter-line',[filterToggle,quick,compactCount]),filters,
        list,el('div','mg-group-summary',[benchInfo,v6Info]),
        el('div','mg-list-commit',[el('div','mg-selection-info',[selection,outlet,el('small','mg-gesture-hint','双击节点可直接应用')]),locate,applyNode])
    ]);
    list.addEventListener('keydown',e=>{
        if(!e.target.closest('.mg-node-choice'))return;
        if(drawn<ordered.length&&(e.key==='End'||(e.key==='ArrowDown'&&document.activeElement===rowButtons.get(ordered[drawn-1]))))appendRows(e.key==='End'?ordered.length:drawn+80);
        const order=[...rowButtons.values()],i=order.indexOf(document.activeElement);
        if(i<0||!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        const step=['ArrowDown','ArrowRight'].includes(e.key)?1:-1;
        const j=e.key==='Home'?0:e.key==='End'?order.length-1:(i+step+order.length)%order.length;
        e.preventDefault();order[j].focus();order[j].click();
    });
    const subsArea=el('section','mg-studio-card mg-sub-area',[el('div','mg-studio-head',[el('h3','','订阅与用量'),link('管理订阅 ↗','ocSub','mg-action')]),row('订阅 / 机场',subs),deskQuota.root,quotaBox,el('div','mg-sub-buttons',[refreshSub,reQuota,scheduleLabel]),quotaFeedback]);
    const logView=el('div','mg-log-view'),logStatus=el('span','mg-caption');
    logView.tabIndex=0;logView.setAttribute('role','region');logView.setAttribute('aria-label','最近 OpenClash 日志');
    const logs=method('logs'),logFeedback=el('span','mg-log-feedback');
    logFeedback.setAttribute('role','status');
    let logLines=[],logEpoch=0,clearing=false,feedbackTimer=0;
    function feedback(text){
        clearTimeout(feedbackTimer);logFeedback.textContent=text;
        feedbackTimer=setTimeout(()=>{logFeedback.textContent='';},2800);
    }
    const copyLogs=button('复制','mg-action mg-log-copy',async()=>{
        const lines=logLines.slice();
        if(lines.length)feedback(await telemetry.copyText(lines.join('\n'),copyLogs)?'已复制 '+lines.length+' 条':'复制受限，请选中日志后复制');
    });
    copyLogs.title='复制当前显示的运行日志';copyLogs.disabled=true;
    const clearLogs=button('清空','mg-action mg-log-clear',async()=>{
        if(!allowed||clearing)return;
        clearing=true;logEpoch++;clearLogs.disabled=true;
        try{
            await native('del_log',{type:'core'});
            if(dead)return;
            logLines=[];logSig='';copyLogs.disabled=true;logStatus.textContent='最近 0 条';
            logView.replaceChildren(el('span','mg-caption','暂无运行日志'));feedback('运行日志已清空');
        }catch(e){if(!dead)feedback('清空失败，请重试');}
        finally{clearing=false;clearLogs.disabled=!allowed;logStamp=0;if(!dead)refreshLogs(true);}
    });
    clearLogs.title='清空此设备上的 OpenClash 运行日志';clearLogs.disabled=!allowed;
    async function refreshLogs(force=false){
        if(dead||document.hidden||!inView||paused||clearing||logBusy||(!force&&Date.now()-logStamp<6000))return;
        logBusy=true;const epoch=logEpoch;
        try{
            const data=await logs();if(dead||paused||epoch!==logEpoch)return;if(!data.ok)throw Error();
            const lines=Array.isArray(data.lines)?data.lines:[],signature=JSON.stringify(lines);
            if(signature!==logSig){
                const follow=logView.scrollHeight-logView.scrollTop-logView.clientHeight<18||!logSig;logSig=signature;logLines=lines;copyLogs.disabled=!lines.length;
                const frag=document.createDocumentFragment();
                for(const l of lines){
                    const m=/time="([^"]+)"\s+level=(\w+)\s+msg="(.*)$/.exec(l);
                    const line=el('div','mg-log-entry');const level=m?.[2]||'log';
                    const clock=m?.[1]?new Date(m[1]):null;
                    const hh=clock&&!Number.isNaN(clock.getTime())?clock.toLocaleTimeString('zh-CN',{hour12:false}):'';
                    line.dataset.level=level;line.append(el('small','',hh+(hh?' · ':'')+level.toUpperCase()),el('span','',m?m[3].replace(/"$/,''):l));frag.append(line);
                }
                if(!lines.length)frag.append(el('span','mg-caption','暂无运行日志'));
                logView.replaceChildren(frag);if(follow)logView.scrollTop=logView.scrollHeight;
            }
            logStatus.textContent='最近 '+lines.length+' 条';
        }catch(e){if(!dead&&epoch===logEpoch)logStatus.textContent='日志暂不可读';}
        finally{logBusy=false;if(epoch===logEpoch)logStamp=Date.now();}
    }
    const pause=button('暂停','mg-action',()=>{paused=!paused;pause.textContent=paused?'继续':'暂停';pause.setAttribute('aria-pressed',String(paused));if(!paused)refreshLogs(true);});
    const logArea=el('section','mg-studio-card mg-log-area',[el('div','mg-log-head',[el('div','mg-log-title',[el('h3','','运行日志'),logStatus,logFeedback]),el('div','mg-log-tools',[pause,copyLogs,clearLogs,link('完整日志 ↗','ocLog','mg-action')])]),logView]);
    const studio=el('div','mg-studio-columns',[chooseArea,el('div','mg-studio-side',[subsArea,logArea])]);
    box.append(gameInfo,studio,msg,popup);
    let overviewTimer=0,logsTimer=0;
    const visibleObserver=new IntersectionObserver(rows=>{
        inView=rows[0].isIntersecting;
        clearTimeout(logsTimer);
        if(inView)logsTimer=setTimeout(()=>refreshLogs(),850+kit.quietDelay());
    });
    visibleObserver.observe(logArea);
    function connectDetails(){
        nodeMonitor.connect(resetReads);
        // Recent combined measurements already carry per-node IPv6 results.
        // Fetch the separate historical run after the primary list is usable.
        v6Monitor.connect(resetReads,460);
        resetReads=false;
    }
    function openDetails(){
        if(gameHeld()||dead||document.hidden||!detailsNear||!online)return;
        const wait=kit.quietDelay();
        if(wait>0){
            overviewTimer=setTimeout(openDetails,Math.ceil(wait)+10);
            return;
        }
        connectDetails();
        if(needGroups||Date.now()-groupStamp>120000){
            needGroups=false;
            groupStamp=Date.now();
            loadGroups(!catalogGroup,Date.now()-last<30000?cfg?.selectors:null);
        }
    }
    const detailObserver=new IntersectionObserver(entries=>{
        for(const entry of entries){
            if(dead)return;
            if(entry.target===subsArea){
                quotaNear=entry.isIntersecting;
                if(quotaNear&&currentSub&&!document.hidden)quota();
                continue;
            }
            detailsNear=entry.isIntersecting;
            clearTimeout(overviewTimer);
            if(!detailsNear){
                nodeMonitor.suspend();v6Monitor.suspend();
                continue;
            }
            if(!online||document.hidden)continue;
            overviewTimer=setTimeout(openDetails,kit.quietDelay());
        }
    },{rootMargin:'120px 0px'});
    detailObserver.observe(chooseArea);detailObserver.observe(subsArea);
    function lock(on){busy=on;paint();}
    async function update(force,confirmed){
        if(!gameHeld())refreshLogs();
        if(dead||loading||busy||gameBusy()||(!force&&Date.now()-last<30000))return;
        const gen=stateGeneration;loading=true;const was=online,oldCfg=cfg;
        try{
            const [s,g]=confirmed?[confirmed,null]:await Promise.all([state(),gameSupported?gameStatus().catch(()=>null):null]);
            if(dead||gen!==stateGeneration||busy)return;
            if(g?.state)observeGame(g);
            if(!confirmed)assimilate(s);
            const subsList=Array.isArray(s.subs)?s.subs:[];
            const accountsChanged=!oldCfg||JSON.stringify(s.subs)!==JSON.stringify(oldCfg.subs);
            if(accountsChanged){
                const previous=subs.value;subs.replaceChildren();
                if(subsList.length){option(subs,'','选择订阅');subs.lastElementChild.disabled=true;}
                for(const i of subsList)option(subs,i.file,i.name);
                const rememberedAccount=rememberedGroup&&subsList.find(i=>i.group===rememberedGroup);
                currentSub=subsList.find(i=>i.file===previous)?.file||
                    (!oldCfg?rememberedAccount?.file||subsList.find(i=>i.active)?.file||subsList[0]?.file:'')||'';
                kit.setSelect(subs,currentSub);subs.disabled=!subsList.length;
            }
            if(accountsChanged||Date.now()-quotaTime>=quotaLifetime){
                if(detailsNear||quotaNear)quota();
                else{
                    quotaTime=Date.now();
                    const active=subsList.find(i=>i.active);
                    if(active)readQuota(active);
                }
            }
            if(!online){
                catalog=[];targets=[];classes.clear();metadata.clear();nodeEpoch++;group.replaceChildren();option(group,'','核心未运行');now='';pendingName='';fetching=false;region='';plan='';renderFilters();renderList();
            }
            last=Date.now();paint();
            const policyChanged=was&&oldCfg?.policy!==s.policy;
            const changedElsewhere=policyChanged||oldCfg?.leaf!==s.leaf||oldCfg?.profile!==s.profile;
            if(!was||force||changedElsewhere)needGroups=true;
            if(online&&detailsNear&&(needGroups||(!pendingName&&!testing&&Date.now()-groupStamp>120000))){
                if(!was&&oldCfg&&oldCfg.profile===s.profile)connectDetails();
                needGroups=false;groupStamp=Date.now();await loadGroups(!was||policyChanged,s.selectors);
            }
        }catch(e){if(!dead){msg.textContent=e.message||'OpenClash 控制不可用';last=Date.now();}}
        finally{loading=false;}
    }
    renderFilters();paint();
    return {box,update,quickModes,closeModes,gameHeld,
        syncGame(phase){
            if(!phase||dead||changingGame||gameBusy()||phase===game?.state)return;
            if(!game&&phase==='off')return;
            if(phase==='entering'||phase==='leaving'){
                stateGeneration++;observeGame({state:phase,owned:true});paint();
            }else update(true);
        },resume(){
        if(game&&!gameBusy())update(false);
        if(cfg&&online&&detailsNear)openDetails();
    },dispose(){
        dead=true;nodeMonitor.dispose();v6Monitor.dispose();
        nodeEpoch++;quotaEpoch++;stateGeneration++;logEpoch++;
        clearTimeout(overviewTimer);clearTimeout(logsTimer);clearTimeout(feedbackTimer);
        clearTimeout(noticeTimer);clearTimeout(syncTimer);clearTimeout(watchGame);
        visibleObserver.disconnect();detailObserver.disconnect();
    }};
}
return baseclass.extend({panel:panel});


