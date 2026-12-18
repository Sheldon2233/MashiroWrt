// The browser scrolls and paints text. A dedicated worker draws one GPU surface.
// The scene sleeps at rest; no rain, bitmap atlas or per-card canvases exist.
const root=document.documentElement,clock=()=>performance.now();
const asset=name=>{const u=new URL(name,import.meta.url);u.search=new URL(import.meta.url).search;return u.href;};
// Two projections share a trajectory. A blossom is in front of the leaves,
// a streak is behind them. Only a change of shape animates both projections.
function seasonalFlight(main) {
    const between = (a,b) => a + Math.random()*(b-a);
    const mix = (a,b,t) => a + (b-a)*t;
    const clamp = t => Math.min(1,Math.max(0,t));
    const smooth = (a,b,t) => {
        const x = clamp((t-a)/(b-a));
        return x*x*(3-2*x);
    };
    const make = (className,parent) => {
        const element = document.createElement('span');
        element.className = className;
        parent.append(element);
        return element;
    };
    const scene = make('mg-garden-scene',main);
    scene.setAttribute('aria-hidden','true');
    const sky = make('mg-air mg-night-air',scene);
    const field = make('mg-air',main);
    field.setAttribute('aria-hidden','true');
    const residents = [];
    const bursts = new Set();
    const compact = () => innerWidth<700 || navigator.deviceMemory<=4 || navigator.hardwareConcurrency<=4;
    let width=innerWidth, height=innerHeight, enabled=false, night=false, paused=false;
    const streamCount=5;
    let resizeTimer=0, waveFrame=0, serial=0;
    const breezePhase=between(0,70);
    function budget() {
        return compact()?8:Math.max(11,Math.min(18,Math.round(innerWidth*innerHeight/102000)));
    }

    // The blossom clusters use the same 25:16 art coordinates, crop and
    // optical centre as the sky texture. A wide crop may hide a branch above us.
    const blossoms = [
        [.027,.089],[.083,.053],[.124,.113],[.163,.183],[.204,.149],
        [.176,.050],[.248,.036],[.303,.06],[.347,.028],
        [.667,.063],[.707,.095],[.757,.047],[.786,.018],[.819,.078],[.883,.056]
    ];
    function branch(index) {
        const spanX=Math.min(1,width/height/1.5625);
        const spanY=Math.min(1,1.5625*height/width);
        const available=[];
        for(const [u,v] of blossoms) {
            const x=(u-(1-spanX)*.77)/spanX;
            const y=(v-(1-spanY)*.48)/spanY;
            if(x>.015 && x<.985)available.push({x:x*width,y:Math.max(-8,y*height)});
        }
        const spot=available[index%available.length] || {x:between(.2,.8)*width,y:-8};
        return {x:spot.x+between(-9,9),y:spot.y+between(-4,6)};
    }

    function actor(index,click=false) {
        const near=click || index%3!==0;
        const anchor=make('mg-flight',field);
        const leaf=make('mg-petal',anchor);
        const streak=make('mg-streak',sky);
        const star=make('mg-meteor',streak);
        const tail=make('mg-meteor-tail',streak);
        const depth=near?between(.48,1):between(.1,.44);
        leaf.style.setProperty('--petal-hue',Math.round(between(333,352)));
        anchor.dataset.flight=streak.dataset.flight=String(++serial);
        return {
            anchor,leaf,streak,star,tail,click,index,depth,track:null,rest:null,phase:between(0,Math.PI*2),
            scale:(.46+depth*.63)*(width<550 ? .81 : 1),
            petalAlpha:click ? 1 : between(.78,.96),
            starAlpha:between(.82,1),
            heading:between(139,160),spin:between(12,30)*(Math.random()<.5?-1:1),
            frequency:between(1.66,2.67),drift:between(-9,9)
        };
    }

    function cancelTrack(a) {
        if(!a.track)return;
        for(const animation of a.track.effects){
            animation.onfinish=null;
            animation.cancel();
        }
        a.track=null;
    }
    function remove(a) {
        cancelTrack(a);
        a.anchor.remove();
        a.streak.remove();
        bursts.delete(a);
    }
    function pose(x,y) {
        return {x,y,roll:between(-150,150),pitch:between(-30,30),yaw:0,form:1,alpha:0,
            light:0,core:.4,length:0,angle:150,vx:0,vy:0};
    }
    // Sampling the animation timeline avoids all style, matrix and layout reads.
    // At a reversal we continue from the same interpolated position and tangent.
    function sample(a) {
        if(!a.track)return {...a.rest};
        const {points,effects,seconds}=a.track;
        const intervals=points.length-1;
        const t=clamp((effects[0].currentTime||0)/(seconds*1000))*intervals;
        const i=Math.min(intervals-1,Math.floor(t));
        const left=points[i],right=points[i+1],current={};
        for(const k in left)current[k]=mix(left[k],right[k],t-i);
        current.vx=(right.x-left.x)*intervals/seconds;
        current.vy=(right.y-left.y)*intervals/seconds;
        return current;
    }
    const px=value=>value.toFixed(2)+'px';
    const deg=value=>value.toFixed(2)+'deg';
    function position(p) {
        return {transform:'translate3d('+px(p.x)+','+px(p.y)+',0)'};
    }
    function petalFrame(a,p) {
        return {
            transform:'rotate('+deg(p.roll)+') rotateX('+deg(p.pitch)+') rotateY('+deg(p.yaw)+') scale('+
                (a.scale*(.045+.955*p.form)).toFixed(3)+')',
            opacity:p.alpha*a.petalAlpha
        };
    }
    function coreFrame(a,p) {
        return {transform:'scale('+p.core.toFixed(3)+')',opacity:p.light*a.starAlpha};
    }
    function tailTransform(angle,length) {
        return 'rotate('+deg(angle)+') scaleX('+(length/240).toFixed(4)+')';
    }
    function trailFrame(a,p) {
        return {
            transform:tailTransform(p.angle,p.length),
            opacity:p.light*a.starAlpha*smooth(0,24,p.length)
        };
    }
    // The end of the streak contains no petal, and the beginning has no
    // trail. Keep just the endpoints of each invisible interval.
    function visibleFrames(a,points,render) {
        const last=points.length-1;
        const frames=points.map(p=>render(a,p));
        return frames.filter((frame,i)=>{
            if(i && i<last && !frame.opacity && !frames[i-1].opacity && !frames[i+1].opacity)return false;
            frame.offset=i/last;
            return true;
        });
    }

    function play(a,kind,points,seconds,finish,offset=0) {
        cancelTrack(a);
        a.anchor.dataset.phase=a.streak.dataset.phase=kind;
        const opts={duration:seconds*1000,fill:'both',easing:'linear'};
        // Normal petals and meteors each need one composited track. Split
        // the lamina, core and tail only while changing shape.
        const blossom=kind==='fall'||kind==='click';
        const meteor=kind==='meteor';
        const movement=points.map(p=>{
            const frame=position(p);
            if(blossom || meteor) {
                const material=blossom ? petalFrame(a,p) : coreFrame(a,p);
                frame.transform+=' '+material.transform;
                frame.opacity=material.opacity;
            }
            return frame;
        });
        const effects=[(meteor?a.streak:a.anchor).animate(movement,opts)];
        a.leaf.hidden=meteor;
        a.leaf.style.opacity=blossom?'1':'';
        a.star.hidden=a.tail.hidden=blossom;
        if(meteor){
            a.star.style.opacity='1';
            a.star.style.transform='none';
            const start=points[0];
            a.tail.style.transform=tailTransform(start.angle,start.length/start.core);
        } else if(!blossom){
            effects.push(a.streak.animate(movement,opts));
            effects.push(a.leaf.animate(visibleFrames(a,points,petalFrame),opts));
            effects.push(a.star.animate(visibleFrames(a,points,coreFrame),opts));
            effects.push(a.tail.animate(visibleFrames(a,points,trailFrame),opts));
        }
        const track={points,seconds,effects,finish};
        a.track=track;
        for(const effect of effects){
            if(offset)effect.currentTime=offset*opts.duration;
            if(paused)effect.pause();
        }
        effects[0].onfinish=()=>{
            if(enabled && a.track===track)finish(points[points.length-1]);
        };
    }

    // Shared, off-beat wind fields: nearby petals catch the same gust, but a
    // petal's air resistance, projected area and angular velocity vary by depth.
    function integrateFall(a,p,time,dt) {
        const phase=time*a.frequency+a.phase;
        const windPhase=time*.93+p.x*.0024-p.y*.0014;
        const puff=Math.max(0,Math.sin(windPhase*.63)+.32*Math.cos(time*1.73))**3;
        const wind=14*Math.sin(time*.66)+10*Math.sin(windPhase*1.35)+
            puff*22*Math.cos(time*.87+p.y*.002);
        const swing=Math.sin(phase)+.25*Math.sin(phase*2.34+a.phase);
        const edge=smooth(.34,.51,Math.abs(p.x/width-.5));
        const shelter=Math.sign(width*.5-p.x)*edge*38;
        const crosswind=wind*(.64+a.depth*.58)+swing*24+a.drift+shelter;
        const sink=(38+a.depth*43)*(1-.16*Math.cos(phase*2))-.13*Math.abs(wind);
        p.vx=mix(p.vx,crosswind,1-Math.exp(-dt*2.15));
        p.vy=mix(p.vy,sink,1-Math.exp(-dt*3.6));
        p.x+=p.vx*dt;
        p.y+=p.vy*dt;
        p.roll+=dt*(a.spin+41*Math.cos(phase)+wind*.46);
        p.pitch=mix(p.pitch,64*Math.sin(phase+.7),1-Math.exp(-dt*4));
        p.yaw=mix(p.yaw,38*Math.cos(phase*.79),1-Math.exp(-dt*4));
    }
    function fall(a,from,initial=false) {
        const p={...from};
        const life=a.click?between(.86,1.25):
            Math.max(1.1,Math.min(16,(height*between(.76,1.08)-p.y)/(37+a.depth*43)));
        const count=Math.ceil(life*7),step=life/count;
        const offset=initial?(.07+(.78*(a.index+Math.random())/residents.length)):0;
        const start=clock()*.001+breezePhase-life*offset;
        const fadeStart=a.click ? .08 : .76;
        const points=[{...p}];
        for(let i=1;i<=count;i++){
            const t=i*step;
            integrateFall(a,p,start+t,step);
            p.form=1;
            p.alpha=mix(from.alpha,1,smooth(0,.62,t))*(1-smooth(life*fadeStart,life,t));
            p.light=p.length=0;
            points.push({...p});
        }
        play(a,'fall',points,life,()=>a.click?remove(a):spawn(a),offset);
    }
    function spawn(a,initial=false) {
        if(night){nightFlight(a,initial);return;}
        const site=branch(initial?a.index*7:Math.floor(between(0,blossoms.length)));
        const p=pose(site.x,site.y);
        p.vx=between(-10,10)+(width/2-site.x)*.028;
        p.vy=between(9,25);
        fall(a,p,initial);
    }

    function park(a,initial=false,positionHint=null) {
        cancelTrack(a);
        if(a.click){remove(a);return;}
        const p=pose(width*between(.08,.95),height*between(.04,.45));
        if(positionHint){p.x=positionHint.x;p.y=positionHint.y;}
        p.form=0;
        p.angle=a.heading;
        p.light=between(.20,.46);
        p.core=between(.27,.48);
        a.rest=p;
        a.anchor.dataset.phase=a.streak.dataset.phase='star';
        a.leaf.hidden=a.tail.hidden=true;
        a.star.hidden=false;
        a.streak.style.transform=position(p).transform;
        Object.assign(a.star.style,coreFrame(a,p));
        if(!initial) {
            const start={...p,light:0};
            const end=coreFrame(a,p);
            const glow=a.star.animate([coreFrame(a,start),end],{duration:700});
            a.track={points:[start,p],seconds:.7,effects:[glow]};
            if(paused)glow.pause();
            glow.onfinish=()=>{if(a.track?.effects[0]===glow)a.track=null;};
        }
    }

    function delayFor(p,a) {
        // Follow the expanding day/night reveal from the upper-right corner.
        const radius=Math.hypot(width,height);
        const distance=Math.hypot(width-p.x,p.y)/radius;
        return .04+.32*distance+between(0,.17)+.055*Math.sin(a.phase);
    }
    function shoot(a,from) {
        const p={...from};
        // Let the petals keep drifting while the old scene dissolves.
        const delay=delayFor(p,a)+.24;
        const turn=between(.42,.64);
        const cruise=between(.87,1.48);
        const life=delay+turn+cruise;
        const frames=Math.ceil(life*20),dt=life/frames;
        const angle=a.heading*Math.PI/180;
        const speed=Math.min(870,Math.max(185,width*between(.31,.54)));
        const length=Math.min(width*.36,between(145,285))*(.78+.32*a.depth);
        const points=[{...p}];
        const start=clock()*.001+breezePhase;
        for(let i=1;i<=frames;i++){
            const t=i*dt, age=t-delay, lift=smooth(0,turn,age);
            const acceleration=smooth(turn*.24,turn*1.24,age);
            const fade=1-smooth(life-cruise*.43,life,t);
            const prevX=p.x,prevY=p.y;
            if(from.form>.01 && lift<1)integrateFall(a,p,start+t,dt);
            p.vx=mix(p.vx,speed*Math.cos(angle),acceleration*.36);
            p.vy=mix(p.vy,speed*Math.sin(angle),acceleration*.36);
            p.x=prevX+p.vx*dt;
            p.y=prevY+p.vy*dt;
            p.form=from.form*(1-lift);
            p.alpha=mix(from.alpha,from.form,smooth(0,.13,t))*(1-smooth(.1,.95,lift));
            p.roll+=a.spin*dt*lift*4;
            p.light=mix(from.light,1,smooth(.06,.8,lift))*fade;
            const flash=1.4*lift*(1-lift);
            p.core=mix(from.core,1+.19*a.depth,lift)+flash;
            p.angle=mix(from.angle,a.heading,lift);
            p.length=mix(from.length,length,smooth(turn*.48,turn+cruise*.34,age))*(.55+.45*fade);
            points.push({...p});
        }
        play(a,'dusk',points,life,()=>nightFlight(a));
    }

    function unfold(a,from) {
        const p={...from};
        // A spent streak can be outside the viewport, including its tail. Only
        // those invisible remnants re-enter softly as distant dawn stars.
        const spent=p.x+p.length<0 || p.y-p.length>height;
        if(spent){
            if(a.click){remove(a);return;}
            park(a,true);
            from={...a.rest,light:0};
            Object.assign(p,from);
        }
        const delay=delayFor(p,a);
        const turn=between(.54,.79);
        const life=delay+turn+.42;
        const frames=Math.ceil(life*20),dt=life/frames;
        const theta=p.angle*Math.PI/180;
        const sweepSpeed=between(170,300)*Math.min(1,width/760);
        const start=clock()*.001+breezePhase;
        const parked=p.form<.01 && p.length<4;
        const points=[{...p}];
        for(let i=1;i<=frames;i++){
            const t=i*dt,open=smooth(delay,delay+turn,t);
            const rise=smooth(0,delay+.09,t);
            const fade=smooth(.09,.91,open);
            if(parked && open<.12){
                p.vx=mix(from.vx,Math.cos(theta)*sweepSpeed,rise);
                p.vy=mix(from.vy,Math.sin(theta)*sweepSpeed,rise);
            }
            if(!parked && from.form<.5) {
                const brake=Math.exp(-dt*3.2*(1-open));
                p.vx*=brake;p.vy*=brake;
            }
            if(open>0 || from.form>.1)integrateFall(a,p,start+t,dt);
            else {p.x+=p.vx*dt;p.y+=p.vy*dt;}
            p.form=mix(from.form,1,open);
            p.alpha=mix(from.alpha,1,smooth(.03,.82,open));
            p.light=mix(from.light,1-from.form,rise)*(1-fade);
            p.core=mix(from.core,1.14,rise)*(1-.65*open);
            const length=parked?mix(from.length,Math.min(width*.16,102),rise):from.length;
            p.length=length*(1-fade);
            points.push({...p});
        }
        play(a,'dawn',points,life,last=>{
            if(last.x<-12 || last.y>height+10)a.click?remove(a):spawn(a);
            else fall(a,last);
        });
    }

    // Space out the brief fade at the end of each passage. Sample the other
    // timelines only on launch so this also works after a hidden tab resumes.
    function nextFade(a,remaining) {
        const endings=[];
        for(const other of residents){
            if(other===a || other.anchor.dataset.phase!=='meteor' || !other.track)continue;
            const {seconds,effects}=other.track;
            endings.push(seconds-(effects[0].currentTime||0)/1000);
        }
        for(const end of endings.sort((x,y)=>x-y)){
            if(Math.abs(remaining-end)<.13)remaining=end+.13;
        }
        return remaining;
    }
    // Five independent tracks keep the night moving even after the initial
    // shower. The next streak begins as its predecessor fades, without polling.
    function nightFlight(a,initial=false) {
        if(a.click){remove(a);return;}
        if(!night){spawn(a);return;}
        if(a.index>=streamCount){park(a,initial);return;}

        // Three enter from above, two through the opening over the right crown.
        const topCount=Math.ceil(streamCount/2),top=a.index<topCount;
        const lane=((top?a.index:a.index-topCount)+between(.08,.92))/(top?topCount:streamCount-topCount);
        const x=top ? width*(.35+.65*lane) : width*between(.88,1);
        const y=top ? height*between(.003,.04) : height*(.025+.27*lane);
        const heading=between(141,161);
        const angle=heading*Math.PI/180;
        const unitX=Math.cos(angle),unitY=Math.sin(angle);
        const distance=Math.min(width*between(.43,.63), .97*x/-unitX, .98*(height-y)/unitY);
        const laneSpeed=a.index%3;
        const pace=laneSpeed===0 ? between(2.38,3.05)
            : laneSpeed===1 ? between(1.12,1.45) : between(1.68,2.12);
        const offset=initial ? (a.index+between(.28,.72))/streamCount : 0;
        const remaining=nextFade(a,pace*(1-offset));
        const duration=initial ? Math.max(pace,remaining) : remaining;
        const length=Math.min(width*.32,between(150,244))*(1.05-.09*laneSpeed);
        const head=pose(x,y);
        head.form=0;
        head.angle=heading;
        const points=[];
        // The head and tail grow and fade together, including the precise
        // length sampled when the user switches back to daylight mid-flight.
        for(let i=0;i<=12;i++){
            const t=i/12;
            const core=(.34+.84*smooth(0,.20,t)+.13*Math.sin(Math.PI*t))*(1-.34*smooth(.8,1,t));
            points.push({...head,
                x:x+unitX*distance*t, y:y+unitY*distance*t,
                light:smooth(0,.08,t)*(1-smooth(.87,1,t)),
                length:length*core,core
            });
        }
        // A night-mode page load opens on a populated sky, never a synchronized volley.
        play(a,'meteor',points,duration,()=>nightFlight(a),1-remaining/duration);
    }
    function resize() {
        clearTimeout(resizeTimer);
        resizeTimer=setTimeout(()=>{
            if(!enabled || paused)return;
            const sx=innerWidth/width,sy=innerHeight/height;
            const target=budget();
            if(Math.abs(sx-1)<.025 && Math.abs(sy-1)<.025 && target===residents.length)return;
            width=innerWidth;height=innerHeight;
            while(residents.length>target)remove(residents.pop());
            for(const a of residents){
                a.scale=(.46+a.depth*.63)*(width<550 ? .81 : 1);
                const state=a.anchor.dataset.phase;
                if(state==='star'){
                    park(a,true,{x:a.rest.x*sx,y:a.rest.y*sy});
                    continue;
                }
                const {points,effects,seconds,finish}=a.track;
                const offset=clamp((effects[0].currentTime||0)/(seconds*1000));
                const resized=points.map(p=>({...p,x:p.x*sx,y:p.y*sy}));
                play(a,state,resized,seconds,finish,offset);
            }
            const previous=residents.length;
            while(residents.length<target)residents.push(actor(residents.length));
            for(const a of residents.slice(previous))spawn(a,true);
        },170);
    }
    function stop() {
        clearTimeout(resizeTimer);
        cancelAnimationFrame(waveFrame);
        for(const a of residents)remove(a);
        for(const a of bursts)remove(a);
        residents.length=0;
        enabled=false;
    }
    function startWave() {
        // Spread the one-time keyframe work across a few paints. A second
        // toggle cancels pending work, then samples each still-live trajectory.
        cancelAnimationFrame(waveFrame);
        const queue=[...bursts,...residents];
        const batchSize=compact()?4:6;
        let i=0;
        function launch() {
            waveFrame=0;
            if(!enabled)return;
            const end=Math.min(i+batchSize,queue.length);
            while(i<end) {
                const a=queue[i++];
                if(!a.anchor.isConnected)continue;
                const phase=a.anchor.dataset.phase;
                if(night && phase!=='star' && phase!=='meteor')shoot(a,sample(a));
                else if(!night && phase!=='fall' && phase!=='click')unfold(a,sample(a));
            }
            if(i<queue.length)waveFrame=requestAnimationFrame(launch);
        }
        waveFrame=requestAnimationFrame(launch);
    }
    function update(next,allowed) {
        if(document.hidden) {
            if(paused)return;
            paused=true;
            for(const a of [...residents,...bursts])for(const effect of a.track?.effects||[])effect.pause();
            return;
        }
        if(!allowed || !Element.prototype.animate){
            stop();paused=false;return;
        }
        if(paused) {
            paused=false;
            for(const a of [...residents,...bursts])for(const effect of a.track?.effects||[])effect.play();
            resize();
        }
        if(!enabled) {
            enabled=true;night=next;width=innerWidth;height=innerHeight;
            const count=budget();
            for(let i=0;i<count;i++)residents.push(actor(i));
            for(const a of residents)spawn(a,true);
            return;
        }
        if(night===next)return;
        night=next;
        startWave();
    }
    function burst(event,frame) {
        if(!enabled || paused || !event.isTrusted || event.detail===0 || event.button!==0)return;
        const switching=event.target.closest?.('.mg-theme-switch,.mg-theme-options');
        if(switching && night)return;
        const rect=frame?.getBoundingClientRect();
        const x=event.clientX+(rect?.left||0),y=event.clientY+(rect?.top||0);
        const count=switching?2:(compact()?4:5);
        for(let i=0;i<count;i++){
            if(bursts.size>=10)remove(bursts.values().next().value);
            const a=actor(i,true);
            bursts.add(a);
            const p=pose(x,y);
            p.vx=(2*i/(count-1)-1+between(-.17,.17))*between(110,155);
            p.vy=between(-122,-42);
            const life=between(1.28,1.84);
            const points=[{...p}];
            const start=clock()*.001+breezePhase;
            for(let k=1;k<=22;k++){
                integrateFall(a,p,start+life*k/22,life/22);
                p.alpha=smooth(0,.09,k/22)*(1-smooth(.42,1,k/22));
                points.push({...p});
            }
            play(a,'click',points,life,()=>remove(a));
        }
    }
    return {scene,update,burst,resize,dispose(){stop();field.remove();scene.remove();}};
}

export function mount(){
    const main=document.querySelector('.main');
    if(!main||self!==top||!root.classList.contains('mg-garden-theme')||root.dataset.gardenRenderer)return;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)'),scheme=matchMedia('(prefers-color-scheme: dark)'),net=navigator.connection;
    const dashboard=/\/cgi-bin\/luci\/?$|\/admin\/status\/glass\/?$/.test(location.pathname);
    let worker=null,local=null,canvas=null,faces=null,ready=false,skinReady=false,revealQueued=false,revealTimer=0,confirmed=null,dead=false,skipGPU=false,failed=false,generation=0;
    let timer=0,raf=0,idle=0,finishTint=0,readyAt=0,booting=false,sizeDirty=true,source=null,absolute=0,revision=-1,night=false,answer=null,metricRow=null;
    const initialTime=clock(),samples=new WeakMap(),frameDocs=new Set();
    const flight=seasonalFlight(main);
    const scene=flight.scene;
    let skyURL=null;
    const clicks=new AbortController();
    const clickOptions={capture:true,passive:true,signal:clicks.signal};
    document.addEventListener('click',event=>flight.burst(event),clickOptions);
    let requestedNight=null,themeTimer=0,oldPoster=null;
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
        clearTimeout(themeTimer);
        themeTimer=0;
        night=!!requestedNight;
        oldPoster?.remove();
        oldPoster=null;
        generation++;cancel();clearTimeout(revealTimer);clearTimeout(finishTint);root.classList.remove('mg-garden-soft-start');
        faces?.dispose();faces=null;post({type:'stop'});worker?.terminate();worker=null;local=null;
        canvas?.remove();canvas=null;confirmed=null;booting=ready=skinReady=revealQueued=false;revision=-1;sizeDirty=true;source=null;
        scene.classList.remove('mg-garden-ready','mg-leaving');
        scene.style.removeProperty('--night-map');
        if(skyURL){URL.revokeObjectURL(skyURL);skyURL=null;}
        root.dataset.gardenRenderer='static';root.dataset.gardenStage='poster';
    }
    function onMessage(msg,id){
        if(id!==generation||dead)return;
        if(msg.type==='sky'){
            // Reuse the texture fetched by the renderer. No second HTTP request
            // or canvas readback, even when switching themes mid-flight.
            if(skyURL)URL.revokeObjectURL(skyURL);
            skyURL=URL.createObjectURL(msg.blob);
            scene.style.setProperty('--night-map','url("'+skyURL+'")');
            return;
        }
        if(msg.type==='paint'){
            confirmed=msg;
            if(Boolean(msg.night)!==night){sizeDirty=true;wake();return;}
            if(ready && !themeTimer && night===requestedNight)scene.classList.remove('mg-leaving');
            if(skinReady)faces?.commit();
            if(!ready&&!revealQueued){
                revealQueued=true;
                // Keep the matching poster and the DOM tint until a completed GPU
                // image has crossed the worker/compositor boundary.
                const reveal=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
                    if(id!==generation||!canvas)return;
                    revealQueued=false;if(!allow()||!confirmed||Boolean(confirmed.night)!==night){post({type:'present'});return;}
                    ready=true;scene.classList.add('mg-garden-ready');root.dataset.gardenRenderer=confirmed.name;root.dataset.gardenStage='blending';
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
            canvas=c;scene.append(c);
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
    function switchScene(next) {
        if(next===requestedNight)return;
        const previous=requestedNight;
        requestedNight=next;
        clearTimeout(themeTimer);
        themeTimer=0;
        oldPoster?.remove();
        oldPoster=null;
        if(previous===null || !allow()){
            night=next;sizeDirty=true;
            scene.classList.remove('mg-leaving');
            return;
        }
        if(!ready || !canvas) {
            // A slow device can still be showing the startup poster on a click.
            const poster=document.createElement('div');
            poster.className='mg-previous-scene';
            poster.setAttribute('aria-hidden','true');
            poster.dataset.theme=previous?'dark':'light';
            main.prepend(poster);
            oldPoster=poster;
            poster.addEventListener('animationend',()=>{
                poster.remove();
                if(oldPoster===poster)oldPoster=null;
            },{once:true});
            night=next;sizeDirty=true;
            return;
        }
        if(night===next && Boolean(confirmed?.night)===next){
            scene.classList.remove('mg-leaving');
            return;
        }
        // Keep the last live scene on screen. Its opacity falls over a decoded
        // first frame of the target sky, then a single new lighting pass runs.
        scene.classList.add('mg-leaving');
        themeTimer=setTimeout(()=>{
            themeTimer=0;
            if(dead || !canvas)return;
            night=next;
            sizeDirty=true;
            wake();
            if(confirmed && Boolean(confirmed.night)===next)scene.classList.remove('mg-leaving');
        },490);
    }
    function reconcile(){
        const mode=root.getAttribute('data-argon-mode');
        const next=mode==='dark'||(mode!=='light'&&scheme.matches);
        flight.update(next,allow());
        switchScene(next);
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
        const click=event=>flight.burst(event,f);
        doc.addEventListener('click',click,clickOptions);
        frameDocs.add(doc);faces?.observeDocument(doc,f);doc.addEventListener('scroll',scroll,{capture:true,passive:true});
        doc.defaultView?.addEventListener('pagehide',()=>{doc.removeEventListener('click',click,true);doc.removeEventListener('scroll',scroll,true);frameDocs.delete(doc);},{once:true});
    }
    function resize(){flight.resize();sizeDirty=true;faces?.invalidate();wake();}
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
        flight.update(false,false);
        release();if(e.persisted)return;dead=true;clicks.abort();flight.dispose();prefs.disconnect();delete window.mashiroGardenBench;
        document.removeEventListener('scroll',scroll,true);document.removeEventListener('load',onFrame,true);
        for(const doc of frameDocs)doc.removeEventListener('scroll',scroll,true);frameDocs.clear();
        document.removeEventListener('visibilitychange',reconcile);reduced.removeEventListener('change',reconcile);
        scheme.removeEventListener('change',reconcile);net?.removeEventListener('change',reconcile);
        window.removeEventListener('resize',resize);window.removeEventListener('pageshow',reconcile);
    });
    root.dataset.gardenRenderer='static';root.dataset.gardenStage='poster';reconcile();
}
