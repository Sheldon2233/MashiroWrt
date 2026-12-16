'use strict';
'require baseclass';
'require mashiro.designV2 as design';
'require mashiro.selectUi as selectUi';

const NS='http://www.w3.org/2000/svg';
function el(tag,cls,content) {
    const d=document.createElement(tag);
    if(cls)d.className=cls;
    if(content!=null) {
        const items=Array.isArray(content)?content:[content];
        for(const v of items) if(v!=null)d.append(v.nodeType?v:document.createTextNode(String(v)));
    }
    return d;
}
function button(label,cls,fn) {
    const classes=(cls||'').split(/\s+/);
    if(classes.some(c=>['mg-action','lg-btn','mg-filter-chip','mw-button','mg-speed-plan','view-tab'].includes(c))){
        const showLoading=classes.some(c=>['mg-node-apply','mg-reload-nodes','mg-sub-refresh'].includes(c));
        const options={onClick:showLoading?(e,b)=>{if(!b.dataset.loading)return design.withLoading(b,()=>fn(e,b));}:fn};
        if(classes.includes('mg-node-apply'))options.variant='primary';
        else if(classes.includes('mg-bench'))options.variant='tonal';
        else if(classes.includes('primary-mint'))options.variant='positive';
        else if(classes.includes('mg-log-clear'))options.variant='danger';
        else if(classes.includes('mg-locate')||classes.includes('primary-sakura'))options.variant='ghost';
        if(classes.includes('mg-node-apply')||classes.includes('mg-locate'))options.size='large';
        if(classes.includes('mg-filter-chip')||classes.includes('mg-log-clear')||classes.includes('mg-log-copy'))options.size='small';
        const b=design.createButton(label,options);b.classList.add(...classes.filter(Boolean));return b;
    }
    const b=el('button',cls,label);b.type='button';if(fn)b.addEventListener('click',fn);return b;
}
function glyph(name,color) {
    const paths={wan:'M3 12h18 M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18 M12 3q-8 9 0 18q8-9 0-18',
        lan:'M3 4h18v12H3z M12 16v4 M7 20h10',wifi:'M2 8q10-9 20 0 M5 12q7-6 14 0 M8 16q4-4 8 0 M11.8 20h.4',
        clash:'M13 2 5 14h6l-1 8 9-13h-7z'};
    const wrap=el('span','mg-icon '+(color||'')), ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    for(const [k,v] of Object.entries({d:paths[name],fill:'none','stroke-width':'1.6','stroke-linecap':'round','stroke-linejoin':'round'}))path.setAttribute(k,v);
    svg.append(path);wrap.append(svg);return wrap;
}
function chip(label,cls){
    const tone={sky:'info',mint:'pos',pink:'neg',warn:'warn',violet:'violet',accent:'accent',neutral:'neutral'}[cls]||'neutral';
    const tag=design.createBadge(label,{tone});tag.classList.add('mg-chip');if(cls)tag.classList.add(cls);return tag;
}
function setChip(tag,text,tone,indicator=false){
    let label=tag.querySelector('.mw-badge-text');
    if(!label){label=el('span','mw-badge-text');tag.replaceChildren(label);}
    if(label.textContent!==text)label.textContent=text;
    const led=tag.querySelector('.mw-led');
    if(indicator&&!led)tag.prepend(el('span','mw-led'));
    if(!indicator&&led)led.remove();
    tag.dataset.tone=tone;
}
function card(title,extra,options={}){return design.createCard(title,{...options,headerAction:extra});}
// Icons are the provided prototype's original inline artwork.
const artwork = ["<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"2\"></rect><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"2\"></rect><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"2\"></rect><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"2\"></rect></svg>", "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><line x1=\"4\" y1=\"21\" x2=\"4\" y2=\"14\"></line><line x1=\"4\" y1=\"10\" x2=\"4\" y2=\"3\"></line><line x1=\"12\" y1=\"21\" x2=\"12\" y2=\"12\"></line><line x1=\"12\" y1=\"8\" x2=\"12\" y2=\"3\"></line><line x1=\"20\" y1=\"21\" x2=\"20\" y2=\"16\"></line><line x1=\"20\" y1=\"12\" x2=\"20\" y2=\"3\"></line><line x1=\"1\" y1=\"14\" x2=\"7\" y2=\"14\"></line><line x1=\"9\" y1=\"8\" x2=\"15\" y2=\"8\"></line><line x1=\"17\" y1=\"16\" x2=\"23\" y2=\"16\"></line></svg>", "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><polygon points=\"13 2 3 14 12 14 11 22 21 10 12 10 13 2\"></polygon></svg>", "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><circle cx=\"12\" cy=\"12\" r=\"9\"></circle><line x1=\"3\" y1=\"12\" x2=\"21\" y2=\"12\"></line><path d=\"M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18\"></path></svg>", "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><path d=\"M5 12.55a11 11 0 0 1 14.08 0\"></path><path d=\"M8.53 16.11a6 6 0 0 1 6.95 0\"></path><line x1=\"12\" y1=\"20\" x2=\"12.01\" y2=\"20\"></line></svg>", "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><path d=\"M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z\"></path></svg>", "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"2\"></rect><rect x=\"9\" y=\"9\" width=\"6\" height=\"6\"></rect></svg>", "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z\"></path><polyline points=\"14 2 14 8 20 8\"></polyline></svg>", "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"23\" height=\"23\" viewBox=\"0 0 24 24\" fill=\"none\">\n            <path d=\"M4.5 9.5C8.5 5.8 15.5 5.8 19.5 9.5\" stroke=\"#132132\" stroke-width=\"2.1\" stroke-linecap=\"round\"></path>\n            <path d=\"M7.5 13C10 10.7 14 10.7 16.5 13\" stroke=\"#132132\" stroke-width=\"2.1\" stroke-linecap=\"round\"></path>\n            <circle cx=\"12\" cy=\"16.8\" r=\"2.2\" fill=\"#132132\"></circle>\n          </svg>"];
function icon(i) {
    if(typeof i==='string')return design.icon(i);
    const doc=new DOMParser().parseFromString(artwork[i],'image/svg+xml');
    const n=document.importNode(doc.documentElement,true); n.setAttribute('aria-hidden','true');return n;
}
const devicePaths={
    pc:'M2 4h20v13H2z M8 21h8 M12 17v4',
    board:'M6 6h12v12H6z M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4 M9 9h6v6H9z',
    router:'M3 12h18v7H3z M6 12 4 5m14 7 2-7 M6 16h1m3 0h1',
    phone:'M7 2h10v20H7z M11 18h2',
    device:'M4 5h16v14H4z M8 9h8m-8 4h5'
};
function symbol(kind){
    const wrap=document.createElement('span');wrap.className='mg-device-symbol mg-kind-'+kind;wrap.setAttribute('aria-hidden','true');
    if(kind==='port')return wrap;
    const svg=document.createElementNS(NS,'svg'),line=document.createElementNS(NS,'path');
    svg.setAttribute('viewBox','0 0 24 24');line.setAttribute('d',devicePaths[kind]||devicePaths.device);svg.append(line);wrap.append(svg);return wrap;
}
async function copyText(text,trigger){
    if(window.isSecureContext&&navigator.clipboard?.writeText){
        try{await navigator.clipboard.writeText(text);return true;}catch(e){}
    }
    const a=document.createElement('textarea');a.className='mg-copy-buffer';a.value=text;a.readOnly=true;
    const selection=window.getSelection(),saved=[];
    if(selection)for(let i=0;i<selection.rangeCount;i++)saved.push(selection.getRangeAt(i).cloneRange());
    document.body.append(a);
    try{a.focus({preventScroll:true});a.select();return document.execCommand('copy');}
    catch(e){return false;}
    finally{a.remove();trigger.focus({preventScroll:true});if(selection){selection.removeAllRanges();for(const range of saved)selection.addRange(range);}}
}

function chevron(){
    const svg=document.createElementNS(NS,'svg'),p=document.createElementNS(NS,'path');
    svg.setAttribute('viewBox','0 0 12 12');svg.setAttribute('aria-hidden','true');svg.classList.add('mg-chevron');
    p.setAttribute('d','m2.5 4.5 3.5 3.5 3.5-3.5');svg.append(p);return svg;
}
function selectWrap(select,cls){return selectUi.wrap(select,cls,chevron());}
function themeDocument(doc){selectUi.themeDocument(doc,chevron);}
const refreshIcon=design.refreshIcon;
function linkClass(up,speed){
    if(!up)return 'off';
    if(!Number.isFinite(speed)||speed<=0)return 'unknown';
    return speed>=10000?'ten':speed>=2500?'multi':speed>=1000?'giga':speed>=100?'fast':'slow';
}
function portButton(port,selected,onSelect){
    return design.createPortButton(port,{pressed:selected,onSelect});
}
let lastScroll=-10000;
function markScroll(){lastScroll=performance.now();}
function quietDelay(){return Math.max(0,105-(performance.now()-lastScroll));}
return baseclass.extend({el,button,chip,card,glyph,icon,symbol,chevron,selectWrap,setSelect:selectUi.setValue,closeSelect:selectUi.close,themeDocument,refreshIcon,portButton,linkClass,copyText,setChip,design,markScroll,quietDelay});
