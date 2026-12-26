'use strict';
'require baseclass';
'require mashiro.sharedUi as kit';
'require rpc';
'require ui';
'require mashiro.hardware as hw';
'require mashiro.duskChart as plot';

const archive=rpc.declare({object:'mashiro.dashboard',method:'history',params:['start','end'],reject:true});
const readPorts=rpc.declare({object:'mashiro.ports',method:'list',reject:true});
const fields=['epoch','down','up','lanOut','lanIn','cpu','ram','temp','ocCpu','ocBytes','disk','available','connections','threads','swapUsed','optAvailable','uptime','break','overlayAvailable','cached','emmcBytes','emmcAvailable','emmcOccupiedOrReservedPct','cpuUser','cpuSystem','cpuWait','cpuIdle','cpuSteal','memFree'];
function dots(rows,cols=fields){
    return (Array.isArray(rows)?rows:[]).map(r=>{
        const p={};cols.forEach((k,i)=>{p[k]=r[i];});p.time=p.epoch*1000;p.gap=!!p.break;return p;
    });
}
function charts({el,button,card,notify}){
    const root=el('section','mg-fourplots'), chartNodes={}, cache=new Map();
    let live=null,series=[],fallback=[],sampleTime=0,dead=false;
    const cardKeys=new Map();
    const visibility=new IntersectionObserver(entries=>{
        for(const entry of entries){
            const k=cardKeys.get(entry.target),g=chartNodes[k];
            if(!g)continue;
            g.visible=entry.isIntersecting;g.chart.setVisible(g.visible);
            if(g.visible&&!document.hidden){refreshRange(k,g);drawOne(k);}
        }
    },{rootMargin:'12px'});
    function timeBox(when){const d=new Date(when*1000);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19);}
    function query(a,b){
        const key=a+'/'+b;if(cache.has(key))return cache.get(key);
        const task=archive(a,b).then(data=>{
            if(!data.ok)throw Error(data.error||'归档读取失败');
            return {points:dots(data.rows,data.fields),bounds:[data.start*1000,data.end*1000],count:data.count,step:data.step};
        }).catch(e=>{cache.delete(key);throw e;});
        if(cache.size>=6)cache.delete(cache.keys().next().value);cache.set(key,task);return task;
    }
    const rangeOptions=[[0,'实时 · 1 分钟'],[300,'近 5 分钟'],[900,'近 15 分钟'],[3600,'近 1 小时'],[21600,'近 6 小时'],[86400,'近 24 小时'],[-1,'自选时段…']];
    function drawOne(k,force=false){
        const g=chartNodes[k];if(!g?.visible||dead||document.hidden)return;
        if(g.range===0&&!live)live=series?.length?dots(series):fallback.slice();
        const spec=plot.modes[k],rows=g.range===0?live:(g.result?.points||null),p=rows?.at(-1);
        const bounds=g.range===0?null:(g.result?.bounds||g.bounds);
        if(!force&&g.drawn===rows&&g.drawnBounds===bounds)return;
        g.drawn=rows;g.drawnBounds=bounds;
        spec.keys.forEach((key,i)=>{const t=plot.format(p?.[key],spec.unit);if(g.values[i].textContent!==t)g.values[i].textContent=t;});
        g.chart.update(rows||[],60,bounds);
        g.canvas.setAttribute('aria-label',g.title+'，'+g.select.selectedOptions[0].textContent+'。'+(g.range===0?'实时采样':g.result?g.result.count+' 个原始点':'等待读取'));
    }
    async function applyRange(k,n,a,b){
        const g=chartNodes[k],token=++g.serial,changed=g.range!==n||n===-1;
        if(changed){g.chart.clear();g.result=null;}
        g.range=n;kit.setSelect(g.select,String(n));
        for(const item of g.quick)item.setAttribute('aria-pressed',String(Number(item.dataset.seconds)===n));
        g.tools.classList.toggle('mg-long-range',!g.quick.some(item=>Number(item.dataset.seconds)===n));
        if(!n){g.result=null;g.bounds=null;g.message.textContent='';drawOne(k);return;}
        g.bounds=[a*1000,b*1000];g.loadedAt=sampleTime;g.message.textContent='读取中…';if(changed)drawOne(k);
        try{const result=await query(a,b);if(dead||token!==g.serial)return;g.result=result;
            g.message.textContent=result.count?'均值 · '+result.step+' 秒':'该时段暂无采样';drawOne(k);
        }catch(e){if(!dead&&token===g.serial){g.result=null;g.message.textContent='历史读取失败';drawOne(k);notify(e.message||String(e));}}
    }
    function custom(k){
        const g=chartNodes[k],latest=sampleTime||Math.floor(Date.now()/1000),a=el('input'),b=el('input');
        for(const f of [a,b]){f.type='datetime-local';f.step='1';f.min=timeBox(latest-86400);f.max=timeBox(latest);}
        a.value=timeBox(latest-3600);b.value=timeBox(latest);
        kit.setSelect(g.select,String(g.range));
        const msg=el('p','mg-caption');
        ui.showModal(g.title+' · 选择时段',[el('label','mg-field',['开始',a]),el('label','mg-field',['结束',b]),msg,el('div','right',[button('取消','btn',()=>ui.hideModal()),' ',button('确定','btn cbi-button-apply',()=>{
            const lo=Date.parse(a.value)/1000,hi=Date.parse(b.value)/1000;
            if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo>=hi||lo<latest-86400||hi>latest+1){msg.textContent='请选择最近一天内的有效时间段。';return;}
            ui.hideModal();applyRange(k,-1,Math.floor(lo),Math.floor(hi));
        })])]);
    }
    for(const [k,title] of Object.entries({wan:'WAN 流量',lan:'LAN 流量',resources:'CPU / RAM',temp:'处理器温度'})){
        const select=el('select','mg-chart-time');select.setAttribute('aria-label',title+'时间范围');
        for(const [n,label] of rangeOptions){const o=el('option','',label);o.value=String(n);select.append(o);}
        const chartStyle={wan:['globe','pos'],lan:['port','info'],resources:['activity','violet'],temp:['thermometer','warn']}[k];
        const quick=rangeOptions.slice(0,4).map(([seconds,label],i)=>{
            const item=button(['1m','5m','15m','1h'][i],'mg-range-key',()=>{
                if(chartNodes[k].range===seconds)return;
                select.value=String(seconds);
                select.dispatchEvent(new Event('change',{bubbles:true}));
            });
            item.title=label;
            item.dataset.seconds=String(seconds);
            item.setAttribute('aria-label',label);
            item.setAttribute('aria-pressed',String(seconds===0));
            return item;
        });
        const tools=el('div','mg-range-tools',[...quick,kit.selectWrap(select,'mg-range-control')]);
        tools.setAttribute('role','group');
        tools.setAttribute('aria-label',title+'时间范围');
        const d=card(title,tools,{icon:chartStyle[0],tone:chartStyle[1]});
        d.classList.add('mg-trend','mg-trend-v4');d.id='mg-trend-'+k;d.tabIndex=-1;
        const legend=el('div','mg-small-legend'),values=[];
        plot.modes[k].names.forEach((name,i)=>{const v=el('b','','—'),dot=el('i');dot.style.background='var('+plot.seriesColors(k)[i]+')';legend.append(el('span','',[dot,name+' ',v]));values.push(v);});
        const msg=el('small','mg-chart-note');legend.append(msg);
        const host=el('div','mg-small-plot'),chart=plot.mount(host,k,title);
        d.append(legend,host);root.append(d);
        chartNodes[k]={d,title,select,tools,quick,message:msg,chart,canvas:chart.canvas,values,range:0,serial:0,loadedAt:0,visible:false};
        cardKeys.set(d,k);visibility.observe(d);
        select.addEventListener('change',()=>{const n=Number(select.value),end=sampleTime||Math.floor(Date.now()/1000);if(n===-1)custom(k);else applyRange(k,n,end-n,end);});
    }
    function refreshRange(k,g){
        if(g.visible&&g.range>0&&sampleTime-g.loadedAt>=60)applyRange(k,g.range,sampleTime-g.range,sampleTime);
    }
    function draw(force=false){for(const k of Object.keys(chartNodes))drawOne(k,force);}
    return {root,canvas:chartNodes.wan.canvas,draw,update(s,h){sampleTime=s.epoch;series=s.series;fallback=h;live=null;
        for(const [k,g] of Object.entries(chartNodes))refreshRange(k,g);},
        focus(k){const g=chartNodes[k];if(g){g.d.scrollIntoView({block:'start'});g.d.focus({preventScroll:true});}},
        dispose(){dead=true;visibility.disconnect();cache.clear();for(const g of Object.values(chartNodes))g.chart.dispose();}};
}

const copyText=kit.copyText;
function portPanel({el,button,chip,card,onPorts}){
    const box=card('路由器接口与终端',chip('实时链路','accent'),{icon:'port',tone:'pos'}),buttons=el('div','mg-jacks mw-port-grid');
    const hint=el('p','mg-caption'),body=el('div','mg-endpoints'),controls=el('div','mg-port-controls');
    let selected='', stamp=0, busy=false, state=null, signature='';
    const all=button('全部接口','mg-action',()=>{selected='';render();});
    all.setAttribute('aria-pressed','true');
    const copied=el('span','mg-copy-feedback');copied.setAttribute('role','status');copied.setAttribute('aria-live','polite');
    let copyID=0,copyTimer=0,previousButton=null;
    function address(text,type){
        const label=el('span','mg-addr-text',text),b=button(el('span','mg-clipboard-icon'),'mg-copy-btn',async()=>{
            const id=++copyID,ok=await copyText(text,b);
            if(id!==copyID)return;clearTimeout(copyTimer);
            if(previousButton)previousButton.classList.remove('mg-copied');previousButton=b;
            b.classList.toggle('mg-copied',ok);copied.textContent=ok?type+' 已复制':'复制受限，可选中地址手动复制';
            copyTimer=setTimeout(()=>{b.classList.remove('mg-copied');copied.textContent='';previousButton=null;},1800);
        });
        b.setAttribute('aria-label','复制 '+type+' '+text);b.title='复制 '+type;
        return el('div','mg-address-line',[label,b]);
    }
    controls.append(all,hint);
    const codes=el('div','mg-port-key');
    for(const [key,name] of [['off','离线'],['slow','10M'],['fast','100M'],['giga','1G'],['multi','2.5G / 5G'],['ten','10G+']]){
        const item=el('span','',[el('i'),name]);item.dataset.speed=key;codes.append(item);
    }
    controls.append(copied);box.append(buttons,codes,controls,body);
    async function update(force){
        if(busy||(!force&&Date.now()-stamp<6500))return;busy=true;
        try{const s=await readPorts();if(!Array.isArray(s.ports))throw Error();state=s;stamp=Date.now();const key=JSON.stringify(s.ports);
            if(signature!==key){signature=key;render();}hint.textContent=(selected?('接口 '+selected+' · '):'')+'最近更新 '+plot.timeLabel(s.at*1000)+(s.limited?' · 结果已限量':'');}
        catch(e){hint.textContent='接口采样失败，保留上次结果';}
        finally{busy=false;}
    }
    function render(){
        if(!state)return;const focused=buttons.contains(document.activeElement)?document.activeElement.dataset.port:null;
        all.setAttribute('aria-pressed',String(!selected));
        buttons.replaceChildren();body.replaceChildren();
        for(const p of state.ports){
            const b=kit.portButton(p,p.device===selected,()=>{selected=selected===p.device?'':p.device;render();});
            b.dataset.port=p.device;buttons.append(b);if(focused===p.device)b.focus({preventScroll:true});
        }
        hint.textContent=(selected?('接口 '+selected+' · '):'')+'最近更新 '+plot.timeLabel(state.at*1000);
        const rows=[];const client=document.querySelector('meta[name="mashiro-client"]')?.content||'';
        if(onPorts)onPorts(state.ports,selected);
        for(const p of state.ports){
            if(selected ? p.device!==selected : !p.up)continue;
            for(const h of (p.hosts.length?p.hosts:[null])){
                const type=h?hw.identify(p,h,client):['port',p.up?'等待学习':'离线'];const portCell=el('td','mg-port-cell',[hw.symbol('port'),p.label]);portCell.dataset.speed=hw.linkClass(p.up,p.speed);
                const named=el('div','mg-host-label',[hw.symbol(type[0]),el('span','',[el('b','',h?.name||type[1]),h?.name?el('small','',type[1]):null])]);
                rows.push(el('tr','',[portCell,el('td','',named),
                    el('td','mg-address',h?.ips?.length?h.ips.map(ip=>address(ip,'IP')):'—'),
                    el('td','mg-address',h?.mac?address(h.mac,'MAC'):'—')]));
            }
            if(selected)hint.textContent+=' · 本端 MAC '+(p.mac||'—')+(p.duplex?' · '+p.duplex:'');
        }
        const table=el('table','mg-table',[el('thead','',el('tr','',['网口','设备名','终端 IP','终端 MAC'].map(v=>el('th','',v)))),el('tbody','',rows)]);
        body.append(rows.length?table:el('p','mg-caption','暂无活动有线链路'));
    }
    return {box,update,dispose(){copyID++;clearTimeout(copyTimer);}};
}
return baseclass.extend({charts:charts,portPanel:portPanel,copyText:copyText});

