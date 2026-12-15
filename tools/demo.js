async () => {
    const GiB = 2 ** 30, epoch = 1735689600;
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
        emmc:64*GiB,networks:{lan:{up:true,device:'br-lan'},wan:{up:true,device:'wan'}},
        radios:['2g','5g'].map((band,i)=>({band,id:'radio'+i,enabled:true,up:true,aps:[{ssid:'Demo '+(i?'5':'2.4')+' GHz'}]})),
        archive:{status:'正常',last:epoch}
    };
    const state = {online:true,guarded:true,profile:'demo.yaml',policy:'rule',run_mode:'redir-host-tun',
        leaf:'••••••',scope:'默认策略',main:'Demo',route:['Demo'],selectors:[{name:'Demo',now:'••••••'}],
        subs:[{name:'••••',file:'demo',active:true,quota_revision:'demo'}]};
    const replies = {
        snapshot:sample,state,settings:{partitions:[],system:{},dhcp:{},oc:{}},access:true,
        quota_note:{ok:true,remaining:'64 GB',total:'100 GB',native_empty:{providers:[]}},
        status:{status:'idle'},logs:{ok:true,lines:[]},list:{ports:[],hosts:[]},
        choices:{ok:true,items:['••••••'],total:1,next:1,now:'••••••'},groups:{ok:true,groups:state.selectors}
    };
    const modules = {
        rpc:{declare:({method})=>async()=>replies[method]||{}},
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
