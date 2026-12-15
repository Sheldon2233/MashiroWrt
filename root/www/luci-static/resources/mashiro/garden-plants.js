// Deterministic greenhouse geometry. This module runs in a client worker.
// Each instance is a 3-D stem or lamina with its own axial and lateral basis.
const TAU=Math.PI*2,A=1.5625;
const add=(a,b)=>a.map((n,i)=>n+b[i]),sub=(a,b)=>a.map((n,i)=>n-b[i]);
const mul=(a,n)=>a.map(v=>v*n),unit=a=>mul(a,1/(Math.hypot(...a)||1));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const blend=(a,b,k)=>add(mul(a,1-k),mul(b,k));
function bez(points,t){const a=blend(points[0],points[1],t),b=blend(points[1],points[2],t),c=blend(points[2],points[3],t);return blend(blend(a,b,t),blend(b,c,t),t);}

export function makeGarden(){
    let seed=0x67e3b94;
    function rnd(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;}
    const between=(a,b)=>a+(b-a)*rnd();
    const streams=Array.from({length:6},()=>[]),templates=[],counts={sword:0,lace:0,maidenhair:0,nest:0,broadleaf:0,crozier:0};
    let origin=[0,0,0],phase=0,hero=0;
    const moss=[.145,.315,.148],deep=[.048,.175,.125],emerald=[.085,.255,.155],sage=[.225,.375,.235],lime=[.305,.445,.175];
    const amber=[.195,.265,.125],rachis=[.165,.245,.135],blackStem=[.075,.115,.095];
    function pigment(base,spread=.12){return mul(base,between(1-spread,1+spread));}
    function part(at,axis,side,shape,colour,curl){
        const bucket=(origin[2]<.06?0:3)+(shape===0?0:(shape===5?1:2));
        streams[bucket].push(...at,shape,...axis,curl,...side,rnd(),...colour,hero,...origin,phase);
    }
    function stem(a,b,r,col){
        const axis=sub(b,a),side=unit(cross(axis,[0,0,1]));
        part(a,axis,mul(side,r),0,col,0);
    }
    function leaf(at,axis,width,shape,col,curl,tilt=0){
        const forward=unit(axis),side0=unit(cross(forward,[0,0,1])),vertical=unit(cross(side0,forward));
        const side=add(mul(side0,Math.cos(tilt)*width),mul(vertical,Math.sin(tilt)*width));
        part(at,axis,side,shape,col,curl);
    }
    function twig(path,segments,r,col){
        let prev=path[0];for(let i=1;i<=segments;i++){const pt=bez(path,i/segments);stem(prev,pt,r*(1-.69*i/segments),col);prev=pt;}
    }
    function arch(root,angle,len,rise,depth){
        const dx=Math.cos(angle)*len,dy=Math.sin(angle)*len;
        return [root,add(root,[dx*.10,rise*.63+dy*.04,depth*.15]),
            add(root,[dx*.57,rise+dy*.53,depth*.68]),add(root,[dx,dy+rise*.26,depth])];
    }
    function feather(root,angle,len,rise,depth,bipinnate,col){
        const path=arch(root,angle,len,rise,depth),pairs=bipinnate?Math.round(between(8,12)):Math.round(between(14,24));
        twig(path,12,len*.004,blend(rachis,col,.35));
        for(let j=1;j<=pairs;j++)for(const sign of [-1,1]){
            const t=(j+(sign===1?.32:0))/(pairs+1.7),p=bez(path,t);
            const direction=unit(sub(bez(path,Math.min(1,t+.016)),p));
            const wing=unit(add(mul(unit(cross(direction,[0,0,1])),sign),
                [0,0,sign*.26*Math.sin(t*4+phase)]));
            const envelope=bipinnate?Math.pow(1-t,.78)*(.83+.17*Math.sin(t*Math.PI)):
                Math.pow(Math.sin(Math.PI*(.13+.87*t)),.64);
            const l=len*(bipinnate?.29:.19)*envelope*between(.87,1.1);
            const axis=mul(unit(add(mul(wing,.86),mul(direction,.29+.41*t))),l);
            if(!bipinnate){leaf(p,axis,l*between(.095,.15),1,pigment(col),between(-.18,.25),sign*between(.10,.62));continue;}
            const mid=add(p,mul(axis,.52)),tip=add(p,axis);
            mid[1]+=l*.075;stem(p,mid,l*.012,rachis);stem(mid,tip,l*.006,col);
            const branches=Math.round(3+envelope*5),pin=unit(axis);
            for(let k=0;k<branches;k++)for(const s of [-1,1]){
                const u=(k+.55+(s>0?.22:0))/(branches+.8);
                const q=blend(p,tip,u);q[1]+=l*.075*Math.sin(Math.PI*u);
                const mini=mul(unit(add(mul(unit(cross(pin,[.14,.06,1])),s*.82),mul(pin,.52))),l*(.17+.10*envelope)*(1-.72*u));
                leaf(q,mini,Math.hypot(...mini)*.20,5,pigment(col),between(-.12,.18),s*.32);
            }
            leaf(blend(p,tip,.87),mul(axis,.22),l*.019,5,col,.1);
        }
        const end=bez(path,.95);leaf(end,sub(bez(path,1),end),len*.012,1,col,.02);
    }
    function fans(root,angle,len,rise,depth,col){
        const path=arch(root,angle,len,rise,depth);twig(path,10,len*.0038,blackStem);
        for(let j=1;j<=7;j++){
            const t=j/8.3,p=bez(path,t),v=unit(sub(bez(path,t+.02),p));
            for(const s of [-1,1]){
                const wing=unit(add(mul(unit(cross(v,[0,0,1])),s),mul(v,.35)));
                const end=add(p,mul(wing,len*.23*(1-.5*t)));end[1]+=len*.03;
                stem(p,end,len*.0024,blackStem);
                for(let k=0;k<4;k++){
                    const q=blend(p,end,.24+.22*k),spin=(k%2?1:-1);
                    const u=unit(add(add(mul(v,spin*.56),mul(wing,.64)),[between(-.19,.19),between(-.32,.11),between(-.24,.24)]));
                    const pet=add(q,mul(u,len*between(.026,.048)));stem(q,pet,len*.0015,blackStem);
                    const l=len*between(.044,.084);leaf(pet,mul(u,l),l*between(.48,.64),2,pigment(col,.08),between(-.12,.25),between(-.75,.75));
                }
            }
        }
    }
    function coil(root,len,side){
        const elbow=add(root,[len*.18*side,len*.85,.02]),p=add(elbow,[len*.07*side,len*.19,.008]);
        twig([root,add(root,[0,len*.35,0]),elbow,p],7,len*.014,amber);
        let prev=p;
        for(let i=1;i<=24;i++){
            const a=i/24*TAU*1.40,r=len*.074*(1-i/28);
            const q=add(p,[side*(len*.074-r*Math.cos(a)),r*Math.sin(a),len*.021*Math.sin(a*.5)]);
            stem(prev,q,len*(.017-.008*i/24),blend(amber,lime,i/32));prev=q;
        }counts.crozier++;
    }
    function colony(type,x,y,z,scale,number){
        const starts=streams.slice(0,3).map(a=>a.length);
        origin=[(x-.5)*A,.5-y,z];phase=rnd()*TAU;counts[type]++;
        hero=z>.10?(type==='maidenhair'&&x<.1?.78:type==='sword'&&x>.85?1:type==='lace'&&x>.9?.58:0):0;
        const col=pigment(type==='nest'?blend(deep,emerald,rnd()*.55):type==='lace'?blend(moss,sage,rnd()*.75):
            type==='maidenhair'?blend(sage,lime,rnd()*.55):blend(deep,lime,rnd()*.78),.15);
        for(let j=0;j<number;j++){
            const f=(j+rnd()*.4)/number,theta=phase+f*TAU;
            const s=(Math.cos(theta)>.0?1:-1),reach=scale*between(.70,1.24),depth=Math.sin(theta)*reach*.34;
            const xdir=Math.cos(theta),root=add(origin,[xdir*scale*.025,0,depth*.05]);
            if(type==='nest'){
                const axis=[xdir*reach*.78,reach*(.40+.53*Math.abs(Math.sin(theta))),depth];
                leaf(root,axis,reach*between(.075,.14),3,pigment(col),between(.37,.7),between(-.68,.68));
            }else if(type==='broadleaf'){
                const path=arch(root,s>0?.26:2.87,reach,reach*.7,depth);twig(path,8,reach*.005,rachis);
                for(let k=1;k<=7;k++){const t=k/8,p=bez(path,t),pol=k%2?1:-1;
                    const l=reach*between(.11,.20);leaf(p,[pol*l*.91,l*between(-.38,.53),depth*.15],l*.34,4,pigment(col),.28,pol*.46);}
            }else{
                const sideBias=x>1.01?-1:x<-.04?1:0;
                const angle=sideBias>0?Math.atan2(between(.15,.72),between(.55,.95)):
                    sideBias<0?Math.atan2(between(-.08,.62),-between(.58,.96)):
                    Math.atan2(between(.05,.82),xdir*(.78+Math.abs(xdir)*.23));
                const rise=reach*(sideBias?between(.18,.48):between(.38,.78));
                if(type==='maidenhair')fans(root,angle,reach,rise,depth,col);
                else feather(root,angle,reach,rise,depth,type==='lace',col);
            }
        }
        if(z>-.1&&(type==='sword'||type==='lace'))coil(add(origin,[.014,0,.006]),scale*.68,rnd()>.5?1:-1);
        if(z<-.25&&templates.length<12)templates.push({type,origin,starts,ends:streams.slice(0,3).map(a=>a.length)});
    }
    // Grounded conservatory layout: every plant base sits along the floor or
    // off-frame side banks, keeping the upper-left mist clear and airy.
    for(let i=0;i<14;i++){
        const type=['sword','maidenhair','broadleaf','nest','lace'][i%5];
        const onRight=i%4===3;
        const gx=onRight?between(1.02,1.18):between(-.12,1.12);
        const gy=onRight?between(.62,1.18):between(.92,1.28);
        colony(type,gx,gy,between(-.84,-.42),between(.20,.42),type==='nest'?8:4);
    }
    for(const [type,x,y,z,s,n] of [
        ['lace',-.08,.74,-.16,.40,4],['sword',.18,.98,-.26,.50,6],['nest',.48,1.06,-.30,.46,8],
        ['maidenhair',.06,.92,-.20,.36,4],['sword',.62,1.02,-.28,.44,5],['lace',.78,.94,-.18,.46,4],
        ['broadleaf',1.06,.64,-.22,.44,5],['nest',1.08,.96,-.12,.58,9],['sword',1.08,.44,-.16,.40,5],
        ['maidenhair',-.04,1.04,.22,.48,5],['sword',.22,1.24,.24,.58,5],['lace',.52,1.16,.20,.42,3],
        ['sword',.96,1.08,.28,.68,7],['nest',1.08,1.20,.34,.52,8],['maidenhair',1.06,.78,.20,.40,4],
        ['lace',1.12,.42,.18,.40,4],['sword',-.14,.68,.32,.44,4]
    ])colony(type,x,y,z,s,n);
    // Distant layers reuse complete plant crowns grounded along the floor/banks.
    for(let j=0;j<13;j++){
        const master=templates[(j*7+2)%templates.length];
        const onBank=j%3===0;
        const gx=onBank?between(1.02,1.18):between(-.14,1.14);
        const gy=onBank?between(.56,1.16):between(.90,1.24);
        const r=[(gx-.5)*A,.5-gy,between(-.90,-.46)];
        const angle=between(-.48,.48),cs=Math.cos(angle),sn=Math.sin(angle),scale=between(.58,1.02),mirror=j%2?-1:1;
        const tint=[between(.83,1.12),between(.83,1.06),between(.87,1.16)],seedPhase=rnd()*TAU;
        const transform=(x,y,z)=>[scale*(mirror*x*cs-y*sn),scale*(mirror*x*sn+y*cs),scale*z];
        for(let b=0;b<3;b++){
            const a=streams[b];
            for(let i=master.starts[b];i<master.ends[b];i+=20){
                const pos=add(r,transform(a[i]-master.origin[0],a[i+1]-master.origin[1],a[i+2]-master.origin[2]));
                a.push(...pos,a[i+3],...transform(a[i+4],a[i+5],a[i+6]),a[i+7],...transform(a[i+8],a[i+9],a[i+10]),a[i+11],
                    a[i+12]*tint[0],a[i+13]*tint[1],a[i+14]*tint[2],0,...r,seedPhase);
            }
        }
        counts[master.type]++;
    }
    const data=new Float32Array(streams.reduce((a,s)=>a+s.length,0)),batches=Array.from({length:12},(_,i)=>({start:0,count:0,layer:Math.floor(i/3),far:i<6,lod:i%3}));
    const layer=z=>z<-.55?0:z<.06?1:z<.225?2:3;
    for(const [i,s] of streams.entries())for(let k=0;k<s.length;k+=20)batches[3*layer(s[k+18])+i%3].count++;
    let offset=0;for(const b of batches){b.start=offset;offset+=b.count;}
    const write=batches.map(b=>20*b.start);
    for(const [i,s] of streams.entries())for(let k=0;k<s.length;k+=20){
        const group=3*layer(s[k+18])+i%3,at=write[group];for(let j=0;j<20;j++)data[at+j]=s[k+j];write[group]+=20;
    }
    return {data,counts,batches};
}
