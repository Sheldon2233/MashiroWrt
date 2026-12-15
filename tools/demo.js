async () => {
    const GiB = 2 ** 30, epoch = 1735736400;
    const stamp = epoch * 1000;
    Date.now = () => stamp;
    const volume = (size, used) => ({size:size*GiB, used:used*GiB, available:(size-used)*GiB});
    const series = Array.from({length:60}, (_,i) => {
        const pulse = Math.sin(i*0.51) ** 4;
        const load = 0.32 + pulse * 0.38 + Math.sin(i*0.21)*0.22;
        const rx = (15 + load*98 + 3*Math.sin(i*2.7))*1e6;
        const tx = (10 + pulse*16 + 12*Math.sin(i*.27)**2)*1e6;
        const cpu=5+load*22;
        return [epoch-(59-i)*3, rx, tx, rx*.91, tx*1.03, cpu, 32+4*Math.sin(i*.15),
            43+2.8*load+Math.sin(i*.29), 1.2, 72*2**20, 15, 2.5*GiB, 128, 8, 0, 41*GiB,
            3600+i*3, 0, GiB, GiB, 64*GiB, 43.25*GiB, 34, cpu-4.2, 4, .2, 100-cpu, 0, GiB];
    });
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
    function reply(method,arg){
        if(method==='quota_note')return {ok:true,remaining:arg==='demo'?'73.5 GB':'18 GB',
            total:arg==='demo'?'120 GB':'40 GB',days_left:28,reset:12,expire:'2025-01-29',
            updated_at:epoch-30,native_empty:{providers:[]}};
        if(method==='status'){
            if(arg==='wan')return {ok:true,state:speed};
            const rows=arg==='ipv6'?entries.map(e=>({...e,status:e.tcp6})):entries;
            return {ok:true,state:{...completed,kind:arg},rows,next:rows.length};
        }
        if(!(method in replies))throw Error('Unknown fixture method: '+method);
        return replies[method];
    };
    const modules = {
        rpc:{declare:({method})=>async arg=>reply(method,arg)},
        request:{request:async()=>{throw Error('Network disabled in the demo');}},
        ui:{},baseclass:{extend:o=>o},view:{extend:o=>o}
    };
    window.L={url:(...parts)=>'#'+parts.join('/'),resource:path=>'/'+path,env:{}};
    for(const name of ['designV2','selectUi','sharedUi','nodeCatalog','hardware','duskChart','telemetry','measurements','proxyDesk','duskLayout','dusk']){
        const source=await (await fetch((name==='dusk'?'/view':'')+'/mashiro/'+name+'.js')).text();
        const args={};
        for(const match of source.matchAll(/'require (?:mashiro\.)?(\w+)(?: as (\w+))?';/g)){
            args[match[2]||match[1]]=modules[match[1]];
        }
        modules[name]=new Function(...Object.keys(args),source)(...Object.values(args));
    }
    const root=modules.dusk.render(await modules.dusk.load());
    document.querySelector('#view').append(root);
}
