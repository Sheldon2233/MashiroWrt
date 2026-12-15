// The browser scrolls and paints text. A dedicated worker draws one GPU surface.
// The scene sleeps at rest; no rain, bitmap atlas or per-card canvases exist.
const root=document.documentElement,clock=()=>performance.now();
const asset=name=>{const u=new URL(name,import.meta.url);u.search=new URL(import.meta.url).search;return u.href;};
export function mount(){
    const main=document.querySelector('.main');
    if(!main||self!==top||!root.classList.contains('mg-garden-theme')||root.dataset.gardenRenderer)return;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)'),scheme=matchMedia('(prefers-color-scheme: dark)'),net=navigator.connection;
    const dashboard=/\/cgi-bin\/luci\/?$|\/admin\/status\/glass\/?$/.test(location.pathname);
    let worker=null,local=null,canvas=null,faces=null,ready=false,skinReady=false,revealQueued=false,revealTimer=0,confirmed=null,dead=false,skipGPU=false,failed=false,generation=0;
    let timer=0,raf=0,idle=0,finishTint=0,readyAt=0,booting=false,sizeDirty=true,source=null,absolute=0,revision=-1,night=false,answer=null,metricRow=null;
    const initialTime=clock(),samples=new WeakMap(),frameDocs=new Set();
    const allow=()=>!dead&&!document.hidden&&!reduced.matches&&!root.classList.contains('mg-still')&&!net?.saveData;
    function post(m,transfer){if(worker)worker.postMessage(m,transfer||[]);else local?.(m);}
    function flush(){
        raf=0;if(!faces||!allow())return;
        const w=Math.max(1,innerWidth),h=Math.max(1,innerHeight);
        let drive=null;
        if(source){
            const el=source;source=null;const at=clock(),y=el.scrollTop,old=samples.get(el),dt=old?Math.min(.15,Math.max(.006,(at-old.at)/1000)):.04;
            const dy=old?y-old.y:y,previous=old&&at-old.at<165?old.v:0;
            const v=previous+(Math.max(-3800,Math.min(3800,dy/dt))-previous)*(1-Math.exp(-dt*20));
            samples.set(el,{at,y,v});if(dy&&Math.abs(dy)<h*.9)drive=.76*Math.tanh(v/1050)+.24*Math.tanh(((v-previous)/dt)/9000);
            if(el.matches?.('.main-right')||el===el.ownerDocument?.scrollingElement)
                absolute=Math.max(0,Math.min(1,y/faces.scrollRange(el)));
        }
        const layout=faces.prepare(w,h,w,h);
        const changed=layout.revision!==revision;
        if(changed||sizeDirty||drive!==null){
            post({type:'view',w,h,dpr:devicePixelRatio||1,night,layout:changed?layout:null,drive,absolute});
            revision=layout.revision;sizeDirty=false;
        }
        if(metricRow?.hasAttribute('data-fold-active'))faces.invalidate();
    }
    function wake(){if(!raf&&allow()&&faces)raf=requestAnimationFrame(flush);}
    function cancel(){clearTimeout(timer);timer=0;cancelAnimationFrame(raf);raf=0;if(idle&&self.cancelIdleCallback)cancelIdleCallback(idle);idle=0;}
    function release(){
        generation++;cancel();clearTimeout(revealTimer);clearTimeout(finishTint);root.classList.remove('mg-garden-soft-start');
        faces?.dispose();faces=null;post({type:'stop'});worker?.terminate();worker=null;local=null;
        canvas?.remove();canvas=null;confirmed=null;booting=ready=skinReady=revealQueued=false;revision=-1;sizeDirty=true;source=null;
        root.dataset.gardenRenderer='static';root.dataset.gardenStage='poster';
    }
    function onMessage(msg,id){
        if(id!==generation||dead)return;
        if(msg.type==='paint'){
            confirmed=msg;
            if(Boolean(msg.night)!==night){sizeDirty=true;wake();return;}
            if(skinReady)faces?.commit();
            if(!ready&&!revealQueued){
                revealQueued=true;
                // Keep the matching poster and the DOM tint until a completed GPU
                // image has crossed the worker/compositor boundary.
                const reveal=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
                    if(id!==generation||!canvas)return;
                    revealQueued=false;if(!allow()||!confirmed||Boolean(confirmed.night)!==night){post({type:'present'});return;}
                    ready=true;canvas.classList.add('mg-garden-ready');root.dataset.gardenRenderer=confirmed.name;root.dataset.gardenStage='blending';
                    revealTimer=setTimeout(()=>{
                        if(id!==generation||!canvas)return;
                        root.classList.add('mg-garden-soft-start');skinReady=true;faces?.commit();root.dataset.gardenStage='garden';
                        finishTint=setTimeout(()=>{if(id===generation)root.classList.remove('mg-garden-soft-start');},300);
                    },710);
                }));
                const poster=getComputedStyle(main).backgroundImage.match(/url\(["']?([^"')]+)["']?\)/);
                if(poster){const image=new Image();image.src=poster[1];image.decode().catch(()=>{}).then(reveal);}else reveal();
            }
        }else if(msg.type==='failed'||msg.type==='lost'){
            const gpu=msg.name==='webgpu';release();if(gpu&&!skipGPU){skipGPU=true;plan(250);}else failed=true;
        }else if(msg.type==='bench'){answer?.(msg.stats);answer=null;}
    }
    async function boot(){
        if(!allow()||booting||canvas||failed)return;
        const id=++generation;booting=true;
        try{
            const skin=await import(asset('garden-faces.js'));if(id!==generation||!allow())return;
            const c=document.createElement('canvas');c.className='mg-garden-canvas';c.setAttribute('aria-hidden','true');c.width=c.height=4;
            canvas=c;main.prepend(c);
            metricRow=main.querySelector('.mg-metrics');
            const data={type:'init',useGPU:!skipGPU&&isSecureContext,night,
                small:(navigator.deviceMemory||8)<=4||matchMedia('(pointer:coarse) and (max-width:900px)').matches};
            if(c.transferControlToOffscreen&&self.Worker){
                worker=new Worker(asset('garden-engine.js'),{type:'module',name:'Mashiro 3D garden'});
                worker.onmessage=e=>onMessage(e.data,id);worker.onerror=()=>onMessage({type:'failed',name:'worker'},id);
                const off=c.transferControlToOffscreen();post({...data,canvas:off},[off]);
            }else{
                const api=await import(asset('garden-engine.js'));if(id!==generation)return;
                local=api.createEngine(m=>onMessage(m,id));post({...data,canvas:c});
            }
            faces=skin.surfaces(wake);
            for(const doc of frameDocs){const f=doc.defaultView?.frameElement;if(f?.isConnected)faces.observeDocument(doc,f);}
            revision=-1;sizeDirty=true;wake();
        }catch(_){if(id===generation){failed=true;release();}}finally{if(id===generation)booting=false;}
    }
    function plan(delay=650){
        if(timer||idle||canvas||failed||!allow())return;
        timer=setTimeout(()=>{timer=0;if(!allow())return;
            if(dashboard&&!document.querySelector('.mg-metrics .mg-value')){if(clock()-initialTime<15000)plan(260);return;}
            if(!readyAt){readyAt=clock();plan(1050);return;}
            if(self.requestIdleCallback)idle=requestIdleCallback(()=>{idle=0;boot();},{timeout:1100});else boot();
        },delay);
    }
    function reconcile(){
        const mode=root.getAttribute('data-argon-mode'),newNight=mode==='dark'||(mode!=='light'&&scheme.matches);
        if(newNight!==night){night=newNight;sizeDirty=true;}
        if(document.hidden){cancel();post({type:'visibility',hidden:true});return;}
        if(!allow()){if(canvas||booting)release();return;}
        if(canvas){post({type:'visibility',hidden:false});wake();}else plan();
    }
    function scroll(e){
        if(!canvas||!faces||!allow())return;
        const el=e.target.nodeType===9?e.target.scrollingElement:e.target;
        if(!el||typeof el.scrollTop!=='number')return;
        source=el;faces.invalidate(e.target.nodeType===9);
    }
    function onFrame(e){
        const f=e.target;if(!f.matches?.('iframe.mg-native-frame'))return;
        for(const d of frameDocs)if(!d.defaultView?.frameElement?.isConnected){d.removeEventListener('scroll',scroll,true);frameDocs.delete(d);}
        let doc;try{doc=f.contentDocument;}catch(_){return;}if(!doc||frameDocs.has(doc))return;
        frameDocs.add(doc);faces?.observeDocument(doc,f);doc.addEventListener('scroll',scroll,{capture:true,passive:true});
        doc.defaultView?.addEventListener('pagehide',()=>{doc.removeEventListener('scroll',scroll,true);frameDocs.delete(doc);},{once:true});
    }
    function resize(){sizeDirty=true;faces?.invalidate();wake();}
    const prefs=new MutationObserver(reconcile);prefs.observe(root,{attributes:true,attributeFilter:['class','data-argon-mode']});
    document.addEventListener('visibilitychange',reconcile);reduced.addEventListener('change',reconcile);scheme.addEventListener('change',reconcile);
    net?.addEventListener('change',reconcile);window.addEventListener('resize',resize,{passive:true});
    document.addEventListener('scroll',scroll,{capture:true,passive:true});document.addEventListener('load',onFrame,true);
    for(const f of document.querySelectorAll('iframe.mg-native-frame'))onFrame({target:f});
    window.addEventListener('pageshow',reconcile);
    if(new URL(location.href).searchParams.get('garden_bench')==='1')window.mashiroGardenBench={
        begin(){post({type:'bench-start'});},end(){return new Promise(resolve=>{answer=resolve;post({type:'bench-end'});});}
    };
    window.addEventListener('pagehide',e=>{
        release();if(e.persisted)return;dead=true;prefs.disconnect();delete window.mashiroGardenBench;
        document.removeEventListener('scroll',scroll,true);document.removeEventListener('load',onFrame,true);
        for(const doc of frameDocs)doc.removeEventListener('scroll',scroll,true);frameDocs.clear();
        document.removeEventListener('visibilitychange',reconcile);reduced.removeEventListener('change',reconcile);
        scheme.removeEventListener('change',reconcile);net?.removeEventListener('change',reconcile);
        window.removeEventListener('resize',resize);window.removeEventListener('pageshow',reconcile);
    });
    root.dataset.gardenRenderer='static';root.dataset.gardenStage='poster';reconcile();
}
