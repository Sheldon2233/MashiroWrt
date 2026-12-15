'use strict';
import * as fs from 'fs';
const DIR='/opt/mashiro-metrics-v1', RUNTIME='/tmp/mashiro-telemetry', PERIOD=300, DAY=86400, MAXFILE=65536;
const fields=['epoch','down','up','lanOut','lanIn','cpu','ram','temp','ocCpu','ocBytes','disk','available','connections','threads','swapUsed','optAvailable','uptime','break','overlayAvailable','cached','emmcBytes','emmcAvailable','emmcOccupiedOrReservedPct','cpuUser','cpuSystem','cpuWait','cpuIdle','cpuSteal','memFree'];
function mounted(){
    return !!match(fs.readfile('/proc/mounts')||'',/(^|\n)\/dev\/[^ ]+ \/opt (ext[234]|btrfs|f2fs|xfs) rw[, ]/);
}
function safeDir(path){
    let st=fs.lstat(path);
    if(!st){fs.mkdir(path,448);st=fs.lstat(path);}
    return st?.type=='directory' && st.uid==0;
}
function bucket(ts){return int(ts/PERIOD)*PERIOD;}
function filename(b){return DIR+'/s'+b+'.ndjson';}
function ownFile(name){return match(name,/^s[0-9]{10}\.ndjson$/);}
function sweep(now){
    let first=bucket(now)-DAY;
    for(let n in fs.lsdir(DIR)||[]){
        if(!ownFile(n))continue;
        let b=int(substr(n,1,10));
        if((b<=first||b>bucket(now)) && fs.lstat(DIR+'/'+n)?.type=='file')fs.unlink(DIR+'/'+n);
    }
}
function pct(a,b){return b>0 ? max(0,min(100.0,100.0*a/b)):null;}
function rate(curr,prev,key,dt){return dt && curr?.up && prev?.up && curr.device==prev.device && curr[key]!=null && prev[key]!=null && curr[key]>=prev[key] ? int(8.0*(curr[key]-prev[key])/dt):null;}
function shortFloat(n){return n==null?null:int(n*100+0.5)/100.0;}
function row(s,p){
    let dt=p && p.boot==s.boot && s.monotime>p.monotime && s.monotime-p.monotime<=40 ? s.monotime-p.monotime : null;
    let ticks=dt?s.cpu.total-p.cpu.total:0;
    let avail=s.volumes['/opt']?.available!=null && s.volumes['/overlay']?.available!=null?s.volumes['/opt'].available+s.volumes['/overlay'].available:null;
    let result=[s.epoch,rate(s.networks.wan,p?.networks?.wan,'rx',dt),rate(s.networks.wan,p?.networks?.wan,'tx',dt),
        rate(s.networks.lan,p?.networks?.lan,'tx',dt),rate(s.networks.lan,p?.networks?.lan,'rx',dt),
        shortFloat(ticks?pct(ticks-s.cpu.idle+p.cpu.idle,ticks):null),shortFloat(pct(s.ram.total-s.ram.available,s.ram.total)),shortFloat(s.cpu.temp),
        shortFloat(ticks && s.clash.running && p.clash.instance==s.clash.instance?pct(s.clash.ticks-p.clash.ticks,ticks):null),s.clash.rss,
        shortFloat(pct(s.volumes['/overlay']?.used,s.volumes['/overlay']?.size)),s.ram.available,s.conntrack,s.clash.threads,
        s.ram.swapTotal-s.ram.swapFree,s.volumes['/opt']?.available,s.uptime,dt?0:1,s.volumes['/overlay']?.available,s.ram.cached,s.emmc,avail,(avail!=null?shortFloat(pct(s.emmc-avail,s.emmc)):null)];
    for(let i=0;i<5;i++)push(result,ticks && p.cpu.parts && s.cpu.parts?shortFloat(pct(s.cpu.parts[i]-p.cpu.parts[i],ticks)):null);
    push(result,s.ram.free);return result;
}
function appendRows(rows,now){
    if(!mounted()||!safeDir(DIR))return '数据分区未挂载';
    let parts={};
    for(let r in rows){
        if(r[0]<=now-DAY||r[0]>now||bucket(r[0])<=bucket(now)-DAY)continue;
        let k=''+bucket(r[0]); parts[k]=(parts[k]||'')+sprintf('%J\n',r);
    }
    for(let k,payload in parts){
        let file=filename(int(k)),st=fs.lstat(file);
        if(st && (st.type!='file'||st.uid!=0))return '归档文件异常';
        if((st?.size||0)+length(payload)>MAXFILE)return '分片达到容量上限';
        let f=fs.open(file,'a',384);
        if(!f)return '归档写入失败';
        let n=f.write(payload);f.close();if(n!=length(payload))return '归档写入不完整';
    }
    return '正常';
}
function recent(){
    let path=RUNTIME+'/snapshot.json',st=fs.lstat(path);
    if(st?.type!='file'||st.uid!=0||st.size<2||st.size>262144) return null;
    let age=time()-st.mtime;
    return age>=0 && age<40 ? fs.readfile(path) : null;
}
function record(getSample){
    if(!safeDir(RUNTIME))die('runtime directory unavailable');
    let tail=[],prev=null,lastSweep=null,status='等待写盘',lastDisk=null,delay=3000;
    // Recover the most recent file's timestamp before appending after a process restart.
    let lastEpoch=0;
    if(mounted()){
        let name=filename(bucket(time())),st=fs.lstat(name);
        if(st?.type=='file'&&st.size<=MAXFILE){
            let last=filter(split(fs.readfile(name)||'','\n'),x=>length(x));
            if(length(last))try{lastEpoch=json(last[-1])[0];}catch(e){}
        }
    }
    while(true){
        try {
            let s=getSample(), now=s.epoch;
            if(!s.boot || !s.ram.total || !s.cpu.total || now<1704067200){sleep(3000);continue;}
            if(now<lastEpoch && lastEpoch-now<PERIOD){sleep(3000);continue;}
            if(now==lastEpoch){sleep(1000);continue;}
            {
                let r=row(s,prev);lastEpoch=now;prev=s;
                push(tail,r);
                if(length(tail)>60)shift(tail);
            }
            if(lastSweep!=bucket(now) && mounted() && safeDir(DIR)){sweep(now);lastSweep=bucket(now);}
            status=(s.volumes['/opt']?.available||0)>=33554432 ? appendRows([tail[-1]],now) : '数据分区空间不足或未挂载';
            if(status=='正常')lastDisk=now;
            delay=s.ram.available<67108864?30000:(s.ram.available<134217728?10000:3000);
            // Serialize once per sample. Every authenticated viewer can read the
            // same complete wire response without decoding and re-encoding it.
            s.series=tail;s.archive={status:status,last:lastDisk};
            if(fs.writefile(RUNTIME+'/snapshot.next',sprintf('%J\n',s)))
                fs.rename(RUNTIME+'/snapshot.next',RUNTIME+'/snapshot.json');
        } catch(e){status='采样异常';}
        gc('collect');sleep(delay);
    }
}
function query(input){
    let now=time(),end=min(now,int(input.end||now)),start=max(now-DAY,int(input.start||end-3600));
    if(end<start || !mounted() || fs.lstat(DIR)?.type!='directory')return {ok:false,error:'时间区间无效或 /opt 未挂载'};
    let capacity=int(fs.readfile('/sys/block/mmcblk0/size')||0)*512;
    // The one-shot reader streams bounded shards. Only the final display bins
    // return to the interpreted RPC process, independent of the raw row count.
    let cmd=sprintf('/usr/libexec/mashiro-measure history %d %d %d %d',start,end,length(fields),capacity);
    let f=fs.popen(cmd,'r'), result=null;
    if(f){
        let data=f.read('all'),status=f.close();
        if(status==0 && data)try{result=json(data);}catch(e){}
    }
    if(type(result?.rows)!='array')return {ok:false,error:'历史数据读取失败'};
    return {ok:true,fields:fields,rows:result.rows,step:result.step,count:result.count,next:null,start:start,end:end};
}


export {fields,mounted,recent,record,query};
