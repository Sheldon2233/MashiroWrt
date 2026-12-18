'use strict';
'require baseclass';
'require rpc';
'require mashiro.sharedUi as kit';

const call=(method,params=[])=>rpc.declare({object:'mashiro.measure',method,params,reject:true,nobatch:true});
const read=call('status',['kind','id','cursor','group']);
const groupSummary=group=>read('nodes','',0,group);
const startNodes=call('start_nodes',{group:true,profile:true}),startWAN=call('start_wan',['mode','region']);
const stopNodes=call('stop_nodes',['id']),stopWAN=call('stop_wan',['id']);

// Requests are serialized per card. The router owns the job, so reopening the
// dashboard or changing the visible group cannot truncate a measurement.
function watch(kind,changed,onError){
    let state={kind,status:'idle'},cursor=0,timer=0,version=0,dead=false,reading=false,again=false,enabled=false;
    function schedule(ms){
        clearTimeout(timer);
        if(!dead&&enabled&&!document.hidden)timer=setTimeout(refresh,ms);
    }
    async function refresh(){
        clearTimeout(timer);
        if(dead||!enabled||document.hidden)return;
        if(reading){again=true;return;}
        reading=true;const token=version;
        try{
            const data=await read(kind,state.id||'',cursor);
            if(dead||token!==version)return;
            if(!data.ok||!data.state)throw Error(data.error||'测速状态读取失败');
            state=data.state;cursor=data.next||0;changed(state,Array.isArray(data.rows)?data.rows:[],!data.more);
            if(data.more)schedule(0);else if(state.status==='running')schedule(650);
        }catch(e){
            if(!dead&&token===version){onError(e.message||'测速状态暂不可读');if(state.status==='running')schedule(1800);}
        }finally{
            reading=false;if(again){again=false;schedule(0);}
        }
    }
    function connect(reset=false,delay=0){
        enabled=true;
        if(reset){version++;cursor=0;}
        if(delay>0 && state.status!=='running')schedule(delay);
        else refresh();
    }
    function suspend(){
        enabled=false;again=false;clearTimeout(timer);
    }
    async function start(args){
        const token=++version;clearTimeout(timer);
        let r;
        if(kind==='nodes')r=await startNodes({group:args.group,profile:args.profile});
        else r=await startWAN(args.mode,args.region);
        if(dead||token!==version)return;
        if(!r.ok||!r.state){refresh();throw Error(r.error||'启动测速失败');}
        state=r.state;cursor=0;changed(state,[],true);schedule(0);
    }
    async function stop(){
        const id=state.id;if(!id||state.status!=='running')return;
        const cancel=kind==='nodes'?stopNodes:stopWAN;
        const r=await cancel(id);
        if(!dead&&!r.ok)throw Error(r.error||'停止测速失败');
        if(!dead)schedule(0);
    }
    function visible(){if(document.hidden)clearTimeout(timer);else if(enabled)refresh();}
    document.addEventListener('visibilitychange',visible);
    return {connect,suspend,start,stop,get state(){return state;},dispose(){
        dead=true;version++;clearTimeout(timer);document.removeEventListener('visibilitychange',visible);
    }};
}

function internetCard(allowed){
    const {el,card,button}=kit;
    const regions={cn:'国内',intl:'国外'},modes={short:'简短',full:'完整'};
    const results=new Map();
    let region='cn',mode='short',current={status:'idle'},acting=false,stopID='',actionMessage='',runningID='';
    try{
        if(sessionStorage.getItem('mashiro.wan-region')==='intl')region='intl';
        const saved=JSON.parse(sessionStorage.getItem('mashiro.wan-results')||'{}');
        for(const key of Object.keys(regions))if(saved[key]?.region===key&&saved[key]?.id)results.set(key,saved[key]);
    }catch(e){}
    const message=el('span','mg-speed-message'),note=el('span','mg-speed-note'),edge=el('span','mg-speed-edge');
    message.setAttribute('role','status');note.setAttribute('role','status');
    const test=button('开始简测','mg-action mg-wan-start',operate);test.dataset.variant='primary';
    const box=card('网络测速',test,{icon:'bolt',tone:'info'});box.classList.add('mg-wan-test');box.id='mg-wan-test';
    function options(title,entries,key,onPick){
        const bar=el('div','mw-seg mg-mode-tabs mg-speed-options '+(key==='mode'?'mg-speed-plans':'mg-speed-regions'));
        bar.setAttribute('role','group');bar.setAttribute('aria-label',title);
        for(const [value,label] of Object.entries(entries)){
            const b=button(label,'mg-speed-plan',()=>{
                if(acting||current.status==='running')return;
                onPick(value);actionMessage='';paint(current);
            });
            b.dataset[key]=value;bar.append(b);
        }
        return {bar,field:el('div','mg-speed-option-field',[el('span','mg-speed-option-label',title),bar])};
    }
    const target=options('测速地区',regions,'region',v=>{
        region=v;try{sessionStorage.setItem('mashiro.wan-region',v);}catch(e){}
    });
    const profile=options('采样方式',modes,'mode',v=>{mode=v;});
    const limit=el('span','mg-speed-cap'),tiles=el('div','mg-speed-tiles'),fields={};
    for(const [key,label,unit] of [['down','下载','Mbps'],['up','上传','Mbps'],['rtt','往返延迟','ms'],['jitter','抖动','ms'],['loss','ICMP 丢包','%']]){
        const number=el('b','mg-speed-number','—'),unitNode=el('small','mg-speed-unit',unit);
        const caption=el('span','mg-speed-label',label);
        const tile=el('div','mg-speed-tile',[caption,el('span','mg-speed-reading',[number,unitNode])]);
        const sample=key==='down'||key==='up'?el('span','mg-speed-sample'):null;
        if(sample)tile.append(sample);tile.dataset.measure=key;tiles.append(tile);fields[key]={number,tile,sample,caption};
    }
    const detail=el('span','mg-speed-detail'),loaded=el('span','mg-speed-loaded');
    const progress=el('progress','mg-speed-progress');progress.hidden=true;progress.setAttribute('aria-label','当前测速阶段');
    box.append(el('div','mg-speed-setup',[target.field,profile.field,limit]),el('div','mg-speed-line',[message,edge]),
        tiles,progress,el('div','mg-speed-foot',[detail,loaded,note]));
    const stageNames={prepare:'准备中',locate:'识别当前代理出口',connect:'选择当地测速站',latency:'测延迟与连通性',download:'正在测下载',upload:'正在测上传'};
    const statusNames={done:'已完成',partial:'部分完成',error:'测速失败',stopped:'已停止'};
    const monitor=watch('wan',paint,text=>{note.textContent=text;});
    function metric(key,value){
        fields[key].number.textContent=Number.isFinite(value)?value.toFixed(key==='loss'&&Number.isInteger(value)?0:1):'—';
    }
    function paint(s){
        current=s;
        const running=s.status==='running';
        if(running){runningID=s.id;region=s.region||region;mode=s.mode||mode;}
        else if(runningID&&s.id===runningID){runningID='';mode='short';}
        if(!running&&s.id&&Object.hasOwn(regions,s.region)&&results.get(s.region)?.id!==s.id){
            results.set(s.region,s);
            try{sessionStorage.setItem('mashiro.wan-results',JSON.stringify(Object.fromEntries(results)));}catch(e){}
        }
        const legacy=!s.region&&s.id&&!running?s:null;
        const shown=running?s:results.get(region)||legacy;
        const r=shown?.wan||{},ping=r.ping||{},old=Boolean(shown&&!shown.region),blocked=running||acting||!allowed;
        for(const b of target.bar.children){b.setAttribute('aria-pressed',String(b.dataset.region===region));b.disabled=blocked;}
        for(const b of profile.bar.children){b.setAttribute('aria-pressed',String(b.dataset.mode===mode));b.disabled=blocked;}
        limit.textContent=mode==='full'?'最多 1 GB · 每方向目标 12 秒':'最多 50 MiB · 快速估算';
        limit.title=mode==='full'?'单次合计预算 1,000,000,000 字节。下载和上传各最多 448 MiB 载荷。达到时间或流量预算即结束。':'下载最多 32 MiB、上传最多 12 MiB 载荷，余量用于协议开销。';
        test.textContent=running?(stopID===s.id?'正在停止…':'停止测速'):(mode==='full'?'开始完整测速':'开始简测');
        test.disabled=!allowed||acting||(running&&stopID===s.id);
        const when=shown?.started?new Date(shown.started).toLocaleTimeString('zh-CN',{hour12:false}):'';
        const prior=old?'历史结果':regions[shown?.region];
        message.textContent=shown?[prior,modes[shown.mode]||'简短',running?(stageNames[shown.stage]||'测速中'):(statusNames[shown.status]||''),when].filter(Boolean).join(' · '):'暂无'+regions[region]+'测速结果';
        const proxied=!old&&(shown?.region||region)==='intl';
        let country=r.exit_country;
        if(country){try{country=new Intl.DisplayNames(['zh-CN'],{type:'region'}).of(country);}catch(e){}}
        const exit=[country,r.exit_city].filter(Boolean).join(' ');
        edge.textContent=proxied?(exit?[exit,r.server].filter(Boolean).join(' → '):'按当前代理出口就近选站'):
            [old?'Cloudflare':r.server,old?r.colo:null,'WAN IPv4 直连'].filter(Boolean).join(' · ');
        edge.title=proxied?[r.node,r.exit_ip?'出口网段 '+r.exit_ip:'',r.server_country?'测速站地区 '+r.server_country:''].filter(Boolean).join(' · '):'路由器通过 WAN 直接连接测速站';
        fields.loss.caption.textContent=proxied?'HTTPS 探测失败':'ICMP 丢包';
        const protocol=r.probe_method==='http'?'HTTP':'HTTPS',latency=r.app_ping||ping;
        fields.rtt.caption.textContent=proxied||r.app_ping?protocol+' 往返':'往返延迟';
        metric('down',r.down);metric('up',r.up);metric('rtt',latency.rtt);metric('jitter',latency.jitter);
        metric('loss',ping.received>0||(proxied&&ping.sent)?ping.loss:null);
        for(const key of ['down','up']){
            const ms=r[key+'_ms'],f=fields[key].sample;
            f.hidden=!ms;f.textContent=ms?'有效采样 '+(ms/1000).toFixed(ms<1000?2:1)+' 秒':'';
        }
        progress.hidden=!running;if(running){progress.removeAttribute('value');progress.title=message.textContent;}
        const payload=(r.down_bytes||0)+(r.up_bytes||0);
        const usage=r.test_bytes?'本次收发 '+(r.test_bytes/1048576).toFixed(1)+' MiB':'采样载荷 '+(payload/1048576).toFixed(1)+' MiB';
        detail.textContent=shown?[r.node,ping.sent?(proxied?'HTTPS 成功 ':'ICMP 回包 ')+ping.received+' / '+ping.sent:'',r.app_ping?protocol+' 成功 '+r.app_ping.received+' / '+r.app_ping.sent:'',usage,shown.elapsed?'共 '+(shown.elapsed/1000).toFixed(1)+' 秒':''].filter(Boolean).join(' · '):'';
        detail.title='含预热的采样载荷 '+(payload/1048576).toFixed(1)+' MiB。速率按预热后实际完成的字节和经过的时间计算。'+(Number.isFinite(r.wire_bytes)?'同期 WAN 总收发 '+(r.wire_bytes/1048576).toFixed(1)+' MiB，包含其他设备。':'');
        loaded.hidden=shown?.mode!=='full';const ms=v=>Number.isFinite(v)?v.toFixed(1)+' ms':'—';
        loaded.textContent=loaded.hidden?'':'负载延迟 · 下载 '+ms(r.down_rtt)+' / 上传 '+ms(r.up_rtt);
        const brief=['down','up'].some(k=>r[k+'_capped']&&r[k+'_ms']<3000);
        note.textContent=actionMessage||shown?.error||(running?'测试期间会占用 WAN 带宽':brief&&shown.mode==='short'?'已达到简测载荷上限，可用完整测速延长采样。':'');
        fields.jitter.tile.title='相邻有效 '+(proxied||r.app_ping?protocol:'ICMP')+' 响应 RTT 差值的平均数';
        fields.loss.tile.title=proxied?'经所选代理发起的 HTTPS 探测失败占比':(ping.sent?(ping.received?'同一测速站的 ICMP 回包 '+ping.received+' / '+ping.sent:'测速站未回应 ICMP，路径丢包率未知'):'向选定测速站发送 20 个 ICMP 回显请求');
    }
    async function operate(){
        if(!allowed||acting)return;
        acting=true;actionMessage='';paint(current);
        try{
            if(current.status==='running'){stopID=current.id;await monitor.stop();}
            else{stopID='';note.textContent='正在启动…';await monitor.start({mode,region});}
        }catch(e){stopID='';actionMessage=e.message||'测速操作失败';}
        finally{acting=false;paint(monitor.state);}
    }
    paint(current);
    return {box,connect:monitor.connect,suspend:monitor.suspend,dispose:monitor.dispose};
}
return baseclass.extend({watch,groupSummary,internetCard});
