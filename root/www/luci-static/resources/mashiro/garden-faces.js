// A single GPU pass uses each visible control's own rounded intersection. The
// DOM clip uses the same four insets and radius, including the scrollport and
// the active native iframe. No page-wide rectangular cut or bitmap copies.
const home='.main-left,.mg-ui .mw-card,.mg-ui .mg-detail,.mg-ui .action-dock';
const native='.cbi-map>.cbi-section,.oc .main-card,.oc .sub-card,.oc .announcement-card';
const round=n=>Math.round(n*4)/4;
export function surfaces(wake){
    const records=new Map(),docs=new Map(),mapped=new Set();
    const drawerMode=matchMedia('(max-width: 768px)');
    const frame={width:0,height:0,count:0,revision:0,vertices:new Float32Array(16*16)};
    let dirty=true,dead=false,serial=0,epoch=0,key='',chosen=new Set();
    function invalidate(structure=false){dirty=true;if(structure)epoch++;if(!dead)wake();}
    function detach(s){if(mapped.delete(s))s.el.classList.remove('mg-face-mapped');}
    function clip(s,top,right,bottom,left,radius,hidden=false){
        const cut=hidden?'inset(50% 50% 50% 50% round 1px)':
            (top||right||bottom||left?'inset('+top+'px '+right+'px '+bottom+'px '+left+'px round '+radius+'px)':'');
        if(s.cut===cut)return;s.cut=cut;s.el.style.clipPath=cut||s.originalClip;
        // Ease individual glyphs out of a newly exposed edge, without fading
        // the rounded glass material or leaving half a label on a hard line.
        const mask=top>0&&!hidden?'linear-gradient(to bottom,transparent '+top+'px,black '+(top+8)+'px)':s.originalMask;
        if(s.mask!==mask){s.mask=mask;s.el.style.maskImage=mask;}
    }
    function remove(s){s.env.ro.unobserve(s.el);records.delete(s.el);detach(s);clip(s,0,0,0,0,0);}
    function register(doc,iframe=null){
        if(!doc.body||docs.has(doc)||dead)return;
        const selector=iframe?native:home,env={doc,iframe,pane:doc.querySelector('.main-right'),row:iframe?null:doc.querySelector('.mg-overview>.mg-metrics'),lastY:0,direction:0};
        env.ro=new ResizeObserver(entries=>{
            // During a fold the four poses are already supplied by metricMorph.
            const geometryChanged=entries.some(e=>!records.get(e.target)?.pinned);
            invalidate(geometryChanged || !env.row?.hasAttribute('data-fold'));
        });
        if(env.pane)env.ro.observe(env.pane);
        const flow=doc.querySelector('.mg-below-cards')||doc.querySelector('#maincontent');if(flow)env.ro.observe(flow);
        env.settled=()=>invalidate(true);doc.addEventListener('scrollend',env.settled,{capture:true,passive:true});
        function add(el){
            if(records.has(el))return;
            const s={el,env,id:++serial,pinned:el.matches('.mg-metric'),sidebar:el.matches('.main-left'),inPane:!!el.closest('.main-right'),
                nested:el.matches('.mg-studio-card,.sub-card'),below:!!el.closest('.mg-below-cards'),radius:0,version:-1,cut:'',
                originalClip:el.style.clipPath,originalMask:el.style.maskImage,mask:el.style.maskImage};
            records.set(el,s);env.ro.observe(el);invalidate(true);
        }
        function scan(el){if(el.nodeType!==1||el.tagName==='CANVAS'||el.closest('.mg-node-list,.mg-log-view,svg,table.mg-node-table'))return;
            if(el.matches(selector))add(el);if(el.childElementCount)for(const a of el.querySelectorAll(selector))add(a);}
        scan(doc.body);
        env.mo=new MutationObserver(changes=>{let removed=false,changed=false;
            for(const a of changes){
                if(a.target.nodeType===1 && a.target.closest('.mg-air'))continue;
                if(a.type==='attributes'){
                    if(a.attributeName==='hidden' && ((a.oldValue!==null)===a.target.hidden))continue;
                    // ResizeObserver tracks content resizing. A table cell or a label
                    // changing visibility never adds a new glass panel.
                    if(a.attributeName==='hidden' && !a.target.matches(selector) &&
                       a.target.closest('.mg-metric,.mg-node-list,.mg-log-view,.mg-endpoints'))continue;
                    changed=true;
                    continue;
                }
                if(a.target.nodeType===1 && a.target.closest('.mg-node-list,.mg-log-view,.mg-endpoints,svg'))continue;
                if(a.addedNodes.length===1 && a.addedNodes[0].nodeType===3 &&
                   (!a.removedNodes.length || (a.removedNodes.length===1 && a.removedNodes[0].nodeType===3)))continue;
                for(const n of a.addedNodes)scan(n);
                if(!removed)removed=Array.from(a.removedNodes).some(n=>n.nodeType===1&&n.tagName!=='CANVAS'&&(n.childElementCount||records.has(n)));
            }
            if(removed)for(const s of records.values())if(!s.el.isConnected)remove(s);
            if(changed||removed)invalidate(true);
        });
        env.mo.observe(doc.body,{subtree:true,childList:true,attributes:true,attributeOldValue:true,attributeFilter:['open','hidden']});docs.set(doc,env);
        if(iframe)doc.defaultView?.addEventListener('pagehide',()=>forget(env),{once:true});invalidate(true);
    }
    function forget(env){if(!docs.delete(env.doc))return;env.mo.disconnect();env.ro.disconnect();env.doc.removeEventListener('scrollend',env.settled,true);for(const s of records.values())if(s.env===env)remove(s);invalidate(true);}
    function prepare(w,h,cssW,cssH){
        const k=[w,h,cssW,cssH].join('/');if(!dirty&&key===k)return frame;
        if(k!==key)epoch++;dirty=false;key=k;
        const packed=[],contexts=new Map(),changes=[];
        // Always consider the unmasked layout. A card hidden by its previous
        // clip must be able to re-enter on the very next upward scroll.
        for(const s of records.values()){
            const el=s.el,e=s.env,f=e.iframe;if(!el.isConnected)continue;
            if(f&&!f.isConnected){forget(e);continue;}
            // The opaque phone drawer moves with a CSS transform. An intermediate
            // x captured at scrollend would otherwise persist until the next resize.
            if(s.sidebar&&drawerMode.matches){
                s.version=-1;
                if(s.cut)changes.push([s,0,0,0,0,0]);
                continue;
            }
            let c=contexts.get(e);
            if(!c){
                const fr=f?.getBoundingClientRect(),fx=fr?fr.x+f.clientLeft:0,fy=fr?fr.y+f.clientTop:0,pane=e.pane;
                if(pane&&(f||e.viewportEpoch!==epoch)){
                    e.viewport=pane.getBoundingClientRect();e.viewportEpoch=epoch;
                }
                const pr=e.viewport,scroll=pane?.scrollTop||0,delta=scroll-e.lastY,dir=Math.sign(delta);
                const rebase=(dir&&e.direction&&dir!==e.direction)||Math.abs(delta)>cssH*.65;
                if(dir)e.direction=dir;e.lastY=scroll;
                const x0=Math.max(0,fx),y0=Math.max(0,fy),x1=Math.min(cssW,fr?fx+f.clientWidth:cssW),y1=Math.min(cssH,fr?fy+f.clientHeight:cssH);
                let pin=0;
                if(e.row?.hasAttribute('data-fold')&&!e.row.closest('[hidden]')){
                    for(const card of e.row.children){
                        const b=e.row.mashiroCardRect?.(card,scroll)||card.getBoundingClientRect();pin=Math.max(pin,b.y+b.height);}
                    if(pin)pin+=7;
                }
                c={fx,fy,x0,y0,x1,y1,scroll,pin,rebase,px:pr?Math.max(x0,pr.left+fx):x0,py:pr?Math.max(y0,pr.top+fy):y0,
                    ex:pr?Math.min(x1,pr.right+fx):x1,ey:pr?Math.min(y1,pr.bottom+fy):y1};contexts.set(e,c);
            }
            let r=s.pinned?e.row?.mashiroCardRect?.(el,c.scroll):null;
            if(!r){
                if(s.version!==epoch||c.rebase){const b=el.getBoundingClientRect();
                    if(!s.radius)s.radius=Math.min(32,parseFloat(e.doc.defaultView.getComputedStyle(el).borderTopLeftRadius)||16);
                    s.version=epoch;s.x=b.x;s.y=b.y+(s.inPane?c.scroll:0);s.w=b.width;s.h=b.height;}
                r={x:s.x,y:s.y-(s.inPane?c.scroll:0),width:s.w,height:s.h};
            }
            if(!s.radius)s.radius=20;
            const x=r.x+c.fx,y=r.y+c.fy,left=Math.max(x,s.inPane?c.px:c.x0),inViewTop=Math.max(y,s.inPane?c.py:c.y0);
            const top=Math.max(inViewTop,s.below?c.pin:0);
            const endX=Math.min(x+r.width,s.inPane?c.ex:c.x1),endY=Math.min(y+r.height,s.inPane?c.ey:c.y1);
            const width=endX-left,height=endY-top;
            if(endX<=left||endY<=inViewTop||r.width<46||r.height<18){
                if(s.cut)changes.push([s,0,0,0,0,0]);continue;
            }
            if(width<3||height<=0){
                changes.push([s,0,0,0,0,0,true]);continue;
            }
            const radius=round(Math.min(s.radius,width/2,height/2));
            changes.push([s,round(Math.max(0,top-y)),round(Math.max(0,x+r.width-endX)),round(Math.max(0,y+r.height-endY)),round(Math.max(0,left-x)),radius]);
            packed.push({s,left,top,width,height,radius,priority:s.sidebar||s.pinned?2:s.nested?1:0});
        }
        // Writes are deliberately after every layout read.
        for(const args of changes)clip(...args);
        packed.sort((a,b)=>b.priority-a.priority||b.width*b.height-a.width*a.height);
        const selected=packed.slice(0,16).sort((a,b)=>a.priority-b.priority||a.s.id-b.s.id);
        chosen=new Set();
        const out=frame.vertices;
        for(let i=0;i<selected.length;i++){
            const t=selected[i],off=i*16,lx=t.left/cssW,ty=t.top/cssH,nw=t.width/cssW,nh=t.height/cssH;
            out[off]=lx;out[off+1]=ty;out[off+2]=nw;out[off+3]=nh;
            out[off+4]=lx;out[off+5]=ty;out[off+6]=nw;out[off+7]=nh;
            out[off+8]=0;out[off+9]=0;out[off+10]=t.width;out[off+11]=t.height;
            out[off+12]=t.width;out[off+13]=t.height;out[off+14]=0;out[off+15]=t.radius;
            chosen.add(t.s);
        }
        frame.width=w;frame.height=h;frame.count=selected.length;frame.revision++;return frame;
    }
    function commit(){for(const s of mapped)if(!chosen.has(s))detach(s);for(const s of chosen)if(!mapped.has(s)){s.el.classList.add('mg-face-mapped');mapped.add(s);}}
    function scrollRange(el){
        const env=docs.get(el.ownerDocument);
        if(!env||env.pane!==el)return Math.max(1,el.scrollHeight-el.clientHeight);
        if(env.rangeEpoch!==epoch){env.range=Math.max(1,el.scrollHeight-el.clientHeight);env.rangeEpoch=epoch;}
        return env.range;
    }
    register(document);return {invalidate,prepare,commit,scrollRange,observeDocument:register,dispose(){dead=true;for(const e of docs.values())forget(e);}};
}
