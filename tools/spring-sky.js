// Offline build only. The sky is cached in the same 25:16 art space as the 3-D fern beds.
() => {
    const canvas = document.createElement('canvas');
    canvas.width = 3200;
    canvas.height = 2048;
    const ctx = canvas.getContext('2d', {alpha:false});
    ctx.scale(2,2);
    let seed = 293651;
    function random() {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return (seed >>> 0)/4294967296;
    }
    const range = (a,b) => a + random()*(b-a);
    const sky = ctx.createLinearGradient(220,0,675,995);
    sky.addColorStop(0,'#78b9c0');
    sky.addColorStop(.22,'#94c7cb');
    sky.addColorStop(.5,'#c1d9cc');
    sky.addColorStop(.79,'#9ebdae');
    sky.addColorStop(1,'#608f80');
    ctx.fillStyle=sky;
    ctx.fillRect(0,0,1600,1024);

    function veil(x,y,w,h,rgb,alpha,angle=0) {
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(angle);
        ctx.scale(w,h);
        const g=ctx.createRadialGradient(0,0,0,0,0,1);
        g.addColorStop(0,'rgba('+rgb+','+alpha+')');
        g.addColorStop(.55,'rgba('+rgb+','+(alpha*.46)+')');
        g.addColorStop(1,'rgba('+rgb+',0)');
        ctx.fillStyle=g;
        ctx.fillRect(-1,-1,2,2);
        ctx.restore();
    }

    // Sunlit gaps in the canopy and a few long, feathered streaks of cirrus.
    veil(483,300,675,460,'255,237,199',.73,-.18);
    veil(373,215,229,218,'255,248,206',.72);
    veil(369,209,77,75,'255,252,225',.86);
    veil(1450,450,635,490,'54,137,122',.42);
    for(let i=0;i<135;i++){
        const t=random();
        const x=320+t*1230;
        const y=380-245*t+Math.sin(6*t)*42+range(-41,41);
        veil(x,y,range(38,160),range(5,41),'254,252,239',range(.018,.085),-.13);
    }
    for(let i=0;i<14;i++)veil(360+i*47,355,range(128,350),range(11,38),'254,249,206',.078,.91);
    for(let i=0;i<66;i++){
        const x=range(0,1600),y=range(0,660);
        const r=range(6,34);
        veil(x,y,r,r,'255,252,222',range(.065,.21));
    }

    // Deliberately soft, distant blossom clusters. Only the nearest sprays carry stamens.
    const petals=['#fff6f2','#ffe2e3','#f9c7ce','#f1a9bb','#ffe9de'];
    const greens=['#568c78','#517f6d','#769d78','#98af74'];
    function bloom(x,y,size,angle,detail) {
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(angle);
        ctx.scale(size,size*range(.65,1));
        const tone=petals[Math.floor(random()*petals.length)];
        for(let i=0;i<5;i++){
            ctx.rotate(Math.PI*.4);
            ctx.beginPath();
            ctx.moveTo(0,0);
            ctx.bezierCurveTo(-.66,-.4,-.54,-1.16,-.12,-1);
            ctx.lineTo(0,-.88);
            ctx.bezierCurveTo(.39,-1.3,.76,-.51,0,0);
            ctx.fillStyle=i%3===0?'#fff3e9':tone;
            ctx.fill();
        }
        ctx.fillStyle='#d97587';
        ctx.beginPath();ctx.arc(0,0,.18,0,Math.PI*2);ctx.fill();
        if(detail)for(let i=0;i<7;i++){
            ctx.rotate(.898);
            ctx.fillStyle='#e5ab67';
            ctx.beginPath();ctx.arc(.24,0,.044,0,Math.PI*2);ctx.fill();
        }
        ctx.restore();
    }
    function twig(x,y,length,heading,width,depth) {
        const angle=heading+range(-.24,.24);
        const ex=x+length*Math.cos(angle),ey=y+length*Math.sin(angle);
        const mx=(x+ex)/2+Math.sin(angle)*length*.14;
        const my=(y+ey)/2-Math.cos(angle)*length*.14;
        ctx.lineCap='round';ctx.strokeStyle=depth>2?'#4c6358':'#786154';
        ctx.lineWidth=width;
        ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(mx,my,ex,ey);ctx.stroke();
        if(depth>0){
            twig(ex,ey,length*range(.65,.89),angle+range(-.32,.33),width*.66,depth-1);
            twig(ex,ey,length*range(.43,.76),angle+(random()>.5?1:-1)*range(.3,.86),width*.5,depth-1);
            if(depth>=2)twig(mx,my,length*.58,angle+range(.33,1.23),width*.48,depth-2);
        }
        if(depth>2)return;
        for(let i=0;i<3;i++){
            ctx.save();ctx.translate(ex,ey);ctx.rotate(angle+range(-1.3,1.3));
            ctx.fillStyle=greens[Math.floor(random()*greens.length)];
            const span=range(9,26);
            ctx.beginPath();ctx.moveTo(0,0);
            ctx.quadraticCurveTo(span*.33,-span*.36,span,0);
            ctx.quadraticCurveTo(span*.51,span*.3,0,0);ctx.fill();ctx.restore();
        }
        for(let i=0;i<5;i++){
            const dx=range(-24,25),dy=range(-19,16);
            ctx.beginPath();ctx.moveTo(ex,ey);ctx.lineTo(ex+dx,ey+dy);
            ctx.strokeStyle='#987061';ctx.lineWidth=.6;ctx.stroke();
            bloom(ex+dx,ey+dy,range(5,14),range(0,6.28),i===0);
        }
    }
    ctx.globalAlpha=.58;
    twig(-40,88,184,-.2,8,4);
    twig(850,-108,146,2.76,6,3);
    ctx.globalAlpha=.67;
    twig(1681,122,210,3.22,10,4);
    ctx.globalAlpha=1;

    // Defocus the sky once at build time so the near 3-D foliage remains the focal plane.
    const layer=document.createElement('canvas');
    layer.width=canvas.width;layer.height=canvas.height;
    const background=layer.getContext('2d',{alpha:false});
    background.filter='blur(3.6px)';
    background.drawImage(canvas,-5,-5,layer.width+10,layer.height+10);
    ctx.drawImage(layer,0,0,1600,1024);
    ctx.globalAlpha=.81;
    twig(-32,-15,145,.60,6.2,3);
    twig(1512,-42,121,2.70,5.5,3);
    ctx.globalAlpha=1;
    veil(380,121,400,250,'255,247,215',.26);
    return canvas.toDataURL('image/webp',.90).split(',')[1];
}
