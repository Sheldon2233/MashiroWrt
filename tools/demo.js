async () => {
    const appearance=document.getElementById('argon-appearance');
    const trigger=appearance.querySelector('.argon-appearance-trigger');
    const themeOptions=document.getElementById('argon-appearance-options');
    const system=matchMedia('(prefers-color-scheme: dark)');
    function setMode(mode){
        const resolved=mode==='normal'?(system.matches?'dark':'light'):mode;
        appearance.dataset.mode=mode;
        document.documentElement.dataset.argonMode=resolved;
        for(const input of themeOptions.querySelectorAll('input'))input.checked=input.value===mode;
        themeOptions.hidden=true;
    }
    for(const [mode,text] of [['light','浅色'],['dark','深色'],['normal','跟随系统']]){
        const label=document.createElement('label'),input=document.createElement('input');
        label.className='argon-appearance-option';label.dataset.mode=mode;
        input.type='radio';input.name='theme';input.value=mode;
        input.onchange=()=>setMode(mode);
        label.append(input,text);themeOptions.append(label);
    }
    window.setDemoMode=setMode;
    setMode('light');
    system.onchange=()=>{if(appearance.dataset.mode==='normal')setMode('normal');};
    trigger.onclick=()=>{themeOptions.hidden=!themeOptions.hidden;};
    document.addEventListener('pointerdown',e=>{if(!appearance.contains(e.target))themeOptions.hidden=true;});
    document.addEventListener('keydown',e=>{if(e.key==='Escape')themeOptions.hidden=true;});
    const drawer=document.getElementById('mainmenu');
    document.querySelector('.showSide').onclick=()=>drawer.classList.toggle('active');
    document.addEventListener('pointerdown',e=>{
        if(!drawer.contains(e.target)&&!e.target.closest('.mg-drawer'))drawer.classList.remove('active');
    });
    const interactive=!!window.previewSources;
    const GiB = 2 ** 30, epoch = interactive?Math.floor(Date.now()/1000):1735736400;
    const stamp = epoch * 1000;
    if(!interactive)Date.now = () => stamp;
    const volume = (size, used) => ({size:size*GiB, used:used*GiB, available:(size-used)*GiB});
    const tick = i => {
        const pulse = Math.sin(i*0.51) ** 4;
        const load = 0.32 + pulse * 0.38 + Math.sin(i*0.21)*0.22;
        const rx = (13 + load*98 + 8*Math.sin(i*2.7))*1e6;
        const tx = (10 + pulse*16 + 12*Math.sin(i*.27)**2)*1e6;
        const cpu=5+load*22;
        return [epoch-(59-i)*3, rx, tx, rx*(.89+.1*Math.cos(i*.93)), tx*(1.05+.33*Math.cos(i*.7)), cpu, 32+4*Math.sin(i*.15),
            43+2.8*load+Math.sin(i*.29), 1.2, 72*2**20, 15, 2.5*GiB, 128, 8, 0, 41*GiB,
            3600+i*3, 0, GiB, GiB, 64*GiB, 43.25*GiB, 34, cpu-4.2, 4, .2, 100-cpu, 0, GiB];
    };
    const series = Array.from({length:60}, (_,i)=>tick(i));
    const sample = {
        epoch, series, boot:'demo',uptime:3760,monotime:3760,model:'ImmortalWrt',host:'Router',arch:'ARM64',
        ram:{total:4*GiB,available:4*GiB*(1-series.at(-1)[6]/100),free:1.7*GiB,cached:.9*GiB},
        cpu:{cores:4,temp:series.at(-1)[7],total:100,idle:86},clash:{running:true,installed:true,rss:72*2**20,threads:8},
        volumes:{'/rom':volume(.25,.25),'/overlay':volume(2,.75),'/opt':volume(60,18)},
        emmc:64*GiB, release:'ImmortalWrt · Demo',kernel:'6.6',conntrack:316,conntrackLimit:65536,
        networks:{
            lan:{up:true,device:'br-lan',ip:'192.0.2.1',mask:24,proto:'static'},
            wan:{up:true,device:'wan',gateway:'198.51.100.1',ip:'198.51.100.2',proto:'dhcp',
                 dns:['198.51.100.53'],speed:2500}
        },
        radios:['2g','5g'].map((band,i)=>({band,id:'radio'+i,channel:i?'44':'6',enabled:true,up:true,
            aps:[{id:'ap'+i,ssid:'Garden '+(i?'5':'2.4')+' GHz'}]})),
        archive:{status:'正常',last:epoch}
    };
    window.demoSample=sample;
    const hosted=document.documentElement.dataset.demo==='pages';
    if(interactive)sample.model=hosted?'在线演示 · 模拟数据':'ImmortalWrt · 1.2 离线预览';
    const ports=[
        ['WAN',2500,'Gateway','198.51.100.1'],['LAN1',2500,'Studio PC','192.0.2.10'],
        ['LAN2',1000,'Raspberry Pi','192.0.2.20'],['LAN3',100,'Lab NAS','192.0.2.30'],['LAN4',0]
    ].map(([label,speed,name,ip],index)=>({
        label,device:label.toLowerCase(),up:speed>0,speed,duplex:'full',
        hosts:name?[{name,ips:[ip],mac:'02:00:00:00:00:0'+(index+1)}]:[]
    }));
    const plans=['云杉演示','银杏演示'];
    const regions=['东京','新加坡','香港','首尔','悉尼','法兰克福','洛杉矶','伦敦'];
    const delays=[32,46,55,63,79,84,95,103,119,122,138,164,183,216,241,289];
    const entries=delays.map((ms,i)=>({
        name:regions[i%regions.length]+' · '+(i<8?'晨光':'星河')+' '+String(i%8+1).padStart(2,'0'),
        ms,at:stamp-12000,status:'ok',tcp6:[6,10,13].includes(i)?'v6_failed':'ok'
    }));
    const details=Object.fromEntries(entries.map(({name},i)=>[name,{
        host:'edge-'+i+'.example.org',kind:i%3===1?'Trojan':'VLESS',net:i%4===2?'WS':'TCP',
        tls:i%3===0?'REALITY':'TLS',port:i%4===2?8443:443,sub:'云杉'
    }]));
    const group='云杉 · 手动选择', leaf=entries[1].name;
    const state={online:true,guarded:true,profile:'demo.yaml',policy:'rule',run_mode:'redir-host-tun',
        leaf,scope:'默认策略',main:group,route:[group],selectors:[{name:group,now:leaf}],
        subs:plans.map((name,i)=>({name,file:i?'second':'demo',active:!i,group:i?'备用组':group,quota_revision:'demo'}))};
    const completed={id:'preview',profile:state.profile,group,revision:'demo',status:'done',
        started:stamp-14500,total:entries.length,done:entries.length,success:entries.length,elapsed:2500};
    const speed={id:'preview',region:'cn',mode:'short',status:'done',elapsed:3800,started:stamp-90000,
        wan:{server:'示例测速站',down:386.4,up:92.8,down_ms:680,up_ms:1040,down_bytes:32*2**20,
            up_bytes:12*2**20,ping:{rtt:12.6,jitter:1.8,loss:0,sent:20,received:20},down_rtt:23,up_rtt:18}};
    const lines=Array.from({length:10},(_,i)=>{
        const target=['api.example.org','media.example.net','docs.example.com','cdn.example.org'][i%4];
        const from=ports[1+i%3].hosts[0].ips[0];
        const route=i%3===1?'DIRECT':leaf;
        return 'time="'+new Date(stamp-(10-i)*2100).toISOString()+'" level=info msg="['+
            (i%3===0?'UDP':'TCP')+'] '+from+' → '+target+':443 · '+route+'"';
    });
    const replies = {
        snapshot:sample,state,settings:{partitions:[{index:1,name:'rootfs',size:2*GiB},{index:2,name:'data',size:60*GiB}],
            system:{id:'system',hostname:'Garden'},dhcp:{id:'lan',lease:'12h'},oc:{mode:'TUN',log:'info'},
            initial:{...sample,epoch:epoch-3600,cpu:5.8}},access:true,
        logs:{ok:true,lines},list:{ports,at:epoch},last_delays:{ok:true,rows:entries.map(e=>({...e,time:new Date(e.at).toISOString()}))},
        choices:{ok:true,items:entries.map(e=>e.name),total:entries.length,next:entries.length,now:leaf,details},
        groups:{ok:true,groups:state.selectors}
    };
    const second='银杏 · 手动选择';
    const alternate=entries.slice(0,8).map((e,i)=>({...e,name:regions[i]+' · 林间 0'+(i+1),ms:e.ms+12}));
    if(interactive){
        state.selectors.push({name:second,now:alternate[0].name});
        state.subs[1].group=second;
        alternate.forEach((e,i)=>{details[e.name]={...details[entries[i].name],sub:'银杏'};});
    }
    const list=g=>g===second?alternate:entries;
    let jobGroup=group,seq=0;
    const current=(name,kind)=>({...completed,kind,group:name,id:'sample-'+seq,
        total:list(name).length,done:list(name).length,success:list(name).length});
    const previewSettings={system:replies.settings.system,lan:replies.settings.dhcp,config:replies.settings.oc};
    sample.radios.forEach(r=>{previewSettings[r.id]=r;r.aps.forEach(a=>{previewSettings[a.id]=a;});});
    const aliases={leasetime:'lease',log_level:'log'};
    let gaming=false;
    state.udp4=true;state.udp6=true;sample.gamePhase='off';
    function reply(method,arg,b,c,d){
        if(method==='set_game'){
            gaming=arg===true;
            sample.gamePhase=gaming?'on':'off';
            state.online=sample.clash.running=!gaming;
            return {state:gaming?'entering':'leaving',owned:true};
        }
        if(method==='game_status')return {state:gaming?'on':'off',owned:gaming,hnat:true,v6:true,priority:gaming};
        if(interactive&&method==='snapshot'){
            const offset=3*Math.floor((Date.now()-stamp)/3000);
            if(offset>sample.epoch-epoch){
                sample.series=Array.from({length:60},(_,i)=>tick(i+offset/3));
                sample.epoch=epoch+offset;sample.uptime=sample.monotime=3760+offset;
                const last=sample.series.at(-1);
                sample.ram.available=sample.ram.total*(1-last[6]/100);sample.cpu.temp=last[7];
            }
        }
        if(method==='changes')return {};
        if(method==='get')return {value:previewSettings[b]?.[aliases[c]||c]};
        if(method==='set'){
            const obj=previewSettings[b];
            for(const [key,value] of Object.entries(c)){
                if(key==='disabled')obj.up=obj.enabled=value==='0';
                else obj[aliases[key]||key]=value;
            }
            sample.monotime+=.01;
            return {};
        }
        if(method==='history'){
            const rows=Array.from({length:180},(_,i)=>[Math.round(arg+(b-arg)*i/179),...tick(i*.65).slice(1)]);
            return {ok:true,start:arg,end:b,rows,count:180,step:Math.ceil((b-arg)/179)};
        }
        if(method==='choose'){
            const selector=state.selectors.find(s=>s.name===arg);
            if(!selector||!list(arg).some(e=>e.name===b))return {ok:false};
            selector.now=state.leaf=b;state.main=arg;state.route=[arg];
            state.subs.forEach(item=>{item.active=item.group===arg;});
            return {ok:true,now:b,leaf:b,active:state.policy!=='direct'};
        }
        if(method==='choices')return {ok:true,items:list(arg).map(e=>e.name),total:list(arg).length,
            next:list(arg).length,now:state.selectors.find(s=>s.name===arg)?.now,details};
        if(method==='last_delays')return {ok:true,rows:list(arg).map(e=>({...e,time:new Date(e.at).toISOString()}))};
        if(method==='start_nodes'){
            jobGroup=arg.group;seq++;
            list(jobGroup).forEach((e,i)=>{e.ms=Math.max(10,e.ms+Math.round(13*Math.cos(seq+i)));e.at=Date.now();});
            return {ok:true,state:{...current(jobGroup,'nodes'),status:'running',done:0,success:0}};
        }
        if(method==='start_wan'){
            speed.mode=arg;speed.region=b;speed.id='wan-'+(++seq);speed.started=Date.now();
            speed.wan={...speed.wan,down:(b==='cn'?420:175)+seq%18,up:b==='cn'?98:61,
                server:b==='cn'?'境内演示站':'境外演示站'};
            return {ok:true,state:{...speed,status:'running'}};
        }
        if(method==='quota_note')return {ok:true,remaining:arg==='demo'?'73.5 GB':'18 GB',
            total:arg==='demo'?'120 GB':'40 GB',days_left:28,reset:12,expire:new Date(stamp+28*86400000).toISOString().slice(0,10),
            updated_at:epoch-30,native_empty:{providers:[]}};
        if(method==='status'){
            if(arg==='wan')return {ok:true,state:speed};
            const g=d||jobGroup,items=list(g);
            const rows=arg==='ipv6'?items.map(e=>({...e,status:e.tcp6})):items;
            return {ok:true,state:current(g,arg),rows,next:rows.length};
        }
        if(!(method in replies))throw Error('Unknown fixture method: '+method);
        return replies[method];
    };
    async function simulate(action,{query:q}){
        const verb=action.split('/').at(-1);
        let data={};
        switch(verb){
            case 'switch_rule_mode':state.policy=q.rule_mode;break;
            case 'switch_run_mode':state.run_mode='redir-host'+q.run_mode;break;
            case 'sub_info_get':data={checked_at:sample.epoch,providers:[{quota_note:reply('quota_note',q.filename)}]};break;
            case 'update_config':data={status:'success',http_code:304};break;
            case 'del_log':lines.length=0;break;
            default:throw Error('此操作仅在已连接的路由器中可用');
        }
        if(interactive&&['update_config','sub_info_get'].includes(verb))tip('演示数据已刷新，未连接订阅服务');
        return {status:200,text:()=>JSON.stringify(data)};
    }
    let toastTimer;
    function tip(text){
        const bar=document.querySelector('.preview-tip')||document.createElement('div');
        bar.className='preview-tip';bar.setAttribute('role','status');bar.textContent=text;
        document.body.append(bar);clearTimeout(toastTimer);toastTimer=setTimeout(()=>bar.remove(),2800);
    }
    const modal=document.createElement('dialog');modal.className='preview-question';
    const ui={
        addNotification:(_,node)=>tip(node.textContent),
        showModal:(title,children)=>{
            const h=document.createElement('h3');h.textContent=title;
            modal.replaceChildren(h,...children);document.body.append(modal);modal.showModal();
        },
        hideModal:()=>modal.close(),
        changes:{renderChangeIndicator(){},apply(){
            document.querySelector('.mg-refresh')?.click();
            tip('仅本次预览生效，未更改路由器');
        }}
    };
    modal.oncancel=e=>{e.preventDefault();modal.querySelector('button')?.click();};
    const modules = {
        rpc:{declare:({method})=>async(...args)=>{
            if(interactive&&method.startsWith('start_'))await new Promise(res=>setTimeout(res,340));
            return structuredClone(reply(method,...args));
        }},
        request:{request:simulate},
        ui,baseclass:{extend:o=>o},view:{extend:o=>o}
    };
    const local=new Map(),memory={getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,String(v)),removeItem:k=>local.delete(k)};
    window.L={url:(...parts)=>'#'+parts.join('/'),resource:path=>'/'+path,env:{}};
    if(interactive)window.previewSources(modules,memory);
    else for(const name of ['designV2','selectUi','sharedUi','nodeCatalog','hardware','duskChart','telemetry','measurements','proxyDesk','duskLayout','dusk']){
        const source=await (await fetch((name==='dusk'?'/view':'')+'/mashiro/'+name+'.js')).text();
        const args={};
        for(const match of source.matchAll(/'require (?:mashiro\.)?(\w+)(?: as (\w+))?';/g)){
            args[match[2]||match[1]]=modules[match[1]];
        }
        modules[name]=new Function(...Object.keys(args),source)(...Object.values(args));
    }
    if(interactive){
        if(location.hash.startsWith('#app/')||location.hash==='#openclash')location.hash='overview';
        document.addEventListener('click',event=>{
            const a=event.target.closest('a');if(!a)return;
            const path=a.getAttribute('href')||'';
            if(!path.startsWith('#app/')&&!path.startsWith('#admin/'))return;
            event.preventDefault();event.stopPropagation();drawer.classList.remove('active');
            const key=path.split('/').at(-1);
            const route=({clash:'nodes',ocSub:'nodes',ocLog:'nodes',network:'topology',wifi:'wireless',ocSettings:'settings'})[key];
            if(!route||!a.closest('.mg-refnav'))return tip('这里仅展示模拟数据，原生管理页需要连接路由器');
            if(location.hash==='#'+route)window.dispatchEvent(new HashChangeEvent('hashchange'));
            else location.hash=route;
        },true);
    }
    const root=modules.dusk.render(await modules.dusk.load());
    document.querySelector('#view').append(root);
}
