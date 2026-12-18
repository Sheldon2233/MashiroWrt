// Dedicated renderer. At rest the two cached rear layers are recomposited at
// low cadence; wind and direct input use the display clock. Hidden tabs sleep.
// The main thread sends only visible rounded rectangles and scroll impulses.
const url=name=>{const u=new URL(name,import.meta.url);u.search=new URL(import.meta.url).search;return u.href;};
const now=()=>performance.now(),bound=(v,a,b)=>Math.max(a,Math.min(b,v));
export function createEngine(send){
    const request=self.requestAnimationFrame?.bind(self)||((fn)=>setTimeout(()=>fn(now()),5));
    const cancel=self.cancelAnimationFrame?.bind(self)||clearTimeout;
    const state=new Float32Array(12);
    let renderer=null,canvas=null,stopped=false,hidden=false,handle=0,ambient=0,prev=0,phase=0;
    let width=1,height=1,dpr=1,night=0,wind=0,velocity=0,tail=0,drive=0,impulse=-1e6,pose=0,poseGoal=0;
    let small=false,dirty=true,lastAck=-1,ackNight=-1,layout=null,firstReady=false,checking=false;
    let bench=null, lastPaint=0;
    function schedule(){clearTimeout(ambient);ambient=0;if(!hidden&&!stopped&&renderer&&layout&&!handle)handle=request(tick);}
    function announce(){
        if(!renderer||stopped||hidden)return;
        if(!firstReady){
            if(checking)return;checking=true;const sampledNight=night,device=renderer;
            device.firstFrame().then(()=>{
                checking=false;if(stopped||hidden||renderer!==device)return;
                if(sampledNight!==night){schedule();return;}firstReady=true;announce();
            },()=>{checking=false;});
            return;
        }
        lastAck=layout.revision;ackNight=night;send({type:'paint',name:renderer.name,night,rev:lastAck,width:canvas.width,height:canvas.height});
    }
    function fit(){
        // Preserve physical pixels on the exposed leaves. Adapt optical LOD,
        // not the dimensions of the scene being shown on a high-refresh panel.
        const budget=small?2250000:8388608;
        const ratio=Math.min(dpr,4096/Math.max(width,height),Math.sqrt(budget/(width*height)));
        const w=Math.max(4,Math.round(width*ratio)),h=Math.max(4,Math.round(height*ratio));
        if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
        layout.width=w;layout.height=h;dirty=false;
    }
    function tick(t){
        handle=0;if(!renderer||!layout||hidden||stopped)return;
        const dt=prev?bound((t-prev)/1000,0,.25):0;prev=t;phase+=dt;
        const target=drive*Math.exp(-Math.max(0,t-impulse-20)/125);
        const n=Math.max(1,Math.ceil(dt/.026)),step=dt/n;
        for(let i=0;i<n;i++){velocity+=(63*(target-wind)-13*velocity)*step;wind+=velocity*step;}
        tail+=(wind-tail)*(1-Math.exp(-4.0*dt));
        const breeze=Math.abs(target)+Math.abs(wind)+Math.abs(velocity)*.1+Math.abs(tail)>.0017;
        if(!breeze){wind=tail=velocity=drive=0;}
        pose+=(poseGoal-pose)*(1-Math.exp(-11*dt));
        if(Math.abs(poseGoal-pose)<.00015)pose=poseGoal;
        const active=breeze||pose!==poseGoal;
        if(dirty)fit();else{layout.width=canvas.width;layout.height=canvas.height;}
        const a=(phase%19.6)*2*Math.PI/19.6,b=(phase%13.4)*2*Math.PI/13.4;
        const ramp=Math.min(1,phase/2);const gain=ramp*ramp*(3-2*ramp);
        const fx=gain*(.00165*(Math.sin(a)+.19*Math.sin(2*a)))+tail*.001;
        const fy=gain*.00064*(Math.cos(a)-1);
        const mx=gain*.00315*(Math.sin(b+.48)-Math.sin(.48)+.17*Math.sin(2*b))+wind*.0025;
        const my=gain*.00123*(Math.sin(b-.75)-Math.sin(-.75));
        state.set([phase,wind,tail,night,width/height,pose,small?0:1,height,fx,fy,mx,my]);
        const changed=lastAck!==layout.revision||ackNight!==night||!firstReady;
        // While a gust settles, keep the controls independent of the GPU budget.
        if(!changed && active && t-lastPaint < (small || renderer.frameMs>12 ? 24 : 13)){
            schedule();
            return;
        }
        let ok=false;
        try{ok=renderer.draw(state,layout);}catch(_){send({type:'lost',name:renderer.name});stop();return;}
        if(ok)lastPaint=t;
        if(ok&&changed)announce();
        if(bench&&ok){bench.frames++;if(layout.rawUpdated)bench.scenes++;if(bench.last)bench.times.push(t-bench.last);bench.last=t;
            bench.windMin=Math.min(bench.windMin,wind);bench.windMax=Math.max(bench.windMax,wind);bench.width=canvas.width;bench.height=canvas.height;
            bench.rear0Min=Math.min(bench.rear0Min,fx);bench.rear0Max=Math.max(bench.rear0Max,fx);bench.rear1Min=Math.min(bench.rear1Min,mx);bench.rear1Max=Math.max(bench.rear1Max,mx);}
        if(active||!ok||dirty)schedule();
        else ambient=setTimeout(()=>{ambient=0;schedule();},small||renderer.frameMs>12?170:96);
    }
    function stop(){stopped=true;cancel(handle);clearTimeout(ambient);handle=0;renderer?.dispose();renderer=null;}
    async function start(msg){
        canvas=msg.canvas;small=msg.small;night=msg.night?1:0;
        const [core,model]=await Promise.all([import(url('garden-render.js')),import(url('garden-plants.js'))]);
        if(stopped)return;
        // Yield before the first batch of shader compilation on slower clients.
        const plants=model.makeGarden();
        await new Promise(resolve=>setTimeout(resolve,24));
        if(stopped)return;
        const load=async n=>{const r=await fetch(url(n));if(!r.ok)throw Error(n+' unavailable');return r.text();};
        const backend=msg.useGPU&&self.isSecureContext&&navigator.gpu?core.gpu:core.gl2;
        const onSky=blob=>{if(!stopped)send({type:'sky',blob});};
        try{renderer=await backend(canvas,load,{plants,panes:true,openSky:true,onSky},()=>{if(!stopped)send({type:'lost',name:renderer?.name});});}
        catch(e){if(!stopped)send({type:'failed',name:backend===core.gpu?'webgpu':'webgl2',why:String(e).slice(0,200)});return;}
        plants.data=null;if(stopped){renderer.dispose();return;}dirty=true;schedule();
    }
    return message=>{
        if(message.type==='init'){start(message).catch(e=>{if(!stopped)send({type:'failed',why:String(e).slice(0,200)});});return;}
        if(message.type==='stop'){stop();return;}
        if(message.type==='present'){lastAck=-1;schedule();return;}
        if(message.type==='visibility'){if(hidden===message.hidden)return;hidden=message.hidden;prev=0;if(hidden){cancel(handle);handle=0;clearTimeout(ambient);}else schedule();return;}
        if(message.type==='bench-start'){bench={frames:0,scenes:0,times:[],last:0,windMin:0,windMax:0,width:canvas?.width,height:canvas?.height,rear0Min:1,rear0Max:-1,rear1Min:1,rear1Max:-1};return;}
        if(message.type==='bench-end'){if(bench)bench.pose=pose;send({type:'bench',stats:bench});bench=null;return;}
        if(message.type!=='view')return;
        if(width!==message.w||height!==message.h||dpr!==message.dpr){width=message.w;height=message.h;dpr=message.dpr||1;dirty=true;}
        night=message.night?1:0;
        if(Number.isFinite(message.absolute)){const t=bound(message.absolute,0,1);poseGoal=t*t*t*(t*(6*t-15)+10);}
        if(message.layout)layout=message.layout;
        if(typeof message.drive==='number'){drive=message.drive;impulse=now();}
        schedule();
    };
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
    const on=createEngine(msg=>self.postMessage(msg));self.onmessage=e=>on(e.data);
}
